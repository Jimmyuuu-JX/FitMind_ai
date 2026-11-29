import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * GET /api/training/weekly-volume over real HTTP, with only the database,
 * the token check and the consent lookup replaced. Everything in between —
 * routing, the auth gate, zod validation, the error envelope and the service
 * — is the production path.
 */
vi.mock("../services/auth/jwt.js", () => ({
  signJwt: vi.fn(),
  verifyJwt: vi.fn(),
}));

vi.mock("../services/auth/consent-service.js", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../services/auth/consent-service.js")
    >();

  return { ...actual, getPendingConsents: vi.fn() };
});

vi.mock("../db/weekly-volume-repository.js", () => ({
  getWeeklyVolume: vi.fn(),
}));

import { createApp } from "../app.js";
import { getWeeklyVolume } from "../db/weekly-volume-repository.js";
import { createAiRateLimiter } from "../services/assistant/ai-rate-limiter.js";
import { getPendingConsents } from "../services/auth/consent-service.js";
import { verifyJwt } from "../services/auth/jwt.js";

const mockedVerifyJwt = vi.mocked(verifyJwt);
const mockedPendingConsents = vi.mocked(getPendingConsents);
const mockedGetWeeklyVolume = vi.mocked(getWeeklyVolume);

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";

describe("GET /api/training/weekly-volume", () => {
  const app = createApp({
    authRateLimiter: createAiRateLimiter({
      perMinute: 1_000,
      perDay: 100_000,
      now: () => 0,
    }),
  });
  const server = app.listen(0);

  afterAll(() => {
    server.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockedPendingConsents.mockResolvedValue([]);
    mockedGetWeeklyVolume.mockResolvedValue([]);
  });

  async function request(path: string, userId: string | null = USER_A) {
    const address = server.address();

    if (address === null || typeof address === "string") {
      throw new Error("Expected the test server to bind to a TCP port");
    }

    if (userId) {
      mockedVerifyJwt.mockResolvedValue({ userId });
    }

    const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
      headers: userId ? { authorization: "Bearer any-token" } : {},
    });

    return { status: response.status, payload: await response.json() };
  }

  it("refuses an unauthenticated request before touching the database", async () => {
    const result = await request(
      "/api/training/weekly-volume?start_date=2026-11-02&end_date=2026-11-08",
      null,
    );

    expect(result.status).toBe(401);
    expect(mockedGetWeeklyVolume).not.toHaveBeenCalled();
  });

  it("refuses an account that still owes a consent, like the summary", async () => {
    mockedPendingConsents.mockResolvedValue([
      { consent_type: "cross_border_transfer", policy_version: "2026-08-07" },
    ]);

    const result = await request(
      "/api/training/weekly-volume?start_date=2026-11-02&end_date=2026-11-08",
    );

    expect(result.status).toBe(403);
    expect(result.payload).toMatchObject({
      error: { code: "CONSENT_REQUIRED" },
    });
    expect(mockedGetWeeklyVolume).not.toHaveBeenCalled();
  });

  it.each([
    ["missing start_date", "end_date=2026-11-08"],
    ["missing end_date", "start_date=2026-11-02"],
    ["no parameters", ""],
    ["a non-date", "start_date=2026-11-02&end_date=next-week"],
    ["a slash date", "start_date=2026/11/02&end_date=2026-11-08"],
    ["an impossible date", "start_date=2026-02-30&end_date=2026-03-08"],
    ["start after end", "start_date=2026-11-09&end_date=2026-11-08"],
    ["54 buckets (372 days)", "start_date=2026-01-01&end_date=2027-01-07"],
  ])("answers %s with 400 VALIDATION_ERROR", async (_label, query) => {
    const result = await request(`/api/training/weekly-volume?${query}`);

    expect(result.status).toBe(400);
    expect(result.payload).toMatchObject({
      ok: false,
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed.",
      },
    });
    expect(mockedGetWeeklyVolume).not.toHaveBeenCalled();
  });

  it("formats a validation failure exactly like /api/training/summary", async () => {
    const query = "start_date=2026-11-09&end_date=2026-11-08";
    const weekly = await request(`/api/training/weekly-volume?${query}`);
    const summary = await request(`/api/training/summary?${query}`);

    expect(weekly.status).toBe(summary.status);
    expect(weekly.payload).toEqual(summary.payload);
  });

  it("accepts the longest range, 53 buckets (371 days)", async () => {
    const result = await request(
      "/api/training/weekly-volume?start_date=2026-01-01&end_date=2027-01-06",
    );

    expect(result.status).toBe(200);
    expect(result.payload.data.weeks).toHaveLength(53);
    expect(result.payload.data.weeks.at(-1)).toMatchObject({
      start_date: "2026-12-31",
      end_date: "2027-01-06",
    });
  });

  it("returns every week oldest first, the empty ones as zeros, the last cut at end_date", async () => {
    mockedGetWeeklyVolume.mockResolvedValue([
      {
        start_date: "2026-11-09",
        workout_count: 2,
        set_count: 8,
        total_volume: "3150.00",
        first_workout_date: "2026-04-06",
      },
    ]);

    const result = await request(
      "/api/training/weekly-volume?start_date=2026-11-02&end_date=2026-11-18",
    );

    expect(result.status).toBe(200);
    expect(result.payload).toEqual({
      ok: true,
      data: {
        range: { start_date: "2026-11-02", end_date: "2026-11-18" },
        first_workout_date: "2026-04-06",
        weeks: [
          {
            start_date: "2026-11-02",
            end_date: "2026-11-08",
            workout_count: 0,
            set_count: 0,
            total_volume: 0,
          },
          {
            start_date: "2026-11-09",
            end_date: "2026-11-15",
            workout_count: 2,
            set_count: 8,
            total_volume: 3150,
          },
          {
            start_date: "2026-11-16",
            end_date: "2026-11-18",
            workout_count: 0,
            set_count: 0,
            total_volume: 0,
          },
        ],
      },
    });
  });

  it("reads only the token's user, ignoring a user_id in the query", async () => {
    await request(
      `/api/training/weekly-volume?start_date=2026-11-02&end_date=2026-11-08&user_id=${USER_B}`,
      USER_A,
    );
    await request(
      "/api/training/weekly-volume?start_date=2026-11-02&end_date=2026-11-08",
      USER_B,
    );

    expect(mockedGetWeeklyVolume).toHaveBeenCalledTimes(2);
    expect(mockedGetWeeklyVolume.mock.calls[0]?.[0].userId).toBe(USER_A);
    expect(mockedGetWeeklyVolume.mock.calls[1]?.[0].userId).toBe(USER_B);
  });
});
