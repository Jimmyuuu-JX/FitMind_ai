import { describe, expect, it } from "vitest";

import {
  DEFAULT_PLAN_PREFERENCES,
  preferencesFromProfile,
} from "./assistant-plan-preferences";
import {
  buildCoachSuggestions,
  getWaitingLabel,
} from "./assistant-suggestions";

describe("getWaitingLabel", () => {
  it("follows the live stream state", () => {
    expect(getWaitingLabel("tool_calling")).toBe("正在看你的训练记录");
    expect(getWaitingLabel("retrieving")).toBe("正在看你的训练记录");
    for (const status of ["thinking", "planning", "answering"] as const) {
      expect(getWaitingLabel(status)).toBe("正在整理回答");
    }
  });
});

describe("buildCoachSuggestions", () => {
  it("offers the fixed questions with their modes when no exercise is selected", () => {
    expect(buildCoachSuggestions(null)).toEqual([
      { label: "我最近练得怎么样", mode: "training_overview" },
      { label: "今天练什么", mode: "next_training_focus" },
      { label: "我是不是偏科", mode: "training_imbalance" },
      { label: "帮我排一下下周计划", mode: "next_week_plan" },
    ]);
  });

  it("asks about the exercise selected on 进展, with its id", () => {
    const suggestions = buildCoachSuggestions({
      id: "ex-bench",
      name: "杠铃卧推",
    });

    expect(suggestions).toContainEqual({
      exerciseId: "ex-bench",
      label: "杠铃卧推最近有进步吗",
      mode: "exercise_progress",
    });
    expect(suggestions.length).toBeGreaterThanOrEqual(3);
    expect(suggestions.length).toBeLessThanOrEqual(4);
  });

  it("never offers an exercise question without a selected exercise", () => {
    expect(
      buildCoachSuggestions(null).some(
        (suggestion) => suggestion.mode === "exercise_progress",
      ),
    ).toBe(false);
  });
});

describe("preferencesFromProfile", () => {
  it("takes training days and equipment from the profile", () => {
    expect(
      preferencesFromProfile({
        availableEquipment: ["barbell", "dumbbell"],
        weeklyDays: 5,
      }),
    ).toEqual({
      available_equipment: ["barbell", "dumbbell"],
      focus_areas: [],
      readiness: "ready",
      session_duration_minutes: 60,
      weekly_days: 5,
    });
  });

  it("falls back to bodyweight when the profile lists no equipment", () => {
    expect(
      preferencesFromProfile({ availableEquipment: [], weeklyDays: 2 })
        .available_equipment,
    ).toEqual(["bodyweight"]);
    expect(DEFAULT_PLAN_PREFERENCES.available_equipment).toEqual([
      "bodyweight",
    ]);
  });
});
