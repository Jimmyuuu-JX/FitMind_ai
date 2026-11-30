import { useEffect, useState } from "react";

import { ActionSheet } from "../../components/ActionSheet";
import { Button } from "../../components/Button";
import { ErrorState } from "../../components/ErrorState";
import { Pill } from "../../components/Pill";
import { Skeleton } from "../../components/Skeleton";
import { StateNotice } from "../../components/StateNotice";
import { useTheme } from "../../theme/ThemeContext";
import type { DictionaryExercise } from "./dictionary-api";
import { ExerciseAvatar } from "./exercise-library-avatar";
import {
  getEquipmentLabel,
  getExerciseDisplayName,
  getMovementPatternLabel,
  getMuscleCodeLabel,
} from "./exercise-display";
import {
  getExerciseProgress,
  type ExerciseProgress,
} from "./exercise-progress-api";
import { SKELETON_DELAY_MS, useDelayedFlag } from "./use-delayed-flag";

export interface ExerciseDetailSheetProps {
  actionLabel?: string | undefined;
  exercise: DictionaryExercise | null;
  onClose: () => void;
  onSelectExercise?: ((exercise: DictionaryExercise) => void) | undefined;
  token?: string | null | undefined;
}

/**
 * One exercise's cues, muscles and last 30 days (docs/UI_SPEC.md 4.2a).
 *
 * The 30 days are asked for each time the sheet opens on an exercise; until
 * they arrive (or fail, with 再试一次) the section says neither "no records"
 * nor anything else that would pass for an answer.
 *
 * @param props - The exercise, its optional pick action, and the auth token
 * @returns Detail sheet, or null before any exercise was shown
 */
export function ExerciseDetailSheet(props: ExerciseDetailSheetProps) {
  const { theme } = useTheme();
  const exercise = props.exercise;
  const [range] = useState(createDefaultRange);
  // Keep drawing the last exercise while the sheet slides out after close.
  const [shownExercise, setShownExercise] = useState(exercise);
  const [lastExercise, setLastExercise] = useState(exercise);
  // Bumped by every opening and by 再试一次, so each asks again.
  const [attempt, setAttempt] = useState(0);
  // What came back for which exercise and attempt; anything else is waiting.
  const [history, setHistory] = useState<{
    key: string;
    progress: ExerciseProgress | null;
  } | null>(null);

  if (exercise !== lastExercise) {
    setLastExercise(exercise);

    if (exercise) {
      setShownExercise(exercise);
      setAttempt((count) => count + 1);
    }
  }

  const shown = exercise ?? shownExercise;
  const historyKey = shown && props.token ? `${shown.id}:${attempt}` : null;
  const settled = history !== null && history.key === historyKey;
  const showSkeleton = useDelayedFlag(
    historyKey !== null && !settled,
    SKELETON_DELAY_MS,
  );

  useEffect(() => {
    if (!exercise || !props.token) {
      return;
    }

    let isActive = true;
    const key = `${exercise.id}:${attempt}`;

    getExerciseProgress(props.token, {
      endDate: range.end_date,
      exerciseId: exercise.id,
      startDate: range.start_date,
    })
      .then((nextProgress) => {
        if (isActive) {
          setHistory({ key, progress: nextProgress });
        }
      })
      .catch(() => {
        if (isActive) {
          setHistory({ key, progress: null });
        }
      });

    return () => {
      isActive = false;
    };
  }, [attempt, exercise, props.token, range.end_date, range.start_date]);

  if (!shown) {
    return null;
  }

  const primaryMuscles = shown.muscles.filter((muscle) => muscle.is_primary);
  const secondaryMuscles = shown.muscles.filter((muscle) => !muscle.is_primary);
  const movementLabel = getMovementPatternLabel(shown.movement_pattern);
  const equipmentLabel = getEquipmentLabel(shown.equipment);

  return (
    <ActionSheet
      description={movementLabel ?? "查看动作要点和最近训练记录。"}
      footer={
        props.onSelectExercise ? (
          <Button onClick={() => props.onSelectExercise?.(shown)} type="button">
            {props.actionLabel ?? "加入本次训练"}
          </Button>
        ) : undefined
      }
      onClose={props.onClose}
      open={exercise !== null}
      showCloseButton
      title={getExerciseDisplayName(shown)}
    >
      <section style={sectionStyle}>
        <div style={heroStyle(theme)}>
          <ExerciseAvatar exercise={shown} size={76} />
          <div style={pillRowStyle}>
            {equipmentLabel ? (
              <Pill tone="neutral">{equipmentLabel}</Pill>
            ) : null}
            {movementLabel ? <Pill tone="neutral">{movementLabel}</Pill> : null}
            {primaryMuscles.slice(0, 2).map((muscle) => (
              <Pill key={muscle.code} tone="accent">
                {getMuscleCodeLabel(muscle.code)}
              </Pill>
            ))}
          </div>
        </div>
        <DetailList
          emptyText="这个动作的要点还在整理中，先保持标准动作和可控节奏。"
          items={shown.technique_cues_zh}
          title="动作要点"
        />
        <DetailList
          emptyText="暂时没有更多错误提醒，训练时优先避免借力和失控。"
          items={shown.common_mistakes_zh}
          title="常见错误"
        />
        <InfoBlock
          title="主要肌群"
          value={formatMuscleList(primaryMuscles.map((muscle) => muscle.code))}
        />
        <InfoBlock
          title="辅助肌群"
          value={formatMuscleList(
            secondaryMuscles.map((muscle) => muscle.code),
          )}
        />
        <InfoBlock
          title="器械说明"
          value={
            shown.equipment_notes_zh?.trim() ||
            "请根据动作需要选择合适器械，并确认训练环境安全。"
          }
        />
      </section>

      <section style={sectionStyle}>
        <h3 style={sectionTitleStyle(theme)}>最近训练记录</h3>
        <ExerciseHistorySummary
          hasError={settled && history.progress === null}
          isWaiting={!settled}
          onRetry={() => setAttempt((count) => count + 1)}
          progress={settled ? history.progress : null}
          showSkeleton={showSkeleton}
          token={props.token}
        />
      </section>
    </ActionSheet>
  );
}

