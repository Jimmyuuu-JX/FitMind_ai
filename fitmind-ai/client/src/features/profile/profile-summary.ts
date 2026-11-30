import type { BodyMeasurementDto } from "../../../../shared/src/personal-tools";

import { GOAL_LABEL, type AthleteProfile } from "./athlete-profile-api";
import { formatLocalDate } from "./personal-tools-model";

/**
 * The value at the right of 训练档案 on 我的: goal and days a week.
 *
 * @param profile - Saved profile, or null when there is none
 * @returns e.g. 增肌 · 每周 3 练, or null with no profile
 */
export function summarizeAthleteProfile(
  profile: AthleteProfile | null,
): string | null {
  return profile
    ? `${GOAL_LABEL[profile.goal]} · 每周 ${profile.weeklyDays} 练`
    : null;
}

/**
 * The value at the right of 身体数据: the latest day's weight, or that day's
 * date when it has no weight.
 *
 * @param items - Saved measurements, in any order
 * @returns e.g. 72.4 公斤 or 11月28日, or null with nothing saved
 */
export function summarizeLatestMeasurement(
  items: BodyMeasurementDto[],
): string | null {
  const latest = items.reduce<BodyMeasurementDto | null>(
    (current, item) =>
      current === null || item.measuredOn > current.measuredOn ? item : current,
    null,
  );

  if (latest === null) {
    return null;
  }

  return latest.weightKg === null
    ? formatMonthDay(latest.measuredOn)
    : `${latest.weightKg.toFixed(1)} 公斤`;
}

/**
 * First day of the most recent run of marked period days up to today; days
 * marked ahead of today are left out.
 *
 * @param dates - Marked days as YYYY-MM-DD, in any order
 * @param todayKey - Today as YYYY-MM-DD
 * @returns Start of the latest run, or null when nothing up to today is marked
 */
export function findLatestPeriodStart(
  dates: string[],
  todayKey: string,
): string | null {
  const past = [...new Set(dates)].filter((date) => date <= todayKey).sort();
  let start = past.at(-1) ?? null;

  for (let index = past.length - 2; index >= 0 && start !== null; index -= 1) {
    const candidate = past[index];

    if (candidate === undefined || nextDayKey(candidate) !== start) {
      break;
    }
    start = candidate;
  }

  return start;
}

/** 11月25日 from YYYY-MM-DD, read straight from the key so no zone shifts it. */
export function formatMonthDay(dateKey: string): string {
  const [, month, day] = dateKey.split("-");

  return month && day ? `${Number(month)}月${Number(day)}日` : dateKey;
}

function nextDayKey(dateKey: string): string {
  const date = new Date(`${dateKey}T00:00:00`);
  date.setDate(date.getDate() + 1);

  return formatLocalDate(date);
}
