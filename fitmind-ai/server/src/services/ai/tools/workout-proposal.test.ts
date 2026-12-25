import { beforeEach, describe, expect, it, vi } from "vitest";

const profile = vi.hoisted(() => ({ getAthleteProfile: vi.fn() }));
vi.mock("../../athlete-profile-service.js", () => profile);

function exercise(
  id: string,
  code: string,
  name: string,
  equipment: string,
  movement: string,
  muscle: string,
) {
  return {
    id,
    code,
    name_zh: name,
    name_en: code,
    equipment,
    movement_pattern: movement,
    muscles: [{ code: muscle, contribution_weight: 1, is_primary: true }],
  };
}

vi.mock("../../training/dictionary-service.js", () => ({
  searchDictionaryExercises: async () => ({
    items: [
      exercise(
        "bench",
        "bench_press_barbell",
        "杠铃卧推",
        "barbell",
        "horizontal_push",
        "chest",
      ),
      exercise(
        "dbbench",
        "bench_press_dumbbell",
        "哑铃卧推",
        "dumbbell",
        "horizontal_push",
        "chest",
      ),
      exercise(
        "squat",
        "squat_barbell",
        "杠铃深蹲",
        "barbell",
        "squat",
        "quads",
      ),
      exercise(
        "pushup",
        "push_up_bodyweight",
        "俯卧撑",
        "bodyweight",
        "horizontal_push",
        "chest",
      ),
    ],
  }),
}));

const { createProposeWorkoutTool } = await import("./workout-proposal.js");

function propose(names: string[], recent: Array<[string, number]> = []) {
  const tool = createProposeWorkoutTool(async () => new Map(recent));

  return tool.execute(
    { userId: "u1" },
    {
      title: "推",
      exercises: names.map((name) => ({ name, sets: 4, reps: 8 })),
    },
  );
}

beforeEach(() => {
  profile.getAthleteProfile.mockResolvedValue(null);
});

describe("propose_workout", () => {
  it("prefers the variant the user has been doing", async () => {
    const result = await propose(["卧推"], [["dbbench", 12]]);

    expect(result.exercises).toEqual([
      { exercise_id: "dbbench", exercise_name: "哑铃卧推", sets: 4, reps: 8 },
    ]);
    expect(result.light).toBe(false);
  });

  it("leaves out unknown names and lists each exercise once", async () => {
    const result = await propose(["杠铃卧推", "杠铃卧推", "倒立行走"]);

    expect(result.exercises).toHaveLength(1);
    expect(result.left_out).toEqual(["倒立行走"]);
  });

  it("keeps to the user's equipment and injuries without naming them", async () => {
    profile.getAthleteProfile.mockResolvedValue({
      availableEquipment: ["barbell"],
      injuryConstraints: ["左膝旧伤"],
    });

    const result = await propose(["杠铃深蹲", "杠铃卧推", "哑铃卧推"]);

    // 哑铃卧推 becomes 俯卧撑: no equipment, same muscle. Nothing replaces 深蹲.
    expect(result.exercises.map((item) => item.exercise_id)).toEqual([
      "bench",
      "pushup",
    ]);
    expect(result.left_out).toEqual(["杠铃深蹲"]);
    expect(JSON.stringify(result)).not.toMatch(/膝|伤|injur/iu);
  });

  it("allows bodyweight exercises whatever equipment is listed", async () => {
    profile.getAthleteProfile.mockResolvedValue({
      availableEquipment: ["barbell"],
      injuryConstraints: [],
    });

    const result = await propose(["杠铃卧推", "俯卧撑"]);

    expect(result.exercises.map((item) => item.exercise_id)).toEqual([
      "bench",
      "pushup",
    ]);
  });

  it("does not swap in an exercise that is also on the list", async () => {
    profile.getAthleteProfile.mockResolvedValue({
      availableEquipment: ["barbell"],
      injuryConstraints: [],
    });

    const result = await propose(["哑铃卧推", "杠铃卧推"]);

    expect(result.exercises.map((item) => item.exercise_id)).toEqual([
      "pushup",
      "bench",
    ]);
  });

  it("keeps the sets and reps on a swap, and never repeats an exercise", async () => {
    profile.getAthleteProfile.mockResolvedValue({
      availableEquipment: ["bodyweight"],
      injuryConstraints: [],
    });

    const result = await propose(["杠铃卧推", "哑铃卧推"]);

    expect(result.exercises).toEqual([
      { exercise_id: "pushup", exercise_name: "俯卧撑", sets: 4, reps: 8 },
    ]);
    expect(result.left_out).toEqual(["哑铃卧推"]);
  });

  it("fails when nothing is left, and when the profile cannot be read", async () => {
    await expect(propose(["倒立行走"])).rejects.toThrow("倒立行走");

    // Going on would ignore a possible injury.
    profile.getAthleteProfile.mockRejectedValue(new Error("db down"));
    await expect(propose(["杠铃卧推"])).rejects.toThrow("db down");
  });
});
