import type { ExerciseProgressSession } from "./exercise-progress-api";
import { LONG_GAP_DAYS } from "./finish-summary-model";
import { daysBetweenKeys } from "./today-model";
import { toWorkoutLocalDateKey } from "./workout-calendar-model";

/**
 * 进展 → 动作进展 (docs/UI_SPEC.md 4.5.1): which state an exercise is in, the
 * one-line conclusion, the 问教练 button and question, and what the chart
 * plots. Pure, so every rule below is pinned by unit tests.
 */

export { LONG_GAP_DAYS };

/** A plateau needs at least this many sessions from the peak to the latest. */
export const PLATEAU_MIN_SESSIONS = 3;

/** …spanning at least this many days. */
export const PLATEAU_MIN_DAYS = 21;

/** The latest at or below this share of the peak is a drop, not a plateau. */
export const DROPPED_RATIO = 0.9;

/** Chart fallback when the 12-week window holds fewer than 2 sessions. */
export const FALLBACK_SESSION_COUNT = 6;

export type ProgressMetric = "weight" | "reps";

export type ProgressStatus =
  | "none"
  | "single"
  | "gap"
  | "dropped"
  | "plateau"
  | "rising"
  | "steady";

export interface ProgressPoint {
  workoutId: string;
  /** Local YYYY-MM-DD of the session. */
  dateKey: string;
  /** Epoch ms, to order same-day sessions and place them on the time axis. */
  time: number;
  value: number;
}

export interface ProgressMark {
  dateKey: string;
  value: number;
}

export interface ProgressModel {
  metric: ProgressMetric;
  /** "kg" for weight, "次" for reps. */
  unit: string;
  status: ProgressStatus;
  conclusion: string;
  buttonLabel: string;
  question: string;
  /** Sessions the chart plots, oldest first; empty when no chart is drawn. */
  points: ProgressPoint[];
  /** Index range in `points` drawn as the plateau band, inclusive. */
  plateau: { from: number; to: number } | null;
  /** 「10月15日之后没有记录」 at the chart's right edge, when lapsed. */
  gapNote: string | null;
  /** Highest value over the whole history, dated by its first occurrence. */
  best: ProgressMark | null;
  latest: ProgressMark | null;
  workoutCount: number;
}

export interface ProgressModelInput {
  exerciseName: string;
  /** All of the exercise's sessions (2000-01-01 to today). */
  sessions: readonly ExerciseProgressSession[];
  /** `totals.workout_count` of the same response. */
  workoutCount: number;
  /** First day of the 12-week window (a Monday), YYYY-MM-DD. */
  windowStartKey: string;
  todayKey: string;
}

/**
 * Builds the 动作进展 card for one exercise.
 *
 * The metric is each session's heaviest set (`max_weight_kg`); an exercise
 * that never recorded a weight uses `max_reps` instead. States are checked in
 * order and the first match wins: lapsed (no session for 14+ days), dropped
 * (10% or more below the peak), plateau, rising, otherwise the latest value. A single session draws no chart.
 *
 * @param input - Exercise name, its sessions and the reference dates
 * @returns Everything the card renders
 */
