import { describe, expect, it } from "vitest";

import type { WorkoutDetailDto } from "../../../../shared/src/training";
import {
  buildEvidenceSourceLine,
  buildEvidenceWorkoutRows,
  formatSuggestedNumbersLine,
  formatUnverifiedClaimsLine,
  getEvidenceExerciseIds,
  getEvidencePill,
} from "./assistant-evidence";
import type { AssistantChatMessage } from "./assistant-types";

const BENCH = "ex-bench";
const ROW = "ex-row";
const names = new Map([
  [BENCH, "杠铃卧推"],
  [ROW, "杠铃划船"],
]);

function set(
  id: string,
  exerciseId: string,
  setIndex: number,
  weightKg: number,
  reps: number,
) {
  return {
    created_at: "2026-11-22T10:00:00.000Z",
    exercise_id: exerciseId,
    id,
    is_warmup: false,
    notes: null,
    reps,
    rpe: null,
    set_index: setIndex,
    weight_kg: weightKg,
  };
}

function workout(
  id: string,
  performedAt: string,
  sets: WorkoutDetailDto["sets"],
): WorkoutDetailDto {
  return {
    duration_minutes: 60,
    ended_at: null,
    id,
    notes: null,
    performed_at: performedAt,
    sets,
    started_at: null,
  };
}

function answer(patch: Partial<AssistantChatMessage>): AssistantChatMessage {
  return { id: "a1", role: "assistant", text: "回答", ...patch };
}

const evidence = (workoutIds: string[]) => ({
  calculationRules: ["rule"],
  setIds: [],
  toolNames: ["get_exercise_progress"],
  workoutIds,
});

describe("getEvidencePill", () => {
  it("counts distinct workouts on a verified answer", () => {
    expect(
      getEvidencePill(
        answer({
          evidence: evidence(["w1", "w2", "w1"]),
          faithfulness: {
            checkedNumbers: 2,
            status: "verified",
            unverifiedClaimCount: 0,
            unverifiedClaims: [],
            suggestedNumbers: [],
          },
        }),
      ),
    ).toEqual({
      isExpandable: true,
      label: "数字已核对 · 依据 2 次训练",
      tone: "success",
    });
  });

  it("falls back to knowledge sources, then to a plain label", () => {
    const verified = {
      checkedNumbers: 1,
      status: "verified" as const,
      unverifiedClaimCount: 0,
      unverifiedClaims: [],
      suggestedNumbers: [],
    };
    const source = {
      category: "c",
      chunkText: "",
      id: "s1",
      sourceType: "t",
      tags: [],
      title: "渐进超负荷",
    };

    expect(
      getEvidencePill(
        answer({ faithfulness: verified, sources: [source, source] }),
      )?.label,
    ).toBe("数字已核对 · 参考 2 篇资料");
    expect(getEvidencePill(answer({ faithfulness: verified }))).toEqual({
      isExpandable: false,
      label: "数字已核对",
      tone: "success",
    });
  });

  it("says which part is advice, and never calls it checked", () => {
    const advised = {
      checkedNumbers: 2,
      status: "verified" as const,
      suggestedNumbers: ["80"],
      unverifiedClaimCount: 0,
      unverifiedClaims: [],
    };

    expect(
      getEvidencePill(
        answer({ evidence: evidence(["w1"]), faithfulness: advised }),
      ),
    ).toEqual({
      isExpandable: true,
      label: "依据 1 次训练 · 含教练建议",
      tone: "neutral",
    });
    expect(getEvidencePill(answer({ faithfulness: advised }))).toEqual({
      isExpandable: false,
      label: "数字是教练的建议",
      tone: "neutral",
    });
    expect(formatSuggestedNumbersLine(["80", "5", "80"])).toBe(
      "这些数字是教练的建议，不是你的记录：80、5",
    );
    expect(formatSuggestedNumbersLine([])).toBeNull();
  });

  it("shows nothing when the answer holds no number and no evidence", () => {
    expect(
      getEvidencePill(
        answer({
          faithfulness: {
            checkedNumbers: 0,
            status: "verified",
            suggestedNumbers: [],
            unverifiedClaimCount: 0,
            unverifiedClaims: [],
          },
        }),
      ),
    ).toBeNull();
  });

  it("counts the unmatched numbers on a flagged answer", () => {
    expect(
      getEvidencePill(
        answer({
          evidence: evidence(["w1"]),
          faithfulness: {
            checkedNumbers: 4,
            status: "flagged",
            unverifiedClaimCount: 2,
            unverifiedClaims: ["92.5", "3"],
            suggestedNumbers: [],
          },
        }),
      ),
    ).toEqual({
      isExpandable: true,
      label: "有 2 处数字待核",
      tone: "warning",
    });
  });

  it("shows nothing without a check result or on a safety answer", () => {
    expect(getEvidencePill(answer({ evidence: evidence(["w1"]) }))).toBeNull();
    expect(
      getEvidencePill(
        answer({
          faithfulness: {
            checkedNumbers: 0,
            status: "verified",
            unverifiedClaimCount: 0,
            unverifiedClaims: [],
            suggestedNumbers: [],
          },
          safety: { boundary: "medical_boundary" },
        }),
      ),
    ).toBeNull();
  });
});

