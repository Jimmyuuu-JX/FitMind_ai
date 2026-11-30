import { expect, test, type Locator, type Page } from "@playwright/test";

import { MOCK_POLICY_VERSION, installApiMocks } from "./support/mock-api";
import {
  installEmptyAuthenticatedApp,
  jsonData,
} from "./support/core-ui-state-mocks";
import { installProgressApp } from "./support/progress-mocks";

const LONG_TEXT = "边界动作名称".repeat(14);
const LONG_ANSWER = "边界回答内容".repeat(14);
const LONG_MEMO = "边界备忘录标题".repeat(12);
const LONG_NAME = "边界用户昵称".repeat(14);
const LAYOUT_EXERCISE_ID = "99999999-9999-4999-8999-999999999999";

/** The first of the current month at local noon: always inside the month the 记录 list shows. */
const monthStartNoon = (() => {
  const now = new Date();

  return new Date(now.getFullYear(), now.getMonth(), 1, 12, 0).toISOString();
})();

test("registration: delayed/error policy stays fail-closed, login and keyboard stay usable", async ({
  page,
}) => {
  await installApiMocks(page, { authenticated: false });
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/auth/registration-policy", async (route) => {
    await pending;
    await route.fulfill(jsonData("Policy unavailable", 500));
  });

  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "注册" })).toBeDisabled();
  expect(await horizontalOverflow(page)).toBe(false);
  release();
  await expect(page.getByText("注册暂不可用")).toBeVisible();

  const visited = await tabNames(page, 14);
  expectOrdered(visited, ["邮箱", "密码", "记住邮箱，不保存密码", "登录"]);
  await page.getByLabel("邮箱", { exact: true }).fill("demo@fitmind.ai");
  await page.getByLabel("密码", { exact: true }).fill("password123");
  await tabTo(
    page,
    page.locator("form").getByRole("button", { name: "登录", exact: true }),
  );
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "我的", exact: true }),
  ).toBeVisible();
});

test("consent catch-up: slow single-flight, failure copy, keyboard retry recovery", async ({
  page,
}) => {
  await installApiMocks(page, {
    authenticated: true,
    pendingConsents: [
      {
        consent_type: "cross_border_transfer",
        policy_version: MOCK_POLICY_VERSION,
      },
    ],
  });
  let calls = 0;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/auth/consents", async (route) => {
    calls += 1;
    if (calls === 1) {
      await pending;
      return route.fulfill(jsonData("Consent unavailable", 500));
    }
    return route.fulfill(
      jsonData({ consent_type: "cross_border_transfer" }, 201),
    );
  });

  await page.goto("/");
  const consentButton = page.getByRole("button", {
    name: "我已阅读并同意，继续",
  });
  await tabTo(page, consentButton);
  await page.keyboard.press("Enter");
  // In flight the same button reads 提交中… and stays disabled.
  await expect(page.getByRole("button", { name: "提交中…" })).toBeDisabled();
  expect(calls).toBe(1);
  release();
  await expect(page.getByText(/未提交前不会记录任何同意/)).toBeVisible();
  await tabTo(page, consentButton);
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "我的", exact: true }),
  ).toBeVisible();
  expect(calls).toBe(2);
});

