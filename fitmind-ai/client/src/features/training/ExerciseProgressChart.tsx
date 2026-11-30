import { useLayoutEffect, useRef } from "react";

import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { Skeleton } from "../../components/Skeleton";
import { MOTION } from "../../components/motion";
import { useTheme } from "../../theme/ThemeContext";
import { formatMonthDay } from "./analysis-range";
import type {
  ExerciseProgress,
  ExerciseProgressSession,
} from "./exercise-progress-api";
import { SKELETON_DELAY_MS, useDelayedFlag } from "./use-delayed-flag";

export interface ExerciseProgressChartProps {
  hasError: boolean;
  isLoading: boolean;
  /** Asks for the same exercise and range again. */
  onRetry: () => void;
  progress: ExerciseProgress | null;
}

/** Bar heights of the loading placeholder, in px of the 110px bar row. */
const SKELETON_BAR_HEIGHTS = [52, 78, 64, 92];

/** Design draws 3 bars; cap the real chart so bars keep their 36px width. */
const MAX_BARS = 8;
/** Keep a non-zero weight visible even when it is far below the peak. */
const MIN_BAR_HEIGHT_PERCENT = 6;

interface ChartBar {
  dateLabel: string;
  heightPercent: number;
  isLatest: boolean;
  weightKg: number;
  /** One session per workout, so this stays unique where date and weight repeat. */
  workoutId: string;
}

/**
 * Design's exercise-progress chart: a bar per session with the weight above it,
 * the latest bar in neon green, and a deterministic one-line summary below.
 *
 * Only sessions that recorded a weight can appear — bodyweight-only logs have
 * no weight axis, so they get an explicit notice instead of a fabricated bar.
 *
 * @remarks
 * The empty state offers no button: the chart lives in the mid-workout 看历史
 * sheet, and the only next step there (keep training, then save) is the page
 * underneath. A failure offers 再试一次, which asks again.
 *
 * @param props - Progress payload plus its loading and error state
 * @returns Chart element
 */
export function ExerciseProgressChart(props: ExerciseProgressChartProps) {
  const { theme } = useTheme();
  const { hasError, isLoading, progress } = props;
  const showSkeleton = useDelayedFlag(
    isLoading && !progress && !hasError,
    SKELETON_DELAY_MS,
  );

  if (hasError) {
    return (
      <ErrorState
        message="动作进展没加载出来。你的训练记录都还在，再试一次就好。"
        onRetry={props.onRetry}
      />
    );
  }

  if (isLoading && !progress) {
    return showSkeleton ? <ChartSkeleton /> : null;
  }

  if (!progress) {
    return null;
  }

  const weighedSessions = progress.sessions.filter(
    (session) => session.max_weight_kg !== null,
  );

  if (weighedSessions.length === 0) {
    return progress.sessions.length > 0 ? (
      <EmptyState
        description="这个动作的记录里没有重量，画不出重量变化。"
        title="这个动作没记重量"
      />
    ) : (
      <EmptyState
        description="练完这次并保存，重量变化就会从这里开始。"
        title="还没有这个动作的记录"
      />
    );
  }

  const bars = buildBars(weighedSessions);

  return (
    <div style={insetStyle(theme)}>
      <BarRow bars={bars} />
      <p style={summaryStyle(theme)}>
        {buildSummary(weighedSessions.length, bars)}
      </p>
    </div>
  );
}

/** The chart's inset while it loads: a few bars and the summary line. */
function ChartSkeleton() {
  const { theme } = useTheme();

  return (
    <div
      aria-busy="true"
      aria-label="正在加载动作进展"
      role="status"
      style={{
        ...insetStyle(theme),
        backgroundColor: theme.colors.card,
        border: `1px solid ${theme.colors.line}`,
      }}
    >
      <div style={{ ...barRowStyle, justifyContent: "center" }}>
        {SKELETON_BAR_HEIGHTS.map((height) => (
          <Skeleton height={height} key={height} radius={8} width={36} />
        ))}
      </div>
      <Skeleton height={12} width="70%" />
    </div>
  );
}

/**
 * The scrollable bar row. Bars that fit sit centred; bars that do not fit
 * scroll, open on the latest bar, and every older bar stays reachable.
 *
 * @remarks
 * Auto margins on the end columns centre the row only while there is free
 * space and drop to zero once it overflows, so no bar ends up past the start
 * edge, where scrolling cannot reach it.
 *
 * @param props - Bars to plot, oldest first
 * @returns Bar row element
 */
function BarRow(props: { bars: ChartBar[] }) {
  const { theme } = useTheme();
  const rowRef = useRef<HTMLDivElement | null>(null);
  const { bars } = props;
  const barKey = bars.map((bar) => bar.workoutId).join(",");

  useLayoutEffect(() => {
    const row = rowRef.current;

    if (row) {
      row.scrollLeft = row.scrollWidth;
    }
  }, [barKey]);

  return (
    <div ref={rowRef} style={barRowStyle}>
      {bars.map((bar, index) => (
        <div
          data-workout-id={bar.workoutId}
          key={bar.workoutId}
          style={{
            ...barColumnStyle,
            marginInlineEnd: index === bars.length - 1 ? "auto" : undefined,
            marginInlineStart: index === 0 ? "auto" : undefined,
          }}
        >
          <span style={barValueStyle(theme, bar.isLatest)}>
            {formatWeight(bar.weightKg)}kg
          </span>
          <div style={barStyle(theme, bar)} />
          <span style={barDateStyle(theme)}>{bar.dateLabel}</span>
        </div>
      ))}
    </div>
  );
}

