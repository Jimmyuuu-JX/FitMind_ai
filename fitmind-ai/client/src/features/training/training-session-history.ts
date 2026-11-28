import type { WorkoutDetailDto } from "../../../../shared/src/training";
import {
  getExerciseProgress,
  type ExerciseProgress,
} from "./exercise-progress-api";
import { getWorkoutDetail } from "./workout-api";
import { toWorkoutLocalDateKey } from "./workout-calendar-model";
import {
  extractPreviousSets,
  pickLatestWorkoutId,
  type LatestSessionOptions,
  type PreviousSet,
} from "./training-session-prefill";

/**
 * Reads each exercise's most recent session for the training page: one
 * exercise-progress request per exercise over the last 365 days, then that
 * session's workout detail, fetched once per workout id for the whole visit.
 * Any failure reads as "no history", which the page shows as a blank set.
 */

export interface SessionHistoryApi {
  getExerciseProgress: (
    token: string,
    query: { endDate: string; exerciseId: string; startDate: string },
  ) => Promise<Pick<ExerciseProgress, "sessions">>;
  getWorkoutDetail: (
    token: string,
    workoutId: string,
  ) => Promise<Pick<WorkoutDetailDto, "sets">>;
}

export interface PreviousSetsLoaderOptions extends LatestSessionOptions {
  /** Today: the window is the 365 days ending here. */
  today: Date;
}

export type PreviousSetsLoader = (exerciseId: string) => Promise<PreviousSet[]>;

const HISTORY_WINDOW_DAYS = 365;

const productionHistoryApi: SessionHistoryApi = {
  getExerciseProgress,
  getWorkoutDetail,
};

/**
 * Creates a loader that caches per exercise and per workout id.
 *
 * @param token - In-memory auth token
 * @param options - Today plus the cut-off and workout to leave out
 * @param api - Read endpoints (injectable for tests)
 * @returns Loader resolving to the previous session's sets (empty on none)
 */
export function createPreviousSetsLoader(
  token: string,
  options: PreviousSetsLoaderOptions,
  api: SessionHistoryApi = productionHistoryApi,
): PreviousSetsLoader {
  const byExercise = new Map<string, Promise<PreviousSet[]>>();
  const byWorkout = new Map<string, Promise<Pick<WorkoutDetailDto, "sets">>>();
  const start = new Date(options.today);
  start.setDate(start.getDate() - HISTORY_WINDOW_DAYS);
  // The server reads dates in its own time zone: a day of slack keeps a
  // workout saved earlier today, west of it, inside the window.
  const end = new Date(options.today);

  end.setDate(end.getDate() + 1);
  const range = {
    endDate: toWorkoutLocalDateKey(end),
    startDate: toWorkoutLocalDateKey(start),
  };

  return (exerciseId) => {
    const cached = byExercise.get(exerciseId);

    if (cached) {
      return cached;
    }

    const pending = load(exerciseId).catch(() => []);
    byExercise.set(exerciseId, pending);

    return pending;
  };

  async function load(exerciseId: string): Promise<PreviousSet[]> {
    const progress = await api.getExerciseProgress(token, {
      ...range,
      exerciseId,
    });
    const workoutId = pickLatestWorkoutId(progress.sessions, options);

    if (!workoutId) {
      return [];
    }

    let detail = byWorkout.get(workoutId);

    if (!detail) {
      detail = api.getWorkoutDetail(token, workoutId);
      byWorkout.set(workoutId, detail);
    }

    return extractPreviousSets((await detail).sets, exerciseId);
  }
}
