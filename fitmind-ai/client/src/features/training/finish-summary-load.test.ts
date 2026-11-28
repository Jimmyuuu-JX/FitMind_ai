import { describe, expect, it, vi } from "vitest";

import type { ExerciseProgressSession } from "./exercise-progress-api";
import { loadNewRecords, type RecordLoaderApi } from "./finish-summary-load";
import type { RecordInput } from "./finish-summary-model";

const TODAY = new Date(2026, 10, 28, 15, 0);
const WORKOUT_ID = "now";

function session(
  workoutId: string,
  estimated1rm: number,
  maxWeight: number,
): ExerciseProgressSession {
  return {
    estimated_1rm_kg: estimated1rm,
    max_reps: 5,
    max_weight_kg: maxWeight,
    performed_at: "2026-11-01T09:00:00.000Z",
    set_count: 3,
    set_ids: [],
    total_reps: 15,
    total_volume: 1500,
    workout_id: workoutId,
  };
}

function input(exerciseId: string, name: string): RecordInput {
  return {
    exerciseId,
    exerciseName: name,
    sets: [{ reps: 5, weightKg: 100 }],
  };
}

const IMPROVED = [session("old", 100, 90), session(WORKOUT_ID, 116.7, 100)];
const NOT_IMPROVED = [
  session("old", 200, 190),
  session(WORKOUT_ID, 116.7, 100),
];

function createApi(
  byExercise: Record<string, ExerciseProgressSession[] | Error>,
): RecordLoaderApi & { getExerciseProgress: ReturnType<typeof vi.fn> } {
  return {
    getExerciseProgress: vi.fn(async (_token: string, query) => {
      const result = byExercise[query.exerciseId];

      if (result instanceof Error || result === undefined) {
        throw result ?? new Error("unexpected exercise");
      }

      return { sessions: result };
    }),
  };
}

describe("loadNewRecords", () => {
  it("asks once per exercise, over the whole history up to tomorrow", async () => {
    const api = createApi({ bench: NOT_IMPROVED, squat: IMPROVED });

    await loadNewRecords(
      "token-1",
      [input("squat", "杠铃深蹲"), input("bench", "杠铃卧推")],
      WORKOUT_ID,
      TODAY,
      api,
    );

    expect(api.getExerciseProgress.mock.calls).toEqual([
      [
        "token-1",
        { endDate: "2026-11-29", exerciseId: "squat", startDate: "2000-01-01" },
      ],
      [
        "token-1",
        { endDate: "2026-11-29", exerciseId: "bench", startDate: "2000-01-01" },
      ],
    ]);
  });

  it("returns the records, in the workout's exercise order", async () => {
    const api = createApi({
      bench: NOT_IMPROVED,
      deadlift: IMPROVED,
      squat: IMPROVED,
    });
    const records = await loadNewRecords(
      "token-2",
      [
        input("squat", "杠铃深蹲"),
        input("bench", "杠铃卧推"),
        input("deadlift", "杠铃硬拉"),
      ],
      WORKOUT_ID,
      TODAY,
      api,
    );

    expect(records.map((item) => item.exerciseName)).toEqual([
      "杠铃深蹲",
      "杠铃硬拉",
    ]);
  });

  it("hides only the exercise whose request failed", async () => {
    const api = createApi({
      bench: new Error("history unavailable"),
      squat: IMPROVED,
    });
    const records = await loadNewRecords(
      "token-3",
      [input("bench", "杠铃卧推"), input("squat", "杠铃深蹲")],
      WORKOUT_ID,
      TODAY,
      api,
    );

    expect(records.map((item) => item.exerciseName)).toEqual(["杠铃深蹲"]);
  });

  it("finds nothing when every request failed or the exercise is new", async () => {
    const failed = createApi({ squat: new Error("down") });
    const firstTime = createApi({ squat: [session(WORKOUT_ID, 116.7, 100)] });

    await expect(
      loadNewRecords(
        "t",
        [input("squat", "杠铃深蹲")],
        WORKOUT_ID,
        TODAY,
        failed,
      ),
    ).resolves.toEqual([]);
    await expect(
      loadNewRecords(
        "t",
        [input("squat", "杠铃深蹲")],
        WORKOUT_ID,
        TODAY,
        firstTime,
      ),
    ).resolves.toEqual([]);
  });
});
