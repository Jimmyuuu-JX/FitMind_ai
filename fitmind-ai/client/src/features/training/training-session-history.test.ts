import { describe, expect, it, vi } from "vitest";

import type { WorkoutSetDto } from "../../../../shared/src/training";
import {
  createPreviousSetsLoader,
  type SessionHistoryApi,
} from "./training-session-history";

const TODAY = new Date(2026, 10, 28, 15, 0);

function workoutSet(
  exerciseId: string,
  setIndex: number,
  weightKg: number,
  reps: number,
): WorkoutSetDto {
  return {
    created_at: "2026-11-20T09:00:00.000Z",
    exercise_id: exerciseId,
    id: `${exerciseId}-${setIndex}`,
    is_warmup: false,
    notes: null,
    reps,
    rpe: 8,
    set_index: setIndex,
    weight_kg: weightKg,
  };
}

function session(workoutId: string, performedAt: string) {
  return {
    estimated_1rm_kg: null,
    max_reps: null,
    max_weight_kg: null,
    performed_at: performedAt,
    set_count: 3,
    set_ids: [],
    total_reps: 15,
    total_volume: 1500,
    workout_id: workoutId,
  };
}

function fakeApi(): SessionHistoryApi & {
  getExerciseProgress: ReturnType<typeof vi.fn>;
  getWorkoutDetail: ReturnType<typeof vi.fn>;
} {
  return {
    getExerciseProgress: vi.fn(
      async (_token: string, query: { exerciseId: string }) => ({
        sessions:
          query.exerciseId === "new"
            ? []
            : [
                session("w-old", "2026-10-01T09:00:00.000Z"),
                session("w-latest", "2026-11-20T09:00:00.000Z"),
              ],
      }),
    ),
    getWorkoutDetail: vi.fn(async (_token: string, workoutId: string) => ({
      sets:
        workoutId === "w-latest"
          ? [
              workoutSet("squat", 2, 102.5, 4),
              workoutSet("squat", 1, 100, 5),
              workoutSet("rdl", 1, 80, 8),
            ]
          : [workoutSet("squat", 1, 90, 5)],
    })),
  };
}

describe("createPreviousSetsLoader", () => {
  it("asks for the last 365 days, plus a day of slack, and reads the newest session's sets", async () => {
    const api = fakeApi();
    const load = createPreviousSetsLoader("token", { today: TODAY }, api);

    await expect(load("squat")).resolves.toEqual([
      { isWarmup: false, reps: 5, weightKg: 100 },
      { isWarmup: false, reps: 4, weightKg: 102.5 },
    ]);
    expect(api.getExerciseProgress).toHaveBeenCalledWith("token", {
      endDate: "2026-11-29",
      exerciseId: "squat",
      startDate: "2025-11-28",
    });
    expect(api.getWorkoutDetail).toHaveBeenCalledWith("token", "w-latest");
  });

  it("fetches each workout once and each exercise once", async () => {
    const api = fakeApi();
    const load = createPreviousSetsLoader("token", { today: TODAY }, api);

    await Promise.all([load("squat"), load("rdl"), load("squat")]);
    await load("rdl");

    expect(api.getExerciseProgress).toHaveBeenCalledTimes(2);
    expect(api.getWorkoutDetail).toHaveBeenCalledTimes(1);
  });

  it("skips the edited workout and anything not before the cut-off", async () => {
    const api = fakeApi();
    const load = createPreviousSetsLoader(
      "token",
      {
        before: "2026-11-25T09:00:00.000Z",
        excludeWorkoutId: "w-latest",
        today: TODAY,
      },
      api,
    );

    await expect(load("squat")).resolves.toEqual([
      { isWarmup: false, reps: 5, weightKg: 90 },
    ]);
    expect(api.getWorkoutDetail).toHaveBeenCalledWith("token", "w-old");
  });

  it("reads no history as empty and any failure as empty", async () => {
    const api = fakeApi();
    const load = createPreviousSetsLoader("token", { today: TODAY }, api);

    await expect(load("new")).resolves.toEqual([]);
    expect(api.getWorkoutDetail).not.toHaveBeenCalled();

    api.getExerciseProgress.mockRejectedValueOnce(new Error("offline"));
    await expect(load("bench")).resolves.toEqual([]);

    const detailFails = fakeApi();
    detailFails.getWorkoutDetail.mockRejectedValue(new Error("500"));
    await expect(
      createPreviousSetsLoader("token", { today: TODAY }, detailFails)("squat"),
    ).resolves.toEqual([]);
  });
});
