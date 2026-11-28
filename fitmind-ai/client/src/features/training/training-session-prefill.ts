import type { WorkoutSetDto } from "../../../../shared/src/training";
import type { PlannedWorkoutExercise } from "../assistant/planned-workout-api";
import type { ExerciseProgressSession } from "./exercise-progress-api";
import {
  createDraftSet,
  type DraftExercise,
  type DraftSet,
} from "./training-session-draft";
import type { DraftSetFactory } from "./training-session-set-state";

/**
 * Pure prefill rules for the training session (docs/UI_SPEC.md 4.2.3): which
 * past session to read, how its sets become draft sets, how a plan entry
 * becomes draft sets, and what the 「上次」 column shows.
 */

/** One set of an exercise's most recent session (the 「上次」 column). */
export interface PreviousSet {
  isWarmup: boolean;
  reps: number;
  weightKg: number;
}

/** Difference to the previous session, or null when unchanged. */
export interface SetDelta {
  reps: string | null;
  weight: string | null;
}

export type PlanPrefillShape = Pick<
  PlannedWorkoutExercise,
  "rep_max" | "rep_min" | "sets" | "target_weight_kg"
>;

export interface LatestSessionOptions {
  /** Only sessions strictly before this instant count (a past session). */
  before?: string | null | undefined;
  /** The workout being edited never counts as its own 「上次」. */
  excludeWorkoutId?: string | null | undefined;
}

/**
 * The workout id of the newest session in an exercise-progress payload.
 * Sessions normally arrive oldest first, but the time decides, not the order.
 *
 * @param sessions - `sessions` of an exercise-progress response
 * @param options - Optional cut-off time and a workout to leave out
 * @returns Workout id of the most recent session, or null without sessions
 */
export function pickLatestWorkoutId(
  sessions: ReadonlyArray<
    Pick<ExerciseProgressSession, "performed_at" | "workout_id">
  >,
  options: LatestSessionOptions = {},
): string | null {
  let latestId: string | null = null;
  let latestTime = Number.NEGATIVE_INFINITY;
  const beforeTime = options.before ? Date.parse(options.before) : Number.NaN;

  for (const session of sessions) {
    const time = Date.parse(session.performed_at);

    if (
      session.workout_id === options.excludeWorkoutId ||
      (!Number.isNaN(beforeTime) && !(time < beforeTime))
    ) {
      continue;
    }

    const comparable = Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;

    if (latestId === null || comparable >= latestTime) {
      latestId = session.workout_id;
      latestTime = comparable;
    }
  }

  return latestId;
}

/**
 * One exercise's sets out of a past workout, in set order.
 *
 * @param sets - Sets of the past workout
 * @param exerciseId - Exercise to keep
 * @returns That exercise's sets as weight, reps and warm-up flag
 */
export function extractPreviousSets(
  sets: ReadonlyArray<
    Pick<
      WorkoutSetDto,
      "exercise_id" | "is_warmup" | "reps" | "set_index" | "weight_kg"
    >
  >,
  exerciseId: string,
): PreviousSet[] {
  return sets
    .filter((set) => set.exercise_id === exerciseId)
    .sort((left, right) => left.set_index - right.set_index)
    .map((set) => ({
      isWarmup: set.is_warmup,
      reps: set.reps,
      weightKg: set.weight_kg,
    }));
}

/**
 * Draft sets for an exercise added from the library: the previous session's
 * sets, none completed. Without history it is one blank set.
 *
 * @param previous - Sets of the previous session (may be empty)
 * @param createSet - Set factory (injectable for deterministic tests)
 * @returns Draft sets to start the exercise with
 */
export function buildDraftSetsFromPrevious(
  previous: readonly PreviousSet[],
  createSet: DraftSetFactory = createDraftSet,
): DraftSet[] {
  if (previous.length === 0) {
    return [createSet()];
  }

  return previous.map((item) => ({
    ...createSet(),
    isWarmup: item.isWarmup,
    reps: `${item.reps}`,
    weightKg: `${item.weightKg}`,
  }));
}

/**
 * Draft sets for a planned exercise: the planned number of sets; reps from
 * the previous session when they sit inside the planned range, else the low
 * end of the range; weight from the plan, else the previous session, else
 * blank.
 *
 * @param plan - Planned sets, rep range and target weight
 * @param previous - Sets of the previous session (may be empty)
 * @param createSet - Set factory (injectable for deterministic tests)
 * @returns Draft sets, none completed
 */
