import { expect, test, type Locator, type Page } from "@playwright/test";

import { jsonData } from "./support/core-ui-state-mocks";
import {
  MOCK_POLICY_VERSION,
  MOCK_USER,
  installApiMocks,
} from "./support/mock-api";

/**
 * Loading, in-flight and failure states of sign-in, session restore and the
 * consent catch-up (docs/UI_SPEC.md 3.9, 4.0, 4.0a, 5, 6): a placeholder only
 * after 300ms, in-flight buttons disabled with their text changed and never a
 * spinner, failures in plain Chinese, and a restore the server could not
 * answer kept apart from being signed out.
 */

const PROFILE_TAB = "我的";
const RESTORE_LABEL = "正在恢复登录状态";
const RESTORE_ERROR = "连不上 FitMind。你的训练记录都还在，再试一次就好。";
const AGREE = "我已阅读并同意，继续";
const DECLINE = "暂不同意，先退出登录";
const DELETE_ACCOUNT = "不同意，并删除我的账号与全部数据";
const WITHDRAW_HEALTH = "不同意，请删除全部健康数据（保留账号与训练记录）";

interface RestoreTimings {
  /** When the first `/api/auth/me` fetch started, by the page clock. */
  meStartedAt: number | null;
  /** When the restore placeholder (or the old restore text) first appeared. */
  placeholderAt: number | null;
}

/**
 * Records, from the first paint on, when `/me` was asked and when anything
 * restore-related was drawn, so a placeholder shown for a single frame counts.
 *
 * @returns Reads the timings recorded so far
 */
async function watchRestore(
  page: Page,
): Promise<() => Promise<RestoreTimings>> {
  await page.addInitScript(
    ({ label }) => {
      const timings: RestoreTimings = {
        meStartedAt: null,
        placeholderAt: null,
      };
      (window as unknown as { __fmRestore: RestoreTimings }).__fmRestore =
        timings;

      const originalFetch = window.fetch.bind(window);
      window.fetch = (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url.includes("/api/auth/me") && timings.meStartedAt === null) {
          timings.meStartedAt = performance.now();
        }
        return originalFetch(input, init);
      };

      new MutationObserver(() => {
        if (timings.placeholderAt !== null) return;
        if (
          document.querySelector(`[aria-label="${label}"]`) !== null ||
          (document.body?.textContent ?? "").includes(label)
        ) {
          timings.placeholderAt = performance.now();
        }
      }).observe(document, {
        characterData: true,
        childList: true,
        subtree: true,
      });
    },
    { label: RESTORE_LABEL },
  );

  return () =>
    page.evaluate(
      () => (window as unknown as { __fmRestore: RestoreTimings }).__fmRestore,
    );
}

/** A response held open until the test lets it go. */
function hold(): { release: () => void; released: Promise<void> } {
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { release, released };
}

function profileTab(page: Page): Locator {
  return page.getByRole("button", { name: PROFILE_TAB, exact: true });
}

/** The form's submit button, whatever it currently says. */
function submitButton(page: Page): Locator {
  return page.locator("form button[type=submit]");
}

function restoreSkeleton(page: Page): Locator {
  return page.getByRole("status", { name: RESTORE_LABEL });
}

/** Text of the error box under the form, Latin letters of the brand removed. */
async function noticeTextWithoutBrand(page: Page, title: string) {
  const notice = page.getByText(title, { exact: true }).locator("..");
  return (await notice.innerText()).replaceAll("FitMind", "");
}

async function fillLogin(page: Page): Promise<void> {
  await page.getByLabel("邮箱", { exact: true }).fill("demo@fitmind.ai");
  await page.getByLabel("密码", { exact: true }).fill("password123");
}

