import type {
  CreateWorkoutRequest,
  WorkoutDetailDto,
  WorkoutSetInput,
} from "../../../../shared/src/training";

import type { DictionaryExercise } from "./dictionary-api";
import { getExerciseDisplayName } from "./exercise-display";

export type EffortLevel = "easy" | "normal" | "hard";
export type ExerciseLoadType = "weighted" | "bodyweight" | "timed";
export type DraftExerciseMatchStatus = "matched" | "ambiguous" | "unresolved";

export interface DraftExerciseCandidate {
  exerciseId: string;
  exerciseName: string;
}

export interface DraftSet {
  completed: boolean;
  effort: EffortLevel;
  id: string;
  /** Warm-up marker (design 热身组). Persists to `is_warmup`; still counted. */
  isWarmup: boolean;
  persistedSetId?: string | null | undefined;
  reps: string;
  /**
   * Exact RPE as stored (e.g. 7.5, or null when never rated). The effort chip
   * only has three buckets, so this is what gets saved back unless the user
   * moves the set to a different bucket — see {@link resolveDraftSetRpe}.
   */
  rpe?: number | null | undefined;
  restSeconds: number | null;
  weightKg: string;
}

export interface DraftExercise {
  categoryLabel: string;
  candidateExercises: DraftExerciseCandidate[];
  exercise: DictionaryExercise | null;
  exerciseId: string | null;
  id: string;
  inputName: string | null;
  isExpanded: boolean;
  loadType: ExerciseLoadType;
  matchStatus: DraftExerciseMatchStatus;
  name: string;
  sets: DraftSet[];
}

export interface TrainingSessionInitialDraft {
  durationMin: number | null;
  endedAt?: string | null | undefined;
  exercises: DraftExercise[];
  note: string | null;
  originalWorkout?: WorkoutDetailDto | undefined;
  performedAt: string;
  source: "manual" | "intake" | "edit";
  startedAt?: string | null | undefined;
  workoutId?: string | undefined;
}

/**
 * A card's id comes from its exercise. Each exercise is in a session once,
 * so this keeps ids unique; a swapped card takes its new exercise's id.
 *
 * @param exerciseId - Dictionary exercise id
 * @returns Draft card id
 */
export function getDraftExerciseId(exerciseId: string): string {
  return `exercise-${exerciseId}`;
}

export function createDraftExercise(
  exercise: DictionaryExercise,
  categoryLabel: string,
): DraftExercise {
  return {
    categoryLabel,
    candidateExercises: [],
    exercise,
    exerciseId: exercise.id,
    id: getDraftExerciseId(exercise.id),
    inputName: null,
    isExpanded: false,
    loadType: getExerciseLoadType(exercise),
    matchStatus: "matched",
    name: getExerciseDisplayName(exercise),
    sets: [],
  };
}

export function createDraftSet(previousSet?: DraftSet): DraftSet {
  return {
    completed: false,
    effort: previousSet?.effort ?? "normal",
    id: createDraftSetId(),
    isWarmup: previousSet?.isWarmup ?? false,
    reps: previousSet?.reps ?? "",
    restSeconds: previousSet?.restSeconds ?? null,
    rpe: previousSet?.rpe,
    weightKg: previousSet?.weightKg ?? "",
  };
}

export function getCompletedValidSetCount(
  draftExercises: DraftExercise[],
): number {
  return draftExercises.reduce((sum, exercise) => {
    return (
      sum +
      exercise.sets.filter((setDraft) => {
        return (
          exercise.matchStatus === "matched" &&
          isDraftSetValid(setDraft, exercise) &&
          setDraft.completed
        );
      }).length
    );
  }, 0);
}

export function getExerciseSummary(draftExercise: DraftExercise): {
  completedSets: number;
  totalVolumeKg: number;
} {
  return draftExercise.sets.reduce(
    (summary, setDraft) => {
      if (!(setDraft.completed && isDraftSetValid(setDraft, draftExercise))) {
        return summary;
      }

      const weightKg = getDraftSetWeightKg(setDraft, draftExercise);
      const reps = Number.parseInt(setDraft.reps, 10);

      return {
        completedSets: summary.completedSets + 1,
        totalVolumeKg: summary.totalVolumeKg + weightKg * reps,
      };
    },
    {
      completedSets: 0,
      totalVolumeKg: 0,
    },
  );
}

export function isDraftSetValid(
  setDraft: DraftSet,
  draftExercise?: Pick<DraftExercise, "loadType">,
): boolean {
  const weightKg = getDraftSetWeightKg(setDraft, draftExercise);
  const reps = Number.parseInt(setDraft.reps, 10);

  return (
    Number.isFinite(weightKg) &&
    weightKg >= 0 &&
    Number.isInteger(reps) &&
    reps > 0
  );
}

