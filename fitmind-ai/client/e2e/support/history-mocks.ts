import type { Page } from "@playwright/test";

import { installEmptyAuthenticatedApp, jsonData } from "./core-ui-state-mocks";
import {
  BENCH_ID,
  DEADLIFT_ID,
  LIBRARY,
  ROW_ID,
  SQUAT_ID,
} from "./training-session-mocks";

/**
 * Server-shaped fixtures for the 记录 page: a cursor-paged list (newest first,
 * `performed_at DESC, id DESC`, base64 JSON cursor) spanning three months, with
 * the values that only show up on real data: a Sunday, a five-session day, no
 * notes, equal start and end, warm-up sets with RPE, and 1 / 2 / 3 exercises.
 *
 * 2026-11-28 is a Saturday, so 11-22 and 11-01 are Sundays.
 */

/** The "today" the 记录 tests pin the page clock to. */
export const HISTORY_NOW = new Date(2026, 10, 28, 12, 0);

export type HistoryKind = "push" | "pull" | "leg";

const MUSCLES: Record<HistoryKind, string[]> = {
  leg: ["quads", "glutes"],
  pull: ["lats", "biceps"],
  push: ["chest", "triceps"],
};

interface Spec {
  /** [month 1-12, day, hour, minute] in 2026, local time. */
  at: [number, number, number, number];
  duration?: number | null;
  exercises: string[];
  key: string;
  kind: HistoryKind;
  notes?: string | null;
  repsPerSet?: number;
  /** Warm-up first set and RPE on the working sets. */
  rich?: boolean;
  setsPerExercise?: number;
  /** Start at performed_at, end this many minutes later (0: same instant). */
  span?: number;
}

const SPECS: Spec[] = [
  {
    at: [11, 28, 7, 30],
    duration: 52,
    exercises: [BENCH_ID, ROW_ID, DEADLIFT_ID],
    key: "nov28",
    kind: "push",
  },
  {
    at: [11, 25, 18, 0],
    duration: 40,
    exercises: [ROW_ID, DEADLIFT_ID],
    key: "nov25",
    kind: "pull",
  },
  {
    at: [11, 22, 10, 0],
    duration: 75,
    exercises: [SQUAT_ID],
    key: "nov22",
    kind: "leg",
  },
  ...(["push", "pull", "leg", "push", "pull"] as const).map(
    (kind, index): Spec => ({
      at: [11, 20, 7 + index * 2, 30],
      duration: 30,
      exercises: [BENCH_ID],
      key: `nov20-${index + 1}`,
      kind,
    }),
  ),
  {
    at: [11, 17, 20, 0],
    exercises: [ROW_ID],
    key: "nov17",
    kind: "pull",
    span: 0,
  },
  {
    at: [11, 10, 9, 0],
    duration: 60,
    exercises: [BENCH_ID, ROW_ID],
    key: "nov10",
    kind: "push",
    notes: "胸肩训练",
    rich: true,
  },
  {
    at: [11, 3, 8, 0],
    duration: 45,
    exercises: [SQUAT_ID, DEADLIFT_ID],
    key: "nov03",
    kind: "leg",
  },
  {
    at: [11, 1, 9, 0],
    duration: 25,
    exercises: [BENCH_ID],
    key: "nov01",
    kind: "push",
  },
  ...[30, 28, 26, 24, 22, 20, 18, 16, 14, 12].map(
    (day, index): Spec => ({
      at: [10, day, 9, 0],
      duration: 50,
      exercises: [SQUAT_ID],
      key: `oct${day}`,
      kind: ["leg", "push", "pull"][index % 3] as HistoryKind,
    }),
  ),
  {
    at: [9, 2, 9, 0],
    duration: 20,
    exercises: [SQUAT_ID],
    key: "sep02",
    kind: "leg",
    repsPerSet: 4,
    setsPerExercise: 2,
  },
];

export interface HistoryWorkout {
  detail: {
    duration_minutes: number | null;
    ended_at: string | null;
    id: string;
    notes: string | null;
    performed_at: string;
    sets: Array<Record<string, unknown>>;
    started_at: string | null;
  };
  key: string;
  kind: HistoryKind;
  summary: Record<string, unknown>;
  totalVolume: number;
}

