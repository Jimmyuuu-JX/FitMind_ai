import type {
  WorkoutDetailDto,
  WorkoutSetDto,
} from "../../../../shared/src/training";

export interface WorkoutExerciseGroup {
  exerciseId: string;
  exerciseName: string;
  sets: WorkoutSetDto[];
  /** Weight × reps over the group's working and warm-up sets. */
  totalVolume: number;
}

/**
 * Groups a workout's sets by exercise, earliest-logged exercise first; when
 * several were logged at the same moment (a workout saved in one go), the one
 * with more sets comes first, then by id. Same order as the list's
 * `exercise_ids`, so a list row names the detail's first exercise. Sets are
 * sorted by their per-exercise index.
 *
 * @param sets - Flat set list from the workout detail
 * @param exerciseNames - Display names by exercise id
 * @returns One group per exercise
 */
export function groupWorkoutSets(
  sets: WorkoutSetDto[],
  exerciseNames: Map<string, string>,
): WorkoutExerciseGroup[] {
  const grouped = new Map<string, WorkoutSetDto[]>();

  for (const set of sets) {
    grouped.set(set.exercise_id, [
      ...(grouped.get(set.exercise_id) ?? []),
      set,
    ]);
  }

  return [...grouped]
    .sort(([leftId, leftSets], [rightId, rightSets]) => {
      const byFirstLogged = firstLoggedAt(leftSets) - firstLoggedAt(rightSets);

      if (byFirstLogged !== 0) {
        return byFirstLogged;
      }

      if (leftSets.length !== rightSets.length) {
        return rightSets.length - leftSets.length;
      }

      return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
    })
    .map(([exerciseId, groupSets]) => ({
      exerciseId,
      exerciseName: exerciseNames.get(exerciseId) ?? "未知动作",
      sets: [...groupSets].sort(
        (left, right) => left.set_index - right.set_index,
      ),
      totalVolume: groupSets.reduce((sum, set) => sum + getSetVolume(set), 0),
    }));
}

/**
 * Weight times reps, counting both sides when they were logged apart.
 *
 * @param set - Stored set
 * @returns Volume in kg
 */
export function getSetVolume(
  set: Pick<WorkoutSetDto, "left_weight_kg" | "reps" | "weight_kg">,
): number {
  return (set.weight_kg + (set.left_weight_kg ?? 0)) * set.reps;
}

/**
 * The weight of one set as the detail sheet writes it: 「40」, 「每边 40」 or
 * 「左 40 右 35」.
 *
 * @param set - Stored set
 * @returns Weight without its unit
 */
export function formatSetWeight(
  set: Pick<WorkoutSetDto, "left_weight_kg" | "weight_kg">,
): string {
  const left = set.left_weight_kg ?? null;

  if (left === null) {
    return formatKg(set.weight_kg);
  }

  return left === set.weight_kg
    ? `每边 ${formatKg(left)}`
    : `左 ${formatKg(left)} 右 ${formatKg(set.weight_kg)}`;
}

function firstLoggedAt(sets: readonly WorkoutSetDto[]): number {
  return Math.min(...sets.map((set) => Date.parse(set.created_at)));
}

/**
 * Session length for the detail header: the recorded start/end span when both
 * exist, otherwise the stored duration.
 *
 * @param workout - Workout detail
 * @returns Minutes, or null when neither is recorded
 */
export function getWorkoutMinutes(
  workout: Pick<
    WorkoutDetailDto,
    "duration_minutes" | "ended_at" | "started_at"
  >,
): number | null {
  if (workout.started_at && workout.ended_at) {
    const minutes = Math.round(
      (new Date(workout.ended_at).getTime() -
        new Date(workout.started_at).getTime()) /
        60000,
    );

    if (Number.isFinite(minutes) && minutes >= 0) {
      return minutes;
    }
  }

  return workout.duration_minutes;
}

/**
 * The one duration wording for 记录 rows, the workout detail, 今天's 最近训练
 * and the finish summary:
 * rounded to whole minutes, an hour or more as 「1 小时 12 分」. A duration that
 * rounds to nothing (no end time, or start and end the same minute) has no
 * wording, so callers leave the duration out instead of printing 「0 分钟」.
 *
 * @param minutes - Raw minutes, or null when none were recorded
 * @returns 52 → "52 分钟", 72 → "1 小时 12 分", 120 → "2 小时"; null when under a minute
 */
export function formatWorkoutDuration(minutes: number | null): string | null {
  if (minutes === null || !Number.isFinite(minutes)) {
    return null;
  }

  const rounded = Math.round(minutes);

  if (rounded < 1) {
    return null;
  }

  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;

  if (hours === 0) {
    return `${rounded} 分钟`;
  }

  return rest === 0 ? `${hours} 小时` : `${hours} 小时 ${rest} 分`;
}

/** Local HH:MM. */
export function formatClock(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return `${`${date.getHours()}`.padStart(2, "0")}:${`${date.getMinutes()}`.padStart(2, "0")}`;
}

/** Kilograms without trailing zeros: 87.5 → "87.5", 90 → "90". */
export function formatKg(value: number): string {
  return Number.isInteger(value) ? `${value}` : `${Number(value.toFixed(2))}`;
}
