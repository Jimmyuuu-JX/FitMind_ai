import { expect, test, type Locator, type Page } from "@playwright/test";

import { jsonData } from "./support/core-ui-state-mocks";
import {
  LATEST_WORKOUT_ID,
  OLD_WORKOUT_ID,
  installTrainingApp,
  summary,
} from "./support/training-session-mocks";

/** 完成 saves at once and 练完总结 follows (docs/UI_SPEC.md 4.2.5, 4.3). */

function sessionPage(page: Page): Locator {
  // Exact: the workout detail sheet is "训练详情：训练记录" and must not match.
  return page.getByRole("dialog", { exact: true, name: "训练记录" });
}

function summaryPage(page: Page): Locator {
  return page.getByRole("dialog", { name: "练完总结" });
}

/** The toast (there is one at a time) whose message contains the text. */
function toast(page: Page, text: string): Locator {
  return page.getByRole("status").filter({ hasText: text });
}

function card(page: Page, name: string): Locator {
  return sessionPage(page)
    .locator('[id^="training-session-exercise-"]')
    .filter({ hasText: name });
}

async function startBlankSession(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "开始训练" }).click();
  await expect(sessionPage(page)).toBeVisible();
}

async function addExercise(page: Page, name: string): Promise<void> {
  await sessionPage(page)
    .getByRole("button", { exact: true, name: "加动作" })
    .click();
  const library = page.getByRole("dialog", { name: "添加动作" });

  await library.getByRole("textbox", { name: "搜索动作名称" }).fill(name);
  await library.getByRole("button", { exact: true, name }).click();
  await expect(card(page, name)).toBeVisible();
}

async function tick(exerciseCard: Locator, setNumber: number): Promise<void> {
  await exerciseCard
    .getByRole("button", { name: `完成第 ${setNumber} 组` })
    .click();
}

async function finish(page: Page): Promise<void> {
  await sessionPage(page)
    .getByRole("button", { exact: true, name: "完成" })
    .click();
}

test("完成 with nothing ticked sends nothing; a failed save keeps the draft and 再试一次 saves it", async ({
  context,
  page,
}) => {
  const mocks = await installTrainingApp(page);
  let failing = false;

  await page.route("**/api/workouts", (route) => {
    if (route.request().method() === "POST" && failing) {
      return route.fulfill(jsonData("down", 500));
    }

    return route.fallback();
  });
  await startBlankSession(page);
  await addExercise(page, "杠铃深蹲");

  const squat = card(page, "杠铃深蹲");

  // Nothing ticked: a notice, no request, still on the session page.
  await finish(page);
  await expect(toast(page, "还没有完成的组，打个勾再点完成")).toBeVisible();
  expect(mocks.writes).toEqual([]);
  await expect(sessionPage(page)).toBeVisible();
  await expect(summaryPage(page)).toHaveCount(0);

  await tick(squat, 1);

  // Offline: the reason is the missing network, and nothing is lost.
  failing = true;
  await context.setOffline(true);
  await finish(page);
  await expect(toast(page, "没有网络，这次没存上")).toBeVisible();
  await context.setOffline(false);

  // The server fails: the draft stays exactly as it was.
  await finish(page);
  await expect(toast(page, "再试一次就好")).toBeVisible();
  await expect(
    squat.getByRole("button", { name: "取消完成第 1 组" }),
  ).toBeVisible();
  await expect(sessionPage(page)).toBeVisible();
  await expect(summaryPage(page)).toHaveCount(0);
  expect(mocks.writes).toEqual([]);

  // 再试一次 saves it: one create, then the summary and 已保存.
  failing = false;
  await page
    .getByRole("status")
    .getByRole("button", { exact: true, name: "再试一次" })
    .click();
  await expect(summaryPage(page)).toBeVisible();
  await expect(toast(page, "已保存")).toBeVisible();
  await expect(
    page.getByRole("status").getByRole("button", { name: "继续练" }),
  ).toBeVisible();
  expect(mocks.writes.map((write) => `${write.method} ${write.url}`)).toEqual([
    "POST /api/workouts",
  ]);
});

