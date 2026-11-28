import type { PlannedWorkoutExercise } from "../assistant/planned-workout-api";
import type { DictionaryExercise } from "./dictionary-api";
import {
  getExerciseCategoryLabel,
  getExerciseDisplayName,
} from "./exercise-display";
import {
  createDraftExercise,
  getDraftExerciseId,
  type DraftExercise,
} from "./training-session-draft";
import {
  buildPlanDraftSets,
  type PlanPrefillShape,
} from "./training-session-prefill";
import type { DraftSetFactory } from "./training-session-set-state";

/**
 * Turns plan exercises into the draft a 「按计划练」 session starts with
 * (docs/UI_SPEC.md 4.2.3): plan order, the planned set count and reps, the
 * planned weight. History refines reps and weight once it arrives.
 */

export interface PlanDraftEntry {
  draft: DraftExercise;
  plan: PlanPrefillShape;
}

export interface PlanDraft {
  entries: PlanDraftEntry[];
  /** Plan exercises with no exercise id whose name is not in the library. */
  missingCount: number;
}

/**
 * Resolves each plan exercise: by its exercise id, or, without one, by exact
 * name in the library. Unresolvable names are skipped and counted; an
 * exercise that appears twice is kept once.
 *
 * @param planExercises - Plan exercises in plan order
 * @param library - Exercise library
 * @param createSet - Set factory (injectable for deterministic tests)
 * @returns Draft exercises with their plan shape, plus the skipped count
 */
export function buildPlanDraft(
  planExercises: readonly PlannedWorkoutExercise[],
  library: readonly DictionaryExercise[],
  createSet?: DraftSetFactory,
): PlanDraft {
  const byId = new Map(library.map((exercise) => [exercise.id, exercise]));
  const entries: PlanDraftEntry[] = [];
  const used = new Set<string>();
  let missingCount = 0;

  for (const planned of planExercises) {
    const exercise = planned.exercise_id
      ? (byId.get(planned.exercise_id) ?? null)
      : findByName(library, planned.exercise_name);
    const exerciseId = planned.exercise_id ?? exercise?.id ?? null;

    if (!exerciseId) {
      missingCount += 1;
      continue;
    }

    if (used.has(exerciseId)) {
      continue;
    }

    used.add(exerciseId);
    const base = exercise
      ? createDraftExercise(exercise, getExerciseCategoryLabel(exercise))
      : createUnlistedExercise(exerciseId, planned.exercise_name);

    entries.push({
      draft: { ...base, sets: buildPlanDraftSets(planned, [], createSet) },
      plan: planned,
    });
  }

  return { entries, missingCount };
}

function findByName(
  library: readonly DictionaryExercise[],
  name: string,
): DictionaryExercise | null {
  const target = name.trim();

  if (!target) {
    return null;
  }

  return (
    library.find(
      (exercise) =>
        exercise.name_zh.trim() === target ||
        exercise.name_en.trim() === target ||
        getExerciseDisplayName(exercise) === target,
    ) ?? null
  );
}

/** A planned exercise whose id the loaded library does not list. */
function createUnlistedExercise(
  exerciseId: string,
  name: string,
): DraftExercise {
  return {
    candidateExercises: [],
    categoryLabel: "",
    exercise: null,
    exerciseId,
    id: getDraftExerciseId(exerciseId),
    inputName: null,
    isExpanded: false,
    loadType: "weighted",
    matchStatus: "matched",
    name,
    sets: [],
  };
}
