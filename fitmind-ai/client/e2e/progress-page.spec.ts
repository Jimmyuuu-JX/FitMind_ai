import { expect, test, type Locator, type Page } from "@playwright/test";

import { installEmptyAuthenticatedApp } from "./support/core-ui-state-mocks";
import {
  findBannedProgressCopy,
  FOUR_WEEKS_START,
  installProgressApp,
  P_BENCH,
  P_CURL,
  P_DEADLIFT,
  P_ROW,
  P_SQUAT,
  PILL_ORDER,
  PROGRESS_NOW,
  THIS_MONDAY,
  TODAY_KEY,
  TWELVE_WEEKS_START,
  type ProgressMocks,
} from "./support/progress-mocks";

/**
 * 进展 (docs/UI_SPEC.md 4.5): three conclusion-first cards. "Today" is pinned
 * to Wednesday 2026-11-25; the fixtures in support/progress-mocks.ts put every
 * exercise, muscle-load set and weekly-volume set on a different rule.
 */

async function openProgress(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { exact: true, name: "进展" }).click();
}

async function expectTab(page: Page, name: string): Promise<void> {
  await expect(
    page
      .getByRole("navigation", { name: "主导航" })
      .getByRole("button", { exact: true, name }),
  ).toHaveAttribute("aria-current", "page");
}

function progressCard(page: Page): Locator {
  return page.getByRole("region", { name: "动作进展" });
}

function balanceCard(page: Page): Locator {
  return page.getByRole("region", { name: "均衡" });
}

function weeklyCard(page: Page): Locator {
  return page.getByRole("region", { name: "每周训练" });
}

function conclusion(card: Locator): Locator {
  return card.getByRole("heading", { level: 2 });
}

function pill(page: Page, name: string): Locator {
  return progressCard(page)
    .getByRole("group", { name: "选择动作" })
    .getByRole("button", { exact: true, name });
}

function requestsTo(mocks: ProgressMocks, path: string): URLSearchParams[] {
  return mocks.trainingRequests.filter(
    (_, index) => mocks.trainingPaths[index] === `/api/training/${path}`,
  );
}

async function waitForCards(page: Page): Promise<void> {
  await expect(conclusion(progressCard(page))).toBeVisible();
  await expect(conclusion(balanceCard(page))).toBeVisible();
  await expect(conclusion(weeklyCard(page))).toBeVisible();
}

test("entering 进展 sends one request per card and no per-week requests", async ({
  page,
}) => {
  const mocks = await installProgressApp(page);

  await page.goto("/");
  // The 今天 tab loads its own data first; only what 进展 adds is counted.
  await expectTab(page, "今天");
  await page.waitForLoadState("networkidle");
  const before = mocks.trainingPaths.length;

  await page.getByRole("button", { exact: true, name: "进展" }).click();
  await waitForCards(page);
  await page.waitForLoadState("networkidle");

  const added = mocks.trainingPaths.slice(before);
  const addedParams = mocks.trainingRequests.slice(before);
  const of = (path: string) =>
    addedParams.filter((_, index) => added[index] === `/api/training/${path}`);

  expect(added.length).toBeLessThanOrEqual(4);
  expect(of("weekly-volume")).toHaveLength(1);
  expect(of("weekly-volume")[0]?.get("start_date")).toBe(TWELVE_WEEKS_START);
  expect(of("weekly-volume")[0]?.get("end_date")).toBe(TODAY_KEY);
  expect(of("muscle-load")).toHaveLength(1);
  expect(of("muscle-load")[0]?.get("start_date")).toBe(FOUR_WEEKS_START);
  expect(of("muscle-load")[0]?.get("end_date")).toBe(TODAY_KEY);
  expect(of("summary")).toHaveLength(1);
  expect(of("summary")[0]?.get("start_date")).toBe(TWELVE_WEEKS_START);
  expect(of("summary")[0]?.get("end_date")).toBe(TODAY_KEY);
  expect(of("exercise-progress")).toHaveLength(1);
  expect(of("exercise-progress")[0]?.get("exercise_id")).toBe(P_BENCH);
  expect(of("exercise-progress")[0]?.get("start_date")).toBe("2000-01-01");
  expect(of("exercise-progress")[0]?.get("end_date")).toBe(TODAY_KEY);

  // Switching the balance range or the exercise adds exactly one request.
  await balanceCard(page).getByRole("tab", { name: "近 12 周" }).click();
  await pill(page, "杠铃划船").click();
  await expect(conclusion(progressCard(page))).toHaveText("8 周涨了 10 kg");
  await page.waitForLoadState("networkidle");
  expect(mocks.trainingPaths.length - before).toBe(added.length + 2);
});

