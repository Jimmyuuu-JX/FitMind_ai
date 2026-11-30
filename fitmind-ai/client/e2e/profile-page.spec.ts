import { expect, test, type Page } from "@playwright/test";

import type {
  BodyMeasurementDto,
  TrainingMemoDto,
} from "../../shared/src/personal-tools";
import { jsonData } from "./support/core-ui-state-mocks";
import { installApiMocks } from "./support/mock-api";

/**
 * 我的 (docs/UI_SPEC.md 4.7): the 身体 / 工具 / 其他 groups, the latest value
 * beside each 身体 row, and the pages pushed in from it.
 */

/** YYYY-MM-DD for `daysAgo` days before today, in the browser's zone. */
function localKey(daysAgo: number): string {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function monthDay(dateKey: string): string {
  const [, month, day] = dateKey.split("-");
  return `${Number(month)}月${Number(day)}日`;
}

function measurement(
  id: string,
  measuredOn: string,
  weightKg: number,
): BodyMeasurementDto {
  return {
    bodyFatPercent: null,
    chestCm: null,
    createdAt: `${measuredOn}T08:00:00.000Z`,
    hipCm: null,
    id,
    leftCalfCm: null,
    leftThighCm: null,
    leftUpperArmCm: null,
    measuredOn,
    neckCm: null,
    rightCalfCm: null,
    rightThighCm: null,
    rightUpperArmCm: null,
    shoulderCm: null,
    targetWeightKg: null,
    updatedAt: `${measuredOn}T08:00:00.000Z`,
    waistCm: null,
    weightKg,
  } as BodyMeasurementDto;
}

async function routeHealthData(
  page: Page,
  data: { measurements: BodyMeasurementDto[]; periodDates: string[] },
): Promise<void> {
  const consent = {
    healthConsentOnFile: true,
    withdrawableHealthConsent: true,
  };
  await page.route("**/api/body-measurements", (route) =>
    route.fulfill(jsonData({ items: data.measurements, ...consent })),
  );
  await page.route("**/api/menstrual-records?**", (route) => {
    const month = new URL(route.request().url()).searchParams.get("month");
    return route.fulfill(
      jsonData({
        dates: data.periodDates.filter((date) => date.startsWith(`${month}-`)),
        showInHistory: false,
        ...consent,
      }),
    );
  });
}

async function openProfile(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "我的", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "身体", level: 2 }),
  ).toBeVisible();
}

