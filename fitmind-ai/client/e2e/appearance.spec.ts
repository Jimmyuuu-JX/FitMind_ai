import { expect, test, type Page } from "@playwright/test";

import { installApiMocks } from "./support/mock-api";

const themeOf = (page: Page) =>
  page.evaluate(() => document.documentElement.dataset.theme);

const storedChoice = (page: Page) =>
  page.evaluate(() => window.localStorage.getItem("fitmind:appearance"));

async function choose(page: Page, label: "跟随系统" | "浅色" | "深色") {
  await page.getByRole("button", { name: /^外观/ }).click();
  const sheet = page.getByRole("dialog", { name: "外观" });
  await sheet.getByRole("radio", { name: label }).click();
  // A choice applies at once and closes the sheet.
  await expect(sheet).toHaveCount(0);
}

test("外观 fixes light or dark on this device; 跟随系统 hands it back", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await installApiMocks(page, { authenticated: true });
  await page.goto("/");
  await page.getByRole("button", { name: "我的", exact: true }).click();

  const row = page.getByRole("button", { name: /^外观/ });
  await expect(row).toContainText("跟随系统");
  await expect.poll(() => themeOf(page)).toBe("light");

  // The sheet marks the current choice.
  await row.click();
  const sheet = page.getByRole("dialog", { name: "外观" });
  await expect(sheet.getByRole("radio", { name: "跟随系统" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(sheet.getByRole("radio", { name: "深色" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await sheet.getByRole("radio", { name: "深色" }).click();
  await expect(sheet).toHaveCount(0);

  // 深色 wins over a light system, and the row says so.
  await expect.poll(() => themeOf(page)).toBe("dark");
  await expect(row).toContainText("深色");
  expect(await storedChoice(page)).toBe("dark");

  // Remembered on this device across a reload.
  await page.reload();
  await expect(
    page.getByRole("button", { name: "我的", exact: true }),
  ).toBeVisible();
  await expect.poll(() => themeOf(page)).toBe("dark");

  // 浅色 holds when the system turns dark.
  await page.getByRole("button", { name: "我的", exact: true }).click();
  await choose(page, "浅色");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => themeOf(page)).toBe("light");

  // 跟随系统 follows the system again, live, and leaves nothing stored.
  await choose(page, "跟随系统");
  await expect.poll(() => themeOf(page)).toBe("dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => themeOf(page)).toBe("light");
  await expect(page.getByRole("button", { name: /^外观/ })).toContainText(
    "跟随系统",
  );
  expect(await storedChoice(page)).toBeNull();
});
