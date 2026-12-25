import type {
  WorkoutDetailDto,
  WorkoutSummaryDto,
} from "../../../../shared/src/training";
import type { TrainingTypeKey } from "../../theme/tokens";

import { getWorkoutTrainingType } from "./body-part";
import { getSetVolume } from "./workout-detail-model";

/** Legend and dot order (docs/UI_SPEC.md 1.1). */
export const TRAINING_TYPE_ORDER: readonly TrainingTypeKey[] = [
  "push",
  "pull",
  "upper",
  "leg",
  "other",
];

export interface WorkoutCalendarDaySummary {
  /** Training type of each session that day, earliest first. */
  types: TrainingTypeKey[];
  workoutCount: number;
}

/**
 * Groups loaded workout summaries into local calendar days, sessions ordered
 * by time so the day's dots read in the order the sessions happened.
 *
 * @param workouts - Loaded workout summaries (any months)
 * @returns Per-day session count and training types, keyed YYYY-MM-DD
 */
export function summarizeWorkoutCalendarDays(
  workouts: WorkoutSummaryDto[],
): Map<string, WorkoutCalendarDaySummary> {
  const grouped = new Map<string, WorkoutCalendarDaySummary>();
  const earliestFirst = [...workouts].sort(
    (left, right) =>
      Date.parse(left.performed_at) - Date.parse(right.performed_at),
  );

  for (const workout of earliestFirst) {
    const key = toWorkoutLocalDateKey(new Date(workout.performed_at));
    const current = grouped.get(key) ?? { types: [], workoutCount: 0 };

    current.types.push(getWorkoutTrainingType(workout));
    current.workoutCount += 1;
    grouped.set(key, current);
  }

  return grouped;
}

/**
 * Training types that appear in one month, in the fixed legend order.
 *
 * @param days - Output of {@link summarizeWorkoutCalendarDays}
 * @param monthPrefix - YYYY-MM of the month
 * @returns The types seen that month; empty when there was no training
 */
export function collectMonthTypes(
  days: Map<string, WorkoutCalendarDaySummary>,
  monthPrefix: string,
): TrainingTypeKey[] {
  const seen = new Set<TrainingTypeKey>();

  for (const [key, day] of days) {
    if (key.startsWith(monthPrefix)) {
      for (const type of day.types) {
        seen.add(type);
      }
    }
  }

  return TRAINING_TYPE_ORDER.filter((type) => seen.has(type));
}

export interface WorkoutMonthSummary {
  /** Number of sessions in the month (a day can hold several). */
  sessionCount: number;
  /** Null while any workout in the month lacks a volume. */
  totalVolume: number | null;
}

/**
 * Totals for one calendar month, from the workouts loaded so far.
 *
 * @param workouts - Loaded workout summaries (any months)
 * @param year - Full year
 * @param monthIndex - Zero-based month
 * @returns Session count and total weight for that month
 */
export function summarizeWorkoutMonth(
  workouts: WorkoutSummaryDto[],
  year: number,
  monthIndex: number,
): WorkoutMonthSummary {
  let sessionCount = 0;
  let totalVolume: number | null = 0;

  for (const workout of workouts) {
    const performedAt = new Date(workout.performed_at);

    if (
      performedAt.getFullYear() !== year ||
      performedAt.getMonth() !== monthIndex
    ) {
      continue;
    }

    sessionCount += 1;

    const volume = workout.total_volume;
    totalVolume =
      totalVolume !== null &&
      typeof volume === "number" &&
      Number.isFinite(volume)
        ? totalVolume + volume
        : null;
  }

  return { sessionCount, totalVolume };
}

/**
 * Total weight in the unit that reads best: tonnes from 1 tonne up, kg below.
 *
 * @param kilograms - Total in kg, or null when unknown
 * @returns "9.8 吨", "820 kg", or null when unknown
 */
export function formatTotalWeight(kilograms: number | null): string | null {
  if (kilograms === null || !Number.isFinite(kilograms)) {
    return null;
  }

  const rounded = Math.round(kilograms);

  return rounded >= 1000
    ? `${(kilograms / 1000).toFixed(1)} 吨`
    : `${rounded} kg`;
}

/**
 * The line under the month title.
 *
 * @param summary - Month totals
 * @returns "本月 6 次 · 9.8 吨", or "本月还没有训练"
 */
export function formatMonthSummaryLine(summary: WorkoutMonthSummary): string {
  if (summary.sessionCount === 0) {
    return "本月还没有训练";
  }

  const weight = formatTotalWeight(summary.totalVolume);

  return weight
    ? `本月 ${summary.sessionCount} 次 · ${weight}`
    : `本月 ${summary.sessionCount} 次`;
}

export function calculateWorkoutVolume(workout: WorkoutDetailDto): number {
  return workout.sets.reduce((total, set) => total + getSetVolume(set), 0);
}

export function toWorkoutLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}
