import { describe, expect, it } from "vitest";

import type { DraftExercise, DraftSet } from "./training-session-draft";
import {
  formatElapsedTime,
  formatProgressAmount,
  formatSessionClock,
  getExerciseProgress,
  getSessionProgress,
  hasEnteredSessionData,
} from "./training-session-progress";

function createSet(overrides: Partial<DraftSet> = {}): DraftSet {
  return {
    completed: false,
    effort: "normal",
    id: "set-1",
    isWarmup: false,
    reps: "8",
    restSeconds: null,
    weightKg: "60",
    ...overrides,
  };
}

function createExercise(overrides: Partial<DraftExercise> = {}): DraftExercise {
  return {
    candidateExercises: [],
    categoryLabel: "胸",
    exercise: null,
    exerciseId: "bench-press",
    id: "exercise-1",
    inputName: null,
    isExpanded: false,
    loadType: "weighted",
    matchStatus: "matched",
    name: "杠铃卧推",
    sets: [],
    ...overrides,
  };
}

describe("getExerciseProgress", () => {
  it("counts only completed valid sets as done and plans every valid set", () => {
    const progress = getExerciseProgress(
      createExercise({
        sets: [
          createSet({ completed: true, id: "a" }),
          createSet({ id: "b", reps: "10", weightKg: "62.5" }),
          // Ticked but invalid (no reps): neither done nor planned volume.
          createSet({ completed: true, id: "c", reps: "" }),
        ],
      }),
    );

    expect(progress).toEqual({
      completedAmount: 480,
      completedSets: 1,
      isDone: false,
      metric: "volume",
      setCompletion: [true, false, false],
      totalAmount: 1105,
      totalSets: 3,
    });
  });

  it("tracks bodyweight work without load in reps", () => {
    const progress = getExerciseProgress(
      createExercise({
        loadType: "bodyweight",
        sets: [
          createSet({ completed: true, id: "a", reps: "12", weightKg: "" }),
          createSet({ completed: true, id: "b", reps: "10", weightKg: "" }),
        ],
      }),
    );

    expect(progress.metric).toBe("reps");
    expect(progress.completedAmount).toBe(22);
    expect(progress.totalAmount).toBe(22);
    expect(progress.isDone).toBe(true);
  });

  it("never treats an exercise without sets as done", () => {
    expect(getExerciseProgress(createExercise()).isDone).toBe(false);
  });
});

describe("getSessionProgress", () => {
  it("sums sets, finished exercises and volume across the session", () => {
    const progress = getSessionProgress([
      createExercise({
        id: "a",
        sets: [
          createSet({ completed: true, id: "a1" }),
          createSet({ completed: true, id: "a2" }),
        ],
      }),
      createExercise({
        id: "b",
        sets: [
          createSet({ completed: true, id: "b1", weightKg: "100" }),
          createSet({ id: "b2", weightKg: "100" }),
        ],
      }),
      createExercise({ id: "c" }),
    ]);

    expect(progress).toEqual({
      completedExercises: 1,
      completedSets: 3,
      completedVolumeKg: 1760,
      totalExercises: 3,
      totalSets: 4,
      totalVolumeKg: 2560,
    });
  });
});

describe("formatProgressAmount", () => {
  it("keeps whole numbers whole and rounds the rest to one decimal", () => {
    expect(formatProgressAmount(22002)).toBe("22002");
    expect(formatProgressAmount(2002.5)).toBe("2002.5");
    expect(formatProgressAmount(7165.25)).toBe("7165.3");
  });
});

describe("formatElapsedTime", () => {
  it("renders HH:MM:SS and clamps negatives", () => {
    expect(formatElapsedTime(4311)).toBe("01:11:51");
    expect(formatElapsedTime(59.9)).toBe("00:00:59");
    expect(formatElapsedTime(-5)).toBe("00:00:00");
  });
});

describe("formatSessionClock", () => {
  it("renders MM:SS, adds hours past an hour, and clamps negatives", () => {
    expect(formatSessionClock(728)).toBe("12:08");
    expect(formatSessionClock(4311)).toBe("1:11:51");
    expect(formatSessionClock(-5)).toBe("00:00");
  });
});

describe("hasEnteredSessionData", () => {
  const untouched = {
    completedSetCount: 0,
    exerciseCount: 2,
    isEditingSaved: false,
    isImport: false,
    isNoteChanged: false,
    isTouched: false,
  };

  it("lets an untouched prefilled session go without asking", () => {
    expect(hasEnteredSessionData(untouched)).toBe(false);
  });

  it("asks once anything was changed, ticked or noted", () => {
    expect(hasEnteredSessionData({ ...untouched, isTouched: true })).toBe(true);
    expect(hasEnteredSessionData({ ...untouched, completedSetCount: 1 })).toBe(
      true,
    );
    expect(hasEnteredSessionData({ ...untouched, isNoteChanged: true })).toBe(
      true,
    );
  });

  // An import whose sets still need reps has nothing ticked, but it is what
  // the lifter dictated or typed.
  it("asks for an import even before anything is ticked", () => {
    expect(hasEnteredSessionData({ ...untouched, isImport: true })).toBe(true);
    expect(
      hasEnteredSessionData({ ...untouched, exerciseCount: 0, isImport: true }),
    ).toBe(false);
  });

  it("does not count a saved workout's own done sets", () => {
    expect(
      hasEnteredSessionData({
        ...untouched,
        completedSetCount: 3,
        isEditingSaved: true,
      }),
    ).toBe(false);
  });
});