function buildBars(sessions: ExerciseProgressSession[]): ChartBar[] {
  const visible = sessions.slice(-MAX_BARS);
  const peakWeight = visible.reduce(
    (peak, session) => Math.max(peak, session.max_weight_kg ?? 0),
    0,
  );

  return visible.map((session, index) => {
    const weightKg = session.max_weight_kg ?? 0;
    const rawHeight = peakWeight > 0 ? (weightKg / peakWeight) * 100 : 0;

    return {
      dateLabel: formatMonthDay(session.performed_at),
      heightPercent:
        weightKg > 0
          ? Math.max(Math.round(rawHeight), MIN_BAR_HEIGHT_PERCENT)
          : 0,
      isLatest: index === visible.length - 1,
      weightKg,
      workoutId: session.workout_id,
    };
  });
}

/**
 * Builds the chart's summary line from the plotted bars only.
 *
 * Every claim here is arithmetic on the rendered data — no trend adjectives,
 * so the sentence cannot drift from what the bars show.
 *
 * @param sessionCount - Sessions with a weight in the whole range
 * @param bars - Bars actually plotted
 * @returns Summary sentence
 */
function buildSummary(sessionCount: number, bars: ChartBar[]): string {
  const firstBar = bars[0];
  const lastBar = bars[bars.length - 1];

  if (!firstBar || !lastBar) {
    return "";
  }

  const truncationNote =
    sessionCount > bars.length ? `，图表显示最近 ${bars.length} 次` : "";

  if (bars.length === 1) {
    return `范围内 ${sessionCount} 次带重量的记录 · 最大重量 ${formatWeight(lastBar.weightKg)} 公斤，再练两次就能看出趋势。`;
  }

  const delta = lastBar.weightKg - firstBar.weightKg;
  const deltaLabel =
    delta === 0
      ? "持平"
      : `${delta > 0 ? "+" : "-"}${formatWeight(Math.abs(delta))} 公斤`;

  return `范围内 ${sessionCount} 次带重量的记录${truncationNote} · 最大重量 ${formatWeight(firstBar.weightKg)} → ${formatWeight(lastBar.weightKg)} 公斤（${deltaLabel}）。`;
}

function formatWeight(value: number): string {
  return Number.isInteger(value) ? `${value}` : `${Number(value.toFixed(1))}`;
}

/** Design: soft inset holding the bars and the summary line. */
function insetStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    backgroundColor: theme.colors.sunk,
    borderRadius: 14,
    display: "grid",
    gap: 12,
    padding: "16px 14px 12px",
  };
}

const barRowStyle: React.CSSProperties = {
  alignItems: "end",
  display: "flex",
  gap: 14,
  height: 110,
  overflowX: "auto",
};

/**
 * One bar column: weight label, bar, date label.
 *
 * @remarks
 * The design uses `align-content:end` over auto rows, which makes the bar's
 * percentage height resolve against an auto-sized row — measured at 0px in
 * Chromium, so no bar renders at all. An explicit `minmax(0, 1fr)` middle row
 * gives the percentage a definite track to resolve against, which is what the
 * design's varying bar heights need.
 */
const barColumnStyle: React.CSSProperties = {
  display: "grid",
  flex: "0 0 auto",
  gap: 6,
  gridTemplateRows: "auto minmax(0, 1fr) auto",
  height: "100%",
  justifyItems: "center",
};

function barValueStyle(
  theme: ReturnType<typeof useTheme>["theme"],
  isLatest: boolean,
): React.CSSProperties {
  return {
    color: isLatest ? theme.colors.primary : theme.colors.ink3,
    fontSize: 14,
    fontVariantNumeric: "tabular-nums",
    fontWeight: 800,
    letterSpacing: "-0.2px",
    whiteSpace: "nowrap",
  };
}

/**
 * One bar. The latest bar keeps the design's fixed neon green in both themes,
 * matching the weekly-volume chart's 本周 bar.
 *
 * @param theme - Active theme tokens
 * @param bar - Bar data
 * @returns Bar style
 */
function barStyle(
  theme: ReturnType<typeof useTheme>["theme"],
  bar: ChartBar,
): React.CSSProperties {
  return {
    alignSelf: "end",
    background: bar.isLatest ? theme.colors.primary : theme.colors.lineStrong,
    borderRadius: "8px 8px 4px 4px",
    height: `${bar.heightPercent}%`,
    transition: `height ${MOTION.enterMs}ms ${MOTION.easeOut}`,
    width: 36,
  };
}

function barDateStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    color: theme.colors.ink2,
    fontSize: 12,
    whiteSpace: "nowrap",
  };
}

function summaryStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    borderTop: `1px solid ${theme.colors.line}`,
    color: theme.colors.ink2,
    fontSize: 12,
    lineHeight: 1.6,
    margin: 0,
    paddingTop: 10,
  };
}
