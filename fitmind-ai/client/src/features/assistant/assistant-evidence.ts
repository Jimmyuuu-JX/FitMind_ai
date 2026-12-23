import type {
  WorkoutDetailDto,
  WorkoutSetDto,
} from "../../../../shared/src/training";
import type { AssistantChatMessage } from "./assistant-types";

/** The capsule under a finished answer (docs/UI_SPEC.md 4.6.2). */
export interface EvidencePill {
  label: string;
  tone: "success" | "warning" | "neutral";
  /** Whether tapping opens the evidence underneath. */
  isExpandable: boolean;
}

/** One workout line in the opened evidence. */
export interface EvidenceWorkoutRow {
  workoutId: string;
  /** 11月22日 */
  dateLabel: string;
  /**
   * One entry per exercise with cited sets; when the answer cites the whole
   * workout, one line naming its exercises and set count.
   */
  lines: string[];
}

/**
 * What the capsule says for an answer, or null when it shows none.
 *
 * @remarks
 * No capsule without a check result, on a medical-boundary answer, or on an
 * answer with nothing to check. Advice numbers are never called checked.
 *
 * @param message - A finished coach answer
 * @returns The capsule, or null
 */
export function getEvidencePill(
  message: AssistantChatMessage,
): EvidencePill | null {
  const faithfulness = message.faithfulness;

  if (!faithfulness || message.safety || message.isStreaming) {
    return null;
  }

  const workoutCount = getEvidenceWorkoutIds(message).length;
  const sourceCount = message.sources?.length ?? 0;

  if (faithfulness.status === "flagged") {
    return {
      isExpandable: true,
      label: `有 ${faithfulness.unverifiedClaims.length} 处数字待核`,
      tone: "warning",
    };
  }

  const hasAdvice = faithfulness.suggestedNumbers.length > 0;

  if (hasAdvice) {
    const basis =
      workoutCount > 0
        ? `依据 ${workoutCount} 次训练 · `
        : sourceCount > 0
          ? `参考 ${sourceCount} 篇资料 · `
          : "";

    return {
      isExpandable: basis !== "",
      label: basis === "" ? "数字是教练的建议" : `${basis}含教练建议`,
      tone: "neutral",
    };
  }

  if (workoutCount > 0) {
    return {
      isExpandable: true,
      label: `数字已核对 · 依据 ${workoutCount} 次训练`,
      tone: "success",
    };
  }

  if (sourceCount > 0) {
    return {
      isExpandable: true,
      label: `数字已核对 · 参考 ${sourceCount} 篇资料`,
      tone: "success",
    };
  }

  return faithfulness.checkedNumbers > 0
    ? { isExpandable: false, label: "数字已核对", tone: "success" }
    : null;
}

/**
 * The distinct workouts an answer cites, in first-seen order.
 *
 * @param message - A coach answer
 * @returns Workout ids without repeats
 */
export function getEvidenceWorkoutIds(message: AssistantChatMessage): string[] {
  return [...new Set(message.evidence?.workoutIds ?? [])];
}

/**
 * First line of opened evidence when some numbers did not match.
 *
 * @param claims - The numbers the server could not find in the records
 * @returns The line, or null when there is nothing unmatched
 */
export function formatUnverifiedClaimsLine(claims: string[]): string | null {
  return claims.length > 0
    ? `这几个数字没在你的记录里对上：${claims.join("、")}`
    : null;
}

/**
 * Line of opened evidence naming the numbers the coach suggested.
 *
 * @param numbers - Advice numbers, as written in the answer
 * @returns The line, or null when the answer suggests none
 */
export function formatSuggestedNumbersLine(numbers: string[]): string | null {
  return numbers.length > 0
    ? `这些数字是教练的建议，不是你的记录：${[...new Set(numbers)].join("、")}`
    : null;
}

/**
 * One line per cited workout, newest first.
 *
 * @remarks
 * Only the sets the answer cites are listed, summed up per exercise. A workout
 * the answer cites without naming any of its sets says what it held:
 * 「杠铃卧推、杠铃划船 · 5 组」, or 「杠铃卧推、杠铃划船等 3 个动作 · 9 组」.
 *
 * @param workouts - Loaded workout details
 * @param citedSetIds - `evidence.setIds` of the answer
 * @param exerciseNames - Display names by exercise id
 * @returns Rows sorted from the most recent workout
 */
export function buildEvidenceWorkoutRows(
  workouts: WorkoutDetailDto[],
  citedSetIds: string[],
  exerciseNames: Map<string, string>,
): EvidenceWorkoutRow[] {
  const cited = new Set(citedSetIds);

  return sortNewestFirst(workouts).map((workout) => {
    const citedSets = workout.sets.filter((set) => cited.has(set.id));

    return {
      dateLabel: formatMonthDay(workout.performed_at),
      lines:
        citedSets.length > 0
          ? summarizeSetsByExercise(citedSets, exerciseNames)
          : [summarizeWorkout(workout, exerciseNames)],
      workoutId: workout.id,
    };
  });
}

