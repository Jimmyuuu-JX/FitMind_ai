import { expect, test, type Page, type Request } from "@playwright/test";

import type { TrainingMemoDto } from "../../shared/src/personal-tools";
import { fulfillStream, turn } from "./support/coach-mocks";
import {
  installEmptyAuthenticatedApp,
  jsonData,
} from "./support/core-ui-state-mocks";
import { installApiMocks } from "./support/mock-api";

/**
 * Loading, failure and in-flight states on 教练 and 我的 (docs/UI_SPEC.md 3.9,
 * 4.6, 4.7 and 5): a read that has not come back never passes for data, a
 * failed one says the data is safe and offers 再试一次, and a write in flight
 * is visibly busy and cannot be sent twice.
 */

const STORED_PROFILE = {
  availableEquipment: ["barbell", "dumbbell"],
  goal: "strength",
  injuryConstraints: [],
  weeklyDays: 5,
};

/** This week's report, as the digest endpoint sends it. */
const WEEKLY_DIGEST = {
  created_at: "2026-11-24T00:00:00.000Z",
  dismissed_at: null,
  generated_at: "2026-11-24T00:00:00.000Z",
  id: "digest-1",
  iso_week: 47,
  iso_year: 2026,
  report_snapshot: {},
  status: "ready",
  summary: "练了 3 次，卧推又涨了 2.5 公斤。",
  title: "这周练得很稳",
  updated_at: "2026-11-24T00:00:00.000Z",
  week_end_date: "2026-11-23",
  week_start_date: "2026-11-17",
};

/** A gate a route handler waits on until the test opens it. */
function gate(): { open: () => void; wait: Promise<void> } {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, wait };
}

/** YYYY-MM of the month `delta` months from now, in the browser's zone. */
function monthKey(delta: number): string {
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth() + delta, 1);
  return `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, "0")}`;
}

function bodyOf(request: Request): Record<string, unknown> {
  return request.postDataJSON() as Record<string, unknown>;
}

async function openProfile(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "我的", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "身体", level: 2 }),
  ).toBeVisible();
}

async function openCoach(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "教练", exact: true }).click();
}

