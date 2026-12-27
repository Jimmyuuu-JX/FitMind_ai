import type {
  WorkoutDetailDto,
  WorkoutSummaryDto,
} from "../../../../shared/src/training";
import type { TrainingTypeKey } from "../../theme/tokens";
import type {
  PlannedWorkoutExercise,
  PlannedWorkoutWithAdherence,
} from "../assistant/planned-workout-api";
import { startOfWeek } from "./analysis-range";
import { getWorkoutName, getWorkoutTrainingType } from "./body-part";
import { toWorkoutLocalDateKey } from "./workout-calendar-model";
import {
  formatWorkoutDuration,
  getWorkoutMinutes,
  groupWorkoutSets,
} from "./workout-detail-model";

/**
 * Everything the 今天 page shows, computed from data that is already loaded
 * (docs/UI_SPEC.md 4.1). Pure: no fetching, no globals. Every date is a
 * device-local calendar day.
 */

/** The three types the page can suggest. */
export type SuggestedType = "leg" | "push" | "pull";

export const TRAINING_TYPE_LABELS: Record<TrainingTypeKey, string> = {
  leg: "腿",
  other: "其他",
  pull: "拉",
  push: "推",
  upper: "上肢",
};

/** Tie-break order when several types have gone equally long untrained. */
const SUGGESTION_ORDER: readonly SuggestedType[] = ["leg", "push", "pull"];

/** Fewest back-to-back upper-body sessions that earn a note on the reason. */
const UPPER_STREAK_NOTE_MIN = 3;

const WEEKDAY_NAMES = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

/** Where the 「开始后会练什么」 preview comes from. */
export type SuggestionSource =
  | { exerciseNames: string[]; kind: "plan"; sets: number }
  | { kind: "history"; workoutId: string };

export interface TodaySuggestion {
  reason: string | null;
  /** Null when there is nothing to preview (the type was never trained). */
  source: SuggestionSource | null;
  title: string;
}

export type TodayStatus =
  | { status: "new_user" }
  | { status: "done"; workout: WorkoutSummaryDto }
  | { status: "suggestion"; suggestion: TodaySuggestion };

export interface TodayInput {
  now: Date;
  plan: PlannedWorkoutWithAdherence | null;
  /** Loaded workout summaries, newest first. */
  workouts: readonly WorkoutSummaryDto[];
}

/** 5-11 点 早上好, 11-13 中午好, 13-18 下午好, otherwise 晚上好. */
export function getGreeting(now: Date): string {
  const hour = now.getHours();

  if (hour >= 5 && hour < 11) {
    return "早上好";
  }

  if (hour >= 11 && hour < 13) {
    return "中午好";
  }

  return hour >= 13 && hour < 18 ? "下午好" : "晚上好";
}

/** Caption under the greeting, e.g. "11月28日 周六". */
export function formatTodayCaption(now: Date): string {
  return `${now.getMonth() + 1}月${now.getDate()}日 ${WEEKDAY_NAMES[now.getDay()] ?? ""}`;
}

/** Whole local days from one YYYY-MM-DD key to another (later minus earlier). */
export function daysBetweenKeys(fromKey: string, toKey: string): number {
  return Math.round(dayNumber(toKey) - dayNumber(fromKey));
}

function dayNumber(key: string): number {
  const [year = 0, month = 1, day = 1] = key.split("-").map(Number);

  return Date.UTC(year, month - 1, day) / 86_400_000;
}

export function getWorkoutDateKey(workout: WorkoutSummaryDto): string {
  return toWorkoutLocalDateKey(new Date(workout.performed_at));
}

/** Copy sorted newest first, so the rules do not depend on the caller. */
export function sortLatestFirst(
  workouts: readonly WorkoutSummaryDto[],
): WorkoutSummaryDto[] {
  return [...workouts].sort(
    (left, right) =>
      Date.parse(right.performed_at) - Date.parse(left.performed_at),
  );
}

