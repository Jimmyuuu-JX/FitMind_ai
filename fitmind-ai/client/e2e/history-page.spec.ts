import { expect, test, type Page } from "@playwright/test";

import { jsonData } from "./support/core-ui-state-mocks";
import {
  HISTORY_NOW,
  historyMonthVolume,
  historyWorkout,
  installHistoryApp,
} from "./support/history-mocks";

/**
 * 记录 page (docs/UI_SPEC.md 4.4) against server-shaped data: a cursor-paged
 * list over three months. The page clock is pinned to Saturday 2026-11-28.
 */

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(HISTORY_NOW);
});

async function openHistory(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "记录", exact: true }).click();
  await expect(page.getByTestId("workout-calendar")).toBeVisible();
}

/** A row of the month list (not the calendar cell), found by the date on its right. */
function listRow(page: Page, date: string) {
  return page.getByRole("button", { name: new RegExp(`[0-9]+ 组.*${date}`) });
}

async function gotoPreviousMonth(page: Page, times: number): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await page.getByRole("button", { name: "上个月" }).click();
  }
}

/** Position of a day cell among the grid's day cells (0-based). */
async function cellIndex(page: Page, name: string): Promise<number> {
  return page
    .getByTestId("workout-calendar-grid")
    .getByRole("button", { name })
    .evaluate((element) =>
      Array.from(element.parentElement?.children ?? []).indexOf(element),
    );
}

test("the calendar starts on Monday and a Sunday workout lands in the last column", async ({
  page,
}) => {
  await installHistoryApp(page);
  await openHistory(page);

  const headerCells = page
    .getByTestId("workout-calendar-grid")
    .locator("> div")
    .first()
    .locator("span");

  await expect(headerCells).toHaveText([
    "一",
    "二",
    "三",
    "四",
    "五",
    "六",
    "日",
  ]);
  await expect(headerCells.first()).toHaveText("一");

  // 2026-11-01 and 2026-11-22 are both Sundays.
  expect((await cellIndex(page, "11月1日，1 次训练")) % 7).toBe(6);
  expect((await cellIndex(page, "11月22日，1 次训练")) % 7).toBe(6);
  // 2026-11-28 is a Saturday: the sixth column.
  expect((await cellIndex(page, "11月28日，1 次训练")) % 7).toBe(5);
});

test("the header sums the month in tonnes, in kg under one tonne, and the legend lists only that month's types", async ({
  page,
}) => {
  await installHistoryApp(page);
  await openHistory(page);

  const summary = page.getByTestId("workout-calendar-month-summary");
  const legend = page.getByTestId("workout-calendar-legend");
  const novemberTonnes = (historyMonthVolume(10) / 1000).toFixed(1);

  await expect(summary).toHaveText(`本月 12 次 · ${novemberTonnes} 吨`);
  await expect(legend).toContainText("推");
  await expect(legend).toContainText("拉");
  await expect(legend).toContainText("腿");
  await expect(legend).not.toContainText("上肢");
  await expect(legend).not.toContainText("其他");

  // September holds one 800 kg leg session: kg, and a legend with legs only.
  await gotoPreviousMonth(page, 2);
  await expect(summary).toHaveText("本月 1 次 · 800 kg");
  await expect(legend).toContainText("腿");
  await expect(legend).not.toContainText("推");
  await expect(legend).not.toContainText("拉");

  // August has no training: the line says so and there is no legend.
  await gotoPreviousMonth(page, 1);
  await expect(summary).toHaveText("本月还没有训练");
  await expect(legend).toHaveCount(0);
});

test("a five-session day draws three dots and its detail switches between sessions", async ({
  page,
}) => {
  await installHistoryApp(page);
  await openHistory(page);

  const day = page
    .getByTestId("workout-calendar-grid")
    .getByRole("button", { name: "11月20日，5 次训练" });

  await expect(day.locator("span[aria-hidden='true'] > span")).toHaveCount(3);

  await day.click();
  const detail = page.getByRole("dialog", { name: /^训练详情：/ });
  await expect(detail).toBeVisible();
  await expect(
    detail.getByRole("heading", { name: "推 · 11月20日" }),
  ).toBeVisible();

  const tabs = detail.getByRole("tab");
  await expect(tabs).toHaveCount(5);
  await expect(tabs.first()).toHaveText(/^第 1 次 · /);
  await tabs.nth(2).click();
  await expect(
    detail.getByRole("heading", { name: "腿 · 11月20日" }),
  ).toBeVisible();
  await expect(tabs.nth(2)).toHaveAttribute("aria-selected", "true");
  await expect(tabs.first()).toHaveAttribute("aria-selected", "false");
});

