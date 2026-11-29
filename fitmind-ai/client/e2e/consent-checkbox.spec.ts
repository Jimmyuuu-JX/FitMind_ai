import { expect, test, type Locator, type Page } from "@playwright/test";

import { installApiMocks } from "./support/mock-api";

test.use({ viewport: { height: 812, width: 375 } });

/** The drawn box of the checkbox inside a label row. */
async function boxSize(
  row: Locator,
): Promise<{ height: number; width: number }> {
  const box = await row.locator(".fm-checkbox-box").boundingBox();

  return { height: box?.height ?? 0, width: box?.width ?? 0 };
}

/** Taps the row's words just right of the box, away from any link. */
async function tapWords(row: Locator): Promise<void> {
  await row.click({ position: { x: 44, y: 10 } });
}

async function expectComfortable(row: Locator): Promise<void> {
  const size = await boxSize(row);
  expect(size.width).toBeGreaterThanOrEqual(24);
  expect(size.height).toBeGreaterThanOrEqual(24);
}

async function openProfileSheet(page: Page): Promise<void> {
  await page.getByRole("button", { name: "我的", exact: true }).click();
  await page.getByRole("button", { name: /训练档案/ }).click();
}

test("the login page's 记住邮箱 box is big enough and its words toggle it", async ({
  page,
}) => {
  await installApiMocks(page, { authenticated: false });
  await page.goto("/");

  const checkbox = page.getByRole("checkbox", { name: /记住邮箱/ });
  const row = page.locator("label", { has: checkbox });
  await expectComfortable(row);
  expect((await row.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);

  await expect(checkbox).not.toBeChecked();
  await page.getByText("记住邮箱，不保存密码").click();
  await expect(checkbox).toBeChecked();
});

test("the cross-border consent box is big enough and its words toggle it", async ({
  page,
}) => {
  await installApiMocks(page, { authenticated: false });
  await page.goto("/");
  await page.getByRole("button", { name: "注册" }).click();

  const checkbox = page.getByRole("checkbox", {
    name: /存储在中国境外的服务器/,
  });
  const row = page.locator("label", { has: checkbox });
  await expectComfortable(row);

  await expect(checkbox).not.toBeChecked();
  await tapWords(row);
  await expect(checkbox).toBeChecked();
  await tapWords(row);
  await expect(checkbox).not.toBeChecked();
});

test("the injury consent in the training profile is big enough and its words toggle it", async ({
  page,
}) => {
  await installApiMocks(page, {
    athleteProfile: {
      availableEquipment: ["barbell"],
      goal: "strength",
      injuryConstraints: [],
      weeklyDays: 3,
    },
    authenticated: true,
    healthConsentOnFile: false,
    pendingConsents: [],
  });
  await page.goto("/");
  await openProfileSheet(page);
  await page.getByPlaceholder(/用逗号分隔/).fill("膝盖");

  const checkbox = page.getByRole("checkbox", { name: /敏感个人信息/ });
  const row = page.locator("label", { has: checkbox });
  await expectComfortable(row);

  await expect(checkbox).not.toBeChecked();
  await tapWords(row);
  await expect(checkbox).toBeChecked();
});
