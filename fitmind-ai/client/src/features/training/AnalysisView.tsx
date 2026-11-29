import { useMemo, useState } from "react";

import { EmptyState } from "../../components/EmptyState";
import type { ExercisePickerProps } from "./ExercisePicker";
import {
  createAnalysisRange,
  createTrailingWeeksRange,
} from "./analysis-range";
import { BALANCE_RANGE_WEEKS, type BalanceRangeKey } from "./balance-model";
import { BalanceCard } from "./BalanceCard";
import { getExerciseDisplayName } from "./exercise-display";
import { ExerciseLibraryScreen } from "./ExerciseLibraryScreen";
import { getExerciseProgress } from "./exercise-progress-api";
import {
  ExerciseProgressCard,
  type ProgressPill,
} from "./ExerciseProgressCard";
import { getMuscleLoad } from "./muscle-load-api";
import { getTrainingSummary } from "./training-summary-api";
import { useProgressResource } from "./use-progress-resource";
import { getWeeklyVolume } from "./weekly-volume-api";
import { WeeklyVolumeCard } from "./WeeklyVolumeCard";
import { toWorkoutLocalDateKey } from "./workout-calendar-model";

export interface AnalysisViewProps {
  /** Dictionary state for the 更多 exercise library. */
  exercisePickerProps: ExercisePickerProps;
  /**
   * The account has no workout at all (from the app's workout list); the
   * page is then one empty state and asks for nothing.
   */
  isAccountEmpty: boolean;
  /** Whether the 进展 tab is on screen; nothing loads before the first visit. */
  isActive: boolean;
  /** 问教练: ask the coach this question about this exercise. */
  onAskCoach: (question: string, exerciseId: string) => void;
  /** Reports a picked exercise so the coach's suggestions can follow it. */
  onExerciseSelect: (exerciseId: string, exerciseName: string) => void;
  /** 开始训练 on the empty state. */
  onStartTraining: () => void;
  refreshSignal: number;
  selectedExerciseId: string | null;
  selectedExerciseName: string | null;
  token: string | null;
}

/** The page's 近 12 周: pills, the chart window and the weekly bars. */
export const PROGRESS_WEEKS = 12;
/** Pills drawn from the 12-week summary, by set count. */
export const PROGRESS_PILL_COUNT = 5;

/**
 * The 进展 tab (docs/UI_SPEC.md 4.5): three conclusion-first cards —
 * 动作进展, 均衡 and 每周训练. Entering the page sends a fixed number of
 * requests: one weekly-volume, one muscle-load, one 12-week summary for the
 * pills, and one exercise-progress for the selected exercise.
 *
 * @param props - Auth, refresh signal, exercise selection and navigation
 * @returns Analysis tab element
 */
