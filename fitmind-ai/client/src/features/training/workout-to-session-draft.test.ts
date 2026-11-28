import { describe, expect, it } from "vitest";

import type { WorkoutDetailDto } from "../../../../shared/src/training";
import type { DictionaryExercise } from "./dictionary-api";
import {
  buildWorkoutEditPlan,
  mapWorkoutToNewSessionDraft,
  mapWorkoutToSessionInitialDraft,
} from "./workout-to-session-draft";

const benchId = "11111111-1111-4111-8111-111111111111";
const rowId = "22222222-2222-4222-8222-222222222222";
const setId = "33333333-3333-4333-8333-333333333333";

function createExercise(
  overrides: Partial<DictionaryExercise> = {},
): DictionaryExercise {
  return {
    code: "bench_press_barbell",
    common_mistakes_zh: ["避免耸肩", "避免弹起"],
    equipment: "barbell",
    equipment_notes_zh: "确认杠铃路径稳定。",
    id: benchId,
    movement_pattern: "horizontal_push",
    muscles: [],
    name_en: "Barbell Bench Press",
    name_zh: "\u6760\u94c3\u5367\u63a8",
    technique_cues_zh: ["肩胛稳定", "控制下降"],
    ...overrides,
  };
}

function createWorkout(
  overrides: Partial<WorkoutDetailDto> = {},
): WorkoutDetailDto {
  return {
    duration_minutes: 45,
    ended_at: "2026-05-31T09:15:00.000Z",
    id: "99999999-9999-4999-8999-999999999999",
    notes: "solid session",
    performed_at: "2026-05-31T08:30:00.000Z",
    sets: [
      {
        created_at: "2026-05-31T08:35:00.000Z",
        exercise_id: benchId,
        id: setId,
        is_warmup: false,
        notes: null,
        reps: 10,
        rpe: 8,
        set_index: 1,
        weight_kg: 60,
      },
    ],
    started_at: "2026-05-31T08:30:00.000Z",
    ...overrides,
  };
}

describe("mapWorkoutToSessionInitialDraft", () => {
  it("maps an existing workout into an edit composer draft", () => {
    const draft = mapWorkoutToSessionInitialDraft(createWorkout(), [
      createExercise(),
    ]);

    expect(draft).toMatchObject({
      durationMin: 45,
      endedAt: "2026-05-31T09:15:00.000Z",
      note: "solid session",
      performedAt: "2026-05-31T08:30:00.000Z",
      source: "edit",
      startedAt: "2026-05-31T08:30:00.000Z",
      workoutId: "99999999-9999-4999-8999-999999999999",
    });
    expect(draft.exercises[0]).toMatchObject({
      exerciseId: benchId,
      matchStatus: "matched",
      sets: [
        {
          completed: true,
          persistedSetId: setId,
          reps: "10",
          weightKg: "60",
        },
      ],
    });
  });

  it("preserves unset historical start and end time", () => {
    const draft = mapWorkoutToSessionInitialDraft(
      createWorkout({
        duration_minutes: null,
        ended_at: null,
        started_at: null,
      }),
      [createExercise()],
    );

    expect(draft.startedAt).toBeNull();
    expect(draft.endedAt).toBeNull();
    expect(draft.durationMin).toBeNull();
  });
});

