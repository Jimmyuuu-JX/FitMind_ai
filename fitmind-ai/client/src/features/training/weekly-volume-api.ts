import { requestJson } from "../../services/http-client";

export interface WeeklyVolumeWeek {
  start_date: string;
  end_date: string;
  workout_count: number;
  set_count: number;
  total_volume: number;
}

export interface WeeklyVolumeResponse {
  range: { start_date: string; end_date: string };
  /** Day of the user's first workout ever; null before any. */
  first_workout_date: string | null;
  weeks: WeeklyVolumeWeek[];
}

/**
 * Loads 7-day buckets from `start_date` to `end_date` in one request
 * (docs/api-contract.md, GET /api/training/weekly-volume).
 *
 * @param token - In-memory auth token
 * @param query - Inclusive date-only range; the first bucket starts on its start
 * @returns Every bucket, oldest first, weeks without training as zeros
 */
export async function getWeeklyVolume(
  token: string,
  query: { endDate: string; startDate: string },
): Promise<WeeklyVolumeResponse> {
  const searchParams = new URLSearchParams({
    end_date: query.endDate,
    start_date: query.startDate,
  });

  return requestJson<WeeklyVolumeResponse>(
    `/api/training/weekly-volume?${searchParams.toString()}`,
    { token },
  );
}
