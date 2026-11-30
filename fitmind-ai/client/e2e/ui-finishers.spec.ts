import { expect, test } from "@playwright/test";

import { installEmptyAuthenticatedApp } from "./support/core-ui-state-mocks";
import { installApiMocks, MOCK_USER } from "./support/mock-api";

function jsonRoute(body: unknown) {
  return {
    body: JSON.stringify({ ok: true, data: body }),
    contentType: "application/json",
    status: 200,
  };
}

/** Newest first: `count` workouts on consecutive days of one month, counting down from `firstDay`. */
function buildWorkouts(
  prefix: string,
  count: number,
  month: number,
  firstDay: number,
) {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}-${index}`,
    performed_at: new Date(2026, month - 1, firstDay - index, 12).toISOString(),
    started_at: null,
    ended_at: null,
    duration_minutes: 52,
    notes: null,
    sets_count: 12,
    muscle_groups: ["chest"],
    total_volume: 3000,
  }));
}

test("login submit reads 登录中… while the request runs, then checks off", async ({
  page,
}) => {
  await installApiMocks(page, { authenticated: false });

  // Hold the response open so the in-flight state is observable.
  await page.route("**/api/auth/login", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 900));
    await route.fulfill(
      jsonRoute({
        user: MOCK_USER,
        token: "e2e-token",
        pending_consents: [],
      }) as never,
    );
  });

  await page.goto("/");
  await page.getByPlaceholder("you@example.com").fill("demo@fitmind.ai");
  await page.getByPlaceholder("至少 8 位").fill("password123");

  const submit = page.locator("form button[type=submit]");
  expect((await submit.boundingBox())?.width ?? 0).toBeGreaterThan(200);

  await submit.click();

  // docs/UI_SPEC.md 3.1, 5: in flight the button is disabled and its text
  // changes; it keeps its width and nothing spins.
  await expect(submit).toHaveText("登录中…");
  await expect(submit).toBeDisabled();
  expect((await submit.boundingBox())?.width ?? 0).toBeGreaterThan(200);
  await expect(submit.locator("svg")).toHaveCount(0);

  // On success the same full-width button draws its check for the dwell.
  const checked = page.getByRole("button", { name: "已登录" });
  await expect(checked).toBeVisible();
  expect((await checked.boundingBox())?.width ?? 0).toBeGreaterThan(200);

  // The app still takes over once the success dwell ends.
  await expect(
    page.getByRole("button", { name: "我的", exact: true }),
  ).toBeVisible({
    timeout: 5_000,
  });
});

test("theme follows the system color scheme live", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await installApiMocks(page, { authenticated: true });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "我的", exact: true }),
  ).toBeVisible();

  const themeOf = () =>
    page.evaluate(() => document.documentElement.dataset.theme);
  await expect.poll(themeOf).toBe("dark");

  // No reload: the open page follows the system switch.
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(themeOf).toBe("light");
});

test("toast confirms feedback sent from 我的 and clears itself", async ({
  page,
}) => {
  await installApiMocks(page, { authenticated: true });
  const sourceRoutes: unknown[] = [];
  await page.route("**/api/feedback", async (route) => {
    sourceRoutes.push(route.request().postDataJSON()?.sourceRoute);
    await route.fulfill(
      jsonRoute({
        feedback: {
          createdAt: "2026-07-20T08:00:00.000Z",
          id: "feedback-1",
          message: null,
          rating: 5,
          sourceRoute: "/history",
        },
      }),
    );
  });
  await page.goto("/");

  await page.getByRole("button", { name: "记录", exact: true }).click();
  await page.getByRole("button", { name: "我的", exact: true }).click();
  await page.getByRole("button", { name: "意见反馈" }).click();
  await page.getByRole("button", { name: "5 星" }).click();
  await page.getByRole("button", { name: "提交反馈" }).click();

  const toast = page
    .getByRole("status")
    .filter({ hasText: "感谢反馈，我会用它继续改进 FitMind。" });
  await expect(toast).toBeVisible();
  // Feedback from 我的 is attributed to the tab it was opened from.
  expect(sourceRoutes).toEqual(["/history"]);

  // Design: the toast clears itself after 2.2s.
  await expect(toast).toHaveCount(0, { timeout: 4_000 });
});

test("the avatar opens 我的 and 返回 goes back to the tab it came from", async ({
  page,
}) => {
  await installApiMocks(page, { authenticated: true });
  await page.goto("/");

  const nav = page.getByRole("navigation", { name: "主导航" });
  await nav.getByRole("button", { name: "进展", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "进展", level: 1 }),
  ).toBeVisible();

  await page.getByRole("button", { name: "我的", exact: true }).click();
  await expect(page.getByText("退出登录")).toBeVisible();
  // 我的 is not a tab, so no tab is marked current.
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(0);

  await page.getByRole("button", { name: "返回", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "进展", level: 1 }),
  ).toBeVisible();
  await expect(
    nav.getByRole("button", { name: "进展", exact: true }),
  ).toHaveAttribute("aria-current", "page");
});

test("plan abandon on 今天 asks first, then reports the settled outcome without a false success", async ({
  page,
}) => {
  // 今天 needs the training list too; the plan routes below take over.
  await installEmptyAuthenticatedApp(page);

  const currentPlan = {
    id: "22222222-2222-4222-8222-222222222222",
    status: "active",
    startDate: "2026-07-20",
    endDate: "2026-07-26",
    plan: {
      strategy: "维持基线",
      exercises: [],
      notes: [],
    },
    sourceMessageId: null,
    createdAt: "2026-07-20T08:00:00.000Z",
    updatedAt: "2026-07-20T08:00:00.000Z",
    adherence: {
      planned_exercise_count: 0,
      trained_exercise_count: 0,
      extra_exercise_count: 0,
      exercise_adherence_ratio: 0,
      set_adherence_ratio: 0,
      exercises: [],
    },
  };
  let activePlan: typeof currentPlan | null = currentPlan;
  let patchCount = 0;

  await page.route("**/api/planned-workouts/current", (route) =>
    route.fulfill(jsonRoute({ plannedWorkout: activePlan })),
  );
  await page.route(
    "**/api/planned-workouts/22222222-2222-4222-8222-222222222222",
    async (route) => {
      patchCount += 1;

      if (patchCount === 1) {
        return route.fulfill({
          body: JSON.stringify({
            ok: false,
            error: {
              code: "INTERNAL_ERROR",
              message: "Database rejected the plan status update.",
            },
          }),
          contentType: "application/json",
          status: 500,
        });
      }

      activePlan = null;
      return route.fulfill(
        jsonRoute({
          plannedWorkout: { ...currentPlan, status: "abandoned" },
        }),
      );
    },
  );

  await page.goto("/");

  // The plan's own button; the confirmation repeats the label.
  const abandon = page.getByRole("button", { name: "放弃计划" }).first();
  const toggle = page.getByRole("button", { name: "展开" });
  const confirm = page.getByRole("dialog", { name: "放弃这份计划？" });
  await expect(abandon).toBeVisible();

  // Nothing is sent until the second step, and 取消 sends nothing.
  await abandon.click();
  await expect(confirm).toBeVisible();
  expect(patchCount).toBe(0);
  await confirm.getByRole("button", { name: "取消" }).click();
  await expect(confirm).toHaveCount(0);
  expect(patchCount).toBe(0);

  await abandon.click();
  await confirm.getByRole("button", { name: "放弃计划" }).click();

  await expect(page.getByRole("status")).toHaveText(
    "放弃计划失败，请查看卡片中的错误信息。",
  );
  await expect(page.getByText("计划已放弃")).toHaveCount(0);
  await expect(
    page
      .getByText(
        "请求失败（HTTP 500）：Database rejected the plan status update.",
      )
      .last(),
  ).toBeVisible();
  await expect(confirm).toHaveCount(0);
  await expect(abandon).toBeEnabled();
  await expect(toggle).toBeEnabled();

  await abandon.click();
  await confirm.getByRole("button", { name: "放弃计划" }).click();

  await expect(page.getByRole("status")).toHaveText("计划已放弃");
  await expect(page.getByRole("status")).toHaveCount(1);
  await expect(page.getByText("还没有本周计划。")).toBeVisible();
  expect(patchCount).toBe(2);
  await page.close();
});

test("expired plan reads as expired and archives as completed", async ({
  page,
}) => {
  // 今天 needs the training list too; the plan routes below take over.
  await installEmptyAuthenticatedApp(page);

  const expiredPlan = {
    id: "33333333-3333-4333-8333-333333333333",
    status: "active",
    startDate: "2025-12-22",
    endDate: "2025-12-28",
    plan: {
      strategy: "维持基线",
      exercises: [],
      notes: [],
    },
    sourceMessageId: null,
    createdAt: "2025-12-22T08:00:00.000Z",
    updatedAt: "2025-12-22T08:00:00.000Z",
    adherence: {
      planned_exercise_count: 1,
      trained_exercise_count: 1,
      extra_exercise_count: 0,
      exercise_adherence_ratio: 1,
      set_adherence_ratio: 0.75,
      exercises: [],
    },
  };
  let activePlan: typeof expiredPlan | null = expiredPlan;
  let patchedStatus: string | null = null;

  await page.route("**/api/planned-workouts/current", (route) =>
    route.fulfill(jsonRoute({ plannedWorkout: activePlan })),
  );
  await page.route(
    "**/api/planned-workouts/33333333-3333-4333-8333-333333333333",
    async (route) => {
      const body: unknown = route.request().postDataJSON();
      patchedStatus =
        typeof body === "object" &&
        body !== null &&
        "status" in body &&
        typeof body.status === "string"
          ? body.status
          : null;
      activePlan = null;

      return route.fulfill(
        jsonRoute({ plannedWorkout: { ...expiredPlan, status: "completed" } }),
      );
    },
  );

  await page.goto("/");

  await expect(page.getByRole("heading", { name: "计划回顾" })).toBeVisible();
  await expect(page.getByText("已过期", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "本周计划" })).toHaveCount(0);
  await expect(
    page.getByText("12月22日 ~ 12月28日 · 已练 1/1 个动作 · 组数完成 75%"),
  ).toBeVisible();

  await page.getByRole("button", { name: "归档", exact: true }).click();

  await expect(page.getByRole("status")).toHaveText("计划已归档");
  await expect(page.getByText("还没有本周计划。")).toBeVisible();
  expect(patchedStatus).toBe("completed");
});

test("archive failure keeps the expired card and surfaces the server error", async ({
  page,
}) => {
  // 今天 needs the training list too; the plan routes below take over.
  await installEmptyAuthenticatedApp(page);

  const expiredPlan = {
    id: "44444444-4444-4444-8444-444444444444",
    status: "active",
    startDate: "2025-12-22",
    endDate: "2025-12-28",
    plan: { strategy: "维持基线", exercises: [], notes: [] },
    sourceMessageId: null,
    createdAt: "2025-12-22T08:00:00.000Z",
    updatedAt: "2025-12-22T08:00:00.000Z",
    adherence: {
      planned_exercise_count: 0,
      trained_exercise_count: 0,
      extra_exercise_count: 0,
      exercise_adherence_ratio: 0,
      set_adherence_ratio: 0,
      exercises: [],
    },
  };

  await page.route("**/api/planned-workouts/current", (route) =>
    route.fulfill(jsonRoute({ plannedWorkout: expiredPlan })),
  );
  await page.route(
    "**/api/planned-workouts/44444444-4444-4444-8444-444444444444",
    (route) =>
      route.fulfill({
        body: JSON.stringify({
          ok: false,
          error: {
            code: "INTERNAL_ERROR",
            message: "Archive update failed.",
          },
        }),
        contentType: "application/json",
        status: 500,
      }),
  );

  await page.goto("/");
  await page.getByRole("button", { name: "归档", exact: true }).click();

  await expect(page.getByRole("status")).toHaveText(
    "归档失败，请查看卡片中的错误信息。",
  );
  await expect(page.getByText("计划已归档")).toHaveCount(0);
  await expect(
    page.getByText("请求失败（HTTP 500）：Archive update failed.").last(),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "计划回顾" })).toBeVisible();
});

test("archive does not toast success when the follow-up refresh fails", async ({
  page,
}) => {
  // 今天 needs the training list too; the plan routes below take over.
  await installEmptyAuthenticatedApp(page);

  const expiredPlan = {
    id: "55555555-5555-4555-8555-555555555555",
    status: "active",
    startDate: "2025-12-22",
    endDate: "2025-12-28",
    plan: { strategy: "维持基线", exercises: [], notes: [] },
    sourceMessageId: null,
    createdAt: "2025-12-22T08:00:00.000Z",
    updatedAt: "2025-12-22T08:00:00.000Z",
    adherence: {
      planned_exercise_count: 0,
      trained_exercise_count: 0,
      extra_exercise_count: 0,
      exercise_adherence_ratio: 0,
      set_adherence_ratio: 0,
      exercises: [],
    },
  };
  let currentRequestCount = 0;

  await page.route("**/api/planned-workouts/current", (route) => {
    currentRequestCount += 1;

    if (currentRequestCount === 1) {
      return route.fulfill(jsonRoute({ plannedWorkout: expiredPlan }));
    }

    return route.fulfill({
      body: JSON.stringify({
        ok: false,
        error: { code: "INTERNAL_ERROR", message: "Refresh failed." },
      }),
      contentType: "application/json",
      status: 500,
    });
  });
  await page.route(
    "**/api/planned-workouts/55555555-5555-4555-8555-555555555555",
    (route) =>
      route.fulfill(
        jsonRoute({ plannedWorkout: { ...expiredPlan, status: "completed" } }),
      ),
  );

  await page.goto("/");
  await page.getByRole("button", { name: "归档", exact: true }).click();

  await expect(page.getByRole("status")).toHaveText(
    "归档失败，请查看卡片中的错误信息。",
  );
  await expect(page.getByText("计划已归档")).toHaveCount(0);
  await expect(
    page.getByText("请求失败（HTTP 500）：Refresh failed.").last(),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "计划回顾" })).toBeVisible();
});

test("the calendar pulls the next server cursor page by itself when an older month is opened", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(2026, 10, 28, 12, 0));
  await installApiMocks(page, { authenticated: true });

  const requestedCursors: (string | null)[] = [];

  await page.route("**/api/workouts?**", (route) => {
    const cursor = new URL(route.request().url()).searchParams.get("cursor");

    requestedCursors.push(cursor);

    if (cursor === null) {
      return route.fulfill(
        jsonRoute({
          items: buildWorkouts("page1", 8, 11, 4),
          next_cursor: "cursor-page-2",
        }),
      );
    }

    return route.fulfill(
      jsonRoute({
        items: buildWorkouts("page2", 4, 10, 20),
        next_cursor: null,
      }),
    );
  });

  await page.goto("/");
  await page.getByRole("button", { name: "记录", exact: true }).click();

  const history = page.getByTestId("history-view");
  const summary = history.getByTestId("workout-calendar-month-summary");

  // The first page runs from 11-04 back to 10-28, past the start of November,
  // so the current month is known to be complete: nothing else is fetched.
  await expect(summary).toHaveText(/^本月 4 次/);
  expect(requestedCursors).toEqual([null]);

  // October starts before the oldest loaded workout, so the calendar asks
  // for the next cursor itself, with no 加载更早的记录 button involved.
  await history.getByRole("button", { name: "上个月" }).click();
  // 4 workouts from page 1 (10-28..10-31) plus 4 from page 2.
  await expect(summary).toHaveText(/^本月 8 次/);
  await expect(
    history.getByRole("button", { name: /12 组.*10月20日/ }),
  ).toBeVisible();
  await expect(
    history.getByRole("button", { name: "加载更早的记录" }),
  ).toHaveCount(0);

  // Regression guard: the month must come from the server's next cursor, not
  // from records that were already in memory.
  expect(requestedCursors).toEqual([null, "cursor-page-2"]);
});
