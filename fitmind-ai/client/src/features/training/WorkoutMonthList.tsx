import type { WorkoutSummaryDto } from "../../../../shared/src/training";
import type { WorkoutMonthLoad } from "./WorkoutCalendar";

import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { ListGroup, ListRow } from "../../components/ListGroup";
import { Skeleton } from "../../components/Skeleton";
import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";
import { getWorkoutTrainingType } from "./body-part";
import { SKELETON_DELAY_MS, useDelayedFlag } from "./use-delayed-flag";
import {
  formatWorkoutRowDate,
  formatWorkoutRowSubtitle,
  formatWorkoutRowTitle,
  getWorkoutsInMonth,
  listExerciseNames,
} from "./workout-list-model";

export interface WorkoutMonthListProps {
  exerciseNames: ReadonlyMap<string, string>;
  /** Load state of `viewMonth`, from the page. */
  monthLoad: WorkoutMonthLoad;
  onGoToToday: () => void;
  onOpen: (workoutId: string) => void;
  /** Asks for the whole list again after its first page failed. */
  onRetry: () => void;
  /** Asks again for the older page the viewed month is waiting on. */
  onRetryMonth: () => void;
  token: string | null;
  viewMonth: Date;
  workouts: WorkoutSummaryDto[];
}

const MONTH_FAILED_MESSAGE =
  "这个月的训练没加载出来。你的训练记录都还在，再试一次就好。";
const MONTH_REST_FAILED_MESSAGE =
  "这个月更早的训练没加载出来。你的训练记录都还在，再试一次就好。";

/**
 * The viewed month's workouts, newest first (docs/UI_SPEC.md 4.4.2), or the
 * empty / loading / failed state of the month.
 *
 * @param props - Loaded workouts, the month shown, its load state and the actions
 * @returns List card, dashed month placeholder, empty, loading or error state
 */
export function WorkoutMonthList(props: WorkoutMonthListProps) {
  const { theme } = useTheme();
  const monthWorkouts = getWorkoutsInMonth(props.workouts, props.viewMonth);
  const showPagingSkeleton = useDelayedFlag(
    props.monthLoad === "paging",
    SKELETON_DELAY_MS,
  );

  // The page draws the first load's skeleton itself.
  if (props.monthLoad === "loading") {
    return null;
  }

  if (props.monthLoad === "failed") {
    return <ErrorState onRetry={props.onRetry} />;
  }

  if (props.monthLoad === "complete" && props.workouts.length === 0) {
    return (
      <EmptyState
        actionLabel="去今天页开始"
        onAction={props.onGoToToday}
        title="还没有训练记录"
      />
    );
  }

  // The month reaches past the loaded pages: what is loaded so far, then the
  // state of the older page it is waiting on.
  const pagingState =
    props.monthLoad === "paging-failed" ? (
      <ErrorState
        message={
          monthWorkouts.length === 0
            ? MONTH_FAILED_MESSAGE
            : MONTH_REST_FAILED_MESSAGE
        }
        onRetry={props.onRetryMonth}
      />
    ) : showPagingSkeleton ? (
      <WorkoutListSkeleton
        label="正在加载这个月的训练"
        rows={monthWorkouts.length === 0 ? 2 : 1}
      />
    ) : null;

  if (monthWorkouts.length === 0) {
    if (props.monthLoad !== "complete") {
      return pagingState;
    }

    return (
      <div
        style={{
          border: `1.5px dashed ${theme.colors.lineStrong}`,
          borderRadius: theme.radius.card,
          color: theme.colors.ink3,
          padding: 24,
          textAlign: "center",
          ...TYPE.body,
        }}
      >
        练过的日子会在日历上点亮
      </div>
    );
  }

  return (
    <>
      <ListGroup>
        {monthWorkouts.map((workout) => {
          const type = getWorkoutTrainingType(workout);
          const names = listExerciseNames(
            workout.exercise_ids,
            props.exerciseNames,
          );

          return (
            <ListRow
              key={workout.id}
              leading={
                <span
                  aria-hidden="true"
                  style={{
                    background: theme.trainingTypes[type].dot,
                    borderRadius: theme.radius.full,
                    height: 10,
                    width: 10,
                  }}
                />
              }
              onClick={() => props.onOpen(workout.id)}
              subtitle={formatWorkoutRowSubtitle(workout)}
              title={formatWorkoutRowTitle(workout, names)}
              trailing={formatWorkoutRowDate(workout.performed_at)}
            />
          );
        })}
      </ListGroup>
      {pagingState}
    </>
  );
}

/**
 * First-load placeholder in the layout of the page: month card with header and
 * grid rows, then two list rows (docs/UI_SPEC.md 4.4, 5).
 *
 * @returns Skeleton blocks
 */
export function WorkoutHistorySkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="正在加载"
      role="status"
      style={{ display: "grid", gap: 16 }}
    >
      <Card>
        <div style={{ display: "grid", gap: 12 }}>
          <Skeleton height={44} width="40%" />
          {[0, 1, 2, 3, 4].map((row) => (
            <Skeleton height={44} key={row} />
          ))}
        </div>
      </Card>
      <ListSkeletonRows rows={2} />
    </div>
  );
}

/** List rows still on their way while an older page loads. */
function WorkoutListSkeleton(props: { label: string; rows: number }) {
  return (
    <div aria-busy="true" aria-label={props.label} role="status">
      <ListSkeletonRows rows={props.rows} />
    </div>
  );
}

function ListSkeletonRows(props: { rows: number }) {
  return (
    <ListGroup>
      {Array.from({ length: props.rows }, (_, row) => (
        <div key={row} style={{ padding: 16 }}>
          <Skeleton height={32} />
        </div>
      ))}
    </ListGroup>
  );
}
