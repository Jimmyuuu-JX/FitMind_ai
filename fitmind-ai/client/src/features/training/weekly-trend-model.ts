import type { WeeklyVolumeWeek } from "./weekly-volume-api";

import { formatAxisDate } from "./exercise-progress-model";

/**
 * 进展 → 每周训练 (docs/UI_SPEC.md 4.5.3): weekly-volume buckets as chart
 * points and the conclusion line. The mean and the comparison count completed
 * weeks from the week of the user's first workout on; the running week is
 * only highlighted (4.5.4).
 */

export interface WeeklyTrendPoint {
  isCurrentWeek: boolean;
  /** The week ended before the user's first workout ever. */
  isBeforeFirstWorkout: boolean;
  startDate: string;
  endDate: string;
  setCount: number;
  totalVolume: number;
  workoutCount: number;
}

/** Every nth week (counting back from 本周) gets an axis date. */
export const AXIS_LABEL_EVERY = 3;

/**
 * Turns weekly-volume buckets into chart points; the bucket holding today is
 * the running week.
 *
 * @param weeks - Buckets oldest first
 * @param todayKey - Today, YYYY-MM-DD
 * @param firstWorkoutDate - Day of the user's first workout ever, null before any
 * @returns Points oldest first
 */
export function toWeeklyPoints(
  weeks: readonly WeeklyVolumeWeek[],
  todayKey: string,
  firstWorkoutDate: string | null,
): WeeklyTrendPoint[] {
  return weeks.map((week) => ({
    endDate: week.end_date,
    isBeforeFirstWorkout:
      firstWorkoutDate === null || week.end_date < firstWorkoutDate,
    isCurrentWeek: week.start_date <= todayKey && todayKey <= week.end_date,
    setCount: week.set_count,
    startDate: week.start_date,
    totalVolume: week.total_volume,
    workoutCount: week.workout_count,
  }));
}

/**
 * Whether a week counts toward the mean and the comparison: it has ended,
 * and it is not from before the user's first workout. The running week is
 * partial until Sunday, so counting it reports a drop every Monday; the weeks
 * before someone started are not weeks they skipped.
 *
 * @param point - One weekly point
 * @returns True when the week is counted
 */
export function isCountedWeek(point: WeeklyTrendPoint): boolean {
  return !point.isCurrentWeek && !point.isBeforeFirstWorkout;
}

export interface WeekOverWeek {
  current: WeeklyTrendPoint;
  previous: WeeklyTrendPoint;
  /** Relative change, or null when the previous week had no volume. */
  ratio: number | null;
}

/**
 * Compares the two most recent counted weeks ({@link isCountedWeek}).
 *
 * @param points - Weekly points, oldest first, the last may be the running week
 * @param pick - Metric to compare
 * @returns Comparison, or null when fewer than two counted weeks exist
 */
export function compareCountedWeeks(
  points: readonly WeeklyTrendPoint[],
  pick: (point: WeeklyTrendPoint) => number,
): WeekOverWeek | null {
  const counted = points.filter(isCountedWeek);
  const current = counted.at(-1);
  const previous = counted.at(-2);

  if (!current || !previous) {
    return null;
  }

  const previousValue = pick(previous);

  return {
    current,
    previous,
    ratio:
      previousValue > 0
        ? (pick(current) - previousValue) / previousValue
        : null,
  };
}

/**
 * Mean of a metric over counted weeks ({@link isCountedWeek}).
 *
 * @param points - Weekly points, oldest first
 * @param pick - Metric to average
 * @returns Mean, or null when no week is counted yet
 */
export function averageCountedWeeks(
  points: readonly WeeklyTrendPoint[],
  pick: (point: WeeklyTrendPoint) => number,
): number | null {
  const counted = points.filter(isCountedWeek);

  if (counted.length === 0) {
    return null;
  }

  return (
    counted.reduce((total, point) => total + pick(point), 0) / counted.length
  );
}

/** 12400 → "12.4 吨"; under a tonne stays in kg: 820 → "820 kg". */
export function formatTonnage(kilograms: number): string {
  if (kilograms >= 1000) {
    return `${(kilograms / 1000).toFixed(1)} 吨`;
  }

  return `${Math.round(kilograms)} kg`;
}

/**
 * The 每周训练 card's title: the weekly mean, then last week against the one
 * before. Variants: 「和前一周差不多」 at 0%, 「上周没练」, 「前一周没练」,
 * 「本周刚开始练，下周起算周均」 when the first workout is in the running week,
 * and 「近 12 周还没有训练」 when no bucket has a workout.
 *
 * @param points - Weekly points, oldest first
 * @returns Title sentence
 */
export function buildWeeklyConclusion(
  points: readonly WeeklyTrendPoint[],
): string {
  if (points.every((point) => point.workoutCount === 0)) {
    return `近 ${points.length} 周还没有训练`;
  }

  const average = averageCountedWeeks(points, (point) => point.totalVolume);

  if (average === null) {
    return "本周刚开始练，下周起算周均";
  }

  const mean = `周均 ${formatTonnage(average)}`;
  const change = compareCountedWeeks(points, (point) => point.totalVolume);

  if (!change) {
    return mean;
  }

  if (change.current.workoutCount === 0) {
    return `${mean}，上周没练`;
  }

  if (change.previous.workoutCount === 0) {
    return `${mean}，前一周没练`;
  }

  if (change.ratio === null) {
    return mean;
  }

  const percent = Math.round(change.ratio * 100);

  if (percent === 0) {
    return `${mean}，和前一周差不多`;
  }

  return `${mean}，上周比前一周${percent > 0 ? "多" : "少"} ${Math.abs(percent)}%`;
}

/**
 * The note under the chart that explains the dashed mean line; it says the
 * mean starts at the first workout when the chart shows ended weeks from
 * before it.
 *
 * @param points - Weekly points, oldest first
 * @returns Note, or null when no mean line is drawn
 */
export function weeklyMeanCaption(
  points: readonly WeeklyTrendPoint[],
): string | null {
  const mean = averageCountedWeeks(points, (point) => point.totalVolume);

  // No line is drawn for a missing or zero mean, so there is nothing to explain.
  if (mean === null || mean <= 0) {
    return null;
  }

  return points.some(
    (point) => !point.isCurrentWeek && point.isBeforeFirstWorkout,
  )
    ? "虚线是周均，从你开始练的那周算，不算本周"
    : "虚线是周均，不算本周";
}

/**
 * Axis label under one bar: 本周 for the running week, the week's Monday
 * (11/24) every {@link AXIS_LABEL_EVERY} weeks back from it, blank otherwise.
 *
 * @param points - Weekly points, oldest first
 * @param index - Bar index
 * @returns Label, or undefined for a blank slot
 */
export function weeklyAxisLabel(
  points: readonly WeeklyTrendPoint[],
  index: number,
): string | undefined {
  const point = points[index];

  if (!point) {
    return undefined;
  }

  if (point.isCurrentWeek) {
    return "本周";
  }

  return (points.length - 1 - index) % AXIS_LABEL_EVERY === 0
    ? formatAxisDate(point.startDate)
    : undefined;
}
