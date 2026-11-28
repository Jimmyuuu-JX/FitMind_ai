import type { DraftExercise } from "./training-session-draft";

/**
 * The rest countdown (docs/UI_SPEC.md 4.2.4): its state transitions and the
 * 「下一组」 it points at. A rest is an end time, not a counter, so it stays
 * right when the browser throttles timers in the background.
 */

/** Rest length a tick starts automatically. */
export const DEFAULT_REST_SECONDS = 90;
/** What −15 / +15 move. */
export const REST_ADJUST_SECONDS = 15;

export interface RestState {
  endsAtMs: number;
  /** The set whose tick started this rest; the next set follows it. */
  sourceSetId: string;
  /** Length the progress line is measured against. */
  totalSeconds: number;
}

export interface NextSet {
  exerciseName: string;
  reps: string;
  /** 1-based row number inside its exercise. */
  setNumber: number;
  weightKg: string;
}

/**
 * Starts a rest after a set was ticked.
 *
 * @param sourceSetId - The set just completed
 * @param nowMs - Current time
 * @param seconds - Rest length
 * @returns Rest that ends `seconds` from now
 */
export function startRest(
  sourceSetId: string,
  nowMs: number,
  seconds: number = DEFAULT_REST_SECONDS,
): RestState {
  return {
    endsAtMs: nowMs + seconds * 1000,
    sourceSetId,
    totalSeconds: seconds,
  };
}

/**
 * Whole seconds left, never more than the rest's length (the page clock may
 * lag the moment the rest started by up to a second).
 *
 * @param rest - Current rest
 * @param nowMs - Current time
 * @returns Seconds left; 0 once the rest is over
 */
export function getRestRemaining(rest: RestState, nowMs: number): number {
  const left = Math.ceil((rest.endsAtMs - nowMs) / 1000);

  return Math.max(0, Math.min(rest.totalSeconds, left));
}

/**
 * −15 / +15. Going below zero ends the rest; adding beyond the original
 * length stretches the progress line instead of overflowing it. A finished
 * rest stays finished.
 *
 * @param rest - Current rest
 * @param deltaSeconds - Seconds to add (negative to shorten)
 * @param nowMs - Current time
 * @returns Next rest
 */
export function adjustRest(
  rest: RestState,
  deltaSeconds: number,
  nowMs: number,
): RestState {
  const remaining = getRestRemaining(rest, nowMs);

  if (remaining === 0) {
    return rest;
  }

  const next = Math.max(0, remaining + deltaSeconds);

  return {
    ...rest,
    endsAtMs: nowMs + next * 1000,
    totalSeconds: Math.max(rest.totalSeconds, next),
  };
}

/**
 * The set to do after `sourceSetId`: the first not-completed set after it in
 * the same exercise, otherwise the first not-completed set of the exercises
 * that follow. Read from the current draft, so edits during the rest show.
 *
 * @param draftExercises - Current draft
 * @param sourceSetId - The set the rest follows
 * @returns The next set, or null when everything after it is done
 */
export function findNextSet(
  draftExercises: DraftExercise[],
  sourceSetId: string,
): NextSet | null {
  const exerciseIndex = draftExercises.findIndex((exercise) =>
    exercise.sets.some((setDraft) => setDraft.id === sourceSetId),
  );

  // The set that started the rest may have been deleted since; the next set
  // is then the first one still to do.
  for (
    let index = Math.max(0, exerciseIndex);
    index < draftExercises.length;
    index += 1
  ) {
    const exercise = draftExercises[index];

    if (!exercise) {
      continue;
    }

    const sourcePosition =
      index === exerciseIndex
        ? exercise.sets.findIndex((setDraft) => setDraft.id === sourceSetId)
        : -1;
    const position = exercise.sets.findIndex(
      (setDraft, setIndex) => setIndex > sourcePosition && !setDraft.completed,
    );
    const next = exercise.sets[position];

    if (next) {
      return {
        exerciseName: exercise.name,
        reps: next.reps,
        setNumber: position + 1,
        weightKg: next.weightKg,
      };
    }
  }

  return null;
}

/**
 * `100 kg × 5` for a draft set; blank parts are left out.
 *
 * @param next - The next set
 * @returns Display text, or an empty string when nothing is filled in
 */
export function formatNextSetLoad(
  next: Pick<NextSet, "reps" | "weightKg">,
): string {
  const weight = next.weightKg.trim();
  const reps = next.reps.trim();

  if (weight && reps) {
    return `${weight} kg × ${reps}`;
  }

  if (reps) {
    return `× ${reps}`;
  }

  return weight ? `${weight} kg` : "";
}

/**
 * `1:30` for the countdown.
 *
 * @param totalSeconds - Seconds left
 * @returns Minutes and zero-padded seconds
 */
export function formatRestClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));

  return `${Math.floor(safe / 60)}:${`${safe % 60}`.padStart(2, "0")}`;
}
