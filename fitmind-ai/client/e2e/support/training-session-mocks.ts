import type { Page, Route } from "@playwright/test";

import { installEmptyAuthenticatedApp, jsonData } from "./core-ui-state-mocks";

/**
 * Server-shaped fixtures for the training page: exercises carry several
 * muscles with contribution weights, exercise-progress sessions arrive oldest
 * first with their workout ids, and workout details hold real set rows.
 */

export const SQUAT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const ROW_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
export const BENCH_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
export const DEADLIFT_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
/** The newest workout with squats and rows. */
export const LATEST_WORKOUT_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
/** An older workout with squats, which must not be the 「上次」. */
export const OLD_WORKOUT_ID = "ffffffff-ffff-4fff-8fff-ffffffffffff";

/** Local 09:00 on the day `daysAgo` days before today. */
export function localDay(daysAgo: number): string {
  const now = new Date();

  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - daysAgo,
    9,
    0,
  ).toISOString();
}

function muscle(code: string, weight: number, isPrimary: boolean) {
  return { code, contribution_weight: weight, is_primary: isPrimary };
}

export const LIBRARY = [
  {
    code: "back_squat_barbell",
    common_mistakes_zh: [],
    equipment: "barbell",
    equipment_notes_zh: null,
    id: SQUAT_ID,
    movement_pattern: "squat",
    muscles: [
      muscle("quads", 0.5, true),
      muscle("glutes", 0.3, true),
      muscle("hamstrings", 0.2, false),
    ],
    name_en: "Barbell Back Squat",
    name_zh: "杠铃深蹲",
    technique_cues_zh: ["膝盖跟脚尖同向"],
  },
  {
    code: "bent_over_row_barbell",
    common_mistakes_zh: [],
    equipment: "barbell",
    equipment_notes_zh: null,
    id: ROW_ID,
    movement_pattern: "horizontal_pull",
    muscles: [
      muscle("lats", 0.45, true),
      muscle("upper_back", 0.35, true),
      muscle("rear_delts", 0.2, false),
    ],
    name_en: "Barbell Bent-Over Row",
    name_zh: "杠铃划船",
    technique_cues_zh: [],
  },
  {
    code: "bench_press_barbell",
    common_mistakes_zh: [],
    equipment: "barbell",
    equipment_notes_zh: null,
    id: BENCH_ID,
    movement_pattern: "horizontal_push",
    muscles: [
      muscle("chest", 0.6, true),
      muscle("front_delts", 0.2, false),
      muscle("triceps", 0.2, false),
    ],
    name_en: "Barbell Bench Press",
    name_zh: "杠铃卧推",
    technique_cues_zh: [],
  },
  {
    code: "deadlift_barbell",
    common_mistakes_zh: [],
    equipment: "barbell",
    equipment_notes_zh: null,
    id: DEADLIFT_ID,
    movement_pattern: "hinge",
    muscles: [
      muscle("hamstrings", 0.35, true),
      muscle("glutes", 0.35, true),
      muscle("upper_back", 0.3, false),
    ],
    name_en: "Barbell Deadlift",
    name_zh: "杠铃硬拉",
    technique_cues_zh: [],
  },
];

function workoutSet(
  workoutId: string,
  exerciseId: string,
  setIndex: number,
  weightKg: number,
  reps: number,
  daysAgo: number,
) {
  return {
    created_at: localDay(daysAgo),
    exercise_id: exerciseId,
    id: `${workoutId.slice(0, 8)}-${exerciseId.slice(0, 4)}-${setIndex}`,
    is_warmup: false,
    notes: null,
    reps,
    rpe: 8,
    set_index: setIndex,
    weight_kg: weightKg,
  };
}

export const WORKOUT_DETAILS: Record<string, unknown> = {
  [LATEST_WORKOUT_ID]: {
    duration_minutes: 50,
    ended_at: null,
    id: LATEST_WORKOUT_ID,
    notes: null,
    performed_at: localDay(7),
    sets: [
      workoutSet(LATEST_WORKOUT_ID, SQUAT_ID, 1, 100, 5, 7),
      workoutSet(LATEST_WORKOUT_ID, SQUAT_ID, 2, 100, 5, 7),
      workoutSet(LATEST_WORKOUT_ID, SQUAT_ID, 3, 100, 5, 7),
      workoutSet(LATEST_WORKOUT_ID, ROW_ID, 1, 60, 10, 7),
      workoutSet(LATEST_WORKOUT_ID, ROW_ID, 2, 60, 10, 7),
    ],
    started_at: null,
  },
  [OLD_WORKOUT_ID]: {
    duration_minutes: 45,
    ended_at: null,
    id: OLD_WORKOUT_ID,
    notes: null,
    performed_at: localDay(40),
    sets: [
      workoutSet(OLD_WORKOUT_ID, SQUAT_ID, 1, 90, 6, 40),
      workoutSet(OLD_WORKOUT_ID, SQUAT_ID, 2, 90, 6, 40),
    ],
    started_at: null,
  },
};

