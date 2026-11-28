import { describe, expect, it } from "vitest";

import { isWeeklyPlanCreationRequest } from "./assistant-weekly-plan-entry";

describe("assistant weekly-plan entry", () => {
  it.each([
    "给我下周计划",
    "帮我做一个下周训练计划",
    "生成本周健身计划",
    "安排一份本周计划",
    // The suggestion's own words, typed.
    "帮我排一下下周计划",
    "排个下周训练计划",
    "帮我定一下本周计划",
  ])("routes %s into the structured setup", (message) => {
    expect(isWeeklyPlanCreationRequest(message)).toBe(true);
  });

  it.each([
    "为什么调整下周计划？",
    "本周训练怎么样？",
    "解释当前计划",
    "下周计划排得合理吗",
  ])("keeps %s in ordinary chat", (message) => {
    expect(isWeeklyPlanCreationRequest(message)).toBe(false);
  });
});