test.describe("session restore", () => {
  test("a fast /me draws nothing before the app", async ({ page }) => {
    const readTimings = await watchRestore(page);
    await installApiMocks(page, { authenticated: true });
    // Timers stand still from the first script on, so the 300ms delay cannot
    // run out however slow the machine is: a placeholder could only show up
    // by being drawn without waiting.
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 1000);

    await page.goto("/");

    await expect(profileTab(page)).toBeVisible();
    expect((await readTimings()).placeholderAt).toBeNull();
  });

  test("a slow /me shows the skeleton only after 300ms, then the app", async ({
    page,
  }) => {
    const readTimings = await watchRestore(page);
    await installApiMocks(page, { authenticated: true });
    const me = hold();
    await page.unroute("**/api/auth/me");
    await page.route("**/api/auth/me", async (route) => {
      await me.released;
      await route.fulfill(jsonData({ user: MOCK_USER, pending_consents: [] }));
    });

    await page.goto("/");

    await expect(restoreSkeleton(page)).toBeVisible();
    // Restoring is not the login page, and never plain text.
    await expect(page.locator("form")).toHaveCount(0);
    await expect(page.getByText(RESTORE_LABEL)).toHaveCount(0);
    const timings = await readTimings();
    expect(timings.meStartedAt).not.toBeNull();
    expect(timings.placeholderAt).not.toBeNull();
    // The delay timer starts just before `/me` is asked, so this sits at about
    // 300ms; well under it means the placeholder was drawn straight away.
    expect(
      (timings.placeholderAt ?? 0) - (timings.meStartedAt ?? 0),
    ).toBeGreaterThanOrEqual(250);

    me.release();

    await expect(profileTab(page)).toBeVisible();
    await expect(restoreSkeleton(page)).toHaveCount(0);
  });

  test("/me 500 shows the error screen, not the login page; 再试一次 restores", async ({
    page,
  }) => {
    await installApiMocks(page, { authenticated: true });
    let failing = true;
    let calls = 0;
    await page.unroute("**/api/auth/me");
    await page.route("**/api/auth/me", (route) => {
      calls += 1;
      return route.fulfill(
        failing
          ? jsonData("Server down", 500)
          : jsonData({ user: MOCK_USER, pending_consents: [] }),
      );
    });

    await page.goto("/");

    await expect(page.getByText(RESTORE_ERROR)).toBeVisible();
    await expect(page.locator("form")).toHaveCount(0);
    await expect(profileTab(page)).toHaveCount(0);
    const shown = (await page.locator("body").innerText()).replaceAll(
      "FitMind",
      "",
    );
    expect(shown).not.toMatch(/[A-Za-z]/);

    const callsBeforeRetry = calls;
    failing = false;
    await page.getByRole("button", { name: "再试一次" }).click();

    await expect(profileTab(page)).toBeVisible();
    await expect(page.getByText(RESTORE_ERROR)).toHaveCount(0);
    expect(calls).toBe(callsBeforeRetry + 1);
  });

  test("an aborted /me shows the error screen; the retry restores rather than showing login", async ({
    page,
  }) => {
    await installApiMocks(page, { authenticated: true });
    let failing = true;
    const retry = hold();
    await page.unroute("**/api/auth/me");
    await page.route("**/api/auth/me", async (route) => {
      if (failing) {
        return route.abort("internetdisconnected");
      }
      await retry.released;
      return route.fulfill(jsonData({ user: MOCK_USER, pending_consents: [] }));
    });

    await page.goto("/");

    await expect(page.getByText(RESTORE_ERROR)).toBeVisible();
    await expect(page.getByText(/Unable to reach/)).toHaveCount(0);
    await expect(page.locator("form")).toHaveCount(0);

    failing = false;
    await page.getByRole("button", { name: "再试一次" }).click();

    // While the retry is out it is a restore again: the skeleton, never the
    // login form with its submit button stuck on 登录中….
    await expect(restoreSkeleton(page)).toBeVisible();
    await expect(page.getByText(RESTORE_ERROR)).toHaveCount(0);
    await expect(page.locator("form")).toHaveCount(0);

    retry.release();

    await expect(profileTab(page)).toBeVisible();
  });

  test("/me 401 still lands on the login page", async ({ page }) => {
    await installApiMocks(page, { authenticated: false });

    await page.goto("/");

    await expect(submitButton(page)).toHaveText("登录");
    await expect(submitButton(page)).toBeEnabled();
    await expect(page.getByText(RESTORE_ERROR)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "再试一次" })).toHaveCount(0);
    await expect(page.getByText("登录失败")).toHaveCount(0);
  });
});