function build(spec: Spec, index: number): HistoryWorkout {
  const [month, day, hour, minute] = spec.at;
  const performed = new Date(2026, month - 1, day, hour, minute);
  const id = `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;
  const sets = spec.exercises.flatMap((exerciseId, exIndex) =>
    Array.from({ length: spec.setsPerExercise ?? 3 }, (_, setIndex) => {
      const isWarmup = Boolean(spec.rich) && exIndex === 0 && setIndex === 0;

      return {
        // Logged one by one, in the spec's exercise order.
        created_at: new Date(
          performed.getTime() + (exIndex * 10 + setIndex) * 60_000,
        ).toISOString(),
        exercise_id: exerciseId,
        id: `${id.slice(0, -4)}${String(exIndex * 10 + setIndex).padStart(4, "0")}`,
        is_warmup: isWarmup,
        notes: null,
        reps: isWarmup ? 8 : (spec.repsPerSet ?? 5),
        rpe: spec.rich && !isWarmup ? 8 : null,
        set_index: setIndex + 1,
        weight_kg: isWarmup ? 40 : 100,
      };
    }),
  );
  const totalVolume = sets.reduce(
    (sum, set) => sum + set.weight_kg * set.reps,
    0,
  );
  const hasSpan = spec.span !== undefined;
  const detail = {
    duration_minutes: hasSpan ? (spec.span ?? null) : (spec.duration ?? null),
    ended_at: hasSpan
      ? new Date(performed.getTime() + (spec.span ?? 0) * 60_000).toISOString()
      : null,
    id,
    notes: spec.notes ?? null,
    performed_at: performed.toISOString(),
    sets,
    started_at: hasSpan ? performed.toISOString() : null,
  };

  return {
    detail,
    key: spec.key,
    kind: spec.kind,
    summary: {
      duration_minutes: detail.duration_minutes,
      ended_at: detail.ended_at,
      // Server order: earliest-logged exercise first.
      exercise_ids: [...new Set(spec.exercises)],
      id,
      muscle_groups: MUSCLES[spec.kind],
      notes: detail.notes,
      performed_at: detail.performed_at,
      sets_count: sets.length,
      started_at: detail.started_at,
      total_volume: totalVolume,
    },
    totalVolume,
  };
}

export const HISTORY_WORKOUTS: HistoryWorkout[] = SPECS.map(build);

/** One seeded workout by its key ("nov28", "nov20-3", "oct30", ...). */
export function historyWorkout(key: string): HistoryWorkout {
  const found = HISTORY_WORKOUTS.find((workout) => workout.key === key);

  if (!found) {
    throw new Error(`No seeded workout ${key}`);
  }

  return found;
}

/** Sum of the seeded total weight (kg) of one month (zero-based month index). */
export function historyMonthVolume(monthIndex: number): number {
  return HISTORY_WORKOUTS.filter(
    (workout) =>
      new Date(String(workout.summary.performed_at)).getMonth() === monthIndex,
  ).reduce((sum, workout) => sum + workout.totalVolume, 0);
}

export interface HistoryMocks {
  deleteRequests: string[];
  /** Make the next deletes answer 500. */
  failDelete: boolean;
  /** The `cursor` query of every list request, in order. */
  listCursors: Array<string | null>;
  workouts: Map<string, HistoryWorkout>;
}

function cursorOf(workout: HistoryWorkout): string {
  return Buffer.from(
    JSON.stringify({
      id: workout.detail.id,
      performed_at: workout.detail.performed_at,
    }),
  ).toString("base64");
}

function newestFirst(left: HistoryWorkout, right: HistoryWorkout): number {
  return (
    Date.parse(right.detail.performed_at) -
      Date.parse(left.detail.performed_at) ||
    right.detail.id.localeCompare(left.detail.id)
  );
}

/**
 * An authenticated app whose workout list pages by cursor, whose details hold
 * real sets and whose delete removes the workout (or fails on request).
 */
export async function installHistoryApp(page: Page): Promise<HistoryMocks> {
  await installEmptyAuthenticatedApp(page);

  const mocks: HistoryMocks = {
    deleteRequests: [],
    failDelete: false,
    listCursors: [],
    workouts: new Map(
      HISTORY_WORKOUTS.map((workout) => [workout.detail.id, workout]),
    ),
  };

  await page.route("**/api/exercises**", (route) =>
    route.fulfill(jsonData({ items: LIBRARY })),
  );
  await page.route(/\/api\/workouts(\/[^/?]+)?(\?.*)?$/, (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const workoutId = url.pathname.match(/^\/api\/workouts\/([^/]+)$/)?.[1];

    if (workoutId) {
      const workout = mocks.workouts.get(workoutId);

      if (request.method() === "DELETE") {
        mocks.deleteRequests.push(workoutId);

        if (mocks.failDelete) {
          return route.fulfill(jsonData("delete unavailable", 500));
        }

        mocks.workouts.delete(workoutId);

        return route.fulfill(jsonData({ deleted: true, id: workoutId }));
      }

      return workout
        ? route.fulfill(jsonData({ workout: workout.detail }))
        : route.fulfill(jsonData("not found", 404));
    }

    const cursor = url.searchParams.get("cursor");
    const limit = Number(url.searchParams.get("limit") ?? 20);
    const ordered = [...mocks.workouts.values()].sort(newestFirst);
    const start = cursor
      ? ordered.findIndex((workout) => cursorOf(workout) === cursor) + 1
      : 0;
    const items = ordered.slice(start, start + limit);
    const hasMore = start + limit < ordered.length;
    const last = items[items.length - 1];

    mocks.listCursors.push(cursor);

    return route.fulfill(
      jsonData({
        items: items.map((workout) => workout.summary),
        next_cursor: hasMore && last ? cursorOf(last) : null,
      }),
    );
  });

  return mocks;
}
