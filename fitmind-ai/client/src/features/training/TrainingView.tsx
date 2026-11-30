import { useMemo, useState } from "react";

import type { WorkoutSummaryDto } from "../../../../shared/src/training";
import type { PlannedWorkoutExercise } from "../assistant/planned-workout-api";
import type { UseCurrentPlanResult } from "../assistant/use-current-plan";
import type { ExercisePickerProps } from "./ExercisePicker";
import type { TrainingSessionInitialDraft } from "./training-session-draft";

import { ActionSheet } from "../../components/ActionSheet";
import { Card } from "../../components/Card";
import { ErrorState } from "../../components/ErrorState";
import { getExerciseDisplayName } from "./exercise-display";
import { TodayMainCard } from "./TodayMainCard";
import { TodayRecentList } from "./TodayRecentList";
import { TodaySkeleton } from "./TodaySkeleton";
import { TodayWeekCard } from "./TodayWeekCard";
import {
  buildDoneSummary,
  buildRecentWorkouts,
  buildStartPreview,
  buildTodayStatus,
  buildWeek,
  getPlanStartExercises,
} from "./today-model";
import { TrainingPlanCard } from "./TrainingPlanCard";
import { TrainingSessionComposer } from "./TrainingSessionComposer";
import { SKELETON_DELAY_MS, useDelayedFlag } from "./use-delayed-flag";
import { useWorkoutDetail } from "./use-workout-detail";
import { WorkoutIntakePanel } from "./WorkoutIntakePanel";
import { mapWorkoutIntakeDraftToSessionInitialDraft } from "./workout-intake-to-session-draft";
import { mapWorkoutToNewSessionDraft } from "./workout-to-session-draft";

export interface TrainingViewProps {
  currentPlan: UseCurrentPlanResult;
  exercisePickerProps: ExercisePickerProps;
  isLoadingWorkouts: boolean;
  listError: string | null;
  onOpenAssistant: () => void;
  /** Switches to the 记录 page. */
  onOpenHistory: () => void;
  /** Opens one workout's detail (on the 记录 page). */
  onOpenWorkout: (workoutId: string) => void;
  onRefreshWorkouts: () => Promise<void>;
  onWorkoutCreated?: (() => Promise<void>) | undefined;
  token: string | null;
  /** Loaded workout summaries, newest first. */
  workouts: WorkoutSummaryDto[];
}

type ComposerMode = "create_active" | "create_from_intake";

/**
 * 今天 (docs/UI_SPEC.md 4.1): the suggestion, this week, recent sessions, and
 * the three ways to start recording. Everything shown is computed from the
 * loaded workouts and plan by today-model.
 *
 * @param props - Loaded data, navigation handlers and the exercise library
 * @returns The 今天 page body
 */