test("我的 groups its rows and shows each 身体 row's latest value, refreshed after saving the profile", async ({
  page,
}) => {
  const mocks = await installApiMocks(page, {
    authenticated: true,
    pendingConsents: [],
    athleteProfile: {
      goal: "hypertrophy",
      weeklyDays: 3,
      availableEquipment: ["barbell"],
      injuryConstraints: [],
    },
    healthConsentOnFile: true,
  });
  const periodStart = localKey(5);
  await routeHealthData(page, {
    // Out of order on purpose: the latest day wins, not the first in the list.
    measurements: [
      measurement("b1", localKey(20), 73.6),
      measurement("b2", localKey(2), 72.4),
      measurement("b3", localKey(9), 73),
    ],
    periodDates: [localKey(40), periodStart, localKey(4), localKey(3)],
  });

  await openProfile(page);

  const group = (name: string) =>
    page.getByRole("region", { name, exact: true });
  await expect(
    page.getByRole("heading", { level: 2 }).filter({ visible: true }),
  ).toHaveText(["身体", "工具", "其他"]);
  await expect(group("身体").getByRole("button")).toHaveText([
    /^训练档案/,
    /^身体数据/,
    /^经期记录/,
  ]);
  await expect(group("工具").getByRole("button")).toHaveText([
    "RM 计算器",
    "训练备忘录",
  ]);
  await expect(group("其他").getByRole("button")).toHaveText([
    /^外观/,
    "意见反馈",
    "关于 FitMind",
  ]);
  await expect(group("其他").getByRole("link")).toHaveText(["隐私政策"]);

  const profileRow = page.getByRole("button", { name: /^训练档案/ });
  await expect(profileRow).toContainText("增肌 · 每周 3 练");
  await expect(page.getByRole("button", { name: /^身体数据/ })).toContainText(
    "72.4 公斤",
  );
  await expect(page.getByRole("button", { name: /^经期记录/ })).toContainText(
    `上次 ${monthDay(periodStart)}`,
  );
  await expect(
    page.getByRole("button", { name: "退出登录", exact: true }),
  ).toBeVisible();

  // Goal and days are single-choice chips; what was tapped is what is saved.
  await profileRow.click();
  const save = page.getByRole("button", { name: "保存档案" });
  await expect(save).toBeEnabled();
  await expect(page.getByRole("radio", { name: "增肌" })).toBeChecked();
  await page.getByRole("radio", { name: "力量" }).click();
  await page.getByRole("radio", { name: "每周 5 天" }).click();
  await expect(page.getByRole("radio", { name: "增肌" })).not.toBeChecked();
  await page.getByRole("button", { name: "哑铃" }).click();
  await expect(page.getByRole("button", { name: "哑铃" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await save.click();

  expect(mocks.getProfilePutBodies().at(-1)).toMatchObject({
    availableEquipment: ["barbell", "dumbbell"],
    goal: "strength",
    weeklyDays: 5,
  });
  await expect(
    page.getByRole("status").filter({ hasText: "训练档案已保存" }),
  ).toBeVisible();
  await expect(profileRow).toContainText("力量 · 每周 5 练");
});

test("隐私政策 opens in a new tab, and 关于 FitMind is pushed in with the agreement and policy", async ({
  page,
}) => {
  await installApiMocks(page, {
    authenticated: true,
    pendingConsents: [],
    athleteProfile: null,
  });
  await routeHealthData(page, { measurements: [], periodDates: [] });
  await openProfile(page);

  const privacy = page.getByRole("link", { name: "隐私政策" });
  await expect(privacy).toHaveAttribute("href", "/legal/privacy.html");
  await expect(privacy).toHaveAttribute("target", "_blank");
  // Nothing saved means nothing beside the 身体 rows.
  await expect(page.getByRole("button", { name: /^训练档案/ })).toHaveText(
    "训练档案",
  );

  await page.getByRole("button", { name: "关于 FitMind" }).click();
  await expect(
    page.getByRole("heading", { name: "关于 FitMind", level: 2 }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "用户协议" })).toHaveAttribute(
    "href",
    "/legal/terms.html",
  );
  await expect(page.getByRole("link", { name: "隐私政策" })).toHaveAttribute(
    "href",
    "/legal/privacy.html",
  );

  await page.getByRole("button", { name: "返回我的" }).click();
  await expect(
    page.getByRole("heading", { name: "身体", level: 2 }),
  ).toBeVisible();
});

test("deleting a memo asks first; 取消 sends nothing", async ({ page }) => {
  await installApiMocks(page, {
    authenticated: true,
    pendingConsents: [],
    athleteProfile: null,
  });
  await routeHealthData(page, { measurements: [], periodDates: [] });
  const memo: TrainingMemoDto = {
    content: "卧推下放再慢一点",
    createdAt: "2026-11-20T08:00:00.000Z",
    id: "memo-1",
    isPinned: false,
    title: "下次练胸",
    updatedAt: "2026-11-20T08:00:00.000Z",
  };
  let deleteCalls = 0;
  await page.route("**/api/training-memos", (route) =>
    route.fulfill(jsonData({ items: [memo] })),
  );
  await page.route("**/api/training-memos/memo-1", (route) => {
    if (route.request().method() === "DELETE") {
      deleteCalls += 1;
    }
    return route.fulfill(jsonData({ success: true }));
  });

  await openProfile(page);
  await page.getByRole("button", { name: "训练备忘录" }).click();
  await expect(page.getByText("卧推下放再慢一点")).toBeVisible();

  await page.getByRole("button", { name: "删除备忘录：下次练胸" }).click();
  const confirm = page.getByRole("dialog", { name: "删除这条备忘录？" });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "取消" }).click();
  await expect(confirm).toBeHidden();
  expect(deleteCalls).toBe(0);
  await expect(page.getByText("卧推下放再慢一点")).toBeVisible();

  await page.getByRole("button", { name: "删除备忘录：下次练胸" }).click();
  await confirm.getByRole("button", { name: "删除这条备忘录" }).click();
  await expect(page.getByText("卧推下放再慢一点")).toBeHidden();
  expect(deleteCalls).toBe(1);
  await expect(
    page.getByRole("status").filter({ hasText: "已删除这条备忘录" }),
  ).toBeVisible();
});
