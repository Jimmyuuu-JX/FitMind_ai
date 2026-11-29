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

/** Local `hour`:00 (default 09:00) on the day `daysAgo` days before today. */
export function localDay(daysAgo: number, hour = 9): string {
  const now = new Date();

  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - daysAgo,
    hour,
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

/** One exercise-progress session at 100 kg × 5. */
export function progressSession(
  workoutId: string,
  daysAgo: number,
  setCount: number,
  hour = 9,
) {
  return {
    estimated_1rm_kg: 116.7,
    max_reps: 5,
    max_weight_kg: 100,
    performed_at: localDay(daysAgo, hour),
    set_count: setCount,
    set_ids: [],
    total_reps: setCount * 5,
    total_volume: setCount * 500,
    workout_id: workoutId,
  };
}

/** Sessions per exercise, oldest first, as the server sends them. */
const PROGRESS_SESSIONS: Record<
  string,
  Array<ReturnType<typeof progressSession>>
> = {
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
  /** Workouts by id: the seeded ones plus whatever the page saved. */
  workouts: Map<string, MockWorkout>;
  writes: Array<{ body: unknown; method: string; url: string }>;
}

export interface TrainingMockOptions {
  /** Seeded exercise-progress sessions per exercise, replacing the defaults. */
  progressSessions?:
    | Record<string, Array<ReturnType<typeof progressSession>>>
    | undefined;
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
    workouts: new Map(
      Object.entries(
        structuredClone(WORKOUT_DETAILS) as Record<string, MockWorkout>,
      ),
    ),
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
        sessions: sessionsFor(
          mocks.workouts,
          exerciseId,
          options.progressSessions ?? PROGRESS_SESSIONS,
        ),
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
      const body = request.postDataJSON() as Record<string, unknown> | null;

      mocks.writes.push({ body, method: request.method(), url: pathname });
      const result = applyWrite(
        mocks.workouts,
        request.method(),
        pathname,
        body,
      );

      return route.fulfill(jsonData(result.data, result.status));
    }

    const detailId = pathname.match(/^\/api\/workouts\/([^/]+)$/)?.[1];

    if (detailId) {
      mocks.detailRequests.push(detailId);
      const detail = mocks.workouts.get(detailId);

      return detail
        ? route.fulfill(jsonData({ workout: detail }))
        : route.fulfill(jsonData("not found", 404));
    }

    return route.fulfill(
      jsonData({
        items: [...savedSummaries(mocks.workouts), ...(options.workouts ?? [])],
        next_cursor: null,
      }),
    );
  });

  return mocks;
}

/** One set row of a mock workout, as the server stores it. */
export interface MockSet {
  created_at: string;
  exercise_id: string;
  id: string;
  is_warmup: boolean;
  notes: string | null;
  reps: number;
  rpe: number | null;
  set_index: number;
  weight_kg: number;
}

/** A workout the mock server holds: writes change it, reads return it. */
export interface MockWorkout {
  duration_minutes: number | null;
  ended_at: string | null;
  id: string;
  notes: string | null;
  performed_at: string;
  sets: MockSet[];
  started_at: string | null;
}

interface SetBody {
  exercise_id: string;
  is_warmup?: boolean;
  notes?: string;
  reps: number;
  rpe?: number;
  set_index: number;
  weight_kg: number;
}

type WorkoutBody = Partial<
  Pick<
    MockWorkout,
    "duration_minutes" | "ended_at" | "notes" | "performed_at" | "started_at"
  >
> & { sets?: SetBody[] };

const SEEDED_IDS = new Set(Object.keys(WORKOUT_DETAILS));
let idCounter = 0;

function nextId(): number {
  idCounter += 1;

  return idCounter;
}

function newSet(input: SetBody): MockSet {
  return {
    created_at: new Date().toISOString(),
    exercise_id: input.exercise_id,
    id: `new-set-${nextId()}`,
    is_warmup: input.is_warmup ?? false,
    notes: input.notes ?? null,
    reps: input.reps,
    rpe: input.rpe ?? null,
    set_index: input.set_index,
    weight_kg: input.weight_kg,
  };
}

/**
 * The write endpoints, as the server answers them: a created or changed
 * workout comes back whole with every set's id, a set patch returns the set,
 * a delete returns {deleted, id}. Unknown ids are a 404.
 */
