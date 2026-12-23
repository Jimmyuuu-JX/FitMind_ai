import { describe, expect, it } from "vitest";

import { exerciseMuscleSeeds } from "../../db/seed-data/exercise-muscles.js";
import { exerciseSeeds } from "../../db/seed-data/exercises.js";
import { generateNextWeekPlan } from "./next-week-plan-generator.js";
import { PLAN_STAPLE_EXERCISE_CODES } from "./plan-staple-exercises.js";
import type { PlanExerciseCatalogItem } from "./react-planner-types.js";

const catalog: PlanExerciseCatalogItem[] = exerciseSeeds.map((exercise) => ({
  exerciseId: exercise.code,
  exerciseName: exercise.nameZh,
  equipment: exercise.equipment,
  movementPattern: exercise.movementPattern,
  primaryMuscles: exerciseMuscleSeeds
    .filter(
      (mapping) => mapping.exerciseCode === exercise.code && mapping.isPrimary,
    )
    .map((mapping) => mapping.muscleCode),
  defaultRestSeconds: exercise.defaultRestSeconds,
  isPlanStaple: PLAN_STAPLE_EXERCISE_CODES.has(exercise.code),
}));

function planWith(
  exerciseCatalog: PlanExerciseCatalogItem[],
  topExercises: Parameters<typeof generateNextWeekPlan>[0]["topExercises"] = [],
) {
  return generateNextWeekPlan({
    progressionMode: "maintain",
    weakArea: null,
    topExercises,
    focusExercise: null,
    preferences: { weeklyDays: 4, sessionDurationMinutes: 60 },
    exerciseCatalog,
  });
}

describe("plan staple exercises", () => {
  it("names only exercises that exist in the dictionary", () => {
    const codes = new Set<string>(exerciseSeeds.map((item) => item.code));

    expect(
      [...PLAN_STAPLE_EXERCISE_CODES].filter((code) => !codes.has(code)),
    ).toEqual([]);
  });

  it("plans a newcomer the same way with or without the other exercises", () => {
    const staplesOnly = catalog.filter((item) => item.isPlanStaple);

    expect(staplesOnly.length).toBeLessThan(catalog.length);
    expect(planWith(catalog)).toEqual(planWith(staplesOnly));
  });

  it("still plans a non-staple exercise the user has trained", () => {
    const plan = planWith(catalog, [
      {
        exerciseId: "pendulum_squat",
        exerciseName: "钟摆深蹲",
        estimated1RmKg: null,
        maxWeightKg: 85,
        setCount: 12,
      },
    ]);
    const planned = plan.exercises.find(
      (item) => item.exercise_id === "pendulum_squat",
    );

    expect(planned?.target_weight_kg).toBe(85);
    expect(planned?.alternatives?.length).toBeGreaterThan(0);
    expect(
      planned?.alternatives?.every((item) =>
        PLAN_STAPLE_EXERCISE_CODES.has(item.exercise_id),
      ),
    ).toBe(true);
  });
});
