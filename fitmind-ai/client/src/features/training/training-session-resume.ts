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
 * A save writes the ticked, valid sets of each matched exercise, numbered 1, 2,
 * 3 … per exercise in draft order, so the n-th such set of an exercise is the
 * stored set with that exercise and `set_index` n. Run it after every save
 * that changed the workout: a set ticked since the last save has just been
 * stored, and a set unticked since then has just been deleted.
 *
 * @param draftExercises - The draft at the moment of saving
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

  return draftExercises.map((exercise) => {
    const exerciseId = exercise.exerciseId;

    if (exercise.matchStatus !== "matched" || !exerciseId) {
      return exercise;
    }

    let savedIndex = 0;

    return {
      ...exercise,
      sets: exercise.sets.map((setDraft) => {
        if (!(setDraft.completed && isDraftSetValid(setDraft, exercise))) {
          return { ...setDraft, persistedSetId: null };
        }

        savedIndex += 1;

        return {
          ...setDraft,
          persistedSetId: savedIds.get(`${exerciseId}#${savedIndex}`) ?? null,
        };
      }),
    };
  });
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
