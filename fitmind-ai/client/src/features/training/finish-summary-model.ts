import type {
  WorkoutDetailDto,
  WorkoutSummaryDto,
} from "../../../../shared/src/training";
import { startOfWeek } from "./analysis-range";
import type { ExerciseProgressSession } from "./exercise-progress-api";
import {
  daysBetweenKeys,
  getCoveredTypes,
  getWorkoutDateKey,
  sortLatestFirst,
  TRAINING_TYPE_LABELS,
  type SuggestedType,
} from "./today-model";
import { isDraftSetValid, type DraftExercise } from "./training-session-draft";
import { toWorkoutLocalDateKey } from "./workout-calendar-model";
import {
  formatWorkoutDuration,
  formatKg,
  getWorkoutMinutes,
} from "./workout-detail-model";

/**
 * What 练完总结 says (docs/UI_SPEC.md 4.3), worked out from real data. Pure:
 * no fetching, no globals; every date is a device-local calendar day.
 */

/** A type this many days untrained or more earns 「N 天来第一次练X」. */
export const LONG_GAP_DAYS = 14;

/** Most new-record bars the summary lists. */
export const MAX_RECORDS = 3;

/** The line when nothing more meaningful can be worked out. */
export const SAVED_HEADLINE = "这次的记录已经存好";

export interface RecordSet {
  reps: number;
  weightKg: number;
}

/** The ticked sets one exercise saved. */
export interface RecordInput {
  exerciseId: string;
  exerciseName: string;
  sets: RecordSet[];
}

export interface RecordCandidate extends RecordInput {
  /** exercise-progress sessions, oldest first; null when the request failed. */
  sessions: readonly ExerciseProgressSession[] | null;
}

export interface NewRecord {
  exerciseId: string;
  exerciseName: string;
  reps: number;
  weightKg: number;
}

/**
 * The sets a save keeps, per exercise in draft order: ticked, valid and in a
 * matched exercise. Exactly what the save writes.
 *
 * @param draftExercises - The draft at the moment of saving
 * @returns One entry per exercise that has at least one saved set
 */
export function buildRecordInputs(
  draftExercises: readonly DraftExercise[],
): RecordInput[] {
  const inputs: RecordInput[] = [];

  for (const exercise of draftExercises) {
    if (exercise.matchStatus !== "matched" || !exercise.exerciseId) {
      continue;
    }

    const sets = exercise.sets
      .filter(
        (setDraft) => setDraft.completed && isDraftSetValid(setDraft, exercise),
      )
      .map((setDraft) => ({
        reps: Number.parseInt(setDraft.reps, 10),
        weightKg:
          setDraft.weightKg.trim() === ""
            ? 0
            : Number.parseFloat(setDraft.weightKg),
      }));

    if (sets.length > 0) {
      inputs.push({
        exerciseId: exercise.exerciseId,
        exerciseName: exercise.name,
        sets,
      });
    }
  }

  return inputs;
}

/** Muscle codes the saved exercises train, as the workout list reports them. */
export function collectSavedMuscleCodes(
  draftExercises: readonly DraftExercise[],
): string[] {
  const saved = new Set(
    buildRecordInputs(draftExercises).map((input) => input.exerciseId),
  );
  const codes = new Set<string>();

  for (const exercise of draftExercises) {
    if (exercise.exerciseId && saved.has(exercise.exerciseId)) {
      for (const muscle of exercise.exercise?.muscles ?? []) {
        codes.add(muscle.code);
      }
    }
  }

  return [...codes];
}

/** Epley, the same estimate the server uses for `estimated_1rm_kg`. */
function estimatedOneRepMax(set: RecordSet): number {
  return set.weightKg * (1 + set.reps / 30);
}

function exceeds(
  value: number | null,
  others: ReadonlyArray<number | null>,
): boolean {
  const known = others.filter((other): other is number => other !== null);

  return value !== null && known.length > 0 && value > Math.max(...known);
}

/**
 * A new record: this workout's estimated 1RM or heaviest weight is higher than
 * in every other session of the exercise. An exercise never done before is not
 * a record. The bar shows the set with the highest estimated 1RM.
 *
 * @param candidate - Saved sets plus the exercise's sessions (current one included)
 * @param workoutId - The workout just saved
 * @returns The record, or null
 */
export function findNewRecord(
  candidate: RecordCandidate,
  workoutId: string,
): NewRecord | null {
  const sessions = candidate.sessions ?? [];
  const current = sessions.find((item) => item.workout_id === workoutId);
  const others = sessions.filter((item) => item.workout_id !== workoutId);
  let best: RecordSet | null = null;

  for (const set of candidate.sets) {
    if (best === null || estimatedOneRepMax(set) > estimatedOneRepMax(best)) {
      best = set;
    }
  }

  if (!current || !best) {
    return null;
  }

  const isRecord =
    exceeds(
      current.estimated_1rm_kg,
      others.map((item) => item.estimated_1rm_kg),
    ) ||
    exceeds(
      current.max_weight_kg,
      others.map((item) => item.max_weight_kg),
    );

  return isRecord
    ? {
        exerciseId: candidate.exerciseId,
        exerciseName: candidate.exerciseName,
        reps: best.reps,
        weightKg: best.weightKg,
      }
    : null;
}

