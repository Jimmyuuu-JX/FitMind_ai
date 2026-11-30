import { useEffect, useEffectEvent, useState } from "react";

import type {
  WorkoutDetailDto,
  WorkoutSummaryDto,
} from "../../../../shared/src/training";
import type { WorkoutMonthLoad } from "./WorkoutCalendar";

import { Card } from "../../components/Card";
import { useToast } from "../../components/ToastProvider";
import { HttpClientError } from "../../services/http-client";
import { searchExercises } from "./dictionary-api";
import { getExerciseDisplayName } from "./exercise-display";
import { WorkoutCalendar } from "./WorkoutCalendar";
import { WorkoutDetailSheet } from "./WorkoutDetailSheet";
import { SKELETON_DELAY_MS, useDelayedFlag } from "./use-delayed-flag";
import { WorkoutHistorySkeleton, WorkoutMonthList } from "./WorkoutMonthList";
import { toWorkoutLocalDateKey } from "./workout-calendar-model";

export interface WorkoutsPanelProps {
  deleteError: string | null;
  deletingWorkoutId: string | null;
  detailError: string | null;
  hasMoreWorkouts: boolean;
  isLoadingDetail: boolean;
  isLoadingList: boolean;
  isLoadingMoreWorkouts: boolean;
  listError: string | null;
  onDeleteWorkout: (workoutId: string) => Promise<boolean>;
  onEditWorkout: (workoutId: string) => void;
  /** Switches to the 今天 tab (the empty state's next step). */
  onGoToToday: () => void;
  onLoadMoreWorkouts: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onSelectWorkout: (workoutId: string) => Promise<void>;
  onWorkoutEdited?: (() => Promise<void>) | undefined;
  /**
   * Asks the panel to open one workout's detail, e.g. from 今天. A new `nonce`
   * makes the same workout open again.
   */
  openWorkoutRequest?: { id: string; nonce: number } | null | undefined;
  selectedWorkout: WorkoutDetailDto | null;
  selectedWorkoutId: string | null;
  token: string | null;
  workouts: WorkoutSummaryDto[];
}

/**
 * 记录 body (docs/UI_SPEC.md 4.4): the month calendar, the month's workouts
 * under it, and the detail page opened from either.
 *
 * @param props - Workout list state and the actions of the page
 * @returns Calendar, list and detail page
 */
export function WorkoutsPanel(props: WorkoutsPanelProps) {
  const exerciseNames = useExerciseNames();
  const { showToast } = useToast();
  const [viewMonth, setViewMonth] = useState(() => startOfMonth(new Date()));
  // The detail page keeps showing its workout while it slides away, so the
  // open flag and the workout it shows are separate pieces of state.
  const [detailWorkoutId, setDetailWorkoutId] = useState<string | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const detailWorkout =
    props.workouts.find((workout) => workout.id === detailWorkoutId) ?? null;

  const openRequestedWorkout = useEffectEvent((workoutId: string) => {
    void openDetail(workoutId);
  });

  useEffect(() => {
    if (props.openWorkoutRequest) {
      openRequestedWorkout(props.openWorkoutRequest.id);
    }
  }, [props.openWorkoutRequest]);

  // Other sessions logged the same day, so a busy day stays reachable from
  // the detail page without an intermediate list.
  const sameDayWorkouts = detailWorkout
    ? getWorkoutsOnDate(
        props.workouts,
        toWorkoutLocalDateKey(new Date(detailWorkout.performed_at)),
      )
    : [];

  const monthLoad = getMonthLoad(props, viewMonth);
  const showSkeleton = useDelayedFlag(
    monthLoad === "loading",
    SKELETON_DELAY_MS,
  );

  if (showSkeleton) {
    return <WorkoutHistorySkeleton />;
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <WorkoutDetailSheet
        detail={props.selectedWorkout}
        exerciseNames={exerciseNames}
        isDeleting={
          detailWorkoutId !== null &&
          props.deletingWorkoutId === detailWorkoutId
        }
        isLoading={props.isLoadingDetail}
        loadFailed={props.detailError !== null}
        onClose={() => setIsDetailOpen(false)}
        onDelete={async () => {
          if (!detailWorkoutId) {
            return false;
          }

          const didDelete = await props.onDeleteWorkout(detailWorkoutId);

          if (didDelete) {
            setIsDetailOpen(false);
            showToast("已删除这次训练");
          } else {
            showToast("没能删除这次训练，再试一次");
          }

          return didDelete;
        }}
        onEdit={() => {
          if (detailWorkoutId) {
            props.onEditWorkout(detailWorkoutId);
          }
        }}
        onRetry={() => {
          if (detailWorkoutId) {
            void props.onSelectWorkout(detailWorkoutId);
          }
        }}
        onSwitchSession={(workoutId) => void openDetail(workoutId)}
        open={isDetailOpen && detailWorkout !== null}
        sessions={sameDayWorkouts}
        workout={detailWorkout}
      />

      <Card>
        <WorkoutCalendar
          isLoadingMoreWorkouts={props.isLoadingMoreWorkouts}
          monthLoad={monthLoad}
          onChangeMonth={setViewMonth}
          onLoadMoreWorkouts={props.onLoadMoreWorkouts}
          onSelectDate={(date) => void openDay(date)}
          token={props.token}
          viewMonth={viewMonth}
          workouts={props.workouts}
        />
      </Card>

      <WorkoutMonthList
        exerciseNames={exerciseNames}
        monthLoad={monthLoad}
        onGoToToday={props.onGoToToday}
        onOpen={(workoutId) => void openDetail(workoutId)}
        onRetry={() => void props.onRefresh()}
        onRetryMonth={() => void props.onLoadMoreWorkouts()}
        token={props.token}
        viewMonth={viewMonth}
        workouts={props.workouts}
      />
    </div>
  );

  /** Calendar tap: straight to the day's first session, no list step. */
  async function openDay(date: string): Promise<void> {
    const [firstWorkout] = getWorkoutsOnDate(props.workouts, date);

    if (firstWorkout) {
      await openDetail(firstWorkout.id);
    }
  }

  async function openDetail(workoutId: string): Promise<void> {
    setDetailWorkoutId(workoutId);
    setIsDetailOpen(true);

    if (props.selectedWorkoutId !== workoutId || !props.selectedWorkout) {
      await props.onSelectWorkout(workoutId);
    }
  }
}

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