function DetailList(props: {
  emptyText: string;
  items: string[];
  title: string;
}) {
  const { theme } = useTheme();
  const items = props.items.map((item) => item.trim()).filter(Boolean);

  return (
    <div style={infoBlockStyle(theme)}>
      <h3 style={sectionTitleStyle(theme)}>{props.title}</h3>
      {items.length > 0 ? (
        <ul style={detailListStyle}>
          {items.map((item) => (
            <li key={item} style={detailItemStyle(theme)}>
              {item}
            </li>
          ))}
        </ul>
      ) : (
        <p style={copyStyle(theme)}>{props.emptyText}</p>
      )}
    </div>
  );
}

function InfoBlock(props: { title: string; value: string }) {
  const { theme } = useTheme();

  return (
    <div style={infoBlockStyle(theme)}>
      <h3 style={sectionTitleStyle(theme)}>{props.title}</h3>
      <p style={copyStyle(theme)}>{props.value}</p>
    </div>
  );
}

/**
 * The last 30 days of one exercise. An empty month offers no button: the
 * sheet's own footer already holds the one next step where there is one
 * (加入本次训练 / 看进展), and browsing has nothing to do here.
 */
function ExerciseHistorySummary(props: {
  hasError: boolean;
  isWaiting: boolean;
  onRetry: () => void;
  progress: ExerciseProgress | null;
  showSkeleton: boolean;
  token?: string | null | undefined;
}) {
  const { theme } = useTheme();

  if (!props.token) {
    return (
      <StateNotice
        description="登录后可以看到这个动作的最近训练记录。"
        icon="chart"
        title="暂无训练历史"
      />
    );
  }

  if (props.isWaiting) {
    return props.showSkeleton ? <HistorySkeleton /> : null;
  }

  if (props.hasError) {
    return (
      <ErrorState
        message="这个动作的最近记录没加载出来。你的训练记录都还在，再试一次就好。"
        onRetry={props.onRetry}
      />
    );
  }

  if (!props.progress || props.progress.totals.workout_count === 0) {
    return (
      <StateNotice
        description="记录几次这个动作后，这里会显示最近表现和最高记录。"
        icon="chart"
        title="最近 30 天还没有记录"
      />
    );
  }

  const recentSessions = props.progress.sessions.slice(-3).reverse();
  const latestSession = recentSessions[0] ?? null;

  return (
    <div style={historyWrapStyle}>
      <div style={metricGridStyle}>
        <MetricCell
          label="最近一次"
          value={
            latestSession
              ? formatDisplayDate(latestSession.performed_at)
              : "暂无"
          }
        />
        <MetricCell
          label="最高重量"
          value={formatNullableWeight(props.progress.totals.max_weight_kg)}
        />
        <MetricCell
          label="最高次数"
          value={formatNullableReps(props.progress.totals.max_reps)}
        />
      </div>

      <ul style={sessionListStyle}>
        {recentSessions.map((session) => (
          <li key={session.workout_id} style={sessionItemStyle(theme)}>
            <strong>{formatDisplayDate(session.performed_at)}</strong>
            <span>
              {session.set_count} 组 · {session.total_reps} 次 · 最高{" "}
              {formatNullableWeight(session.max_weight_kg)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Three metric cells and the recent sessions, as they will appear. */
function HistorySkeleton() {
  const { theme } = useTheme();

  return (
    <div
      aria-busy="true"
      aria-label="正在加载最近训练记录"
      role="status"
      style={historyWrapStyle}
    >
      <div style={metricGridStyle}>
        {[0, 1, 2].map((index) => (
          <Skeleton height={56} key={index} radius={theme.radius.card} />
        ))}
      </div>
      <div style={sessionListStyle}>
        {[0, 1, 2].map((index) => (
          <Skeleton height={56} key={index} radius={theme.radius.card} />
        ))}
      </div>
    </div>
  );
}

function MetricCell(props: { label: string; value: string }) {
  const { theme } = useTheme();

  return (
    <div style={metricCellStyle(theme)}>
      <span>{props.label}</span>
      <strong>{props.value}</strong>
    </div>
  );
}

function createDefaultRange(): { end_date: string; start_date: string } {
  const today = new Date();
  const endDate = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
  );
  const startDate = new Date(endDate);
  startDate.setDate(startDate.getDate() - 29);

  return {
    end_date: formatDateOnly(endDate),
    start_date: formatDateOnly(startDate),
  };
}

function formatDateOnly(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function formatDisplayDate(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleDateString("zh-CN", {
    day: "2-digit",
    month: "2-digit",
  });
}

function formatMuscleList(codes: string[]): string {
  if (codes.length === 0) {
    return "其他肌群";
  }

  return codes.map((code) => getMuscleCodeLabel(code)).join("、");
}

function formatNullableWeight(value: number | null): string {
  return value === null ? "暂无" : `${formatCompactNumber(value)} 公斤`;
}

function formatNullableReps(value: number | null): string {
  return value === null ? "暂无" : `${value} 次`;
}

function formatCompactNumber(value: number): string {
  return Number.isInteger(value) ? `${value}` : value.toFixed(1);
}

const sectionStyle: React.CSSProperties = {
  display: "grid",
  gap: 12,
};

const pillRowStyle: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 8,
  justifyContent: "center",
};

function infoBlockStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    backgroundColor: theme.colors.sunk,
    borderRadius: 14,
    display: "grid",
    gap: 8,
    padding: "12px 14px",
  };
}

function heroStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    alignItems: "center",
    borderBottom: `1px solid ${theme.colors.line}`,
    display: "grid",
    gap: 12,
    justifyItems: "center",
    paddingBottom: 14,
  };
}

function sectionTitleStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    color: theme.colors.ink,
    fontSize: 13,
    margin: 0,
  };
}