/**
 * The 来源 line: which exercises, over which dates, from how many workouts.
 *
 * @param workouts - Loaded workout details
 * @param citedSetIds - `evidence.setIds` of the answer
 * @param exerciseNames - Display names by exercise id
 * @returns 「来源：杠铃卧推 · 10月25日–11月22日 · 5 次训练」, or null without workouts
 */
export function buildEvidenceSourceLine(
  workouts: WorkoutDetailDto[],
  citedSetIds: string[],
  exerciseNames: Map<string, string>,
): string | null {
  if (workouts.length === 0) {
    return null;
  }

  const cited = new Set(citedSetIds);
  const names = [
    ...new Set(
      sortOldestFirst(workouts).flatMap((workout) =>
        workout.sets
          .filter((set) => cited.has(set.id))
          .map((set) => resolveName(set.exercise_id, exerciseNames)),
      ),
    ),
  ];
  const ordered = sortOldestFirst(workouts);
  const first = formatMonthDay(ordered[0]?.performed_at ?? "");
  const last = formatMonthDay(ordered.at(-1)?.performed_at ?? "");
  const range = first === last ? first : `${first}–${last}`;

  return [
    "来源：" + (names.length > 0 ? `${names.join("、")} · ` : "") + range,
    `${workouts.length} 次训练`,
  ].join(" · ");
}

/**
 * Exercise ids the opened evidence needs names for: those with cited sets,
 * and every exercise of a workout cited as a whole.
 *
 * @param workouts - Loaded workout details
 * @param citedSetIds - `evidence.setIds` of the answer
 * @returns Exercise ids without repeats
 */
export function getEvidenceExerciseIds(
  workouts: WorkoutDetailDto[],
  citedSetIds: string[],
): string[] {
  const cited = new Set(citedSetIds);

  return [
    ...new Set(
      workouts.flatMap((workout) => {
        const citedSets = workout.sets.filter((set) => cited.has(set.id));

        return (citedSets.length > 0 ? citedSets : workout.sets).map(
          (set) => set.exercise_id,
        );
      }),
    ),
  ];
}

/**
 * 11月22日, on the device calendar.
 *
 * @param isoTimestamp - `performed_at`
 * @returns Month and day
 */
export function formatMonthDay(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);

  return Number.isNaN(date.getTime())
    ? ""
    : `${date.getMonth() + 1}月${date.getDate()}日`;
}

function summarizeSetsByExercise(
  sets: WorkoutSetDto[],
  exerciseNames: Map<string, string>,
): string[] {
  const byExercise = new Map<string, WorkoutSetDto[]>();

  for (const set of sets) {
    byExercise.set(set.exercise_id, [
      ...(byExercise.get(set.exercise_id) ?? []),
      set,
    ]);
  }

  return [...byExercise].map(([exerciseId, exerciseSets]) => {
    const byLoad = new Map<string, number>();

    for (const set of [...exerciseSets].sort(
      (left, right) => left.set_index - right.set_index,
    )) {
      const load = `${formatKg(set.weight_kg)} kg × ${set.reps}`;
      byLoad.set(load, (byLoad.get(load) ?? 0) + 1);
    }

    const loads = [...byLoad].map(([load, count]) =>
      count > 1 ? `${load} · ${count} 组` : load,
    );

    return `${resolveName(exerciseId, exerciseNames)} ${loads.join("，")}`;
  });
}

/** Names shown before 「等 N 个动作」 for a workout cited as a whole. */
const NAMED_EXERCISES = 2;

function summarizeWorkout(
  workout: WorkoutDetailDto,
  exerciseNames: Map<string, string>,
): string {
  const setCount = `${workout.sets.length} 组`;
  // Exercises in the order they were first trained.
  const exerciseIds = [
    ...new Set(
      [...workout.sets]
        .sort(
          (left, right) =>
            Date.parse(left.created_at) - Date.parse(right.created_at),
        )
        .map((set) => set.exercise_id),
    ),
  ];

  if (exerciseIds.length === 0) {
    return setCount;
  }

  const names = exerciseIds
    .slice(0, NAMED_EXERCISES)
    .map((exerciseId) => resolveName(exerciseId, exerciseNames))
    .join("、");
  const more =
    exerciseIds.length > NAMED_EXERCISES
      ? `等 ${exerciseIds.length} 个动作`
      : "";

  return `${names}${more} · ${setCount}`;
}

function resolveName(
  exerciseId: string,
  exerciseNames: Map<string, string>,
): string {
  return exerciseNames.get(exerciseId) ?? "未知动作";
}

function formatKg(weightKg: number): string {
  return Number.isInteger(weightKg)
    ? `${weightKg}`
    : `${Math.round(weightKg * 100) / 100}`;
}

function sortNewestFirst(workouts: WorkoutDetailDto[]): WorkoutDetailDto[] {
  return [...workouts].sort(
    (left, right) =>
      Date.parse(right.performed_at) - Date.parse(left.performed_at),
  );
}

function sortOldestFirst(workouts: WorkoutDetailDto[]): WorkoutDetailDto[] {
  return sortNewestFirst(workouts).reverse();
}