export function TrainingView(props: TrainingViewProps) {
  const [isComposerOpen, setIsComposerOpen] = useState(false);
  const [intakeEntryMode, setIntakeEntryMode] = useState<
    "text" | "voice" | null
  >(null);
  const [composerMode, setComposerMode] =
    useState<ComposerMode>("create_active");
  const [pendingInitialDraft, setPendingInitialDraft] =
    useState<TrainingSessionInitialDraft | null>(null);
  const [pendingPlanExercises, setPendingPlanExercises] = useState<
    PlannedWorkoutExercise[] | null
  >(null);
  const exercises = props.exercisePickerProps.exercises;
  const exerciseNames = useMemo(
    () =>
      new Map(
        exercises.map((exercise) => [
          exercise.id,
          getExerciseDisplayName(exercise),
        ]),
      ),
    [exercises],
  );
  const now = new Date();
  const todayInput = {
    now,
    plan: props.currentPlan.plan,
    workouts: props.workouts,
  };
  const status = buildTodayStatus(todayInput);
  const source =
    status.status === "suggestion" ? status.suggestion.source : null;
  const detailId =
    source?.kind === "history"
      ? source.workoutId
      : status.status === "done"
        ? status.workout.id
        : null;
  const detail = useWorkoutDetail(props.token, detailId);
  const preview =
    status.status === "suggestion"
      ? buildStartPreview(source, detail, exerciseNames)
      : null;
  const week = buildWeek(todayInput);
  const isLoading = props.isLoadingWorkouts && props.workouts.length === 0;
  const hasError = props.listError !== null && props.workouts.length === 0;
  // A first load (or a retry) that is back within 300ms draws no skeleton;
  // until then the page stays empty rather than passing for a new user.
  const showSkeleton = useDelayedFlag(isLoading, SKELETON_DELAY_MS);

  return (
    <section style={{ display: "grid", gap: 16 }}>
      {isLoading ? (
        showSkeleton ? (
          <TodaySkeleton />
        ) : null
      ) : hasError ? (
        <Card padding={20} raised>
          <ErrorState onRetry={() => void props.onRefreshWorkouts()} />
        </Card>
      ) : (
        <>
          <TodayMainCard
            doneSummary={
              status.status === "done"
                ? buildDoneSummary(status.workout, detail)
                : ""
            }
            onRestart={() => openComposer("create_active", null)}
            onStart={startFromSuggestion}
            onText={() => setIntakeEntryMode("text")}
            onViewDone={() => {
              if (status.status === "done") {
                props.onOpenWorkout(status.workout.id);
              }
            }}
            onVoice={() => setIntakeEntryMode("voice")}
            preview={preview}
            status={status}
          />
          <TodayWeekCard week={week}>
            <TrainingPlanCard
              currentPlan={props.currentPlan}
              onOpenAssistant={props.onOpenAssistant}
            />
          </TodayWeekCard>
          <TodayRecentList
            onAll={props.onOpenHistory}
            onOpen={props.onOpenWorkout}
            rows={buildRecentWorkouts(props.workouts, now)}
          />
        </>
      )}

      <ActionSheet
        description={
          intakeEntryMode === "text"
            ? "粘贴或输入包含动作、重量、次数和组数的训练笔记，识别后先确认再生成训练记录。"
            : "说出动作、重量、次数和组数，识别后先确认文字，再生成训练记录。"
        }
        onClose={() => setIntakeEntryMode(null)}
        open={intakeEntryMode !== null}
        title={intakeEntryMode === "text" ? "文本录入训练" : "语音记录训练"}
      >
        <WorkoutIntakePanel
          entryMode={intakeEntryMode ?? "voice"}
          exerciseLibraryProps={props.exercisePickerProps}
          onCancel={() => setIntakeEntryMode(null)}
          onSwitchToText={() => setIntakeEntryMode("text")}
          onDraftParsed={(draft) => {
            openComposer(
              "create_from_intake",
              mapWorkoutIntakeDraftToSessionInitialDraft(draft, exercises),
            );
            setIntakeEntryMode(null);
          }}
          token={props.token}
        />
      </ActionSheet>

      <TrainingSessionComposer
        exerciseLibraryProps={props.exercisePickerProps}
        initialDraft={pendingInitialDraft}
        isOpen={isComposerOpen}
        mode={composerMode}
        onCancel={closeComposer}
        onCreated={props.onWorkoutCreated}
        onViewWorkout={props.onOpenWorkout}
        planExercises={pendingPlanExercises}
        token={props.token}
        workouts={props.listError ? null : props.workouts}
      />
    </section>
  );

  /**
   * 开始训练: when the preview came from a past session, the new session opens
   * with that session's exercises, sets, weights and reps, none ticked. It is
   * a new record; the past session is never edited.
   */
  function startFromSuggestion(): void {
    if (source?.kind === "plan") {
      openComposer(
        "create_active",
        null,
        getPlanStartExercises(props.currentPlan.plan, new Date()),
      );
      return;
    }

    const copyFrom =
      preview && source?.kind === "history" && detail?.id === source.workoutId
        ? detail
        : null;

    openComposer(
      "create_active",
      copyFrom
        ? mapWorkoutToNewSessionDraft(copyFrom, exercises, new Date())
        : null,
    );
  }

  function openComposer(
    mode: ComposerMode,
    draft: TrainingSessionInitialDraft | null,
    planExercises: PlannedWorkoutExercise[] | null = null,
  ): void {
    setComposerMode(mode);
    setPendingInitialDraft(draft);
    setPendingPlanExercises(planExercises);
    setIsComposerOpen(true);
  }

  function closeComposer(): void {
    setIsComposerOpen(false);
    setPendingInitialDraft(null);
    setPendingPlanExercises(null);
    setComposerMode("create_active");
  }
}
