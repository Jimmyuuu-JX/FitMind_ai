import { expect, test, type Locator, type Page } from "@playwright/test";

import { jsonData } from "./support/core-ui-state-mocks";
import {
  HISTORY_NOW,
  HISTORY_WORKOUTS,
  historyWorkout,
  installHistoryApp,
} from "./support/history-mocks";

/**
 * Loading and failure states of 记录 (docs/UI_SPEC.md 3.9, 4.4, 5): a load that
 * is still out or has failed is never drawn as an empty month or account, every
 * failure says the records are safe and offers 再试一次, and a detail that is
 * back within 300ms draws no skeleton. The page clock is pinned to Saturday
 * 2026-11-28.
 */

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(HISTORY_NOW);
});

const SUMMARY = '[data-testid="workout-calendar-month-summary"]';
const HISTORY = '[data-testid="history-view"]';
const DETAIL_SKELETON = '[aria-label="正在加载训练详情"]';

interface Probe {
  name: string;
  selector: string;
  /** Text the element must contain; any match of the selector when left out. */
  text?: string;
}

/**
 * Records every probe that ever matched, checked on each DOM change from the
 * first paint on, so a state shown for a single frame is caught too.
 *
 * @returns Reads the names of the probes seen so far
 */
async function watchFor(
  page: Page,
  probes: Probe[],
): Promise<() => Promise<string[]>> {
  await page.addInitScript((list: Probe[]) => {
    const seen = new Set<string>();
    const check = () => {
      for (const probe of list) {
        for (const element of document.querySelectorAll(probe.selector)) {
          if ((element.textContent ?? "").includes(probe.text ?? "")) {
            seen.add(probe.name);
          }
        }
      }
    };

    (window as unknown as { __fmSeen: Set<string> }).__fmSeen = seen;
    new MutationObserver(check).observe(document, {
      characterData: true,
      childList: true,
      subtree: true,
    });
  }, probes);

  return () =>
    page.evaluate(() => [
      ...(window as unknown as { __fmSeen: Set<string> }).__fmSeen,
    ]);
}

/** What an empty account or an empty month looks like on 记录 and 今天. */
const EMPTY_PROBES: Probe[] = [
  { name: "本月还没有训练", selector: SUMMARY, text: "本月还没有训练" },
  { name: "还没有训练记录", selector: HISTORY, text: "还没有训练记录" },
  {
    name: "练过的日子会在日历上点亮",
    selector: HISTORY,
    text: "练过的日子会在日历上点亮",
  },
  { name: "从这里开始", selector: "body", text: "从这里开始" },
  {
    name: "练完的每一次都会出现在这里",
    selector: "body",
    text: "练完的每一次都会出现在这里",
  },
];

/** The workout list endpoint, not a single workout's detail. */
function isListRequest(url: URL): boolean {
  return url.pathname === "/api/workouts";
}

/** A row of the month list (not the calendar cell), found by the date on its right. */
function listRow(scope: Locator, date: string): Locator {
  return scope.getByRole("button", { name: new RegExp(`[0-9]+ 组.*${date}`) });
}

/** Holds one workout's detail request until the returned function is called. */
async function holdDetail(page: Page, workoutId: string): Promise<() => void> {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });

  await page.route(
    (url) => url.pathname === `/api/workouts/${workoutId}`,
    async (route) => {
      await pending;
      return route.fallback();
    },
  );

  return release;
}

test("a restored session with workouts never passes for an empty account while the list loads", async ({
  page,
}) => {
  const seen = await watchFor(page, EMPTY_PROBES);

  await installHistoryApp(page);
  await page.goto("/");
  await expect(page.getByText("今天练完了")).toBeVisible();

  await page.getByRole("button", { name: "记录", exact: true }).click();
  const history = page.getByTestId("history-view");
  await expect(
    history.getByTestId("workout-calendar-month-summary"),
  ).toHaveText(/^本月 12 次 · /);

  expect(await seen()).toEqual([]);
});

test("a failed first load on 记录 never says 本月还没有训练, and 再试一次 loads the month", async ({
  page,
}) => {
  const seen = await watchFor(page, EMPTY_PROBES);

  await installHistoryApp(page);
  let firstPageCalls = 0;
  await page.route(
    (url) => isListRequest(url) && !url.searchParams.has("cursor"),
    (route) => {
      firstPageCalls += 1;
      return firstPageCalls === 1
        ? route.fulfill(jsonData("Workout list offline", 503))
        : route.fallback();
    },
  );

  await page.goto("/");
  await page.getByRole("button", { name: "记录", exact: true }).click();
  const history = page.getByTestId("history-view");
  const summary = history.getByTestId("workout-calendar-month-summary");

  await expect(history.getByRole("alert")).toContainText(
    "你的训练记录都还在，再试一次就好。",
  );
  await expect(summary).toBeEmpty();
  expect(firstPageCalls).toBe(1);

  await history.getByRole("button", { name: "再试一次" }).click();
  await expect(summary).toHaveText(/^本月 12 次 · /);
  await expect(listRow(history, "11月28日")).toBeVisible();
  await expect(history.getByRole("alert")).toHaveCount(0);
  expect(firstPageCalls).toBe(2);

  expect(await seen()).toEqual([]);
});

