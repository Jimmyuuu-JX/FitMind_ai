import type { Theme, TrainingTypeKey } from "../../theme/tokens";

/**
 * Coarse body parts used to group the fine-grained muscle dictionary.
 *
 * The dictionary has 17 muscle groups (三角肌前束, 背阔肌 …). Charts that show
 * one tile or one color per group read better at this coarser level, which is
 * also how lifters talk about a session ("练胸", "练背").
 */
export const BODY_PARTS = [
  "胸",
  "背",
  "肩",
  "腿",
  "二头",
  "三头",
  "核心",
] as const;

export type BodyPart = (typeof BODY_PARTS)[number];

const CODE_TO_PART: Record<string, BodyPart> = {
  back: "背",
  biceps: "二头",
  calves: "腿",
  chest: "胸",
  core: "核心",
  front_delts: "肩",
  glutes: "腿",
  hamstrings: "腿",
  lats: "背",
  legs: "腿",
  quads: "腿",
  rear_delts: "肩",
  shoulders: "肩",
  side_delts: "肩",
  triceps: "三头",
  upper_back: "背",
  upper_chest: "胸",
};

/** Keywords users write in session notes, e.g. "胸肩训练 1" or "练背". */
const NOTE_RULES: ReadonlyArray<[RegExp, BodyPart]> = [
  [/胸/u, "胸"],
  [/背/u, "背"],
  [/腿|臀/u, "腿"],
  [/肩/u, "肩"],
  [/二头|手臂|臂/u, "二头"],
  [/三头/u, "三头"],
  [/核心|腹/u, "核心"],
];

/**
 * Tie-break order when a session touches several parts equally: larger,
 * compound-driven parts name the day before the accessories that ride along.
 */
const DOMINANCE_ORDER: BodyPart[] = [
  "腿",
  "背",
  "胸",
  "肩",
  "二头",
  "三头",
  "核心",
];

export function getBodyPartForMuscleCode(code: string): BodyPart | null {
  return CODE_TO_PART[code.trim().toLowerCase()] ?? null;
}

/**
 * Picks the one body part a session is "about", for coloring its calendar tag.
 *
 * The user's own note wins when it names a part, because the list endpoint's
 * `muscle_groups` includes every secondary muscle and cannot tell a chest day
 * that also hits triceps from an arm day. Otherwise the part with the most
 * distinct muscle codes wins, ties broken by {@link DOMINANCE_ORDER}.
 *
 * @param workout - Session note and the muscle codes its sets touch
 * @returns The dominant part, or null when nothing maps
 */
export function getWorkoutBodyPart(workout: {
  muscle_groups: string[];
  name?: string | null | undefined;
  notes: string | null;
}): BodyPart | null {
  // Before names existed the note was the name; after that it is only a note.
  const note = getWorkoutName(workout);

  if (note) {
    let firstMatch: { index: number; part: BodyPart } | null = null;

    for (const [pattern, part] of NOTE_RULES) {
      const index = note.search(pattern);

      if (index >= 0 && (firstMatch === null || index < firstMatch.index)) {
        firstMatch = { index, part };
      }
    }

    if (firstMatch) {
      return firstMatch.part;
    }
  }

  const counts = new Map<BodyPart, number>();

  for (const code of workout.muscle_groups) {
    const part = getBodyPartForMuscleCode(code);

    if (part) {
      counts.set(part, (counts.get(part) ?? 0) + 1);
    }
  }

  let best: BodyPart | null = null;

  for (const part of DOMINANCE_ORDER) {
    const count = counts.get(part) ?? 0;

    if (count > 0 && (best === null || count > (counts.get(best) ?? 0))) {
      best = part;
    }
  }

  return best;
}

/**
 * One stable color per body part, shared by the calendar tags and the charts
 * so a part keeps its color everywhere.
 */
export function getBodyPartColor(theme: Theme, part: BodyPart | null): string {
  return theme.trainingTypes[getTrainingTypeForBodyPart(part)].dot;
}

