import type {
  CreateWorkoutRequest,
  WorkoutDetailDto,
} from "../../../../shared/src/training";
import { HttpClientError } from "../../services/http-client";
import {
  addWorkoutSet,
  createWorkout,
  deleteWorkoutSet,
  getWorkoutDetail,
  updateWorkout,
  updateWorkoutSet,
} from "./workout-api";
import {
  buildWorkoutRequestFromDraft,
  type DraftExercise,
  type TrainingSessionInitialDraft,
} from "./training-session-draft";
import {
  buildWorkoutEditPlan,
  type WorkoutEditPlan,
} from "./workout-to-session-draft";

export type TrainingSessionSaveMode =
  | "create_active"
  | "create_from_intake"
  | "edit_existing";

export interface TrainingSessionSavePreparationInput {
  draftDurationMin: number | null;
  draftEndedAt: string | null;
  draftExercises: DraftExercise[];
  draftNote: string;
  draftPerformedAt: string | null;
  draftStartedAt: string | null;
  elapsedSeconds: number;
  initialDraft?: TrainingSessionInitialDraft | null | undefined;
  mode: TrainingSessionSaveMode;
  now: Date;
}

export type TrainingSessionSavePlan =
  | { kind: "create"; request: CreateWorkoutRequest }
  | {
      /** The workout as the server holds it before these writes. */
      base: WorkoutDetailDto;
      editPlan: WorkoutEditPlan;
      kind: "edit";
    };

/** Where an edit save stands after the writes that have gone through. */
export interface SaveProgress {
  /** Stored set ids of the sets added so far, by draft set id. */
  addedSetIds: ReadonlyMap<string, string>;
  /** The workout as the server now holds it. */
  workout: WorkoutDetailDto;
}

export interface TrainingSessionSaveApi {
  addWorkoutSet: (
    token: string,
    workoutId: string,
    input: WorkoutEditPlan["setAdds"][number],
  ) => Promise<WorkoutDetailDto>;
  createWorkout: (
    token: string,
    input: CreateWorkoutRequest,
  ) => Promise<WorkoutDetailDto>;
  deleteWorkoutSet: (token: string, setId: string) => Promise<unknown>;
  getWorkoutDetail: (
    token: string,
    workoutId: string,
  ) => Promise<WorkoutDetailDto>;
  updateWorkout: (
    token: string,
    workoutId: string,
    input: NonNullable<WorkoutEditPlan["workoutPatch"]>,
  ) => Promise<unknown>;
  updateWorkoutSet: (
    token: string,
    setId: string,
    input: WorkoutEditPlan["setPatches"][number]["input"],
  ) => Promise<unknown>;
}

const productionSaveApi: TrainingSessionSaveApi = {
  addWorkoutSet,
  createWorkout,
  deleteWorkoutSet,
  getWorkoutDetail,
  updateWorkout,
  updateWorkoutSet,
};

export function prepareTrainingSessionSave(
  input: TrainingSessionSavePreparationInput,
): TrainingSessionSavePlan | null {
  if (input.mode === "edit_existing") {
    const originalWorkout = input.initialDraft?.originalWorkout;

    if (!input.initialDraft || !originalWorkout) {
      return null;
    }

    const editDraft: TrainingSessionInitialDraft = {
      ...input.initialDraft,
      durationMin: input.draftDurationMin,
      endedAt: input.draftEndedAt,
      exercises: input.draftExercises,
      note: input.draftNote,
      performedAt: input.draftPerformedAt ?? input.initialDraft.performedAt,
      startedAt: input.draftStartedAt,
    };

    return {
      base: originalWorkout,
      editPlan: buildWorkoutEditPlan(originalWorkout, editDraft),
      kind: "edit",
    };
  }

  const activeStartedAt =
    input.mode === "create_active" ? input.draftStartedAt : null;
  const request = buildWorkoutRequestFromDraft({
    draftExercises: input.draftExercises,
    durationMinutes:
      input.mode === "create_from_intake" ? input.draftDurationMin : undefined,
    elapsedSeconds: input.elapsedSeconds,
    endedAt: activeStartedAt ? input.now.toISOString() : input.draftEndedAt,
    notes: input.draftNote,
    performedAt:
      input.mode === "create_from_intake" && input.draftPerformedAt
        ? new Date(input.draftPerformedAt)
        : activeStartedAt
          ? new Date(activeStartedAt)
          : input.now,
    startedAt: activeStartedAt ?? input.draftStartedAt,
  });

  return request ? { kind: "create", request } : null;
}

export type TrainingSessionSaveResult =
  | {
      kind: "created";
      /** The new workout as the server stored it, with every set's id. */
      workout: WorkoutDetailDto;
    }
  | {
      kind: "edited";
      /** False when the plan changed nothing, so nothing was sent. */
      hasWrites: boolean;
      /** Stored set ids of the added sets, by draft set id. */
      addedSetIds: ReadonlyMap<string, string>;
      /** The workout as it stands after the writes. */
      workout: WorkoutDetailDto;
    };

/**
 * Runs a save plan.
 *
 * An edit is several requests in a row. After each one that goes through,
 * `onProgress` reports the workout as the server now holds it, so a save that
 * fails part-way can be retried from there: what was written is not written
 * again, and a set deleted already is not deleted twice.
 *
 * @param token - In-memory auth token
 * @param plan - What {@link prepareTrainingSessionSave} decided
 * @param api - Write endpoints (injectable for tests)
 * @param onProgress - Told after every edit write that went through
 * @returns The saved workout, so a later edit can start from the server's ids
 */
