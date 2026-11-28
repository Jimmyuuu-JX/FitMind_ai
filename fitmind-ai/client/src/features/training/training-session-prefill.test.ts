import { describe, expect, it } from "vitest";

import type { DraftExercise, DraftSet } from "./training-session-draft";
import {
  buildDraftSetsFromPrevious,
  buildPlanDraftSets,
  extractPreviousSets,
  formatPreviousSummary,
  getSetDelta,
  matchPreviousSet,
  pickLatestWorkoutId,
  replaceUntouchedSets,
  type PreviousSet,
} from "./training-session-prefill";

function makeFactory(): () => DraftSet {
  let counter = 0;

  return () => {
    counter += 1;

    return {
      completed: false,
      effort: "normal",
      id: `set-${counter}`,
      isWarmup: false,
      reps: "",
      restSeconds: null,
      weightKg: "",
    };
  };
}

const work = (weightKg: number, reps: number): PreviousSet => ({
  isWarmup: false,
  reps,
  weightKg,
});

describe("pickLatestWorkoutId", () => {
  it("leaves out the edited workout and sessions not before the cut-off", () => {
    const sessions = [
      { performed_at: "2026-01-01T09:00:00.000Z", workout_id: "old" },
      { performed_at: "2026-03-01T09:00:00.000Z", workout_id: "edited" },
      { performed_at: "2026-05-01T09:00:00.000Z", workout_id: "later" },
    ];

    expect(
      pickLatestWorkoutId(sessions, {
        before: "2026-04-01T00:00:00.000Z",
        excludeWorkoutId: "edited",
      }),
    ).toBe("old");
    expect(
      pickLatestWorkoutId(sessions, { before: "2026-03-01T09:00:00.000Z" }),
    ).toBe("old");
  });

  it("takes the newest session of an oldest-first list", () => {
    expect(
      pickLatestWorkoutId([
        { performed_at: "2026-01-01T09:00:00.000Z", workout_id: "old" },
        { performed_at: "2026-03-01T09:00:00.000Z", workout_id: "mid" },
        { performed_at: "2026-05-01T09:00:00.000Z", workout_id: "new" },
      ]),
    ).toBe("new");
  });

  it("decides by time, not by position", () => {
    expect(
      pickLatestWorkoutId([
        { performed_at: "2026-05-01T09:00:00.000Z", workout_id: "new" },
        { performed_at: "2026-01-01T09:00:00.000Z", workout_id: "old" },
      ]),
    ).toBe("new");
  });

  it("returns null without sessions", () => {
    expect(pickLatestWorkoutId([])).toBeNull();
  });
});

describe("extractPreviousSets", () => {
  it("keeps one exercise's sets in set order", () => {
    const sets = [
      {
        exercise_id: "a",
        is_warmup: false,
        reps: 5,
        set_index: 2,
        weight_kg: 100,
      },
      {
        exercise_id: "b",
        is_warmup: false,
        reps: 8,
        set_index: 1,
        weight_kg: 50,
      },
      {
        exercise_id: "a",
        is_warmup: true,
        reps: 10,
        set_index: 1,
        weight_kg: 60,
      },
    ];
    const original = structuredClone(sets);

    expect(extractPreviousSets(sets, "a")).toEqual([
      { isWarmup: true, reps: 10, weightKg: 60 },
      { isWarmup: false, reps: 5, weightKg: 100 },
    ]);
    expect(sets).toEqual(original);
  });
});

describe("buildDraftSetsFromPrevious", () => {
  it("copies weight, reps and warm-up flag and completes nothing", () => {
    const sets = buildDraftSetsFromPrevious(
      [
        { isWarmup: true, reps: 10, weightKg: 60 },
        work(100, 5),
        work(102.5, 4),
      ],
      makeFactory(),
    );

    expect(
      sets.map((item) => [
        item.weightKg,
        item.reps,
        item.isWarmup,
        item.completed,
      ]),
    ).toEqual([
      ["60", "10", true, false],
      ["100", "5", false, false],
      ["102.5", "4", false, false],
    ]);
  });

  it("gives one blank set when there is no history", () => {
    const sets = buildDraftSetsFromPrevious([], makeFactory());

    expect(sets).toHaveLength(1);
    expect(sets[0]).toMatchObject({ completed: false, reps: "", weightKg: "" });
  });
});