test.describe("训练档案 sheet", () => {
  test("until the profile is read there is no form to save; a failed read offers 再试一次 and writes nothing", async ({
    page,
  }) => {
    const mocks = await installApiMocks(page, {
      athleteProfile: STORED_PROFILE,
      authenticated: true,
      healthConsentOnFile: true,
      pendingConsents: [],
    });
    let failSheetReads = false;
    let sheetReads = 0;
    const held = gate();
    await page.route("**/api/athlete-profile", async (route) => {
      if (route.request().method() !== "GET" || !failSheetReads) {
        return route.fallback();
      }
      sheetReads += 1;
      if (sheetReads === 1) {
        await held.wait;
      }
      return route.fulfill(jsonData("Profile offline", 500));
    });

    await openProfile(page);
    const profileRow = page.getByRole("button", { name: /^训练档案/ });
    // 我的 has read the stored profile for its row before the sheet opens.
    await expect(profileRow).toContainText("力量 · 每周 5 练");

    failSheetReads = true;
    await profileRow.click();
    const sheet = page.getByRole("dialog", { name: "训练档案" });
    const save = sheet.getByRole("button", { name: "保存档案" });

    // Loading: a skeleton, no fields holding defaults, and nothing to save.
    await expect(
      sheet.getByRole("status", { name: "正在加载训练档案" }),
    ).toBeVisible();
    await expect(save).toBeDisabled();
    await expect(sheet.getByRole("radio")).toHaveCount(0);
    await expect(
      sheet.getByPlaceholder("用逗号分隔，如：膝盖, 肩"),
    ).toHaveCount(0);

    // Failure: plain words, the data is safe, and no 保存档案 at all.
    held.open();
    await expect(
      sheet.getByText("训练档案没加载出来。你保存的档案都还在，再试一次就好。"),
    ).toBeVisible();
    await expect(save).toHaveCount(0);
    await expect(sheet.getByRole("radio")).toHaveCount(0);
    await expect(sheet.getByText(/Profile offline|500/)).toHaveCount(0);
    expect(mocks.getProfilePutBodies()).toHaveLength(0);

    // 再试一次 reads again and shows what the server holds, not the defaults.
    failSheetReads = false;
    await sheet.getByRole("button", { name: "再试一次" }).click();
    await expect(sheet.getByRole("radio", { name: "力量" })).toBeChecked();
    await expect(sheet.getByRole("radio", { name: "增肌" })).not.toBeChecked();
    await expect(sheet.getByRole("radio", { name: "每周 5 天" })).toBeChecked();
    await expect(sheet.getByRole("button", { name: "哑铃" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(save).toBeEnabled();
    expect(sheetReads).toBe(1);
    expect(mocks.getProfilePutBodies()).toHaveLength(0);
  });

  test("an account with no saved profile still gets the default form and can save it", async ({
    page,
  }) => {
    const mocks = await installApiMocks(page, {
      athleteProfile: null,
      authenticated: true,
      healthConsentOnFile: false,
      pendingConsents: [],
    });

    await openProfile(page);
    await page.getByRole("button", { name: /^训练档案/ }).click();
    const sheet = page.getByRole("dialog", { name: "训练档案" });

    await expect(sheet.getByRole("radio", { name: "增肌" })).toBeChecked();
    await expect(sheet.getByRole("radio", { name: "每周 3 天" })).toBeChecked();
    await expect(
      sheet.getByPlaceholder("用逗号分隔，如：膝盖, 肩"),
    ).toHaveValue("");
    await sheet.getByRole("button", { name: "保存档案" }).click();

    await expect(
      page.getByRole("status").filter({ hasText: "训练档案已保存" }),
    ).toBeVisible();
    expect(mocks.getProfilePutBodies()).toHaveLength(1);
    expect(mocks.getProfilePutBodies()[0]).toMatchObject({
      availableEquipment: [],
      goal: "hypertrophy",
      injuryConstraints: [],
      weeklyDays: 3,
    });
  });
});

test("训练档案 stays open while saving: 取消, Escape and the scrim do nothing until the save settles", async ({
  page,
}) => {
  await installApiMocks(page, {
    athleteProfile: STORED_PROFILE,
    authenticated: true,
    healthConsentOnFile: false,
    pendingConsents: [],
  });
  const save = gate();
  await page.route("**/api/athlete-profile", async (route) => {
    if (route.request().method() !== "PUT") {
      return route.fallback();
    }

    await save.wait;
    return route.fulfill(jsonData("profile unavailable", 500));
  });

  await openProfile(page);
  await page.getByRole("button", { name: /^训练档案/ }).click();
  const sheet = page.getByRole("dialog", { name: "训练档案" });
  await expect(sheet.getByRole("radio", { name: "力量" })).toBeChecked();

  await sheet.getByRole("button", { name: "保存档案" }).click();
  await expect(sheet.getByRole("button", { name: "保存中…" })).toBeDisabled();
  await expect(sheet.getByRole("button", { name: "取消" })).toBeDisabled();
  await page.keyboard.press("Escape");
  // The scrim is the strip above the sheet.
  await page.mouse.click(10, 10);
  // Longer than the sheet's 220ms exit, so a close would have finished.
  await page.waitForTimeout(400);
  await expect(sheet).toBeVisible();

  // The failure lands where it was asked for, and the sheet can close again.
  save.open();
  await expect(sheet.getByText("保存失败，请稍后再试。")).toBeVisible();
  await sheet.getByRole("button", { name: "取消" }).click();
  await expect(sheet).toBeHidden();
});

test.describe("教练", () => {
  test("排下周计划 shows the waiting dots while the profile is read, and a second tap sends nothing", async ({
    page,
  }) => {
    await installEmptyAuthenticatedApp(page, {
      athleteProfile: STORED_PROFILE,
    });
    let profileReads = 0;
    let held = gate();
    await page.route("**/api/athlete-profile", async (route) => {
      if (route.request().method() === "GET") {
        profileReads += 1;
        await held.wait;
      }
      return route.fallback();
    });
    const requests: Record<string, unknown>[] = [];
    await page.route("**/api/assistant/stream-turn**", (route) => {
      requests.push(bodyOf(route.request()));
      return fulfillStream(
        route,
        turn(`排好了第 ${requests.length} 份。`, {
          intent: "next_week_plan",
          messageId: `p${requests.length}`,
        }),
      );
    });

    await openCoach(page);
    const suggestions = page.getByRole("group", { name: "建议问题" });
    const planRow = suggestions.getByRole("button", {
      name: "帮我排一下下周计划",
    });
    await planRow.click();

    // The tap took: the coach's waiting dots, and the questions are disabled.
    await expect(page.getByText("正在看你的训练档案")).toBeVisible();
    await expect(planRow).toBeDisabled();
    await expect(
      suggestions.getByRole("button", { name: "今天练什么" }),
    ).toBeDisabled();
    await planRow.click({ force: true });
    await suggestions
      .getByRole("button", { name: "今天练什么" })
      .click({ force: true });
    expect(profileReads).toBe(1);
    expect(requests).toHaveLength(0);

    held.open();
    await expect(page.getByText("排好了第 1 份。")).toBeVisible();
    await expect(page.getByText("正在看你的训练档案")).toHaveCount(0);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      message: "帮我排一下下周计划",
      mode: "next_week_plan",
    });
    expect(profileReads).toBe(1);

    // Typed in the middle of a conversation: the dots sit at the end of it.
    held = gate();
    await page
      .getByRole("textbox", { name: "想问教练什么" })
      .fill("帮我做一个下周训练计划");
    await page.getByRole("button", { name: "发送", exact: true }).click();
    await expect(page.getByText("正在看你的训练档案")).toBeVisible();
    expect(requests).toHaveLength(1);
    held.open();
    await expect(page.getByText("排好了第 2 份。")).toBeVisible();
    await expect(page.getByText("正在看你的训练档案")).toHaveCount(0);
    expect(requests).toHaveLength(2);
    expect(requests[1]).toMatchObject({
      message: "帮我做一个下周训练计划",
      mode: "next_week_plan",
    });
  });

  test("closing the weekly report fails: the card stays and a toast says so", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await installEmptyAuthenticatedApp(page);
    await page.route("**/api/training/weekly-report-digest", (route) =>
      route.fulfill(jsonData({ digest: WEEKLY_DIGEST })),
    );
    let dismissCalls = 0;
    await page.route("**/api/training/weekly-report-digests/*", (route) => {
      dismissCalls += 1;
      return route.fulfill(jsonData("Dismiss offline", 500));
    });

    await openCoach(page);
    await expect(page.getByText(WEEKLY_DIGEST.summary)).toBeVisible();
    const close = page.getByRole("button", { name: "关闭本周周报" });
    await close.click();

    await expect(
      page.getByRole("status").filter({ hasText: "没关掉，稍后再试" }),
    ).toBeVisible();
    await expect(page.getByText(WEEKLY_DIGEST.summary)).toBeVisible();
    await expect(page.getByText("想问什么都可以")).toHaveCount(0);
    await expect(close).toBeEnabled();
    expect(dismissCalls).toBe(1);
    // The failure is handled, not left as an unhandled rejection.
    expect(
      pageErrors.filter((message) => message.includes("Dismiss offline")),
    ).toEqual([]);
  });
});