test("training history: slow/error/empty are exclusive and 再试一次 recovers", async ({
  page,
}) => {
  await installEmptyAuthenticatedApp(page);
  let calls = 0;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/workouts?**", async (route) => {
    calls += 1;
    if (calls === 1) {
      await pending;
      return route.fulfill(jsonData("Workout list offline", 503));
    }
    return route.fulfill(jsonData({ items: [], next_cursor: null }));
  });

  await page.goto("/");
  await page.getByRole("button", { name: "记录", exact: true }).click();
  // The 今天 tab stays mounted and shows the same failure copy, so every
  // check is scoped to the 记录 page.
  const history = page.getByTestId("history-view");
  // Still loading after 300ms: the skeleton shows, and nothing else does.
  const skeleton = history.getByRole("status", { name: "正在加载" });
  await expect(skeleton).toBeVisible();
  await expect(history.getByText("还没有训练记录")).toHaveCount(0);
  await expect(history.getByText(/可能是网络不太稳/)).toHaveCount(0);
  expect(calls).toBe(1);
  release();
  await expect(history.getByText(/可能是网络不太稳/)).toBeVisible();
  await expect(skeleton).toHaveCount(0);
  await expect(history.getByText("还没有训练记录")).toHaveCount(0);
  await tabTo(page, history.getByRole("button", { name: "再试一次" }));
  await page.keyboard.press("Enter");
  await expect(history.getByText("还没有训练记录")).toBeVisible();
  await expect(
    history.getByRole("button", { name: "去今天页开始" }),
  ).toBeVisible();
  await expect(history.getByText(/可能是网络不太稳/)).toHaveCount(0);
  expect(calls).toBe(2);
});

test("analysis: each card fails on its own, keyboard 再试一次 retries only that card, zero states are truthful", async ({
  page,
}) => {
  const mocks = await installProgressApp(page, {
    balance: { "4w": "none" },
    weekly: "empty",
  });
  let failing = true;
  // Registered after the 进展 mocks, so these answer first while failing.
  for (const path of ["summary", "muscle-load", "weekly-volume"]) {
    await page.route(`**/api/training/${path}?**`, (route) =>
      failing
        ? route.fulfill(jsonData(`${path} offline`, 503))
        : route.fallback(),
    );
  }
  const count = (path: string) =>
    mocks.trainingPaths.filter((item) => item === `/api/training/${path}`)
      .length;

  await page.goto("/");
  await page.getByRole("button", { name: "进展", exact: true }).click();
  const [progress, balance, weekly] = ["动作进展", "均衡", "每周训练"].map(
    (name) => page.getByRole("region", { name }),
  ) as [Locator, Locator, Locator];
  for (const card of [progress, balance, weekly]) {
    await expect(card.getByText(/没加载出来/)).toBeVisible();
    await expect(card.getByRole("button", { name: "再试一次" })).toBeVisible();
    await expect(card.getByRole("heading")).toHaveCount(0);
  }

  failing = false;
  const before = {
    load: count("muscle-load"),
    summary: count("summary"),
    weekly: count("weekly-volume"),
  };
  await tabTo(page, balance.getByRole("button", { name: "再试一次" }));
  await page.keyboard.press("Enter");
  await expect(balance.getByRole("heading")).toHaveText("这 4 周还没有训练");
  await expect(balance.getByText(/没加载出来/)).toHaveCount(0);
  // Only 均衡 asked again; the other two still show their failure.
  expect(count("muscle-load")).toBe(before.load + 1);
  expect(count("weekly-volume")).toBe(before.weekly);
  expect(count("summary")).toBe(before.summary);
  await expect(weekly.getByText(/没加载出来/)).toBeVisible();
  await expect(progress.getByText(/没加载出来/)).toBeVisible();

  await tabTo(page, weekly.getByRole("button", { name: "再试一次" }));
  await page.keyboard.press("Enter");
  await expect(weekly.getByRole("heading")).toHaveText("近 12 周还没有训练");
  await expect(weekly.locator("[data-bar-key]")).toHaveCount(0);

  await tabTo(page, progress.getByRole("button", { name: "再试一次" }));
  await page.keyboard.press("Enter");
  await expect(progress.getByRole("heading")).toHaveText("5 周停在 77.5 kg");
});