/** Records in the workout's exercise order, at most {@link MAX_RECORDS}. */
export function pickNewRecords(
  candidates: readonly RecordCandidate[],
  workoutId: string,
  limit: number = MAX_RECORDS,
): NewRecord[] {
  const records: NewRecord[] = [];

  for (const candidate of candidates) {
    const record = findNewRecord(candidate, workoutId);

    if (record) {
      records.push(record);
    }

    if (records.length >= limit) {
      break;
    }
  }

  return records;
}

/** 「杠铃深蹲 102.5 kg × 5 · 新纪录」 */
export function formatRecordText(record: NewRecord): string {
  return `${record.exerciseName} ${formatKg(record.weightKg)} kg × ${record.reps} · 新纪录`;
}

export interface FinishStats {
  durationMinutes: number | null;
  /** Ticked sets that were saved. */
  sets: number;
  /** Sets left unticked: not saved. */
  untickedSets: number;
  /** Weight × reps over the saved sets, as the workout detail totals it. */
  volumeKg: number;
}

/**
 * The three cells and the unticked count.
 *
 * @param draftExercises - The draft at the moment of saving
 * @param workout - The saved workout, when the server sent it back
 * @param elapsedSeconds - Session clock, the fallback for the duration
 * @returns Numbers for the summary
 */
export function buildFinishStats(
  draftExercises: readonly DraftExercise[],
  workout: WorkoutDetailDto | null,
  elapsedSeconds: number,
): FinishStats {
  const saved = buildRecordInputs(draftExercises).flatMap((item) => item.sets);
  const total = draftExercises.reduce((sum, item) => sum + item.sets.length, 0);
  const fallbackMinutes = Math.floor(elapsedSeconds / 60);

  return {
    durationMinutes: workout
      ? getWorkoutMinutes(workout)
      : fallbackMinutes > 0
        ? fallbackMinutes
        : null,
    sets: saved.length,
    untickedSets: Math.max(0, total - saved.length),
    volumeKg: saved.reduce((sum, set) => sum + set.weightKg * set.reps, 0),
  };
}

export function formatFinishVolume(volumeKg: number): string {
  return Math.round(volumeKg).toLocaleString();
}

/** 52 → 52 分钟; an hour or more reads as a whole (1 小时 11 分). */
export function formatFinishDuration(minutes: number | null): {
  unit: string;
  value: string;
} {
  const wording = formatWorkoutDuration(minutes);

  if (minutes === null || wording === null) {
    return { unit: "", value: "—" };
  }

  return minutes < 60
    ? { unit: "分钟", value: `${Math.round(minutes)}` }
    : { unit: "", value: wording };
}

export function buildUntickedNote(untickedSets: number): string | null {
  return untickedSets > 0 ? `还有 ${untickedSets} 组没打勾，不会记入` : null;
}

export interface HeadlineWorkout {
  id: string;
  muscleCodes: string[];
  notes: string | null;
  performedAt: string;
}

export interface HeadlineInput {
  now: Date;
  records: readonly NewRecord[];
  /** Null when the server did not send the saved workout back. */
  workout: HeadlineWorkout | null;
  /** Loaded workout summaries; null when the list could not be loaded. */
  workouts: readonly WorkoutSummaryDto[] | null;
}

/**
 * The one line under 「练完了」: a new record, else a type that has gone long
 * untrained, else which session of the week this is, else a plain confirmation.
 *
 * @param input - Records, the saved workout and the loaded list
 * @returns The line
 */
export function buildHeadline(input: HeadlineInput): string {
  if (input.records.length > 0) {
    return `${input.records.map((item) => item.exerciseName).join("、")} 新纪录`;
  }

  const { workout, workouts } = input;
  const performedMs = workout ? Date.parse(workout.performedAt) : Number.NaN;

  if (!workout || !workouts || Number.isNaN(performedMs)) {
    return SAVED_HEADLINE;
  }

  const performed = new Date(performedMs);
  const earlier = sortLatestFirst(
    workouts.filter(
      (item) =>
        item.id !== workout.id && Date.parse(item.performed_at) < performedMs,
    ),
  );
  let gap: { days: number; type: SuggestedType } | null = null;

  for (const type of getCoveredTypes({
    muscle_groups: workout.muscleCodes,
    notes: workout.notes,
  })) {
    const last = earlier.find((item) => getCoveredTypes(item).includes(type));

    if (!last) {
      continue;
    }

    const days = daysBetweenKeys(
      getWorkoutDateKey(last),
      toWorkoutLocalDateKey(performed),
    );

    if (days >= LONG_GAP_DAYS && (gap === null || days > gap.days)) {
      gap = { days, type };
    }
  }

  if (gap) {
    return `${gap.days} 天来第一次练${TRAINING_TYPE_LABELS[gap.type]}`;
  }

  const weekStart = mondayKey(performed);

  if (weekStart !== mondayKey(input.now)) {
    return SAVED_HEADLINE;
  }

  const sameWeek = earlier.filter(
    (item) => mondayKey(new Date(item.performed_at)) === weekStart,
  ).length;

  return `本周第 ${sameWeek + 1} 次训练`;
}

/** The Monday (local YYYY-MM-DD) of the week a date falls in. */
function mondayKey(date: Date): string {
  return toWorkoutLocalDateKey(startOfWeek(date));
}