/** Tag background and text colors for a body part (docs/UI_SPEC.md 1.1). */
export function getBodyPartTagColors(
  theme: Theme,
  part: BodyPart | null,
): { background: string; color: string } {
  const type = theme.trainingTypes[getTrainingTypeForBodyPart(part)];

  return { background: type.tagBg, color: type.tagText };
}

/**
 * Maps a body part to a training type (docs/UI_SPEC.md 1.1): chest, shoulders
 * and triceps push; back and biceps pull; legs and glutes are legs; the rest
 * is other. The mixed "upper" type needs the whole session, so a single part
 * never maps to it.
 */
export function getTrainingTypeForBodyPart(
  part: BodyPart | null,
): TrainingTypeKey {
  switch (part) {
    case "胸":
    case "肩":
    case "三头":
      return "push";
    case "背":
    case "二头":
      return "pull";
    case "腿":
      return "leg";
    default:
      return "other";
  }
}

/**
 * Push / pull side of each muscle code, for classifying a session.
 *
 * This is decided per muscle, not per body part: the shoulder part holds both
 * front delts (pressed on push days) and rear delts (rowed and pulled on pull
 * days), so mapping 肩 as a whole to push turns every row into a mixed session.
 * Leg muscles and core are left out; legs are decided by dominance below and
 * core rides along with any session without changing its side.
 */
const CODE_TO_SIDE: Record<string, "push" | "pull"> = {
  back: "pull",
  biceps: "pull",
  chest: "push",
  front_delts: "push",
  lats: "pull",
  rear_delts: "pull",
  shoulders: "push",
  side_delts: "push",
  triceps: "push",
  upper_back: "pull",
  upper_chest: "push",
};

/**
 * Training type of one muscle for the 进展 均衡 card (docs/UI_SPEC.md 4.5.2):
 * upper-body muscles by their push / pull side (so rear delts are pull, front
 * and side delts push), leg muscles are leg, core and unknown codes other.
 *
 * @param code - Muscle dictionary code
 * @returns push, pull, leg or other
 */
export function getTrainingTypeForMuscleCode(
  code: string,
): "push" | "pull" | "leg" | "other" {
  const key = code.trim().toLowerCase();
  const side = CODE_TO_SIDE[key];

  if (side) {
    return side;
  }

  return CODE_TO_PART[key] === "腿" ? "leg" : "other";
}

/**
 * Classifies a whole session into a training type (docs/UI_SPEC.md 1.1).
 *
 * A part named in the note decides, exactly as in {@link getWorkoutBodyPart}.
 * Otherwise a leg-dominant session is leg; any other session is push or pull
 * when every upper-body muscle it touches is on that side (see
 * {@link CODE_TO_SIDE}), upper when it touches both sides, and other when it
 * touches no upper-body muscle (no muscles, core only, a minor leg share).
 *
 * @param workout - Session note and the muscle codes its sets touch
 * @returns The training type; other when nothing maps
 */
export function getWorkoutTrainingType(workout: {
  muscle_groups: string[];
  name?: string | null | undefined;
  notes: string | null;
}): TrainingTypeKey {
  const notePart = getWorkoutBodyPart({
    muscle_groups: [],
    name: workout.name,
    notes: workout.notes,
  });

  if (notePart) {
    return getTrainingTypeForBodyPart(notePart);
  }

  if (getWorkoutBodyPart(workout) === "腿") {
    return "leg";
  }

  const sides = new Set<"push" | "pull">();

  for (const code of workout.muscle_groups) {
    const side = CODE_TO_SIDE[code];

    if (side) {
      sides.add(side);
    }
  }

  if (sides.size === 0) {
    return "other";
  }

  if (sides.size === 2) {
    return "upper";
  }

  return sides.has("push") ? "push" : "pull";
}

/**
 * What the user calls a workout. Workouts from before names existed carry the
 * name in the note.
 *
 * @param workout - Workout name and note
 * @returns The name, or an empty string when it has none
 */
export function getWorkoutName(workout: {
  name?: string | null | undefined;
  notes: string | null;
}): string {
  return (workout.name ?? workout.notes)?.trim() ?? "";
}