describe("buildPlanDraftSets", () => {
  const plan = { rep_max: 8, rep_min: 5, sets: 3, target_weight_kg: 100 };

  it("uses the planned set count, plan weight and last reps inside the range", () => {
    const sets = buildPlanDraftSets(
      plan,
      [work(95, 6), work(95, 7)],
      makeFactory(),
    );

    expect(sets.map((item) => [item.weightKg, item.reps])).toEqual([
      ["100", "6"],
      ["100", "7"],
      ["100", "7"],
    ]);
  });

  it("falls back to the low end of the range when last reps are outside it", () => {
    const sets = buildPlanDraftSets(
      plan,
      [work(95, 12), work(95, 3)],
      makeFactory(),
    );

    expect(sets.map((item) => item.reps)).toEqual(["5", "5", "5"]);
  });

  it("takes the last weight when the plan has no target weight", () => {
    const sets = buildPlanDraftSets(
      { ...plan, target_weight_kg: null },
      [work(92.5, 6)],
      makeFactory(),
    );

    expect(sets.map((item) => item.weightKg)).toEqual(["92.5", "92.5", "92.5"]);
  });

  it("leaves weight blank without a target and without history", () => {
    const sets = buildPlanDraftSets(
      { ...plan, target_weight_kg: null },
      [],
      makeFactory(),
    );

    expect(sets.map((item) => [item.weightKg, item.reps])).toEqual([
      ["", "5"],
      ["", "5"],
      ["", "5"],
    ]);
  });

  it("ignores last warm-up sets and never completes anything", () => {
    const sets = buildPlanDraftSets(
      { ...plan, sets: 1 },
      [{ isWarmup: true, reps: 6, weightKg: 40 }, work(90, 8)],
      makeFactory(),
    );

    expect(sets).toHaveLength(1);
    expect(sets[0]).toMatchObject({
      completed: false,
      isWarmup: false,
      reps: "8",
      weightKg: "100",
    });
  });
});

describe("matchPreviousSet", () => {
  const previous: PreviousSet[] = [
    { isWarmup: true, reps: 10, weightKg: 40 },
    work(100, 5),
    work(100, 4),
  ];

  it("pairs warm-up with warm-up and working with working", () => {
    const sets = [{ isWarmup: true }, { isWarmup: false }, { isWarmup: false }];

    expect(matchPreviousSet(previous, sets, 0)).toEqual(previous[0]);
    expect(matchPreviousSet(previous, sets, 1)).toEqual(previous[1]);
    expect(matchPreviousSet(previous, sets, 2)).toEqual(previous[2]);
  });

  it("has no match for rows beyond last time", () => {
    const sets = [
      { isWarmup: false },
      { isWarmup: false },
      { isWarmup: false },
      { isWarmup: false },
    ];

    expect(matchPreviousSet(previous, sets, 2)).toBeUndefined();
    expect(matchPreviousSet(previous, sets, 3)).toBeUndefined();
    expect(matchPreviousSet(previous, sets, 9)).toBeUndefined();
  });
});

describe("getSetDelta", () => {
  it("shows the weight and reps difference", () => {
    expect(getSetDelta({ reps: "4", weightKg: "102.5" }, work(100, 5))).toEqual(
      {
        reps: "-1 次",
        weight: "+2.5 kg",
      },
    );
    expect(getSetDelta({ reps: "7", weightKg: "95" }, work(100, 5))).toEqual({
      reps: "+2 次",
      weight: "-5 kg",
    });
  });

  it("shows nothing when unchanged, blank or without a previous set", () => {
    expect(getSetDelta({ reps: "5", weightKg: "100" }, work(100, 5))).toEqual({
      reps: null,
      weight: null,
    });
    expect(getSetDelta({ reps: "", weightKg: "" }, work(100, 5))).toEqual({
      reps: null,
      weight: null,
    });
    expect(getSetDelta({ reps: "6", weightKg: "110" }, undefined)).toEqual({
      reps: null,
      weight: null,
    });
  });

  it("does not drift on floating point sums", () => {
    expect(
      getSetDelta({ reps: "5", weightKg: "100.3" }, work(100.1, 5)).weight,
    ).toBe("+0.2 kg");
  });
});

describe("formatPreviousSummary", () => {
  it("collapses identical working sets and lists differing ones", () => {
    expect(
      formatPreviousSummary([
        { isWarmup: true, reps: 10, weightKg: 60 },
        work(100, 5),
        work(100, 5),
        work(100, 5),
      ]),
    ).toBe("100 kg × 5 × 3");
    expect(formatPreviousSummary([work(100, 5)])).toBe("100 kg × 5");
    expect(formatPreviousSummary([work(100, 5), work(102.5, 3)])).toBe(
      "100 kg × 5 · 102.5 kg × 3",
    );
    expect(formatPreviousSummary([work(0, 12), work(0, 12)])).toBe(
      "自重 × 12 × 2",
    );
    expect(formatPreviousSummary([])).toBeNull();
  });
});

describe("replaceUntouchedSets", () => {
  function draftExercise(sets: DraftSet[]): DraftExercise {
    return {
      candidateExercises: [],
      categoryLabel: "腿",
      exercise: null,
      exerciseId: "squat",
      id: "squat",
      inputName: null,
      isExpanded: false,
      loadType: "weighted",
      matchStatus: "matched",
      name: "杠铃深蹲",
      sets,
    };
  }

  it("swaps sets only while the exercise still holds its first sets", () => {
    const factory = makeFactory();
    const initial = [factory()];
    const prefilled = [factory(), factory()];
    const draft = [draftExercise(initial)];

    expect(
      replaceUntouchedSets(draft, "squat", initial, prefilled)[0]?.sets,
    ).toBe(prefilled);

    const edited = [draftExercise([{ ...initial[0]!, weightKg: "60" }])];

    expect(replaceUntouchedSets(edited, "squat", initial, prefilled)).toBe(
      edited,
    );
    expect(replaceUntouchedSets([], "squat", initial, prefilled)).toEqual([]);
  });
});