/** The effort bucket an RPE falls in: ≤6 简单, ≥9 困难, otherwise 正常. */
export function mapRpeToEffort(rpe: number | null): EffortLevel {
  if (rpe !== null && rpe >= 9) {
    return "hard";
  }

  if (rpe !== null && rpe <= 6) {
    return "easy";
  }

  return "normal";
}

/**
 * RPE to persist for a draft set.
 *
 * Keeps the exact stored value (including "not rated") while the set is still
 * in the bucket that value maps to; only a set the user moved to another
 * bucket takes that bucket's representative RPE.
 *
 * @param setDraft - Draft set
 * @returns RPE to save, or null for an unrated set left untouched
 */
export function resolveDraftSetRpe(setDraft: DraftSet): number | null {
  if (
    setDraft.rpe !== undefined &&
    mapRpeToEffort(setDraft.rpe) === setDraft.effort
  ) {
    return setDraft.rpe;
  }

  return mapEffortToRpe(setDraft.effort);
}

export function mapEffortToRpe(effort: EffortLevel): number {
  if (effort === "easy") {
    return 6;
  }

  if (effort === "hard") {
    return 9;
  }

  return 8;
}

export function buildWorkoutRequestFromDraft(input: {
  draftExercises: DraftExercise[];
  elapsedSeconds: number;
  durationMinutes?: number | null | undefined;
  endedAt?: string | null | undefined;
  notes?: string | null | undefined;
  performedAt: Date;
  startedAt?: string | null | undefined;
}): CreateWorkoutRequest | null {
  const preparedSets: Array<Omit<WorkoutSetInput, "set_index">> = [];

  input.draftExercises.forEach((draftExercise) => {
    draftExercise.sets.forEach((setDraft) => {
      if (
        !draftExercise.exerciseId ||
        draftExercise.matchStatus !== "matched" ||
        !(setDraft.completed && isDraftSetValid(setDraft, draftExercise))
      ) {
        return;
      }

      preparedSets.push({
        exercise_id: draftExercise.exerciseId,
        is_warmup: setDraft.isWarmup,
        reps: Number.parseInt(setDraft.reps, 10),
        rpe: resolveDraftSetRpe(setDraft) ?? undefined,
        weight_kg: getDraftSetWeightKg(setDraft, draftExercise),
      });
    });
  });

  if (preparedSets.length === 0) {
    return null;
  }

  const durationMinutes =
    input.durationMinutes ?? Math.floor(input.elapsedSeconds / 60);
  const request: CreateWorkoutRequest = {
    // Unnamed, so the note stays a note and is not taken for the name.
    name: "",
    performed_at: input.performedAt.toISOString(),
    sets: assignSetIndexes(preparedSets),
  };

  if (input.startedAt !== undefined) {
    request.started_at = input.startedAt;
  }

  if (input.endedAt !== undefined) {
    request.ended_at = input.endedAt;
  }

  if (durationMinutes > 0) {
    request.duration_minutes = durationMinutes;
  }

  const trimmedNotes = input.notes?.trim();
  if (trimmedNotes) {
    request.notes = trimmedNotes;
  }

  return request;
}

function assignSetIndexes(
  setInputs: Array<Omit<WorkoutSetInput, "set_index">>,
): WorkoutSetInput[] {
  const setIndexByExerciseId = new Map<string, number>();

  return setInputs.map((setInput) => {
    const currentIndex =
      (setIndexByExerciseId.get(setInput.exercise_id) ?? 0) + 1;
    setIndexByExerciseId.set(setInput.exercise_id, currentIndex);

    return {
      ...setInput,
      set_index: currentIndex,
    };
  });
}

function createDraftSetId(): string {
  return `set-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function getExerciseLoadType(
  exercise: DictionaryExercise,
): ExerciseLoadType {
  if (exercise.code === "plank_bodyweight") {
    return "timed";
  }

  if (
    exercise.equipment?.toLowerCase() === "bodyweight" ||
    isBodyweightCode(exercise.code)
  ) {
    return "bodyweight";
  }

  return "weighted";
}

function getDraftSetWeightKg(
  setDraft: DraftSet,
  draftExercise?: Pick<DraftExercise, "loadType">,
): number {
  if (
    draftExercise?.loadType === "bodyweight" &&
    setDraft.weightKg.trim() === ""
  ) {
    return 0;
  }

  return Number.parseFloat(setDraft.weightKg);
}

function isBodyweightCode(code: string): boolean {
  return (
    code.endsWith("_bodyweight") ||
    [
      "pull_up",
      "chin_up",
      "push_up",
      "dip",
      "crunch",
      "hanging_leg_raise",
      "russian_twist",
    ].some((bodyweightCode) => code.includes(bodyweightCode))
  );
}