export function applyWrite(
  workouts: Map<string, MockWorkout>,
  method: string,
  pathname: string,
  body: Record<string, unknown> | null,
): { data: unknown; status?: number } {
  const input = (body ?? {}) as WorkoutBody & Partial<SetBody>;
  const patch = (body ?? {}) as Record<string, unknown>;
  const notFound = { data: "not found", status: 404 };

  if (method === "POST" && pathname === "/api/workouts") {
    const workout: MockWorkout = {
      duration_minutes: input.duration_minutes ?? null,
      ended_at: input.ended_at ?? null,
      id: `00000000-0000-4000-8000-${String(nextId()).padStart(12, "0")}`,
      notes: input.notes ?? null,
      performed_at: input.performed_at ?? new Date().toISOString(),
      sets: (input.sets ?? []).map(newSet),
      started_at: input.started_at ?? null,
    };

    workouts.set(workout.id, workout);

    return { data: { workout } };
  }

  const workoutRoute = pathname.match(/^\/api\/workouts\/([^/]+)(\/sets)?$/);

  if (workoutRoute) {
    const workout = workouts.get(workoutRoute[1] ?? "");
    const isSets = Boolean(workoutRoute[2]);

    if (!workout) {
      return notFound;
    }

    if (method === "DELETE" && !isSets) {
      workouts.delete(workout.id);

      return { data: { deleted: true, id: workout.id } };
    }

    if (method === "POST" && isSets) {
      workout.sets.push(newSet(input as SetBody));

      return { data: { workout } };
    }

    if (method === "PATCH" && !isSets) {
      for (const key of [
        "duration_minutes",
        "ended_at",
        "notes",
        "performed_at",
        "started_at",
      ] as const) {
        if (key in patch) {
          Object.assign(workout, { [key]: patch[key] });
        }
      }

      return { data: { workout } };
    }
  }

  const setId = pathname.match(/^\/api\/sets\/([^/]+)$/)?.[1];

  if (setId) {
    for (const workout of workouts.values()) {
      const index = workout.sets.findIndex((item) => item.id === setId);
      const stored = workout.sets[index];

      if (!stored) {
        continue;
      }

      if (method === "DELETE") {
        workout.sets.splice(index, 1);

        return { data: { deleted: true, id: setId } };
      }

      if (method === "PATCH") {
        for (const key of [
          "is_warmup",
          "notes",
          "reps",
          "rpe",
          "set_index",
          "weight_kg",
        ] as const) {
          if (key in patch) {
            Object.assign(stored, { [key]: patch[key] });
          }
        }

        return { data: { set: stored } };
      }
    }
  }

  return notFound;
}

/** One exercise-progress session for a workout's sets (Epley 1RM, as the server). */
function progressFromSets(workout: MockWorkout, sets: MockSet[]) {
  const sum = (values: number[]) =>
    values.reduce((total, value) => total + value, 0);

  return {
    estimated_1rm_kg:
      Math.round(
        Math.max(...sets.map((item) => item.weight_kg * (1 + item.reps / 30))) *
          10,
      ) / 10,
    max_reps: Math.max(...sets.map((item) => item.reps)),
    max_weight_kg: Math.max(...sets.map((item) => item.weight_kg)),
    performed_at: workout.performed_at,
    set_count: sets.length,
    set_ids: sets.map((item) => item.id),
    total_reps: sum(sets.map((item) => item.reps)),
    total_volume: sum(sets.map((item) => item.weight_kg * item.reps)),
    workout_id: workout.id,
  };
}

/**
 * An exercise's sessions, oldest first: the seeded history plus every workout
 * the page saved, so a save shows up in the next exercise-progress request.
 */
function sessionsFor(
  workouts: Map<string, MockWorkout>,
  exerciseId: string,
  seeded: Record<string, Array<ReturnType<typeof progressSession>>>,
) {
  const saved = [...workouts.values()]
    .filter((workout) => !SEEDED_IDS.has(workout.id))
    .flatMap((workout) => {
      const sets = workout.sets.filter(
        (item) => item.exercise_id === exerciseId,
      );

      return sets.length > 0 ? [progressFromSets(workout, sets)] : [];
    });

  return [...(seeded[exerciseId] ?? []), ...saved].sort(
    (a, b) => Date.parse(a.performed_at) - Date.parse(b.performed_at),
  );
}

function muscleCodesOf(workout: MockWorkout): string[] {
  const codes = workout.sets.flatMap(
    (set) =>
      LIBRARY.find((item) => item.id === set.exercise_id)?.muscles.map(
        (item) => item.code,
      ) ?? [],
  );

  return [...new Set(codes)];
}

/** Summaries of the workouts the page saved, for the workout list. */
function savedSummaries(workouts: Map<string, MockWorkout>) {
  return [...workouts.values()]
    .filter((workout) => !SEEDED_IDS.has(workout.id))
    .map((workout) => ({
      duration_minutes: workout.duration_minutes,
      ended_at: workout.ended_at,
      exercise_ids: [...new Set(workout.sets.map((set) => set.exercise_id))],
      id: workout.id,
      muscle_groups: muscleCodesOf(workout),
      notes: workout.notes,
      performed_at: workout.performed_at,
      sets_count: workout.sets.length,
      started_at: workout.started_at,
    }));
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
