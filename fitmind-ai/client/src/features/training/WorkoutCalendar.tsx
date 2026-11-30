import { useEffect, useMemo, useRef, useState } from "react";

import type { WorkoutSummaryDto } from "../../../../shared/src/training";

import { IconButton } from "../../components/IconButton";
import { MOTION, usePrefersReducedMotion } from "../../components/motion";
import { useTheme } from "../../theme/ThemeContext";
import { NUMERIC, TYPE } from "../../theme/tokens";
import { getMenstrualOverview } from "../profile/personal-tools-api";
import { MonthPickerSheet } from "./MonthPickerSheet";
import { TRAINING_TYPE_LABELS } from "./today-model";
import { getWorkoutDetail } from "./workout-api";
import {
  calculateWorkoutVolume,
  collectMonthTypes,
  formatMonthSummaryLine,
  summarizeWorkoutCalendarDays,
  summarizeWorkoutMonth,
  toWorkoutLocalDateKey,
} from "./workout-calendar-model";

/**
 * What the page knows about the viewed month's workouts (docs/UI_SPEC.md
 * 4.4.1, 4.4.2):
 * - `loading`: the list's first page has not come back yet
 * - `failed`: the list's first page failed
 * - `complete`: every workout of the month is loaded
 * - `paging`: an older page the month needs is on its way or about to be asked for
 * - `paging-failed`: that older page failed; it is not asked for again by itself
 */
export type WorkoutMonthLoad =
  | "loading"
  | "failed"
  | "complete"
  | "paging"
  | "paging-failed";

export interface WorkoutCalendarProps {
  workouts: WorkoutSummaryDto[];
  /** First day of the month being shown; owned by the page so the list follows it. */
  viewMonth: Date;
  /** Load state of `viewMonth`; the month summary is written only when `complete`. */
  monthLoad: WorkoutMonthLoad;
  onChangeMonth: (month: Date) => void;
  /** Called with YYYY-MM-DD when a day that has workouts is tapped. */
  onSelectDate: (date: string) => void;
  token: string | null;
  isLoadingMoreWorkouts?: boolean | undefined;
  /** Fetches the next older page; called until the viewed month is covered. */
  onLoadMoreWorkouts?: (() => Promise<void>) | undefined;
}

const WEEKDAY_LABELS = ["一", "二", "三", "四", "五", "六", "日"];

/** Read by screen readers, not drawn. */
const screenReaderOnlyStyle: React.CSSProperties = {
  clipPath: "inset(50%)",
  height: 1,
  overflow: "hidden",
  position: "absolute",
  whiteSpace: "nowrap",
  width: 1,
};

const weekRowStyle: React.CSSProperties = {
  display: "grid",
  gap: "4px 2px",
  gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
};

/**
 * Month calendar (docs/UI_SPEC.md 4.4.1): Monday-first grid, one dot per
 * session colored by training type, tap a trained day to open its detail.
 * Period days get a soft fill when 经期记录 has 「在历史日历中显示经期」 on.
 *
 * @param props - Workouts, the month shown and the navigation handlers
 * @returns Month card with header, grid and legend
 */