test("today: delayed plan error has keyboard Retry and long plan stays narrow", async ({
  page,
}) => {
  await installEmptyAuthenticatedApp(page);
  let calls = 0;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/planned-workouts/current", async (route) => {
    calls += 1;
    if (calls === 1) {
      await pending;
      return route.fulfill(jsonData("Plan offline", 503));
    }
    return route.fulfill(jsonData({ plannedWorkout: longPlan() }));
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByText("正在加载本周计划…")).toBeVisible();
  expect(calls).toBe(1);
  release();
  // A failed read is said in plain words; the server's text stays out.
  await expect(
    page.getByText("本周计划没加载出来。你的训练记录都还在，再试一次就好。"),
  ).toBeVisible();
  await expect(page.getByText(/Plan offline|HTTP/)).toHaveCount(0);
  await tabTo(page, page.getByRole("button", { name: "重试加载本周计划" }));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "展开" })).toBeVisible();
  await page.getByRole("button", { name: "展开" }).click();
  await expect(page.getByText(LONG_TEXT)).toBeVisible();
  expect(await horizontalOverflow(page)).toBe(false);
});

test("profile tools: loading/error never masquerades as empty and every Retry recovers", async ({
  page,
}) => {
  await installEmptyAuthenticatedApp(page);
  const cases = [
    {
      path: "**/api/body-measurements",
      tool: "身体数据",
      loading: page.getByRole("status", { name: "正在加载身体数据" }),
      error: "身体数据没加载出来",
      empty: "还没有身体数据",
      data: {
        items: [],
        healthConsentOnFile: false,
        withdrawableHealthConsent: false,
      },
    },
    {
      path: "**/api/menstrual-records?**",
      tool: "经期记录",
      loading: page.getByText("正在加载…", { exact: true }),
      error: "经期记录没加载出来",
      empty: "还没有标记日期",
      data: {
        dates: [],
        showInHistory: false,
        healthConsentOnFile: false,
        withdrawableHealthConsent: false,
      },
    },
    {
      path: "**/api/training-memos",
      tool: "训练备忘录",
      loading: page.getByRole("status", { name: "正在加载训练备忘录" }),
      error: "训练备忘录没加载出来",
      empty: "还没有备忘录",
      data: { items: [] },
    },
  ];
  const calls = new Map<string, number>();
  const releases = new Map<string, () => void>();
  const recovering = new Set<string>();
  for (const item of cases) {
    await page.unroute(item.path);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    releases.set(item.tool, release);
    await page.route(item.path, async (route) => {
      const count = (calls.get(item.tool) ?? 0) + 1;
      calls.set(item.tool, count);
      if (!recovering.has(item.tool)) {
        await pending;
        return route.fulfill(jsonData(`${item.tool} offline`, 503));
      }
      return route.fulfill(jsonData(item.data));
    });
  }

  await page.goto("/");
  await page.getByRole("button", { name: "我的", exact: true }).click();
  for (const item of cases) {
    await tabTo(page, page.getByRole("button", { name: item.tool }));
    await page.keyboard.press("Enter");
    await expect.poll(() => calls.get(item.tool) ?? 0).toBeGreaterThan(0);
    await expect(item.loading).toBeVisible();
    releases.get(item.tool)?.();
    await expect(page.getByText(item.error, { exact: false })).toBeVisible();
    await expect(page.getByText(item.empty, { exact: false })).toHaveCount(0);
    const initialCalls = calls.get(item.tool) ?? 0;
    recovering.add(item.tool);
    await tabTo(page, page.getByRole("button", { name: "再试一次" }));
    await page.keyboard.press("Enter");
    await expect(page.getByText(item.empty, { exact: false })).toBeVisible();
    expect(calls.get(item.tool)).toBe(initialCalls + 1);
    await tabTo(page, page.getByRole("button", { name: "返回我的" }));
    await page.keyboard.press("Enter");
  }
  expect(await horizontalOverflow(page)).toBe(false);
});