describe("mapWorkoutToNewSessionDraft", () => {
  const now = new Date("2026-11-28T10:00:00.000Z");
  const dictionary = [
    createExercise(),
    createExercise({
      code: "seated_cable_row",
      id: rowId,
      name_en: "Seated Cable Row",
      name_zh: "坐姿划船",
    }),
  ];

  function sourceWorkout(): WorkoutDetailDto {
    return createWorkout({
      sets: [
        {
          created_at: "2026-05-31T08:36:00.000Z",
          exercise_id: benchId,
          id: "44444444-4444-4444-8444-444444444444",
          is_warmup: false,
          notes: null,
          reps: 8,
          rpe: 8.5,
          set_index: 2,
          weight_kg: 80,
        },
        {
          created_at: "2026-05-31T08:31:00.000Z",
          exercise_id: benchId,
          id: "55555555-5555-4555-8555-555555555555",
          is_warmup: true,
          notes: null,
          reps: 10,
          rpe: 7.5,
          set_index: 1,
          weight_kg: 40,
        },
        {
          created_at: "2026-05-31T08:40:00.000Z",
          exercise_id: rowId,
          id: "66666666-6666-4666-8666-666666666666",
          is_warmup: false,
          notes: null,
          reps: 12,
          rpe: null,
          set_index: 1,
          weight_kg: 50,
        },
      ],
    });
  }

  it("starts a new manual session that is not linked to the source workout", () => {
    const draft = mapWorkoutToNewSessionDraft(sourceWorkout(), dictionary, now);

    expect(draft.source).toBe("manual");
    expect(draft.workoutId).toBeUndefined();
    expect(draft.originalWorkout).toBeUndefined();
    expect(draft.performedAt).toBe(now.toISOString());
    expect(draft.startedAt).toBe(now.toISOString());
    expect(draft.endedAt).toBeNull();
    expect(draft.durationMin).toBeNull();
    expect(draft.note).toBeNull();
  });

  it("leaves every set not done and without a persisted id", () => {
    const draft = mapWorkoutToNewSessionDraft(sourceWorkout(), dictionary, now);
    const sets = draft.exercises.flatMap((exercise) => exercise.sets);
    const ids = sets.map((set) => set.id);

    expect(sets).toHaveLength(3);
    expect(sets.every((set) => set.completed === false)).toBe(true);
    expect(sets.every((set) => !set.persistedSetId)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => !id.startsWith("persisted-"))).toBe(true);
  });

  it("keeps exercise order, set order, weight, reps, warm-up flag and RPE", () => {
    const draft = mapWorkoutToNewSessionDraft(sourceWorkout(), dictionary, now);

    expect(
      draft.exercises.map((exercise) => ({
        exerciseId: exercise.exerciseId,
        sets: exercise.sets.map((set) => ({
          isWarmup: set.isWarmup,
          reps: set.reps,
          rpe: set.rpe,
          weightKg: set.weightKg,
        })),
      })),
    ).toEqual([
      {
        exerciseId: benchId,
        sets: [
          { isWarmup: true, reps: "10", rpe: 7.5, weightKg: "40" },
          { isWarmup: false, reps: "8", rpe: 8.5, weightKg: "80" },
        ],
      },
      {
        exerciseId: rowId,
        sets: [{ isWarmup: false, reps: "12", rpe: null, weightKg: "50" }],
      },
    ]);
  });

  it("does not touch the source workout or the edit-mode mapping", () => {
    const workout = sourceWorkout();
    const before = structuredClone(workout);

    mapWorkoutToNewSessionDraft(workout, dictionary, now);

    expect(workout).toEqual(before);

    const edit = mapWorkoutToSessionInitialDraft(workout, dictionary);

    expect(edit.source).toBe("edit");
    expect(edit.workoutId).toBe(workout.id);
    expect(
      edit.exercises
        .flatMap((exercise) => exercise.sets)
        .every((set) => set.completed),
    ).toBe(true);
  });
});

describe("buildWorkoutEditPlan", () => {
  it("detects metadata, set updates, set additions, and set deletions", () => {
    const original = createWorkout({
      sets: [
        createWorkout().sets[0]!,
        {
          created_at: "2026-05-31T08:40:00.000Z",
          exercise_id: rowId,
          id: "44444444-4444-4444-8444-444444444444",
          is_warmup: false,
          notes: null,
          reps: 12,
          rpe: 7,
          set_index: 1,
          weight_kg: 50,
        },
      ],
    });
    const draft = mapWorkoutToSessionInitialDraft(original, [
      createExercise(),
      createExercise({
        code: "seated_cable_row",
        id: rowId,
        name_en: "Seated Cable Row",
        name_zh: "\u5750\u59ff\u5212\u8239",
      }),
    ]);

    draft.note = "updated note";
    draft.startedAt = "2026-05-31T08:45:00.000Z";
    draft.endedAt = "2026-05-31T09:45:00.000Z";
    draft.durationMin = 60;
    draft.exercises[0]!.sets[0]!.reps = "8";
    draft.exercises[0]!.sets.push({
      completed: true,
      effort: "hard",
      id: "new-set",
      isWarmup: false,
      persistedSetId: null,
      reps: "6",
      restSeconds: null,
      weightKg: "70",
    });
    draft.exercises = draft.exercises.filter(
      (exercise) => exercise.exerciseId !== rowId,
    );

    const plan = buildWorkoutEditPlan(original, draft);

    expect(plan.workoutPatch).toEqual({
      duration_minutes: 60,
      ended_at: "2026-05-31T09:45:00.000Z",
      notes: "updated note",
      performed_at: "2026-05-31T08:45:00.000Z",
      started_at: "2026-05-31T08:45:00.000Z",
    });
    expect(plan.setPatches).toEqual([
      {
        input: {
          is_warmup: false,
          reps: 8,
          rpe: 8,
          set_index: 1,
          weight_kg: 60,
        },
        setId,
      },
    ]);
    expect(plan.setAdds).toEqual([
      {
        exercise_id: benchId,
        is_warmup: false,
        reps: 6,
        rpe: 9,
        set_index: 2,
        weight_kg: 70,
      },
    ]);
    expect(plan.setDeletes).toEqual(["44444444-4444-4444-8444-444444444444"]);
  });
});

