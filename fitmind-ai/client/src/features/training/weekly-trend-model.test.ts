import { describe, expect, it } from "vitest";

import type { WeeklyVolumeWeek } from "./weekly-volume-api";
import {
  averageCountedWeeks,
  buildWeeklyConclusion,
  compareCountedWeeks,
  formatTonnage,
  toWeeklyPoints,
  weeklyAxisLabel,
  weeklyMeanCaption,
} from "./weekly-trend-model";

/** Today is Wednesday 2026-11-25; 12 weeks from Monday 2026-09-07. */
const TODAY = "2026-11-25";
/** A first workout long before the 12 weeks: every ended week counts. */
const LONG_AGO = "2026-03-02";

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

function points(
  volumes: number[],
  counts?: number[],
  firstWorkoutDate: string | null = LONG_AGO,
) {
  return toWeeklyPoints(weeks(volumes, counts), TODAY, firstWorkoutDate);
}

/** Started on Wednesday 2026-10-21, the 7th week (10/19–10/25). */
const STARTED_MID_WINDOW = "2026-10-21";
const SINCE_START = [0, 0, 0, 0, 0, 0, 8000, 9000, 0, 10000, 11000, 500];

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

describe("first workout boundary", () => {
  it("counts the week holding the first workout and not the Sunday before", () => {
    // Monday 2026-10-19 opens the 7th week; the 6th ends Sunday 10/18.
    const result = points(SINCE_START, undefined, "2026-10-19");

    expect(result.map((point) => point.isBeforeFirstWorkout)).toEqual([
      ...Array<boolean>(6).fill(true),
      ...Array<boolean>(6).fill(false),
    ]);
  });

  it("treats every week as before the first workout when there is none", () => {
    const result = points(Array<number>(12).fill(0), undefined, null);

    expect(result.every((point) => point.isBeforeFirstWorkout)).toBe(true);
    expect(averageCountedWeeks(result, (p) => p.totalVolume)).toBeNull();
  });
});

describe("counted-week metrics", () => {
  it("averages and compares completed weeks, never the running one", () => {
    const result = points([...ELEVEN, 10000, 11000, 99999]);

    expect(averageCountedWeeks(result, (p) => p.totalVolume)).toBeCloseTo(
      (ELEVEN.reduce((a, b) => a + b, 0) + 21000) / 11,
    );
    const change = compareCountedWeeks(result, (p) => p.totalVolume);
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

  it("starts the mean at the week of the first workout, skipped weeks after it included", () => {
    // Weeks 7–11: (8000 + 9000 + 0 + 10000 + 11000) / 5 = 7600.
    expect(
      buildWeeklyConclusion(points(SINCE_START, undefined, STARTED_MID_WINDOW)),
    ).toBe("周均 7.6 吨，上周比前一周多 10%");
  });

  it("keeps empty weeks in the mean when training started before the 12 weeks", () => {
    // The same bars, but the first workout was in March: 38000 / 11.
    expect(buildWeeklyConclusion(points(SINCE_START))).toBe(
      "周均 3.5 吨，上周比前一周多 10%",
    );
  });

  it("leaves out the comparison when the week before last is before the start", () => {
    const volumes = [...Array<number>(10).fill(0), 6000, 500];

    expect(
      buildWeeklyConclusion(points(volumes, undefined, "2026-11-18")),
    ).toBe("周均 6.0 吨");
  });

  it("waits for a full week when the first workout is this week", () => {
    const volumes = [...Array<number>(11).fill(0), 3000];

    expect(
      buildWeeklyConclusion(points(volumes, undefined, "2026-11-24")),
    ).toBe("本周刚开始练，下周起算周均");
  });
});

describe("weeklyMeanCaption", () => {
  it("explains the line, and where it starts when earlier weeks are left out", () => {
    expect(weeklyMeanCaption(points(SINCE_START))).toBe("虚线是周均，不算本周");
    expect(
      weeklyMeanCaption(points(SINCE_START, undefined, STARTED_MID_WINDOW)),
    ).toBe("虚线是周均，从你开始练的那周算，不算本周");
    // A start in the first bar leaves nothing out.
    expect(
      weeklyMeanCaption(points(SINCE_START, undefined, "2026-09-07")),
    ).toBe("虚线是周均，不算本周");
  });

  it("says nothing when no line is drawn", () => {
    const thisWeekOnly = [...Array<number>(11).fill(0), 3000];
    const counts = [...Array<number>(10).fill(0), 1, 0];

    expect(
      weeklyMeanCaption(points(thisWeekOnly, undefined, "2026-11-24")),
    ).toBeNull();
    // Bodyweight-only weeks: a zero mean draws no line.
    expect(
      weeklyMeanCaption(points(Array<number>(12).fill(0), counts)),
    ).toBeNull();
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
