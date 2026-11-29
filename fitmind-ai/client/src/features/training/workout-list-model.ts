import type { WorkoutSummaryDto } from "../../../../shared/src/training";

import { getWorkoutTrainingType } from "./body-part";
import { TRAINING_TYPE_LABELS } from "./today-model";
import { formatTotalWeight } from "./workout-calendar-model";
import {
  formatWorkoutDuration,
  getWorkoutMinutes,
} from "./workout-detail-model";

/**
 * Exercise names of one workout in the order each exercise first appears.
 *
 * @param sets - Sets from the workout detail
 * @param exerciseNames - Display names by exercise id
 * @returns One name per distinct exercise
 */
export function listExerciseNames(
  sets: ReadonlyArray<{ exercise_id: string }>,
  exerciseNames: ReadonlyMap<string, string>,
): string[] {
  const seen = new Set<string>();
  const names: string[] = [];

  for (const set of sets) {
    if (seen.has(set.exercise_id)) {
      continue;
    }

    seen.add(set.exercise_id);
    names.push(exerciseNames.get(set.exercise_id) ?? "未知动作");
  }

  return names;
}

/**
 * The exercise part of a list row title.
 *
 * @param names - Distinct exercise names in order
 * @returns One: the name; two: both joined by 、; three or more: first name
 *   plus the count ("杠铃深蹲等 3 个动作"); null when there are none
 */
export function formatExerciseSummary(names: readonly string[]): string | null {
  const [first, second] = names;

  if (first === undefined) {
    return null;
  }

  if (names.length === 1) {
    return first;
  }

  if (names.length === 2 && second !== undefined) {
    return `${first}、${second}`;
  }

  return `${first}等 ${names.length} 个动作`;
}

/**
 * First line of a 记录 list row: training type, then the exercises once the
 * detail has told us which they are.
 *
 * @param workout - List summary
 * @param names - Exercise names, empty while the detail is not loaded
 * @returns "腿 · 杠铃深蹲等 3 个动作", or just "腿" before the names arrive
 */
export function formatWorkoutRowTitle(
  workout: Pick<WorkoutSummaryDto, "muscle_groups" | "notes">,
  names: readonly string[],
): string {
  const label = TRAINING_TYPE_LABELS[getWorkoutTrainingType(workout)];
  const summary = formatExerciseSummary(names);

  return summary ? `${label} · ${summary}` : label;
}

/**
 * Second line of a list row: sets, duration, total weight. A part that is
 * unknown or rounds to nothing is left out, never written as zero.
 *
 * @param workout - List summary
 * @returns "9 组 · 52 分钟 · 4.2 吨"
 */
export function formatWorkoutRowSubtitle(workout: WorkoutSummaryDto): string {
  return [
    `${workout.sets_count} 组`,
    formatWorkoutDuration(getWorkoutMinutes(workout)),
    formatTotalWeight(workout.total_volume ?? null),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** 11月28日, from a workout's performed_at in local time. */
export function formatWorkoutRowDate(performedAt: string): string {
  const date = new Date(performedAt);

  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

/**
 * Workouts that fall in one local month, newest first.
 *
 * @param workouts - Loaded workouts (any months)
 * @param monthStart - First day of the month
 * @returns That month's workouts, newest first
 */
export function getWorkoutsInMonth(
  workouts: readonly WorkoutSummaryDto[],
  monthStart: Date,
): WorkoutSummaryDto[] {
  return workouts
    .filter((workout) => {
      const performedAt = new Date(workout.performed_at);

      return (
        performedAt.getFullYear() === monthStart.getFullYear() &&
        performedAt.getMonth() === monthStart.getMonth()
      );
    })
    .sort(
      (left, right) =>
        Date.parse(right.performed_at) - Date.parse(left.performed_at),
    );
}