test("boundary layout: auth, long history, assistant answer/plan, and profile fit both narrow viewports", async ({
  browser,
}) => {
  // Two viewports, each with its own browser context and a full walk through
  // 记录, 教练 and 我的: 14-20s alone, past the default 30s under parallel load.
  test.setTimeout(90_000);
  for (const viewport of [
    { width: 320, height: 800 },
    { width: 390, height: 844 },
  ]) {
    const authContext = await browser.newContext({ viewport });
    const authPage = await authContext.newPage();
    await installApiMocks(authPage, { authenticated: false });
    await authPage.goto("/");
    expect(await horizontalOverflow(authPage)).toBe(false);
    await authContext.close();

    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await installEmptyAuthenticatedApp(page);
    await page.unroute("**/api/auth/me");
    await page.route("**/api/auth/me", (route) =>
      route.fulfill(
        jsonData({
          pending_consents: [],
          user: {
            display_name: LONG_NAME,
            email: "layout@fitmind.test",
            id: "11111111-1111-4111-8111-111111111111",
          },
        }),
      ),
    );
    await page.unroute("**/api/workouts?**");
    await page.route("**/api/workouts?**", (route) =>
      route.fulfill(
        jsonData({
          items: [
            {
              duration_minutes: 60,
              ended_at: null,
              exercise_ids: [LAYOUT_EXERCISE_ID],
              id: "layout-workout",
              muscle_groups: ["chest"],
              notes: LONG_TEXT,
              performed_at: monthStartNoon,
              sets_count: 3,
              started_at: null,
              total_volume: 1500,
            },
          ],
          next_cursor: null,
        }),
      ),
    );
    // The row's long name comes from the list's exercise_ids and the library.
    await page.route("**/api/exercises**", (route) =>
      route.fulfill(
        jsonData({
          items: [
            {
              code: "layout_exercise",
              common_mistakes_zh: [],
              equipment: "barbell",
              equipment_notes_zh: null,
              id: LAYOUT_EXERCISE_ID,
              movement_pattern: "horizontal_push",
              muscles: [
                { code: "chest", contribution_weight: 1, is_primary: true },
              ],
              name_en: "Layout Exercise",
              name_zh: LONG_TEXT,
              technique_cues_zh: [],
            },
          ],
        }),
      ),
    );
    await page.route("**/api/workouts/layout-workout", (route) =>
      route.fulfill(
        jsonData({
          workout: {
            duration_minutes: 60,
            ended_at: null,
            id: "layout-workout",
            notes: LONG_TEXT,
            performed_at: monthStartNoon,
            sets: [1, 2, 3].map((setIndex) => ({
              created_at: monthStartNoon,
              exercise_id: LAYOUT_EXERCISE_ID,
              id: `layout-set-${setIndex}`,
              is_warmup: false,
              notes: null,
              reps: 5,
              rpe: null,
              set_index: setIndex,
              weight_kg: 100,
            })),
            started_at: null,
          },
        }),
      ),
    );
    await page.unroute("**/api/planned-workouts/current");
    await page.route("**/api/planned-workouts/current", (route) =>
      route.fulfill(jsonData({ plannedWorkout: longPlan() })),
    );
    await page.unroute("**/api/training-memos");
    await page.route("**/api/training-memos", (route) =>
      route.fulfill(
        jsonData({
          items: [
            {
              content: LONG_TEXT,
              createdAt: "2026-08-14T00:00:00.000Z",
              id: "layout-memo",
              isPinned: true,
              title: LONG_MEMO,
              updatedAt: "2026-08-14T00:00:00.000Z",
            },
          ],
        }),
      ),
    );
    await page.route("**/api/assistant/stream-turn**", (route) =>
      route.fulfill({
        body: [
          sse("session", { session_id: "layout-session" }),
          sse("answer_delta", { text: LONG_ANSWER }),
          sse("done", {
            message_id: "layout-message",
            session_id: "layout-session",
          }),
        ].join(""),
        contentType: "text/event-stream",
        status: 200,
      }),
    );

    await page.goto("/");
    await page.getByRole("button", { name: "记录", exact: true }).click();
    const longRow = page.getByRole("button", { name: /边界动作名称.*3 组/ });
    await expect(longRow).toBeVisible();
    expect(await horizontalOverflow(page)).toBe(false);
    await longRow.click();
    await expect(
      page
        .getByRole("dialog", { name: /^训练详情：/ })
        .getByRole("heading", { name: LONG_TEXT, level: 2 }),
    ).toBeVisible();
    expect(await horizontalOverflow(page)).toBe(false);
    await page
      .getByRole("dialog", { name: /^训练详情：/ })
      .getByRole("button", { name: "关闭训练详情" })
      .click();

    await page.getByRole("button", { name: "教练", exact: true }).click();
    await page.getByRole("textbox").last().fill("给我边界回答");
    await page.getByRole("button", { name: "发送", exact: true }).click();
    await expect(page.getByText(LONG_ANSWER)).toBeVisible();
    expect(await horizontalOverflow(page)).toBe(false);

    // In a conversation the coach page has a compact header without the
    // avatar, so 我的 is reached from another tab.
    await page.getByRole("button", { name: "记录", exact: true }).click();
    await page.getByRole("button", { name: "我的", exact: true }).click();
    await expect(page.getByText(LONG_NAME, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "训练备忘录" }).click();
    await expect(page.getByText(LONG_MEMO)).toBeVisible();
    expect(await horizontalOverflow(page)).toBe(false);
    await context.close();
  }
});

