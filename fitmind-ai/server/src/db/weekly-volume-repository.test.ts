import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it, vi } from "vitest";

import { getWeeklyVolume } from "./weekly-volume-repository.js";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const here = dirname(fileURLToPath(import.meta.url));

function fakePool(rows: unknown[] = []) {
  return { query: vi.fn().mockResolvedValue({ rows }) };
}

/** Collapse whitespace so SQL fragments compare by content, not layout. */
function squash(sql: string): string {
  return sql.replace(/\s+/g, " ").trim();
}

describe("getWeeklyVolume", () => {
  const buckets = [
    { start_date: "2026-11-02", end_date: "2026-11-08" },
    { start_date: "2026-11-09", end_date: "2026-11-15" },
    { start_date: "2026-11-16", end_date: "2026-11-18" },
  ];

  it("answers every bucket with one query, whatever the number of weeks", async () => {
    const pool = fakePool();

    await getWeeklyVolume({ userId: USER_ID, buckets }, pool);

    expect(pool.query).toHaveBeenCalledTimes(1);
    expect(pool.query.mock.calls[0]?.[1]).toEqual([
      USER_ID,
      ["2026-11-02", "2026-11-09", "2026-11-16"],
      ["2026-11-08", "2026-11-15", "2026-11-18"],
    ]);
  });

  it("only reads the authenticated user's workouts", async () => {
    const pool = fakePool();

    await getWeeklyVolume({ userId: USER_ID, buckets }, pool);

    const sql = squash(String(pool.query.mock.calls[0]?.[0]));
    expect(sql).toContain("LEFT JOIN workouts w ON w.user_id = $1");
    // The all-time first workout is the same user's, not anyone's.
    expect(sql).toContain(
      "SELECT to_char(MIN(earliest.performed_at)::date, 'YYYY-MM-DD') FROM workouts earliest WHERE earliest.user_id = $1",
    );
    // The user id is the only scalar parameter; nothing else can widen it.
    expect(sql).not.toMatch(/\$4/);
  });

  it("uses the summary's performed_at boundaries and zero-for-null volume", async () => {
    const pool = fakePool();

    await getWeeklyVolume({ userId: USER_ID, buckets }, pool);

    const sql = squash(String(pool.query.mock.calls[0]?.[0]));
    const summarySource = squash(
      readFileSync(join(here, "training-summary-repository.ts"), "utf8"),
    );

    // Same half-open day boundaries as /api/training/summary …
    expect(summarySource).toContain("w.performed_at >= $2::date");
    expect(summarySource).toContain(
      "w.performed_at < ($3::date + INTERVAL '1 day')",
    );
    expect(sql).toContain("w.performed_at >= b.start_date");
    expect(sql).toContain("w.performed_at < (b.end_date + INTERVAL '1 day')");
    expect(sql).toContain("unnest($2::date[], $3::date[])");
    // … and the same volume expression.
    expect(sql).toContain(
      "SUM((COALESCE(s.weight_kg, 0) + COALESCE(s.left_weight_kg, 0)) * COALESCE(s.reps, 0))",
    );
    expect(summarySource).toContain("COALESCE(s.reps, 0) AS reps");
    expect(summarySource).toContain(
      "(COALESCE(s.weight_kg, 0) + COALESCE(s.left_weight_kg, 0)) AS load_kg",
    );
  });

  it("skips the database when there is nothing to ask", async () => {
    const pool = fakePool();

    await expect(
      getWeeklyVolume({ userId: USER_ID, buckets: [] }, pool),
    ).resolves.toEqual([]);
    expect(pool.query).not.toHaveBeenCalled();
  });
});