test("an earlier month whose page fails shows 再试一次 instead of an empty month, and the retry loads it", async ({
  page,
}) => {
  await installHistoryApp(page);
  // First page: November and October; the older page holds September and
  // fails twice before it answers.
  const inMonth = (monthIndex: number) =>
    HISTORY_WORKOUTS.filter(
      (workout) =>
        new Date(workout.detail.performed_at).getMonth() === monthIndex,
    ).map((workout) => workout.summary);
  let olderPageCalls = 0;
  await page.route(isListRequest, (route) => {
    const cursor = new URL(route.request().url()).searchParams.get("cursor");

    if (cursor === null) {
      return route.fulfill(
        jsonData({
          items: [...inMonth(10), ...inMonth(9)],
          next_cursor: "older",
        }),
      );
    }

    olderPageCalls += 1;

    return olderPageCalls <= 2
      ? route.fulfill(jsonData("Workout list offline", 503))
      : route.fulfill(jsonData({ items: inMonth(8), next_cursor: null }));
  });

  await page.goto("/");
  await page.getByRole("button", { name: "记录", exact: true }).click();
  const history = page.getByTestId("history-view");
  const summary = history.getByTestId("workout-calendar-month-summary");
  const failure = history.getByRole("alert");
  await expect(summary).toHaveText(/^本月 12 次 · /);
  expect(olderPageCalls).toBe(0);

  // October: its loaded rows stay, and the missing rest says it failed.
  await history.getByRole("button", { name: "上个月" }).click();
  await expect(listRow(history, "10月30日")).toBeVisible();
  await expect(failure).toContainText(
    "这个月更早的训练没加载出来。你的训练记录都还在，再试一次就好。",
  );
  await expect(summary).toHaveText("本月记录没加载完整，稍后再试");
  expect(olderPageCalls).toBe(1);

  // September has nothing loaded: a failure with 再试一次, not an empty month.
  await history.getByRole("button", { name: "上个月" }).click();
  await expect.poll(() => olderPageCalls).toBe(2);
  await expect(failure).toContainText(
    "这个月的训练没加载出来。你的训练记录都还在，再试一次就好。",
  );
  await expect(summary).toHaveText("本月记录没加载完整，稍后再试");
  await expect(history.getByText("练过的日子会在日历上点亮")).toHaveCount(0);
  expect(olderPageCalls).toBe(2);

  await failure.getByRole("button", { name: "再试一次" }).click();
  await expect(listRow(history, "9月2日")).toBeVisible();
  await expect(summary).toHaveText("本月 1 次 · 800 kg");
  await expect(failure).toHaveCount(0);
  expect(olderPageCalls).toBe(3);

  // October is complete now too.
  await history.getByRole("button", { name: "下个月" }).click();
  await expect(summary).toHaveText(/^本月 10 次 · /);
  await expect(listRow(history, "10月12日")).toBeVisible();
  await expect(failure).toHaveCount(0);
});

test("a failed workout detail says the records are safe, shows no server text, and 再试一次 opens it", async ({
  page,
}) => {
  await installHistoryApp(page);
  const workoutId = historyWorkout("nov22").detail.id;
  let detailCalls = 0;
  await page.route(
    (url) => url.pathname === `/api/workouts/${workoutId}`,
    (route) => {
      if (route.request().method() !== "GET") {
        return route.fallback();
      }

      detailCalls += 1;

      return detailCalls === 1
        ? route.fulfill(jsonData("Internal server error.", 500))
        : route.fallback();
    },
  );

  await page.goto("/");
  await page.getByRole("button", { name: "记录", exact: true }).click();
  await listRow(page.getByTestId("history-view"), "11月22日").click();
  const detail = page.getByRole("dialog", { name: /^训练详情：/ });
  const failure = detail.getByRole("alert");

  await expect(failure).toHaveText(
    /训练详情没加载出来。你的训练记录都还在，再试一次就好。/,
  );
  await expect(detail).not.toContainText("Internal server error");
  await expect(detail.getByText("训练详情加载失败")).toHaveCount(0);
  await expect(
    detail.getByRole("status", { name: "正在加载训练详情" }),
  ).toHaveCount(0);
  expect(detailCalls).toBe(1);

  await failure.getByRole("button", { name: "再试一次" }).click();
  await expect(
    detail.getByRole("heading", { level: 3, name: "杠铃深蹲" }),
  ).toBeVisible();
  await expect(failure).toHaveCount(0);
  await expect(detail.getByRole("button", { name: "编辑" })).toBeEnabled();
  expect(detailCalls).toBe(2);
});

