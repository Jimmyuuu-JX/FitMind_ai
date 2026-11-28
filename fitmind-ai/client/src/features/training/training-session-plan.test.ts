import { describe, expect, it } from "vitest";

import type { PlannedWorkoutExercise } from "../assistant/planned-workout-api";
import type { DictionaryExercise } from "./dictionary-api";
import type { DraftSet } from "./training-session-draft";
import { buildPlanDraft } from "./training-session-plan";

function libraryExercise(id: string, nameZh: string): DictionaryExercise {
  return {
    code: id,
    common_mistakes_zh: [],
    equipment: "barbell",
    equipment_notes_zh: null,
    id,
    movement_pattern: "squat",
    muscles: [
      { code: "quads", contribution_weight: 0.6, is_primary: true },
      { code: "glutes", contribution_weight: 0.4, is_primary: false },
    ],
    name_en: id,
    name_zh: nameZh,
    technique_cues_zh: [],
  };
}

function planned(
  name: string,
  overrides: Partial<PlannedWorkoutExercise> = {},
): PlannedWorkoutExercise {
  return {
    basis: "",
    exercise_name: name,
    rep_max: 8,
    rep_min: 5,
    sets: 3,
    target_weight_kg: null,
    ...overrides,
  };
}

function factory(): () => DraftSet {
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

const LIBRARY = [
  libraryExercise("squat", "杠铃深蹲"),
  libraryExercise("rdl", "罗马尼亚硬拉"),
];

describe("buildPlanDraft", () => {
  it("keeps plan order, resolves by id or exact name and counts the rest", () => {
    const result = buildPlanDraft(
      [
        planned("罗马尼亚硬拉", { sets: 2, target_weight_kg: 80 }),
        planned("杠铃深蹲", { exercise_id: "squat", sets: 4 }),
        planned("杠铃深蹲 "),
        planned("不存在的动作"),
        planned("深蹲"),
      ],
      LIBRARY,
      factory(),
    );

    expect(result.missingCount).toBe(2);
    expect(result.entries.map((entry) => entry.draft.exerciseId)).toEqual([
      "rdl",
      "squat",
    ]);
    expect(
      result.entries.map((entry) =>
        entry.draft.sets.map((set) => [set.weightKg, set.reps, set.completed]),
      ),
    ).toEqual([
      [
        ["80", "5", false],
        ["80", "5", false],
      ],
      [
        ["", "5", false],
        ["", "5", false],
        ["", "5", false],
        ["", "5", false],
      ],
    ]);
    expect(result.entries[1]?.plan.sets).toBe(4);
  });

  it("keeps a planned exercise whose id the library does not list", () => {
    const result = buildPlanDraft(
      [planned("腿举", { exercise_id: "leg-press" })],
      LIBRARY,
      factory(),
    );

    expect(result.missingCount).toBe(0);
    expect(result.entries[0]?.draft).toMatchObject({
      exerciseId: "leg-press",
      matchStatus: "matched",
      name: "腿举",
    });
  });
});
