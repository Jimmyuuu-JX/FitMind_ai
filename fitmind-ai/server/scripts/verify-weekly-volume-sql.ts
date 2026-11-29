/**
 * Checks GET /api/training/weekly-volume's SQL against an allowlisted local
 * PostgreSQL: every bucket must equal the training summary's `totals` for the
 * same dates, only the owner's workouts may count, the bucket boundaries
 * must fall on the same half-open days as the summary, and
 * `first_workout_date` must be the owner's own earliest workout day.
 *
 * It deliberately ignores DATABASE_URL and deletes only the probe rows it
 * creates.
 *
 * CONSENT_SQL_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:55432/fitmind_migtest \
 *   pnpm --filter @fitmind/server run verify:weekly-volume-sql
 */
import { createRequire } from "node:module";

import { resolveTestDatabaseUrl } from "../src/db/test-database-url.js";
import { getTrainingSummary } from "../src/db/training-summary-repository.js";
import { getWeeklyVolume } from "../src/db/weekly-volume-repository.js";
import { buildWeeklyBuckets } from "../src/services/training/weekly-volume-service.js";

const require = createRequire(import.meta.url);
const { Pool } = require("pg") as {
  Pool: new (config: ReturnType<typeof resolveTestDatabaseUrl>) => {
    query: (
      sql: string,
      params?: readonly unknown[],
    ) => Promise<{ rows: unknown[] }>;
    end: () => Promise<void>;
  };
};

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
  console.log(`  PASS  ${message}`);
}

/** Local wall-clock timestamps, read in the session time zone like the SQL. */
const OWNER_WORKOUTS: Array<{ at: string; sets: Array<[number, number]> }> = [
  // Before the range: must not count anywhere.
  { at: "2026-09-06 23:59:59", sets: [[100, 5]] },
  // First bucket's first instant.
  {
    at: "2026-09-07 00:00:00",
    sets: [
      [60, 10],
      [62.5, 8],
    ],
  },
  // First bucket's last instant (Sunday 23:59:59).
  { at: "2026-09-13 23:59:59", sets: [[80, 5]] },
  // Second bucket's first instant, and a bodyweight set worth 0 kg.
  {
    at: "2026-09-14 00:00:00",
    sets: [
      [0, 12],
      [40, 10],
    ],
  },
  // Third bucket is left empty on purpose.
  // Two sessions the same day in the fourth bucket.
  { at: "2026-09-28 07:30:00", sets: [[77.5, 5]] },
  {
    at: "2026-09-28 18:00:00",
    sets: [
      [77.5, 5],
      [75, 6],
    ],
  },
  // Last, partial bucket (2026-11-23 .. 2026-11-25).
  { at: "2026-11-25 21:00:00", sets: [[90, 3]] },
  // The day after end_date: must not count.
  { at: "2026-11-26 00:00:00", sets: [[120, 1]] },
];

