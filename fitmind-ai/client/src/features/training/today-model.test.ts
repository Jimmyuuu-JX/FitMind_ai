import { describe, expect, it } from "vitest";

import type {
  WorkoutDetailDto,
  WorkoutSummaryDto,
} from "../../../../shared/src/training";
import type { PlannedWorkoutWithAdherence } from "../assistant/planned-workout-api";
import {
  buildDoneSummary,
  buildRecentWorkouts,
  buildStartPreview,
  buildTodayStatus,
  buildWeek,
  formatTodayCaption,
  getGreeting,
  getPlanStartExercises,
  type TodayInput,
} from "./today-model";

// Saturday 28 November 2026, 15:00 local time.
const NOW = new Date(2026, 10, 28, 15, 0);

const LEG = ["quads", "hamstrings"];
const PUSH = ["chest", "triceps"];
const PULL = ["lats", "biceps"];
const UPPER = ["chest", "lats"];

function workout(
  id: string,
  daysAgo: number,
  muscles: string[],
  overrides: Partial<WorkoutSummaryDto> = {},
): WorkoutSummaryDto {
  return {
    duration_minutes: 52,
    ended_at: null,
    id,
    muscle_groups: muscles,
    notes: null,
    performed_at: new Date(2026, 10, 28 - daysAgo, 9, 0).toISOString(),
    sets_count: 9,
    started_at: null,
    ...overrides,
  };
}

type Status = "done" | "partial" | "missed";

function plan(
  endDate: string,
  exercises: Array<[string, number, Status]>,
  trained = 0,
): PlannedWorkoutWithAdherence {
  return {
    adherence: {
      exercise_adherence_ratio: 0,
      exercises: exercises.map(([name, sets, status]) => ({
        exercise_name: name,
        performed_sets: status === "done" ? sets : 0,
        planned_sets: sets,
        set_completion_ratio: status === "done" ? 1 : 0,
        status,
      })),
      extra_exercise_count: 0,
      planned_exercise_count: exercises.length,
      set_adherence_ratio: 0,
      trained_exercise_count: trained,
    },
    createdAt: "2026-11-24T00:00:00.000Z",
    endDate,
    id: "plan-1",
    plan: { exercises: [], notes: [], strategy: "maintain" },
    sourceMessageId: null,
    startDate: "2026-11-23",
    status: "active",
    updatedAt: "2026-11-24T00:00:00.000Z",
  };
}

function input(
  workouts: WorkoutSummaryDto[],
  currentPlan: PlannedWorkoutWithAdherence | null = null,
): TodayInput {
  return { now: NOW, plan: currentPlan, workouts };
}

function suggestionOf(todayInput: TodayInput) {
  const result = buildTodayStatus(todayInput);

  if (result.status !== "suggestion") {
    throw new Error(`expected a suggestion, got ${result.status}`);
  }

  return result.suggestion;
}

function detail(id: string, exerciseIds: string[]): WorkoutDetailDto {
  return {
    duration_minutes: 52,
    ended_at: null,
    id,
    notes: null,
    performed_at: "2026-11-20T09:00:00.000Z",
    sets: exerciseIds.flatMap((exerciseId) =>
      [1, 2, 3].map((index) => ({
        created_at: "2026-11-20T09:00:00.000Z",
        exercise_id: exerciseId,
        id: `${exerciseId}-${index}`,
        is_warmup: false,
        notes: null,
        reps: 5,
        rpe: null,
        set_index: index,
        weight_kg: 60,
      })),
    ),
    started_at: null,
  };
}

const NAMES = new Map([
  ["a", "杠铃深蹲"],
  ["b", "罗马尼亚硬拉"],
  ["c", "腿举"],
  ["d", "腿弯举"],
]);

describe("getGreeting and formatTodayCaption", () => {
  it("picks the greeting by local hour: 5-11, 11-13, 13-18, otherwise evening", () => {
    const at = (hour: number) => getGreeting(new Date(2026, 10, 28, hour, 0));

    expect([4, 5, 10].map(at)).toEqual(["晚上好", "早上好", "早上好"]);
    expect([11, 12].map(at)).toEqual(["中午好", "中午好"]);
    expect([13, 17].map(at)).toEqual(["下午好", "下午好"]);
    expect([18, 23].map(at)).toEqual(["晚上好", "晚上好"]);
  });

  it("writes the date as month, day and weekday", () => {
    expect(formatTodayCaption(NOW)).toBe("11月28日 周六");
  });
});

