import { describe, expect, it } from "vitest";

import {
  createAnalysisRange,
  createWeeklyBuckets,
  formatMonthDay,
  startOfWeek,
} from "./analysis-range";

// 2026-07-26 is a Sunday: the last day of the Monday-to-Sunday week 07-20..07-26.
const SUNDAY = new Date(2026, 6, 26);
// 2026-07-27 is a Monday: the first day of the next week.
const MONDAY = new Date(2026, 6, 27);
// 2026-07-29 is the Wednesday of that same week.
const WEDNESDAY = new Date(2026, 6, 29);

describe("createAnalysisRange", () => {
  it("makes 近 7 天 an inclusive 7-day window ending today", () => {
    expect(createAnalysisRange("last7", WEDNESDAY)).toEqual({
      end_date: "2026-07-29",
      start_date: "2026-07-23",
    });
  });

  it("makes 近 30 天 an inclusive 30-day window ending today", () => {
    expect(createAnalysisRange("last30", WEDNESDAY)).toEqual({
      end_date: "2026-07-29",
      start_date: "2026-06-30",
    });
  });

  it("asks 全部 from a floor date that predates any training log", () => {
    expect(createAnalysisRange("all", WEDNESDAY)).toEqual({
      end_date: "2026-07-29",
      start_date: "2000-01-01",
    });
  });
});

describe("createWeeklyBuckets", () => {
  it("ends the current bucket today and keeps older weeks Monday to Sunday", () => {
    expect(createWeeklyBuckets(4, WEDNESDAY)).toEqual([
      {
        label: "W1",
        range: { end_date: "2026-07-12", start_date: "2026-07-06" },
      },
      {
        label: "W2",
        range: { end_date: "2026-07-19", start_date: "2026-07-13" },
      },
      {
        label: "W3",
        range: { end_date: "2026-07-26", start_date: "2026-07-20" },
      },
      {
        label: "本周",
        range: { end_date: "2026-07-29", start_date: "2026-07-27" },
      },
    ]);
  });

  it("treats Sunday as the last day of the current week, not the first", () => {
    const buckets = createWeeklyBuckets(4, SUNDAY);

    expect(buckets[3]).toEqual({
      label: "本周",
      range: { end_date: "2026-07-26", start_date: "2026-07-20" },
    });
    expect(buckets[2]?.range).toEqual({
      end_date: "2026-07-19",
      start_date: "2026-07-13",
    });
  });

  it("makes the current bucket a single day when today is Monday", () => {
    const buckets = createWeeklyBuckets(4, MONDAY);

    expect(buckets[3]).toEqual({
      label: "本周",
      range: { end_date: "2026-07-27", start_date: "2026-07-27" },
    });
    expect(buckets[2]?.range).toEqual({
      end_date: "2026-07-26",
      start_date: "2026-07-20",
    });
  });

  it("keeps a week that spans a month boundary whole", () => {
    // 2026-08-02 is a Sunday; its week started Monday 2026-07-27.
    const buckets = createWeeklyBuckets(2, new Date(2026, 7, 2));

    expect(buckets[1]?.range).toEqual({
      end_date: "2026-08-02",
      start_date: "2026-07-27",
    });
    expect(buckets[0]?.range).toEqual({
      end_date: "2026-07-26",
      start_date: "2026-07-20",
    });
  });
});

describe("startOfWeek", () => {
  it("returns the Monday of the week for every day from Monday to Sunday", () => {
    for (let offset = 0; offset < 7; offset += 1) {
      const day = new Date(2026, 6, 27 + offset);
      const monday = startOfWeek(day);

      expect(monday.getFullYear()).toBe(2026);
      expect(monday.getMonth()).toBe(6);
      expect(monday.getDate()).toBe(27);
      expect(monday.getHours()).toBe(0);
    }
  });

  it("puts Sunday at the end of the week that started the Monday before", () => {
    expect(startOfWeek(SUNDAY).getDate()).toBe(20);
  });

  it("crosses a month boundary backwards", () => {
    // 2026-08-01 is a Saturday; its Monday is 2026-07-27.
    const monday = startOfWeek(new Date(2026, 7, 1));

    expect(monday.getMonth()).toBe(6);
    expect(monday.getDate()).toBe(27);
  });
});

describe("formatMonthDay", () => {
  it("zero-pads a date-only string", () => {
    expect(formatMonthDay("2026-06-28")).toBe("06/28");
  });

  it("uses the local calendar day of a timestamp", () => {
    const timestamp = new Date(2026, 6, 2, 21, 30).toISOString();

    expect(formatMonthDay(timestamp)).toBe("07/02");
  });

  it("returns the input when it cannot be parsed", () => {
    expect(formatMonthDay("not-a-date")).toBe("not-a-date");
  });
});