export function WorkoutCalendar(props: WorkoutCalendarProps) {
  const { theme } = useTheme();
  const { monthLoad, viewMonth, onChangeMonth } = props;
  const reducedMotion = usePrefersReducedMotion();
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [periodDates, setPeriodDates] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [fallbackVolumes, setFallbackVolumes] = useState<
    Record<string, number>
  >({});
  const isMountedRef = useRef(true);
  const pendingVolumeIdsRef = useRef(new Set<string>());
  const cells = useMemo(() => buildMonthCells(viewMonth), [viewMonth]);
  const visibleDateKeys = useMemo(
    () => new Set(cells.map((cell) => cell.key)),
    [cells],
  );
  const calendarWorkouts = useMemo(
    () =>
      props.workouts.map((workout) => {
        if (workout.total_volume !== undefined) {
          return workout;
        }

        const fallbackVolume = fallbackVolumes[workout.id];

        return fallbackVolume === undefined
          ? workout
          : { ...workout, total_volume: fallbackVolume };
      }),
    [fallbackVolumes, props.workouts],
  );
  const workoutDays = useMemo(
    () => summarizeWorkoutCalendarDays(calendarWorkouts),
    [calendarWorkouts],
  );

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Older APIs omit total_volume: fill it from the detail, only for days on screen.
  useEffect(() => {
    if (!props.token) {
      return;
    }

    const missing = props.workouts.filter(
      (workout) =>
        workout.total_volume === undefined &&
        fallbackVolumes[workout.id] === undefined &&
        !pendingVolumeIdsRef.current.has(workout.id) &&
        visibleDateKeys.has(
          toWorkoutLocalDateKey(new Date(workout.performed_at)),
        ),
    );

    for (const workout of missing) {
      pendingVolumeIdsRef.current.add(workout.id);
      void getWorkoutDetail(props.token, workout.id)
        .then((detail) => {
          if (isMountedRef.current) {
            setFallbackVolumes((current) => ({
              ...current,
              [workout.id]: calculateWorkoutVolume(detail),
            }));
          }
        })
        .catch(() => {
          // Keep the honest unavailable marker if an older API detail fails.
        })
        .finally(() => {
          pendingVolumeIdsRef.current.delete(workout.id);
        });
    }
  }, [fallbackVolumes, props.token, props.workouts, visibleDateKeys]);

  const { isLoadingMoreWorkouts, onLoadMoreWorkouts } = props;
  const lastAutoLoadKeyRef = useRef<string | null>(null);
  const isMonthPaging = monthLoad === "paging" || monthLoad === "paging-failed";

  // The list is cursor-paged newest first, so an older month may not be loaded
  // yet. Pull pages until the loaded range reaches back past the month start.
  useEffect(() => {
    if (!onLoadMoreWorkouts || !isMonthPaging || isLoadingMoreWorkouts) {
      return;
    }

    // One attempt per (month, loaded count): a failed page leaves the count
    // unchanged, and retrying on every render would hammer the API.
    const attemptKey = `${viewMonth.getTime()}:${props.workouts.length}`;

    if (lastAutoLoadKeyRef.current === attemptKey) {
      return;
    }

    lastAutoLoadKeyRef.current = attemptKey;
    void onLoadMoreWorkouts();
  }, [
    isLoadingMoreWorkouts,
    isMonthPaging,
    onLoadMoreWorkouts,
    props.workouts,
    viewMonth,
  ]);

  // Period days of the month shown, only when the user chose to see them here.
  useEffect(() => {
    if (!props.token) {
      return;
    }

    let active = true;
    const month = toWorkoutLocalDateKey(viewMonth).slice(0, 7);

    void getMenstrualOverview(props.token, month)
      .then((overview) => {
        if (active) {
          setPeriodDates(new Set(overview.showInHistory ? overview.dates : []));
        }
      })
      .catch(() => {
        if (active) {
          setPeriodDates(new Set());
        }
      });

    return () => {
      active = false;
    };
  }, [props.token, viewMonth]);

  const todayKey = toWorkoutLocalDateKey(new Date());
  const hasPeriodInMonth = cells.some(
    (cell) => cell.isCurrentMonth && periodDates.has(cell.key),
  );
  const monthTypes = collectMonthTypes(
    workoutDays,
    toWorkoutLocalDateKey(viewMonth).slice(0, 7),
  );
  const isCurrentMonth =
    viewMonth.getTime() >= startOfMonth(new Date()).getTime();
  const monthSummary = summarizeWorkoutMonth(
    calendarWorkouts,
    viewMonth.getFullYear(),
    viewMonth.getMonth(),
  );
  const monthTitle =
    viewMonth.getFullYear() === new Date().getFullYear()
      ? `${viewMonth.getMonth() + 1}月`
      : `${viewMonth.getFullYear()}年${viewMonth.getMonth() + 1}月`;
  // Before the list's first page is back nothing is known about the month, so
  // the line stays empty; the page below shows the loading or the failure.
  const summaryLine =
    monthLoad === "complete"
      ? formatMonthSummaryLine(monthSummary)
      : monthLoad === "paging"
        ? "正在加载本月训练…"
        : monthLoad === "paging-failed"
          ? "本月记录没加载完整，稍后再试"
          : "";

  return (
    <div data-testid="workout-calendar" style={{ display: "grid", gap: 12 }}>
      <MonthPickerSheet
        onClose={() => setIsPickerOpen(false)}
        onPick={(month) => {
          onChangeMonth(month);
          setIsPickerOpen(false);
        }}
        open={isPickerOpen}
        viewMonth={viewMonth}
        yearOptions={buildYearOptions(viewMonth, props.workouts)}
      />

      <div
        style={{
          alignItems: "center",
          display: "flex",
          gap: 8,
          justifyContent: "space-between",
        }}
      >
        <button
          aria-haspopup="dialog"
          aria-label={`选择月份，当前${viewMonth.getFullYear()}年${viewMonth.getMonth() + 1}月`}
          onClick={() => setIsPickerOpen(true)}
          style={{
            background: "transparent",
            border: "none",
            color: theme.colors.ink,
            cursor: "pointer",
            display: "grid",
            gap: 2,
            justifyItems: "start",
            minHeight: 44,
            minWidth: 0,
            padding: 0,
            textAlign: "left",
          }}
          type="button"
        >
          <span style={{ ...TYPE.conclusion, ...NUMERIC }}>{monthTitle}</span>
          <span
            aria-live="polite"
            data-testid="workout-calendar-month-summary"
            style={{
              color: theme.colors.ink3,
              minHeight: TYPE.caption.lineHeight,
              ...TYPE.caption,
              ...NUMERIC,
            }}
          >
            {summaryLine}
          </span>
        </button>
        <div style={{ display: "flex", gap: 8 }}>
          <IconButton
            icon="chevron-left"
            label="上个月"
            onClick={() => onChangeMonth(addMonths(viewMonth, -1))}
          />
          <IconButton
            disabled={isCurrentMonth}
            icon="chevron-right"
            label="下个月"
            onClick={() => onChangeMonth(addMonths(viewMonth, 1))}
          />
        </div>
      </div>

      <div
        data-testid="workout-calendar-grid"
        key={viewMonth.getTime()}
        style={{
          animation: reducedMotion
            ? undefined
            : `fmViewIn ${MOTION.quickMs}ms ${MOTION.standard} both`,
          display: "grid",
          gap: 4,
        }}
      >
        <div style={weekRowStyle}>
          {WEEKDAY_LABELS.map((label) => (
            <span
              key={label}
              style={{
                color: theme.colors.ink3,
                textAlign: "center",
                ...TYPE.small,
              }}
            >
              {label}
            </span>
          ))}
        </div>
        <div style={weekRowStyle}>
          {cells.map((cell) => {
            if (!cell.isCurrentMonth) {
              return (
                <span
                  aria-hidden="true"
                  key={cell.key}
                  style={{ height: 44 }}
                />
              );
            }

            const day = workoutDays.get(cell.key);
            const isToday = cell.key === todayKey;
            const isPeriod = periodDates.has(cell.key);
            const cellStyle: React.CSSProperties = {
              alignItems: "center",
              background: isPeriod ? theme.colors.primarySoft : "transparent",
              border: `1px solid ${isToday ? theme.colors.primary : "transparent"}`,
              borderRadius: theme.radius.control,
              color: theme.colors.ink,
              cursor: day ? "pointer" : "default",
              display: "flex",
              flexDirection: "column",
              gap: 2,
              height: 44,
              justifyContent: "center",
              minWidth: 0,
              padding: 0,
              position: "relative",
            };
            const inner = (
              <>
                <span style={{ ...TYPE.body, ...NUMERIC, lineHeight: "20px" }}>
                  {cell.day}
                </span>
                <span
                  aria-hidden="true"
                  style={{ display: "flex", gap: 3, height: 6 }}
                >
                  {(day?.types ?? []).slice(0, 3).map((type, index) => (
                    <span
                      key={index}
                      style={{
                        background: theme.trainingTypes[type].dot,
                        borderRadius: theme.radius.full,
                        height: 6,
                        width: 6,
                      }}
                    />
                  ))}
                </span>
              </>
            );

            return day ? (
              <button
                aria-label={`${viewMonth.getMonth() + 1}月${cell.day}日，${day.workoutCount} 次训练${isPeriod ? "，经期" : ""}`}
                key={cell.key}
                onClick={() => props.onSelectDate(cell.key)}
                style={cellStyle}
                type="button"
              >
                {inner}
              </button>
            ) : (
              <div key={cell.key} style={cellStyle}>
                {inner}
                {isPeriod ? (
                  <span style={screenReaderOnlyStyle}>经期</span>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      {monthTypes.length > 0 || hasPeriodInMonth ? (
        <div
          aria-hidden="true"
          data-testid="workout-calendar-legend"
          style={{
            color: theme.colors.ink3,
            display: "flex",
            flexWrap: "wrap",
            gap: "4px 16px",
            ...TYPE.caption,
          }}
        >
          {monthTypes.map((type) => (
            <span
              key={type}
              style={{ alignItems: "center", display: "inline-flex", gap: 6 }}
            >
              <span
                style={{
                  background: theme.trainingTypes[type].dot,
                  borderRadius: theme.radius.full,
                  height: 8,
                  width: 8,
                }}
              />
              {TRAINING_TYPE_LABELS[type]}
            </span>
          ))}
          {hasPeriodInMonth ? (
            <span
              style={{ alignItems: "center", display: "inline-flex", gap: 6 }}
            >
              <span
                style={{
                  background: theme.colors.primarySoft,
                  borderRadius: 4,
                  height: 12,
                  width: 12,
                }}
              />
              经期
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

interface DayCell {
  day: number;
  isCurrentMonth: boolean;
  key: string;
}

/** Monday-first grid with only as many rows as the month needs (4–6). */
function buildMonthCells(monthStart: Date): DayCell[] {
  const year = monthStart.getFullYear();
  const month = monthStart.getMonth();
  const leadingBlanks = (monthStart.getDay() + 6) % 7;
  const usedCells = leadingBlanks + new Date(year, month + 1, 0).getDate();
  const cellCount = Math.ceil(usedCells / 7) * 7;

  return Array.from({ length: cellCount }, (_, index) => {
    const date = new Date(year, month, 1 - leadingBlanks + index);

    return {
      day: date.getDate(),
      isCurrentMonth: date.getMonth() === month,
      key: toWorkoutLocalDateKey(date),
    };
  });
}

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function addMonths(date: Date, delta: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + delta, 1);
}

function buildYearOptions(
  viewMonth: Date,
  workouts: WorkoutSummaryDto[],
): number[] {
  const currentYear = new Date().getFullYear();
  const workoutYears = workouts
    .map((workout) => new Date(workout.performed_at).getFullYear())
    .filter(Number.isFinite);
  const minimum = Math.min(
    currentYear - 10,
    viewMonth.getFullYear(),
    ...workoutYears,
  );
  const maximum = Math.max(
    currentYear,
    viewMonth.getFullYear(),
    ...workoutYears,
  );

  return Array.from(
    { length: maximum - minimum + 1 },
    (_, index) => maximum - index,
  );
}
