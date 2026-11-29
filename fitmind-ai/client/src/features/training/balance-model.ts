import {
  getBodyPartForMuscleName,
  getTrainingTypeForBodyPart,
} from "./body-part";
import type { MuscleLoadGroup, MuscleLoadResponse } from "./muscle-load-api";

/**
 * 进展 → 均衡 (docs/UI_SPEC.md 4.5.2): muscle-load groups summed into training
 * types, and the one-line conclusion that is the card's title.
 */

export type BalanceRangeKey = "4w" | "12w";

export const BALANCE_RANGE_WEEKS: Record<BalanceRangeKey, number> = {
  "4w": 4,
  "12w": 12,
};

export const BALANCE_RANGE_OPTIONS: Array<{
  label: string;
  value: BalanceRangeKey;
}> = [
  { label: "近 4 周", value: "4w" },
  { label: "近 12 周", value: "12w" },
];

export type BalanceType = "push" | "pull" | "leg" | "other";

/** Bar labels. */
export const BALANCE_TYPE_LABELS: Record<BalanceType, string> = {
  leg: "腿",
  other: "其他",
  pull: "拉",
  push: "推",
};

/** How a type reads inside a sentence (「大多在练推」「练其他部位最多」). */
const PROSE_LABELS: Record<BalanceType, string> = {
  leg: "腿",
  other: "其他部位",
  pull: "拉",
  push: "推",
};

/** Upper body is everything but legs: 腿 under 10% with 推 + 拉 at 85%+. */
export const UPPER_ONLY_LEG_MAX = 0.1;
export const UPPER_ONLY_PUSH_PULL_MIN = 0.85;
/** One type at 60% or more is where most of the work went. */
export const DOMINANT_SHARE_MIN = 0.6;
/** No type above 45% reads as balanced. */
export const BALANCED_SHARE_MAX = 0.45;

export interface BalanceGroupShare {
  id: string;
  name: string;
  /** Share of all weighted volume in the range, 0–1. */
  ratio: number;
  setCount: number;
}

export interface BalanceTypeShare {
  type: BalanceType;
  /** Share of all weighted volume in the range, 0–1. */
  ratio: number;
  weightedVolume: number;
  /** The muscle groups inside this type, largest first. */
  groups: BalanceGroupShare[];
}

/**
 * Which training type a muscle group belongs to (docs/UI_SPEC.md 1.1), via the
 * body-part map: chest, shoulders, triceps push; back, biceps pull; legs and
 * glutes are legs; core and anything unmapped is other.
 */
export function getBalanceType(muscleGroupName: string): BalanceType {
  const type = getTrainingTypeForBodyPart(
    getBodyPartForMuscleName(muscleGroupName),
  );

  return type === "upper" ? "other" : type;
}

/**
 * Sums muscle-load groups into training types by weighted volume.
 *
 * Weighted volume is additive across groups (each set is split by the
 * exercise's contribution weights), so summing it neither counts a set twice
 * nor drops secondary work.
 *
 * @param groups - `by_muscle_group` of one muscle-load response
 * @returns Types with a non-zero share, largest first
 */
export function buildBalanceShares(
  groups: readonly MuscleLoadGroup[],
): BalanceTypeShare[] {
  const total = groups.reduce(
    (sum, group) => sum + Math.max(0, group.weighted_volume),
    0,
  );

  if (total <= 0) {
    return [];
  }

  const byType = new Map<BalanceType, MuscleLoadGroup[]>();

  for (const group of groups) {
    if (group.weighted_volume <= 0) {
      continue;
    }

    const type = getBalanceType(group.muscle_group_name);
    byType.set(type, [...(byType.get(type) ?? []), group]);
  }

  return [...byType]
    .map(([type, typeGroups]) => {
      const weightedVolume = typeGroups.reduce(
        (sum, group) => sum + group.weighted_volume,
        0,
      );

      return {
        groups: [...typeGroups]
          .sort((left, right) => right.weighted_volume - left.weighted_volume)
          .map((group) => ({
            id: group.muscle_group_id,
            name: group.muscle_group_name,
            ratio: group.weighted_volume / total,
            setCount: group.set_count,
          })),
        ratio: weightedVolume / total,
        type,
        weightedVolume,
      };
    })
    .sort((left, right) => right.weightedVolume - left.weightedVolume);
}

/**
 * The 均衡 card's title. Rules in order, first match wins:
 * no training → 还没有训练; 腿 < 10% and 推 + 拉 ≥ 85% → 全在上肢;
 * top type ≥ 60% → 大多在练…; top type < 45% → 比较均衡; otherwise name the
 * most and the least trained of 推 / 拉 / 腿.
 *
 * @param weeks - 4 or 12, as the range switch shows
 * @param muscleLoad - The response for that range
 * @returns Title sentence
 */
export function buildBalanceConclusion(
  weeks: number,
  muscleLoad: Pick<MuscleLoadResponse, "by_muscle_group" | "totals">,
): string {
  const span = `这 ${weeks} 周`;

  if (muscleLoad.totals.workout_count === 0) {
    return `${span}还没有训练`;
  }

  const shares = buildBalanceShares(muscleLoad.by_muscle_group);
  const top = shares[0];

  if (!top) {
    return `${span}的训练都没记重量`;
  }

  const ratioOf = (type: BalanceType) =>
    shares.find((share) => share.type === type)?.ratio ?? 0;

  if (
    ratioOf("leg") < UPPER_ONLY_LEG_MAX &&
    ratioOf("push") + ratioOf("pull") >= UPPER_ONLY_PUSH_PULL_MIN
  ) {
    return "训练量全在上肢";
  }

  if (top.ratio >= DOMINANT_SHARE_MIN) {
    return `${span}大多在练${PROSE_LABELS[top.type]}`;
  }

  if (top.ratio < BALANCED_SHARE_MAX) {
    return `${span}比较均衡`;
  }

  const least = (["leg", "pull", "push"] as const)
    .filter((type) => type !== top.type)
    .reduce((lowest, type) =>
      ratioOf(type) < ratioOf(lowest) ? type : lowest,
    );

  return `练${PROSE_LABELS[top.type]}最多，练${PROSE_LABELS[least]}最少`;
}

/** 0.623 → "62%"; a sliver above zero reads "<1%", never "0%". */
export function formatShare(ratio: number): string {
  const percent = Math.round(ratio * 100);

  return percent === 0 && ratio > 0 ? "<1%" : `${percent}%`;
}
