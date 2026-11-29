import { describe, expect, it } from "vitest";

import type {
  WorkoutDetailDto,
  WorkoutSummaryDto,
} from "../../../../shared/src/training";
import type { ExerciseProgressSession } from "./exercise-progress-api";
import {
  LONG_GAP_DAYS,
  MAX_RECORDS,
  SAVED_HEADLINE,
  buildFinishStats,
  buildHeadline,
  buildUntickedNote,
  findNewRecord,
  formatFinishDuration,
  formatRecordText,
  pickNewRecords,
  type NewRecord,
  type RecordCandidate,
} from "./finish-summary-model";
import type { DraftExercise, DraftSet } from "./training-session-draft";
import { groupWorkoutSets } from "./workout-detail-model";

/** Saturday 28 November 2026, local time. */
const NOW = new Date(2026, 10, 28, 15, 0);

function daysAgo(days: number, hour = 10): Date {
  return new Date(2026, 10, 28 - days, hour);
}

function session(
  workoutId: string,
  estimated1rm: number | null,
  maxWeight: number | null,
): ExerciseProgressSession {
  return {
    estimated_1rm_kg: estimated1rm,
    max_reps: 5,
    max_weight_kg: maxWeight,
    performed_at: "2026-11-01T09:00:00.000Z",
    set_count: 3,
    set_ids: [],
    total_reps: 15,
    total_volume: 1500,
    workout_id: workoutId,
  };
}

function candidate(
  sessions: RecordCandidate["sessions"],
  sets = [
    { reps: 5, weightKg: 100 },
    { reps: 8, weightKg: 90 },
  ],
  exerciseName = "杠铃深蹲",
): RecordCandidate {
  return { exerciseId: exerciseName, exerciseName, sessions, sets };
}

describe("findNewRecord", () => {
  it("is a record when the estimated 1RM beats every other session", () => {
    const sessions = [
      session("a", 110, 100),
      session("b", 112, 100),
      session("now", 116.7, 100),
    ];

    expect(findNewRecord(candidate(sessions), "now")).toMatchObject({
      reps: 5,
      weightKg: 100,
    });
  });

  it("is a record when only the heaviest weight is higher", () => {
    const sessions = [session("a", 130, 95), session("now", 116.7, 100)];

    expect(findNewRecord(candidate(sessions), "now")).not.toBeNull();
  });

  it("is not a record on a tie, or when an older session was better", () => {
    expect(
      findNewRecord(
        candidate([session("a", 116.7, 100), session("now", 116.7, 100)]),
        "now",
      ),
    ).toBeNull();
    expect(
      findNewRecord(
        candidate([session("a", 140, 120), session("now", 116.7, 100)]),
        "now",
      ),
    ).toBeNull();
  });

  it("does not count an exercise never done before", () => {
    expect(
      findNewRecord(candidate([session("now", 116.7, 100)]), "now"),
    ).toBeNull();
    expect(
      findNewRecord(
        candidate([session("a", null, null), session("now", 116.7, 100)]),
        "now",
      ),
    ).toBeNull();
  });

  it("shows nothing when the request failed or the session is missing", () => {
    expect(findNewRecord(candidate(null), "now")).toBeNull();
    expect(findNewRecord(candidate([session("a", 1, 1)]), "now")).toBeNull();
  });

  it("reports the set with the highest estimated 1RM", () => {
    const sets = [
      { reps: 12, weightKg: 60 },
      { reps: 3, weightKg: 100 },
    ];
    const sessions = [session("a", 90, 80), session("now", 110, 100)];

    expect(findNewRecord(candidate(sessions, sets), "now")).toMatchObject({
      reps: 3,
      weightKg: 100,
    });
  });
});

