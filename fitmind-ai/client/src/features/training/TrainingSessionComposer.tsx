import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";

import type { PlannedWorkoutExercise } from "../assistant/planned-workout-api";
import type {
  WorkoutDetailDto,
  WorkoutSummaryDto,
} from "../../../../shared/src/training";
import type { ExercisePickerProps } from "./ExercisePicker";
import { searchExercises, type DictionaryExercise } from "./dictionary-api";

import { ActionSheet } from "../../components/ActionSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { ErrorState } from "../../components/ErrorState";
import { Icon } from "../../components/Icon";
import { OfflineBar } from "../../components/OfflineBar";
import { Skeleton } from "../../components/Skeleton";
import { SlideUpPage } from "../../components/SlideUpPage";
import { StateNotice } from "../../components/StateNotice";
import { Stepper } from "../../components/Stepper";
import { useToast } from "../../components/ToastProvider";
import { usePrefersReducedMotion } from "../../components/motion";
import {
  DECIMAL_INPUT_PATTERN,
  INTEGER_INPUT_PATTERN,
} from "../../components/stepper-value";
import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";
import { createAnalysisRange } from "./analysis-range";
import { ExerciseLibraryScreen } from "./ExerciseLibraryScreen";
import {
  ExerciseProgressSheet,
  type ExerciseProgressSheetExercise,
} from "./ExerciseProgressSheet";
import {
  TrainingSessionHeader,
  TrainingSessionMinimizedPill,
} from "./TrainingSessionChrome";
import { TrainingSessionEmptyState } from "./TrainingSessionEmptyState";
import { TrainingSessionExerciseCard } from "./TrainingSessionExerciseCard";
import { SessionIcon } from "./TrainingSessionIcons";
import { TrainingSessionNotesPage } from "./TrainingSessionNotesPage";
import { TrainingSessionRestBar } from "./TrainingSessionRestTimer";
import { TrainingSessionReveal } from "./TrainingSessionReveal";
import {
  AbandonConfirmSheet,
  ExerciseMenuSheet,
  SessionMenuSheet,
  SetMenuSheet,
} from "./TrainingSessionSheets";
import { TrainingSessionTimeEditor } from "./TrainingSessionTimeEditor";
import {
  createDraftExercise,
  getCompletedValidSetCount,
  getDraftExerciseId,
  getExerciseLoadType,
  isDraftSetValid,
  type DraftExercise,
  type DraftSet,
  type TrainingSessionInitialDraft,
} from "./training-session-draft";
import {
  followSetValue,
  locateDraftSet,
  moveDraftExercise,
  removeDraftExercise,
  restoreDraftExercise,
  restoreDraftSet,
  type SetValueField,
} from "./training-session-edits";
import {
  createPreviousSetsLoader,
  type PreviousSetsLoader,
} from "./training-session-history";
import { buildPlanDraft } from "./training-session-plan";
import {
  buildDraftSetsFromPrevious,
  buildPlanDraftSets,
  replaceUntouchedSets,
  type PlanPrefillShape,
  type PreviousSet,
} from "./training-session-prefill";
import {
  formatSessionClock,
  getSessionProgress,
  hasEnteredSessionData,
} from "./training-session-progress";
import {
  adjustRest,
  findNextSet,
  getRestRemaining,
  startRest,
  type RestState,
} from "./training-session-rest";
import {
  addDraftSet,
  copyDraftSet,
  deleteDraftSet,
  toggleDraftSetCompleted,
  updateDraftSet,
} from "./training-session-set-state";
import { formatTrainingTimeSummary } from "./training-time";
import { SKELETON_DELAY_MS, useDelayedFlag } from "./use-delayed-flag";
import {
  getExerciseCategoryLabel as getDisplayExerciseCategoryLabel,
  getExerciseDisplayName,
} from "./exercise-display";
import { WorkoutIntakePanel } from "./WorkoutIntakePanel";
import type { WorkoutIntakeDraft } from "./workout-intake-api";
import {
  appendIntakeExercisesToDraft,
  mapWorkoutIntakeDraftToSessionInitialDraft,
} from "./workout-intake-to-session-draft";
import {
  executeTrainingSessionSave,
  getSaveFailureMessage,
  isRetryableSaveFailure,
  NOT_SIGNED_IN_MESSAGE,
  NOTHING_TICKED_NOTICE,
  NOTHING_TO_SAVE_MESSAGE,
  prepareTrainingSessionSave,
  type TrainingSessionSaveResult,
} from "./training-session-save";
import { TrainingSessionSummary } from "./TrainingSessionSummary";
import { loadNewRecords } from "./finish-summary-load";
import {
  buildFinishStats,
  buildHeadline,
  buildRecordInputs,
  buildUntickedNote,
  collectSavedMuscleCodes,
  formatFinishDuration,
  formatFinishVolume,
  type FinishStats,
  type NewRecord,
} from "./finish-summary-model";
import {
  attachSavedSetIds,
  buildContinuedDraft,
  collectStoredSetIds,
  syncStoredSetIds,
} from "./training-session-resume";

export interface TrainingSessionComposerProps {
  exerciseLibraryProps: ExercisePickerProps;
  initialDraft?: TrainingSessionInitialDraft | null | undefined;
  isOpen: boolean;
  mode?: "create_active" | "create_from_intake" | "edit_existing" | undefined;
  onCancel: () => void;
  onCreated?: (() => Promise<void>) | undefined;
  /** 查看这次训练 on the summary: opens that workout's detail. */
  onViewWorkout?: ((workoutId: string) => void) | undefined;
  /**
   * 「按计划练」: the plan exercises a live session starts with, in plan order.
   * Ignored when an initial draft is given.
   */
  planExercises?: readonly PlannedWorkoutExercise[] | null | undefined;
  token: string | null;
  /**
   * Loaded workout summaries, for the line under 「练完了」. Null when the list
   * could not be loaded.
   */
  workouts?: readonly WorkoutSummaryDto[] | null | undefined;
}

/** What the summary shows, fixed at the moment of saving. */
interface SavedSummary {
  muscleCodes: string[];
  records: NewRecord[];
  savedAt: Date;
  stats: FinishStats;
  workout: WorkoutDetailDto;
}

interface MenuTarget {
  exerciseId: string;
  open: boolean;
}

interface SetTarget {
  exerciseId: string;
  open: boolean;
  setId: string;
}

interface StepperTarget extends SetTarget {
  field: SetValueField;
}

/**
 * 训练中 (docs/UI_SPEC.md 4.2): the page used to log a live workout, to finish
 * an imported one and to edit a past one. It slides up over the app and owns
 * the draft; the cards, rows, stepper, rest bar and menus only render it.
 *
 * @param props - Mode, initial draft and lifecycle callbacks
 * @returns Session page and its overlays
 */
