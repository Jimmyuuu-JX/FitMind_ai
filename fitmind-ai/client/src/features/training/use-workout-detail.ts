import { useEffect, useState } from "react";

import type { WorkoutDetailDto } from "../../../../shared/src/training";
import { getWorkoutDetail } from "./workout-api";

/**
 * Loads one workout's detail for read-only use (the 今天 preview). A failed
 * request leaves the detail null: the caller shows nothing rather than a guess.
 *
 * @param token - In-memory auth token
 * @param workoutId - Workout to load, or null for none
 * @returns The detail once loaded for exactly this workout, otherwise null
 */
export function useWorkoutDetail(
  token: string | null,
  workoutId: string | null,
): WorkoutDetailDto | null {
  const [loaded, setLoaded] = useState<WorkoutDetailDto | null>(null);

  useEffect(() => {
    if (!token || !workoutId) {
      return;
    }

    let isActive = true;

    getWorkoutDetail(token, workoutId)
      .then((detail) => {
        if (isActive) {
          setLoaded(detail);
        }
      })
      .catch(() => {
        if (isActive) {
          setLoaded(null);
        }
      });

    return () => {
      isActive = false;
    };
  }, [token, workoutId]);

  // A detail that belongs to another workout, or none requested, is never shown.
  return token && workoutId && loaded?.id === workoutId ? loaded : null;
}
