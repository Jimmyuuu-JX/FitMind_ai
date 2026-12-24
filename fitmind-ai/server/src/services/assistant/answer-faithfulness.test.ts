import { describe, expect, it } from "vitest";

import type { AssistantStructuredAnswer } from "./assistant-answer-composer.js";
import {
  enforceFaithfulnessInDev,
  verifiedNumbersIn,
  verifyAnswerFaithfulness,
} from "./answer-faithfulness.js";

function buildAnswer(
  overrides: Partial<AssistantStructuredAnswer> = {},
): AssistantStructuredAnswer {
  return {
    summary: "占位 summary。",
    bullets: [],
    conclusion: "占位 conclusion。",
    recommendation: "占位 recommendation。",
    evidence: {
      source: "deterministic_tool_executor",
      tool_names: ["get_weekly_training_report"],
      workout_ids: [],
      set_ids: [],
      calculation_rules: [],
    },
    sources: [],
    intent: "weekly_report",
    limitations: [],
    ...overrides,
  };
}

const weeklyToolOutput = {
  status: "ready",
  range: { start_date: "2026-06-01", end_date: "2026-06-07" },
  totals: {
    workout_count: 4,
    set_count: 40,
    total_reps: 320,
    total_volume: 12000,
  },
  frequency: { range_days: 7, workouts_per_week: 4 },
  top_muscle_groups: [{ muscle_group_name: "胸", contribution_ratio: 0.4 }],
  evidence: {
    workout_ids: ["w1", "w2"],
    set_ids: ["s1"],
    calculation_rules: ["weekly_rule"],
  },
};

describe("verifyAnswerFaithfulness", () => {
  it("verifies when every number traces back to tool output", () => {
    const answer = buildAnswer({
      summary: "本周共记录 4 次训练，40 组，320 次，总训练量约 12000 kg。",
      bullets: ["近 7 天平均训练频率：约每周 4 次。"],
      conclusion: "训练量来自已记录 workout，不是模型猜测。",
      recommendation: "下周保持 4 次频率即可。",
    });

    const result = verifyAnswerFaithfulness(answer, [weeklyToolOutput]);

    expect(result.status).toBe("verified");
    expect(result.unverifiedClaims).toHaveLength(0);
    expect(result.checkedNumbers).toBeGreaterThan(0);
  });

  it("flags a fabricated number that never appears in tool output", () => {
    const answer = buildAnswer({
      summary: "本周共记录 4 次训练，最高重量竟达到 999 kg。",
    });

    const result = verifyAnswerFaithfulness(answer, [weeklyToolOutput]);

    expect(result.status).toBe("flagged");
    expect(result.unverifiedClaims).toContain("999");
    // 真实数据 4 不应被误标。
    expect(result.unverifiedClaims).not.toContain("4");
  });

  it("does not false-flag toLocaleString commas or percent rounding", () => {
    const answer = buildAnswer({
      // 12000 → toLocaleString "12,000"；ratio 0.4 → formatPercent "40.0%"。
      summary: "总训练量约 12,000 kg，占比最高肌群约 40.0%。",
      bullets: ["近 7 天约每周 4 次。"],
    });

    const result = verifyAnswerFaithfulness(answer, [weeklyToolOutput]);

    expect(result.status).toBe("verified");
    expect(result.unverifiedClaims).toHaveLength(0);
  });

  it("treats array length as an acceptable derived count", () => {
    const answer = buildAnswer({
      // 2 = evidence.workout_ids.length（派生计数，非原始值）。
      summary: "这个总结来自 2 条已记录 workout 和 1 条 set。",
    });

    const result = verifyAnswerFaithfulness(answer, [weeklyToolOutput]);

    expect(result.status).toBe("verified");
    expect(result.unverifiedClaims).toHaveLength(0);
  });

  it("does not read the 1 in 1RM as a number", () => {
    const result = verifyAnswerFaithfulness(
      buildAnswer({
        summary: "估算 1RM 维持在 12000 附近。",
        bullets: [],
        conclusion: "",
        recommendation: "",
      }),
      [weeklyToolOutput],
    );

    expect(result).toMatchObject({ status: "verified", unverifiedClaims: [] });
  });

  it("ignores structural ordinals like 第N步", () => {
    const answer = buildAnswer({
      summary: "当前记录训练次数：0 次，规划在第1步就停止了。",
    });

    const result = verifyAnswerFaithfulness(answer, [
      { totals: { workout_count: 0 } },
    ]);

    expect(result.status).toBe("verified");
    expect(result.unverifiedClaims).toHaveLength(0);
  });

  it("flags a cited UUID that is absent from evidence and sources", () => {
    const strayId = "11111111-2222-3333-4444-555555555555";
    const answer = buildAnswer({
      summary: `这条结论引用了 workout ${strayId}。`,
    });

    const result = verifyAnswerFaithfulness(answer, [weeklyToolOutput]);

    expect(result.status).toBe("flagged");
    expect(result.unverifiedClaims).toContain(strayId);
  });

  it("accepts a cited UUID that is present in evidence", () => {
    const knownId = "11111111-2222-3333-4444-555555555555";
    const answer = buildAnswer({
      summary: `这条结论引用了 workout ${knownId}。`,
      evidence: {
        source: "deterministic_tool_executor",
        tool_names: ["get_weekly_training_report"],
        workout_ids: [knownId],
        set_ids: [],
        calculation_rules: [],
      },
    });

    const result = verifyAnswerFaithfulness(answer, [weeklyToolOutput]);

    expect(result.status).toBe("verified");
    expect(result.unverifiedClaims).toHaveLength(0);
  });
});