export function TrainingSessionComposer(props: TrainingSessionComposerProps) {
  const { theme } = useTheme();
  const { dismissToast, setBottomOffset, showToast } = useToast();
  const reducedMotion = usePrefersReducedMotion();
  const [draftExercises, setDraftExercises] = useState<DraftExercise[]>([]);
  const [duplicateNotice, setDuplicateNotice] = useState<string | null>(null);
  const [appendNotice, setAppendNotice] = useState<string | null>(null);
  const [planNotice, setPlanNotice] = useState<string | null>(null);
  /**
   * 「按计划练」 waits for the full library before laying out the plan;
   * `failed` when it could not be fetched and the plan could not be laid out.
   */
  const [planLoad, setPlanLoad] = useState<"idle" | "loading" | "failed">(
    "idle",
  );
  const [draftDurationMin, setDraftDurationMin] = useState<number | null>(null);
  const [draftEndedAt, setDraftEndedAt] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState("");
  const [draftPerformedAt, setDraftPerformedAt] = useState<string | null>(null);
  const [draftStartedAt, setDraftStartedAt] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(0);
  const [historyExercise, setHistoryExercise] =
    useState<ExerciseProgressSheetExercise | null>(null);
  const [isLibraryOpen, setIsLibraryOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [isNotesOpen, setIsNotesOpen] = useState(false);
  /**
   * Set once an edit of a past workout was saved, so a slow close can't save
   * twice.
   */
  const [isSaved, setIsSaved] = useState(false);
  /**
   * The workout 完成 stored, as the server returned it. While set, the next
   * 完成 updates it (继续练) instead of creating a second one.
   */
  const [savedWorkout, setSavedWorkout] = useState<WorkoutDetailDto | null>(
    null,
  );
  const [summary, setSummary] = useState<SavedSummary | null>(null);
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isTimeEditorOpen, setIsTimeEditorOpen] = useState(false);
  const [isVoiceSheetOpen, setIsVoiceSheetOpen] = useState(false);
  // The add-by-voice drawer turns to typing after 改用打字; it opens on voice.
  const [appendEntryMode, setAppendEntryMode] = useState<"text" | "voice">(
    "voice",
  );
  const [isSessionMenuOpen, setIsSessionMenuOpen] = useState(false);
  const [isAbandonConfirmOpen, setIsAbandonConfirmOpen] = useState(false);
  /** Any change the lifter made since the page opened. */
  const [isTouched, setIsTouched] = useState(false);
  const [exerciseMenu, setExerciseMenu] = useState<MenuTarget | null>(null);
  const [setMenu, setSetMenu] = useState<SetTarget | null>(null);
  const [stepper, setStepper] = useState<StepperTarget | null>(null);
  const [rest, setRest] = useState<RestState | null>(null);
  const [previousByExerciseId, setPreviousByExerciseId] = useState<
    Record<string, PreviousSet[]>
  >({});
  const [pendingScrollExerciseId, setPendingScrollExerciseId] = useState<
    string | null
  >(null);
  const [replacingDraftExerciseId, setReplacingDraftExerciseId] = useState<
    string | null
  >(null);
  const mode = props.mode ?? "create_active";
  const isActiveSession = mode === "create_active";
  const historyRange = useMemo(() => createAnalysisRange("all"), []);
  const showPlanSkeleton = useDelayedFlag(
    planLoad === "loading",
    SKELETON_DELAY_MS,
  );
  const loaderRef = useRef<PreviousSetsLoader | null>(null);
  /** Bumped on every opening, so history from an earlier visit is dropped. */
  const visitRef = useRef(0);
  const requestedRef = useRef(new Set<string>());
  /** The toast this page raised last (撤销, or 继续练 after saving). */
  const undoToastRef = useRef<number | null>(null);
  /** Always the latest 完成, for a toast's 「再试一次」 that outlives a render. */
  const completeRef = useRef<() => Promise<void>>(async () => undefined);
  /** Rest bar plus bottom bar; undo toasts float just above it. */
  const footerRef = useRef<HTMLDivElement | null>(null);
  const latestRef = useRef({
    exercises: props.exerciseLibraryProps.exercises,
    mode,
    token: props.token,
  });

  useEffect(() => {
    latestRef.current = {
      exercises: props.exerciseLibraryProps.exercises,
      mode,
      token: props.token,
    };
  });

  useEffect(() => {
    completeRef.current = handleComplete;
  });

  const startPlanLoad = useEffectEvent(
    (planExercises: readonly PlannedWorkoutExercise[]) =>
      loadPlanExercises(planExercises),
  );

  // Start every visit from a clean (or the supplied) draft. Resetting on open
  // rather than on close keeps the content on screen while the page slides
  // away.
  useEffect(() => {
    if (!props.isOpen) {
      return;
    }

    const { mode: openMode, token } = latestRef.current;
    const initial = props.initialDraft ?? null;
    const now = new Date();
    const isLive = openMode === "create_active";

    visitRef.current += 1;
    requestedRef.current = new Set();
    loaderRef.current = token
      ? createPreviousSetsLoader(token, {
          before: isLive ? null : (initial?.performedAt ?? null),
          excludeWorkoutId: initial?.workoutId ?? null,
          today: now,
        })
      : null;
    resetComposerState();
    setNowMs(now.getTime());

    if (initial) {
      setDraftExercises(initial.exercises);
      setDraftDurationMin(initial.durationMin);
      setDraftEndedAt(initial.endedAt ?? null);
      setDraftNote(initial.note ?? "");
      setDraftPerformedAt(initial.performedAt);
      setDraftStartedAt(initial.startedAt ?? null);
    }

    if (!isLive) {
      return;
    }

    // A live session's clock runs from the moment the page opens.
    setDraftStartedAt(initial?.startedAt ?? now.toISOString());

    if (!initial && props.planExercises && props.planExercises.length > 0) {
      startPlanLoad(props.planExercises);
    }
    // The open effect reads the latest library, mode and token through
    // `latestRef`; it must not re-run (and wipe the draft) when they change.
  }, [props.initialDraft, props.isOpen, props.planExercises]);

  // An undo belongs to this visit: once the page closes there is nothing
  // left for it to put back.
  useEffect(() => {
    if (props.isOpen) {
      return;
    }

    const id = undoToastRef.current;

    undoToastRef.current = null;

    if (id !== null) {
      dismissToast(id);
    }
  }, [dismissToast, props.isOpen]);

  // The live clock keeps running while the page is minimized.
  useEffect(() => {
    if (!props.isOpen || !isActiveSession) {
      return;
    }

    const timerId = window.setInterval(() => setNowMs(Date.now()), 1000);

    return () => window.clearInterval(timerId);
  }, [isActiveSession, props.isOpen]);

  // 「上次」 for every exercise in the draft, each asked for once per visit.
  useEffect(() => {
    const loader = loaderRef.current;

    if (!props.isOpen || !loader) {
      return;
    }

    const visit = visitRef.current;

    for (const draftExercise of draftExercises) {
      const exerciseId = draftExercise.exerciseId;

      if (
        draftExercise.matchStatus !== "matched" ||
        !exerciseId ||
        requestedRef.current.has(exerciseId)
      ) {
        continue;
      }

      requestedRef.current.add(exerciseId);
      void loader(exerciseId).then((previous) => {
        if (visit === visitRef.current) {
          setPreviousByExerciseId((currentValue) => ({
            ...currentValue,
            [exerciseId]: previous,
          }));
        }
      });
    }
  }, [draftExercises, props.isOpen]);

  // While the page covers the tab bar, toasts float just above its own
  // bottom bar (rest bar included), following it as it grows and shrinks.
  useEffect(() => {
    const footer = footerRef.current;

    if (!props.isOpen || isMinimized || !footer) {
      return;
    }

    const report = () =>
      setBottomOffset(footer.getBoundingClientRect().height + 12);
    const observer = new ResizeObserver(report);

    report();
    observer.observe(footer);

    return () => {
      observer.disconnect();
      setBottomOffset(null);
    };
  }, [isMinimized, props.isOpen, setBottomOffset]);

  useEffect(() => {
    if (!pendingScrollExerciseId) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      document
        .getElementById(`training-session-exercise-${pendingScrollExerciseId}`)
        ?.scrollIntoView({
          behavior: reducedMotion ? "auto" : "smooth",
          block: "nearest",
        });
      setPendingScrollExerciseId(null);
    });

    return () => window.cancelAnimationFrame(frame);
  }, [pendingScrollExerciseId, reducedMotion]);

  const completedValidSetCount = getCompletedValidSetCount(draftExercises);
  const progress = getSessionProgress(draftExercises);
  const sessionStartMs = draftStartedAt ? Date.parse(draftStartedAt) : NaN;
  const elapsedSeconds = isActiveSession
    ? Number.isNaN(sessionStartMs)
      ? 0
      : Math.max(0, Math.floor((nowMs - sessionStartMs) / 1000))
    : (draftDurationMin ?? 0) * 60;
  const clock = formatSessionClock(elapsedSeconds);
  const timeSummary = formatTrainingTimeSummary({
    durationMin: draftDurationMin,
    endedAt: draftEndedAt,
    performedAt: draftPerformedAt,
    startedAt: draftStartedAt,
  });
  const currentExercise = draftExercises.find((draftExercise) =>
    draftExercise.sets.some((setDraft) => !setDraft.completed),
  );
  const title =
    mode === "edit_existing" ? "编辑训练" : (currentExercise?.name ?? "训练中");
  const durationText =
    draftDurationMin === null ? "未记录时长" : `${draftDurationMin} 分钟`;
  const hasUnsavedData = hasEnteredSessionData({
    completedSetCount: completedValidSetCount,
    exerciseCount: draftExercises.length,
    isEditingSaved: mode === "edit_existing",
    isImport: props.initialDraft?.source === "intake",
    isNoteChanged: draftNote.trim() !== (props.initialDraft?.note ?? "").trim(),
    isTouched,
  });
  const abandonLabel = mode === "edit_existing" ? "放弃修改" : "放弃这次训练";
  const menuExerciseIndex = exerciseMenu
    ? draftExercises.findIndex((item) => item.id === exerciseMenu.exerciseId)
    : -1;
  const menuExercise = draftExercises[menuExerciseIndex] ?? null;
  const setMenuExercise = setMenu
    ? (draftExercises.find((item) => item.id === setMenu.exerciseId) ?? null)
    : null;
  const setMenuIndex =
    setMenu && setMenuExercise
      ? setMenuExercise.sets.findIndex((item) => item.id === setMenu.setId)
      : -1;
  const setMenuSet = setMenuExercise?.sets[setMenuIndex] ?? null;
  const stepperExercise = stepper
    ? (draftExercises.find((item) => item.id === stepper.exerciseId) ?? null)
    : null;
  const stepperIndex =
    stepper && stepperExercise
      ? stepperExercise.sets.findIndex((item) => item.id === stepper.setId)
      : -1;
  const stepperSet = stepperExercise?.sets[stepperIndex] ?? null;
  const isWeightStepper = stepper?.field !== "reps";
  const summaryView = summary
    ? {
        headline: buildHeadline({
          now: summary.savedAt,
          records: summary.records,
          workout: {
            id: summary.workout.id,
            muscleCodes: summary.muscleCodes,
            notes: summary.workout.notes,
            performedAt: summary.workout.performed_at,
          },
          workouts: props.workouts ?? null,
        }),
        stats: [
          {
            label: "时长",
            ...formatFinishDuration(summary.stats.durationMinutes),
          },
          { label: "组数", unit: "组", value: String(summary.stats.sets) },
          {
            label: "总重量",
            unit: "kg",
            value: formatFinishVolume(summary.stats.volumeKg),
          },
        ],
        untickedNote: buildUntickedNote(summary.stats.untickedSets),
      }
    : null;

  return (
    <>
      <SlideUpPage
        ariaLabel="训练记录"
        footer={
          <>
            <div ref={footerRef}>
              <TrainingSessionRestBar
                next={
                  rest ? findNextSet(draftExercises, rest.sourceSetId) : null
                }
                onAdjust={(delta) => {
                  const now = Date.now();

                  setNowMs(now);
                  setRest((currentValue) =>
                    currentValue
                      ? adjustRest(currentValue, delta, now)
                      : currentValue,
                  );
                }}
                onDismiss={() => setRest(null)}
                remainingSeconds={rest ? getRestRemaining(rest, nowMs) : 0}
                rest={rest}
              />
              <div
                style={{
                  backgroundColor: theme.colors.bg,
                  borderTop: `1px solid ${theme.colors.line}`,
                  padding:
                    "12px 12px calc(12px + env(safe-area-inset-bottom, 0px))",
                }}
              >
                <Button
                  onClick={handleOpenLibrary}
                  size="lg"
                  style={{ width: "100%" }}
                  type="button"
                  variant="secondary"
                >
                  <Icon name="plus" size={20} />
                  加动作
                </Button>
              </div>
            </div>
            <ExerciseLibraryScreen
              isOpen={isLibraryOpen}
              mode={replacingDraftExerciseId ? "replace" : "add"}
              onClose={() => {
                setIsLibraryOpen(false);
                setReplacingDraftExerciseId(null);
              }}
              onSelectExercise={handleSelectExercise}
              token={props.token}
              {...props.exerciseLibraryProps}
            />
          </>
        }
        header={
          <>
            <TrainingSessionHeader
              canComplete={!isSaved}
              completedSets={progress.completedSets}
              isLiveClock={isActiveSession}
              isSubmitting={isSubmitting}
              onComplete={() => void handleComplete()}
              onOpenMenu={() => setIsSessionMenuOpen(true)}
              timeLabel={
                isActiveSession
                  ? `训练计时 ${clock}`
                  : `训练时长 ${durationText}`
              }
              timeText={isActiveSession ? clock : durationText}
              title={title}
              totalSets={progress.totalSets}
            />
            <OfflineBar message="没有网络。可以接着记，联网后再保存" />
          </>
        }
        onClose={handleEscape}
        open={props.isOpen && !isMinimized}
        variant="full"
      >
        <main style={bodyStyle}>
          {planNotice ? (
            <TrainingSessionReveal key={`plan-${planNotice}`} spacing={12}>
              <StateNotice description="" title={planNotice} tone="warning" />
            </TrainingSessionReveal>
          ) : null}

          {duplicateNotice ? (
            <TrainingSessionReveal
              key={`duplicate-${duplicateNotice}`}
              spacing={12}
            >
              <StateNotice
                description={duplicateNotice}
                title="动作已存在"
                tone="warning"
              />
            </TrainingSessionReveal>
          ) : null}

          {appendNotice ? (
            <TrainingSessionReveal key={`append-${appendNotice}`} spacing={12}>
              <StateNotice description={appendNotice} title="已追加动作" />
            </TrainingSessionReveal>
          ) : null}

          {planLoad === "failed" ? (
            <TrainingSessionReveal key="plan-failed" spacing={12}>
              <Card>
                <ErrorState
                  message="计划里的动作没加载出来。你的计划和训练记录都还在，再试一次就好。"
                  onRetry={() => {
                    if (props.planExercises) {
                      loadPlanExercises(props.planExercises);
                    }
                  }}
                />
              </Card>
            </TrainingSessionReveal>
          ) : null}

          {planLoad === "loading" ? (
            showPlanSkeleton ? (
              <PlanSkeleton count={props.planExercises?.length ?? 1} />
            ) : null
          ) : draftExercises.length === 0 ? (
            planLoad === "failed" ? null : (
              <TrainingSessionEmptyState />
            )
          ) : (
            <div>
              {draftExercises.map((draftExercise, index) => (
                <TrainingSessionReveal key={draftExercise.id} spacing={12}>
                  <TrainingSessionExerciseCard
                    draftExercise={draftExercise}
                    editing={
                      stepper?.open && stepper.exerciseId === draftExercise.id
                        ? { field: stepper.field, setId: stepper.setId }
                        : null
                    }
                    onAddSet={() => handleAddSet(draftExercise.id)}
                    onDeleteSet={(setId) =>
                      handleDeleteSet(draftExercise.id, setId)
                    }
                    onEditField={(setId, field) =>
                      setStepper({
                        exerciseId: draftExercise.id,
                        field,
                        open: true,
                        setId,
                      })
                    }
                    onOpenMenu={() =>
                      setExerciseMenu({
                        exerciseId: draftExercise.id,
                        open: true,
                      })
                    }
                    onOpenSetMenu={(setId) =>
                      setSetMenu({
                        exerciseId: draftExercise.id,
                        open: true,
                        setId,
                      })
                    }
                    onResolveCandidate={handleResolveCandidate}
                    onToggleSetCompleted={(setId) =>
                      handleToggleSetCompleted(draftExercise.id, setId)
                    }
                    order={index + 1}
                    previous={
                      draftExercise.exerciseId
                        ? previousByExerciseId[draftExercise.exerciseId]
                        : undefined
                    }
                  />
                </TrainingSessionReveal>
              ))}
            </div>
          )}

          {draftNote.trim() ? (
            <button
              onClick={() => setIsNotesOpen(true)}
              style={notePreviewStyle(theme)}
              type="button"
            >
              <span style={notePreviewHeadStyle(theme)}>
                <SessionIcon name="note" size={16} />
                训练备注
              </span>
              <span style={notePreviewTextStyle(theme)}>{draftNote}</span>
            </button>
          ) : null}
        </main>
      </SlideUpPage>

      {summary && summaryView ? (
        <TrainingSessionSummary
          headline={summaryView.headline}
          onDone={handleSummaryDone}
          onView={handleSummaryView}
          open={props.isOpen && isSummaryOpen}
          records={summary.records}
          stats={summaryView.stats}
          untickedNote={summaryView.untickedNote}
        />
      ) : null}

      <Stepper
        inputMode={isWeightStepper ? "decimal" : "numeric"}
        inputPattern={
          isWeightStepper ? DECIMAL_INPUT_PATTERN : INTEGER_INPUT_PATTERN
        }
        label={
          stepperExercise
            ? `${stepperExercise.name} · 第 ${stepperIndex + 1} 组`
            : ""
        }
        onChange={(value) => {
          if (stepper && stepperSet) {
            handleUpdateSet(
              stepper.exerciseId,
              stepper.setId,
              stepper.field,
              value,
            );
          }
        }}
        onDone={closeStepper}
        open={
          props.isOpen &&
          !isMinimized &&
          Boolean(stepper?.open) &&
          stepperSet !== null
        }
        quantity={isWeightStepper ? "重量" : "次数"}
        step={isWeightStepper ? 2.5 : 1}
        unit={isWeightStepper ? "kg" : "次"}
        value={stepperSet && stepper ? stepperSet[stepper.field] : ""}
      />

      <TrainingSessionMinimizedPill
        elapsedSeconds={elapsedSeconds}
        onRestore={() => setIsMinimized(false)}
        open={props.isOpen && isMinimized}
      />

      <TrainingSessionNotesPage
        note={draftNote}
        onClose={() => setIsNotesOpen(false)}
        onSave={(nextNote) => {
          if (nextNote !== draftNote) {
            setIsTouched(true);
          }
          setDraftNote(nextNote);
          setIsNotesOpen(false);
        }}
        open={props.isOpen && isNotesOpen}
      />

      <SessionMenuSheet
        abandonLabel={abandonLabel}
        canEditTime={!isActiveSession}
        canMinimize={isActiveSession}
        note={draftNote}
        onAbandon={handleAbandon}
        onClose={() => setIsSessionMenuOpen(false)}
        onEditTime={() => setIsTimeEditorOpen(true)}
        onMinimize={() => {
          setStepper(null);
          setIsMinimized(true);
        }}
        onNotes={() => setIsNotesOpen(true)}
        onVoice={() => {
          setDuplicateNotice(null);
          setAppendNotice(null);
          setAppendEntryMode("voice");
          setIsVoiceSheetOpen(true);
        }}
        open={props.isOpen && isSessionMenuOpen}
        timeSummary={timeSummary}
      />

      <ExerciseMenuSheet
        canMoveDown={
          menuExerciseIndex >= 0 &&
          menuExerciseIndex < draftExercises.length - 1
        }
        canMoveUp={menuExerciseIndex > 0}
        exerciseName={menuExercise?.name ?? ""}
        onClose={() =>
          setExerciseMenu((currentValue) =>
            currentValue ? { ...currentValue, open: false } : currentValue,
          )
        }
        onMoveDown={() => handleMoveExercise(menuExercise?.id, "down")}
        onMoveUp={() => handleMoveExercise(menuExercise?.id, "up")}
        onRemove={() => {
          if (menuExercise) {
            handleRemoveExercise(menuExercise.id);
          }
        }}
        onReplace={() => {
          if (menuExercise) {
            handleStartReplaceExercise(menuExercise.id);
          }
        }}
        onShowHistory={
          menuExercise ? getShowHistoryHandler(menuExercise) : undefined
        }
        open={
          props.isOpen && Boolean(exerciseMenu?.open) && menuExercise !== null
        }
      />

      <SetMenuSheet
        canDelete={(setMenuExercise?.sets.length ?? 0) > 1}
        onClose={closeSetMenu}
        onCopy={() => {
          if (setMenu) {
            handleCopySet(setMenu.exerciseId, setMenu.setId);
          }
        }}
        onDelete={() => {
          if (setMenu) {
            handleDeleteSet(setMenu.exerciseId, setMenu.setId);
          }
        }}
        onSetEffort={(effort) => {
          if (setMenu) {
            handleUpdateSet(
              setMenu.exerciseId,
              setMenu.setId,
              "effort",
              effort,
            );
          }
        }}
        onToggleWarmup={() => {
          if (setMenu && setMenuSet) {
            handleUpdateSet(
              setMenu.exerciseId,
              setMenu.setId,
              "isWarmup",
              !setMenuSet.isWarmup,
            );
          }
        }}
        open={props.isOpen && Boolean(setMenu?.open) && setMenuSet !== null}
        setDraft={setMenuSet}
        title={
          setMenuExercise
            ? `${setMenuExercise.name} · 第 ${setMenuIndex + 1} 组`
            : ""
        }
      />

      <AbandonConfirmSheet
        confirmLabel="放弃"
        description={
          mode === "edit_existing"
            ? "放弃后这次的修改不会保存"
            : savedWorkout
              ? "上次点完成时存好的会保留，之后记的不会保存"
              : "放弃后这次记的数据不会保存"
        }
        onClose={() => setIsAbandonConfirmOpen(false)}
        onConfirm={() => {
          setIsAbandonConfirmOpen(false);
          props.onCancel();
        }}
        open={props.isOpen && isAbandonConfirmOpen}
        title={mode === "edit_existing" ? "放弃这次修改？" : "放弃这次训练？"}
      />

      <ActionSheet
        description={
          appendEntryMode === "text"
            ? "写下动作、重量、次数和组数，确认后会追加到本次训练，不会覆盖已记录的动作。"
            : "说出动作、重量、次数和组数，确认后会追加到本次训练，不会覆盖已记录的动作。"
        }
        onClose={() => setIsVoiceSheetOpen(false)}
        open={props.isOpen && isVoiceSheetOpen}
        title={appendEntryMode === "text" ? "打字追加动作" : "语音追加动作"}
      >
        <WorkoutIntakePanel
          entryMode={appendEntryMode}
          exerciseLibraryProps={props.exerciseLibraryProps}
          onCancel={() => setIsVoiceSheetOpen(false)}
          onDraftParsed={handleAppendIntakeDraft}
          onSwitchToText={() => setAppendEntryMode("text")}
          token={props.token}
        />
      </ActionSheet>

      <TrainingSessionTimeEditor
        endedAt={draftEndedAt}
        onClose={() => setIsTimeEditorOpen(false)}
        onSave={(nextValue) => {
          setDraftStartedAt(nextValue.startedAt);
          setDraftEndedAt(nextValue.endedAt);
          setDraftDurationMin(nextValue.durationMin);
          if (nextValue.startedAt) {
            setDraftPerformedAt(nextValue.startedAt);
          }
          setIsTouched(true);
          setIsTimeEditorOpen(false);
        }}
        open={props.isOpen && isTimeEditorOpen}
        performedAt={draftPerformedAt}
        startedAt={draftStartedAt}
      />

      {props.isOpen ? (
        <ExerciseProgressSheet
          exercise={historyExercise}
          onClose={() => setHistoryExercise(null)}
          range={historyRange}
          rangeKey="all"
          refreshSignal={0}
          token={props.token}
        />
      ) : null}
    </>
  );

  function getShowHistoryHandler(
    draftExercise: DraftExercise,
  ): (() => void) | undefined {
    const exerciseId = draftExercise.exerciseId;

    if (
      !props.token ||
      !exerciseId ||
      draftExercise.matchStatus !== "matched"
    ) {
      return undefined;
    }

    return () =>
      setHistoryExercise({
        exercise_id: exerciseId,
        exercise_name: draftExercise.name,
      });
  }

  function handleEscape(): void {
    // Overlays on top of the page handle their own Escape; only the bare
    // page reacts, and only non-destructively (a live session minimizes).
    if (
      isSummaryOpen ||
      isLibraryOpen ||
      isNotesOpen ||
      isVoiceSheetOpen ||
      isTimeEditorOpen ||
      isSessionMenuOpen ||
      isAbandonConfirmOpen ||
      exerciseMenu?.open ||
      setMenu?.open ||
      historyExercise
    ) {
      return;
    }

    if (stepper?.open) {
      closeStepper();
      return;
    }

    if (isActiveSession) {
      setIsMinimized(true);
    }
  }

  /** 放弃这次训练: straight out when nothing was entered, else confirm. */
  function handleAbandon(): void {
    if (isSubmitting) {
      return;
    }

    if (hasUnsavedData) {
      setIsAbandonConfirmOpen(true);
      return;
    }

    props.onCancel();
  }

  /** Direct edits that can be taken back get a 「撤销」 toast. */
  function showUndo(message: string, onUndo: () => void): void {
    const visit = visitRef.current;

    undoToastRef.current = showToast(message, {
      actionLabel: "撤销",
      onAction: () => {
        if (visit === visitRef.current) {
          onUndo();
        }
      },
    });
  }

  function closeStepper(): void {
    setStepper((currentValue) =>
      currentValue ? { ...currentValue, open: false } : currentValue,
    );
  }

  function closeSetMenu(): void {
    setSetMenu((currentValue) =>
      currentValue ? { ...currentValue, open: false } : currentValue,
    );
  }

  function handleOpenLibrary(): void {
    setDuplicateNotice(null);
    setAppendNotice(null);
    setReplacingDraftExerciseId(null);
    setIsLibraryOpen(true);
  }

  function handleAppendIntakeDraft(draft: WorkoutIntakeDraft): void {
    const mapped = mapWorkoutIntakeDraftToSessionInitialDraft(
      draft,
      props.exerciseLibraryProps.exercises,
    );
    const result = appendIntakeExercisesToDraft(
      draftExercises,
      mapped.exercises,
    );
    const appendedCount = result.addedCount + result.mergedCount;

    setDraftExercises(result.next);
    setIsTouched(true);
    setAppendNotice(
      appendedCount > 0
        ? `已追加 ${appendedCount} 个动作到本次训练。`
        : "没有识别到可追加的动作。",
    );
    setIsVoiceSheetOpen(false);
  }

  /**
   * 「按计划练」: plan names are matched against the whole library, since the
   * picker's list holds only its last search. When the library cannot be
   * fetched, that list stands in if it holds every planned exercise (offline);
   * otherwise the page says the plan did not load and offers 再试一次, instead
   * of reporting planned exercises as missing from the library.
   */
  function loadPlanExercises(
    planExercises: readonly PlannedWorkoutExercise[],
  ): void {
    const visit = visitRef.current;

    setPlanLoad("loading");
    void searchExercises({})
      .then(
        (library) => ({ isFallback: false, library }),
        () => ({ isFallback: true, library: latestRef.current.exercises }),
      )
      .then(({ isFallback, library }) => {
        if (visit !== visitRef.current) {
          return;
        }

        const plan = buildPlanDraft(planExercises, library);

        if (isFallback && plan.missingCount > 0) {
          setPlanLoad("failed");
          return;
        }

        const planned = plan.entries.map((entry) => entry.draft);

        setPlanLoad("idle");
        // Keep anything added while the library was on its way.
        setDraftExercises((currentValue) => [
          ...planned,
          ...currentValue.filter(
            (item) =>
              !planned.some((draft) => draft.exerciseId === item.exerciseId),
          ),
        ]);
        setPlanNotice(
          plan.missingCount > 0
            ? `${plan.missingCount} 个计划动作没在动作库里找到`
            : null,
        );

        for (const entry of plan.entries) {
          prefillExercise(entry.draft, entry.plan);
        }
      });
  }

  /**
   * Fills a new exercise from its last session once that arrives, unless the
   * lifter already changed the exercise. No history leaves it as it is.
   */
  function prefillExercise(
    draftExercise: DraftExercise,
    plan: PlanPrefillShape | null,
  ): void {
    const loader = loaderRef.current;
    const exerciseId = draftExercise.exerciseId;
    const visit = visitRef.current;

    if (!loader || !exerciseId) {
      return;
    }

    void loader(exerciseId).then((previous) => {
      if (visit !== visitRef.current || previous.length === 0) {
        return;
      }

      const nextSets = plan
        ? buildPlanDraftSets(plan, previous)
        : buildDraftSetsFromPrevious(previous);

      setDraftExercises((currentValue) =>
        currentValue.some(
          (item) =>
            item.id === draftExercise.id && item.exerciseId === exerciseId,
        )
          ? replaceUntouchedSets(
              currentValue,
              draftExercise.id,
              draftExercise.sets,
              nextSets,
            )
          : currentValue,
      );
    });
  }

  function handleSelectExercise(exercise: DictionaryExercise): void {
    if (replacingDraftExerciseId) {
      const alreadyExists = draftExercises.some((item) => {
        return (
          item.id !== replacingDraftExerciseId &&
          item.exerciseId === exercise.id
        );
      });

      if (alreadyExists) {
        setDuplicateNotice("这个动作已经在本次训练中，不能替换为重复动作。");
      } else {
        setDuplicateNotice(null);
        setIsTouched(true);
        setDraftExercises((currentValue) =>
          currentValue.map((draftExercise) => {
            if (draftExercise.id !== replacingDraftExerciseId) {
              return draftExercise;
            }

            return {
              ...draftExercise,
              categoryLabel: getDisplayExerciseCategoryLabel(exercise),
              exercise,
              exerciseId: exercise.id,
              id: getDraftExerciseId(exercise.id),
              loadType: getExerciseLoadType(exercise),
              matchStatus: "matched",
              name: getExerciseDisplayName(exercise),
            };
          }),
        );
      }
    } else if (draftExercises.some((item) => item.exerciseId === exercise.id)) {
      setDuplicateNotice("这个动作已经在本次训练中");
    } else {
      const addedExercise: DraftExercise = {
        ...createDraftExercise(
          exercise,
          getDisplayExerciseCategoryLabel(exercise),
        ),
        sets: buildDraftSetsFromPrevious([]),
      };

      setDuplicateNotice(null);
      setIsTouched(true);
      setDraftExercises((currentValue) => [...currentValue, addedExercise]);
      setPendingScrollExerciseId(addedExercise.id);
      prefillExercise(addedExercise, null);
      showUndo(`已加入${addedExercise.name}`, () =>
        setDraftExercises(
          (currentValue) =>
            removeDraftExercise(currentValue, addedExercise.id).next,
        ),
      );
    }

    setIsLibraryOpen(false);
    setReplacingDraftExerciseId(null);
  }

  function handleStartReplaceExercise(exerciseId: string): void {
    setDuplicateNotice(null);
    setReplacingDraftExerciseId(exerciseId);
    setIsLibraryOpen(true);
  }

  function handleMoveExercise(
    exerciseId: string | undefined,
    direction: "up" | "down",
  ): void {
    if (!exerciseId) {
      return;
    }

    setIsTouched(true);
    setDraftExercises((currentValue) =>
      moveDraftExercise(currentValue, exerciseId, direction),
    );
  }

  /** 删掉这个动作: gone at once, 「撤销」 puts it back where it was. */
  function handleRemoveExercise(exerciseId: string): void {
    const { removed } = removeDraftExercise(draftExercises, exerciseId);

    if (!removed) {
      return;
    }

    setIsTouched(true);
    setDraftExercises(
      (currentValue) => removeDraftExercise(currentValue, exerciseId).next,
    );

    if (stepper?.exerciseId === exerciseId) {
      setStepper(null);
    }

    showUndo(`已删掉${removed.exercise.name}`, () =>
      setDraftExercises((currentValue) =>
        restoreDraftExercise(currentValue, removed),
      ),
    );
  }

  function handleAddSet(exerciseId: string): void {
    setIsTouched(true);
    setDraftExercises((currentValue) => addDraftSet(currentValue, exerciseId));
  }

  function handleCopySet(exerciseId: string, setId: string): void {
    setIsTouched(true);
    setDraftExercises((currentValue) =>
      copyDraftSet(currentValue, exerciseId, setId),
    );
  }

  /** Swipe 删除 / 删除这一组: gone at once, 「撤销」 puts it back as it was. */
  function handleDeleteSet(exerciseId: string, setId: string): void {
    const removed = locateDraftSet(draftExercises, exerciseId, setId);
    const owner = draftExercises.find((item) => item.id === exerciseId);

    if (!removed || !owner || owner.sets.length <= 1) {
      return;
    }

    setIsTouched(true);
    setDraftExercises((currentValue) =>
      deleteDraftSet(currentValue, exerciseId, setId),
    );

    if (stepper?.setId === setId) {
      setStepper(null);
    }

    showUndo(`已删除第 ${removed.index + 1} 组`, () =>
      setDraftExercises((currentValue) =>
        restoreDraftSet(currentValue, removed),
      ),
    );
  }

  /**
   * Updates one field of a set. A new weight or rep count also flows into
   * the later sets of the exercise that are not done yet.
   */
  function handleUpdateSet<TField extends keyof DraftSet>(
    exerciseId: string,
    setId: string,
    field: TField,
    value: DraftSet[TField],
  ): void {
    const followField: SetValueField | null = isSetValueField(field)
      ? field
      : null;
    const follow = (draft: DraftExercise[]) =>
      followField
        ? followSetValue(draft, exerciseId, setId, followField, String(value))
        : draft;

    setIsTouched(true);
    setDraftExercises((currentValue) =>
      follow(updateDraftSet(currentValue, exerciseId, setId, field, value)),
    );
  }

  /**
   * Ticks or un-ticks a set. In a live session a tick starts the rest
   * countdown; nothing is appended after the last set.
   */
  function handleToggleSetCompleted(exerciseId: string, setId: string): void {
    const exercise = draftExercises.find((item) => item.id === exerciseId);
    const setDraft = exercise?.sets.find((item) => item.id === setId);
    const willComplete = Boolean(
      exercise &&
      setDraft &&
      !setDraft.completed &&
      isDraftSetValid(setDraft, exercise),
    );

    setIsTouched(true);
    setDraftExercises((currentValue) =>
      toggleDraftSetCompleted(currentValue, exerciseId, setId),
    );

    // Ticking the set being adjusted ends its adjusting.
    if (willComplete && stepper?.open && stepper.setId === setId) {
      closeStepper();
    }

    if (!isActiveSession) {
      return;
    }

    if (willComplete) {
      const now = Date.now();

      setNowMs(now);
      setRest(startRest(setId, now));
    } else if (rest?.sourceSetId === setId) {
      setRest(null);
    }
  }

  /**
   * 完成 (docs/UI_SPEC.md 4.2.5): saves at once. A new workout goes to the
   * summary; an edited past workout just closes. After 继续练 the same
   * workout is updated as an edit, never created a second time.
   */
  async function handleComplete(): Promise<void> {
    if (isSubmitting) {
      return;
    }

    if (completedValidSetCount === 0) {
      showToast(NOTHING_TICKED_NOTICE);
      return;
    }

    if (!props.token) {
      showToast(NOT_SIGNED_IN_MESSAGE);
      return;
    }

    const token = props.token;
    // What this page last stored, or the past workout being edited: the next
    // save edits it instead of creating another.
    const base =
      savedWorkout ??
      (mode === "edit_existing"
        ? (props.initialDraft?.originalWorkout ?? null)
        : null);
    const now = new Date();
    // After 继续练 the clock kept running, so the workout now ends here.
    const isLiveResume = isActiveSession && base !== null;
    const savePlan = prepareTrainingSessionSave({
      draftDurationMin: isLiveResume
        ? Math.floor(elapsedSeconds / 60) || null
        : draftDurationMin,
      draftEndedAt: isLiveResume ? now.toISOString() : draftEndedAt,
      draftExercises,
      draftNote,
      draftPerformedAt,
      draftStartedAt,
      elapsedSeconds,
      initialDraft: base
        ? buildContinuedDraft(base, draftExercises)
        : props.initialDraft,
      mode: base ? "edit_existing" : mode,
      now,
    });

    if (!savePlan) {
      showToast(NOTHING_TO_SAVE_MESSAGE);
      return;
    }

    const visit = visitRef.current;
    const isThisVisit = () => visit === visitRef.current;
    const savedDraft = draftExercises;

    setDuplicateNotice(null);
    setIsSubmitting(true);

    try {
      let result: TrainingSessionSaveResult;

      try {
        result = await executeTrainingSessionSave(
          token,
          savePlan,
          undefined,
          (progress) => {
            if (!isThisVisit()) {
              return;
            }

            // Every write that went through moves the starting point on, so
            // a retry after a failure sends only what is still missing.
            setSavedWorkout(progress.workout);
            setDraftExercises((currentValue) =>
              syncStoredSetIds(
                currentValue,
                progress.workout,
                progress.addedSetIds,
              ),
            );
          },
        );
      } catch (error) {
        if (!isThisVisit()) {
          return;
        }

        // The draft stays exactly as it is; a failed save clears nothing.
        // Like an undo, the retry belongs to this page and closes with it.
        undoToastRef.current = showToast(
          getSaveFailureMessage(error, !navigator.onLine),
          isRetryableSaveFailure(error)
            ? {
                actionLabel: "再试一次",
                onAction: () => {
                  if (isThisVisit()) {
                    void completeRef.current();
                  }
                },
              }
            : undefined,
        );
        return;
      }

      if (!isThisVisit()) {
        return;
      }

      if (mode === "edit_existing") {
        // An edited past workout closes without a summary.
        setIsSaved(true);

        try {
          await props.onCreated?.();
        } catch {
          // The save went through; the list catches up on its next refresh.
        }

        if (result.kind === "edited" && result.hasWrites) {
          showToast("已保存修改");
        }

        props.onCancel();
        return;
      }

      const { workout } = result;
      // Link the draft to what was stored before anything else can change:
      // the next 完成 edits these sets.
      const addedSetIds =
        result.kind === "created"
          ? collectStoredSetIds(attachSavedSetIds(savedDraft, workout))
          : result.addedSetIds;

      setSavedWorkout(workout);
      setDraftExercises((currentValue) =>
        syncStoredSetIds(currentValue, workout, addedSetIds),
      );
      setDraftStartedAt(workout.started_at);
      setDraftEndedAt(workout.ended_at);
      setDraftDurationMin(workout.duration_minutes);
      setDraftPerformedAt(workout.performed_at);
      setStepper(null);
      setRest(null);

      // Neither the records nor the list refresh is part of the save: when one
      // fails, only that part is missing from the summary.
      const [records] = await Promise.all([
        loadNewRecords(token, buildRecordInputs(savedDraft), workout.id),
        props.onCreated?.().catch(() => undefined),
      ]);

      if (!isThisVisit()) {
        return;
      }

      setSummary({
        muscleCodes: collectSavedMuscleCodes(savedDraft),
        records,
        savedAt: new Date(),
        stats: buildFinishStats(savedDraft, workout, elapsedSeconds),
        workout,
      });
      setIsSummaryOpen(true);

      undoToastRef.current = showToast("已保存", {
        actionLabel: "继续练",
        onAction: () => {
          if (isThisVisit()) {
            setIsSummaryOpen(false);
          }
        },
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  function dismissSummaryToast(): void {
    const id = undoToastRef.current;

    undoToastRef.current = null;

    if (id !== null) {
      dismissToast(id);
    }
  }

  /** 好: back to 今天. */
  function handleSummaryDone(): void {
    dismissSummaryToast();
    props.onCancel();
  }

  /** 查看这次训练: opens the workout the way 今天 does, then closes. */
  function handleSummaryView(): void {
    const workoutId = summary?.workout.id;

    dismissSummaryToast();

    if (workoutId) {
      props.onViewWorkout?.(workoutId);
    }

    props.onCancel();
  }

  function handleResolveCandidate(exerciseId: string): void {
    const exercise = props.exerciseLibraryProps.exercises.find(
      (item) => item.id === exerciseId,
    );

    if (!exercise) {
      setDuplicateNotice("请打开动作库重新选择该动作。");
      return;
    }

    const targetExercise = draftExercises.find((draftExercise) =>
      draftExercise.candidateExercises.some(
        (candidate) => candidate.exerciseId === exerciseId,
      ),
    );

    if (!targetExercise) {
      return;
    }

    const alreadyExists = draftExercises.some((draftExercise) => {
      return (
        draftExercise.id !== targetExercise.id &&
        draftExercise.matchStatus === "matched" &&
        draftExercise.exerciseId === exercise.id
      );
    });

    if (alreadyExists) {
      setDuplicateNotice("这个动作已经在本次训练中。");
      return;
    }

    setDuplicateNotice(null);
    setIsTouched(true);
    setDraftExercises((currentValue) =>
      currentValue.map((draftExercise) => {
        if (draftExercise.id !== targetExercise.id) {
          return draftExercise;
        }

        return {
          ...draftExercise,
          categoryLabel: getDisplayExerciseCategoryLabel(exercise),
          exercise,
          exerciseId: exercise.id,
          loadType: getExerciseLoadType(exercise),
          matchStatus: "matched",
          name: getExerciseDisplayName(exercise),
        };
      }),
    );
  }

  function resetComposerState(): void {
    setDraftExercises([]);
    setAppendNotice(null);
    setPlanNotice(null);
    setPlanLoad("idle");
    setIsVoiceSheetOpen(false);
    setDuplicateNotice(null);
    setDraftDurationMin(null);
    setDraftEndedAt(null);
    setDraftNote("");
    setDraftPerformedAt(null);
    setDraftStartedAt(null);
    setSavedWorkout(null);
    setSummary(null);
    setIsSummaryOpen(false);
    setHistoryExercise(null);
    setIsLibraryOpen(false);
    setIsMinimized(false);
    setIsNotesOpen(false);
    setIsSaved(false);
    setIsTimeEditorOpen(false);
    setIsSessionMenuOpen(false);
    setIsAbandonConfirmOpen(false);
    setIsTouched(false);
    setExerciseMenu(null);
    setSetMenu(null);
    setStepper(null);
    setRest(null);
    setPreviousByExerciseId({});
    setPendingScrollExerciseId(null);
    setReplacingDraftExerciseId(null);
  }
}

function isSetValueField(field: keyof DraftSet): field is SetValueField {
  return field === "weightKg" || field === "reps";
}

/** 「按计划练」 while the library loads: exercise cards, at most three. */
function PlanSkeleton(props: { count: number }) {
  const { theme } = useTheme();

  return (
    <div
      aria-busy="true"
      aria-label="正在加载计划"
      role="status"
      style={{ display: "grid", gap: 12 }}
    >
      {Array.from({ length: Math.min(Math.max(props.count, 1), 3) }).map(
        (_, index) => (
          <Card key={index}>
            <div style={{ display: "grid", gap: 12 }}>
              <div style={{ alignItems: "center", display: "flex", gap: 12 }}>
                <Skeleton height={28} radius={theme.radius.full} width={28} />
                <div style={{ display: "grid", flex: 1, gap: 6 }}>
                  <Skeleton height={20} width="55%" />
                  <Skeleton height={14} width="35%" />
                </div>
              </div>
              {[0, 1, 2].map((row) => (
                <Skeleton height={44} key={row} />
              ))}
            </div>
          </Card>
        ),
      )}
    </div>
  );
}

const bodyStyle: React.CSSProperties = {
  minHeight: "100%",
  padding: "12px 12px 24px",
};

function notePreviewStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    background: theme.colors.card,
    border: `1px solid ${theme.colors.line}`,
    borderRadius: theme.radius.card,
    color: theme.colors.ink,
    cursor: "pointer",
    display: "grid",
    gap: 6,
    padding: "14px 16px",
    textAlign: "left",
    width: "100%",
  };
}

function notePreviewHeadStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    alignItems: "center",
    color: theme.colors.ink2,
    display: "flex",
    ...TYPE.small,
    fontWeight: 600,
    gap: 6,
  };
}

function notePreviewTextStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    color: theme.colors.ink,
    display: "-webkit-box",
    ...TYPE.body,
    overflow: "hidden",
    WebkitBoxOrient: "vertical",
    WebkitLineClamp: 3,
    whiteSpace: "pre-wrap",
  };
}
