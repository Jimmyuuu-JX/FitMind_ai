import { useEffect, useRef } from "react";

import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { Skeleton } from "../../components/Skeleton";
import { MOTION, usePrefersReducedMotion } from "../../components/motion";
import { useTheme } from "../../theme/ThemeContext";
import { NUMERIC, TYPE } from "../../theme/tokens";
import type { ExerciseProgress } from "./exercise-progress-api";
import {
  buildProgressModel,
  formatChineseDate,
  formatProgressValue,
  type ProgressMark,
  type ProgressModel,
} from "./exercise-progress-model";
import { ExerciseTrendChart } from "./ExerciseTrendChart";
import {
  CardConclusion,
  CardEyebrow,
  CardFailure,
  FadeIn,
} from "./progress-card-parts";
import type { TrainingSummary } from "./training-summary-api";
import { SKELETON_DELAY_MS, useDelayedFlag } from "./use-delayed-flag";
import type { ProgressResource } from "./use-progress-resource";

export interface ProgressPill {
  id: string;
  name: string;
}

export interface ExerciseProgressCardProps {
  activeExercise: ProgressPill | null;
  onAskCoach: (question: string, exerciseId: string) => void;
  onMore: () => void;
  onSelect: (pill: ProgressPill) => void;
  pills: ProgressPill[];
  progress: ProgressResource<ExerciseProgress>;
  /** The 12-week summary the pills come from. */
  summary: ProgressResource<TrainingSummary>;
  todayKey: string;
  windowStartKey: string;
}

/**
 * 进展 → 动作进展 (docs/UI_SPEC.md 4.5.1): exercise pills on top, then the
 * conclusion, the chart, three numbers and the 问教练 button.
 *
 * @param props - Pills, the selected exercise, its progress and the actions
 * @returns Card element
 */
export function ExerciseProgressCard(props: ExerciseProgressCardProps) {
  const { activeExercise, progress, summary } = props;
  const progressIsCurrent =
    progress.data !== null &&
    activeExercise !== null &&
    progress.data.exercise.exercise_id === activeExercise.id;
  const isWaiting =
    (summary.isLoading && summary.data === null) ||
    (activeExercise !== null && !progressIsCurrent && !progress.hasError);
  const showSkeleton = useDelayedFlag(isWaiting, SKELETON_DELAY_MS);
  const model =
    progressIsCurrent && progress.data && activeExercise
      ? buildProgressModel({
          exerciseName: activeExercise.name,
          sessions: progress.data.sessions,
          todayKey: props.todayKey,
          windowStartKey: props.windowStartKey,
          workoutCount: progress.data.totals.workout_count,
        })
      : null;

  return (
    <Card>
      <div
        aria-label="动作进展"
        role="region"
        style={{ display: "grid", gap: 16 }}
      >
        <CardEyebrow>动作进展</CardEyebrow>
        {summary.hasError ? (
          <CardFailure onRetry={summary.retry} />
        ) : (
          <>
            {summary.data ? (
              <PillRow
                activeId={activeExercise?.id ?? null}
                onMore={props.onMore}
                onSelect={props.onSelect}
                pills={props.pills}
              />
            ) : null}

            {progress.hasError ? (
              <CardFailure onRetry={progress.retry} />
            ) : model && activeExercise ? (
              <FadeIn key={activeExercise.id}>
                <ProgressBody
                  exercise={activeExercise}
                  model={model}
                  onAskCoach={props.onAskCoach}
                  todayKey={props.todayKey}
                />
              </FadeIn>
            ) : summary.data && activeExercise === null ? (
              <CardConclusion>
                近 12 周没有练过的动作，点「更多」挑一个
              </CardConclusion>
            ) : showSkeleton ? (
              <ProgressSkeleton />
            ) : null}
          </>
        )}
      </div>
    </Card>
  );
}

/** The pill row bleeds into the card padding by this much on each side. */
const STRIP_PADDING = 16;

