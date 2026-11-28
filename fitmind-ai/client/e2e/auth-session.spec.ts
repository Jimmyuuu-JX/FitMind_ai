import { expect, test, type Locator, type Page } from "@playwright/test";

import { installApiMocks } from "./support/mock-api";

/**
 * The form's submit button. The 登录 / 注册 switch above the form also has a
 * 登录 button, so the lookup is scoped to the form.
 */
function loginSubmit(page: Page): Locator {
  return page
    .locator("form")
    .getByRole("button", { name: "登录", exact: true });
}

const LOGOUT_BUTTON = "退出登录";
/** Avatar that opens 我的: only rendered inside the authenticated app shell. */
const PROFILE_TAB = "我的";

test.describe("auth session (HttpOnly cookie)", () => {
  test("restores an existing session on load via /me", async ({ page }) => {
    await installApiMocks(page, { authenticated: true });
    await page.goto("/");

    await expect(
      page.getByRole("button", { name: PROFILE_TAB, exact: true }),
    ).toBeVisible();
    await expect(loginSubmit(page)).toHaveCount(0);

    // The account card and logout entry live on the profile tab.
    await page.getByRole("button", { name: PROFILE_TAB, exact: true }).click();
    await expect(page.getByText(LOGOUT_BUTTON)).toBeVisible();
  });

  test("loads training data after a cookie-restored session (no in-memory token)", async ({
    page,
  }) => {
    await installApiMocks(page, { authenticated: true });

    // Regression guard: when the session is restored from the cookie there is no
    // in-memory token, so data hooks must still fire (they authenticate via the
    // cookie). Before the fix, a null token gated these requests out entirely.
    const workoutsRequest = page.waitForRequest(
      (request) =>
        request.url().includes("/api/workouts") && request.method() === "GET",
    );

    await page.goto("/");

    await expect(
      page.getByRole("button", { name: PROFILE_TAB, exact: true }),
    ).toBeVisible();
    await workoutsRequest;
  });

  test("keeps the session after a full page reload", async ({ page }) => {
    await installApiMocks(page, { authenticated: true });
    await page.goto("/");
    await expect(
      page.getByRole("button", { name: PROFILE_TAB, exact: true }),
    ).toBeVisible();

    await page.reload();

    await expect(
      page.getByRole("button", { name: PROFILE_TAB, exact: true }),
    ).toBeVisible();
  });

  test("shows the login screen when there is no session", async ({ page }) => {
    await installApiMocks(page, { authenticated: false });
    await page.goto("/");

    await expect(loginSubmit(page)).toBeVisible();
    await expect(
      page.getByRole("button", { name: PROFILE_TAB, exact: true }),
    ).toHaveCount(0);
  });

  test("logs in and reaches the authenticated app shell", async ({ page }) => {
    await installApiMocks(page, { authenticated: false });
    await page.goto("/");

    await page.getByLabel("邮箱", { exact: true }).fill("demo@fitmind.ai");
    await page.getByLabel("密码", { exact: true }).fill("password123");
    await loginSubmit(page).click();

    await expect(
      page.getByRole("button", { name: PROFILE_TAB, exact: true }),
    ).toBeVisible();
  });

  test("logs out from the profile tab and returns to the login screen", async ({
    page,
  }) => {
    await installApiMocks(page, { authenticated: true });
    await page.goto("/");
    await expect(
      page.getByRole("button", { name: PROFILE_TAB, exact: true }),
    ).toBeVisible();

    await page.getByRole("button", { name: PROFILE_TAB, exact: true }).click();
    await page.getByText(LOGOUT_BUTTON).click();

    await expect(loginSubmit(page)).toBeVisible();
  });
});
