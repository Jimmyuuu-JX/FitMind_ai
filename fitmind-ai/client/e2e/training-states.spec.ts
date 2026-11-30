import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  installEmptyAuthenticatedApp,
  jsonData,
} from "./support/core-ui-state-mocks";
import {
  LATEST_WORKOUT_ID,
  SQUAT_ID,
  installTrainingApp,
  summary,
} from "./support/training-session-mocks";

/**
 * Loading, failure and empty states on 今天 and the training page
 * (docs/UI_SPEC.md 3.9, 5, 6): a skeleton only after 300ms, failures in plain
 * Chinese with a 再试一次 that asks again, and no server or developer text.
 */

const PLAN_ID = "77777777-7777-4777-8777-777777777777";
const EXPIRED_PLAN_ID = "88888888-8888-4888-8888-888888888888";

/** The open training page. */
function sessionPage(page: Page): Locator {
  return page.getByRole("dialog", { exact: true, name: "训练记录" });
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

/** YYYY-MM-DD `offset` days from today, in the browser's zone. */
function dateKey(offset: number): string {
  const day = new Date();
  day.setDate(day.getDate() + offset);

  return `${day.getFullYear()}-${`${day.getMonth() + 1}`.padStart(2, "0")}-${`${day.getDate()}`.padStart(2, "0")}`;
}

/** This week's plan: two sets of 杠铃深蹲, none done yet. */
function activePlan() {
  return {
    adherence: {
      exercise_adherence_ratio: 0,
      exercises: [
        {
          exercise_name: "杠铃深蹲",
          performed_sets: 0,
          planned_sets: 2,
          set_completion_ratio: 0,
          status: "missed",
        },
      ],
      extra_exercise_count: 0,
      planned_exercise_count: 1,
      set_adherence_ratio: 0,
      trained_exercise_count: 0,
    },
    createdAt: new Date().toISOString(),
    endDate: dateKey(6),
    id: PLAN_ID,
    plan: {
      exercises: [
        {
          basis: "按上次的表现",
          exercise_id: SQUAT_ID,
          exercise_name: "杠铃深蹲",
          rep_max: 6,
          rep_min: 4,
          rest_seconds: 120,
          sets: 2,
          target_weight_kg: 100,
        },
      ],
      notes: [],
      strategy: "maintain",
    },
    sourceMessageId: null,
    startDate: dateKey(0),
    status: "active",
    updatedAt: new Date().toISOString(),
  };
}

function expiredPlan() {
  return {
    adherence: {
      exercise_adherence_ratio: 0,
      exercises: [],
      extra_exercise_count: 0,
      planned_exercise_count: 0,
      set_adherence_ratio: 0,
      trained_exercise_count: 0,
    },
    createdAt: "2025-12-22T08:00:00.000Z",
    endDate: "2025-12-28",
    id: EXPIRED_PLAN_ID,
    plan: { exercises: [], notes: [], strategy: "维持基线" },
    sourceMessageId: null,
    startDate: "2025-12-22",
    status: "active",
    updatedAt: "2025-12-22T08:00:00.000Z",
  };
}

/** A promise the route waits on, and the call that lets it through. */
function gate(): { open: () => void; wait: Promise<void> } {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });

  return { open, wait };
}

test("今天: a list that is back within 300ms never draws the skeleton", async ({
  page,
}) => {
  await installEmptyAuthenticatedApp(page);
  // Records any 今天 skeleton that is ever put on the page, however briefly.
  await page.addInitScript(() => {
    const record = window as unknown as { sawTodaySkeleton: boolean };

    record.sawTodaySkeleton = false;
    new MutationObserver(() => {
      for (const element of document.querySelectorAll(
        '[role="status"][aria-label="正在加载"]',
      )) {
        if (!element.closest('[data-testid="history-view"]')) {
          record.sawTodaySkeleton = true;
        }
      }
    }).observe(document, { childList: true, subtree: true });
  });
  // Timers stand still from the first script on, so the 300ms delay cannot
  // run out however slow the machine is: a skeleton could only show up here
  // by being drawn without waiting.
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1000);

  await page.goto("/");
  await expect(page.getByText("从这里开始")).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { sawTodaySkeleton: boolean }).sawTodaySkeleton,
    ),
  ).toBe(false);
});

