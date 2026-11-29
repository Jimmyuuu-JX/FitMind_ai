import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../db/weekly-volume-repository.js", () => ({
  getWeeklyVolume: vi.fn(),
}));

import { getWeeklyVolume } from "../../db/weekly-volume-repository.js";
import {
  buildWeeklyBuckets,
  countWeeklyBuckets,
  getUserWeeklyVolume,
  MAX_WEEKLY_VOLUME_BUCKETS,
} from "./weekly-volume-service.js";

const mockedGetWeeklyVolume = vi.mocked(getWeeklyVolume);
const USER_ID = "11111111-1111-4111-8111-111111111111";

describe("buildWeeklyBuckets", () => {
  it("starts every bucket 7 days after the previous one, from start_date", () => {
    // 2026-09-02 is a Wednesday: the server does not move it to a Monday.
    expect(
      buildWeeklyBuckets({ start_date: "2026-09-02", end_date: "2026-09-15" }),
    ).toEqual([
      { start_date: "2026-09-02", end_date: "2026-09-08" },
      { start_date: "2026-09-09", end_date: "2026-09-15" },
    ]);
  });

  it("cuts the last bucket at end_date, shorter than 7 days", () => {
    expect(
      buildWeeklyBuckets({ start_date: "2026-11-02", end_date: "2026-11-25" }),
    ).toEqual([
      { start_date: "2026-11-02", end_date: "2026-11-08" },
      { start_date: "2026-11-09", end_date: "2026-11-15" },
      { start_date: "2026-11-16", end_date: "2026-11-22" },
      { start_date: "2026-11-23", end_date: "2026-11-25" },
    ]);
  });

  it("makes a one-day range a single one-day bucket", () => {
    expect(
      buildWeeklyBuckets({ start_date: "2026-11-23", end_date: "2026-11-23" }),
    ).toEqual([{ start_date: "2026-11-23", end_date: "2026-11-23" }]);
  });

  it("crosses month, year and leap-day boundaries by calendar date", () => {
    const buckets = buildWeeklyBuckets({
      start_date: "2027-12-27",
      end_date: "2028-03-05",
    });

    expect(buckets[1]).toEqual({
      start_date: "2028-01-03",
      end_date: "2028-01-09",
    });
    // 2028 is a leap year: 02-28 + 6 days is 03-05, not 03-06.
    expect(buckets.at(-1)).toEqual({
      start_date: "2028-02-28",
      end_date: "2028-03-05",
    });
    expect(buckets).toHaveLength(10);
  });

  it("gives 12 buckets for the 进展 page's 12-week range", () => {
    // Monday 2026-09-07 is 11 weeks before Monday 2026-11-23; today is Wed.
    const buckets = buildWeeklyBuckets({
      start_date: "2026-09-07",
      end_date: "2026-11-25",
    });

    expect(buckets).toHaveLength(12);
    expect(buckets.at(-1)).toEqual({
      start_date: "2026-11-23",
      end_date: "2026-11-25",
    });
  });
});

describe("countWeeklyBuckets", () => {
  it("allows 371 days as 53 buckets and counts 372 as 54", () => {
    expect(
      countWeeklyBuckets({ start_date: "2026-01-01", end_date: "2027-01-06" }),
    ).toBe(MAX_WEEKLY_VOLUME_BUCKETS);
    expect(
      countWeeklyBuckets({ start_date: "2026-01-01", end_date: "2027-01-07" }),
    ).toBe(MAX_WEEKLY_VOLUME_BUCKETS + 1);
    expect(
      buildWeeklyBuckets({ start_date: "2026-01-01", end_date: "2027-01-06" }),
    ).toHaveLength(53);
  });
});

describe("getUserWeeklyVolume", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("asks once for every bucket and fills weeks without training with zeros", async () => {
    mockedGetWeeklyVolume.mockResolvedValueOnce([
      {
        start_date: "2026-11-09",
        workout_count: 2,
        set_count: 9,
        total_volume: "4210.50",
        first_workout_date: "2026-03-14",
      },
      {
        start_date: "2026-11-23",
        workout_count: 1,
        set_count: 3,
        total_volume: 0,
        first_workout_date: "2026-03-14",
      },
    ]);

    const result = await getUserWeeklyVolume(USER_ID, {
      start_date: "2026-11-02",
      end_date: "2026-11-25",
    });

    expect(mockedGetWeeklyVolume).toHaveBeenCalledTimes(1);
    expect(mockedGetWeeklyVolume).toHaveBeenCalledWith({
      userId: USER_ID,
      buckets: buildWeeklyBuckets({
        start_date: "2026-11-02",
        end_date: "2026-11-25",
      }),
    });
    expect(result).toEqual({
      range: { start_date: "2026-11-02", end_date: "2026-11-25" },
      first_workout_date: "2026-03-14",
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
          set_count: 9,
          total_volume: 4210.5,
        },
        {
          start_date: "2026-11-16",
          end_date: "2026-11-22",
          workout_count: 0,
          set_count: 0,
          total_volume: 0,
        },
        {
          start_date: "2026-11-23",
          end_date: "2026-11-25",
          workout_count: 1,
          set_count: 3,
          total_volume: 0,
        },
      ],
    });
  });

  it("refuses a row for a bucket it did not ask for instead of dropping it", async () => {
    mockedGetWeeklyVolume.mockResolvedValueOnce([
      {
        start_date: "2026-11-03",
        workout_count: 1,
        set_count: 1,
        total_volume: 100,
        first_workout_date: "2026-11-02",
      },
    ]);

    await expect(
      getUserWeeklyVolume(USER_ID, {
        start_date: "2026-11-02",
        end_date: "2026-11-08",
      }),
    ).rejects.toThrow(/outside the request/);
  });

  it("refuses a malformed volume instead of reporting it as a number", async () => {
    mockedGetWeeklyVolume.mockResolvedValueOnce([
      {
        start_date: "2026-11-02",
        workout_count: 1,
        set_count: 1,
        total_volume: "not-a-number",
        first_workout_date: "2026-11-02",
      },
    ]);

    await expect(
      getUserWeeklyVolume(USER_ID, {
        start_date: "2026-11-02",
        end_date: "2026-11-08",
      }),
    ).rejects.toThrow();
  });

  it("reports first_workout_date as null before the user ever trained", async () => {
    mockedGetWeeklyVolume.mockResolvedValueOnce([
      {
        start_date: "2026-11-02",
        workout_count: 0,
        set_count: 0,
        total_volume: 0,
        first_workout_date: null,
      },
    ]);

    await expect(
      getUserWeeklyVolume(USER_ID, {
        start_date: "2026-11-02",
        end_date: "2026-11-08",
      }),
    ).resolves.toMatchObject({ first_workout_date: null });
  });

  it("refuses a malformed first_workout_date instead of passing it on", async () => {
    mockedGetWeeklyVolume.mockResolvedValueOnce([
      {
        start_date: "2026-11-02",
        workout_count: 1,
        set_count: 1,
        total_volume: 100,
        first_workout_date: "2026-11-02T08:00:00Z",
      },
    ]);

    await expect(
      getUserWeeklyVolume(USER_ID, {
        start_date: "2026-11-02",
        end_date: "2026-11-08",
      }),
    ).rejects.toThrow();
  });
});