/**
 * Load state of the viewed month, shared by the calendar header and the list.
 * The workouts hook empties the list when its first page fails, so an error
 * with nothing loaded is the first page's and an error with workouts loaded is
 * an older page's.
 */
function getMonthLoad(
  props: WorkoutsPanelProps,
  viewMonth: Date,
): WorkoutMonthLoad {
  if (props.workouts.length === 0 && props.isLoadingList) {
    return "loading";
  }

  if (props.workouts.length === 0 && props.listError !== null) {
    return "failed";
  }

  if (isMonthFullyLoaded(viewMonth, props.workouts, props.hasMoreWorkouts)) {
    return "complete";
  }

  return props.listError === null ? "paging" : "paging-failed";
}

/**
 * Whether every workout in the month is among the loaded ones: the oldest
 * loaded workout predates the month start, or the server has no more pages.
 */
function isMonthFullyLoaded(
  monthStart: Date,
  workouts: WorkoutSummaryDto[],
  hasMoreWorkouts: boolean,
): boolean {
  if (!hasMoreWorkouts) {
    return true;
  }

  const oldest = workouts.reduce<number>(
    (min, workout) => Math.min(min, new Date(workout.performed_at).getTime()),
    Number.POSITIVE_INFINITY,
  );

  return oldest < monthStart.getTime();
}

/** Workouts on one local day, earliest first. */
function getWorkoutsOnDate(
  workouts: WorkoutSummaryDto[],
  date: string,
): WorkoutSummaryDto[] {
  return workouts
    .filter(
      (workout) =>
        toWorkoutLocalDateKey(new Date(workout.performed_at)) === date,
    )
    .sort(
      (left, right) =>
        new Date(left.performed_at).getTime() -
        new Date(right.performed_at).getTime(),
    );
}

function useExerciseNames(): Map<string, string> {
  const [exerciseNames, setExerciseNames] = useState<Map<string, string>>(
    new Map(),
  );

  useEffect(() => {
    let isActive = true;

    async function loadExerciseNames(): Promise<void> {
      try {
        const exercises = await searchExercises({});

        if (!isActive) {
          return;
        }

        setExerciseNames(
          new Map(
            exercises.map((exercise) => {
              return [exercise.id, getExerciseDisplayName(exercise)] as const;
            }),
          ),
        );
      } catch (error) {
        if (!isActive) {
          return;
        }

        if (!(error instanceof HttpClientError)) {
          return;
        }

        setExerciseNames(new Map());
      }
    }

    void loadExerciseNames();

    return () => {
      isActive = false;
    };
  }, []);

  return exerciseNames;
}