test("今天: a slow first load and a slow 再试一次 show the skeleton, never the new-user card", async ({
  page,
}) => {
  await installEmptyAuthenticatedApp(page);
  const gates: Array<() => void> = [];
  let calls = 0;
  await page.route("**/api/workouts?**", async (route) => {
    calls += 1;
    const call = calls;
    const { open, wait } = gate();
    gates.push(open);
    await wait;

    return route.fulfill(
      call === 1
        ? jsonData("Workout list offline", 503)
        : jsonData({ items: [], next_cursor: null }),
    );
  });

  await page.goto("/");
  // 记录 stays mounted (hidden) with the same list, so text checks keep to
  // what is on screen.
  const failure = page.getByText(/可能是网络不太稳/).filter({ visible: true });
  const skeleton = page.getByRole("status", { name: "正在加载" });
  await expect(skeleton).toBeVisible();
  await expect(page.getByText("从这里开始")).toHaveCount(0);
  await expect.poll(() => gates.length).toBe(1);
  gates[0]?.();

  await expect(failure).toBeVisible();
  await expect(skeleton).toHaveCount(0);

  await page.getByRole("button", { exact: true, name: "再试一次" }).click();
  await expect(skeleton).toBeVisible();
  await expect(failure).toHaveCount(0);
  await expect(page.getByText("从这里开始")).toHaveCount(0);
  await expect.poll(() => gates.length).toBe(2);
  gates[1]?.();

  await expect(page.getByText("从这里开始")).toBeVisible();
  await expect(skeleton).toHaveCount(0);
});

test("本周计划: a failed read says so plainly and retries; a failed change still shows the server's reason", async ({
  page,
}) => {
  await installEmptyAuthenticatedApp(page);
  let reads = 0;
  await page.route("**/api/planned-workouts/current", (route) => {
    reads += 1;

    return route.fulfill(
      reads === 1
        ? jsonData("Internal server error.", 500)
        : jsonData({ plannedWorkout: activePlan() }),
    );
  });
  await page.route(`**/api/planned-workouts/${PLAN_ID}`, (route) =>
    route.fulfill(jsonData("Database rejected the plan status update.", 500)),
  );

  await page.goto("/");
  await expect(
    page.getByText("本周计划没加载出来。你的训练记录都还在，再试一次就好。"),
  ).toBeVisible();
  await expect(
    page.getByText(/HTTP|Internal server error/).filter({ visible: true }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "重试加载本周计划" }).click();
  await expect(
    page.getByRole("button", { name: "展开查看本周计划" }),
  ).toBeVisible();
  await expect(
    page.getByText(/没加载出来/).filter({ visible: true }),
  ).toHaveCount(0);
  expect(reads).toBe(2);

  // A change that fails keeps showing the HTTP status and message (4.6.4).
  await page.getByRole("button", { name: "放弃计划" }).first().click();
  await page
    .getByRole("dialog", { name: "放弃这份计划？" })
    .getByRole("button", { name: "放弃计划" })
    .click();
  await expect(
    page
      .getByText(
        "请求失败（HTTP 500）：Database rejected the plan status update.",
      )
      .last(),
  ).toBeVisible();
  await expect(
    page.getByText(/没加载出来/).filter({ visible: true }),
  ).toHaveCount(0);
});

test("本周计划: a refresh that fails after saving a workout keeps the plan and offers 再试一次", async ({
  page,
}) => {
  await installTrainingApp(page, {
    workouts: [summary(LATEST_WORKOUT_ID, 7, ["quads", "lats"])],
  });
  let isPlanDown = false;
  await page.route("**/api/planned-workouts/current", (route) =>
    route.fulfill(
      isPlanDown
        ? jsonData("Internal server error.", 500)
        : jsonData({ plannedWorkout: activePlan() }),
    ),
  );

  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "展开查看本周计划" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "开始训练" }).click();
  const squat = card(page, "杠铃深蹲");
  await expect(squat).toBeVisible();

  isPlanDown = true;
  await squat.getByRole("button", { name: "完成第 1 组" }).click();
  await sessionPage(page)
    .getByRole("button", { exact: true, name: "完成" })
    .click();
  await page
    .getByRole("dialog", { name: "练完总结" })
    .getByRole("button", { exact: true, name: "好" })
    .click();
  await expect(sessionPage(page)).toHaveCount(0);

  const notice = page.getByText(
    "计划的最新进度没加载出来。你的训练记录都还在，再试一次就好。",
  );
  await expect(notice).toBeVisible();
  await expect(
    page.getByText(/HTTP|Internal server error/).filter({ visible: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "展开查看本周计划" }),
  ).toBeVisible();

  isPlanDown = false;
  await page.getByRole("button", { exact: true, name: "再试一次" }).click();
  await expect(notice).toHaveCount(0);
});