function progressSession(workoutId: string, daysAgo: number, setCount: number) {
  return {
    estimated_1rm_kg: 116.7,
    max_reps: 5,
    max_weight_kg: 100,
    performed_at: localDay(daysAgo),
    set_count: setCount,
    set_ids: [],
    total_reps: setCount * 5,
    total_volume: setCount * 500,
    workout_id: workoutId,
  };
}

/** Sessions per exercise, oldest first, as the server sends them. */
const PROGRESS_SESSIONS: Record<string, unknown[]> = {
  [BENCH_ID]: [],
  [ROW_ID]: [progressSession(LATEST_WORKOUT_ID, 7, 2)],
  [SQUAT_ID]: [
    progressSession(OLD_WORKOUT_ID, 40, 2),
    progressSession(LATEST_WORKOUT_ID, 7, 3),
  ],
};

export interface TrainingMocks {
  detailRequests: string[];
  progressRequests: URLSearchParams[];
  writes: Array<{ body: unknown; method: string; url: string }>;
}

export interface TrainingMockOptions {
  /** Workout summaries for the list (empty: a new user). */
  workouts?: unknown[] | undefined;
}

/**
 * An authenticated app with the library, history and write endpoints the
 * training page uses. 杠铃硬拉's history request fails.
 */
export async function installTrainingApp(
  page: Page,
  options: TrainingMockOptions = {},
): Promise<TrainingMocks> {
  await installEmptyAuthenticatedApp(page);

  const mocks: TrainingMocks = {
    detailRequests: [],
    progressRequests: [],
    writes: [],
  };

  await page.route("**/api/exercises**", (route) =>
    route.fulfill(jsonData({ items: LIBRARY })),
  );
  await page.route("**/api/training/exercise-progress?**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const exerciseId = query.get("exercise_id") ?? "";
    mocks.progressRequests.push(query);

    if (exerciseId === DEADLIFT_ID) {
      return route.fulfill(jsonData("history unavailable", 500));
    }

    return route.fulfill(
      jsonData({
        evidence: { calculation_rules: [], set_ids: [], workout_ids: [] },
        exercise: { exercise_id: exerciseId, exercise_name: null },
        range: {
          end_date: query.get("end_date"),
          start_date: query.get("start_date"),
        },
        sessions: PROGRESS_SESSIONS[exerciseId] ?? [],
        totals: {
          estimated_1rm_kg: null,
          max_reps: null,
          max_weight_kg: null,
          set_count: 0,
          total_reps: 0,
          total_volume: 0,
          workout_count: 0,
        },
      }),
    );
  });
  await page.route(/\/api\/(workouts|sets)(\/.*)?(\?.*)?$/, (route: Route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());

    if (request.method() !== "GET") {
      mocks.writes.push({
        body: request.postDataJSON() as unknown,
        method: request.method(),
        url: pathname,
      });

      return route.fulfill(jsonData({ workout: {} }));
    }

    const detailId = pathname.match(/^\/api\/workouts\/([^/]+)$/)?.[1];

    if (detailId) {
      mocks.detailRequests.push(detailId);
      const detail = WORKOUT_DETAILS[detailId];

      return detail
        ? route.fulfill(jsonData({ workout: detail }))
        : route.fulfill(jsonData("not found", 404));
    }

    return route.fulfill(
      jsonData({ items: options.workouts ?? [], next_cursor: null }),
    );
  });

  return mocks;
}

export function summary(id: string, daysAgo: number, muscles: string[]) {
  return {
    duration_minutes: 50,
    ended_at: null,
    id,
    muscle_groups: muscles,
    notes: null,
    performed_at: localDay(daysAgo),
    sets_count: 5,
    started_at: null,
  };
}