const detailListStyle: React.CSSProperties = {
  display: "grid",
  gap: 8,
  margin: 0,
  paddingLeft: 18,
};

function detailItemStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    color: theme.colors.ink2,
    fontSize: 12,
    lineHeight: 1.6,
  };
}

function copyStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    color: theme.colors.ink2,
    fontSize: 12,
    lineHeight: 1.6,
    margin: 0,
  };
}

const historyWrapStyle: React.CSSProperties = {
  display: "grid",
  gap: 12,
};

const metricGridStyle: React.CSSProperties = {
  display: "grid",
  gap: 8,
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
};

function metricCellStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    backgroundColor: theme.colors.sunk,
    border: `1px solid ${theme.colors.line}`,
    borderRadius: theme.radius.card,
    display: "grid",
    gap: 4,
    minWidth: 0,
    padding: 10,
  };
}

const sessionListStyle: React.CSSProperties = {
  display: "grid",
  gap: 8,
  listStyle: "none",
  margin: 0,
  padding: 0,
};

function sessionItemStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    backgroundColor: theme.colors.sunk,
    border: `1px solid ${theme.colors.line}`,
    borderRadius: theme.radius.card,
    color: theme.colors.ink2,
    display: "grid",
    fontSize: 12,
    gap: 4,
    lineHeight: 1.5,
    padding: 10,
  };
}
