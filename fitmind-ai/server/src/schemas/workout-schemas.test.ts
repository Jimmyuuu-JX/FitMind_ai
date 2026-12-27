import { describe, expect, it } from "vitest";

import {
  createWorkoutSchema,
  updateWorkoutSchema,
  updateWorkoutSetSchema,
} from "./workout-schemas.js";

describe("workout schemas", () => {
  it("accepts optional workout start and end time", () => {
    const parsed = createWorkoutSchema.parse({
      performed_at: "2026-05-31T08:30:00.000Z",
      started_at: "2026-05-31T08:30:00.000Z",
      ended_at: "2026-05-31T09:15:00.000Z",
      duration_minutes: 45,
      sets: [
        {
          exercise_id: "11111111-1111-4111-8111-111111111111",
          is_warmup: false,
          reps: 10,
          set_index: 1,
          weight_kg: 60,
        },
      ],
    });

    expect(parsed).toMatchObject({
      ended_at: "2026-05-31T09:15:00.000Z",
      started_at: "2026-05-31T08:30:00.000Z",
    });
  });

  it("rejects a workout end time before the start time", () => {
    expect(() =>
      updateWorkoutSchema.parse({
        started_at: "2026-05-31T09:15:00.000Z",
        ended_at: "2026-05-31T08:30:00.000Z",
      }),
    ).toThrow();
  });

  it("takes a left weight, and null to put the sides back together", () => {
    const parse = (left_weight_kg: unknown) =>
      updateWorkoutSetSchema.safeParse({ left_weight_kg });

    expect(parse(40).data).toEqual({ left_weight_kg: 40 });
    expect(parse(null).data).toEqual({ left_weight_kg: null });
    expect(parse(-1).success).toBe(false);
  });

  it("tells an unnamed workout from one that predates names", () => {
    expect(updateWorkoutSchema.parse({ name: " 腿日 " })).toEqual({
      name: "腿日",
    });
    expect(updateWorkoutSchema.parse({ name: "" })).toEqual({ name: "" });
    expect(updateWorkoutSchema.parse({ name: null })).toEqual({ name: null });
    expect(() =>
      updateWorkoutSchema.parse({ name: "长".repeat(61) }),
    ).toThrow();
  });

  it("takes a known colour, and null to clear it", () => {
    expect(updateWorkoutSchema.parse({ color: "purple" })).toEqual({
      color: "purple",
    });
    expect(updateWorkoutSchema.parse({ color: null })).toEqual({ color: null });
    expect(() => updateWorkoutSchema.parse({ color: "#ff0000" })).toThrow();
  });
});