test("tapping a day without training opens nothing", async ({ page }) => {
  await installHistoryApp(page);
  await openHistory(page);

  const grid = page.getByTestId("workout-calendar-grid");

  await expect(grid.getByRole("button", { name: /11月5日/ })).toHaveCount(0);
  await grid.getByText("5", { exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("going back a month swaps the list to that month and disables 下个月 on the current one", async ({
  page,
}) => {
  const mocks = await installHistoryApp(page);
  await openHistory(page);

  const novemberRow = page.getByRole("button", { name: /\d+ 组.*11月28日/ });
  const octoberRow = page.getByRole("button", { name: /\d+ 组.*10月30日/ });
  const lateOctoberRow = page.getByRole("button", { name: /\d+ 组.*10月12日/ });

  await expect(novemberRow).toBeVisible();
  await expect(octoberRow).toHaveCount(0);
  await expect(page.getByRole("button", { name: "下个月" })).toBeDisabled();
  expect(mocks.listCursors).toHaveLength(1);

  await gotoPreviousMonth(page, 1);

  await expect(octoberRow).toBeVisible();
  await expect(novemberRow).toHaveCount(0);
  await expect(page.getByRole("button", { name: "下个月" })).toBeEnabled();

  // The oldest October workouts sit on the second server page: the calendar
  // pulled it by itself, without a 加载更早的记录 button.
  await expect(lateOctoberRow).toBeVisible();
  expect(mocks.listCursors).toHaveLength(2);
  expect(mocks.listCursors[0]).toBeNull();
  expect(mocks.listCursors[1]).not.toBeNull();
  await expect(
    page.getByRole("button", { name: "加载更早的记录" }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "下个月" }).click();
  await expect(novemberRow).toBeVisible();
});

test("list rows write the type, the exercises, sets, duration and weight, and never 0 分钟", async ({
  page,
}) => {
  await installHistoryApp(page);
  await openHistory(page);

  // Three exercises: first name plus the count. 52 分钟, 3 exercises x 3 sets, 100 kg x 5.
  const threeExercises = listRow(page, "11月28日");
  await expect(threeExercises).toContainText("推 · 杠铃卧推等 3 个动作");
  await expect(threeExercises).toContainText("9 组 · 52 分钟 · 4.5 吨");

  // Two exercises: both names, joined by 、.
  const twoExercises = listRow(page, "11月25日");
  await expect(twoExercises).toContainText("拉 · 杠铃划船、杠铃硬拉");
  await expect(twoExercises).toContainText("6 组 · 40 分钟");

  // One exercise: just its name.
  const oneExercise = listRow(page, "11月22日");
  await expect(oneExercise).toContainText("腿 · 杠铃深蹲");
  await expect(oneExercise).toContainText("3 组 · 1 小时 15 分");

  // Start and end on the same minute: the duration is left out.
  const sameMinute = listRow(page, "11月17日");
  await expect(sameMinute).toContainText("拉 · 杠铃划船");
  await expect(sameMinute).toContainText("3 组");
  await expect(sameMinute).not.toContainText("分钟");

  // The date sits on the right of every row.
  await expect(threeExercises).toContainText("11月28日");
  // Not a substring of 30 分钟 / 50 分钟: a lone 0 right before 分钟.
  await expect(page.getByText(/(^|[^0-9])0 分钟/)).toHaveCount(0);
  expect(await page.locator("body").innerText()).not.toMatch(
    /(^|[^0-9])0 分钟/,
  );
});

test("deleting from the detail goes through ⋯, a confirmation, DELETE, then closes with a toast", async ({
  page,
}) => {
  const mocks = await installHistoryApp(page);
  await openHistory(page);

  await listRow(page, "11月22日").click();
  const detail = page.getByRole("dialog", { name: /^训练详情：/ });
  await expect(detail).toBeVisible();
  await expect(detail.getByRole("button", { name: "编辑" })).toBeVisible();
  await expect(detail.getByRole("button", { name: "删除" })).toHaveCount(0);

  await detail.getByRole("button", { name: "更多操作" }).click();
  await page.getByRole("button", { name: "删除这次训练" }).click();

  const confirm = page.getByRole("dialog", { name: "删除这次训练？" });
  await expect(confirm).toBeVisible();
  await expect(confirm.getByText("删除后找不回来")).toBeVisible();
  expect(mocks.deleteRequests).toEqual([]);

  await confirm.getByRole("button", { name: "删除这次训练" }).click();

  await expect(
    page.getByRole("status").filter({ hasText: "已删除这次训练" }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(mocks.deleteRequests).toHaveLength(1);
  expect(mocks.deleteRequests).toEqual([historyWorkout("nov22").detail.id]);
  expect(mocks.workouts.has(historyWorkout("nov22").detail.id)).toBe(false);
  await expect(listRow(page, "11月22日")).toHaveCount(0);
  await expect(
    page
      .getByTestId("workout-calendar-grid")
      .getByRole("button", { name: /11月22日/ }),
  ).toHaveCount(0);
});

/** Words the 记录 page must not show: any English word (kg aside), 容量, 未填写备注. */
function forbiddenWords(text: string): string[] {
  const english = (text.match(/[A-Za-z]{2,}/g) ?? []).filter(
    (word) => word.toLowerCase() !== "kg",
  );
  const chinese = ["容量", "未填写备注"].filter((word) => text.includes(word));

  return [...english, ...chinese];
}

async function pageText(page: Page): Promise<string> {
  return page.locator("body").innerText();
}

test("the calendar, list, detail and delete confirmation show no English words, 容量 or 未填写备注", async ({
  page,
}) => {
  await installHistoryApp(page);
  await openHistory(page);

  // 1. Calendar and list.
  await expect(listRow(page, "11月28日")).toContainText("杠铃卧推等 3 个动作");
  expect(forbiddenWords(await pageText(page))).toEqual([]);

  // 2. Detail of the workout with a warm-up set, RPE and a note.
  await listRow(page, "11月10日").click();
  const detail = page.getByRole("dialog", { name: /^训练详情：/ });
  await expect(detail).toBeVisible();
  await expect(detail.getByText("总重量")).toBeVisible();
  await expect(detail.getByText("强度 8").first()).toBeVisible();
  expect(forbiddenWords(await detail.innerText())).toEqual([]);

  // 3. Delete confirmation.
  await detail.getByRole("button", { name: "更多操作" }).click();
  const menu = page.getByRole("dialog", { name: "这次训练" });
  await expect(menu).toBeVisible();
  expect(forbiddenWords(await menu.innerText())).toEqual([]);
  await menu.getByRole("button", { name: "删除这次训练" }).click();
  const confirm = page.getByRole("dialog", { name: "删除这次训练？" });
  await expect(confirm).toBeVisible();
  expect(forbiddenWords(await confirm.innerText())).toEqual([]);

  // 4. A no-notes workout's detail uses 类型 · 日期 as the title, not a placeholder.
  await confirm.getByRole("button", { name: "取消" }).click();
  await detail.getByRole("button", { name: "关闭训练详情" }).click();
  await listRow(page, "11月28日").click();
  await expect(
    page
      .getByRole("dialog", { name: /^训练详情：/ })
      .getByRole("heading", { name: "推 · 11月28日" }),
  ).toBeVisible();
});

test("a failed delete keeps the detail open and says so", async ({ page }) => {
  const mocks = await installHistoryApp(page);
  mocks.failDelete = true;
  await openHistory(page);

  await listRow(page, "11月22日").click();
  const detail = page.getByRole("dialog", { name: /^训练详情：/ });
  await detail.getByRole("button", { name: "更多操作" }).click();
  await page.getByRole("button", { name: "删除这次训练" }).click();
  await page
    .getByRole("dialog", { name: "删除这次训练？" })
    .getByRole("button", { name: "删除这次训练" })
    .click();

  await expect(
    page.getByRole("status").filter({ hasText: "没能删除这次训练" }),
  ).toBeVisible();
  expect(mocks.deleteRequests).toHaveLength(1);
  await expect(detail).toBeVisible();
  await expect(listRow(page, "11月22日")).toBeVisible();
  expect(mocks.workouts.has(historyWorkout("nov22").detail.id)).toBe(true);
});

test("period days are marked only when 经期记录 shows them in history", async ({
  page,
}) => {
  await installHistoryApp(page);

  let showInHistory = true;
  const requestedMonths: string[] = [];

  await page.route("**/api/menstrual-records?**", (route) => {
    requestedMonths.push(
      new URL(route.request().url()).searchParams.get("month") ?? "",
    );

    return route.fulfill(
      jsonData({
        dates: showInHistory ? ["2026-11-05", "2026-11-20"] : [],
        healthConsentOnFile: true,
        showInHistory,
        withdrawableHealthConsent: true,
      }),
    );
  });
  await openHistory(page);

  const grid = page.getByTestId("workout-calendar-grid");

  // A trained period day says so in its name; an untrained one in its text.
  await expect(
    grid.getByRole("button", { name: "11月20日，5 次训练，经期" }),
  ).toBeVisible();
  await expect(grid.getByText("经期", { exact: true })).toHaveCount(1);
  await expect(page.getByTestId("workout-calendar-legend")).toContainText(
    "经期",
  );
  expect(requestedMonths).toContain("2026-11");

  showInHistory = false;
  await gotoPreviousMonth(page, 1);
  await page.getByRole("button", { name: "下个月" }).click();

  await expect(
    grid.getByRole("button", { name: "11月20日，5 次训练" }),
  ).toBeVisible();
  await expect(page.getByTestId("workout-calendar-grid")).not.toContainText(
    "经期",
  );
  await expect(page.getByTestId("workout-calendar-legend")).not.toContainText(
    "经期",
  );
});
