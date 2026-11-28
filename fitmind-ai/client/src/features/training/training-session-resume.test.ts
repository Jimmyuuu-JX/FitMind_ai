import { describe, expect, it, vi } from "vitest";

import type { WorkoutDetailDto } from "../../../../shared/src/training";
import type { DraftExercise, DraftSet } from "./training-session-draft";
import {
  attachSavedSetIds,
  buildContinuedDraft,
} from "./training-session-resume";
import {
  executeTrainingSessionSave,
  prepareTrainingSessionSave,
  type TrainingSessionSaveApi,
} from "./training-session-save";

const SQUAT = "11111111-1111-4111-8111-111111111111";
const BENCH = "22222222-2222-4222-8222-222222222222";
const STARTED_AT = "2026-11-28T08:00:00.000Z";
const SAVED_AT = new Date("2026-11-28T09:01:30.000Z");
const EMPTY_PLAN = {
  setAdds: [],
  setDeletes: [],
  setPatches: [],
  workoutPatch: null,
};

function draftSet(
  id: string,
  weight: string,
  reps: string,
  completed: boolean,
): DraftSet {
  return {
    completed,
    effort: "normal",
    id,
    isWarmup: false,
    reps,
    restSeconds: null,
    weightKg: weight,
  };
}

function draftExercise(
  exerciseId: string,
  name: string,
  sets: DraftSet[],
): DraftExercise {
  return {
    candidateExercises: [],
    categoryLabel: "腿",
    exercise: null,
    exerciseId,
    id: `exercise-${exerciseId}`,
    inputName: null,
    isExpanded: false,
    loadType: "weighted",
    matchStatus: "matched",
    name,
    sets,
  };
}

/** Squat: two ticked sets and one left unticked. Bench: one ticked, one not. */
function createDraft(): DraftExercise[] {
  return [
    draftExercise(SQUAT, "杠铃深蹲", [
      draftSet("sq-1", "100", "5", true),
      draftSet("sq-2", "100", "5", true),
      draftSet("sq-3", "100", "5", false),
    ]),
    draftExercise(BENCH, "杠铃卧推", [
      draftSet("bp-1", "60", "8", true),
      draftSet("bp-2", "60", "8", false),
    ]),
  ];
}

/** Saves the draft as a new live workout and returns what the server stores. */
function saveFirstTime(draft: DraftExercise[]): WorkoutDetailDto {
  const plan = prepareTrainingSessionSave({
    draftDurationMin: null,
    draftEndedAt: null,
    draftExercises: draft,
    draftNote: "状态不错",
    draftPerformedAt: null,
    draftStartedAt: STARTED_AT,
    elapsedSeconds: 3690,
    initialDraft: null,
    mode: "create_active",
    now: SAVED_AT,
  });

  if (plan?.kind !== "create") {
    throw new Error("Expected a create plan.");
  }

  const { request } = plan;

  return {
    duration_minutes: request.duration_minutes ?? null,
    ended_at: request.ended_at ?? null,
    id: "99999999-9999-4999-8999-999999999999",
    notes: request.notes ?? null,
    performed_at: request.performed_at,
    sets: request.sets.map((set, index) => ({
      created_at: SAVED_AT.toISOString(),
      exercise_id: set.exercise_id,
      id: `saved-set-${index + 1}`,
      is_warmup: set.is_warmup,
      notes: null,
      reps: set.reps,
      rpe: set.rpe ?? null,
      set_index: set.set_index,
      weight_kg: set.weight_kg,
    })),
    started_at: request.started_at ?? null,
  };
}

/** 完成 pressed again after 继续练, with the times the page restored. */
function saveAgain(
  workout: WorkoutDetailDto,
  draft: DraftExercise[],
  note = workout.notes ?? "",
) {
  const plan = prepareTrainingSessionSave({
    draftDurationMin: workout.duration_minutes,
    draftEndedAt: workout.ended_at,
    draftExercises: draft,
    draftNote: note,
    draftPerformedAt: workout.performed_at,
    draftStartedAt: workout.started_at,
    elapsedSeconds: 7200,
    initialDraft: buildContinuedDraft(workout, draft),
    mode: "edit_existing",
    now: new Date("2026-11-28T11:00:00.000Z"),
  });

  if (plan?.kind !== "edit") {
    throw new Error("Expected an edit plan.");
  }

  return plan;
}

function setOf(draft: DraftExercise[], exerciseId: string, index: number) {
  const found = draft
    .find((item) => item.exerciseId === exerciseId)
    ?.sets.at(index);

  if (!found) {
    throw new Error("No such set.");
  }

  return found;
}

describe("attachSavedSetIds", () => {
  it("gives each ticked set the id the server stored it under", () => {
    const draft = createDraft();
    const attached = attachSavedSetIds(draft, saveFirstTime(draft));

    expect(setOf(attached, SQUAT, 0).persistedSetId).toBe("saved-set-1");
    expect(setOf(attached, SQUAT, 1).persistedSetId).toBe("saved-set-2");
    expect(setOf(attached, BENCH, 0).persistedSetId).toBe("saved-set-3");
  });

  it("leaves unticked sets without an id and keeps everything else", () => {
    const draft = createDraft();
    const attached = attachSavedSetIds(draft, saveFirstTime(draft));

    expect(setOf(attached, SQUAT, 2).persistedSetId).toBeNull();
    expect(setOf(attached, BENCH, 1).persistedSetId).toBeNull();
    expect(setOf(attached, SQUAT, 2)).toMatchObject({
      completed: false,
      id: "sq-3",
      reps: "5",
      weightKg: "100",
    });
  });

  it("drops the id of a set that is no longer ticked", () => {
    const draft = createDraft();
    const first = attachSavedSetIds(draft, saveFirstTime(draft));
    const unticked = first.map((item) => ({
      ...item,
      sets: item.sets.map((set) =>
        set.id === "sq-2" ? { ...set, completed: false } : set,
      ),
    }));
    const reloaded: WorkoutDetailDto = {
      ...saveFirstTime(draft),
      sets: saveFirstTime(draft).sets.filter((set) => set.id !== "saved-set-2"),
    };
    const again = attachSavedSetIds(unticked, reloaded);

    expect(setOf(again, SQUAT, 1).persistedSetId).toBeNull();
  });
});