async function main() {
  const pool = new Pool(resolveTestDatabaseUrl(process.env));
  const userIds: string[] = [];
  let exerciseId: string | null = null;
  const stamp = Date.now();

  try {
    for (const label of ["owner", "other"]) {
      const user = await pool.query(
        `INSERT INTO users (email, password_hash, display_name)
         VALUES ($1, 'hash', 'Weekly volume probe') RETURNING id`,
        [`weekly-volume-${label}-${stamp}@example.com`],
      );
      userIds.push((user.rows[0] as { id: string }).id);
    }
    const [ownerId, otherId] = userIds as [string, string];

    const exercise = await pool.query(
      `INSERT INTO exercises (code, name_en, name_zh)
       VALUES ($1, 'Weekly Volume Probe', '周容量探针') RETURNING id`,
      [`weekly_volume_probe_${stamp}`],
    );
    exerciseId = (exercise.rows[0] as { id: string }).id;

    async function addWorkout(
      userId: string,
      at: string,
      sets: Array<[number, number]>,
    ): Promise<void> {
      const workout = await pool.query(
        `INSERT INTO workouts (user_id, performed_at)
         VALUES ($1, $2::timestamp::timestamptz) RETURNING id`,
        [userId, at],
      );
      const workoutId = (workout.rows[0] as { id: string }).id;

      for (const [index, [weight, reps]] of sets.entries()) {
        await pool.query(
          `INSERT INTO sets (workout_id, exercise_id, set_index, reps, weight_kg)
           VALUES ($1, $2, $3, $4, $5)`,
          [workoutId, exerciseId, index + 1, reps, weight],
        );
      }
    }

    for (const workout of OWNER_WORKOUTS) {
      await addWorkout(ownerId, workout.at, workout.sets);
    }
    // Another user's heavy sessions in the same weeks, and an earlier start.
    await addWorkout(otherId, "2026-08-01 09:00:00", [[200, 10]]);
    await addWorkout(otherId, "2026-09-07 09:00:00", [[200, 10]]);
    await addWorkout(otherId, "2026-09-21 09:00:00", [[200, 10]]);
    await addWorkout(otherId, "2026-11-24 09:00:00", [[200, 10]]);

    const range = { start_date: "2026-09-07", end_date: "2026-11-25" };
    const buckets = buildWeeklyBuckets(range);
    const rows = await getWeeklyVolume({ userId: ownerId, buckets }, pool);
    const byStart = new Map(rows.map((row) => [row.start_date, row] as const));

    console.log("\n[1] every bucket equals the summary totals for its dates");
    assert(buckets.length === 12, "12 buckets for the 进展 page range");
    for (const bucket of buckets) {
      const summary = await getTrainingSummary(
        {
          userId: ownerId,
          startDate: bucket.start_date,
          endDate: bucket.end_date,
        },
        pool,
      );
      const row = byStart.get(bucket.start_date);
      const weekly = {
        workout_count: row?.workout_count ?? 0,
        set_count: row?.set_count ?? 0,
        total_volume: Number(row?.total_volume ?? 0),
      };
      const totals = {
        workout_count: summary.totals.workout_count,
        set_count: summary.totals.set_count,
        total_volume: Number(summary.totals.total_volume),
      };
      assert(
        JSON.stringify(weekly) === JSON.stringify(totals),
        `${bucket.start_date}..${bucket.end_date} ${JSON.stringify(weekly)} = summary ${JSON.stringify(totals)}`,
      );
    }

    console.log("\n[2] boundaries, empty weeks and the partial last bucket");
    assert(
      byStart.get("2026-09-07")?.workout_count === 2,
      "Monday 00:00 and Sunday 23:59:59 both land in the first bucket; the day before does not",
    );
    assert(
      byStart.get("2026-09-14")?.set_count === 2 &&
        Number(byStart.get("2026-09-14")?.total_volume) === 400,
      "the next Monday 00:00 opens the second bucket; a 0 kg set adds 0 kg",
    );
    assert(
      rows.length === buckets.length &&
        byStart.get("2026-09-21")?.workout_count === 0 &&
        byStart.get("2026-09-21")?.set_count === 0 &&
        Number(byStart.get("2026-09-21")?.total_volume) === 0,
      "every bucket has a row; the empty third week is all zeros",
    );
    assert(
      byStart.get("2026-09-28")?.workout_count === 2,
      "two sessions on one day count as two workouts",
    );
    assert(
      buckets.at(-1)?.end_date === "2026-11-25" &&
        byStart.get("2026-11-23")?.workout_count === 1,
      "the last bucket stops at end_date and excludes the next day",
    );

    console.log("\n[3] only the owner's workouts count");
    const otherRows = await getWeeklyVolume({ userId: otherId, buckets }, pool);
    assert(
      otherRows
        .filter((row) => row.workout_count > 0)
        .map((row) => row.start_date)
        .join() === "2026-09-07,2026-09-21,2026-11-23",
      "the other user sees only their own three weeks",
    );
    assert(
      Number(byStart.get("2026-09-07")?.total_volume) === 600 + 500 + 400,
      "the other user's 2000 kg set is not in the owner's first week",
    );

    console.log("\n[4] first_workout_date is the owner's own earliest day");
    assert(
      rows.every((row) => row.first_workout_date === "2026-09-06"),
      "the owner's 2026-09-06 23:59:59 session, outside the range, is their first day",
    );
    assert(
      otherRows.every((row) => row.first_workout_date === "2026-08-01"),
      "the other user's earlier start does not leak into the owner's answer",
    );
    const neverId = (
      (
        await pool.query(
          `INSERT INTO users (email, password_hash, display_name)
           VALUES ($1, 'hash', 'Weekly volume probe') RETURNING id`,
          [`weekly-volume-never-${stamp}@example.com`],
        )
      ).rows[0] as { id: string }
    ).id;
    userIds.push(neverId);
    const neverRows = await getWeeklyVolume({ userId: neverId, buckets }, pool);
    assert(
      neverRows.length === buckets.length &&
        neverRows.every((row) => row.first_workout_date === null),
      "an account that never trained gets null on every bucket",
    );

    console.log("\nALL WEEKLY-VOLUME SQL CHECKS PASSED\n");
  } finally {
    if (userIds.length > 0) {
      await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
        userIds,
      ]);
    }
    if (exerciseId !== null) {
      await pool.query("DELETE FROM exercises WHERE id = $1", [exerciseId]);
    }
    await pool.end();
  }
}

await main();
