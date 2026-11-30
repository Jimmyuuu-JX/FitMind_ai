import { useEffect, useState } from "react";

import {
  dismissWeeklyReportDigest,
  getWeeklyReportDigest,
  type WeeklyReportDigest,
} from "./weekly-report-digest-api";

export interface UseWeeklyReportDigestResult {
  /** The report to show; null when there is none, or it was closed. */
  digest: WeeklyReportDigest | null;
  /**
   * Resolves true once the server has closed the report; on false the card
   * stays and the caller says so.
   */
  dismiss: () => Promise<boolean>;
  isDismissing: boolean;
}

/**
 * Loads this week's report for the coach's first screen. A report that cannot
 * be read is simply not shown.
 *
 * @param token - In-memory auth token
 * @returns The report, and closing it
 */
export function useWeeklyReportDigest(
  token: string | null,
): UseWeeklyReportDigestResult {
  const [digest, setDigest] = useState<WeeklyReportDigest | null>(null);
  const [isDismissing, setIsDismissing] = useState(false);

  useEffect(() => {
    if (!token) {
      setDigest(null);
      return;
    }

    let isActive = true;

    getWeeklyReportDigest(token)
      .then((nextDigest) => {
        if (isActive) {
          setDigest(nextDigest);
        }
      })
      .catch(() => {
        if (isActive) {
          setDigest(null);
        }
      });

    return () => {
      isActive = false;
    };
  }, [token]);

  async function dismiss(): Promise<boolean> {
    if (digest === null) {
      return true;
    }

    if (!token) {
      return false;
    }

    setIsDismissing(true);

    try {
      await dismissWeeklyReportDigest(token, digest.id);
      setDigest(null);
      return true;
    } catch {
      return false;
    } finally {
      setIsDismissing(false);
    }
  }

  return { digest, dismiss, isDismissing };
}
