import { describe, expect, it, vi } from "vitest";

import type {
  AddWorkoutSetRequest,
  WorkoutDetailDto,
} from "../../../../shared/src/training";
import { HttpClientError } from "../../services/http-client";
import type { DraftExercise, DraftSet } from "./training-session-draft";
import {
  attachSavedSetIds,
  buildContinuedDraft,
  syncStoredSetIds,
} from "./training-session-resume";
import {
  executeTrainingSessionSave,
  prepareTrainingSessionSave,
  type SaveProgress,
  type TrainingSessionSaveApi,
} from "./training-session-save";

const SQUAT = "11111111-1111-4111-8111-111111111111";
const BENCH = "22222222-2222-4222-8222-222222222222";
const SQUAT_2 = "33333333-3333-4333-8333-333333333333";
const STARTED_AT = "2026-11-28T08:00:00.000Z";
const SAVED_AT = new Date("2026-11-28T09:01:30.000Z");
const EMPTY_PLAN = {
  setAddSources: [],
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

  // A save numbers the sets of one exercise across the whole draft, and an
  // import can list the same exercise on two cards.
  it("numbers one exercise across cards the way the save does", () => {
    const draft = [
      draftExercise(SQUAT, "杠铃深蹲", [draftSet("a-1", "100", "5", true)]),
      {
        ...draftExercise(SQUAT, "杠铃深蹲", [
          draftSet("b-1", "60", "10", true),
          draftSet("b-2", "60", "10", true),
        ]),
        id: "exercise-squat-again",
      },
    ];
    const workout = saveFirstTime(draft);
    const attached = attachSavedSetIds(draft, workout);

    expect(
      attached.flatMap((item) => item.sets.map((set) => set.persistedSetId)),
    ).toEqual(["saved-set-1", "saved-set-2", "saved-set-3"]);
    expect(saveAgain(workout, attached).editPlan).toEqual(EMPTY_PLAN);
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
    ).resolves.toEqual({
      addedSetIds: new Map(),
      hasWrites: false,
      kind: "edited",
      workout,
    });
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

describe("an edit that fails part-way", () => {
  it("is retried with only the writes that had not gone through", async () => {
    const draft = createDraft();
    const workout = saveFirstTime(draft);
    // After 继续练 both sets left open are ticked: two adds.
    const ticked = attachSavedSetIds(draft, workout).map((item) => ({
      ...item,
      sets: item.sets.map((set) => ({ ...set, completed: true })),
    }));
    const first = saveAgain(workout, ticked);

    expect(first.editPlan.setAddSources).toEqual(["sq-3", "bp-2"]);

    const api = createStoringApi(workout, { failAddAt: 2 });
    let progress: SaveProgress | null = null;

    await expect(
      executeTrainingSessionSave("token", first, api, (next) => {
        progress = next;
      }),
    ).rejects.toThrow("network");

    const reached = progress as SaveProgress | null;

    if (!reached) {
      throw new Error("Expected progress after the first add.");
    }

    expect(reached.addedSetIds).toEqual(new Map([["sq-3", "added-1"]]));

    const synced = syncStoredSetIds(
      ticked,
      reached.workout,
      reached.addedSetIds,
    );
    const retry = saveAgain(reached.workout, synced);

    expect(retry.editPlan).toEqual({
      ...EMPTY_PLAN,
      setAddSources: ["bp-2"],
      setAdds: [
        {
          exercise_id: BENCH,
          is_warmup: false,
          reps: 8,
          rpe: 8,
          set_index: 2,
          weight_kg: 60,
        },
      ],
    });
  });

  it("counts a set the server no longer has as deleted", async () => {
    const draft = createDraft();
    const workout = saveFirstTime(draft);
    const unticked = attachSavedSetIds(draft, workout).map((item) => ({
      ...item,
      sets: item.sets.map((set) =>
        set.id === "bp-1" ? { ...set, completed: false } : set,
      ),
    }));
    const plan = saveAgain(workout, unticked);
    const api = createStoringApi(workout, { deleteIsGone: true });

    const result = await executeTrainingSessionSave("token", plan, api);

    expect(result.workout.sets.map((set) => set.id)).toEqual([
      "saved-set-1",
      "saved-set-2",
    ]);
    // Once it is gone, nothing points at it any more.
    expect(
      setOf(syncStoredSetIds(unticked, result.workout, new Map()), BENCH, 0)
        .persistedSetId,
    ).toBeNull();
  });
});

describe("swapping an exercise after 继续练", () => {
  it("moves its stored sets to the new exercise", () => {
    const draft = createDraft();
    const workout = saveFirstTime(draft);
    const swapped = attachSavedSetIds(draft, workout).map((item) =>
      item.exerciseId === BENCH ? { ...item, exerciseId: SQUAT_2 } : item,
    );
    const { editPlan } = saveAgain(workout, swapped);

    expect(editPlan.setPatches).toEqual([
      {
        input: {
          exercise_id: SQUAT_2,
          is_warmup: false,
          reps: 8,
          rpe: 8,
          set_index: 1,
          weight_kg: 60,
        },
        setId: "saved-set-3",
      },
    ]);
  });
});

/** A server that keeps what it was sent, failing where told to. */
function createStoringApi(
  start: WorkoutDetailDto,
  options: { deleteIsGone?: boolean; failAddAt?: number } = {},
): TrainingSessionSaveApi {
  let stored = start;
  let adds = 0;

  return {
    addWorkoutSet: vi.fn(
      async (
        _token: string,
        _workoutId: string,
        input: AddWorkoutSetRequest,
      ) => {
        adds += 1;

        if (adds === options.failAddAt) {
          throw new Error("network");
        }

        stored = {
          ...stored,
          sets: [
            ...stored.sets,
            {
              created_at: SAVED_AT.toISOString(),
              exercise_id: input.exercise_id,
              id: `added-${adds}`,
              is_warmup: input.is_warmup,
              notes: null,
              reps: input.reps,
              rpe: input.rpe ?? null,
              set_index: input.set_index,
              weight_kg: input.weight_kg,
            },
          ],
        };

        return stored;
      },
    ),
    createWorkout: vi.fn(async () => {
      throw new Error("createWorkout must not be called.");
    }),
    deleteWorkoutSet: vi.fn(async (_token: string, setId: string) => {
      stored = {
        ...stored,
        sets: stored.sets.filter((set) => set.id !== setId),
      };

      if (options.deleteIsGone) {
        throw new HttpClientError({
          code: "NOT_FOUND",
          message: "Set not found.",
          status: 404,
        });
      }
    }),
    getWorkoutDetail: vi.fn(async () => stored),
    updateWorkout: vi.fn(async () => stored),
    updateWorkoutSet: vi.fn(async () => undefined),
  };
}

function createRecordingApi(): TrainingSessionSaveApi & { calls: unknown[][] } {
  const calls: unknown[][] = [];
  const record = (name: string) =>
    vi.fn(async (...args: unknown[]) => {
      calls.push([name, ...args]);
    });

  return {
    addWorkoutSet: vi.fn(async (...args: unknown[]) => {
      calls.push(["addWorkoutSet", ...args]);
      throw new Error("addWorkoutSet must not be called.");
    }),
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
