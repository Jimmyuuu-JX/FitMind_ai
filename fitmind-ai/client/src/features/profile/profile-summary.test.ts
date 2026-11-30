import { describe, expect, it } from "vitest";

import type { BodyMeasurementDto } from "../../../../shared/src/personal-tools";

import {
  findLatestPeriodStart,
  formatMonthDay,
  summarizeAthleteProfile,
  summarizeLatestMeasurement,
} from "./profile-summary";

function measurement(
  measuredOn: string,
  weightKg: number | null,
): BodyMeasurementDto {
  return { id: measuredOn, measuredOn, weightKg } as BodyMeasurementDto;
}

describe("summarizeAthleteProfile", () => {
  it("reads goal and days a week", () => {
    expect(
      summarizeAthleteProfile({
        availableEquipment: [],
        goal: "hypertrophy",
        injuryConstraints: [],
        updatedAt: "2026-11-01T00:00:00Z",
        weeklyDays: 3,
      }),
    ).toBe("增肌 · 每周 3 练");
  });

  it("says nothing without a profile", () => {
    expect(summarizeAthleteProfile(null)).toBeNull();
  });
});

describe("summarizeLatestMeasurement", () => {
  it("shows the latest day's weight whatever order the list comes in", () => {
    expect(
      summarizeLatestMeasurement([
        measurement("2026-11-02", 73),
        measurement("2026-11-20", 72.4),
        measurement("2026-11-10", 72.8),
      ]),
    ).toBe("72.4 公斤");
  });

  it("falls back to the date when the latest day has no weight", () => {
    expect(
      summarizeLatestMeasurement([
        measurement("2026-11-02", 73),
        measurement("2026-11-28", null),
      ]),
    ).toBe("11月28日");
  });

  it("says nothing with nothing saved", () => {
    expect(summarizeLatestMeasurement([])).toBeNull();
  });
});

describe("findLatestPeriodStart", () => {
  it("returns the first day of the latest run", () => {
    expect(
      findLatestPeriodStart(
        ["2026-10-27", "2026-10-28", "2026-11-25", "2026-11-26", "2026-11-27"],
        "2026-11-30",
      ),
    ).toBe("2026-11-25");
  });

  it("follows a run back across the month boundary", () => {
    expect(
      findLatestPeriodStart(
        ["2026-11-01", "2026-10-31", "2026-10-30", "2026-11-02"],
        "2026-11-30",
      ),
    ).toBe("2026-10-30");
  });

  it("leaves out days marked ahead of today", () => {
    expect(
      findLatestPeriodStart(["2026-11-03", "2026-12-02"], "2026-11-30"),
    ).toBe("2026-11-03");
    expect(findLatestPeriodStart(["2026-12-02"], "2026-11-30")).toBeNull();
  });

  it("returns null with nothing marked", () => {
    expect(findLatestPeriodStart([], "2026-11-30")).toBeNull();
  });
});

describe("formatMonthDay", () => {
  it("drops leading zeros", () => {
    expect(formatMonthDay("2026-03-05")).toBe("3月5日");
  });
});
