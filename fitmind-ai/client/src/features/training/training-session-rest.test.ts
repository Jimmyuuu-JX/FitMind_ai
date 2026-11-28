import { describe, expect, it } from "vitest";

import type { DraftExercise, DraftSet } from "./training-session-draft";
import {
  adjustRest,
  findNextSet,
  formatNextSetLoad,
  formatRestClock,
  getRestRemaining,
  startRest,
} from "./training-session-rest";

function set(id: string, overrides: Partial<DraftSet> = {}): DraftSet {
  return {
    completed: false,
    effort: "normal",
    id,
    isWarmup: false,
    reps: "5",
    restSeconds: null,
    weightKg: "100",
    ...overrides,
  };
}

function exercise(id: string, name: string, sets: DraftSet[]): DraftExercise {
  return {
    candidateExercises: [],
    categoryLabel: "腿",
    exercise: null,
    exerciseId: id,
    id,
    inputName: null,
    isExpanded: false,
    loadType: "weighted",
    matchStatus: "matched",
    name,
    sets,
  };
}

describe("rest transitions", () => {
  const T0 = 1_000_000;

  it("lasts 90 seconds by default and counts down by the clock", () => {
    const rest = startRest("s1", T0);

    expect(rest).toEqual({
      endsAtMs: T0 + 90_000,
      sourceSetId: "s1",
      totalSeconds: 90,
    });
    expect(getRestRemaining(rest, T0)).toBe(90);
    expect(getRestRemaining(rest, T0 - 700)).toBe(90);
    expect(getRestRemaining(rest, T0 + 89_001)).toBe(1);
    expect(getRestRemaining(rest, T0 + 90_000)).toBe(0);
    expect(getRestRemaining(rest, T0 + 600_000)).toBe(0);
  });

  it("−15 / +15 move the remaining time and stretch the total", () => {
    const rest = startRest("s1", T0, 30);
    const now = T0 + 5_000;

    expect(getRestRemaining(adjustRest(rest, -15, now), now)).toBe(10);
    expect(adjustRest(rest, -15, now).totalSeconds).toBe(30);
    expect(getRestRemaining(adjustRest(rest, 15, now), now)).toBe(40);
    expect(adjustRest(rest, 30, now).totalSeconds).toBe(55);
    expect(
      getRestRemaining(adjustRest(startRest("s1", T0, 10), -15, T0), T0),
    ).toBe(0);
  });

  it("leaves a finished rest finished", () => {
    const rest = startRest("s1", T0, 10);
    const later = T0 + 20_000;

    expect(adjustRest(rest, 15, later)).toBe(rest);
  });
});

describe("findNextSet", () => {
  const draft = [
    exercise("squat", "杠铃深蹲", [
      set("a1", { completed: true }),
      set("a2", { completed: true }),
      set("a3", { reps: "4", weightKg: "102.5" }),
    ]),
    exercise("rdl", "罗马尼亚硬拉", [set("b1", { weightKg: "80", reps: "8" })]),
  ];

  it("is the next open set of the same exercise", () => {
    expect(findNextSet(draft, "a1")).toEqual({
      exerciseName: "杠铃深蹲",
      reps: "4",
      setNumber: 3,
      weightKg: "102.5",
    });
  });

  it("moves on to the following exercise after the last set", () => {
    expect(findNextSet(draft, "a3")).toEqual({
      exerciseName: "罗马尼亚硬拉",
      reps: "8",
      setNumber: 1,
      weightKg: "80",
    });
  });

  it("is null when everything after is done", () => {
    expect(findNextSet(draft, "b1")).toBeNull();
  });

  // Deleting the set just ticked must not blank the rest bar's 「下一组」.
  it("is the first open set when the ticked set was deleted", () => {
    expect(findNextSet(draft, "deleted")).toEqual({
      exerciseName: "杠铃深蹲",
      reps: "4",
      setNumber: 3,
      weightKg: "102.5",
    });
  });
});

describe("formatting", () => {
  it("formats the next set and the clock", () => {
    expect(formatNextSetLoad({ reps: "5", weightKg: "100" })).toBe(
      "100 kg × 5",
    );
    expect(formatNextSetLoad({ reps: "10", weightKg: "" })).toBe("× 10");
    expect(formatNextSetLoad({ reps: "", weightKg: "" })).toBe("");
    expect(formatRestClock(90)).toBe("1:30");
    expect(formatRestClock(5)).toBe("0:05");
  });
});
