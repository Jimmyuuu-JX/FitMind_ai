import { createAnalysisRange } from "./analysis-range";
import {
  getExerciseProgress,
  type ExerciseProgress,
} from "./exercise-progress-api";
import {
  pickNewRecords,
  type NewRecord,
  type RecordCandidate,
  type RecordInput,
} from "./finish-summary-model";

export interface RecordLoaderApi {
  getExerciseProgress: (
    token: string,
    query: { endDate: string; exerciseId: string; startDate: string },
  ) => Promise<Pick<ExerciseProgress, "sessions">>;
}

const productionApi: RecordLoaderApi = { getExerciseProgress };

/**
 * Finds the new records of a workout that was just saved: one
 * exercise-progress request per exercise, over the whole history.
 *
 * The server puts no cap on the length of the range: its controller only
 * checks that both dates are YYYY-MM-DD and that start is not after end. So
 * the request asks from the same floor date the 全部 range uses, which is the
 * longest range the server will take.
 *
 * A request that fails only hides that exercise's record; the others and the
 * rest of the summary carry on.
 *
 * @param token - In-memory auth token
 * @param inputs - The ticked sets that were saved, per exercise in draft order
 * @param workoutId - The workout just saved (its session is in the response)
 * @param today - End of the range (injectable for tests)
 * @param api - Read endpoint (injectable for tests)
 * @returns At most three records, in the workout's exercise order
 */
export async function loadNewRecords(
  token: string,
  inputs: readonly RecordInput[],
  workoutId: string,
  today: Date = new Date(),
  api: RecordLoaderApi = productionApi,
): Promise<NewRecord[]> {
  // The server reads dates in its own time zone: a day of slack keeps a
  // workout saved this evening west of it inside the range.
  const end = new Date(today);

  end.setDate(end.getDate() + 1);
  const range = createAnalysisRange("all", end);
  const candidates = await Promise.all(
    inputs.map(async (input): Promise<RecordCandidate> => {
      try {
        const progress = await api.getExerciseProgress(token, {
          endDate: range.end_date,
          exerciseId: input.exerciseId,
          startDate: range.start_date,
        });

        return { ...input, sessions: progress.sessions };
      } catch {
        return { ...input, sessions: null };
      }
    }),
  );

  return pickNewRecords(candidates, workoutId);
}
