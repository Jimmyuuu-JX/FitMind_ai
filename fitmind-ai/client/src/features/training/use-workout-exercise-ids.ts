import { useEffect, useRef, useState } from "react";

import type { WorkoutSummaryDto } from "../../../../shared/src/training";

import { getWorkoutDetail } from "./workout-api";

/**
 * Distinct exercise ids of each listed workout, in the order they first appear.
 *
 * The list endpoint carries no exercises, so each workout's detail is read once
 * and cached. A workout is read again only when its set count or total weight
 * changes (an edit); a failed read is not retried automatically and the row
 * simply keeps showing the training type alone.
 *
 * @param token - In-memory auth token
 * @param workouts - Workouts whose rows are on screen
 * @returns Exercise ids by workout id; a workout is absent until its detail arrives
 */
export function useWorkoutExerciseIds(
  token: string | null,
  workouts: readonly WorkoutSummaryDto[],
): Map<string, string[]> {
  const [idsByWorkout, setIdsByWorkout] = useState<Map<string, string[]>>(
    () => new Map(),
  );
  const requestedRef = useRef(new Set<string>());
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!token) {
      return;
    }

    for (const workout of workouts) {
      const requestKey = `${workout.id}:${workout.sets_count}:${workout.total_volume ?? ""}`;

      if (requestedRef.current.has(requestKey)) {
        continue;
      }

      requestedRef.current.add(requestKey);
      void getWorkoutDetail(token, workout.id)
        .then((detail) => {
          if (!isMountedRef.current) {
            return;
          }

          const ids = [...new Set(detail.sets.map((set) => set.exercise_id))];

          setIdsByWorkout((current) => new Map(current).set(workout.id, ids));
        })
        .catch(() => {
          // The row keeps its type-only title; no automatic retry.
        });
    }
  }, [token, workouts]);

  return idsByWorkout;
}