describe("buildTodayStatus: state", () => {
  it("is new_user when no workout is loaded", () => {
    expect(buildTodayStatus(input([]))).toEqual({ status: "new_user" });
  });

  it("is done with the latest of today's sessions", () => {
    const early = workout("early", 0, PUSH);
    const late = workout("late", 0, LEG, {
      performed_at: new Date(2026, 10, 28, 12, 0).toISOString(),
    });
    const result = buildTodayStatus(
      input([early, late, workout("old", 3, PULL)]),
    );

    expect(result.status).toBe("done");
    expect(result.status === "done" ? result.workout.id : null).toBe("late");
  });

  it("does not count yesterday evening as today", () => {
    const lateYesterday = workout("y", 1, LEG, {
      performed_at: new Date(2026, 10, 27, 23, 30).toISOString(),
    });

    expect(buildTodayStatus(input([lateYesterday])).status).toBe("suggestion");
  });
});

describe("buildTodayStatus: plan suggestion", () => {
  const exercises: Array<[string, number, Status]> = [
    ["杠铃卧推", 3, "done"],
    ["坐姿划船", 3, "missed"],
    ["侧平举", 4, "partial"],
  ];

  it("trains by plan while unfinished exercises remain", () => {
    const suggestion = suggestionOf(
      input([workout("w", 2, LEG)], plan("2026-11-29", exercises, 1)),
    );

    expect(suggestion.title).toBe("按计划练");
    expect(suggestion.reason).toBe("本周计划还有 2 个动作没练");
    expect(suggestion.source).toEqual({
      exerciseNames: ["坐姿划船", "侧平举"],
      kind: "plan",
      sets: 7,
    });
  });

  it("still counts a plan that ends today", () => {
    const suggestion = suggestionOf(
      input([workout("w", 2, LEG)], plan("2026-11-28", exercises, 1)),
    );

    expect(suggestion.title).toBe("按计划练");
  });

  it("ignores an expired plan", () => {
    const suggestion = suggestionOf(
      input([workout("w", 2, LEG)], plan("2026-11-27", exercises, 1)),
    );

    expect(suggestion.title).not.toBe("按计划练");
  });

  it("falls back to recency when every planned exercise is done", () => {
    const finished: Array<[string, number, Status]> = [["杠铃卧推", 3, "done"]];
    const suggestion = suggestionOf(
      input([workout("w", 2, LEG)], plan("2026-11-29", finished, 1)),
    );

    expect(suggestion.title).not.toBe("按计划练");
  });
});

describe("getPlanStartExercises", () => {
  const exercises: Array<[string, number, Status]> = [
    ["杠铃卧推", 3, "done"],
    ["坐姿划船", 3, "missed"],
    ["侧平举", 4, "partial"],
  ];

  function planned(name: string, sets: number) {
    return {
      basis: "",
      exercise_name: name,
      rep_max: 12,
      rep_min: 8,
      sets,
      target_weight_kg: null,
    };
  }

  it("keeps the plan's order and only the exercises not done yet", () => {
    const current = plan("2026-11-29", exercises, 1);
    current.plan.exercises = [
      planned("侧平举", 4),
      planned("杠铃卧推", 3),
      planned("坐姿划船", 3),
    ];

    expect(
      getPlanStartExercises(current, NOW).map((item) => item.exercise_name),
    ).toEqual(["侧平举", "坐姿划船"]);
  });

  it("reads session exercises when the flat list is empty, once each", () => {
    const current = plan("2026-11-29", exercises, 1);
    current.plan.sessions = [
      {
        estimated_duration_minutes: 50,
        exercises: [planned("坐姿划船", 3)],
        focus_areas: [],
        session_index: 1,
        title: "拉",
      },
      {
        estimated_duration_minutes: 50,
        exercises: [planned("坐姿划船", 3), planned("侧平举", 4)],
        focus_areas: [],
        session_index: 2,
        title: "肩",
      },
    ];

    expect(
      getPlanStartExercises(current, NOW).map((item) => item.exercise_name),
    ).toEqual(["坐姿划船", "侧平举"]);
  });

  it("is empty without a valid plan", () => {
    expect(getPlanStartExercises(null, NOW)).toEqual([]);
    expect(getPlanStartExercises(plan("2026-11-27", exercises), NOW)).toEqual(
      [],
    );
  });
});

