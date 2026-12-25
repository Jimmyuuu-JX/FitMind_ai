import { describe, expect, it } from "vitest";

import type { ExerciseProgressSession } from "./exercise-progress-api";
import {
  buildProgressModel,
  FALLBACK_SESSION_COUNT,
  formatAxisDate,
  formatChineseDate,
  LONG_GAP_DAYS,
  PLATEAU_MIN_DAYS,
  PLATEAU_MIN_SESSIONS,
} from "./exercise-progress-model";

/** Today is Wednesday 2026-11-25; the 12-week window starts Monday 09-07. */
const TODAY = "2026-11-25";
const WINDOW = "2026-09-07";

let counter = 0;

/** A session as the server sends it: local noon of `date`, as UTC ISO. */
function session(
  date: string,
  maxWeightKg: number,
  maxReps = 5,
  hour = 12,
): ExerciseProgressSession {
  counter += 1;
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);

  return {
    estimated_1rm_kg: maxWeightKg * (1 + maxReps / 30),
    max_reps: maxReps,
    max_weight_kg: maxWeightKg,
    performed_at: new Date(year, month - 1, day, hour).toISOString(),
    set_count: 3,
    set_ids: [],
    total_reps: maxReps * 3,
    total_volume: maxWeightKg * maxReps * 3,
    workout_id: `00000000-0000-4000-8000-${String(counter).padStart(12, "0")}`,
  };
}

function build(sessions: ExerciseProgressSession[]) {
  return buildProgressModel({
    exerciseName: "杠铃卧推",
    sessions,
    todayKey: TODAY,
    windowStartKey: WINDOW,
    workoutCount: sessions.length,
  });
}

describe("constants", () => {
  it("shares the 14-day gap with the finish summary", () => {
    expect(LONG_GAP_DAYS).toBe(14);
    expect(PLATEAU_MIN_SESSIONS).toBe(3);
    expect(PLATEAU_MIN_DAYS).toBe(21);
    expect(FALLBACK_SESSION_COUNT).toBe(6);
  });
});

describe("lapsed: the latest session is 14 or more days ago", () => {
  it("counts whole weeks, notes the last date and asks how to come back", () => {
    const model = build([
      session("2026-09-20", 70),
      session("2026-10-01", 75),
      session("2026-10-15", 80),
    ]);

    // 10-15 → 11-25 is 41 days: 5 whole weeks.
    expect(model.status).toBe("gap");
    expect(model.conclusion).toBe("5 周没练了");
    expect(model.gapNote).toBe("10月15日之后没有记录");
    expect(model.buttonLabel).toBe("怎么补回来");
    expect(model.question).toBe("杠铃卧推 5 周没练了，怎么补回来？");
  });

  it("writes at least 2 weeks at exactly 14 days, and nothing lapsed at 13", () => {
    const lapsed = build([
      session("2026-11-01", 70),
      session("2026-11-11", 72.5),
    ]);
    const recent = build([
      session("2026-11-01", 70),
      session("2026-11-12", 72.5),
    ]);

    expect(lapsed.conclusion).toBe("2 周没练了");
    expect(recent.status).not.toBe("gap");
  });

  it("wins over a plateau that would otherwise match", () => {
    const model = build([
      session("2026-09-08", 80),
      session("2026-09-20", 80),
      session("2026-10-05", 80),
    ]);

    expect(model.status).toBe("gap");
  });

  it("falls back to the last 6 sessions when the 12 weeks hold fewer than 2", () => {
    const old = [
      "03-02",
      "03-09",
      "03-16",
      "03-23",
      "03-30",
      "04-06",
      "04-13",
    ].map((day, index) => session(`2026-${day}`, 60 + index * 2.5));
    const model = build([...old, session("2026-09-10", 80)]);

    expect(model.points).toHaveLength(FALLBACK_SESSION_COUNT);
    expect(model.points.at(-1)?.value).toBe(80);
    expect(model.points[0]?.dateKey).toBe("2026-03-16");
  });
});

describe("dropped", () => {
  it("says the latest is far below the peak instead of calling it a plateau", () => {
    const model = build([
      session("2026-10-01", 75),
      session("2026-10-20", 72.5),
      session("2026-11-22", 40),
    ]);

    expect(model.status).toBe("dropped");
    expect(model.conclusion).toBe("最近一次 40 kg，之前到过 75 kg");
    expect(model.plateau).toBeNull();
    expect(model.question).toBe(
      "杠铃卧推 最近一次 40 kg，之前到过 75 kg，怎么练回来？",
    );
  });

  it("starts at 10% below the peak", () => {
    const at = build([
      session("2026-10-01", 100),
      session("2026-10-20", 100),
      session("2026-11-22", 90),
    ]);
    const above = build([
      session("2026-10-01", 100),
      session("2026-10-20", 100),
      session("2026-11-22", 92.5),
    ]);

    expect(at.status).toBe("dropped");
    expect(above.status).toBe("plateau");
  });
});

