import { createDbPool } from "./pool.js";

interface DbPoolLike {
  query: (
    sql: string,
    params?: readonly unknown[],
  ) => Promise<{ rows: unknown[] }>;
  end?: () => Promise<void>;
}

/** One bucket; a bucket without workouts reports zeros. */
export interface WeeklyVolumeRow {
  start_date: string;
  workout_count: number;
  set_count: number;
  total_volume: string | number;
  /** The user's earliest workout day of all time, the same on every row. */
  first_workout_date: string | null;
}

export interface WeeklyVolumeBucket {
  start_date: string;
  end_date: string;
}

export interface WeeklyVolumeFilters {
  userId: string;
  buckets: readonly WeeklyVolumeBucket[];
}

/**
 * Aggregate workouts, sets and volume per date bucket in one query.
 *
 * @param filters - Authenticated user id and inclusive date-only buckets
 * @param pool - Optional shared database pool
 * @returns One row per bucket, oldest first, keyed by its start date
 *
 * @remarks
 * Each bucket uses exactly the boundaries of `getTrainingSummary`:
 * `performed_at >= start_date::date` and
 * `performed_at < (end_date::date + INTERVAL '1 day')`, with `weight_kg` and
 * `reps` coalesced to zero. So a bucket's numbers equal the summary `totals`
 * for the same dates. Buckets come in as two parallel date arrays, so the
 * number of round trips does not grow with the number of weeks.
 */
export async function getWeeklyVolume(
  filters: WeeklyVolumeFilters,
  pool?: DbPoolLike,
): Promise<WeeklyVolumeRow[]> {
  if (filters.buckets.length === 0) {
    return [];
  }

  const activePool = pool ?? createDbPool();
  const ownsPool = pool === undefined;

  try {
    const result = await activePool.query(
      `
        WITH buckets AS (
          SELECT bucket.start_date, bucket.end_date
          FROM unnest($2::date[], $3::date[]) AS bucket(start_date, end_date)
        ),
        bucket_workouts AS (
          SELECT
            b.start_date,
            w.id AS workout_id
          FROM buckets b
          LEFT JOIN workouts w
            ON w.user_id = $1
           AND w.performed_at >= b.start_date
           AND w.performed_at < (b.end_date + INTERVAL '1 day')
        )
        SELECT
          to_char(bw.start_date, 'YYYY-MM-DD') AS start_date,
          COUNT(DISTINCT bw.workout_id)::int AS workout_count,
          COUNT(s.id)::int AS set_count,
          COALESCE(
            SUM((COALESCE(s.weight_kg, 0) + COALESCE(s.left_weight_kg, 0)) * COALESCE(s.reps, 0)),
            0
          )::numeric AS total_volume,
          (
            SELECT to_char(MIN(earliest.performed_at)::date, 'YYYY-MM-DD')
            FROM workouts earliest
            WHERE earliest.user_id = $1
          ) AS first_workout_date
        FROM bucket_workouts bw
        LEFT JOIN sets s ON s.workout_id = bw.workout_id
        GROUP BY bw.start_date
        ORDER BY bw.start_date ASC
      `,
      [
        filters.userId,
        filters.buckets.map((bucket) => bucket.start_date),
        filters.buckets.map((bucket) => bucket.end_date),
      ],
    );

    return result.rows as WeeklyVolumeRow[];
  } finally {
    if (ownsPool) {
      await activePool.end?.();
    }
  }
}
