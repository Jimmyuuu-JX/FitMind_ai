import { describe, expect, it } from "vitest";

import type { WeeklyVolumeWeek } from "./weekly-volume-api";
import {
  averageCompletedWeeks,
  buildWeeklyConclusion,
  compareCompletedWeeks,
  formatTonnage,
  toWeeklyPoints,
  weeklyAxisLabel,
} from "./weekly-trend-model";

/** Today is Wednesday 2026-11-25; 12 weeks from Monday 2026-09-07. */
const TODAY = "2026-11-25";

/** Volumes oldest first; the 12th is this week, cut at today. */
function weeks(volumes: number[], counts?: number[]): WeeklyVolumeWeek[] {
  return volumes.map((volume, index) => {
    const start = new Date(2026, 8, 7 + index * 7);
    const end = new Date(2026, 8, 7 + index * 7 + 6);
    const key = (date: Date) =>
      `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, "0")}-${`${date.getDate()}`.padStart(2, "0")}`;

    return {
      end_date: index === volumes.length - 1 ? TODAY : key(end),
      set_count: volume > 0 ? 10 : 0,
      start_date: key(start),
      total_volume: volume,
      workout_count: counts?.[index] ?? (volume > 0 ? 2 : 0),
    };
  });
}

function points(volumes: number[], counts?: number[]) {
  return toWeeklyPoints(weeks(volumes, counts), TODAY);
}

const ELEVEN = [12000, 13000, 11000, 12500, 12000, 13500, 12400, 11800, 12600];

describe("toWeeklyPoints", () => {
  it("marks the bucket holding today as the running week", () => {
    const result = points([...ELEVEN, 10000, 11000, 500]);

    expect(result).toHaveLength(12);
    expect(result.map((point) => point.isCurrentWeek)).toEqual([
      ...Array<boolean>(11).fill(false),
      true,
    ]);
    expect(result[11]).toMatchObject({
      endDate: "2026-11-25",
      startDate: "2026-11-23",
    });
  });
});

describe("completed-week metrics", () => {
  it("averages and compares completed weeks, never the running one", () => {
    const result = points([...ELEVEN, 10000, 11000, 99999]);

    expect(averageCompletedWeeks(result, (p) => p.totalVolume)).toBeCloseTo(
      (ELEVEN.reduce((a, b) => a + b, 0) + 21000) / 11,
    );
    const change = compareCompletedWeeks(result, (p) => p.totalVolume);
    expect(change?.current.totalVolume).toBe(11000);
    expect(change?.previous.totalVolume).toBe(10000);
    expect(change?.ratio).toBeCloseTo(0.1);
  });
});

describe("buildWeeklyConclusion", () => {
  it("gives the weekly mean and last week against the week before", () => {
    // Mean of 11 completed weeks is 12400; 10800 → 11664 is +8%.
    const volumes = [
      12000, 13000, 12600, 12500, 12800, 13100, 12400, 12300, 12136, 10800,
      11664,
    ];
    const mean = volumes.reduce((a, b) => a + b, 0) / 11;

    expect(formatTonnage(mean)).toBe("12.3 吨");
    expect(buildWeeklyConclusion(points([...volumes, 3000]))).toBe(
      "周均 12.3 吨，上周比前一周多 8%",
    );
  });

  it("says less when last week dropped", () => {
    expect(buildWeeklyConclusion(points([...ELEVEN, 10000, 9000, 0]))).toMatch(
      /，上周比前一周少 10%$/,
    );
  });

  it("calls an unchanged week 和前一周差不多", () => {
    expect(buildWeeklyConclusion(points([...ELEVEN, 10000, 10040, 0]))).toMatch(
      /，和前一周差不多$/,
    );
  });

  it("says last week was skipped", () => {
    expect(buildWeeklyConclusion(points([...ELEVEN, 10000, 0, 500]))).toMatch(
      /^周均 [\d.]+ 吨，上周没练$/,
    );
  });

  it("says the week before last was skipped", () => {
    expect(buildWeeklyConclusion(points([...ELEVEN, 0, 10000, 500]))).toMatch(
      /^周均 [\d.]+ 吨，前一周没练$/,
    );
  });

  it("writes kg under a tonne", () => {
    expect(
      buildWeeklyConclusion(points([0, 0, 0, 0, 0, 0, 0, 0, 0, 4400, 4400, 0])),
    ).toBe("周均 800 kg，和前一周差不多");
  });

  it("says there was no training in 12 weeks", () => {
    expect(buildWeeklyConclusion(points(Array<number>(12).fill(0)))).toBe(
      "近 12 周还没有训练",
    );
  });

  it("counts a session without weights as training, not a skipped week", () => {
    const counts = [...Array<number>(10).fill(0), 1, 0];

    expect(
      buildWeeklyConclusion(points(Array<number>(12).fill(0), counts)),
    ).toBe("周均 0 kg，前一周没练");
  });

  it("does not let this week's partial volume into the mean", () => {
    const quiet = buildWeeklyConclusion(points([...ELEVEN, 10000, 10000, 0]));
    const busy = buildWeeklyConclusion(
      points([...ELEVEN, 10000, 10000, 90000]),
    );

    expect(busy).toBe(quiet);
  });
});

describe("weeklyAxisLabel", () => {
  it("labels 本周 and every third week back with its Monday", () => {
    const result = points(Array<number>(12).fill(1000));

    expect(result.map((_, index) => weeklyAxisLabel(result, index))).toEqual([
      undefined,
      undefined,
      "9/21",
      undefined,
      undefined,
      "10/12",
      undefined,
      undefined,
      "11/2",
      undefined,
      undefined,
      "本周",
    ]);
  });
});