test.describe("login and register in flight and failing", () => {
  test("login reads 登录中… while out, then explains a rate limit in Chinese", async ({
    page,
  }) => {
    await installApiMocks(page, { authenticated: false });
    const login = hold();
    await page.route("**/api/auth/login", async (route) => {
      await login.released;
      await route.fulfill({
        body: JSON.stringify({
          ok: false,
          error: {
            code: "RATE_LIMITED",
            details: { retry_after_seconds: 60 },
            message: "Rate limited.",
          },
        }),
        contentType: "application/json",
        status: 429,
      });
    });
    await page.goto("/");
    await fillLogin(page);

    const submit = submitButton(page);
    await submit.click();

    await expect(submit).toHaveText("登录中…");
    await expect(submit).toBeDisabled();
    // Still the full-width button, saying it in words; nothing spins.
    expect((await submit.boundingBox())?.width ?? 0).toBeGreaterThan(200);
    await expect(submit.locator("svg")).toHaveCount(0);

    login.release();

    await expect(
      page.getByText("尝试次数太多了，请稍等一会儿再试。"),
    ).toBeVisible();
    await expect(page.getByText("Rate limited.")).toHaveCount(0);
    await expect(page.getByText(/账号或密码错误/)).toHaveCount(0);
    expect(await noticeTextWithoutBrand(page, "登录失败")).not.toMatch(
      /[A-Za-z]/,
    );
    await expect(submit).toHaveText("登录");
    await expect(submit).toBeEnabled();
  });

  test("a login that never reaches the server says so in Chinese", async ({
    page,
  }) => {
    await installApiMocks(page, { authenticated: false });
    await page.route("**/api/auth/login", (route) =>
      route.abort("internetdisconnected"),
    );
    await page.goto("/");
    await fillLogin(page);

    await submitButton(page).click();

    await expect(
      page.getByText("连不上 FitMind，请检查网络后再试一次。"),
    ).toBeVisible();
    await expect(page.getByText(/Unable to reach/)).toHaveCount(0);
    await expect(page.getByText(/账号或密码错误/)).toHaveCount(0);
    expect(await noticeTextWithoutBrand(page, "登录失败")).not.toMatch(
      /[A-Za-z]/,
    );
    await expect(submitButton(page)).toHaveText("登录");
  });

  test("register reads 创建中… while out, then asks for a refresh when the policy changed", async ({
    page,
  }) => {
    await installApiMocks(page, { authenticated: false });
    const registration = hold();
    await page.route("**/api/auth/register", async (route) => {
      await registration.released;
      await route.fulfill({
        body: JSON.stringify({
          ok: false,
          error: {
            code: "CONSENT_REQUIRED",
            details: {
              consent_type: "cross_border_transfer",
              expected_policy_version: "2099-01-01",
            },
            message:
              "The privacy policy has changed since this page was loaded. Reload and read the current version before consenting.",
          },
        }),
        contentType: "application/json",
        status: 422,
      });
    });
    await page.goto("/");
    await page.getByRole("button", { name: "注册" }).click();
    await page.getByLabel("邮箱", { exact: true }).fill("new@fitmind.ai");
    await page.getByLabel("密码", { exact: true }).fill("password123");
    await page.getByLabel("确认密码", { exact: true }).fill("password123");
    await page.getByLabel(/存储在中国境外的服务器/).check();

    const submit = submitButton(page);
    await expect(submit).toHaveText("创建账号");
    await submit.click();

    await expect(submit).toHaveText("创建中…");
    await expect(submit).toBeDisabled();

    registration.release();

    await expect(
      page.getByText("隐私政策已经更新。请刷新页面，阅读新版本后再创建账号。"),
    ).toBeVisible();
    await expect(page.getByText(/privacy policy has changed/)).toHaveCount(0);
    expect(await noticeTextWithoutBrand(page, "注册失败")).not.toMatch(
      /[A-Za-z]/,
    );
    await expect(submit).toHaveText("创建账号");
  });
});

