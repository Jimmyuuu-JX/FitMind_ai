import { describe, expect, it } from "vitest";

import type { DraftExercise, DraftSet } from "./training-session-draft";
import {
  followSetValue,
  locateDraftSet,
  moveDraftExercise,
  removeDraftExercise,
  restoreDraftExercise,
  restoreDraftSet,
} from "./training-session-edits";
import { deleteDraftSet, updateDraftSet } from "./training-session-set-state";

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

function exercise(id: string, sets: DraftSet[]): DraftExercise {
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
    name: id,
    sets,
  };
}

describe("followSetValue", () => {
  it("copies the new value to later open sets and leaves completed ones", () => {
    const draft = [
      exercise("squat", [
        set("s1"),
        set("s2", { completed: true }),
        set("s3"),
        set("s4"),
      ]),
      exercise("rdl", [set("r1")]),
    ];
    const original = structuredClone(draft);
    const updated = updateDraftSet(draft, "squat", "s1", "weightKg", "102.5");
    const next = followSetValue(updated, "squat", "s1", "weightKg", "102.5");

    expect(next[0]?.sets.map((item) => item.weightKg)).toEqual([
      "102.5",
      "100",
      "102.5",
      "102.5",
    ]);
    expect(next[0]?.sets[1]?.completed).toBe(true);
    expect(next[1]).toBe(updated[1]);
    expect(draft).toEqual(original);
  });

  it("never touches sets before the edited one", () => {
    const draft = [exercise("squat", [set("s1"), set("s2"), set("s3")])];
    const updated = updateDraftSet(draft, "squat", "s2", "reps", "3");
    const next = followSetValue(updated, "squat", "s2", "reps", "3");

    expect(next[0]?.sets.map((item) => item.reps)).toEqual(["5", "3", "3"]);
  });

  it("keeps warm-up and working sets on their own side", () => {
    const draft = [
      exercise("squat", [
        set("w1", { isWarmup: true, weightKg: "40" }),
        set("w2", { isWarmup: true, weightKg: "60" }),
        set("s1"),
        set("s2"),
      ]),
    ];
    const fromWarmup = followSetValue(draft, "squat", "w1", "weightKg", "50");

    expect(fromWarmup[0]?.sets.map((item) => item.weightKg)).toEqual([
      "40",
      "50",
      "100",
      "100",
    ]);
  });

  it("returns the same exercise object when nothing follows", () => {
    const draft = [
      exercise("squat", [set("s1"), set("s2", { completed: true })]),
    ];

    expect(followSetValue(draft, "squat", "s1", "reps", "8")[0]).toBe(draft[0]);
  });

  // Clearing a number is not a new number for the later sets to take.
  it("does not carry a cleared value to later sets", () => {
    const draft = [exercise("squat", [set("s1"), set("s2"), set("s3")])];
    const updated = updateDraftSet(draft, "squat", "s1", "weightKg", "");
    const next = followSetValue(updated, "squat", "s1", "weightKg", " ");

    expect(next[0]?.sets.map((item) => item.weightKg)).toEqual([
      "",
      "100",
      "100",
    ]);
  });
});

describe("undoing a set delete", () => {
  it("puts the set back at its position with its values and completion", () => {
    const draft = [
      exercise("squat", [
        set("s1", { completed: true }),
        set("s2", { completed: true, reps: "4", weightKg: "102.5" }),
        set("s3"),
      ]),
    ];
    const removed = locateDraftSet(draft, "squat", "s2");

    expect(removed).not.toBeNull();

    const deleted = deleteDraftSet(draft, "squat", "s2");
    const restored = removed ? restoreDraftSet(deleted, removed) : deleted;

    expect(restored).toEqual(draft);
    expect(removed ? restoreDraftSet(restored, removed) : null).toEqual(draft);
  });

  it("does nothing once the exercise is gone", () => {
    const draft = [exercise("squat", [set("s1"), set("s2")])];
    const removed = locateDraftSet(draft, "squat", "s2");

    expect(removed ? restoreDraftSet([], removed) : null).toEqual([]);
    expect(locateDraftSet(draft, "squat", "missing")).toBeNull();
  });
});

describe("undoing an exercise delete", () => {
  it("restores the exercise at its old index, sets untouched", () => {
    const draft = [
      exercise("a", [set("a1", { completed: true })]),
      exercise("b", [set("b1", { completed: true }), set("b2")]),
      exercise("c", [set("c1")]),
    ];
    const { next, removed } = removeDraftExercise(draft, "b");

    expect(next.map((item) => item.id)).toEqual(["a", "c"]);
    expect(removed?.index).toBe(1);

    const restored = removed ? restoreDraftExercise(next, removed) : next;

    expect(restored).toEqual(draft);
    expect(restored[1]).toBe(draft[1]);
    expect(removed ? restoreDraftExercise(restored, removed) : null).toBe(
      restored,
    );
  });

  it("reports nothing removed for an unknown exercise", () => {
    const draft = [exercise("a", [set("a1")])];

    expect(removeDraftExercise(draft, "missing")).toEqual({
      next: draft,
      removed: null,
    });
  });
});

describe("moveDraftExercise", () => {
  it("swaps with the neighbour and stops at the ends", () => {
    const draft = [exercise("a", []), exercise("b", []), exercise("c", [])];

    expect(moveDraftExercise(draft, "b", "up").map((item) => item.id)).toEqual([
      "b",
      "a",
      "c",
    ]);
    expect(
      moveDraftExercise(draft, "b", "down").map((item) => item.id),
    ).toEqual(["a", "c", "b"]);
    expect(moveDraftExercise(draft, "a", "up")).toBe(draft);
    expect(moveDraftExercise(draft, "c", "down")).toBe(draft);
  });
});