describe("saving again after 继续练", () => {
  it("sends nothing when nothing was changed", async () => {
    const draft = createDraft();
    const workout = saveFirstTime(draft);
    const plan = saveAgain(workout, attachSavedSetIds(draft, workout));
    const api = createRecordingApi();

    expect(plan.editPlan).toEqual(EMPTY_PLAN);
    await expect(
      executeTrainingSessionSave("token", plan, api),
    ).resolves.toEqual({ hasWrites: false, kind: "edited", workout: null });
    expect(api.calls).toEqual([]);
  });

  it("changes only the one set whose numbers were changed", () => {
    const draft = createDraft();
    const workout = saveFirstTime(draft);
    const attached = attachSavedSetIds(draft, workout).map((item) => ({
      ...item,
      sets: item.sets.map((set) =>
        set.id === "sq-2" ? { ...set, weightKg: "102.5" } : set,
      ),
    }));
    const { editPlan } = saveAgain(workout, attached);

    expect(editPlan.setPatches).toEqual([
      {
        input: {
          is_warmup: false,
          reps: 5,
          rpe: 8,
          set_index: 2,
          weight_kg: 102.5,
        },
        setId: "saved-set-2",
      },
    ]);
    expect(editPlan.setAdds).toEqual([]);
    expect(editPlan.setDeletes).toEqual([]);
    expect(editPlan.workoutPatch).toBeNull();
  });

  it("adds only the set that was newly ticked", () => {
    const draft = createDraft();
    const workout = saveFirstTime(draft);
    const attached = attachSavedSetIds(draft, workout).map((item) => ({
      ...item,
      sets: item.sets.map((set) =>
        set.id === "sq-3" ? { ...set, completed: true } : set,
      ),
    }));
    const { editPlan } = saveAgain(workout, attached);

    expect(editPlan.setAdds).toEqual([
      {
        exercise_id: SQUAT,
        is_warmup: false,
        reps: 5,
        rpe: 8,
        set_index: 3,
        weight_kg: 100,
      },
    ]);
    expect(editPlan.setPatches).toEqual([]);
    expect(editPlan.setDeletes).toEqual([]);
    expect(editPlan.workoutPatch).toBeNull();
  });

  it("deletes the stored set whose tick was taken away", () => {
    const draft = createDraft();
    const workout = saveFirstTime(draft);
    const attached = attachSavedSetIds(draft, workout).map((item) => ({
      ...item,
      sets: item.sets.map((set) =>
        set.id === "sq-2" ? { ...set, completed: false } : set,
      ),
    }));
    const { editPlan } = saveAgain(workout, attached);

    expect(editPlan.setDeletes).toEqual(["saved-set-2"]);
    expect(editPlan.setAdds).toEqual([]);
    expect(editPlan.setPatches).toEqual([]);
    expect(editPlan.workoutPatch).toBeNull();
  });

  it("renumbers the sets after a deleted one", () => {
    const draft = createDraft();
    const workout = saveFirstTime(draft);
    const attached = attachSavedSetIds(draft, workout).map((item) => ({
      ...item,
      sets: item.sets.map((set) =>
        set.id === "sq-1" ? { ...set, completed: false } : set,
      ),
    }));
    const { editPlan } = saveAgain(workout, attached);

    expect(editPlan.setDeletes).toEqual(["saved-set-1"]);
    expect(editPlan.setPatches).toEqual([
      {
        input: {
          is_warmup: false,
          reps: 5,
          rpe: 8,
          set_index: 1,
          weight_kg: 100,
        },
        setId: "saved-set-2",
      },
    ]);
  });

  it("updates only the note when only the note was changed", () => {
    const draft = createDraft();
    const workout = saveFirstTime(draft);
    const { editPlan } = saveAgain(
      workout,
      attachSavedSetIds(draft, workout),
      "最后一组很吃力",
    );

    expect(editPlan).toEqual({
      ...EMPTY_PLAN,
      workoutPatch: { notes: "最后一组很吃力" },
    });
  });
});

function createRecordingApi(): TrainingSessionSaveApi & { calls: unknown[][] } {
  const calls: unknown[][] = [];
  const record = (name: string) =>
    vi.fn(async (...args: unknown[]) => {
      calls.push([name, ...args]);
    });

  return {
    addWorkoutSet: record("addWorkoutSet"),
    calls,
    createWorkout: vi.fn(async () => {
      throw new Error("createWorkout must not be called.");
    }),
    deleteWorkoutSet: record("deleteWorkoutSet"),
    getWorkoutDetail: vi.fn(async () => {
      calls.push(["getWorkoutDetail"]);
      throw new Error("getWorkoutDetail must not be called.");
    }),
    updateWorkout: record("updateWorkout"),
    updateWorkoutSet: record("updateWorkoutSet"),
  };
}