describe("evidence rows", () => {
  const workouts = [
    workout("w-old", "2026-10-25T10:00:00.000Z", [
      set("s1", BENCH, 1, 70, 5),
      set("s2", BENCH, 2, 70, 5),
    ]),
    workout("w-new", "2026-11-22T10:00:00.000Z", [
      set("s3", BENCH, 1, 77.5, 5),
      set("s4", BENCH, 2, 77.5, 5),
      set("s5", BENCH, 3, 75, 6),
      set("s6", ROW, 1, 60, 8),
      set("s7", ROW, 2, 60, 8),
    ]),
    workout("w-uncited", "2026-11-01T10:00:00.000Z", [
      set("s8", ROW, 1, 55, 8),
      set("s9", ROW, 2, 55, 8),
      set("s10", ROW, 3, 55, 8),
    ]),
  ];
  const cited = ["s1", "s2", "s3", "s4", "s5", "s6"];

  it("lists cited sets per exercise, newest workout first", () => {
    expect(buildEvidenceWorkoutRows(workouts, cited, names)).toEqual([
      {
        dateLabel: "11月22日",
        lines: ["杠铃卧推 77.5 kg × 5 · 2 组，75 kg × 6", "杠铃划船 60 kg × 8"],
        workoutId: "w-new",
      },
      {
        dateLabel: "11月1日",
        lines: ["杠铃划船 · 3 组"],
        workoutId: "w-uncited",
      },
      {
        dateLabel: "10月25日",
        lines: ["杠铃卧推 70 kg × 5 · 2 组"],
        workoutId: "w-old",
      },
    ]);
  });

  it("names the exercises, the date span, and the workout count", () => {
    expect(buildEvidenceSourceLine(workouts, cited, names)).toBe(
      "来源：杠铃卧推、杠铃划船 · 10月25日–11月22日 · 3 次训练",
    );
    expect(buildEvidenceSourceLine([], cited, names)).toBeNull();
  });

  it("asks for names of cited exercises and of workouts cited whole", () => {
    expect(getEvidenceExerciseIds(workouts, ["s1", "s3"])).toEqual([
      BENCH,
      ROW,
    ]);
    expect(getEvidenceExerciseIds([workouts[1]!], ["s3"])).toEqual([BENCH]);
  });

  it("names what a workout cited as a whole held", () => {
    const squat = "ex-squat";
    const many = workout("w-many", "2026-11-28T10:00:00.000Z", [
      { ...set("m1", ROW, 1, 60, 8), created_at: "2026-11-28T10:10:00.000Z" },
      { ...set("m2", BENCH, 1, 80, 5), created_at: "2026-11-28T10:00:00.000Z" },
      {
        ...set("m3", squat, 1, 100, 5),
        created_at: "2026-11-28T10:20:00.000Z",
      },
      { ...set("m4", BENCH, 2, 80, 5), created_at: "2026-11-28T10:05:00.000Z" },
    ]);
    const empty = workout("w-empty", "2026-11-27T10:00:00.000Z", []);

    expect(
      buildEvidenceWorkoutRows([many, empty], [], names).map(
        (row) => row.lines,
      ),
    ).toEqual([["杠铃卧推、杠铃划船等 3 个动作 · 4 组"], ["0 组"]]);
  });

  it("lists the unmatched numbers", () => {
    expect(formatUnverifiedClaimsLine(["92.5", "3"])).toBe(
      "这几个数字没在你的记录里对上：92.5、3",
    );
    expect(formatUnverifiedClaimsLine([])).toBeNull();
  });
});
