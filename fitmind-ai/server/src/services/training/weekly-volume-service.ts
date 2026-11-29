import { z } from "zod";

import {
  getWeeklyVolume,
  type WeeklyVolumeBucket,
} from "../../db/weekly-volume-repository.js";

/** Longest series one request may ask for: a year of weeks. */
export const MAX_WEEKLY_VOLUME_BUCKETS = 53;

const BUCKET_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface WeeklyVolumeRangeDto {
  start_date: string;
  end_date: string;
}

export interface WeeklyVolumeWeekDto {
  start_date: string;
  end_date: string;
  workout_count: number;
  set_count: number;
  total_volume: number;
}

export interface WeeklyVolumeResponseData {
  range: WeeklyVolumeRangeDto;
  /** Day of the user's earliest workout of all time; null before any. */
  first_workout_date: string | null;
  weeks: WeeklyVolumeWeekDto[];
}

/** PostgreSQL `numeric` arrives as a decimal string through `pg`. */
const numericSchema = z
  .union([
    z.number(),
    z
      .string()
      .regex(/^\d+(\.\d+)?$/)
      .transform(Number),
  ])
  .pipe(z.number().nonnegative());

const dateOnlySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const rowSchema = z.object({
  start_date: dateOnlySchema,
  workout_count: z.number().int().nonnegative(),
  set_count: z.number().int().nonnegative(),
  total_volume: numericSchema,
  first_workout_date: dateOnlySchema.nullable(),
});

function toUtcMs(dateOnly: string): number {
  const [year, month, day] = dateOnly.split("-").map(Number);

  return Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1);
}

function fromUtcMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Count the 7-day buckets an inclusive date range splits into.
 *
 * @param range - Valid inclusive date-only range, start on or before end
 * @returns Number of buckets, the last one possibly shorter than 7 days
 */
export function countWeeklyBuckets(range: WeeklyVolumeRangeDto): number {
  const days = (toUtcMs(range.end_date) - toUtcMs(range.start_date)) / DAY_MS;

  return Math.floor(days / BUCKET_DAYS) + 1;
}

/**
 * Split an inclusive date range into 7-day buckets starting at `start_date`.
 *
 * The server does not decide which weekday a week starts on: the caller's
 * `start_date` is the first day of the first bucket. The last bucket ends at
 * `end_date` and may be shorter than 7 days.
 *
 * @param range - Valid inclusive date-only range, start on or before end
 * @returns Buckets ordered oldest first
 */
export function buildWeeklyBuckets(
  range: WeeklyVolumeRangeDto,
): WeeklyVolumeBucket[] {
  const endMs = toUtcMs(range.end_date);
  const buckets: WeeklyVolumeBucket[] = [];

  for (
    let startMs = toUtcMs(range.start_date);
    startMs <= endMs;
    startMs += BUCKET_DAYS * DAY_MS
  ) {
    buckets.push({
      start_date: fromUtcMs(startMs),
      end_date: fromUtcMs(
        Math.min(startMs + (BUCKET_DAYS - 1) * DAY_MS, endMs),
      ),
    });
  }

  return buckets;
}

/**
 * Build per-week workout, set and volume totals for the authenticated user.
 *
 * Every bucket in the range is returned, oldest first; a week without
 * training reports zeros. Each bucket's numbers equal `/api/training/summary`
 * `totals` for the same dates. `first_workout_date` lets the client tell the
 * weeks before the user ever trained from weeks they skipped.
 *
 * @param userId - Authenticated user id
 * @param range - Validated inclusive date-only range
 * @returns API response payload for the weekly-volume endpoint
 */
export async function getUserWeeklyVolume(
  userId: string,
  range: WeeklyVolumeRangeDto,
): Promise<WeeklyVolumeResponseData> {
  const buckets = buildWeeklyBuckets(range);
  const rows = await getWeeklyVolume({ userId, buckets });
  const byStart = new Map<string, z.infer<typeof rowSchema>>();
  let firstWorkoutDate: string | null = null;

  for (const row of rows) {
    const parsed = rowSchema.parse(row);

    if (!buckets.some((bucket) => bucket.start_date === parsed.start_date)) {
      throw new Error(
        `Weekly volume returned a bucket outside the request: ${parsed.start_date}`,
      );
    }

    byStart.set(parsed.start_date, parsed);
    firstWorkoutDate = parsed.first_workout_date;
  }

  return {
    range,
    first_workout_date: firstWorkoutDate,
    weeks: buckets.map((bucket) => {
      const row = byStart.get(bucket.start_date);

      return {
        start_date: bucket.start_date,
        end_date: bucket.end_date,
        workout_count: row?.workout_count ?? 0,
        set_count: row?.set_count ?? 0,
        total_volume: row?.total_volume ?? 0,
      };
    }),
  };
}