export async function executeTrainingSessionSave(
  token: string,
  plan: TrainingSessionSavePlan,
  api: TrainingSessionSaveApi = productionSaveApi,
  onProgress?: (progress: SaveProgress) => void,
): Promise<TrainingSessionSaveResult> {
  if (plan.kind === "create") {
    return {
      kind: "created",
      workout: await api.createWorkout(token, plan.request),
    };
  }

  const { editPlan } = plan;
  const workoutId = plan.base.id;
  const addedSetIds = new Map<string, string>();
  let current = plan.base;
  const report = (next: WorkoutDetailDto) => {
    current = next;
    onProgress?.({ addedSetIds: new Map(addedSetIds), workout: current });
  };
  const hasWrites =
    editPlan.workoutPatch !== null ||
    editPlan.setDeletes.length > 0 ||
    editPlan.setPatches.length > 0 ||
    editPlan.setAdds.length > 0;

  if (editPlan.workoutPatch) {
    const patch = editPlan.workoutPatch;

    await api.updateWorkout(token, workoutId, patch);
    report(applyWorkoutPatch(current, patch));
  }

  for (const setId of editPlan.setDeletes) {
    try {
      await api.deleteWorkoutSet(token, setId);
    } catch (error) {
      // Already gone (an earlier attempt deleted it): that is what we wanted.
      if (!(error instanceof HttpClientError && error.status === 404)) {
        throw error;
      }
    }

    report({
      ...current,
      sets: current.sets.filter((set) => set.id !== setId),
    });
  }

  for (const patch of editPlan.setPatches) {
    await api.updateWorkoutSet(token, patch.setId, patch.input);
    report({
      ...current,
      sets: current.sets.map((set) =>
        set.id === patch.setId ? applySetPatch(set, patch.input) : set,
      ),
    });
  }

  for (const [index, add] of editPlan.setAdds.entries()) {
    const known = new Set(current.sets.map((set) => set.id));
    const next = await api.addWorkoutSet(token, workoutId, add);
    const added = next.sets.find((set) => !known.has(set.id));
    const source = editPlan.setAddSources[index];

    if (added && source) {
      addedSetIds.set(source, added.id);
    }

    report(next);
  }

  if (!hasWrites) {
    return { addedSetIds, hasWrites: false, kind: "edited", workout: current };
  }

  // The writes are done: a failed read-back must not turn into a failed save,
  // and what the writes returned is already the workout as stored.
  const workout = await api
    .getWorkoutDetail(token, workoutId)
    .catch(() => current);

  return { addedSetIds, hasWrites: true, kind: "edited", workout };
}

function applyWorkoutPatch(
  workout: WorkoutDetailDto,
  patch: NonNullable<WorkoutEditPlan["workoutPatch"]>,
): WorkoutDetailDto {
  return {
    ...workout,
    ...(patch.performed_at !== undefined
      ? { performed_at: patch.performed_at }
      : {}),
    ...(patch.started_at !== undefined ? { started_at: patch.started_at } : {}),
    ...(patch.ended_at !== undefined ? { ended_at: patch.ended_at } : {}),
    ...(patch.duration_minutes !== undefined
      ? { duration_minutes: patch.duration_minutes }
      : {}),
    ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
  };
}

function applySetPatch(
  set: WorkoutDetailDto["sets"][number],
  input: WorkoutEditPlan["setPatches"][number]["input"],
): WorkoutDetailDto["sets"][number] {
  return {
    ...set,
    ...(input.exercise_id !== undefined
      ? { exercise_id: input.exercise_id }
      : {}),
    ...(input.is_warmup !== undefined ? { is_warmup: input.is_warmup } : {}),
    ...(input.reps !== undefined ? { reps: input.reps } : {}),
    ...(input.rpe !== undefined ? { rpe: input.rpe } : {}),
    ...(input.set_index !== undefined ? { set_index: input.set_index } : {}),
    ...(input.weight_kg !== undefined ? { weight_kg: input.weight_kg } : {}),
  };
}

/**
 * Whether trying the same save again can help: not when the sign-in has
 * expired, which only signing in again fixes.
 *
 * @param error - What the save threw
 * @returns False for an expired sign-in
 */
export function isRetryableSaveFailure(error: unknown): boolean {
  return !(error instanceof HttpClientError && error.status === 401);
}

/** The notice for 完成 with no ticked set; nothing is sent. */
export const NOTHING_TICKED_NOTICE = "还没有完成的组，打个勾再点完成";

export const NOT_SIGNED_IN_MESSAGE = "登录已失效，请重新登录后再保存。";

export const NOTHING_TO_SAVE_MESSAGE = "还没有可以保存的组，打个勾再点完成。";

/**
 * Why a save failed, in words for the lifter (docs/UI_SPEC.md 5 and 6): no
 * status codes, no English, and the draft is still there.
 *
 * @param error - What the save threw
 * @param isOffline - Whether the device reports no network
 * @returns One or two short sentences
 */
export function getSaveFailureMessage(
  error: unknown,
  isOffline: boolean,
): string {
  if (isOffline) {
    return "没有网络，这次没存上。训练记录都还在，联网后再试一次。";
  }

  if (error instanceof HttpClientError) {
    if (error.code === "NETWORK_ERROR") {
      return "网络不太稳，这次没存上。训练记录都还在，再试一次就好。";
    }

    if (error.status === 401) {
      return NOT_SIGNED_IN_MESSAGE;
    }
  }

  return "这次没存上。训练记录都还在，再试一次就好。";
}
