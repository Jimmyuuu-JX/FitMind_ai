import { useEffect, useState } from "react";

import { getAthleteProfile } from "./athlete-profile-api";
import {
  getBodyMeasurements,
  getMenstrualOverview,
} from "./personal-tools-api";
import {
  addMonths,
  formatLocalDate,
  formatMonth,
} from "./personal-tools-model";
import {
  findLatestPeriodStart,
  formatMonthDay,
  summarizeAthleteProfile,
  summarizeLatestMeasurement,
} from "./profile-summary";

export interface ProfileSummaries {
  athlete: string | null;
  body: string | null;
  period: string | null;
}

const EMPTY: ProfileSummaries = { athlete: null, body: null, period: null };

/**
 * The short values at the right of the 身体 rows on 我的 (docs/UI_SPEC.md 4.7).
 *
 * Read each time `shouldLoad` turns on and whenever `reloadKey` changes, so a
 * value saved on a sub-page shows on the way back. Each row loads on its own;
 * one that fails shows nothing rather than a stale value.
 *
 * @param token - Auth token
 * @param shouldLoad - Whether the 我的 menu is on screen
 * @param reloadKey - Bump to read again while it stays on screen
 * @returns The three summaries, null where there is nothing to show
 */
export function useProfileSummaries(
  token: string | null,
  shouldLoad: boolean,
  reloadKey: number,
): ProfileSummaries {
  const [summaries, setSummaries] = useState<ProfileSummaries>(EMPTY);

  useEffect(() => {
    if (!shouldLoad || !token) {
      return;
    }

    let isActive = true;
    const update = (patch: Partial<ProfileSummaries>) => {
      if (isActive) {
        setSummaries((current) => ({ ...current, ...patch }));
      }
    };

    void getAthleteProfile(token)
      .then((state) =>
        update({ athlete: summarizeAthleteProfile(state.profile) }),
      )
      .catch(() => update({ athlete: null }));
    void getBodyMeasurements(token)
      .then((result) =>
        update({ body: summarizeLatestMeasurement(result.items) }),
      )
      .catch(() => update({ body: null }));
    void readLatestPeriodStart(token)
      .then((start) =>
        update({ period: start ? `上次 ${formatMonthDay(start)}` : null }),
      )
      .catch(() => update({ period: null }));

    return () => {
      isActive = false;
    };
  }, [reloadKey, shouldLoad, token]);

  return summaries;
}

/**
 * Start of the latest period up to today. Records are read a month at a time,
 * so last month is read too when this month has nothing yet, or when this
 * month's run starts on the 1st and may have begun earlier.
 */
async function readLatestPeriodStart(token: string): Promise<string | null> {
  const today = new Date();
  const todayKey = formatLocalDate(today);
  const thisMonth = await getMenstrualOverview(token, formatMonth(today));
  const start = findLatestPeriodStart(thisMonth.dates, todayKey);

  if (start !== null && !start.endsWith("-01")) {
    return start;
  }

  const lastMonth = await getMenstrualOverview(
    token,
    formatMonth(addMonths(today, -1)),
  );

  return findLatestPeriodStart(
    [...lastMonth.dates, ...thisMonth.dates],
    todayKey,
  );
}