async function tabNames(page: Page, count: number): Promise<string[]> {
  await page.locator("body").click({ position: { x: 1, y: 1 } });
  const names: string[] = [];
  for (let index = 0; index < count; index += 1) {
    await page.keyboard.press("Tab");
    names.push(await activeName(page));
  }
  return names;
}

async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let index = 0; index < 40; index += 1) {
    await page.keyboard.press("Tab");
    if (
      await target.evaluateAll((elements) =>
        elements.includes(document.activeElement),
      )
    )
      return;
  }
  throw new Error(`Keyboard focus never reached ${await target.toString()}`);
}

async function activeName(page: Page): Promise<string> {
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    if (!element) return "";
    const labelledBy = element.getAttribute("aria-labelledby");
    const labelled = labelledBy
      ? labelledBy
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? "")
          .join(" ")
      : "";
    const nativeLabels =
      "labels" in element
        ? Array.from((element as HTMLInputElement).labels ?? [])
            .map((label) => label.textContent ?? "")
            .join(" ")
        : "";
    const ariaLabel = element.getAttribute("aria-label") ?? "";
    return (
      ariaLabel ||
      labelled.trim() ||
      nativeLabels.trim() ||
      element.textContent?.trim() ||
      ""
    );
  });
}

function expectOrdered(actual: string[], expected: string[]): void {
  let cursor = -1;
  for (const name of expected) {
    const next = actual.findIndex(
      (entry, index) => index > cursor && entry.includes(name),
    );
    expect(
      next,
      `${name} should follow ${actual[cursor] ?? "start"}; visited: ${actual.join(" | ")}`,
    ).toBeGreaterThan(cursor);
    cursor = next;
  }
}

async function horizontalOverflow(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
}

function longPlan() {
  return {
    id: "99999999-9999-4999-8999-999999999999",
    status: "active",
    startDate: "2026-08-14",
    endDate: "2026-08-20",
    plan: {
      strategy: LONG_TEXT,
      exercises: [
        {
          exercise_name: LONG_TEXT,
          sets: 3,
          rep_min: 8,
          rep_max: 10,
          target_weight_kg: 60,
          basis: LONG_TEXT,
        },
      ],
      notes: [LONG_TEXT],
    },
    sourceMessageId: null,
    createdAt: "2026-08-14T00:00:00.000Z",
    updatedAt: "2026-08-14T00:00:00.000Z",
    adherence: {
      planned_exercise_count: 1,
      trained_exercise_count: 0,
      extra_exercise_count: 0,
      exercise_adherence_ratio: 0,
      set_adherence_ratio: 0,
      exercises: [
        {
          exercise_name: LONG_TEXT,
          planned_sets: 3,
          performed_sets: 0,
          status: "missed",
          set_completion_ratio: 0,
        },
      ],
    },
  };
}

function sse(type: string, payload: Record<string, unknown>): string {
  return `event: ${type}\ndata: ${JSON.stringify({ type, ...payload })}\n\n`;
}
