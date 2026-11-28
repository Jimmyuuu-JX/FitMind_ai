import type { DraftExercise, DraftSet } from "./training-session-draft";

/**
 * Draft edits the training page adds on top of the five core set transitions
 * in `training-session-set-state.ts`: later sets following an edited value,
 * reordering, and putting a deleted set or exercise back where it was.
 */

export type SetValueField = "reps" | "weightKg";

export interface RemovedSet {
  draftExerciseId: string;
  index: number;
  set: DraftSet;
}

export interface RemovedExercise {
  exercise: DraftExercise;
  index: number;
}

/**
 * After a set's weight or reps changed, later sets of the same exercise that
 * are not completed take the same value. Completed sets keep theirs, and the
 * change stays on its own side of the warm-up line: editing a warm-up set
 * moves later warm-ups only, editing a working set moves later working sets.
 *
 * @param draftExercises - Draft after the edited set was updated
 * @param draftExerciseId - Exercise that owns the set
 * @param setId - Set that was edited
 * @param field - Weight or reps
 * @param value - New value
 * @returns Next draft
 */
export function followSetValue(
  draftExercises: DraftExercise[],
  draftExerciseId: string,
  setId: string,
  field: SetValueField,
  value: string,
): DraftExercise[] {
  // A cleared cell is not a new value to follow.
  if (value.trim() === "") {
    return draftExercises;
  }

  return draftExercises.map((draftExercise) => {
    if (draftExercise.id !== draftExerciseId) {
      return draftExercise;
    }

    const sourceIndex = draftExercise.sets.findIndex(
      (setDraft) => setDraft.id === setId,
    );
    const source = draftExercise.sets[sourceIndex];

    if (!source) {
      return draftExercise;
    }

    let changed = false;
    const sets = draftExercise.sets.map((setDraft, index) => {
      if (
        index <= sourceIndex ||
        setDraft.completed ||
        setDraft.isWarmup !== source.isWarmup ||
        setDraft[field] === value
      ) {
        return setDraft;
      }

      changed = true;

      return { ...setDraft, [field]: value };
    });

    return changed ? { ...draftExercise, sets } : draftExercise;
  });
}

/**
 * Where a set sits, for putting it back after a delete is undone.
 *
 * @param draftExercises - Current draft
 * @param draftExerciseId - Exercise that owns the set
 * @param setId - Set to look up
 * @returns The set and its position, or null when it is not there
 */
export function locateDraftSet(
  draftExercises: DraftExercise[],
  draftExerciseId: string,
  setId: string,
): RemovedSet | null {
  const exercise = draftExercises.find((item) => item.id === draftExerciseId);
  const index = exercise?.sets.findIndex((item) => item.id === setId) ?? -1;
  const set = exercise?.sets[index];

  return set ? { draftExerciseId, index, set } : null;
}

/**
 * Puts a deleted set back at its old position with its old values and
 * completion. Does nothing when the exercise is gone or the set is back.
 *
 * @param draftExercises - Current draft
 * @param removed - What {@link locateDraftSet} returned before the delete
 * @returns Next draft
 */
export function restoreDraftSet(
  draftExercises: DraftExercise[],
  removed: RemovedSet,
): DraftExercise[] {
  return draftExercises.map((draftExercise) => {
    if (
      draftExercise.id !== removed.draftExerciseId ||
      draftExercise.sets.some((item) => item.id === removed.set.id)
    ) {
      return draftExercise;
    }

    const sets = [...draftExercise.sets];
    sets.splice(Math.min(removed.index, sets.length), 0, removed.set);

    return { ...draftExercise, sets };
  });
}

/**
 * Takes an exercise out of the draft.
 *
 * @param draftExercises - Current draft
 * @param draftExerciseId - Exercise to remove
 * @returns Next draft and what was removed (null when it was not there)
 */
export function removeDraftExercise(
  draftExercises: DraftExercise[],
  draftExerciseId: string,
): { next: DraftExercise[]; removed: RemovedExercise | null } {
  const index = draftExercises.findIndex((item) => item.id === draftExerciseId);
  const exercise = draftExercises[index];

  if (!exercise) {
    return { next: draftExercises, removed: null };
  }

  return {
    next: draftExercises.filter((item) => item !== exercise),
    removed: { exercise, index },
  };
}

/**
 * Puts a removed exercise back at its old position, sets and all.
 *
 * @param draftExercises - Current draft
 * @param removed - What {@link removeDraftExercise} returned
 * @returns Next draft (unchanged when the exercise is already back)
 */
export function restoreDraftExercise(
  draftExercises: DraftExercise[],
  removed: RemovedExercise,
): DraftExercise[] {
  if (draftExercises.some((item) => item.id === removed.exercise.id)) {
    return draftExercises;
  }

  const next = [...draftExercises];
  next.splice(Math.min(removed.index, next.length), 0, removed.exercise);

  return next;
}

/**
 * Moves an exercise one place up or down.
 *
 * @param draftExercises - Current draft
 * @param draftExerciseId - Exercise to move
 * @param direction - Up or down
 * @returns Next draft (unchanged at either end)
 */
export function moveDraftExercise(
  draftExercises: DraftExercise[],
  draftExerciseId: string,
  direction: "up" | "down",
): DraftExercise[] {
  const sourceIndex = draftExercises.findIndex(
    (item) => item.id === draftExerciseId,
  );
  const targetIndex = direction === "up" ? sourceIndex - 1 : sourceIndex + 1;
  const moved = draftExercises[sourceIndex];

  if (!moved || targetIndex < 0 || targetIndex >= draftExercises.length) {
    return draftExercises;
  }

  const next = [...draftExercises];
  next.splice(sourceIndex, 1);
  next.splice(targetIndex, 0, moved);

  return next;
}