test("继续练 restores the draft, and 完成 again edits the saved workout instead of creating a second one", async ({
  page,
}) => {
  const mocks = await installTrainingApp(page);

  await startBlankSession(page);
  await addExercise(page, "杠铃深蹲");

  const squat = card(page, "杠铃深蹲");

  // Three prefilled sets: two ticked, one left open.
  await tick(squat, 1);
  await tick(squat, 2);
  await finish(page);

  const summary = summaryPage(page);

  await expect(summary).toBeVisible();
  await expect(summary.getByText("练完了")).toBeVisible();
  await expect(summary.getByText("还有 1 组没打勾，不会记入")).toBeVisible();
  expect(mocks.writes.map((write) => `${write.method} ${write.url}`)).toEqual([
    "POST /api/workouts",
  ]);
  expect((mocks.writes[0]?.body as { sets: unknown[] }).sets).toHaveLength(2);

  // 继续练: the page is back as it was, ticks and the open set included.
  await page
    .getByRole("status")
    .getByRole("button", { exact: true, name: "继续练" })
    .click();
  await expect(summary).toHaveCount(0);
  await expect(sessionPage(page)).toBeVisible();
  await expect(
    squat.getByRole("button", { name: "取消完成第 1 组" }),
  ).toBeVisible();
  await expect(
    squat.getByRole("button", { name: "取消完成第 2 组" }),
  ).toBeVisible();
  await expect(
    squat.getByRole("button", { name: "完成第 3 组" }),
  ).toBeVisible();

  // Change one saved set's weight, then 完成 again.
  await squat.getByRole("button", { name: "第 1 组重量（公斤）" }).click();
  const stepper = page.getByRole("group", { name: "调整重量" });

  await stepper.getByRole("button", { name: "增加重量" }).click();
  await stepper.getByRole("button", { name: "好了" }).click();
  await finish(page);
  await expect(summaryPage(page)).toBeVisible();

  // One create in total. The second 完成 moves the end to now (the clock
  // kept running) and patches the one set that changed.
  const writes = mocks.writes.map((write) => `${write.method} ${write.url}`);

  expect(writes.filter((write) => write === "POST /api/workouts")).toHaveLength(
    1,
  );
  expect(writes).toHaveLength(3);
  expect(writes[1]).toMatch(/^PATCH \/api\/workouts\/[\w-]+$/);
  expect(writes[2]).toMatch(/^PATCH \/api\/sets\/new-set-\d+$/);

  const firstEnd = (mocks.writes[0]?.body as { ended_at: string }).ended_at;
  const secondEnd = (mocks.writes[1]?.body as { ended_at?: string }).ended_at;

  expect(Date.parse(secondEnd ?? "")).toBeGreaterThan(Date.parse(firstEnd));
  expect(mocks.writes[2]?.body).toMatchObject({ weight_kg: 102.5 });
  expect(
    [...mocks.workouts.values()].filter((workout) =>
      workout.id.startsWith("00000000-"),
    ),
  ).toHaveLength(1);
});

test("a save that fails part-way is retried with only the sets still missing", async ({
  page,
}) => {
  const mocks = await installTrainingApp(page);
  let setAttempts = 0;

  await startBlankSession(page);
  await addExercise(page, "杠铃深蹲");

  const squat = card(page, "杠铃深蹲");

  await tick(squat, 1);
  await finish(page);
  await expect(summaryPage(page)).toBeVisible();
  await page
    .getByRole("status")
    .getByRole("button", { exact: true, name: "继续练" })
    .click();
  await expect(sessionPage(page)).toBeVisible();

  // The second of the two new sets fails to save once.
  await page.route("**/api/workouts/*/sets", (route) => {
    setAttempts += 1;

    return setAttempts === 2
      ? route.fulfill(jsonData("down", 500))
      : route.fallback();
  });
  await tick(squat, 2);
  await tick(squat, 3);
  await finish(page);
  await expect(toast(page, "再试一次就好")).toBeVisible();
  await page
    .getByRole("status")
    .getByRole("button", { exact: true, name: "再试一次" })
    .click();
  await expect(summaryPage(page)).toBeVisible();

  // Set 2 went in the first time; the retry adds only set 3.
  const addedIndexes = mocks.writes
    .filter((write) => write.method === "POST" && write.url.endsWith("/sets"))
    .map((write) => (write.body as { set_index: number }).set_index);

  expect(setAttempts).toBe(3);
  expect(addedIndexes).toEqual([2, 3]);

  const saved = [...mocks.workouts.values()].filter((workout) =>
    workout.id.startsWith("00000000-"),
  );

  expect(saved).toHaveLength(1);
  expect(saved[0]?.sets.map((set) => set.set_index)).toEqual([1, 2, 3]);
});