describe("buildWorkoutEditPlan keeps what the user did not touch", () => {
  const warmupSetId = "44444444-4444-4444-8444-444444444444";
  const unratedSetId = "55555555-5555-4555-8555-555555555555";

  function detailedWorkout(): WorkoutDetailDto {
    return createWorkout({
      sets: [
        {
          created_at: "2026-05-31T08:31:00.000Z",
          exercise_id: benchId,
          id: warmupSetId,
          is_warmup: true,
          notes: null,
          reps: 10,
          rpe: 7.5,
          set_index: 1,
          weight_kg: 40,
        },
        {
          created_at: "2026-05-31T08:35:00.000Z",
          exercise_id: benchId,
          id: setId,
          is_warmup: false,
          notes: null,
          reps: 8,
          rpe: 8.5,
          set_index: 2,
          weight_kg: 80,
        },
        {
          created_at: "2026-05-31T08:40:00.000Z",
          exercise_id: benchId,
          id: unratedSetId,
          is_warmup: false,
          notes: null,
          reps: 6,
          rpe: null,
          set_index: 3,
          weight_kg: 82.5,
        },
      ],
    });
  }

  it("writes nothing when an edit is saved without changes", () => {
    const workout = detailedWorkout();
    const draft = mapWorkoutToSessionInitialDraft(workout, [createExercise()]);

    expect(buildWorkoutEditPlan(workout, draft)).toEqual({
      setAddSources: [],
      setAdds: [],
      setDeletes: [],
      setPatches: [],
      workoutPatch: null,
    });
  });

  it("rewrites RPE only on the set whose effort the user changed", () => {
    const workout = detailedWorkout();
    const draft = mapWorkoutToSessionInitialDraft(workout, [createExercise()]);
    const sets = draft.exercises[0]?.sets ?? [];
    const changed = sets[1];

    if (!changed) {
      throw new Error("fixture set missing");
    }

    changed.effort = "hard";

    expect(buildWorkoutEditPlan(workout, draft).setPatches).toEqual([
      {
        input: {
          is_warmup: false,
          reps: 8,
          rpe: 9,
          set_index: 2,
          weight_kg: 80,
        },
        setId,
      },
    ]);
  });

  it("persists a warm-up toggle on an existing set", () => {
    const workout = detailedWorkout();
    const draft = mapWorkoutToSessionInitialDraft(workout, [createExercise()]);
    const warmup = draft.exercises[0]?.sets[0];

    if (!warmup) {
      throw new Error("fixture set missing");
    }

    warmup.isWarmup = false;

    expect(buildWorkoutEditPlan(workout, draft).setPatches).toEqual([
      {
        input: {
          is_warmup: false,
          reps: 10,
          rpe: 7.5,
          set_index: 1,
          weight_kg: 40,
        },
        setId: warmupSetId,
      },
    ]);
  });

  it("keeps the warm-up flag on sets added during an edit", () => {
    const workout = detailedWorkout();
    const draft = mapWorkoutToSessionInitialDraft(workout, [createExercise()]);
    const exercise = draft.exercises[0];

    if (!exercise) {
      throw new Error("fixture exercise missing");
    }

    exercise.sets.push({
      completed: true,
      effort: "normal",
      id: "new-warmup",
      isWarmup: true,
      reps: "12",
      restSeconds: null,
      weightKg: "20",
    });

    expect(buildWorkoutEditPlan(workout, draft).setAdds).toEqual([
      {
        exercise_id: benchId,
        is_warmup: true,
        reps: 12,
        rpe: 8,
        set_index: 4,
        weight_kg: 20,
      },
    ]);
  });
});