test("动作进展: pills, the four states, their numbers and 问教练", async ({
  page,
}) => {
  const mocks = await installProgressApp(page);
  await openProgress(page);
  const card = progressCard(page);

  // Top 5 by sets in 12 weeks, then 更多; nothing selected → the first.
  await expect(
    card.getByRole("group", { name: "选择动作" }).getByRole("button"),
  ).toHaveText([...PILL_ORDER, "更多"]);
  await expect(pill(page, "杠铃卧推")).toHaveAttribute("aria-pressed", "true");

  const states = [
    {
      button: "怎么突破",
      conclusion: "5 周停在 77.5 kg",
      id: P_BENCH,
      name: "杠铃卧推",
      question: "杠铃卧推 5 周停在 77.5 kg，怎么突破？",
    },
    {
      button: "下周怎么排",
      conclusion: "8 周涨了 10 kg",
      id: P_ROW,
      name: "杠铃划船",
      question: "杠铃划船 8 周涨了 10 kg，下周怎么排？",
    },
    {
      button: "怎么补回来",
      conclusion: "3 周没练了",
      id: P_SQUAT,
      name: "杠铃深蹲",
      question: "杠铃深蹲 3 周没练了，怎么补回来？",
    },
    {
      button: "下周怎么排",
      conclusion: "最近一次 130 kg",
      id: P_DEADLIFT,
      name: "杠铃硬拉",
      question: "杠铃硬拉下周怎么排？",
    },
  ];

  for (const [index, state] of states.entries()) {
    await page.getByRole("button", { exact: true, name: "进展" }).click();
    await pill(page, state.name).click();
    await expect(pill(page, state.name)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(conclusion(card)).toHaveText(state.conclusion);

    if (state.id === P_BENCH) {
      // The plateau band; the best is all history (80 kg on 6/1, outside the
      // 12 weeks), the latest is 11/23, 8 sessions in all.
      await expect(card.getByTestId("plateau-band")).toHaveCount(1);
      await expect(card.getByText("最好成绩")).toBeVisible();
      await expect(card).toContainText("最好成绩80kg6月1日");
      await expect(card).toContainText("最近一次77.5kg11月23日");
      await expect(card).toContainText("练过8次");
    } else {
      await expect(card.getByTestId("plateau-band")).toHaveCount(0);
    }

    if (state.id === P_SQUAT) {
      await expect(card.getByText("10月30日之后没有记录")).toBeVisible();
    }

    await card.getByRole("button", { exact: true, name: state.button }).click();
    await expect(
      page.getByRole("textbox", { name: "想问教练什么" }),
    ).toBeVisible();
    await expect.poll(() => mocks.coachRequests.length).toBe(index + 1);
    expect(mocks.coachRequests[index]).toMatchObject({
      exercise_id: state.id,
      message: state.question,
      mode: "auto",
    });
    await expect(
      page.getByText("先保持这个重量，再加一组。").last(),
    ).toBeVisible();
  }

  // Each tap is sent once: going back and forth sends nothing more.
  await page.getByRole("button", { exact: true, name: "进展" }).click();
  await page.getByRole("button", { exact: true, name: "教练" }).click();
  await page.waitForTimeout(200);
  expect(mocks.coachRequests).toHaveLength(states.length);
});

test("问教练 while the coach is answering fills the input instead of sending", async ({
  page,
}) => {
  const mocks = await installProgressApp(page);
  await openProgress(page);
  const release = mocks.holdNextCoachAnswer();

  await progressCard(page).getByRole("button", { name: "怎么突破" }).click();
  await expect.poll(() => mocks.coachRequests.length).toBe(1);

  await page.getByRole("button", { exact: true, name: "进展" }).click();
  await pill(page, "杠铃划船").click();
  await progressCard(page).getByRole("button", { name: "下周怎么排" }).click();

  const input = page.getByRole("textbox", { name: "想问教练什么" });
  await expect(input).toBeVisible();
  await expect(input).toHaveValue("杠铃划船 8 周涨了 10 kg，下周怎么排？");
  await page.waitForTimeout(200);
  expect(mocks.coachRequests).toHaveLength(1);
  release();
  await expect(page.getByText("先保持这个重量，再加一组。")).toBeVisible();
  expect(mocks.coachRequests).toHaveLength(1);
});

test("an exercise without weights uses 次; same-day sessions draw two dots without a key clash", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  await installProgressApp(page);
  await openProgress(page);
  const card = progressCard(page);

  await pill(page, "引体向上").click();
  await expect(conclusion(card)).toHaveText("2 周涨了 2 次");
  await expect(card).toContainText("最好成绩10次");
  await expect(card).not.toContainText("kg");

  // 杠铃硬拉 has two sessions on 11/17 at the same 130 kg.
  await pill(page, "杠铃硬拉").click();
  await expect(conclusion(card)).toHaveText("最近一次 130 kg");
  await expect(card.locator("[data-workout-id]")).toHaveCount(3);
  expect(errors.filter((text) => /same key/i.test(text))).toEqual([]);
});

