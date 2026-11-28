import { expect, test } from "@playwright/test";

import {
  installEmptyAuthenticatedApp,
  jsonData,
} from "./support/core-ui-state-mocks";

const SQUAT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const RDL_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const LEG_WORKOUT_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

/** Local 09:00 on the day `daysAgo` days before today. */
function localDay(daysAgo: number): string {
  const now = new Date();

  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - daysAgo,
    9,
    0,
  ).toISOString();
}

function summary(id: string, daysAgo: number, muscles: string[]) {
  return {
    duration_minutes: 50,
    ended_at: null,
    id,
    muscle_groups: muscles,
    notes: null,
    performed_at: localDay(daysAgo),
    sets_count: 6,
    started_at: null,
  };
}

function exercise(id: string, code: string, nameZh: string) {
  return {
    code,
    common_mistakes_zh: [],
    equipment: "barbell",
    equipment_notes_zh: null,
    id,
    movement_pattern: "squat",
    muscles: [],
    name_en: code,
    name_zh: nameZh,
    technique_cues_zh: [],
  };
}

function legSets() {
  return [
    [SQUAT_ID, 100, 5, 8],
    [RDL_ID, 80, 8, 7.5],
  ].flatMap(([exerciseId, weight, reps, rpe]) =>
    [1, 2, 3].map((setIndex) => ({
      created_at: localDay(10),
      exercise_id: exerciseId,
      id: `${exerciseId}-set-${setIndex}`,
      is_warmup: false,
      notes: null,
      reps,
      rpe,
      set_index: setIndex,
      weight_kg: weight,
    })),
  );
}

test("开始训练 opens a new session prefilled from the suggested workout, nothing ticked, and saving creates a new record", async ({
  page,
}) => {
  await installEmptyAuthenticatedApp(page);

  // Push and pull were recent, legs 10 days ago: the page should suggest legs.
  await page.route(/\/api\/exercises(\?.*)?$/, (route) =>
    route.fulfill(
      jsonData({
        items: [
          exercise(SQUAT_ID, "back_squat_barbell", "杠铃深蹲"),
          exercise(RDL_ID, "romanian_deadlift_barbell", "罗马尼亚硬拉"),
        ],
      }),
    ),
  );

  const writes: Array<{ body: unknown; method: string; url: string }> = [];
  await page.route(/\/api\/(workouts|sets)(\/.*)?(\?.*)?$/, (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());

    if (request.method() !== "GET") {
      writes.push({
        body: request.postDataJSON() as unknown,
        method: request.method(),
        url: pathname,
      });

      // As the server answers a create: the whole workout, every set with an id.
      const created = request.postDataJSON() as {
        sets?: Array<Record<string, unknown>>;
      };

      return route.fulfill(
        jsonData({
          workout: {
            duration_minutes: null,
            ended_at: null,
            id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
            notes: null,
            performed_at: new Date().toISOString(),
            sets: (created.sets ?? []).map((item, index) => ({
              ...item,
              created_at: new Date().toISOString(),
              id: `new-set-${index + 1}`,
              notes: null,
            })),
            started_at: null,
          },
        }),
      );
    }

    // Any single-workout GET answers with a detail, as the real server does:
    // the 记录 calendar stays mounted and asks for every visible workout's
    // detail to total its volume. Only the leg session has sets.
    const detailId = pathname.match(/^\/api\/workouts\/([^/]+)$/)?.[1];

    if (detailId) {
      const isLeg = detailId === LEG_WORKOUT_ID;

      return route.fulfill(
        jsonData({
          workout: {
            duration_minutes: 50,
            ended_at: null,
            id: detailId,
            notes: null,
            performed_at: localDay(isLeg ? 10 : 1),
            sets: isLeg ? legSets() : [],
            started_at: null,
          },
        }),
      );
    }

    return route.fulfill(
      jsonData({
        items: [
          summary("push", 1, ["chest", "triceps"]),
          summary("pull", 2, ["lats", "biceps"]),
          summary(LEG_WORKOUT_ID, 10, ["quads", "hamstrings"]),
        ],
        next_cursor: null,
      }),
    );
  });

  await page.goto("/");

  await expect(page.getByText("练腿", { exact: true })).toBeVisible();
  await expect(page.getByText("上次练腿是 10 天前")).toBeVisible();
  await expect(page.getByText("杠铃深蹲 · 罗马尼亚硬拉")).toBeVisible();
  await expect(
    page.getByText("2 个动作 · 6 组 · 已按上次的重量填好"),
  ).toBeVisible();

  await page.getByRole("button", { name: "开始训练" }).click();

  const squat = page
    .locator('[id^="training-session-exercise-"]')
    .filter({ hasText: "杠铃深蹲" });
  const rdl = page
    .locator('[id^="training-session-exercise-"]')
    .filter({ hasText: "罗马尼亚硬拉" });

  // Same exercises, set counts, weights and reps as the leg session.
  for (const [card, weight, reps] of [
    [squat, "100", "5"],
    [rdl, "80", "8"],
  ] as const) {
    for (const setNumber of [1, 2, 3]) {
      await expect(
        card.getByRole("button", { name: `第 ${setNumber} 组重量（公斤）` }),
      ).toHaveText(weight);
      await expect(
        card.getByRole("button", { name: `第 ${setNumber} 组次数` }),
      ).toHaveText(reps);
    }
  }

  // Nothing is ticked: 完成 stays pressable, says why, sends nothing and
  // leaves the session page open.
  await expect(page.getByRole("button", { name: /^取消完成/ })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "完成", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "完成", exact: true }).click();
  await expect(page.getByText("还没有完成的组，打个勾再点完成")).toBeVisible();
  expect(writes).toEqual([]);
  await expect(page.getByRole("dialog", { name: "训练记录" })).toBeVisible();

  await squat.getByRole("button", { name: "完成第 1 组" }).click();
  await page.getByRole("button", { name: "完成", exact: true }).click();

  // One new workout holding only the ticked set; the leg session is untouched.
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({ method: "POST", url: "/api/workouts" });

  const body = writes[0]?.body as Record<string, unknown>;

  expect(body["sets"]).toEqual([
    {
      exercise_id: SQUAT_ID,
      is_warmup: false,
      reps: 5,
      rpe: 8,
      set_index: 1,
      weight_kg: 100,
    },
  ]);
  expect(body["notes"]).toBeUndefined();
  expect(
    writes.filter((write) => write.url.includes(LEG_WORKOUT_ID)),
  ).toHaveLength(0);
});
