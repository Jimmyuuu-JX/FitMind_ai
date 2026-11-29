import type { WeeklyVolumeWeek } from "./weekly-volume-api";

import { formatAxisDate } from "./exercise-progress-model";

/**
 * 进展 → 每周训练 (docs/UI_SPEC.md 4.5.3): weekly-volume buckets as chart
 * points and the conclusion line. The mean and the comparison use completed
 * weeks only; the running week is only highlighted (4.5.4).
 */

export interface WeeklyTrendPoint {
  isCurrentWeek: boolean;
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
 * @returns Points oldest first
 */
export function toWeeklyPoints(
  weeks: readonly WeeklyVolumeWeek[],
  todayKey: string,
): WeeklyTrendPoint[] {
  return weeks.map((week) => ({
    endDate: week.end_date,
    isCurrentWeek: week.start_date <= todayKey && todayKey <= week.end_date,
    setCount: week.set_count,
    startDate: week.start_date,
    totalVolume: week.total_volume,
    workoutCount: week.workout_count,
  }));
}

export interface WeekOverWeek {
  current: WeeklyTrendPoint;
  previous: WeeklyTrendPoint;
  /** Relative change, or null when the previous week had no volume. */
  ratio: number | null;
}

/**
 * Compares the two most recent *completed* weeks.
 *
 * The running week is partial until Sunday, so comparing it with a full
 * week reports a drop every Monday. Skipping it keeps the number honest.
 *
 * @param points - Weekly points, oldest first, the last may be the running week
 * @param pick - Metric to compare
 * @returns Comparison, or null when fewer than two completed weeks exist
 */
export function compareCompletedWeeks(
  points: readonly WeeklyTrendPoint[],
  pick: (point: WeeklyTrendPoint) => number,
): WeekOverWeek | null {
  const completed = points.filter((point) => !point.isCurrentWeek);
  const current = completed.at(-1);
  const previous = completed.at(-2);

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
 * Mean of a metric over completed weeks only (see {@link compareCompletedWeeks}).
 *
 * @param points - Weekly points, oldest first
 * @param pick - Metric to average
 * @returns Mean, or 0 when there is no completed week
 */
export function averageCompletedWeeks(
  points: readonly WeeklyTrendPoint[],
  pick: (point: WeeklyTrendPoint) => number,
): number {
  const completed = points.filter((point) => !point.isCurrentWeek);

  if (completed.length === 0) {
    return 0;
  }

  return (
    completed.reduce((total, point) => total + pick(point), 0) /
    completed.length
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
 * before. Variants: 「和前一周差不多」 at 0%, 「上周没练」, 「前一周没练」, and
 * 「近 12 周还没有训练」 when no bucket has a workout.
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

  const mean = `周均 ${formatTonnage(averageCompletedWeeks(points, (point) => point.totalVolume))}`;
  const change = compareCompletedWeeks(points, (point) => point.totalVolume);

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
