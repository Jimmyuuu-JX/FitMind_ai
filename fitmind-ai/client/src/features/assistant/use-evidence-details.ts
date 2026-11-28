import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { WorkoutDetailDto } from "../../../../shared/src/training";
import {
  searchExercises,
  type DictionaryExercise,
} from "../training/dictionary-api";
import { getExerciseDisplayName } from "../training/exercise-display";
import { HttpClientError } from "../../services/http-client";
import { getWorkoutDetail } from "../training/workout-api";
import { getEvidenceExerciseIds } from "./assistant-evidence";

/** docs/UI_SPEC.md 4.6.2: at most four workout reads in flight. */
const MAX_PARALLEL_READS = 4;
/** docs/UI_SPEC.md 5: requests back within 300ms never show a skeleton. */
const SKELETON_DELAY_MS = 300;

/** What one answer's opened evidence has loaded so far. */
export interface EvidenceDetails {
  /** Loaded workouts, in no particular order. */
  workouts: WorkoutDetailDto[];
  /** Workout ids whose read failed; a retry asks for these only. */
  failedIds: string[];
  /** Cited workouts deleted since the answer; nothing can bring them back. */
  missingCount: number;
  isLoading: boolean;
  /** Loading has taken longer than 300ms, so the skeleton shows. */
  showSkeleton: boolean;
}

export interface UseEvidenceDetailsResult {
  /** Display names by exercise id, from whatever library data is loaded. */
  exerciseNames: Map<string, string>;
  get: (messageKey: string) => EvidenceDetails | null;
  /**
   * Reads the workouts an answer cites that are not loaded yet (or failed
   * before). Calling it again for a loaded answer does nothing.
   */
  load: (
    messageKey: string,
    workoutIds: string[],
    citedSetIds: string[],
  ) => void;
}

interface Entry {
  workouts: Record<string, WorkoutDetailDto>;
  /** The answer's `evidence.setIds`, used to tell which names are needed. */
  citedSetIds: string[];
  failedIds: string[];
  missingIds: string[];
  pendingIds: string[];
  showSkeleton: boolean;
}

/**
 * Loads the workouts behind an answer's evidence the first time it is opened
 * and keeps them per answer for as long as the page lives.
 *
 * @param token - In-memory auth token
 * @param loadedExercises - Exercise library entries the app already holds
 * @returns Per-answer evidence state plus the exercise names to label it
 */
export function useEvidenceDetails(
  token: string | null,
  loadedExercises: DictionaryExercise[],
): UseEvidenceDetailsResult {
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [fetchedLibrary, setFetchedLibrary] = useState<
    DictionaryExercise[] | null
  >(null);
  const libraryRequestedRef = useRef(false);
  const entriesRef = useRef(entries);
  const timersRef = useRef<number[]>([]);

  entriesRef.current = entries;

  useEffect(() => {
    const timers = timersRef.current;

    return () => {
      for (const timer of timers) {
        window.clearTimeout(timer);
      }
    };
  }, []);

  const exerciseNames = useMemo(
    () =>
      new Map(
        [...(fetchedLibrary ?? []), ...loadedExercises].map((exercise) => [
          exercise.id,
          getExerciseDisplayName(exercise),
        ]),
      ),
    [fetchedLibrary, loadedExercises],
  );

  // Names come from the library the app already loaded; only when a cited
  // exercise is missing from it is the full library read, once per page.
  useEffect(() => {
    if (libraryRequestedRef.current) {
      return;
    }

    const missing = Object.values(entries).some((entry) =>
      getEvidenceExerciseIds(
        Object.values(entry.workouts),
        entry.citedSetIds,
      ).some((exerciseId) => !exerciseNames.has(exerciseId)),
    );

    if (!missing) {
      return;
    }

    libraryRequestedRef.current = true;
    void searchExercises({})
      .then((items) => setFetchedLibrary(items))
      .catch(() => {
        // Unnamed exercises read 未知动作; the workout numbers still show.
      });
  }, [entries, exerciseNames]);

  const load = useCallback(
    (messageKey: string, workoutIds: string[], citedSetIds: string[]) => {
      if (!token) {
        return;
      }

      const current = entriesRef.current[messageKey];
      const wanted = [...new Set(workoutIds)].filter(
        (workoutId) =>
          current?.workouts[workoutId] === undefined &&
          !current?.pendingIds.includes(workoutId) &&
          !current?.missingIds.includes(workoutId),
      );

      if (wanted.length === 0) {
        return;
      }

      setEntries((previous) => ({
        ...previous,
        [messageKey]: {
          citedSetIds,
          failedIds: (previous[messageKey]?.failedIds ?? []).filter(
            (workoutId) => !wanted.includes(workoutId),
          ),
          missingIds: previous[messageKey]?.missingIds ?? [],
          pendingIds: [...(previous[messageKey]?.pendingIds ?? []), ...wanted],
          showSkeleton: false,
          workouts: previous[messageKey]?.workouts ?? {},
        },
      }));

      const timer = window.setTimeout(() => {
        setEntries((previous) => {
          const entry = previous[messageKey];

          return entry && entry.pendingIds.length > 0
            ? { ...previous, [messageKey]: { ...entry, showSkeleton: true } }
            : previous;
        });
      }, SKELETON_DELAY_MS);
      timersRef.current.push(timer);

      void runWithLimit(wanted, MAX_PARALLEL_READS, async (workoutId) => {
        try {
          const workout = await getWorkoutDetail(token, workoutId);
          settle(messageKey, workoutId, workout);
        } catch (error) {
          settle(
            messageKey,
            workoutId,
            error instanceof HttpClientError && error.status === 404
              ? "missing"
              : "failed",
          );
        }
      });
    },
    [token],
  );

  const get = useCallback(
    (messageKey: string): EvidenceDetails | null => {
      const entry = entries[messageKey];

      if (!entry) {
        return null;
      }

      return {
        failedIds: entry.failedIds,
        isLoading: entry.pendingIds.length > 0,
        missingCount: entry.missingIds.length,
        showSkeleton: entry.showSkeleton && entry.pendingIds.length > 0,
        workouts: Object.values(entry.workouts),
      };
    },
    [entries],
  );

  return { exerciseNames, get, load };

  function settle(
    messageKey: string,
    workoutId: string,
    result: WorkoutDetailDto | "failed" | "missing",
  ): void {
    setEntries((previous) => {
      const entry = previous[messageKey];

      if (!entry) {
        return previous;
      }

      return {
        ...previous,
        [messageKey]: {
          ...entry,
          failedIds:
            result === "failed"
              ? [...entry.failedIds, workoutId]
              : entry.failedIds,
          missingIds:
            result === "missing"
              ? [...entry.missingIds, workoutId]
              : entry.missingIds,
          pendingIds: entry.pendingIds.filter((id) => id !== workoutId),
          workouts:
            typeof result === "string"
              ? entry.workouts
              : { ...entry.workouts, [workoutId]: result },
        },
      };
    });
  }
}

/**
 * Runs `task` over `items` with at most `limit` running at once.
 *
 * @param items - Inputs in order
 * @param limit - Maximum concurrent tasks
 * @param task - Async work per item; must not throw
 */
async function runWithLimit<T>(
  items: T[],
  limit: number,
  task: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;

  async function worker(): Promise<void> {
    while (next < items.length) {
      const item = items[next];
      next += 1;

      if (item !== undefined) {
        await task(item);
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker()),
  );
}