/** The suggested types a session counts as having trained; upper is both. */
export function getCoveredTypes(
  workout: Pick<WorkoutSummaryDto, "muscle_groups" | "name" | "notes">,
): SuggestedType[] {
  const type = getWorkoutTrainingType(workout);

  if (type === "upper") {
    return ["push", "pull"];
  }

  return type === "leg" || type === "push" || type === "pull" ? [type] : [];
}

export interface ActivePlan {
  planned: number;
  /** Planned exercises not yet done (not started or partly done). */
  remaining: Array<{ name: string; sets: number }>;
  trained: number;
}

/**
 * The current plan while it is still valid: active, and its end date (a local
 * YYYY-MM-DD string) is today or later. An expired plan is not shown as this
 * week's.
 */
export function getActivePlan(
  plan: PlannedWorkoutWithAdherence | null,
  now: Date,
): ActivePlan | null {
  if (!plan || plan.status !== "active") {
    return null;
  }

  if (plan.endDate < toWorkoutLocalDateKey(now)) {
    return null;
  }

  const adherence = plan.adherence ?? null;

  return {
    planned: adherence?.planned_exercise_count ?? 0,
    remaining: (adherence?.exercises ?? [])
      .filter(
        (exercise) => exercise.planned_sets > 0 && exercise.status !== "done",
      )
      .map((exercise) => ({
        name: exercise.exercise_name,
        sets: exercise.planned_sets,
      })),
    trained: adherence?.trained_exercise_count ?? 0,
  };
}

/**
 * What 「按计划练」→「开始训练」 puts in the new session: the plan's
 * exercises, in plan order, that are not done yet this week (the same ones
 * the 「开始后会练什么」 preview lists).
 *
 * @param plan - Current plan with adherence
 * @param now - Today
 * @returns Planned exercises to start with; empty without a valid plan
 */
export function getPlanStartExercises(
  plan: PlannedWorkoutWithAdherence | null,
  now: Date,
): PlannedWorkoutExercise[] {
  const active = getActivePlan(plan, now);

  if (!plan || !active) {
    return [];
  }

  const remaining = new Set(active.remaining.map((item) => item.name));
  const planned =
    plan.plan.exercises.length > 0
      ? plan.plan.exercises
      : (plan.plan.sessions ?? []).flatMap((session) => session.exercises);
  const seen = new Set<string>();

  return planned.filter((exercise) => {
    if (
      !remaining.has(exercise.exercise_name) ||
      seen.has(exercise.exercise_name)
    ) {
      return false;
    }

    seen.add(exercise.exercise_name);
    return true;
  });
}

/**
 * Which of the three main cards 今天 shows: a brand-new user, a day already
 * trained, or a suggestion (the plan's unfinished exercises, else the type
 * that has gone longest untrained).
 */
export function buildTodayStatus(input: TodayInput): TodayStatus {
  if (input.workouts.length === 0) {
    return { status: "new_user" };
  }

  const sorted = sortLatestFirst(input.workouts);
  const todayKey = toWorkoutLocalDateKey(input.now);
  const doneToday = sorted.find(
    (workout) => getWorkoutDateKey(workout) === todayKey,
  );

  if (doneToday) {
    return { status: "done", workout: doneToday };
  }

  const plan = getActivePlan(input.plan, input.now);

  if (plan && plan.remaining.length > 0) {
    return {
      status: "suggestion",
      suggestion: {
        reason: `本周计划还有 ${plan.remaining.length} 个动作没练`,
        source: {
          exerciseNames: plan.remaining.map((exercise) => exercise.name),
          kind: "plan",
          sets: plan.remaining.reduce(
            (sum, exercise) => sum + exercise.sets,
            0,
          ),
        },
        title: "按计划练",
      },
    };
  }

  return {
    status: "suggestion",
    suggestion: suggestByRecency(sorted, todayKey),
  };
}

