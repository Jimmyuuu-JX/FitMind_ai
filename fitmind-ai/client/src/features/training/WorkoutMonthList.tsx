import type { WorkoutSummaryDto } from "../../../../shared/src/training";

import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { ListGroup, ListRow } from "../../components/ListGroup";
import { Skeleton } from "../../components/Skeleton";
import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";
import { getWorkoutTrainingType } from "./body-part";
import { useWorkoutExerciseIds } from "./use-workout-exercise-ids";
import {
  formatWorkoutRowDate,
  formatWorkoutRowSubtitle,
  formatWorkoutRowTitle,
  getWorkoutsInMonth,
  listExerciseNames,
} from "./workout-list-model";

export interface WorkoutMonthListProps {
  exerciseNames: ReadonlyMap<string, string>;
  hasLoadedAny: boolean;
  isLoadingList: boolean;
  listError: string | null;
  onGoToToday: () => void;
  onOpen: (workoutId: string) => void;
  onRetry: () => void;
  token: string | null;
  viewMonth: Date;
  workouts: WorkoutSummaryDto[];
}

/**
 * The viewed month's workouts, newest first (docs/UI_SPEC.md 4.4.2), or the
 * empty / failed state when there is nothing to list.
 *
 * @param props - Loaded workouts, the month shown and the row actions
 * @returns List card, dashed month placeholder, empty or error state
 */
export function WorkoutMonthList(props: WorkoutMonthListProps) {
  const { theme } = useTheme();
  const monthWorkouts = getWorkoutsInMonth(props.workouts, props.viewMonth);
  const idsByWorkout = useWorkoutExerciseIds(props.token, monthWorkouts);

  if (props.listError && props.workouts.length === 0) {
    return <ErrorState onRetry={props.onRetry} />;
  }

  if (props.workouts.length === 0 && !props.isLoadingList) {
    return (
      <EmptyState
        actionLabel="去今天页开始"
        onAction={props.onGoToToday}
        title="还没有训练记录"
      />
    );
  }

  if (monthWorkouts.length === 0) {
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
    <ListGroup>
      {monthWorkouts.map((workout) => {
        const type = getWorkoutTrainingType(workout);
        const names = listExerciseNames(
          (idsByWorkout.get(workout.id) ?? []).map((id) => ({
            exercise_id: id,
          })),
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
      <ListGroup>
        <div style={{ padding: 16 }}>
          <Skeleton height={32} />
        </div>
        <div style={{ padding: 16 }}>
          <Skeleton height={32} />
        </div>
      </ListGroup>
    </div>
  );
}