test("计划回顾: 归档 reads 归档中… while it is under way, and only that button", async ({
  page,
}) => {
  await installEmptyAuthenticatedApp(page);
  let current: ReturnType<typeof expiredPlan> | null = expiredPlan();
  const archive = gate();
  await page.route("**/api/planned-workouts/current", (route) =>
    route.fulfill(jsonData({ plannedWorkout: current })),
  );
  await page.route(
    `**/api/planned-workouts/${EXPIRED_PLAN_ID}`,
    async (route) => {
      await archive.wait;
      current = null;

      return route.fulfill(
        jsonData({ plannedWorkout: { ...expiredPlan(), status: "completed" } }),
      );
    },
  );

  await page.goto("/");
  await page.getByRole("button", { exact: true, name: "归档" }).click();
  await expect(page.getByRole("button", { name: "归档中…" })).toBeDisabled();
  await expect(
    page.getByRole("button", { exact: true, name: "放弃计划" }),
  ).toBeDisabled();
  await expect(page.getByRole("button", { name: "放弃中…" })).toHaveCount(0);

  archive.open();
  await expect(
    page.getByRole("status").filter({ hasText: "计划已归档" }),
  ).toBeVisible();
  await expect(page.getByText("还没有本周计划。")).toBeVisible();
});

test("按计划练: a failed library says so and 再试一次 lays the plan out, after a skeleton when slow", async ({
  page,
}) => {
  await installTrainingApp(page, {
    workouts: [summary(LATEST_WORKOUT_ID, 7, ["quads", "lats"])],
  });
  // A plan exercise named but not linked to the library has to be looked up
  // there; one with an exercise id lays out without the library.
  const namedOnly = activePlan();
  namedOnly.plan.exercises = namedOnly.plan.exercises.map((exercise) => ({
    ...exercise,
    exercise_id: null,
  }));
  await page.route("**/api/planned-workouts/current", (route) =>
    route.fulfill(jsonData({ plannedWorkout: namedOnly })),
  );
  // Down from the start, so the picker's own list is empty too and cannot
  // stand in for the plan.
  let library: "down" | "slow" = "down";
  const slow = gate();
  await page.route("**/api/exercises**", async (route) => {
    if (library === "down") {
      return route.fulfill(jsonData("library unavailable", 500));
    }

    await slow.wait;
    return route.fallback();
  });

  await page.goto("/");
  await expect(page.getByText("按计划练", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "开始训练" }).click();

  const session = sessionPage(page);
  await expect(
    session.getByText(
      "计划里的动作没加载出来。你的计划和训练记录都还在，再试一次就好。",
    ),
  ).toBeVisible();
  // Not mistaken for exercises missing from the library.
  await expect(session.getByText(/没在动作库里找到/)).toHaveCount(0);
  await expect(session.getByText(/unavailable/)).toHaveCount(0);
  await expect(
    session.locator('[id^="training-session-exercise-"]'),
  ).toHaveCount(0);

  library = "slow";
  await session.getByRole("button", { exact: true, name: "再试一次" }).click();
  const skeleton = session.getByRole("status", { name: "正在加载计划" });
  await expect(skeleton).toBeVisible();
  await expect(session.getByText(/没加载出来/)).toHaveCount(0);

  slow.open();
  await expect(card(page, "杠铃深蹲")).toBeVisible();
  await expect(skeleton).toHaveCount(0);
  await expect(session.getByText(/没在动作库里找到/)).toHaveCount(0);
});

test("动作库: a failed load says so in plain words and 再试一次 brings the list; detail and empty search do too", async ({
  page,
}) => {
  await installTrainingApp(page);
  let isLibraryDown = true;
  let isHistoryDown = true;
  await page.route("**/api/exercises**", (route) =>
    isLibraryDown
      ? route.fulfill(
          jsonData("Exercise search is unavailable right now.", 500),
        )
      : route.fallback(),
  );
  await page.route("**/api/training/exercise-progress?**", (route) =>
    isHistoryDown
      ? route.fulfill(jsonData("history unavailable", 500))
      : route.fallback(),
  );

  await startBlankSession(page);
  await sessionPage(page)
    .getByRole("button", { exact: true, name: "加动作" })
    .click();
  const library = page.getByRole("dialog", { name: "添加动作" });

  await expect(
    library.getByText("动作库没加载出来。你的训练记录都还在，再试一次就好。"),
  ).toBeVisible();
  await expect(library.getByText(/unavailable|服务|稍后重试/)).toHaveCount(0);

  isLibraryDown = false;
  await library.getByRole("button", { exact: true, name: "再试一次" }).click();
  await expect(
    library.getByRole("button", { exact: true, name: "杠铃卧推" }),
  ).toBeVisible();
  await expect(library.getByText(/没加载出来/)).toHaveCount(0);

  // The detail's last 30 days fail on their own and come back on 再试一次.
  await library.getByRole("button", { name: "查看杠铃卧推详情" }).click();
  const detail = page.getByRole("dialog", { name: "杠铃卧推" });
  await expect(
    detail.getByText(
      "这个动作的最近记录没加载出来。你的训练记录都还在，再试一次就好。",
    ),
  ).toBeVisible();
  await expect(detail.getByText(/history unavailable/)).toHaveCount(0);
  await expect(detail.getByText("最近 30 天还没有记录")).toHaveCount(0);

  isHistoryDown = false;
  await detail.getByRole("button", { exact: true, name: "再试一次" }).click();
  await expect(detail.getByText("最近 30 天还没有记录")).toBeVisible();
  await expect(detail.getByText(/没加载出来/)).toHaveCount(0);
  await detail.getByRole("button", { exact: true, name: "关闭" }).click();
  await expect(detail).toHaveCount(0);

  // A search with no match offers the way back.
  const search = library.getByRole("textbox", { name: "搜索动作名称" });
  await search.fill("不存在的动作");
  await expect(library.getByText("没有找到动作")).toBeVisible();
  await library.getByRole("button", { name: "清空搜索" }).click();
  await expect(search).toHaveValue("");
  await expect(
    library.getByRole("button", { exact: true, name: "杠铃卧推" }),
  ).toBeVisible();
});