function suggestByRecency(
  sorted: WorkoutSummaryDto[],
  todayKey: string,
): TodaySuggestion {
  const latestByType = new Map<SuggestedType, WorkoutSummaryDto>();

  for (const workout of sorted) {
    for (const type of getCoveredTypes(workout)) {
      if (!latestByType.has(type)) {
        latestByType.set(type, workout);
      }
    }
  }

  let pick: SuggestedType = "leg";
  let pickDays = Number.NEGATIVE_INFINITY;

  for (const type of SUGGESTION_ORDER) {
    const last = latestByType.get(type);
    // A type that never shows up in the loaded records has gone longest.
    const days = last
      ? daysBetweenKeys(getWorkoutDateKey(last), todayKey)
      : Number.POSITIVE_INFINITY;

    if (days > pickDays) {
      pick = type;
      pickDays = days;
    }
  }

  const picked = latestByType.get(pick);

  return {
    reason: buildReason(pick, pickDays, sorted),
    source: picked ? { kind: "history", workoutId: picked.id } : null,
    title: `练${TRAINING_TYPE_LABELS[pick]}`,
  };
}

/** Null when the days cannot be worked out: no reason beats an invented one. */
function buildReason(
  type: SuggestedType,
  days: number,
  sorted: WorkoutSummaryDto[],
): string | null {
  const label = TRAINING_TYPE_LABELS[type];
  let reason: string;

  if (days === Number.POSITIVE_INFINITY) {
    reason = `最近的记录里还没练过${label}`;
  } else if (days >= 1) {
    reason = `上次练${label}是 ${days} 天前`;
  } else {
    return null;
  }

  if (type === "leg") {
    const streak = countUpperStreak(sorted);

    if (streak >= UPPER_STREAK_NOTE_MIN) {
      reason += `，上肢已经连练 ${streak} 次`;
    }
  }

  return reason;
}

/** Back-to-back most recent sessions that were push, pull or upper. */
function countUpperStreak(sorted: WorkoutSummaryDto[]): number {
  let streak = 0;

  for (const workout of sorted) {
    const type = getWorkoutTrainingType(workout);

    if (type !== "push" && type !== "pull" && type !== "upper") {
      break;
    }

    streak += 1;
  }

  return streak;
}

export interface StartPreview {
  /** First line: up to three exercise names, then 「等 N 个动作」 past that. */
  exercises: string;
  /** Second line: the counts, and whether last time's weights are filled in. */
  summary: string;
}

/** Most exercise names the preview spells out. */
const PREVIEW_NAME_LIMIT = 3;

/**
 * The 「开始后会练什么」 block. A history preview needs that workout's detail and
 * the exercise names; with either missing there is no preview rather than a
 * half-true one.
 *
 * @param source - Where the suggestion's exercises come from
 * @param detail - Detail of the source workout, once loaded
 * @param exerciseNames - Display names by exercise id
 * @returns The two preview lines, or null
 */
export function buildStartPreview(
  source: SuggestionSource | null,
  detail: WorkoutDetailDto | null,
  exerciseNames: Map<string, string>,
): StartPreview | null {
  if (!source) {
    return null;
  }

  if (source.kind === "plan") {
    if (source.exerciseNames.length === 0) {
      return null;
    }

    return {
      exercises: joinExerciseNames(source.exerciseNames),
      summary: `${source.exerciseNames.length} 个动作 · ${source.sets} 组`,
    };
  }

  if (!detail || detail.id !== source.workoutId || detail.sets.length === 0) {
    return null;
  }

  const groups = groupWorkoutSets(detail.sets, exerciseNames);
  const knownNames = groups
    .filter((group) => exerciseNames.has(group.exerciseId))
    .map((group) => group.exerciseName);

  if (knownNames.length === 0) {
    return null;
  }

  return {
    exercises: joinExerciseNames(knownNames, groups.length),
    summary: `${groups.length} 个动作 · ${detail.sets.length} 组 · 已按上次的重量填好`,
  };
}

function joinExerciseNames(names: string[], total = names.length): string {
  const shown = names.slice(0, PREVIEW_NAME_LIMIT).join(" · ");

  return total > PREVIEW_NAME_LIMIT ? `${shown} 等 ${total} 个动作` : shown;
}