function PillRow(props: {
  activeId: string | null;
  onMore: () => void;
  onSelect: (pill: ProgressPill) => void;
  pills: ProgressPill[];
}) {
  const { theme } = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  const stripRef = useRef<HTMLDivElement>(null);

  // Keep the selected pill on screen: a pick from 更多 lands first in the row
  // while the row may still be scrolled to its end.
  useEffect(() => {
    const strip = stripRef.current;
    const active = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');

    if (!strip || !active) {
      return;
    }

    const left = active.offsetLeft - STRIP_PADDING;
    const right =
      active.offsetLeft +
      active.offsetWidth +
      STRIP_PADDING -
      strip.clientWidth;
    const target =
      strip.scrollLeft > left ? left : strip.scrollLeft < right ? right : null;

    if (target !== null) {
      strip.scrollTo({
        behavior: reducedMotion ? "auto" : "smooth",
        left: target,
      });
    }
  }, [props.activeId, reducedMotion]);

  const pillStyle = (isActive: boolean): React.CSSProperties => ({
    ...TYPE.caption,
    backgroundColor: isActive ? theme.colors.primary : theme.colors.sunk,
    border: "none",
    borderRadius: theme.radius.full,
    color: isActive ? theme.colors.onPrimary : theme.colors.ink2,
    cursor: "pointer",
    flex: "0 0 auto",
    fontWeight: 600,
    minHeight: 44,
    padding: "0 16px",
    transition: reducedMotion
      ? "none"
      : `background-color ${MOTION.quickMs}ms ${MOTION.standard}, color ${MOTION.quickMs}ms ${MOTION.standard}`,
    whiteSpace: "nowrap",
  });

  return (
    <div
      aria-label="选择动作"
      ref={stripRef}
      role="group"
      style={{
        display: "flex",
        gap: 8,
        margin: `0 -${STRIP_PADDING}px`,
        overflowX: "auto",
        padding: `0 ${STRIP_PADDING}px`,
        position: "relative",
        scrollbarWidth: "none",
      }}
    >
      {props.pills.map((pill) => {
        const isActive = pill.id === props.activeId;

        return (
          <button
            aria-pressed={isActive}
            key={pill.id}
            onClick={() => props.onSelect(pill)}
            style={pillStyle(isActive)}
            type="button"
          >
            {pill.name}
          </button>
        );
      })}
      <button onClick={props.onMore} style={pillStyle(false)} type="button">
        更多
      </button>
    </div>
  );
}

function ProgressBody(props: {
  exercise: ProgressPill;
  model: ProgressModel;
  onAskCoach: (question: string, exerciseId: string) => void;
  todayKey: string;
}) {
  const { exercise, model } = props;
  const hasHistory = model.status !== "none";

  return (
    <>
      <CardConclusion>{model.conclusion}</CardConclusion>
      {model.points.length >= 2 ? (
        <ExerciseTrendChart
          exerciseName={exercise.name}
          model={model}
          todayKey={props.todayKey}
        />
      ) : null}
      {hasHistory ? (
        <div
          style={{
            display: "grid",
            gap: 8,
            gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
          }}
        >
          <Stat
            caption={dateCaption(model.best, props.todayKey)}
            label="最好成绩"
            unit={model.unit}
            value={model.best ? formatProgressValue(model.best.value) : "—"}
          />
          <Stat
            caption={dateCaption(model.latest, props.todayKey)}
            label="最近一次"
            unit={model.unit}
            value={model.latest ? formatProgressValue(model.latest.value) : "—"}
          />
          <Stat label="练过" unit="次" value={`${model.workoutCount}`} />
        </div>
      ) : null}
      <div>
        <Button
          onClick={() => props.onAskCoach(model.question, exercise.id)}
          size="md"
          variant="secondary"
        >
          {model.buttonLabel}
        </Button>
      </div>
    </>
  );
}

function dateCaption(
  mark: ProgressMark | null,
  todayKey: string,
): string | undefined {
  return mark ? formatChineseDate(mark.dateKey, todayKey) : undefined;
}

function Stat(props: {
  caption?: string | undefined;
  label: string;
  unit: string;
  value: string;
}) {
  const { theme } = useTheme();

  return (
    <div style={{ display: "grid", gap: 2, minWidth: 0 }}>
      <span style={{ ...TYPE.caption, color: theme.colors.ink3 }}>
        {props.label}
      </span>
      <span style={{ alignItems: "baseline", display: "flex", gap: 3 }}>
        <strong style={{ ...TYPE.number, ...NUMERIC, color: theme.colors.ink }}>
          {props.value}
        </strong>
        <span style={{ ...TYPE.caption, color: theme.colors.ink3 }}>
          {props.unit}
        </span>
      </span>
      {props.caption ? (
        <span style={{ ...TYPE.small, color: theme.colors.ink3 }}>
          {props.caption}
        </span>
      ) : null}
    </div>
  );
}

function ProgressSkeleton() {
  return (
    <div aria-label="正在加载动作进展" style={{ display: "grid", gap: 16 }}>
      <Skeleton height={26} width="60%" />
      <Skeleton height={150} />
      <div
        style={{
          display: "grid",
          gap: 8,
          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
        }}
      >
        {[0, 1, 2].map((index) => (
          <Skeleton height={48} key={index} />
        ))}
      </div>
      <Skeleton height={44} width={120} />
    </div>
  );
}