describe("buildTodayStatus: recency suggestion", () => {
  it("suggests the type that has gone longest untrained, with the days", () => {
    const suggestion = suggestionOf(
      input([
        workout("push", 1, PUSH),
        workout("pull", 2, PULL),
        workout("leg", 10, LEG),
      ]),
    );

    expect(suggestion.title).toBe("练腿");
    expect(suggestion.reason).toBe("上次练腿是 10 天前");
    expect(suggestion.source).toEqual({ kind: "history", workoutId: "leg" });
  });

  it("counts days by local date across a month boundary", () => {
    const suggestion = suggestionOf(
      input([
        workout("push", 1, PUSH),
        workout("pull", 2, PULL),
        workout("leg", 44, LEG),
      ]),
    );

    expect(suggestion.reason).toBe("上次练腿是 44 天前");
  });

  it("treats a type missing from the loaded records as the longest untrained", () => {
    const suggestion = suggestionOf(
      input([workout("push", 1, PUSH), workout("pull", 40, PULL)]),
    );

    expect(suggestion.title).toBe("练腿");
    expect(suggestion.reason).toBe("最近的记录里还没练过腿");
    expect(suggestion.source).toBeNull();
  });

  it("counts an upper session as having trained both push and pull", () => {
    const suggestion = suggestionOf(
      input([workout("leg", 1, LEG), workout("upper", 4, UPPER)]),
    );

    expect(suggestion.title).toBe("练推");
    expect(suggestion.reason).toBe("上次练推是 4 天前");
  });

  it("breaks ties in the order leg, push, pull", () => {
    const legFirst = suggestionOf(input([workout("upper", 4, UPPER)]));
    const pushOverPull = suggestionOf(
      input([workout("leg", 2, LEG), workout("upper", 4, UPPER)]),
    );

    expect(legFirst.title).toBe("练腿");
    expect(pushOverPull.title).toBe("练推");
  });

  it("adds the upper-body streak to a leg reason at 3 or more", () => {
    const streak3 = suggestionOf(
      input([
        workout("a", 1, PUSH),
        workout("b", 2, PULL),
        workout("c", 3, UPPER),
        workout("leg", 10, LEG),
      ]),
    );
    const streak2 = suggestionOf(
      input([
        workout("a", 1, PUSH),
        workout("b", 2, PULL),
        workout("leg", 10, LEG),
      ]),
    );

    expect(streak3.reason).toBe("上次练腿是 10 天前，上肢已经连练 3 次");
    expect(streak2.reason).toBe("上次练腿是 10 天前");
  });

  it("does not add the streak note to a push or pull suggestion", () => {
    const suggestion = suggestionOf(
      input([
        workout("leg", 1, LEG),
        workout("a", 2, PULL),
        workout("b", 3, PULL),
        workout("c", 4, PULL),
        workout("push", 9, PUSH),
      ]),
    );

    expect(suggestion.title).toBe("练推");
    expect(suggestion.reason).toBe("上次练推是 9 天前");
  });
});

