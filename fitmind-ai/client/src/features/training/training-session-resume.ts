import type { WorkoutDetailDto } from "../../../../shared/src/training";
import {
  isDraftSetValid,
  type DraftExercise,
  type TrainingSessionInitialDraft,
} from "./training-session-draft";

/**
 * 「继续练」 (docs/UI_SPEC.md 4.2.5): after 完成 saved a workout, the draft
 * goes back on screen and the next 完成 updates that same workout instead of
 * creating a second one. The update is the ordinary edit plan, which needs to
 * know which draft set is which stored set.
 */

/**
 * Marks every draft set that the server holds with that set's id, and every
 * other set as not stored.
 *
 * A new workout is stored from the ticked, valid sets of each matched
 * exercise, numbered 1, 2, 3 … per exercise across the whole draft (an import
 * can list one exercise on two cards), so the n-th such set of an exercise is
 * the stored set with that exercise and `set_index` n. Use it right after a
 * workout is created; edits keep ids with {@link syncStoredSetIds}.
 *
 * @param draftExercises - The draft as it was saved
 * @param workout - The workout as the server stored it
 * @returns The draft with `persistedSetId` brought in line with the server
 */
export function attachSavedSetIds(
  draftExercises: readonly DraftExercise[],
  workout: WorkoutDetailDto,
): DraftExercise[] {
  const savedIds = new Map(
    workout.sets.map((set) => [`${set.exercise_id}#${set.set_index}`, set.id]),
  );

  const savedCount = new Map<string, number>();

  return draftExercises.map((exercise) => {
    const exerciseId = exercise.exerciseId;

    if (exercise.matchStatus !== "matched" || !exerciseId) {
      return exercise;
    }

    return {
      ...exercise,
      sets: exercise.sets.map((setDraft) => {
        if (!(setDraft.completed && isDraftSetValid(setDraft, exercise))) {
          return { ...setDraft, persistedSetId: null };
        }

        const savedIndex = (savedCount.get(exerciseId) ?? 0) + 1;

        savedCount.set(exerciseId, savedIndex);

        return {
          ...setDraft,
          persistedSetId: savedIds.get(`${exerciseId}#${savedIndex}`) ?? null,
        };
      }),
    };
  });
}

/**
 * Brings the draft's stored-set links in line with an edit's writes so far:
 * each set the edit added gets its new id, and a link to a set the workout no
 * longer has is dropped, so the next save adds that set again if it is ticked
 * instead of changing a set that is gone.
 *
 * @param draftExercises - Current draft
 * @param workout - The workout as the server now holds it
 * @param addedSetIds - Stored set ids of the added sets, by draft set id
 * @returns The draft with its links fixed; the same array when none changed
 */
export function syncStoredSetIds(
  draftExercises: DraftExercise[],
  workout: WorkoutDetailDto,
  addedSetIds: ReadonlyMap<string, string>,
): DraftExercise[] {
  const stored = new Set(workout.sets.map((set) => set.id));
  let changed = false;
  const next = draftExercises.map((exercise) => {
    let exerciseChanged = false;
    const sets = exercise.sets.map((setDraft) => {
      const added = addedSetIds.get(setDraft.id);
      const link =
        added ??
        (setDraft.persistedSetId && stored.has(setDraft.persistedSetId)
          ? setDraft.persistedSetId
          : null);

      if (link === (setDraft.persistedSetId ?? null)) {
        return setDraft;
      }

      exerciseChanged = true;

      return { ...setDraft, persistedSetId: link };
    });

    if (!exerciseChanged) {
      return exercise;
    }

    changed = true;

    return { ...exercise, sets };
  });

  return changed ? next : draftExercises;
}

/**
 * The starting point an edit save compares the draft with: the saved workout
 * and the draft's exercises, whose sets carry their stored ids.
 *
 * @param workout - The workout as the server stored it
 * @param draftExercises - The draft, after {@link attachSavedSetIds}
 * @returns Initial draft in edit shape
 */
export function buildContinuedDraft(
  workout: WorkoutDetailDto,
  draftExercises: DraftExercise[],
): TrainingSessionInitialDraft {
  return {
    durationMin: workout.duration_minutes,
    endedAt: workout.ended_at,
    exercises: draftExercises,
    note: workout.notes,
    originalWorkout: workout,
    performedAt: workout.performed_at,
    source: "edit",
    startedAt: workout.started_at,
    workoutId: workout.id,
  };
}

/**
 * The stored set id of every linked draft set, by draft set id.
 *
 * @param draftExercises - A draft after {@link attachSavedSetIds}
 * @returns Draft set id to stored set id
 */
export function collectStoredSetIds(
  draftExercises: readonly DraftExercise[],
): Map<string, string> {
  const ids = new Map<string, string>();

  for (const exercise of draftExercises) {
    for (const setDraft of exercise.sets) {
      if (setDraft.persistedSetId) {
        ids.set(setDraft.id, setDraft.persistedSetId);
      }
    }
  }

  return ids;
}
