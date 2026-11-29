import { describe, expect, it } from "vitest";

import type { WorkoutSummaryDto } from "../../../../shared/src/training";

import { formatWorkoutDuration } from "./workout-detail-model";
import {
  formatExerciseSummary,
  formatWorkoutRowDate,
  formatWorkoutRowSubtitle,
  formatWorkoutRowTitle,
  getWorkoutsInMonth,
  listExerciseNames,
} from "./workout-list-model";

const LEG = ["quads", "glutes"];

describe("formatWorkoutDuration", () => {
  it("writes minutes under an hour", () => {
    expect(formatWorkoutDuration(52)).toBe("52 分钟");
    expect(formatWorkoutDuration(1)).toBe("1 分钟");
  });

  it("rounds to whole minutes", () => {
    expect(formatWorkoutDuration(51.6)).toBe("52 分钟");
    expect(formatWorkoutDuration(1.4)).toBe("1 分钟");
  });

  it("writes an hour or more as hours and minutes", () => {
    expect(formatWorkoutDuration(60)).toBe("1 小时");
    expect(formatWorkoutDuration(72)).toBe("1 小时 12 分");
    expect(formatWorkoutDuration(120)).toBe("2 小时");
  });

  it("has no wording under a minute, for zero, null or junk", () => {
    expect(formatWorkoutDuration(0)).toBeNull();
    expect(formatWorkoutDuration(0.4)).toBeNull();
    expect(formatWorkoutDuration(null)).toBeNull();
    expect(formatWorkoutDuration(Number.NaN)).toBeNull();
  });
});

describe("formatExerciseSummary", () => {
  it("writes one exercise by its name", () => {
    expect(formatExerciseSummary(["杠铃深蹲"])).toBe("杠铃深蹲");
  });

  it("joins two exercises with 、", () => {
    expect(formatExerciseSummary(["杠铃卧推", "杠铃划船"])).toBe(
      "杠铃卧推、杠铃划船",
    );
  });

  it("names the first of three or more and counts them", () => {
    expect(formatExerciseSummary(["杠铃深蹲", "腿举", "腿弯举"])).toBe(
      "杠铃深蹲等 3 个动作",
    );
    expect(formatExerciseSummary(["a", "b", "c", "d"])).toBe("a等 4 个动作");
  });

  it("has no wording when there are no exercises", () => {
    expect(formatExerciseSummary([])).toBeNull();
  });
});

describe("listExerciseNames", () => {
  const dictionary = new Map([
    ["a", "杠铃深蹲"],
    ["b", "腿举"],
  ]);

  it("names the list's exercises in the list's order", () => {
    expect(listExerciseNames(["b", "a"], dictionary)).toEqual([
      "腿举",
      "杠铃深蹲",
    ]);
  });

  it("names none while any name is unknown, never 未知动作", () => {
    expect(listExerciseNames(["a", "zzz"], dictionary)).toEqual([]);
    expect(listExerciseNames(["a"], new Map())).toEqual([]);
    expect(listExerciseNames(undefined, dictionary)).toEqual([]);
  });
});

describe("formatWorkoutRowTitle", () => {
  it("puts the training type before the exercises", () => {
    expect(
      formatWorkoutRowTitle(workout({}), ["杠铃深蹲", "腿举", "腿弯举"]),
    ).toBe("腿 · 杠铃深蹲等 3 个动作");
    expect(formatWorkoutRowTitle(workout({}), ["杠铃深蹲"])).toBe(
      "腿 · 杠铃深蹲",
    );
  });

  it("shows the type alone until the exercises are known", () => {
    expect(formatWorkoutRowTitle(workout({}), [])).toBe("腿");
  });
});

describe("formatWorkoutRowSubtitle", () => {
  it("writes sets, duration and total weight", () => {
    expect(
      formatWorkoutRowSubtitle(
        workout({ duration_minutes: 52, sets_count: 9, total_volume: 4200 }),
      ),
    ).toBe("9 组 · 52 分钟 · 4.2 吨");
  });

  it("uses kg below one tonne", () => {
    expect(
      formatWorkoutRowSubtitle(
        workout({ duration_minutes: 30, sets_count: 4, total_volume: 820 }),
      ),
    ).toBe("4 组 · 30 分钟 · 820 kg");
  });

  it("leaves out a duration that is missing", () => {
    expect(
      formatWorkoutRowSubtitle(
        workout({ duration_minutes: null, sets_count: 5, total_volume: 1000 }),
      ),
    ).toBe("5 组 · 1.0 吨");
  });

  it("never writes 0 分钟 when start and end are the same minute", () => {
    const subtitle = formatWorkoutRowSubtitle(
      workout({
        duration_minutes: 0,
        ended_at: "2026-11-20T10:00:00.000Z",
        sets_count: 5,
        started_at: "2026-11-20T10:00:00.000Z",
        total_volume: 1000,
      }),
    );

    expect(subtitle).toBe("5 组 · 1.0 吨");
    expect(subtitle).not.toContain("0 分钟");
  });

  it("leaves out the weight when the list did not send one", () => {
    expect(
      formatWorkoutRowSubtitle(
        workout({
          duration_minutes: 52,
          sets_count: 9,
          total_volume: undefined,
        }),
      ),
    ).toBe("9 组 · 52 分钟");
  });
});

describe("formatWorkoutRowDate", () => {
  it("writes month and day without the year", () => {
    expect(formatWorkoutRowDate(new Date(2026, 10, 28, 9).toISOString())).toBe(
      "11月28日",
    );
  });
});

describe("getWorkoutsInMonth", () => {
  it("keeps only the viewed month, newest first", () => {
    const list = getWorkoutsInMonth(
      [
        workout({ id: "old", performed_at: at(10, 31, 20) }),
        workout({ id: "early", performed_at: at(11, 2, 9) }),
        workout({ id: "late", performed_at: at(11, 28, 9) }),
        workout({ id: "next", performed_at: at(12, 1, 9) }),
        workout({ id: "same-day-pm", performed_at: at(11, 2, 19) }),
      ],
      new Date(2026, 10, 1),
    );

    expect(list.map((item) => item.id)).toEqual([
      "late",
      "same-day-pm",
      "early",
    ]);
  });

  it("is empty for a month without training", () => {
    expect(getWorkoutsInMonth([workout({})], new Date(2026, 0, 1))).toEqual([]);
  });
});

/** Local time in 2026, as the ISO string the API sends. */
function at(month: number, day: number, hour: number): string {
  return new Date(2026, month - 1, day, hour).toISOString();
}

function workout(overrides: Partial<WorkoutSummaryDto>): WorkoutSummaryDto {
  return {
    duration_minutes: 50,
    ended_at: null,
    id: "w",
    muscle_groups: LEG,
    notes: null,
    performed_at: at(11, 20, 10),
    sets_count: 5,
    started_at: null,
    total_volume: 1000,
    ...overrides,
  };
}
