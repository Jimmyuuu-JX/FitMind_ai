import { useState } from "react";

import type { ExercisePickerProps } from "./ExercisePicker";
import type { TrainingSessionInitialDraft } from "./training-session-draft";
import type { WorkoutsPanelProps } from "./WorkoutsPanel";

import { TrainingSessionComposer } from "./TrainingSessionComposer";
import { WorkoutsPanel } from "./WorkoutsPanel";
import { getWorkoutDetail } from "./workout-api";
import { mapWorkoutToSessionInitialDraft } from "./workout-to-session-draft";

export interface HistoryViewProps {
  exercisePickerProps: ExercisePickerProps;
  token: string | null;
  workoutsProps: Omit<WorkoutsPanelProps, "onEditWorkout">;
}

/**
 * 记录 tab: the month calendar with that month's workouts under it, plus
 * editing an existing workout from its detail page.
 */
export function HistoryView(props: HistoryViewProps) {
  const [editingWorkoutId, setEditingWorkoutId] = useState<string | null>(null);
  const [initialDraft, setInitialDraft] =
    useState<TrainingSessionInitialDraft | null>(null);

  return (
    <section data-testid="history-view" style={viewStyle}>
      <WorkoutsPanel
        {...props.workoutsProps}
        onEditWorkout={(workoutId) => void handleEditWorkout(workoutId)}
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