export function buildProgressModel(input: ProgressModelInput): ProgressModel {
  const metric: ProgressMetric = input.sessions.some(
    (session) => (session.max_weight_kg ?? 0) > 0,
  )
    ? "weight"
    : "reps";
  const unit = metric === "weight" ? "kg" : "次";
  const all = input.sessions
    .map(
      (session): ProgressPoint => ({
        dateKey: toWorkoutLocalDateKey(new Date(session.performed_at)),
        time: Date.parse(session.performed_at),
        value:
          metric === "weight"
            ? (session.max_weight_kg ?? 0)
            : (session.max_reps ?? 0),
        workoutId: session.workout_id,
      }),
    )
    .sort(
      (left, right) =>
        left.time - right.time || left.workoutId.localeCompare(right.workoutId),
    );
  const name = input.exerciseName;
  const latestPoint = all.at(-1);
  const base = {
    best: findBest(all),
    gapNote: null,
    latest: latestPoint
      ? { dateKey: latestPoint.dateKey, value: latestPoint.value }
      : null,
    metric,
    plateau: null,
    unit,
    workoutCount: input.workoutCount,
  };
  const planQuestion = `${name}下周怎么排？`;

  if (!latestPoint || all.length === 1) {
    return {
      ...base,
      buttonLabel: "下周怎么排",
      conclusion: latestPoint ? "再记一次就能画出走势" : "还没有记过这个动作",
      points: [],
      question: planQuestion,
      status: latestPoint ? "single" : "none",
    };
  }

  const inWindow = all.filter((point) => point.dateKey >= input.windowStartKey);
  const points =
    inWindow.length >= 2 ? inWindow : all.slice(-FALLBACK_SESSION_COUNT);
  const first = points[0] ?? latestPoint;
  const sinceLatest = daysBetweenKeys(latestPoint.dateKey, input.todayKey);

  if (sinceLatest >= LONG_GAP_DAYS) {
    const weeks = Math.max(2, Math.floor(sinceLatest / 7));
    const conclusion = `${weeks} 周没练了`;

    return {
      ...base,
      buttonLabel: "怎么补回来",
      conclusion,
      gapNote: `${formatChineseDate(latestPoint.dateKey, input.todayKey)}之后没有记录`,
      points,
      question: `${name} ${conclusion}，怎么补回来？`,
      status: "gap",
    };
  }

  const peak = Math.max(...points.map((point) => point.value));
  const peakIndex = points.findIndex((point) => point.value === peak);
  const peakPoint = points[peakIndex];
  const plateauDays = peakPoint
    ? daysBetweenKeys(peakPoint.dateKey, latestPoint.dateKey)
    : 0;

  if (latestPoint.value <= peak * DROPPED_RATIO && latestPoint.value < peak) {
    const conclusion = `最近一次 ${formatProgressValue(latestPoint.value)} ${unit}，之前到过 ${formatProgressValue(peak)} ${unit}`;

    return {
      ...base,
      buttonLabel: "怎么练回来",
      conclusion,
      points,
      question: `${name} ${conclusion}，怎么练回来？`,
      status: "dropped",
    };
  }

  if (
    peakPoint &&
    points.length - peakIndex >= PLATEAU_MIN_SESSIONS &&
    plateauDays >= PLATEAU_MIN_DAYS
  ) {
    const conclusion = `${Math.round(plateauDays / 7)} 周停在 ${formatProgressValue(peak)} ${unit}`;

    return {
      ...base,
      buttonLabel: "怎么突破",
      conclusion,
      plateau: { from: peakIndex, to: points.length - 1 },
      points,
      question: `${name} ${conclusion}，怎么突破？`,
      status: "plateau",
    };
  }

  if (latestPoint.value > first.value) {
    const weeks = Math.max(
      1,
      Math.round(daysBetweenKeys(first.dateKey, latestPoint.dateKey) / 7),
    );
    const conclusion = `${weeks} 周涨了 ${formatProgressValue(latestPoint.value - first.value)} ${unit}`;

    return {
      ...base,
      buttonLabel: "下周怎么排",
      conclusion,
      points,
      question: `${name} ${conclusion}，下周怎么排？`,
      status: "rising",
    };
  }

  return {
    ...base,
    buttonLabel: "下周怎么排",
    conclusion: `最近一次 ${formatProgressValue(latestPoint.value)} ${unit}`,
    points,
    question: planQuestion,
    status: "steady",
  };
}

function findBest(points: readonly ProgressPoint[]): ProgressMark | null {
  let best: ProgressPoint | null = null;

  for (const point of points) {
    if (best === null || point.value > best.value) {
      best = point;
    }
  }

  return best ? { dateKey: best.dateKey, value: best.value } : null;
}

/** 77.5 → "77.5", 80 → "80", 2.25 → "2.25"; float noise is dropped. */
export function formatProgressValue(value: number): string {
  return `${Number(value.toFixed(2))}`;
}

/**
 * 「10月15日」, with the year in front when it is not this year.
 *
 * @param dateKey - YYYY-MM-DD
 * @param todayKey - Today's YYYY-MM-DD, to decide whether the year is shown
 * @returns Chinese date label
 */
export function formatChineseDate(dateKey: string, todayKey: string): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const label = `${month}月${day}日`;

  return dateKey.slice(0, 4) === todayKey.slice(0, 4)
    ? label
    : `${year}年${label}`;
}

/** Axis label for a date: 11/24, 9/7. */
export function formatAxisDate(dateKey: string): string {
  const [, month, day] = dateKey.split("-").map(Number);

  return `${month}/${day}`;
}