describe("enforceFaithfulnessInDev", () => {
  it("never throws on a verified result", () => {
    expect(() =>
      enforceFaithfulnessInDev({
        status: "verified",
        checkedNumbers: 1,
        unverifiedClaims: [],
      }),
    ).not.toThrow();
  });

  it("does not throw on flagged results by default (annotate, not block)", () => {
    const previous = process.env.FAITHFULNESS_STRICT;
    delete process.env.FAITHFULNESS_STRICT;

    expect(() =>
      enforceFaithfulnessInDev({
        status: "flagged",
        checkedNumbers: 1,
        unverifiedClaims: ["999"],
      }),
    ).not.toThrow();

    if (previous !== undefined) {
      process.env.FAITHFULNESS_STRICT = previous;
    }
  });
});

describe("advice numbers", () => {
  const bench = { best_weight_kg: 77.5, sets: 4, reps: 5 };
  const check = (summary: string, allowAdvice = true) =>
    verifyAnswerFaithfulness(
      buildAnswer({ summary, conclusion: "", recommendation: "" }),
      [bench],
      [],
      { allowAdvice },
    );

  it.each([
    ["下次可以试 80 kg，做 3 组", ["80", "3"]],
    ["每天每公斤体重 1.6–2.2 克蛋白质", ["1.6", "2.2"]],
    ["你一直停在 77.5 kg；直接上 80 kg 容易掉次数", ["80"]],
    ["有氧 30 分钟就够", ["30"]],
    ["1.6–2.0 克就已经够用", ["1.6", "2.0"]],
    ["做到两组都是 6 次后再上 80 kg", ["6", "80"]],
    ["等 4 组都能做到 6 次，再升到 80kg", ["6", "80"]],
    ["先在 77.5 kg 争取做到 9 次，或者直接试 80kg", ["9", "80"]],
    ["争取 5 次做到 6 次，或者第一组上 80 公斤", ["5", "6", "80"]],
    ["这次做到了，再上 80kg 就很稳了", ["80"]],
    ["深蹲从 90–95 kg 起步", ["90", "95"]],
    ["想试的话先从 3 个动作、每个 8–12 次开始", ["3", "8", "12"]],
    ["重量不变，次数变多（同样 60 kg，从 8 次做到 10 次）", ["60", "8", "10"]],
    ["把次数做多（比如同一个重量从 8 次做到 12 次）", ["8", "12"]],
    [
      "重量取平时最大重量的 70%–80%，总时长控制在 40 分钟左右",
      ["70%", "80%", "40"],
    ],
  ])("keeps advice apart from the records: %s", (text, suggested) => {
    expect(check(text)).toMatchObject({
      status: "verified",
      suggestedNumbers: suggested,
      unverifiedClaims: [],
    });
  });

  it.each([
    ["你的卧推已经 82.5kg", ["82.5"]],
    ["最近 30 天练了 12 次，最大重量 90 kg", ["12", "90"]],
    ["82.5kg 是你的最大重量", ["82.5"]],
    ["建议下次加一点，你上次做到 85 kg", ["85"]],
    ["下次试 80 kg。你的记录里最高是 85 kg", ["85"]],
    ["你上次做到 77.5 kg 后再上到 85 kg", ["85"]],
    ["做到 77.5 kg，后来又再上到 85 kg", ["85"]],
    ["最近卧推直接试 85 kg 也成功", ["85"]],
    ["上个月深蹲从 90–95 kg 起步", ["90", "95"]],
    ["你从 90–95 kg 起步", ["95"]],
    ["同样 60 kg，你从 8 次做到 10 次", ["10"]],
    ["卧推从 8 次做到 10 次", ["10"]],
    ["你练到了最大重量的 95%", ["95%"]],
    ["你做到 85 kg", ["85"]],
    ["你做到了 85 kg，再升了 90 kg", ["85", "90"]],
    ["卧推做到 85 kg，再上 90 kg", ["85"]],
    ["卧推做到 9 次后再上了 85 kg", ["9", "85"]],
    ["卧推从 70 kg 涨到 85 kg", ["85"]],
  ])("still flags a made-up record: %s", (text, unverified) => {
    expect(check(text)).toMatchObject({
      status: "flagged",
      unverifiedClaims: unverified,
    });
  });

  it("flags every unmatched number unless advice is allowed", () => {
    expect(check("下次可以试 80 kg", false)).toEqual({
      status: "flagged",
      checkedNumbers: 1,
      unverifiedClaims: ["80"],
    });
  });

  it("calls advice advice even when it happens to equal some statistic", () => {
    const run = (summary: string) =>
      verifyAnswerFaithfulness(
        buildAnswer({ summary, conclusion: "", recommendation: "" }),
        [bench, { total_reps: 80 }],
        [],
        { allowAdvice: true },
      );

    expect(run("建议下次试 80 kg")).toMatchObject({
      status: "verified",
      suggestedNumbers: ["80"],
    });
    // Falling back to a weight the answer quoted from the records is no news.
    expect(
      run("你最近都是 77.5 kg。建议吃力就退回 77.5 kg").suggestedNumbers,
    ).toBeUndefined();
  });

  it("does not count the period looked at as a claim", () => {
    expect(check("你说个名字，我去看最近这 30 天的变化")).toEqual({
      status: "verified",
      checkedNumbers: 0,
      unverifiedClaims: [],
    });
  });

  it("reads tonnes against the kilograms in the records", () => {
    const volume = (text: string) =>
      verifyAnswerFaithfulness(buildAnswer({ summary: text }), [
        { total_volume: 10390 },
      ]).status;

    expect(volume("最近 总训练量约 10.4 吨")).toBe("verified");
    expect(volume("最近 总训练量约 12 吨")).toBe("flagged");
  });

  it("does not read a list number as a claim", () => {
    expect(verifiedNumbersIn("1. 卧推 80 kg\n2. 划船 2.5 kg", [])).toEqual([
      80, 2.5,
    ]);
  });
});