describe("pickNewRecords", () => {
  it("keeps exercise order, skips non-records and stops at the cap", () => {
    const record = [session("a", 100, 90), session("now", 120, 100)];
    const none = [session("a", 200, 190), session("now", 120, 100)];
    const names = ["一", "二", "三", "四", "五"];
    const candidates = names.map((name) =>
      candidate(name === "二" ? none : record, undefined, name),
    );

    expect(
      pickNewRecords(candidates, "now").map((item) => item.exerciseName),
    ).toEqual(["一", "三", "四"]);
    expect(MAX_RECORDS).toBe(3);
  });

  it("formats the bar text", () => {
    const record: NewRecord = {
      exerciseId: "x",
      exerciseName: "杠铃深蹲",
      reps: 5,
      weightKg: 102.5,
    };

    expect(formatRecordText(record)).toBe("杠铃深蹲 102.5 kg × 5 · 新纪录");
  });
});

let counter = 0;

function draftSet(weight: string, reps: string, completed: boolean): DraftSet {
  counter += 1;

  return {
    completed,
    effort: "normal",
    id: `s-${counter}`,
    isWarmup: false,
    reps,
    restSeconds: null,
    weightKg: weight,
  };
}

function draftExercise(
  id: string,
  name: string,
  sets: DraftSet[],
  matchStatus: DraftExercise["matchStatus"] = "matched",
): DraftExercise {
  return {
    candidateExercises: [],
    categoryLabel: "腿",
    exercise: null,
    exerciseId: id,
    id: `exercise-${id}`,
    inputName: null,
    isExpanded: false,
    loadType: "weighted",
    matchStatus,
    name,
    sets,
  };
}

describe("buildFinishStats", () => {
  const draft = [
    draftExercise("squat", "杠铃深蹲", [
      draftSet("100", "5", true),
      draftSet("100", "5", true),
      draftSet("100", "5", false),
    ]),
    draftExercise("bench", "杠铃卧推", [draftSet("60", "8", true)]),
  ];

  it("counts only the ticked sets and says how many were left out", () => {
    expect(buildFinishStats(draft, null, 0)).toMatchObject({
      sets: 3,
      untickedSets: 1,
      volumeKg: 1480,
    });
    expect(buildUntickedNote(1)).toBe("还有 1 组没打勾，不会记入");
    expect(buildUntickedNote(0)).toBeNull();
  });

  it("totals weight like the workout detail does", () => {
    const sets = draft.flatMap((item) =>
      item.sets
        .filter((setDraft) => setDraft.completed)
        .map((setDraft, index) => ({
          created_at: "2026-11-28T10:00:00.000Z",
          exercise_id: item.exerciseId ?? "",
          id: setDraft.id,
          is_warmup: false,
          notes: null,
          reps: Number(setDraft.reps),
          rpe: 8,
          set_index: index + 1,
          weight_kg: Number(setDraft.weightKg),
        })),
    );
    const groups = groupWorkoutSets(sets, new Map());
    const detailTotal = groups.reduce(
      (sum, group) => sum + group.totalVolume,
      0,
    );

    expect(buildFinishStats(draft, null, 0).volumeKg).toBe(detailTotal);
  });

  it("does not count sets of an exercise that cannot be saved", () => {
    const stats = buildFinishStats(
      [
        ...draft,
        draftExercise("?", "未知", [draftSet("50", "10", true)], "ambiguous"),
      ],
      null,
      0,
    );

    expect(stats.sets).toBe(3);
    expect(stats.untickedSets).toBe(2);
  });

  it("takes the duration from the saved workout, else from the clock", () => {
    const workout: WorkoutDetailDto = {
      duration_minutes: 51,
      ended_at: "2026-11-28T10:52:00.000Z",
      id: "w",
      notes: null,
      performed_at: "2026-11-28T10:00:00.000Z",
      sets: [],
      started_at: "2026-11-28T10:00:00.000Z",
    };

    expect(buildFinishStats(draft, workout, 0).durationMinutes).toBe(52);
    expect(buildFinishStats(draft, null, 3725).durationMinutes).toBe(62);
    expect(buildFinishStats(draft, null, 20).durationMinutes).toBeNull();
    expect(formatFinishDuration(52)).toEqual({ unit: "分钟", value: "52" });
    expect(formatFinishDuration(71)).toEqual({
      unit: "",
      value: "1 小时 11 分",
    });
  });
});