test("更多 opens the library; 看进展 selects that exercise, puts it first and loads it", async ({
  page,
}) => {
  // Phone width, so the pill row overflows and tapping 更多 scrolls it.
  await page.setViewportSize({ height: 812, width: 375 });
  const mocks = await installProgressApp(page);
  await openProgress(page);
  await expect(conclusion(progressCard(page))).toHaveText("5 周停在 77.5 kg");

  await pill(page, "更多").click();
  const library = page.getByRole("dialog", { name: "动作库" });
  await expect(library).toBeVisible();
  await library.getByRole("textbox", { name: "搜索动作名称" }).fill("哑铃弯举");
  // The 讲解 tag still opens the detail; its main button is 看进展.
  await library.getByRole("button", { name: "查看哑铃弯举讲解" }).click();
  await page.getByRole("button", { exact: true, name: "看进展" }).click();
  await expect(library).toHaveCount(0);

  await expect(
    progressCard(page)
      .getByRole("group", { name: "选择动作" })
      .getByRole("button"),
  ).toHaveText(["哑铃弯举", ...PILL_ORDER, "更多"]);
  await expect(pill(page, "哑铃弯举")).toHaveAttribute("aria-pressed", "true");
  // The row scrolls back from 更多 so the pick, now first, is on screen.
  await expect(pill(page, "哑铃弯举")).toBeInViewport({ ratio: 1 });
  // Recorded once: no chart, the 4th button.
  await expect(conclusion(progressCard(page))).toHaveText(
    "再记一次就能画出走势",
  );
  await expect(progressCard(page).locator("[data-workout-id]")).toHaveCount(0);
  await expect(
    progressCard(page).getByRole("button", { exact: true, name: "下周怎么排" }),
  ).toBeVisible();
  expect(
    requestsTo(mocks, "exercise-progress").map((query) =>
      query.get("exercise_id"),
    ),
  ).toContain(P_CURL);
});

for (const [set, title] of [
  ["upper", "训练量全在上肢"],
  ["even", "这 4 周比较均衡"],
  ["mixed", "练推最多，练腿最少"],
  ["dominant", "这 4 周大多在练推"],
] as const) {
  test(`均衡: ${title}`, async ({ page }) => {
    await installProgressApp(page, { balance: { "4w": set } });
    await openProgress(page);

    await expect(conclusion(balanceCard(page))).toHaveText(title);
  });
}

test("均衡: bars by type, expandable to muscle groups; 近 12 周 asks again", async ({
  page,
}) => {
  const mocks = await installProgressApp(page, {
    balance: { "12w": "even", "4w": "even" },
  });
  await openProgress(page);
  const card = balanceCard(page);

  await expect(conclusion(card)).toHaveText("这 4 周比较均衡");
  // 推 35%, 拉 30%, 腿 30%, 其他 5%, largest first.
  const rows = card.getByRole("button", { name: /肌群$/ });
  await expect(rows).toHaveText([/^推35%/, /^拉30%/, /^腿30%/, /^其他5%/]);

  const push = card.getByRole("button", { name: /^推 35%/ });
  await expect(push).toHaveAttribute("aria-expanded", "false");
  await push.click();
  await expect(push).toHaveAttribute("aria-expanded", "true");
  await expect(card.getByText("三角肌前束")).toBeVisible();
  await expect(card.getByText("9 组")).toBeVisible();

  await card.getByRole("tab", { name: "近 12 周" }).click();
  await expect(conclusion(card)).toHaveText("这 12 周比较均衡");
  const loads = requestsTo(mocks, "muscle-load");
  expect(loads.at(-1)?.get("start_date")).toBe(TWELVE_WEEKS_START);
  expect(loads.at(-1)?.get("end_date")).toBe(TODAY_KEY);
});

