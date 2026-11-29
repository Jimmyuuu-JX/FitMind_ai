import { describe, expect, it } from "vitest";

import type { WorkoutSummaryDto } from "../../../../shared/src/training";

import {
  calculateWorkoutVolume,
  collectMonthTypes,
  formatMonthSummaryLine,
  formatTotalWeight,
  summarizeWorkoutCalendarDays,
  summarizeWorkoutMonth,
} from "./workout-calendar-model";

const PUSH = ["chest", "triceps"];
const PULL = ["lats", "biceps"];
const LEG = ["quads", "glutes"];

describe("summarizeWorkoutCalendarDays", () => {
  it("lists a day's session types earliest first, whatever the load order", () => {
    const summaries = summarizeWorkoutCalendarDays([
      workout({ id: "pull", muscle_groups: PULL, performed_at: at(5, 3, 19) }),
      workout({ id: "push", muscle_groups: PUSH, performed_at: at(5, 3, 9) }),
      workout({ id: "leg", muscle_groups: LEG, performed_at: at(5, 3, 13) }),
    ]);

    expect(summaries.get("2026-05-03")).toEqual({
      types: ["push", "leg", "pull"],
      workoutCount: 3,
    });
  });

  it("keeps every session of a five-session day and separates other days", () => {
    const summaries = summarizeWorkoutCalendarDays([
      ...[8, 10, 12, 14, 16].map((hour) =>
        workout({
          id: `s${hour}`,
          muscle_groups: PUSH,
          performed_at: at(5, 3, hour),
        }),
      ),
      workout({ id: "next", muscle_groups: LEG, performed_at: at(5, 4, 9) }),
    ]);

    expect(summaries.get("2026-05-03")?.workoutCount).toBe(5);
    expect(summaries.get("2026-05-03")?.types).toHaveLength(5);
    expect(summaries.get("2026-05-04")).toEqual({
      types: ["leg"],
      workoutCount: 1,
    });
  });

  it("files a session with no mapped muscles under other", () => {
    const summaries = summarizeWorkoutCalendarDays([
      workout({ muscle_groups: [] }),
    ]);

    expect([...summaries.values()][0]?.types).toEqual(["other"]);
  });
});

describe("collectMonthTypes", () => {
  const days = summarizeWorkoutCalendarDays([
    workout({ id: "a", muscle_groups: LEG, performed_at: at(5, 2, 9) }),
    workout({ id: "b", muscle_groups: PUSH, performed_at: at(5, 9, 9) }),
    workout({ id: "c", muscle_groups: PUSH, performed_at: at(5, 10, 9) }),
    workout({ id: "d", muscle_groups: PULL, performed_at: at(4, 28, 9) }),
  ]);

  it("lists only the types seen in that month, in legend order", () => {
    expect(collectMonthTypes(days, "2026-05")).toEqual(["push", "leg"]);
    expect(collectMonthTypes(days, "2026-04")).toEqual(["pull"]);
  });

  it("is empty for a month without training", () => {
    expect(collectMonthTypes(days, "2026-03")).toEqual([]);
  });
});

describe("summarizeWorkoutMonth", () => {
  it("counts sessions, not days, and only the requested month", () => {
    const summary = summarizeWorkoutMonth(
      [
        workout({ performed_at: at(9, 3, 9) }),
        workout({ performed_at: at(9, 3, 19), total_volume: 500 }),
        workout({ performed_at: at(9, 5, 9) }),
        workout({ performed_at: at(8, 31, 9) }),
      ],
      2026,
      8,
    );

    expect(summary).toEqual({ sessionCount: 3, totalVolume: 2500 });
  });

  it("reports unknown volume rather than an undercount", () => {
    const summary = summarizeWorkoutMonth(
      [workout({ total_volume: undefined }), workout()],
      2026,
      4,
    );

    expect(summary.sessionCount).toBe(2);
    expect(summary.totalVolume).toBeNull();
  });
});

describe("formatTotalWeight", () => {
  it("uses tonnes from one tonne up", () => {
    expect(formatTotalWeight(9800)).toBe("9.8 吨");
    expect(formatTotalWeight(1000)).toBe("1.0 吨");
  });

  it("uses kg below one tonne", () => {
    expect(formatTotalWeight(820)).toBe("820 kg");
    expect(formatTotalWeight(0)).toBe("0 kg");
  });

  it("has no wording when the weight is unknown", () => {
    expect(formatTotalWeight(null)).toBeNull();
  });
});

describe("formatMonthSummaryLine", () => {
  it("writes count and weight", () => {
    expect(formatMonthSummaryLine({ sessionCount: 6, totalVolume: 9800 })).toBe(
      "本月 6 次 · 9.8 吨",
    );
    expect(formatMonthSummaryLine({ sessionCount: 2, totalVolume: 820 })).toBe(
      "本月 2 次 · 820 kg",
    );
  });

  it("drops the weight when it is unknown", () => {
    expect(formatMonthSummaryLine({ sessionCount: 2, totalVolume: null })).toBe(
      "本月 2 次",
    );
  });

  it("says so when the month has no training", () => {
    expect(formatMonthSummaryLine({ sessionCount: 0, totalVolume: 0 })).toBe(
      "本月还没有训练",
    );
  });
});

describe("calculateWorkoutVolume", () => {
  it("adds weight multiplied by reps across all workout sets", () => {
    expect(
      calculateWorkoutVolume({
        duration_minutes: 60,
        ended_at: null,
        id: "11111111-1111-4111-8111-111111111111",
        notes: "胸训",
        performed_at: at(5, 1, 10),
        sets: [
          {
            created_at: at(5, 1, 10),
            exercise_id: "22222222-2222-4222-8222-222222222222",
            id: "33333333-3333-4333-8333-333333333333",
            is_warmup: false,
            notes: null,
            reps: 8,
            rpe: 8,
            set_index: 1,
            weight_kg: 80,
          },
          {
            created_at: at(5, 1, 10),
            exercise_id: "22222222-2222-4222-8222-222222222222",
            id: "44444444-4444-4444-8444-444444444444",
            is_warmup: false,
            notes: null,
            reps: 10,
            rpe: null,
            set_index: 2,
            weight_kg: 60,
          },
        ],
        started_at: null,
      }),
    ).toBe(1240);
  });
});

/** Local time in 2026, as the ISO string the API sends. */
function at(month: number, day: number, hour: number): string {
  return new Date(2026, month - 1, day, hour).toISOString();
}

function workout(
  overrides: Partial<WorkoutSummaryDto> = {},
): WorkoutSummaryDto {
  return {
    duration_minutes: 60,
    ended_at: null,
    id: "11111111-1111-4111-8111-111111111111",
    muscle_groups: PUSH,
    notes: null,
    performed_at: at(5, 1, 10),
    sets_count: 5,
    started_at: null,
    total_volume: 1000,
    ...overrides,
  };
}