function summary(id: string, date: Date, muscles: string[]): WorkoutSummaryDto {
  return {
    duration_minutes: 50,
    ended_at: null,
    id,
    muscle_groups: muscles,
    notes: null,
    performed_at: date.toISOString(),
    sets_count: 5,
    started_at: null,
  };
}

const LEG = ["quads", "glutes"];
const PUSH = ["chest", "triceps"];
const PULL = ["lats", "biceps"];

function headline(
  muscleCodes: string[],
  workouts: WorkoutSummaryDto[] | null,
  performed: Date = daysAgo(0),
  records: NewRecord[] = [],
): string {
  return buildHeadline({
    now: NOW,
    records,
    workout: {
      id: "now",
      muscleCodes,
      notes: null,
      performedAt: performed.toISOString(),
    },
    workouts,
  });
}

describe("buildHeadline", () => {
  it("puts a new record first", () => {
    const records: NewRecord[] = [
      { exerciseId: "a", exerciseName: "杠铃深蹲", reps: 5, weightKg: 100 },
      { exerciseId: "b", exerciseName: "杠铃卧推", reps: 5, weightKg: 80 },
    ];
    const workouts = [summary("old", daysAgo(44), LEG)];

    expect(headline(LEG, workouts, undefined, records.slice(0, 1))).toBe(
      "杠铃深蹲 新纪录",
    );
    expect(headline(LEG, workouts, undefined, records)).toBe(
      "杠铃深蹲、杠铃卧推 新纪录",
    );
  });

  it("says how long a type has gone untrained, leaving the new workout out", () => {
    const workouts = [
      summary("now", daysAgo(0), LEG),
      summary("push", daysAgo(1), PUSH),
      summary("leg", daysAgo(44), LEG),
    ];

    expect(headline(LEG, workouts)).toBe("44 天来第一次练腿");
  });

  it("needs the gap to reach the named threshold", () => {
    expect(LONG_GAP_DAYS).toBe(14);
    expect(headline(LEG, [summary("leg", daysAgo(14), LEG)])).toBe(
      "14 天来第一次练腿",
    );
    expect(headline(LEG, [summary("leg", daysAgo(13), LEG)])).toBe(
      "本周第 1 次训练",
    );
  });

  it("counts an upper session as push and pull and names the longer gap", () => {
    const workouts = [
      summary("push", daysAgo(20), PUSH),
      summary("pull", daysAgo(30), PULL),
    ];

    expect(headline([...PUSH, ...PULL], workouts)).toBe("30 天来第一次练拉");
  });

  it("does not invent a gap for a type with no earlier session", () => {
    expect(headline(LEG, [summary("push", daysAgo(2), PUSH)])).toBe(
      "本周第 2 次训练",
    );
  });

  it("counts the week from Monday to Sunday, this session included", () => {
    const workouts = [
      summary("sun", daysAgo(6), LEG),
      summary("mon", daysAgo(5), LEG),
      summary("wed", daysAgo(3), LEG),
    ];

    expect(headline(LEG, workouts)).toBe("本周第 3 次训练");
    expect(headline(LEG, [workouts[0] as WorkoutSummaryDto])).toBe(
      "本周第 1 次训练",
    );
  });

  it("falls back when the data is missing or the session is not this week", () => {
    expect(headline(LEG, null)).toBe(SAVED_HEADLINE);
    expect(
      buildHeadline({ now: NOW, records: [], workout: null, workouts: [] }),
    ).toBe(SAVED_HEADLINE);
    expect(headline(LEG, [summary("leg", daysAgo(20), LEG)], daysAgo(18))).toBe(
      SAVED_HEADLINE,
    );
  });
});
