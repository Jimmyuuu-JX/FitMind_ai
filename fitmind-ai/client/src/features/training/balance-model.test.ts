import { describe, expect, it } from "vitest";

import {
  buildBalanceConclusion,
  buildBalanceShares,
  formatShare,
  getBalanceType,
} from "./balance-model";
import type { MuscleLoadGroup } from "./muscle-load-api";

let counter = 0;

function group(
  name: string,
  weightedVolume: number,
  setCount = 4,
): MuscleLoadGroup {
  counter += 1;

  return {
    contribution_ratio: 0,
    muscle_group_id: `mg-${counter}`,
    muscle_group_name: name,
    raw_volume: weightedVolume,
    set_count: setCount,
    top_exercises: [],
    total_reps: setCount * 8,
    weighted_volume: weightedVolume,
  };
}

function load(groups: MuscleLoadGroup[], workoutCount = 3) {
  return {
    by_muscle_group: groups,
    totals: {
      muscle_group_count: groups.length,
      set_count: 12,
      total_raw_volume: 0,
      total_reps: 0,
      total_weighted_volume: groups.reduce((s, g) => s + g.weighted_volume, 0),
      workout_count: workoutCount,
    },
  };
}

describe("getBalanceType", () => {
  it("maps the dictionary's muscle names through the body-part map", () => {
    expect(getBalanceType("胸")).toBe("push");
    expect(getBalanceType("上胸")).toBe("push");
    expect(getBalanceType("三角肌前束")).toBe("push");
    expect(getBalanceType("肱三头肌")).toBe("push");
    expect(getBalanceType("背阔肌")).toBe("pull");
    expect(getBalanceType("上背")).toBe("pull");
    expect(getBalanceType("肱二头肌")).toBe("pull");
    expect(getBalanceType("股四头肌")).toBe("leg");
    expect(getBalanceType("腘绳肌")).toBe("leg");
    expect(getBalanceType("臀大肌")).toBe("leg");
    expect(getBalanceType("核心")).toBe("other");
    expect(getBalanceType("前臂")).toBe("other");
  });
});

describe("buildBalanceShares", () => {
  it("sums groups into types by weighted volume, largest first, children inside", () => {
    const shares = buildBalanceShares([
      group("胸", 3000, 9),
      group("肱三头肌", 1000, 6),
      group("背阔肌", 2500, 8),
      group("股四头肌", 1500, 5),
      group("核心", 2000, 6),
      group("小腿", 0, 2),
    ]);

    expect(shares.map((share) => share.type)).toEqual([
      "push",
      "pull",
      "other",
      "leg",
    ]);
    expect(shares[0]?.ratio).toBeCloseTo(0.4);
    expect(shares[0]?.groups).toEqual([
      { id: expect.any(String), name: "胸", ratio: 0.3, setCount: 9 },
      { id: expect.any(String), name: "肱三头肌", ratio: 0.1, setCount: 6 },
    ]);
    // A zero-volume group and a type with no volume are left out.
    expect(
      shares.flatMap((share) => share.groups.map((g) => g.name)),
    ).not.toContain("小腿");
  });

  it("returns nothing when no group carries volume", () => {
    expect(buildBalanceShares([group("胸", 0)])).toEqual([]);
    expect(buildBalanceShares([])).toEqual([]);
  });
});

describe("buildBalanceConclusion", () => {
  it("says there was no training in the range", () => {
    expect(buildBalanceConclusion(4, load([], 0))).toBe("这 4 周还没有训练");
    expect(buildBalanceConclusion(12, load([], 0))).toBe("这 12 周还没有训练");
  });

  it("says the work was all upper body: 腿 < 10% and 推 + 拉 ≥ 85%", () => {
    const shares = load([
      group("胸", 5500),
      group("背阔肌", 3800),
      group("股四头肌", 500),
      group("核心", 200),
    ]);

    expect(buildBalanceConclusion(4, shares)).toBe("训练量全在上肢");
  });

  it("does not call it upper body when the rest is core, not push and pull", () => {
    // 腿 5%, 推 + 拉 80%, 核心 15%: the push-pull sum misses 85%.
    const shares = load([
      group("胸", 5000),
      group("背阔肌", 3000),
      group("股四头肌", 500),
      group("核心", 1500),
    ]);

    expect(buildBalanceConclusion(4, shares)).toBe("练推最多，练腿最少");
  });

  it("names the type that took 60% or more", () => {
    const shares = load([
      group("胸", 6500),
      group("背阔肌", 1000),
      group("股四头肌", 2000),
      group("核心", 500),
    ]);

    expect(buildBalanceConclusion(4, shares)).toBe("这 4 周大多在练推");
    expect(buildBalanceConclusion(12, shares)).toBe("这 12 周大多在练推");
  });

  it("calls it balanced when no type passes 45%", () => {
    const shares = load([
      group("胸", 3500),
      group("背阔肌", 3300),
      group("股四头肌", 2700),
      group("核心", 500),
    ]);

    expect(buildBalanceConclusion(4, shares)).toBe("这 4 周比较均衡");
  });

  it("otherwise names the most and the least of 推 / 拉 / 腿", () => {
    const shares = load([
      group("胸", 5000),
      group("背阔肌", 3000),
      group("股四头肌", 1500),
      group("核心", 500),
    ]);

    expect(buildBalanceConclusion(4, shares)).toBe("练推最多，练腿最少");
  });

  it("names a type that was not trained at all as the least", () => {
    const shares = load([
      group("背阔肌", 5000),
      group("股四头肌", 4000),
      group("核心", 1000),
    ]);

    expect(buildBalanceConclusion(4, shares)).toBe("练拉最多，练推最少");
  });

  it("does not claim there was no training when it only lacked weights", () => {
    expect(buildBalanceConclusion(4, load([group("核心", 0)], 2))).toBe(
      "这 4 周的训练都没记重量",
    );
  });
});

describe("formatShare", () => {
  it("rounds to whole percent and never shows a present share as 0%", () => {
    expect(formatShare(0.623)).toBe("62%");
    expect(formatShare(0.004)).toBe("<1%");
    expect(formatShare(0)).toBe("0%");
  });
});