test("the 再试一次 of a failed save closes with the page", async ({ page }) => {
  await installTrainingApp(page);
  await page.route("**/api/workouts", (route) =>
    route.request().method() === "POST"
      ? route.fulfill(jsonData("down", 500))
      : route.fallback(),
  );
  await startBlankSession(page);
  await addExercise(page, "杠铃深蹲");
  await tick(card(page, "杠铃深蹲"), 1);
  await finish(page);

  const retry = toast(page, "再试一次就好");

  await expect(retry).toBeVisible();
  await sessionPage(page)
    .getByRole("button", { name: "这次训练的操作" })
    .click();
  await page
    .getByRole("dialog", { name: "这次训练" })
    .getByRole("button", { name: /^放弃这次训练/ })
    .click();
  await page
    .getByRole("dialog", { name: "放弃这次训练？" })
    .getByRole("button", { exact: true, name: "放弃" })
    .click();
  await expect(sessionPage(page)).toHaveCount(0);
  // Well inside the toast's own 5 seconds.
  await expect(retry).toHaveCount(0, { timeout: 1500 });
});

test("editing a past workout saves as an edit, closes with 已保存修改 and shows no summary or 继续练", async ({
  page,
}) => {
  const mocks = await installTrainingApp(page, {
    workouts: [summary(LATEST_WORKOUT_ID, 7, ["quads", "lats"])],
  });

  await page.goto("/");
  await page.getByRole("button", { name: /5 组 · 50 分钟/ }).click();
  await page
    .getByRole("dialog", { name: /^训练详情：/ })
    .getByRole("button", { exact: true, name: "编辑" })
    .click();
  await expect(sessionPage(page).getByText("编辑训练")).toBeVisible();

  const squat = card(page, "杠铃深蹲");

  await squat.getByRole("button", { name: "第 1 组重量（公斤）" }).click();
  const stepper = page.getByRole("group", { name: "调整重量" });

  await stepper.getByRole("button", { name: "增加重量" }).click();
  await stepper.getByRole("button", { name: "好了" }).click();
  await finish(page);

  await expect(sessionPage(page)).toHaveCount(0);
  await expect(toast(page, "已保存修改")).toBeVisible();
  await expect(summaryPage(page)).toHaveCount(0);
  await expect(
    page.getByRole("status").getByRole("button", { name: "继续练" }),
  ).toHaveCount(0);

  // Only the changed set was written, to the stored workout.
  expect(mocks.writes.map((write) => `${write.method} ${write.url}`)).toEqual([
    "PATCH /api/sets/eeeeeeee-aaaa-1",
  ]);
  expect(mocks.writes[0]?.body).toMatchObject({ weight_kg: 102.5 });
  expect(mocks.workouts.size).toBe(2);
});