test.describe("consent catch-up in flight", () => {
  test("deleting health data changes only that button's text", async ({
    page,
  }) => {
    await installApiMocks(page, {
      authenticated: true,
      pendingConsents: [
        {
          consent_type: "sensitive_health_data",
          policy_version: MOCK_POLICY_VERSION,
        },
      ],
    });
    const withdrawal = hold();
    await page.route("**/api/personal-health-data", async (route) => {
      await withdrawal.released;
      await route.fulfill(jsonData({ success: true }));
    });
    await page.goto("/");

    await page.getByRole("button", { name: WITHDRAW_HEALTH }).click();

    const deleting = page.getByRole("button", { name: "删除中…" });
    await expect(deleting).toHaveCount(1);
    await expect(deleting).toBeDisabled();
    // The other actions wait for it, still saying what they would do.
    const agree = page.getByRole("button", { name: AGREE });
    await expect(agree).toBeDisabled();
    expect((await agree.boundingBox())?.width ?? 0).toBeGreaterThan(200);
    await expect(page.getByRole("button", { name: DECLINE })).toBeDisabled();
    await expect(
      page.getByRole("button", { name: DELETE_ACCOUNT }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: /提交中|退出中/ }),
    ).toHaveCount(0);

    withdrawal.release();

    await expect(profileTab(page)).toBeVisible();
  });

  test("agreeing reads 提交中… and leaves the other actions' text alone", async ({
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
    const consent = hold();
    await page.route("**/api/auth/consents", async (route) => {
      await consent.released;
      await route.fulfill(
        jsonData({ consent: route.request().postDataJSON() }, 201),
      );
    });
    await page.goto("/");

    await page.getByRole("button", { name: AGREE }).click();

    const submitting = page.getByRole("button", { name: "提交中…" });
    await expect(submitting).toBeDisabled();
    expect((await submitting.boundingBox())?.width ?? 0).toBeGreaterThan(200);
    await expect(page.getByRole("button", { name: DECLINE })).toBeDisabled();
    await expect(
      page.getByRole("button", { name: DELETE_ACCOUNT }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: /删除中|退出中/ }),
    ).toHaveCount(0);

    consent.release();

    await expect(profileTab(page)).toBeVisible();
  });

  test("declining reads 退出中… until the logout returns", async ({ page }) => {
    await installApiMocks(page, {
      authenticated: true,
      pendingConsents: [
        {
          consent_type: "cross_border_transfer",
          policy_version: MOCK_POLICY_VERSION,
        },
      ],
    });
    const logout = hold();
    await page.route("**/api/auth/logout", async (route) => {
      await logout.released;
      await route.fulfill(jsonData({ success: true }));
    });
    await page.goto("/");

    await page.getByRole("button", { name: DECLINE }).click();

    await expect(page.getByRole("button", { name: "退出中…" })).toBeDisabled();
    await expect(page.getByRole("button", { name: AGREE })).toBeDisabled();
    await expect(
      page.getByRole("button", { name: /提交中|删除中/ }),
    ).toHaveCount(0);

    logout.release();

    await expect(submitButton(page)).toHaveText("登录");
  });

  test("confirming account deletion reads 删除中… until it returns", async ({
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
    const deletion = hold();
    await page.route("**/api/auth/account", async (route) => {
      await deletion.released;
      await route.fulfill(jsonData({ success: true }));
    });
    await page.goto("/");

    await page.getByRole("button", { name: DELETE_ACCOUNT }).click();
    await page.getByLabel(/请输入当前密码以确认/).fill("password123");
    await page.getByRole("button", { name: "确认删除" }).click();

    await expect(page.getByRole("button", { name: "删除中…" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "确认删除" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: AGREE })).toBeDisabled();
    await expect(page.getByRole("button", { name: DECLINE })).toBeDisabled();
    await expect(page.getByRole("button", { name: "取消" })).toBeDisabled();

    deletion.release();

    await expect(submitButton(page)).toHaveText("登录");
  });
});
