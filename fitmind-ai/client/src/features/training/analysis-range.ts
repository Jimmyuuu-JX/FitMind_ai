/**
 * Date-range helpers for the training endpoints.
 *
 * All ranges are inclusive date-only strings in the device timezone, matching
 * the training endpoints. Weeks run Monday to Sunday (docs/UI_SPEC.md 4.5.4).
 */

export type AnalysisRangeKey = "last30" | "all";

export interface AnalysisDateRange {
  end_date: string;
  start_date: string;
}

/**
 * Floor date for the 全部 range.
 *
 * The endpoints require a concrete start date, so 全部 asks from a date that
 * predates any possible training log. The echoed range is therefore not
 * meaningful for display.
 */
const ALL_TIME_START_DATE = "2000-01-01";

/** Monday, per the project's week-start decision: every week runs Monday to Sunday. */
const WEEK_START_DAY = 1;

/**
 * Builds the inclusive date range for one range key.
 *
 * @param key - 近 30 天 or 全部
 * @param today - Reference day, defaults to now (injectable for tests)
 * @returns Inclusive date-only range
 */
export function createAnalysisRange(
  key: AnalysisRangeKey,
  today: Date = new Date(),
): AnalysisDateRange {
  const endDate = startOfDay(today);

  if (key === "all") {
    return {
      end_date: formatDateOnly(endDate),
      start_date: ALL_TIME_START_DATE,
    };
  }

  return {
    end_date: formatDateOnly(endDate),
    start_date: formatDateOnly(addDays(endDate, -29)),
  };
}

/**
 * The 进展 page's 近 N 周: from the Monday N - 1 weeks before this week's
 * Monday, through today. The current week is the last, still-running one.
 *
 * @param weekCount - Number of weeks, this week included
 * @param today - Reference day, defaults to now (injectable for tests)
 * @returns Inclusive date-only range
 */
export function createTrailingWeeksRange(
  weekCount: number,
  today: Date = new Date(),
): AnalysisDateRange {
  const endDate = startOfDay(today);

  return {
    end_date: formatDateOnly(endDate),
    start_date: formatDateOnly(
      addDays(startOfWeek(endDate), -7 * (weekCount - 1)),
    ),
  };
}

/**
 * Formats a date as the date-only string the training endpoints expect.
 *
 * @param date - Local date
 * @returns YYYY-MM-DD
 */
export function formatDateOnly(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");

  return `${year}-${month}-${day}`;
}

/**
 * Formats a date-only string for prose (e.g. 6月27日).
 *
 * @param value - YYYY-MM-DD
 * @returns Localized short date, or the input when unparseable
 */
export function formatDisplayDate(value: string): string {
  const date = parseDateOnly(value);

  if (!date) {
    return value;
  }

  return date.toLocaleDateString("zh-CN", { day: "numeric", month: "short" });
}

/**
 * Formats a timestamp as a compact chart label (06/28).
 *
 * @param value - ISO timestamp or date-only string
 * @returns MM/DD, or the input when unparseable
 */
export function formatMonthDay(value: string): string {
  const date = value.length === 10 ? parseDateOnly(value) : new Date(value);

  if (!date || Number.isNaN(date.getTime())) {
    return value;
  }

  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");

  return `${month}/${day}`;
}

function parseDateOnly(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const [year = 0, month = 1, day = 1] = value.split("-").map(Number);

  return new Date(year, month - 1, day);
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * The first day (Monday, local midnight) of the week a date falls in. The one
 * place that decides where a week starts: the 进展 ranges, the 今天 week card
 * and the finish summary all call it.
 *
 * @param date - Any local date
 * @returns Monday of that date's Monday-to-Sunday week, at local midnight
 */
export function startOfWeek(date: Date): Date {
  const dayOffset = (date.getDay() - WEEK_START_DAY + 7) % 7;

  return addDays(startOfDay(date), -dayOffset);
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);

  next.setDate(next.getDate() + days);

  return next;
}
