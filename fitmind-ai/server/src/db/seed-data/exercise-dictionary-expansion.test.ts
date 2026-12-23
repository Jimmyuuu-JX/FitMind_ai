import { describe, expect, it } from "vitest";

import { exerciseMuscleSeeds } from "./exercise-muscles.js";
import { exerciseSeeds } from "./exercises.js";
import { muscleGroupSeeds } from "./muscle-groups.js";
import {
  BROAD_EXERCISE_ALIASES,
  SYSTEM_EXERCISE_ALIASES,
} from "../../services/training/exercise-aliases.js";
import { matchExercise } from "../../services/training/exercise-matching-service.js";

const dictionary = exerciseSeeds.map((exercise) => ({
  id: exercise.code,
  code: exercise.code,
  name_en: exercise.nameEn,
  name_zh: exercise.nameZh,
}));

describe("exercise dictionary expansion seeds", () => {
  it("includes common intake exercises requested by Chinese workout logging", () => {
    const codes = new Set<string>(
      exerciseSeeds.map((exercise) => exercise.code),
    );

    for (const code of [
      "shoulder_press_dumbbell",
      "seated_dumbbell_shoulder_press",
      "pull_up_bodyweight",
      "chin_up_bodyweight",
      "lateral_raise_dumbbell",
      "barbell_row",
      "dumbbell_row",
      "cable_fly",
      "leg_extension_machine",
      "leg_curl_machine",
      "hip_thrust_barbell",
      "bulgarian_split_squat",
      "hammer_curl_dumbbell",
    ]) {
      expect(codes.has(code), `${code} should exist in exercise seeds`).toBe(
        true,
      );
    }
  });

  it("adds deterministic muscle-load mappings for new common movements", () => {
    const mappingKeys = new Set<string>(
      exerciseMuscleSeeds.map(
        (mapping) => `${mapping.exerciseCode}:${mapping.muscleCode}`,
      ),
    );

    for (const key of [
      "shoulder_press_dumbbell:front_delts",
      "shoulder_press_dumbbell:side_delts",
      "shoulder_press_dumbbell:triceps",
      "pull_up_bodyweight:lats",
      "pull_up_bodyweight:upper_back",
      "pull_up_bodyweight:biceps",
      "lateral_raise_dumbbell:side_delts",
      "dumbbell_row:upper_back",
      "dumbbell_row:lats",
      "dumbbell_row:biceps",
      "dumbbell_row:rear_delts",
    ]) {
      expect(
        mappingKeys.has(key),
        `${key} should exist in exercise-muscles`,
      ).toBe(true);
    }
  });

  it("adds Chinese detail content for every exercise", () => {
    for (const exercise of exerciseSeeds) {
      expect(
        exercise.techniqueCuesZh.length,
        `${exercise.code} should include at least two technique cues`,
      ).toBeGreaterThanOrEqual(2);
      expect(
        exercise.commonMistakesZh.length,
        `${exercise.code} should include at least two common mistakes`,
      ).toBeGreaterThanOrEqual(2);
      expect(
        exercise.equipmentNotesZh.trim().length,
        `${exercise.code} should include equipment notes`,
      ).toBeGreaterThan(0);
    }
  });

  it("gives every exercise one primary muscle that exists", () => {
    const muscleCodes = new Set<string>(
      muscleGroupSeeds.map((muscle) => muscle.code),
    );

    for (const exercise of exerciseSeeds) {
      const mappings = exerciseMuscleSeeds.filter(
        (mapping) => mapping.exerciseCode === exercise.code,
      );

      expect(
        new Set(
          mappings
            .filter((mapping) => mapping.isPrimary)
            .map((mapping) => mapping.muscleCode),
        ).size,
        `${exercise.code} should have one primary muscle`,
      ).toBe(1);
      expect(
        mappings.every((mapping) => muscleCodes.has(mapping.muscleCode)),
        `${exercise.code} should only map to known muscles`,
      ).toBe(true);
    }
  });

  it("keeps codes and names unique", () => {
    for (const key of ["code", "nameEn", "nameZh"] as const) {
      const values = exerciseSeeds.map((exercise) => exercise[key]);

      expect(new Set(values).size, key).toBe(values.length);
    }
  });

  it("resolves every name and alias to exactly its own exercise", () => {
    const phrases: Array<readonly [string, string]> = [
      ...exerciseSeeds.flatMap((exercise) => [
        [exercise.nameZh, exercise.code] as const,
        [exercise.nameEn, exercise.code] as const,
      ]),
      ...Object.entries(SYSTEM_EXERCISE_ALIASES).flatMap(([code, aliases]) =>
        aliases.map((alias) => [alias, code] as const),
      ),
    ];

    for (const [phrase, code] of phrases) {
      expect(
        matchExercise(phrase, dictionary).matched_exercise_id,
        `${phrase} should resolve to ${code}`,
      ).toBe(code);
    }
  });

  it("offers only existing exercises for broad names", () => {
    const codes = new Set<string>(
      exerciseSeeds.map((exercise) => exercise.code),
    );

    for (const [phrase, candidates] of Object.entries(BROAD_EXERCISE_ALIASES)) {
      expect(candidates.filter((code) => !codes.has(code))).toEqual([]);
      expect(matchExercise(phrase, dictionary).match_status).toBe("ambiguous");
    }
  });
});