test("看历史: no calculation rules, 总重量 not 总容量, and a failure offers 再试一次", async ({
  page,
}) => {
  await installTrainingApp(page, {
    workouts: [summary(LATEST_WORKOUT_ID, 7, ["quads", "lats"])],
  });
  let isProgressDown = false;
  await page.route("**/api/training/exercise-progress?**", (route) =>
    isProgressDown
      ? route.fulfill(jsonData("history unavailable", 500))
      : route.fallback(),
  );

  await startBlankSession(page);
  await sessionPage(page)
    .getByRole("button", { exact: true, name: "加动作" })
    .click();
  const library = page.getByRole("dialog", { name: "添加动作" });
  await library.getByRole("textbox", { name: "搜索动作名称" }).fill("杠铃深蹲");
  await library.getByRole("button", { exact: true, name: "杠铃深蹲" }).click();
  const squat = card(page, "杠铃深蹲");
  await expect(squat).toBeVisible();

  isProgressDown = true;
  await squat.getByRole("button", { name: "杠铃深蹲的操作" }).click();
  await page
    .getByRole("dialog", { name: "杠铃深蹲" })
    .getByRole("button", { name: "看历史" })
    .click();

  // The menu shares the exercise's name while it slides away.
  const sheet = page
    .getByRole("dialog", { name: "杠铃深蹲" })
    .filter({ hasText: "没加载出来" });
  await expect(
    sheet.getByText("动作进展没加载出来。你的训练记录都还在，再试一次就好。"),
  ).toBeVisible();
  await expect(sheet.getByText(/切换范围|history unavailable/)).toHaveCount(0);

  isProgressDown = false;
  await sheet.getByRole("button", { exact: true, name: "再试一次" }).click();
  const loaded = page
    .getByRole("dialog", { name: "杠铃深蹲" })
    .filter({ hasText: "最近记录" });
  await expect(loaded.locator("[data-workout-id]")).toHaveCount(2);
  await expect(loaded.getByText(/总重量/)).toBeVisible();
  await expect(loaded.getByText(/总容量|计算规则|证据/)).toHaveCount(0);
  await expect(loaded.getByText(/没加载出来/)).toHaveCount(0);
});

test("打字记录: a failed recognition says why in Chinese and keeps the text", async ({
  page,
}) => {
  await installEmptyAuthenticatedApp(page);
  let failure: "offline" | "server" = "offline";
  await page.route("**/api/training/workout-intake/parse", (route) =>
    failure === "offline"
      ? route.abort("internetdisconnected")
      : route.fulfill(jsonData("Internal server error.", 500)),
  );
  const typed = "杠铃卧推 80 公斤 5 组 每组 8 次";

  await page.goto("/");
  await page.getByRole("button", { name: "打字记录" }).click();
  const sheet = page.getByRole("dialog", { name: "文本录入训练" });
  const input = sheet.getByRole("textbox", { name: "训练描述" });
  await input.fill(typed);

  await sheet.getByRole("button", { name: "生成训练记录" }).click();
  await expect(
    sheet.getByText(
      "网络不太稳，这次没识别出来。你写的内容都还在，再点一次「生成训练记录」就好。",
    ),
  ).toBeVisible();
  await expect(sheet).not.toContainText(/[A-Za-z]{3,}/);
  await expect(input).toHaveValue(typed);

  failure = "server";
  await sheet.getByRole("button", { name: "生成训练记录" }).click();
  await expect(
    sheet.getByText(
      "这次没识别出来。你写的内容都还在，再点一次「生成训练记录」就好。",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(sheet).not.toContainText(/[A-Za-z]{3,}|HTTP|500/);
  await expect(input).toHaveValue(typed);
});