export function AnalysisView(props: AnalysisViewProps) {
  const [hasOpened, setHasOpened] = useState(props.isActive);
  const [balanceRange, setBalanceRange] = useState<BalanceRangeKey>("4w");
  const [isLibraryOpen, setIsLibraryOpen] = useState(false);

  if (props.isActive && !hasOpened) {
    setHasOpened(true);
  }

  const token = hasOpened && !props.isAccountEmpty ? props.token : null;
  const now = new Date();
  const todayKey = toWorkoutLocalDateKey(now);
  const weeksRange = useMemo(
    () => createTrailingWeeksRange(PROGRESS_WEEKS, keyToDate(todayKey)),
    [todayKey],
  );
  const balanceDates = useMemo(
    () =>
      createTrailingWeeksRange(
        BALANCE_RANGE_WEEKS[balanceRange],
        keyToDate(todayKey),
      ),
    [balanceRange, todayKey],
  );
  const historyRange = useMemo(
    () => createAnalysisRange("all", keyToDate(todayKey)),
    [todayKey],
  );
  const rangeKey = `${weeksRange.start_date}..${weeksRange.end_date}`;

  const summary = useProgressResource(
    token ? `summary:${rangeKey}` : null,
    () =>
      getTrainingSummary(token ?? "", {
        endDate: weeksRange.end_date,
        startDate: weeksRange.start_date,
      }),
    props.refreshSignal,
  );
  const weekly = useProgressResource(
    token ? `weekly:${rangeKey}` : null,
    () =>
      getWeeklyVolume(token ?? "", {
        endDate: weeksRange.end_date,
        startDate: weeksRange.start_date,
      }),
    props.refreshSignal,
  );
  const balance = useProgressResource(
    token
      ? `balance:${balanceDates.start_date}..${balanceDates.end_date}`
      : null,
    async () => ({
      muscleLoad: await getMuscleLoad(token ?? "", {
        endDate: balanceDates.end_date,
        startDate: balanceDates.start_date,
      }),
      range: balanceRange,
    }),
    props.refreshSignal,
  );

  const topPills = useMemo<ProgressPill[]>(
    () =>
      [...(summary.data?.by_exercise ?? [])]
        .sort(
          (left, right) =>
            right.set_count - left.set_count ||
            right.total_volume - left.total_volume ||
            left.exercise_name.localeCompare(right.exercise_name, "zh-CN"),
        )
        .slice(0, PROGRESS_PILL_COUNT)
        .map((exercise) => ({
          id: exercise.exercise_id,
          name: exercise.exercise_name,
        })),
    [summary.data],
  );
  const selected =
    props.selectedExerciseId && props.selectedExerciseName
      ? { id: props.selectedExerciseId, name: props.selectedExerciseName }
      : null;
  const pills =
    selected && !topPills.some((pill) => pill.id === selected.id)
      ? [selected, ...topPills]
      : topPills;
  const activeExercise = summary.data
    ? (pills.find((pill) => pill.id === selected?.id) ?? pills[0] ?? null)
    : null;

  const progress = useProgressResource(
    token && activeExercise
      ? `progress:${activeExercise.id}:${historyRange.end_date}`
      : null,
    () =>
      getExerciseProgress(token ?? "", {
        endDate: historyRange.end_date,
        exerciseId: activeExercise?.id ?? "",
        startDate: historyRange.start_date,
      }),
    props.refreshSignal,
  );

  if (props.isAccountEmpty) {
    return (
      <section style={viewStyle}>
        <EmptyState
          actionLabel="开始训练"
          description="同一个动作记下两次以后，这里会画出重量走势，也会告诉你练得均不均衡。"
          onAction={props.onStartTraining}
          title="还没有可看的进展"
        />
      </section>
    );
  }

  return (
    <section style={viewStyle}>
      <ExerciseProgressCard
        activeExercise={activeExercise}
        onAskCoach={props.onAskCoach}
        onMore={() => setIsLibraryOpen(true)}
        onSelect={(pill) => props.onExerciseSelect(pill.id, pill.name)}
        pills={pills}
        progress={progress}
        summary={summary}
        todayKey={todayKey}
        windowStartKey={weeksRange.start_date}
      />
      <BalanceCard
        onRangeChange={setBalanceRange}
        range={balanceRange}
        resource={balance}
      />
      <WeeklyVolumeCard resource={weekly} todayKey={todayKey} />

      {isLibraryOpen ? (
        <ExerciseLibraryScreen
          {...props.exercisePickerProps}
          isOpen
          mode="progress"
          onClose={() => setIsLibraryOpen(false)}
          onSelectExercise={(exercise) => {
            setIsLibraryOpen(false);
            props.onExerciseSelect(
              exercise.id,
              getExerciseDisplayName(exercise),
            );
          }}
          token={props.token}
        />
      ) : null}
    </section>
  );
}

function keyToDate(dateKey: string): Date {
  const [year = 0, month = 1, day = 1] = dateKey.split("-").map(Number);

  return new Date(year, month - 1, day);
}

const viewStyle: React.CSSProperties = {
  display: "grid",
  gap: 12,
};
