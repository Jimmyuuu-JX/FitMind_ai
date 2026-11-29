import { describe, expect, it } from "vitest";

import {
  buildBalanceConclusion,
  buildBalanceShares,
  formatShare,
  getBalanceType,
} from "./balance-model";
import type { MuscleLoadGroup } from "./muscle-load-api";

let counter = 0;

/** Seeded dictionary codes by name_zh. */
const CODE_BY_NAME: Record<string, string> = {
  三角肌前束: "front_delts",
  三角肌后束: "rear_delts",
  小腿: "calves",
  核心: "core",
  肱三头肌: "triceps",
  肱二头肌: "biceps",
  股四头肌: "quads",
  胸: "chest",
  背阔肌: "lats",
};

function group(
  name: string,
  weightedVolume: number,
  setCount = 4,
): MuscleLoadGroup {
  counter += 1;

  return {
    contribution_ratio: 0,
    muscle_group_code: CODE_BY_NAME[name] ?? "unknown",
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
  it("classifies muscles by code, rear delts on the pull side", () => {
    expect(getBalanceType("chest")).toBe("push");
    expect(getBalanceType("upper_chest")).toBe("push");
    expect(getBalanceType("front_delts")).toBe("push");
    expect(getBalanceType("side_delts")).toBe("push");
    expect(getBalanceType("shoulders")).toBe("push");
    expect(getBalanceType("triceps")).toBe("push");
    expect(getBalanceType("rear_delts")).toBe("pull");
    expect(getBalanceType("lats")).toBe("pull");
    expect(getBalanceType("upper_back")).toBe("pull");
    expect(getBalanceType("biceps")).toBe("pull");
    expect(getBalanceType("quads")).toBe("leg");
    expect(getBalanceType("hamstrings")).toBe("leg");
    expect(getBalanceType("glutes")).toBe("leg");
    expect(getBalanceType("calves")).toBe("leg");
    expect(getBalanceType("core")).toBe("other");
    expect(getBalanceType("forearms")).toBe("other");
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

describe("rear delts", () => {
  it("count toward 拉, not 推", () => {
    const shares = buildBalanceShares([
      group("胸", 5000),
      group("三角肌后束", 3000),
      group("背阔肌", 2000),
    ]);

    expect(
      Object.fromEntries(shares.map((share) => [share.type, share.ratio])),
    ).toEqual({ pull: 0.5, push: 0.5 });
  });
});