test("均衡: no training in the range draws no bars", async ({ page }) => {
  await installProgressApp(page, { balance: { "4w": "none" } });
  await openProgress(page);

  await expect(conclusion(balanceCard(page))).toHaveText("这 4 周还没有训练");
  await expect(
    balanceCard(page).getByRole("button", { name: /肌群$/ }),
  ).toHaveCount(0);
});

for (const [set, title, caption] of [
  ["normal", "周均 10.2 吨，上周比前一周多 8%", "虚线是周均，不算本周"],
  ["lastWeekOff", "周均 9.0 吨，上周没练", "虚线是周均，不算本周"],
  ["weekBeforeOff", "周均 9.1 吨，前一周没练", "虚线是周均，不算本周"],
  [
    "startedMidWindow",
    "周均 8.4 吨，上周比前一周多 10%",
    "虚线是周均，从你开始练的那周算，不算本周",
  ],
  ["empty", "近 12 周还没有训练", null],
] as const) {
  test(`每周训练: ${title}`, async ({ page }) => {
    await installProgressApp(page, { weekly: set });
    await openProgress(page);
    const card = weeklyCard(page);

    await expect(conclusion(card)).toHaveText(title);

    if (caption === null) {
      await expect(card.locator("[data-bar-key]")).toHaveCount(0);
      await expect(card.getByText(/^虚线是周均/)).toHaveCount(0);
      return;
    }

    await expect(card.getByText(caption, { exact: true })).toBeVisible();

    // 12 bars; only this week's is highlighted, and it is labelled 本周.
    await expect(card.locator("[data-bar-key]")).toHaveCount(12);
    await expect(card.locator('[data-highlight="true"]')).toHaveCount(1);
    await expect(
      card.locator(`[data-bar-key="${THIS_MONDAY}"]`),
    ).toHaveAttribute("data-highlight", "true");
    await expect(card.getByText("本周", { exact: true })).toBeVisible();
  });
}

test("an account without any workout gets one empty state and asks for nothing", async ({
  page,
}) => {
  await page.clock.setFixedTime(PROGRESS_NOW);
  await installEmptyAuthenticatedApp(page);
  const asked: string[] = [];
  page.on("request", (request) => {
    const { pathname, searchParams } = new URL(request.url());

    if (
      /\/api\/training\/(weekly-volume|muscle-load|exercise-progress)/.test(
        pathname,
      ) ||
      searchParams.get("start_date") === TWELVE_WEEKS_START
    ) {
      asked.push(pathname);
    }
  });

  await openProgress(page);
  await expect(page.getByText("还没有可看的进展")).toBeVisible();
  await expect(
    page.getByText(
      "同一个动作记下两次以后，这里会画出重量走势，也会告诉你练得均不均衡。",
    ),
  ).toBeVisible();
  await expect(progressCard(page)).toHaveCount(0);
  expect(await findBannedProgressCopy(page)).toEqual([]);
  expect(asked).toEqual([]);

  await page.getByRole("button", { exact: true, name: "开始训练" }).click();
  await expectTab(page, "今天");
});

test("进展 copy has no English or developer terms when loaded and expanded", async ({
  page,
}) => {
  await installProgressApp(page, { balance: { "4w": "mixed" } });
  await openProgress(page);
  await waitForCards(page);
  expect(await findBannedProgressCopy(page)).toEqual([]);

  const collapsed = balanceCard(page).getByRole("button", {
    name: /展开肌群$/,
  });
  while ((await collapsed.count()) > 0) {
    await collapsed.first().click();
  }
  await expect(balanceCard(page).locator('[aria-expanded="true"]')).toHaveCount(
    4,
  );
  expect(await findBannedProgressCopy(page)).toEqual([]);

  // The lapsed and no-weight exercises carry their own copy.
  await pill(page, "杠铃深蹲").click();
  await expect(conclusion(progressCard(page))).toHaveText("3 周没练了");
  expect(await findBannedProgressCopy(page)).toEqual([]);
  await pill(page, "引体向上").click();
  await expect(conclusion(progressCard(page))).toHaveText("2 周涨了 2 次");
  expect(await findBannedProgressCopy(page)).toEqual([]);
});