test("a workout detail back within 300ms draws no skeleton, also when switching 第 N 次", async ({
  page,
}) => {
  const seen = await watchFor(page, [
    { name: "detail skeleton", selector: DETAIL_SKELETON },
  ]);

  await installHistoryApp(page);
  await page.goto("/");
  await page.getByRole("button", { name: "记录", exact: true }).click();
  const history = page.getByTestId("history-view");
  const detail = page.getByRole("dialog", { name: /^训练详情：/ });
  // Timers stand still while each detail is read, so the 300ms delay cannot
  // run out however slow the machine is: a skeleton could only show up by
  // being drawn without waiting.
  await page.clock.pauseAt(new Date(HISTORY_NOW).getTime() + 1000);

  await listRow(history, "11月22日").click();
  await expect(
    detail.getByRole("heading", { level: 3, name: "杠铃深蹲" }),
  ).toBeVisible();
  // Read and on screen, so no skeleton can follow: let the sheet finish
  // opening, then closing.
  await page.clock.runFor(1000);
  await detail.getByRole("button", { name: "关闭训练详情" }).click();
  await page.clock.runFor(1000);
  await expect(detail).toHaveCount(0);

  await history
    .getByTestId("workout-calendar-grid")
    .getByRole("button", { name: "11月20日，5 次训练" })
    .click();
  await expect(
    detail.getByRole("heading", { level: 3, name: "杠铃卧推" }),
  ).toBeVisible();
  await page.clock.runFor(1000);
  await detail.getByRole("tab").nth(1).click();
  await expect(
    detail.getByRole("heading", { level: 2, name: "拉 · 11月20日" }),
  ).toBeVisible();
  await expect(
    detail.getByRole("heading", { level: 3, name: "杠铃卧推" }),
  ).toBeVisible();

  expect(await seen()).toEqual([]);
});

test("a workout detail slower than 300ms draws its skeleton, also when switching 第 N 次", async ({
  page,
}) => {
  await installHistoryApp(page);
  const releaseFirst = await holdDetail(
    page,
    historyWorkout("nov20-1").detail.id,
  );
  const releaseThird = await holdDetail(
    page,
    historyWorkout("nov20-3").detail.id,
  );

  await page.goto("/");
  await page.getByRole("button", { name: "记录", exact: true }).click();
  const detail = page.getByRole("dialog", { name: /^训练详情：/ });
  const skeleton = detail.getByRole("status", { name: "正在加载训练详情" });
  const exercise = detail.getByRole("heading", { level: 3, name: "杠铃卧推" });

  await page
    .getByTestId("history-view")
    .getByTestId("workout-calendar-grid")
    .getByRole("button", { name: "11月20日，5 次训练" })
    .click();
  await expect(skeleton).toBeVisible();
  await expect(detail.getByRole("button", { name: "编辑" })).toBeDisabled();
  releaseFirst();
  await expect(exercise).toBeVisible();
  await expect(skeleton).toHaveCount(0);

  await detail.getByRole("tab").nth(2).click();
  await expect(
    detail.getByRole("heading", { level: 2, name: "腿 · 11月20日" }),
  ).toBeVisible();
  await expect(skeleton).toBeVisible();
  await expect(exercise).toHaveCount(0);
  releaseThird();
  await expect(exercise).toBeVisible();
  await expect(skeleton).toHaveCount(0);
  await expect(detail.getByRole("button", { name: "编辑" })).toBeEnabled();
});

test("a late answer for the workout switched away from leaves the one on screen alone", async ({
  page,
}) => {
  await installHistoryApp(page);
  const firstId = historyWorkout("nov20-1").detail.id;
  let releaseFirst!: () => void;
  const firstHeld = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  // The first workout answers only after the second is on screen, and fails.
  await page.route(
    (url) => url.pathname === `/api/workouts/${firstId}`,
    async (route) => {
      await firstHeld;
      return route.fulfill(jsonData("detail unavailable", 500));
    },
  );

  await page.goto("/");
  await page.getByRole("button", { name: "记录", exact: true }).click();
  const detail = page.getByRole("dialog", { name: /^训练详情：/ });
  await page
    .getByTestId("history-view")
    .getByTestId("workout-calendar-grid")
    .getByRole("button", { name: "11月20日，5 次训练" })
    .click();
  await detail.getByRole("tab").nth(1).click();
  await expect(
    detail.getByRole("heading", { level: 2, name: "拉 · 11月20日" }),
  ).toBeVisible();
  const exercise = detail.getByRole("heading", { level: 3, name: "杠铃卧推" });
  await expect(exercise).toBeVisible();

  const lateAnswer = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/workouts/${firstId}`,
  );
  releaseFirst();
  await lateAnswer;
  // Give the page a moment to handle the late answer before looking.
  await page.evaluate(
    () => new Promise((resolve) => window.setTimeout(resolve, 200)),
  );

  await expect(detail.getByText(/没加载出来/)).toHaveCount(0);
  await expect(exercise).toBeVisible();
  await expect(detail.getByRole("button", { name: "编辑" })).toBeEnabled();
});