describe("buildStartPreview", () => {
  const history = { kind: "history", workoutId: "w" } as const;

  it("lists up to three names and counts the rest", () => {
    const preview = buildStartPreview(
      history,
      detail("w", ["a", "b", "c", "d"]),
      NAMES,
    );

    expect(preview).toEqual({
      exercises: "杠铃深蹲 · 罗马尼亚硬拉 · 腿举 等 4 个动作",
      summary: "4 个动作 · 12 组 · 已按上次的重量填好",
    });
  });

  it("lists every name when there are three or fewer", () => {
    const preview = buildStartPreview(
      history,
      detail("w", ["a", "b", "c"]),
      NAMES,
    );

    expect(preview?.exercises).toBe("杠铃深蹲 · 罗马尼亚硬拉 · 腿举");
    expect(preview?.summary).toBe("3 个动作 · 9 组 · 已按上次的重量填好");
  });

  it("has no preview without a source, a detail, or a matching detail", () => {
    expect(buildStartPreview(null, detail("w", ["a"]), NAMES)).toBeNull();
    expect(buildStartPreview(history, null, NAMES)).toBeNull();
    expect(
      buildStartPreview(history, detail("other", ["a"]), NAMES),
    ).toBeNull();
  });

  it("previews a plan without the last-weights note", () => {
    const preview = buildStartPreview(
      { exerciseNames: ["卧推", "划船"], kind: "plan", sets: 6 },
      null,
      NAMES,
    );

    expect(preview).toEqual({
      exercises: "卧推 · 划船",
      summary: "2 个动作 · 6 组",
    });
  });
});

describe("buildWeek", () => {
  const workouts = [
    workout("today", 0, LEG),
    workout("wed", 3, PUSH),
    workout("mon", 5, PULL),
    workout("lastSun", 6, PUSH),
  ];

  it("marks the trained days of Monday to Sunday and today", () => {
    const week = buildWeek(input(workouts));

    expect(week.days.map((day) => day.label)).toEqual([
      "一",
      "二",
      "三",
      "四",
      "五",
      "六",
      "日",
    ]);
    expect(week.days[0]?.dateKey).toBe("2026-11-23");
    expect(week.days[6]?.dateKey).toBe("2026-11-29");
    expect(week.days.map((day) => day.trained)).toEqual([
      true,
      false,
      true,
      false,
      false,
      true,
      false,
    ]);
    expect(week.days.map((day) => day.isToday)).toEqual([
      false,
      false,
      false,
      false,
      false,
      true,
      false,
    ]);
    expect(week.trainedDays).toBe(3);
  });

  it("reports plan progress only while the plan is valid", () => {
    const five: Array<[string, number, Status]> = ["a", "b", "c", "d", "e"].map(
      (name) => [name, 3, "missed"],
    );

    expect(
      buildWeek(input(workouts, plan("2026-11-29", five, 3))).plan,
    ).toEqual({
      planned: 5,
      trained: 3,
    });
    expect(
      buildWeek(input(workouts, plan("2026-11-27", five, 3))).plan,
    ).toBeNull();
    expect(buildWeek(input(workouts)).plan).toBeNull();
  });
});

describe("buildRecentWorkouts", () => {
  const workouts = [
    workout("w4", 9, PULL),
    workout("w3", 3, PULL, { sets_count: 12 }),
    workout("w2", 1, LEG, { duration_minutes: null, sets_count: 6 }),
    workout("w1", 0, [], { notes: "胸肩训练 1" }),
  ];

  it("lists the three newest, whatever order they arrive in", () => {
    expect(buildRecentWorkouts(workouts, NOW).map((row) => row.id)).toEqual([
      "w1",
      "w2",
      "w3",
    ]);
  });

  it("titles by note, else by type, and describes sets and minutes", () => {
    const [first, second] = buildRecentWorkouts(workouts, NOW);

    expect(first).toMatchObject({
      subtitle: "9 组 · 52 分钟",
      title: "胸肩训练 1",
      type: "push",
    });
    expect(second).toMatchObject({
      subtitle: "6 组",
      title: "腿",
      type: "leg",
    });
  });

  it("labels dates as 今天, 昨天, then month and day", () => {
    expect(
      buildRecentWorkouts(workouts, NOW).map((row) => row.dateLabel),
    ).toEqual(["今天", "昨天", "11月25日"]);
  });
});

describe("buildDoneSummary", () => {
  const done = workout("w", 0, LEG);

  it("writes type, exercise count and minutes once the detail is in", () => {
    expect(buildDoneSummary(done, detail("w", ["a", "b", "c"]))).toBe(
      "腿 · 3 个动作 · 52 分钟",
    );
  });

  it("leaves out the exercise count until the detail arrives", () => {
    expect(buildDoneSummary(done, null)).toBe("腿 · 52 分钟");
    expect(buildDoneSummary(done, detail("other", ["a"]))).toBe("腿 · 52 分钟");
  });
});
