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
      editPlan: WorkoutEditPlan;
      kind: "edit";
      workoutId: string;
    };

export interface TrainingSessionSaveApi {
  addWorkoutSet: (
    token: string,
    workoutId: string,
    input: WorkoutEditPlan["setAdds"][number],
  ) => Promise<unknown>;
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
      editPlan: buildWorkoutEditPlan(originalWorkout, editDraft),
      kind: "edit",
      workoutId: originalWorkout.id,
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
      /**
       * The workout as it stands after the writes. Null when nothing was
       * written, or when the writes went through but reading the result back
       * failed: the caller must then not edit this workout again from a stale
       * copy.
       */
      workout: WorkoutDetailDto | null;
    };

/**
 * Runs a save plan.
 *
 * @param token - In-memory auth token
 * @param plan - What {@link prepareTrainingSessionSave} decided
 * @param api - Write endpoints (injectable for tests)
 * @returns The saved workout, so a later edit can start from the server's ids
 */
export async function executeTrainingSessionSave(
  token: string,
  plan: TrainingSessionSavePlan,
  api: TrainingSessionSaveApi = productionSaveApi,
): Promise<TrainingSessionSaveResult> {
  if (plan.kind === "create") {
    return {
      kind: "created",
      workout: await api.createWorkout(token, plan.request),
    };
  }

  const { editPlan } = plan;
  const hasWrites =
    editPlan.workoutPatch !== null ||
    editPlan.setDeletes.length > 0 ||
    editPlan.setPatches.length > 0 ||
    editPlan.setAdds.length > 0;

  if (editPlan.workoutPatch) {
    await api.updateWorkout(token, plan.workoutId, editPlan.workoutPatch);
  }

  for (const setId of editPlan.setDeletes) {
    await api.deleteWorkoutSet(token, setId);
  }

  for (const patch of editPlan.setPatches) {
    await api.updateWorkoutSet(token, patch.setId, patch.input);
  }

  for (const add of editPlan.setAdds) {
    await api.addWorkoutSet(token, plan.workoutId, add);
  }

  if (!hasWrites) {
    return { hasWrites: false, kind: "edited", workout: null };
  }

  // The writes are done: a failed read-back must not turn into a failed save.
  const workout = await api
    .getWorkoutDetail(token, plan.workoutId)
    .catch(() => null);

  return { hasWrites: true, kind: "edited", workout };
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