export function buildPlanDraftSets(
  plan: PlanPrefillShape,
  previous: readonly PreviousSet[],
  createSet: DraftSetFactory = createDraftSet,
): DraftSet[] {
  const count = Number.isFinite(plan.sets)
    ? Math.max(1, Math.floor(plan.sets))
    : 1;
  const working = previous.filter((item) => !item.isWarmup);

  return Array.from({ length: count }, (_, index) => {
    const reference = working[index] ?? working.at(-1);
    const reps =
      reference &&
      reference.reps >= plan.rep_min &&
      reference.reps <= plan.rep_max
        ? reference.reps
        : plan.rep_min;
    const weightKg = plan.target_weight_kg ?? reference?.weightKg ?? null;

    return {
      ...createSet(),
      reps: `${reps}`,
      weightKg: weightKg === null ? "" : `${weightKg}`,
    };
  });
}

/**
 * The previous-session set a row compares against: the n-th warm-up set pairs
 * with the previous n-th warm-up set, the n-th working set with the n-th
 * working set. Rows beyond what was done last time have none.
 *
 * @param previous - Sets of the previous session
 * @param sets - Current draft sets of the exercise
 * @param index - Row to look up
 * @returns The matching previous set, or undefined
 */
export function matchPreviousSet(
  previous: readonly PreviousSet[],
  sets: ReadonlyArray<Pick<DraftSet, "isWarmup">>,
  index: number,
): PreviousSet | undefined {
  const target = sets[index];

  if (!target) {
    return undefined;
  }

  let ordinal = 0;

  for (let position = 0; position < index; position += 1) {
    if (sets[position]?.isWarmup === target.isWarmup) {
      ordinal += 1;
    }
  }

  return previous.filter((item) => item.isWarmup === target.isWarmup)[ordinal];
}

/**
 * How far a row's weight and reps moved from the previous session, e.g.
 * `+2.5 kg` and `-1 次`. Nothing is shown without a previous set, for a blank
 * value, or when the value did not change.
 *
 * @param set - Current draft values
 * @param previous - The matching previous set
 * @returns Weight and reps differences
 */
export function getSetDelta(
  set: Pick<DraftSet, "reps" | "weightKg">,
  previous: PreviousSet | undefined,
): SetDelta {
  if (!previous) {
    return { reps: null, weight: null };
  }

  const weightKg = Number.parseFloat(set.weightKg);
  const reps = Number.parseInt(set.reps, 10);
  const weightDiff = Number.isFinite(weightKg)
    ? Math.round((weightKg - previous.weightKg) * 100) / 100
    : 0;
  const repsDiff = Number.isInteger(reps) ? reps - previous.reps : 0;

  return {
    reps: repsDiff === 0 ? null : `${signOf(repsDiff)}${Math.abs(repsDiff)} 次`,
    weight:
      weightDiff === 0
        ? null
        : `${signOf(weightDiff)}${Math.abs(weightDiff)} kg`,
  };
}

/**
 * The card's 「上次」 line: `100 kg × 5 × 3` when every working set was the
 * same, otherwise each working set in order (`100 kg × 5 · 102.5 kg × 3`).
 * Warm-ups are left out unless the session had nothing else.
 *
 * @param previous - Sets of the previous session
 * @returns Summary text, or null without history
 */
export function formatPreviousSummary(
  previous: readonly PreviousSet[],
): string | null {
  const working = previous.filter((item) => !item.isWarmup);
  const shown = working.length > 0 ? working : previous;
  const first = shown[0];

  if (!first) {
    return null;
  }

  const isUniform = shown.every(
    (item) => item.weightKg === first.weightKg && item.reps === first.reps,
  );

  if (isUniform) {
    const load = formatLoad(first.weightKg, first.reps);

    return shown.length > 1 ? `${load} × ${shown.length}` : load;
  }

  return shown.map((item) => formatLoad(item.weightKg, item.reps)).join(" · ");
}

/**
 * `100 kg × 5`; a set with no load reads `自重 × 10`.
 *
 * @param weightKg - Load in kg (0 for bodyweight)
 * @param reps - Repetitions
 * @returns Display text
 */
export function formatLoad(weightKg: number, reps: number): string {
  return weightKg === 0 ? `自重 × ${reps}` : `${weightKg} kg × ${reps}`;
}

/**
 * Swaps in prefilled sets only while the exercise still holds exactly the
 * sets it was created with: once the lifter changed anything, history that
 * arrives late must not overwrite it.
 *
 * @param draftExercises - Current draft
 * @param draftExerciseId - Exercise to prefill
 * @param expectedSets - The sets array the exercise was created with
 * @param nextSets - Prefilled sets
 * @returns Next draft, or the same draft when the exercise changed or is gone
 */
export function replaceUntouchedSets(
  draftExercises: DraftExercise[],
  draftExerciseId: string,
  expectedSets: DraftSet[],
  nextSets: DraftSet[],
): DraftExercise[] {
  const target = draftExercises.find((item) => item.id === draftExerciseId);

  if (!target || target.sets !== expectedSets) {
    return draftExercises;
  }

  return draftExercises.map((item) =>
    item === target ? { ...item, sets: nextSets } : item,
  );
}

function signOf(value: number): string {
  return value > 0 ? "+" : "-";
}