describe("plateau", () => {
  it("measures from the first time the top value appeared to the latest", () => {
    const model = build([
      session("2026-09-14", 70),
      session("2026-10-19", 77.5),
      session("2026-11-02", 75),
      session("2026-11-12", 77.5),
      session("2026-11-23", 77.5),
    ]);

    // 10-19 → 11-23 is 35 days: 5 weeks, 4 sessions.
    expect(model.status).toBe("plateau");
    expect(model.conclusion).toBe("5 周停在 77.5 kg");
    expect(model.plateau).toEqual({ from: 1, to: 4 });
    expect(model.buttonLabel).toBe("怎么突破");
    expect(model.question).toBe("杠铃卧推 5 周停在 77.5 kg，怎么突破？");
  });

  it("needs 3 sessions: two at the top 30 days apart are not a plateau", () => {
    const model = build([
      session("2026-09-14", 70),
      session("2026-10-20", 80),
      session("2026-11-19", 80),
    ]);

    expect(model.status).toBe("rising");
  });

  it("needs 21 days: three sessions at the top within 20 days are not a plateau", () => {
    const model = build([
      session("2026-09-14", 70),
      session("2026-11-01", 80),
      session("2026-11-10", 80),
      session("2026-11-21", 80),
    ]);

    expect(model.status).toBe("rising");
    const plateau = build([
      session("2026-09-14", 70),
      session("2026-11-01", 80),
      session("2026-11-10", 80),
      session("2026-11-22", 80),
    ]);
    expect(plateau.status).toBe("plateau");
    expect(plateau.conclusion).toBe("3 周停在 80 kg");
  });

  it("is broken by a new high: the latest top restarts the count", () => {
    const model = build([
      session("2026-09-14", 77.5),
      session("2026-10-05", 77.5),
      session("2026-10-26", 77.5),
      session("2026-11-23", 80),
    ]);

    expect(model.status).toBe("rising");
  });
});

describe("rising", () => {
  it("compares the latest session with the first one on the chart", () => {
    const model = build([
      session("2026-09-28", 70),
      session("2026-10-26", 75),
      session("2026-11-23", 80),
    ]);

    // 09-28 → 11-23 is 56 days: 8 weeks.
    expect(model.status).toBe("rising");
    expect(model.conclusion).toBe("8 周涨了 10 kg");
    expect(model.buttonLabel).toBe("下周怎么排");
    expect(model.question).toBe("杠铃卧推 8 周涨了 10 kg，下周怎么排？");
  });

  it("writes at least 1 week for two sessions a few days apart", () => {
    const model = build([
      session("2026-11-20", 70),
      session("2026-11-23", 72.5),
    ]);

    expect(model.conclusion).toBe("1 周涨了 2.5 kg");
  });
});

describe("other states", () => {
  it("reports the latest value when it is not above the first", () => {
    const model = build([
      session("2026-11-09", 82.5),
      session("2026-11-16", 80),
      session("2026-11-23", 80),
    ]);

    expect(model.status).toBe("steady");
    expect(model.conclusion).toBe("最近一次 80 kg");
    expect(model.buttonLabel).toBe("下周怎么排");
    expect(model.question).toBe("杠铃卧推下周怎么排？");
  });

  it("draws no chart for a single session and asks to record once more", () => {
    const model = build([session("2026-11-23", 60)]);

    expect(model.status).toBe("single");
    expect(model.conclusion).toBe("再记一次就能画出走势");
    expect(model.points).toEqual([]);
    expect(model.question).toBe("杠铃卧推下周怎么排？");
    expect(model.latest).toEqual({ dateKey: "2026-11-23", value: 60 });
  });

  it("says nothing was recorded when there is no session", () => {
    const model = build([]);

    expect(model.status).toBe("none");
    expect(model.best).toBeNull();
    expect(model.points).toEqual([]);
  });
});

describe("metric", () => {
  it("uses the heaviest set, and reps with 次 when no session has a weight", () => {
    const model = build([
      session("2026-10-26", 0, 8),
      session("2026-11-09", 0, 10),
      session("2026-11-23", 0, 12),
    ]);

    expect(model.metric).toBe("reps");
    expect(model.unit).toBe("次");
    expect(model.conclusion).toBe("4 周涨了 4 次");
    expect(model.best).toEqual({ dateKey: "2026-11-23", value: 12 });
  });

  it("keeps kg when only some sessions carry a weight", () => {
    const model = build([
      session("2026-11-09", 0, 10),
      session("2026-11-23", 20, 8),
    ]);

    expect(model.metric).toBe("weight");
    expect(model.points.map((point) => point.value)).toEqual([0, 20]);
  });
});

describe("points and marks", () => {
  it("keeps two same-day sessions with the same weight as two points", () => {
    const morning = session("2026-11-23", 77.5, 5, 7);
    const evening = session("2026-11-23", 77.5, 5, 19);
    const model = build([session("2026-11-09", 75), evening, morning]);

    expect(model.points.map((point) => point.workoutId)).toEqual([
      expect.any(String),
      morning.workout_id,
      evening.workout_id,
    ]);
    expect(new Set(model.points.map((point) => point.workoutId)).size).toBe(3);
  });

  it("dates by the local day, not the UTC day", () => {
    // 00:30 local on 11-23 is still 11-22 in UTC for any zone east of UTC.
    const model = build([
      session("2026-11-09", 70),
      session("2026-11-23", 72.5, 5, 0),
    ]);

    expect(model.latest?.dateKey).toBe("2026-11-23");
  });

  it("takes the best over all history, dated by its first occurrence", () => {
    const model = build([
      session("2025-06-01", 90),
      session("2025-07-01", 90),
      session("2026-11-09", 70),
      session("2026-11-23", 72.5),
    ]);

    expect(model.best).toEqual({ dateKey: "2025-06-01", value: 90 });
    expect(model.points.map((point) => point.value)).toEqual([70, 72.5]);
  });
});

describe("formatting", () => {
  it("adds the year only outside the current year", () => {
    expect(formatChineseDate("2026-10-15", TODAY)).toBe("10月15日");
    expect(formatChineseDate("2025-06-01", TODAY)).toBe("2025年6月1日");
  });

  it("writes axis dates without padding", () => {
    expect(formatAxisDate("2026-09-07")).toBe("9/7");
    expect(formatAxisDate("2026-11-24")).toBe("11/24");
  });
});