test("the summary shows the new record, the line, the three numbers and the unticked note, and 查看这次训练 opens the workout", async ({
  page,
}) => {
  const mocks = await installTrainingApp(page);

  await startBlankSession(page);
  await addExercise(page, "杠铃深蹲");

  const squat = card(page, "杠铃深蹲");

  // 100 × 5 was the best so far (1RM 116.7). Raise the open sets to 102.5.
  await squat.getByRole("button", { name: "第 1 组重量（公斤）" }).click();
  const stepper = page.getByRole("group", { name: "调整重量" });

  await stepper.getByRole("button", { name: "增加重量" }).click();
  await stepper.getByRole("button", { name: "好了" }).click();
  await tick(squat, 1);
  await tick(squat, 2);
  await finish(page);

  const summaryDialog = summaryPage(page);

  await expect(summaryDialog).toBeVisible();
  await expect(summaryDialog.getByText("练完了")).toBeVisible();
  // A new record takes the line; the record bar carries the numbers.
  await expect(summaryDialog.getByText("杠铃深蹲 新纪录")).toBeVisible();
  await expect(
    summaryDialog.getByText("杠铃深蹲 102.5 kg × 5 · 新纪录"),
  ).toBeVisible();
  // 2 ticked sets of 102.5 × 5; the third was left open.
  await expect(
    summaryDialog
      .locator("div")
      .filter({ has: page.getByText(/^组数$/) })
      .last(),
  ).toContainText("2 组");
  await expect(
    summaryDialog
      .locator("div")
      .filter({ has: page.getByText(/^总重量$/) })
      .last(),
  ).toContainText(/1,?025\s*kg/);
  await expect(
    summaryDialog.getByText("还有 1 组没打勾，不会记入"),
  ).toBeVisible();

  // The record came from one exercise-progress request for the squat.
  expect(
    mocks.progressRequests.filter(
      (query) =>
        query.get("exercise_id") === "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    ).length,
  ).toBeGreaterThanOrEqual(1);

  await summaryDialog.getByRole("button", { name: "查看这次训练" }).click();
  await expect(summaryDialog).toHaveCount(0);
  await expect(sessionPage(page)).toHaveCount(0);
  await expect(
    page
      .getByRole("dialog", { name: /^训练详情：/ })
      .getByRole("button", { exact: true, name: "编辑" }),
  ).toBeVisible();
});

test("without a record the line is a long gap, else the week's count; 好 goes back to 今天", async ({
  page,
}) => {
  // The only earlier leg session is 44 days old; the saved squat equals the
  // best before it (100 × 5), so it is not a record.
  await installTrainingApp(page, {
    workouts: [summary(OLD_WORKOUT_ID, 44, ["quads", "hamstrings"])],
  });

  await startBlankSession(page);
  await addExercise(page, "杠铃深蹲");
  await tick(card(page, "杠铃深蹲"), 1);
  await finish(page);

  const summaryDialog = summaryPage(page);

  await expect(summaryDialog.getByText("44 天来第一次练腿")).toBeVisible();
  await expect(summaryDialog.getByText(/新纪录/)).toHaveCount(0);
  await expect(summaryDialog.getByText(/没打勾/)).toBeVisible();

  await summaryDialog.getByRole("button", { exact: true, name: "好" }).click();
  await expect(summaryDialog).toHaveCount(0);
  await expect(sessionPage(page)).toHaveCount(0);
  // Back on 今天, which now says the day's training is done.
  await expect(page.getByText("今天练完了")).toBeVisible();
});

test("继续练 then ticking one more set adds only that set; unticking a saved set deletes only that set", async ({
  page,
}) => {
  const mocks = await installTrainingApp(page);

  await startBlankSession(page);
  await addExercise(page, "杠铃深蹲");

  const squat = card(page, "杠铃深蹲");
  const keys = () =>
    mocks.writes.map((write) => `${write.method} ${write.url}`);

  await tick(squat, 1);
  await tick(squat, 2);
  await finish(page);
  await expect(summaryPage(page)).toBeVisible();
  expect(keys()).toEqual(["POST /api/workouts"]);

  // 继续练, tick the third set, 完成: exactly one add to the saved workout.
  await page
    .getByRole("status")
    .getByRole("button", { exact: true, name: "继续练" })
    .click();
  await expect(sessionPage(page)).toBeVisible();
  await tick(squat, 3);
  await finish(page);
  await expect(summaryPage(page)).toBeVisible();

  const workoutId = [...mocks.workouts.keys()].find((id) =>
    id.startsWith("00000000-"),
  );

  // Each later 完成 also moves the end to now: the clock kept running.
  expect(keys()).toEqual([
    "POST /api/workouts",
    `PATCH /api/workouts/${workoutId}`,
    `POST /api/workouts/${workoutId}/sets`,
  ]);
  expect(mocks.workouts.get(workoutId ?? "")?.sets).toHaveLength(3);

  // 继续练 again, untick the first set, 完成: exactly one delete.
  await page
    .getByRole("status")
    .getByRole("button", { exact: true, name: "继续练" })
    .click();
  await expect(sessionPage(page)).toBeVisible();
  await squat.getByRole("button", { name: "取消完成第 1 组" }).click();
  await finish(page);
  await expect(summaryPage(page)).toBeVisible();

  // The end moves to now; one delete; the two sets behind it move up one
  // place (set_index 2→1 and 3→2). Nothing is added.
  const later = mocks.writes.slice(3);

  expect(later.map((write) => write.method)).toEqual([
    "PATCH",
    "DELETE",
    "PATCH",
    "PATCH",
  ]);
  expect(later[0]?.url).toBe(`/api/workouts/${workoutId}`);
  for (const write of later.slice(1)) {
    expect(write.url).toMatch(/^\/api\/sets\/new-set-\d+$/);
  }
  expect(
    later
      .slice(2)
      .map((write) => (write.body as { set_index: number }).set_index),
  ).toEqual([1, 2]);
  expect(
    mocks.workouts
      .get(workoutId ?? "")
      ?.sets.map((set) => set.set_index)
      .sort((left, right) => left - right),
  ).toEqual([1, 2]);
  expect(
    [...mocks.workouts.keys()].filter((id) => id.startsWith("00000000-")),
  ).toHaveLength(1);
});