test.describe("我的 sub-pages", () => {
  test("经期记录: a month still loading or failed shows none of the previous month's days", async ({
    page,
  }) => {
    await installApiMocks(page, {
      athleteProfile: null,
      authenticated: true,
      healthConsentOnFile: true,
      pendingConsents: [],
    });
    const thisMonth = monthKey(0);
    const nextMonth = monthKey(1);
    const marked: Record<string, string[]> = {
      [thisMonth]: [`${thisMonth}-03`, `${thisMonth}-04`],
      [nextMonth]: [`${nextMonth}-10`],
    };
    let nextMonthReads = 0;
    let watchNextMonth = false;
    const held = gate();
    await page.route("**/api/menstrual-records?**", async (route) => {
      const month = new URL(route.request().url()).searchParams.get("month");
      if (watchNextMonth && month === nextMonth) {
        nextMonthReads += 1;
        if (nextMonthReads === 1) {
          await held.wait;
          return route.fulfill(jsonData("Records offline", 503));
        }
      }
      return route.fulfill(
        jsonData({
          dates: marked[month ?? ""] ?? [],
          healthConsentOnFile: true,
          showInHistory: false,
          withdrawableHealthConsent: true,
        }),
      );
    });

    await openProfile(page);
    await page.getByRole("button", { name: /^经期记录/ }).click();
    const thisMonthRange = `${thisMonth.slice(5)}-03 – ${thisMonth.slice(5)}-04，共 2 天`;
    await expect(page.getByText(thisMonthRange)).toBeVisible();

    watchNextMonth = true;
    await page.getByRole("button", { name: "下个月" }).click();

    // Loading the next month: its own state, not this month's days.
    await expect(page.getByText("正在加载…", { exact: true })).toBeVisible();
    await expect(page.getByText(/共 2 天/)).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "10 日", exact: true }),
    ).toBeDisabled();

    // Failed: the error and its retry, still nothing from the month before.
    held.open();
    await expect(
      page.getByText("经期记录没加载出来。你标记的日期都还在，再试一次就好。"),
    ).toBeVisible();
    await expect(page.getByText("记录加载失败", { exact: true })).toBeVisible();
    await expect(page.getByText(/共 2 天/)).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "10 日", exact: true }),
    ).toBeDisabled();

    await page.getByRole("button", { name: "再试一次" }).click();
    await expect(
      page.getByText(`${nextMonth.slice(5)}-10，共 1 天`),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "10 日，经期", exact: true }),
    ).toBeEnabled();
    expect(nextMonthReads).toBe(2);

    await page.getByRole("button", { name: "上个月" }).click();
    await expect(page.getByText(thisMonthRange)).toBeVisible();
    await expect(page.getByText(/共 1 天/)).toHaveCount(0);
  });

  test("训练备忘录: 置顶 is disabled and says 置顶中… until its request comes back", async ({
    page,
  }) => {
    await installApiMocks(page, {
      athleteProfile: null,
      authenticated: true,
      pendingConsents: [],
    });
    const memo: TrainingMemoDto = {
      content: "卧推下放再慢一点",
      createdAt: "2026-11-20T08:00:00.000Z",
      id: "memo-1",
      isPinned: false,
      title: "下次练胸",
      updatedAt: "2026-11-20T08:00:00.000Z",
    };
    await page.route("**/api/training-memos", (route) =>
      route.fulfill(jsonData({ items: [memo] })),
    );
    let pinCalls = 0;
    const held = gate();
    await page.route("**/api/training-memos/memo-1", async (route) => {
      if (route.request().method() !== "PATCH") {
        return route.fallback();
      }
      pinCalls += 1;
      await held.wait;
      return route.fulfill(
        jsonData({
          memo: {
            ...memo,
            isPinned: true,
            updatedAt: "2026-11-21T08:00:00.000Z",
          },
        }),
      );
    });

    await openProfile(page);
    await page.getByRole("button", { name: "训练备忘录" }).click();
    await expect(page.getByText("卧推下放再慢一点")).toBeVisible();

    await page.getByRole("button", { name: "置顶", exact: true }).click();
    const pinning = page.getByRole("button", { name: "置顶中…", exact: true });
    await expect(pinning).toBeDisabled();
    await pinning.click({ force: true });
    expect(pinCalls).toBe(1);

    held.open();
    await expect(
      page.getByRole("button", { name: "取消置顶", exact: true }),
    ).toBeEnabled();
    await expect(page.getByText("置顶", { exact: true })).toBeVisible();
    expect(pinCalls).toBe(1);
  });
});
