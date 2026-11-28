import { useState } from "react";

import type { ExercisePickerProps } from "./ExercisePicker";
import type { TrainingSessionInitialDraft } from "./training-session-draft";
import type { WorkoutsPanelProps, WorkoutsViewMode } from "./WorkoutsPanel";

import { useTheme } from "../../theme/ThemeContext";
import { TrainingSessionComposer } from "./TrainingSessionComposer";
import { WorkoutsPanel } from "./WorkoutsPanel";
import { getWorkoutDetail } from "./workout-api";
import { mapWorkoutToSessionInitialDraft } from "./workout-to-session-draft";

export interface HistoryViewProps {
  exercisePickerProps: ExercisePickerProps;
  token: string | null;
  workoutsProps: Omit<WorkoutsPanelProps, "onEditWorkout" | "viewMode">;
}

/**
 * 记录 tab: past workouts as a month calendar or a list, plus editing an
 * existing workout.
 */
export function HistoryView(props: HistoryViewProps) {
  const { theme } = useTheme();
  const [workoutsViewMode, setWorkoutsViewMode] =
    useState<WorkoutsViewMode>("calendar");
  const [editingWorkoutId, setEditingWorkoutId] = useState<string | null>(null);
  const [initialDraft, setInitialDraft] =
    useState<TrainingSessionInitialDraft | null>(null);

  return (
    <section style={viewStyle}>
      <div style={actionsStyle}>
        <button
          onClick={() =>
            setWorkoutsViewMode((current) =>
              current === "list" ? "calendar" : "list",
            )
          }
          style={miniButtonStyle(theme, true)}
          type="button"
        >
          {workoutsViewMode === "list" ? "日历视图" : "列表视图"}
        </button>
        <button
          disabled={props.workoutsProps.isLoadingList}
          onClick={() => void props.workoutsProps.onRefresh()}
          style={miniButtonStyle(theme, false)}
          type="button"
        >
          {props.workoutsProps.isLoadingList ? "刷新中..." : "刷新"}
        </button>
      </div>

      <WorkoutsPanel
        {...props.workoutsProps}
        onEditWorkout={(workoutId) => void handleEditWorkout(workoutId)}
        viewMode={workoutsViewMode}
      />

      <TrainingSessionComposer
        exerciseLibraryProps={props.exercisePickerProps}
        initialDraft={initialDraft}
        isOpen={editingWorkoutId !== null}
        mode="edit_existing"
        onCancel={closeEditor}
        onCreated={handleWorkoutEdited}
        token={props.token}
      />
    </section>
  );

  async function handleEditWorkout(workoutId: string): Promise<void> {
    if (!props.token) {
      return;
    }

    const detail =
      props.workoutsProps.selectedWorkoutId === workoutId &&
      props.workoutsProps.selectedWorkout
        ? props.workoutsProps.selectedWorkout
        : await getWorkoutDetail(props.token, workoutId);

    setInitialDraft(
      mapWorkoutToSessionInitialDraft(
        detail,
        props.exercisePickerProps.exercises,
      ),
    );
    setEditingWorkoutId(workoutId);
  }

  async function handleWorkoutEdited(): Promise<void> {
    if (!editingWorkoutId) {
      closeEditor();
      return;
    }

    if (props.workoutsProps.onWorkoutEdited) {
      await props.workoutsProps.onWorkoutEdited();
    } else {
      await props.workoutsProps.onRefresh();
    }
    await props.workoutsProps.onSelectWorkout(editingWorkoutId);
    closeEditor();
  }

  function closeEditor(): void {
    setEditingWorkoutId(null);
    setInitialDraft(null);
  }
}

const viewStyle: React.CSSProperties = {
  display: "grid",
  gap: 16,
};

const actionsStyle: React.CSSProperties = {
  display: "flex",
  gap: 6,
  justifyContent: "flex-end",
};

function miniButtonStyle(
  theme: ReturnType<typeof useTheme>["theme"],
  isAccent: boolean,
): React.CSSProperties {
  return {
    background: theme.colors.sunk,
    border: `1px solid ${theme.colors.line}`,
    borderRadius: 10,
    color: isAccent ? theme.colors.primary : theme.colors.ink2,
    cursor: "pointer",
    fontSize: 12,
    fontWeight: 700,
    padding: "8px 11px",
    whiteSpace: "nowrap",
  };
}