export interface WeekDay {
  dateKey: string;
  isToday: boolean;
  /** 一 … 日 */
  label: string;
  trained: boolean;
}

export interface WeekSummary {
  /** Monday to Sunday of the week containing today. */
  days: WeekDay[];
  /** Null without a valid plan that has exercises. */
  plan: { planned: number; trained: number } | null;
  trainedDays: number;
}

const WEEK_LABELS = ["一", "二", "三", "四", "五", "六", "日"];

/** The 本周 card: which days of this Monday-to-Sunday week had a session. */
export function buildWeek(input: TodayInput): WeekSummary {
  const { now } = input;
  const todayKey = toWorkoutLocalDateKey(now);
  const trainedKeys = new Set(input.workouts.map(getWorkoutDateKey));
  const monday = startOfWeek(now);
  const days = WEEK_LABELS.map((label, index): WeekDay => {
    const dateKey = toWorkoutLocalDateKey(
      new Date(
        monday.getFullYear(),
        monday.getMonth(),
        monday.getDate() + index,
      ),
    );

    return {
      dateKey,
      isToday: dateKey === todayKey,
      label,
      trained: trainedKeys.has(dateKey),
    };
  });
  const plan = getActivePlan(input.plan, now);

  return {
    days,
    plan:
      plan && plan.planned > 0
        ? { planned: plan.planned, trained: plan.trained }
        : null,
    trainedDays: days.filter((day) => day.trained).length,
  };
}

export interface RecentWorkoutRow {
  dateLabel: string;
  id: string;
  subtitle: string;
  title: string;
  type: TrainingTypeKey;
}

/** How many sessions 最近训练 lists. */
const RECENT_LIMIT = 3;

/**
 * The 最近训练 rows. The list endpoint carries no exercise names, so the title
 * is the note (or the type when there is none) and the line under it is the
 * set count and duration.
 */
export function buildRecentWorkouts(
  workouts: readonly WorkoutSummaryDto[],
  now: Date,
): RecentWorkoutRow[] {
  const todayKey = toWorkoutLocalDateKey(now);

  return sortLatestFirst(workouts)
    .slice(0, RECENT_LIMIT)
    .map((workout) => {
      const type = getWorkoutTrainingType(workout);
      const duration = formatWorkoutDuration(getWorkoutMinutes(workout));

      return {
        dateLabel: formatRelativeDate(getWorkoutDateKey(workout), todayKey),
        id: workout.id,
        subtitle: duration
          ? `${workout.sets_count} 组 · ${duration}`
          : `${workout.sets_count} 组`,
        title: getWorkoutName(workout) || TRAINING_TYPE_LABELS[type],
        type,
      };
    });
}

/** 今天 / 昨天 / 11月25日. */
function formatRelativeDate(dateKey: string, todayKey: string): string {
  const days = daysBetweenKeys(dateKey, todayKey);

  if (days === 0) {
    return "今天";
  }

  if (days === 1) {
    return "昨天";
  }

  const [, month = "1", day = "1"] = dateKey.split("-");

  return `${Number(month)}月${Number(day)}日`;
}

/**
 * The line under 「今天练完了」: type, number of exercises, minutes. The list
 * endpoint has no exercise count, so that part appears once the detail is in.
 */
export function buildDoneSummary(
  workout: WorkoutSummaryDto,
  detail: WorkoutDetailDto | null,
): string {
  const exerciseCount =
    detail && detail.id === workout.id
      ? new Set(detail.sets.map((set) => set.exercise_id)).size
      : 0;
  const duration = formatWorkoutDuration(getWorkoutMinutes(workout));

  return [
    TRAINING_TYPE_LABELS[getWorkoutTrainingType(workout)],
    exerciseCount > 0 ? `${exerciseCount} 个动作` : null,
    duration,
  ]
    .filter(Boolean)
    .join(" · ");
}
