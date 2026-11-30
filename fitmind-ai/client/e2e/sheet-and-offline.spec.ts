import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  installEmptyAuthenticatedApp,
  jsonData,
} from "./support/core-ui-state-mocks";
import {
  BENCH_ID,
  LATEST_WORKOUT_ID,
  installTrainingApp,
  summary,
} from "./support/training-session-mocks";

/**
 * Escape on stacked sheets (docs/UI_SPEC.md 3.4), the offline bar on every
 * main page (3.9, 5) and 「改用打字」 when voice entry fails (4.2.1).
 */

const MAIN_OFFLINE = "没有网络，联网后才能保存和刷新";
const SESSION_OFFLINE = "没有网络。可以接着记，联网后再保存";

/** The open training page. */
function sessionPage(page: Page): Locator {
  return page.getByRole("dialog", { exact: true, name: "训练记录" });
}

/** Offline bars a person (or a screen reader) can currently perceive. */
function offlineBars(page: Page): Locator {
  return page.getByRole("status").filter({ hasText: /没有网络/ });
}

/**
 * What the fake speech recognition does once started: whether it starts at
 * all (a denied microphone never does), what it hears, and how it fails.
 */
type SpeechScenario =
  | {
      /** Recognition stops by itself after hearing, as browsers do on a pause. */
      endsOnItsOwn?: boolean;
      error?: string;
      /** What it hears; a list gives each start the next stretch. */
      heard?: string | string[];
      started: boolean;
    }
  | "unsupported";

/**
 * Replaces the browser's speech recognition before the app loads, with the
 * event order a real one uses: start, interim result, error, end.
 */
async function mockSpeech(page: Page, scenario: SpeechScenario) {
  await page.addInitScript((value: SpeechScenario) => {
    if (value === "unsupported") {
      Reflect.deleteProperty(window, "SpeechRecognition");
      Reflect.deleteProperty(window, "webkitSpeechRecognition");
      return;
    }

    const { endsOnItsOwn, error, heard, started } = value;
    type Handler = ((event?: unknown) => void) | null;
    let starts = 0;

    class FakeSpeechRecognition {
      continuous = false;
      interimResults = false;
      lang = "";
      maxAlternatives = 1;
      onend: Handler = null;
      onerror: Handler = null;
      onresult: Handler = null;
      onstart: Handler = null;

      start() {
        const heardNow = Array.isArray(heard) ? heard[starts] : heard;
        starts += 1;

        setTimeout(() => {
          if (started) {
            this.onstart?.();
          }

          if (heardNow) {
            const result = {
              isFinal: false,
              item: () => ({ transcript: heardNow }),
              length: 1,
            };
            this.onresult?.({
              resultIndex: 0,
              results: { item: () => result, length: 1 },
            });
          }

          if (error) {
            this.onerror?.({ error });
            this.onend?.();
          } else if (endsOnItsOwn) {
            this.onend?.();
          }
        }, 50);
      }

      stop() {
        setTimeout(() => this.onend?.(), 0);
      }

      abort() {
        setTimeout(() => this.onend?.(), 0);
      }
    }

    Reflect.set(window, "SpeechRecognition", FakeSpeechRecognition);
    Reflect.set(window, "webkitSpeechRecognition", FakeSpeechRecognition);
  }, scenario);
}

/** What parsing 「杠铃卧推 80 公斤 …」 answers: one matched bench set. */
function benchIntakeParse() {
  return {
    draft: {
      date_label: null,
      date_source: "request_performed_at",
      duration_min: null,
      exercises: [
        {
          candidate_exercises: [],
          incomplete_sets: [],
          input_name: "杠铃卧推",
          match_confidence: 1,
          match_status: "matched",
          matched_exercise_id: BENCH_ID,
          matched_exercise_name: "杠铃卧推",
          sets: [{ intensity_label: null, reps: 8, rpe: null, weight_kg: 80 }],
        },
      ],
      note: null,
      performed_at: new Date().toISOString(),
    },
    evidence: { parser_version: "e2e", rules: [], source: "rule_parser" },
    unresolved_items: [],
    warnings: [],
  };
}

/** Opens 语音记录 on 今天 and returns its drawer. */
async function openVoiceDrawer(page: Page): Promise<Locator> {
  await page.getByRole("button", { exact: true, name: "语音记录" }).click();
  const drawer = page.getByRole("dialog", { name: "语音记录训练" });
  await expect(drawer).toBeVisible();

  return drawer;
}

test("Escape closes the front one of two stacked sheets, then the one beneath", async ({
  page,
}) => {
  await mockSpeech(page, { started: true });
  await installEmptyAuthenticatedApp(page);

  await page.goto("/");
  // The listening sheet over the 语音记录 drawer.
  const drawer = await openVoiceDrawer(page);
  await drawer.getByRole("button", { name: "语音输入" }).click();
  const listening = page.getByRole("dialog", { name: "正在听你说训练内容" });
  await expect(listening).toBeVisible();

  // Escape that ends an input-method composition (typing Chinese) closes
  // nothing. Waited out longer than a sheet's 220ms exit.
  await page.evaluate(() =>
    window.dispatchEvent(
      new KeyboardEvent("keydown", { isComposing: true, key: "Escape" }),
    ),
  );
  await page.waitForTimeout(500);
  await expect(listening).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(listening).toHaveCount(0);
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
});

test("Escape over a workout's detail closes only its delete confirmation, and not while deleting", async ({
  page,
}) => {
  await installTrainingApp(page, {
    workouts: [summary(LATEST_WORKOUT_ID, 7, ["quads", "lats"])],
  });
  let releaseDelete!: () => void;
  const deleteHeld = new Promise<void>((resolve) => {
    releaseDelete = resolve;
  });
  await page.route("**/api/workouts/*", async (route) => {
    if (route.request().method() !== "DELETE") {
      return route.fallback();
    }

    await deleteHeld;
    return route.fulfill(jsonData({ deleted: true, id: LATEST_WORKOUT_ID }));
  });

  await page.goto("/");
  await page.getByRole("button", { name: /5 组 · 50 分钟/ }).click();
  const detail = page.getByRole("dialog", { name: /^训练详情：/ });
  await expect(detail).toBeVisible();
  const confirm = page.getByRole("dialog", { name: "删除这次训练？" });

  async function openDeleteConfirm() {
    await detail.getByRole("button", { name: "更多操作" }).click();
    await page
      .getByRole("dialog", { name: "这次训练" })
      .getByRole("button", { name: /^删除这次训练/ })
      .click();
    await expect(confirm).toBeVisible();
  }

  await openDeleteConfirm();
  await page.keyboard.press("Escape");
  await expect(confirm).toHaveCount(0);
  await expect(detail).toBeVisible();

  // While the delete is on its way the confirmation cannot be closed, and
  // Escape does not fall through to the page beneath it either.
  await openDeleteConfirm();
  await confirm.getByRole("button", { name: "删除这次训练" }).click();
  await expect(confirm.getByRole("button", { name: "删除中…" })).toBeDisabled();
  await page.keyboard.press("Escape");
  // Longer than a sheet's 220ms exit: one that had closed would be gone.
  await page.waitForTimeout(500);
  await expect(confirm.getByRole("button", { name: "删除中…" })).toBeDisabled();
  await expect(detail).toBeVisible();
  releaseDelete();
  await expect(confirm).toHaveCount(0);
});

test("Escape on a bare slide-up page closes it", async ({ page }) => {
  await installTrainingApp(page, {
    workouts: [summary(LATEST_WORKOUT_ID, 7, ["quads", "lats"])],
  });

  await page.goto("/");
  await page.getByRole("button", { name: /5 组 · 50 分钟/ }).click();
  const detail = page.getByRole("dialog", { name: /^训练详情：/ });
  await expect(detail).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);
});

test("offline: one bar on every main page, the training page's own text inside a session", async ({
  context,
  page,
}) => {
  await installTrainingApp(page);
  await page.goto("/");
  const avatar = page.getByRole("button", { exact: true, name: "我的" });
  await expect(avatar).toBeVisible();
  await expect(offlineBars(page)).toHaveCount(0);

  await context.setOffline(true);
  const mainBar = offlineBars(page);
  await expect(mainBar).toHaveCount(1);
  await expect(mainBar).toHaveText(MAIN_OFFLINE);

  // It takes its own row above the page: nothing is underneath it, and the
  // header below still takes taps.
  await expectAbove(mainBar, avatar);

  for (const tab of ["记录", "进展", "教练"]) {
    await page.getByRole("button", { exact: true, name: tab }).click();
    await expect(mainBar).toHaveCount(1);
    await expect(mainBar).toHaveText(MAIN_OFFLINE);
  }
  await expectAbove(
    mainBar,
    page.getByRole("heading", { exact: true, name: "教练" }),
  );

  await avatar.click();
  await expect(page.getByRole("button", { name: "返回" })).toBeVisible();
  await expect(mainBar).toHaveCount(1);
  await expect(mainBar).toHaveText(MAIN_OFFLINE);

  await context.setOffline(false);
  await expect(offlineBars(page)).toHaveCount(0);
  await expect(page.getByText(MAIN_OFFLINE)).toHaveCount(0);

  // The training page brings its own bar; the main pages' bar steps aside.
  await page.getByRole("button", { name: "返回" }).click();
  await page.getByRole("button", { exact: true, name: "今天" }).click();
  await page.getByRole("button", { name: "开始训练" }).click();
  await expect(sessionPage(page)).toBeVisible();
  await context.setOffline(true);
  await expect(offlineBars(page)).toHaveCount(1);
  await expect(offlineBars(page)).toHaveText(SESSION_OFFLINE);
  await expect(
    sessionPage(page).getByRole("status").filter({ hasText: SESSION_OFFLINE }),
  ).toBeVisible();
  await expect(page.getByText(MAIN_OFFLINE)).toBeHidden();

  // Leaving the session hands the bar back to the main pages.
  await sessionPage(page)
    .getByRole("button", { name: "这次训练的操作" })
    .click();
  await page
    .getByRole("dialog", { name: "这次训练" })
    .getByRole("button", { name: /^放弃这次训练/ })
    .click();
  await expect(sessionPage(page)).toHaveCount(0);
  await expect(offlineBars(page)).toHaveCount(1);
  await expect(offlineBars(page)).toHaveText(MAIN_OFFLINE);

  await context.setOffline(false);
  await expect(offlineBars(page)).toHaveCount(0);
});

for (const failure of [
  {
    code: "not-allowed",
    reason: "麦克风权限未开启，可以继续使用文本输入。",
    started: false,
  },
  {
    code: "no-speech",
    reason: "没有识别到语音，可以重试或改用文本输入。",
    started: true,
  },
]) {
  test(`语音记录 (${failure.code}): says why and 改用打字 opens text entry`, async ({
    page,
  }) => {
    await mockSpeech(page, { error: failure.code, started: failure.started });
    await installEmptyAuthenticatedApp(page);
    await page.setViewportSize({ height: 667, width: 375 });

    await page.goto("/");
    const drawer = await openVoiceDrawer(page);
    await drawer.getByRole("button", { name: "语音输入" }).click();
    const listening = page.getByRole("dialog", { name: "正在听你说训练内容" });
    await expect(listening.getByText(failure.reason)).toBeVisible();
    // On a small phone the way out is on screen without scrolling the sheet.
    const toText = listening.getByRole("button", { name: "改用打字" });
    await expect(toText).toBeInViewport({ ratio: 1 });

    await toText.click();
    await expect(listening).toHaveCount(0);
    const typing = page.getByRole("dialog", { name: "文本录入训练" });
    const input = typing.getByRole("textbox", { name: "训练描述" });
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("");
    await expect(
      page.getByRole("dialog", { name: "语音记录训练" }),
    ).toHaveCount(0);
  });
}

test("语音记录 cut off mid-sentence: 改用打字 keeps what was heard and goes on to the same training page", async ({
  page,
}) => {
  const heard = "杠铃卧推 80 公斤 5 组 每组 8 次";
  await mockSpeech(page, { error: "network", heard, started: true });
  await installTrainingApp(page);
  const parsed: unknown[] = [];
  await page.route("**/api/training/workout-intake/parse", (route) => {
    parsed.push(route.request().postDataJSON());

    return route.fulfill(jsonData(benchIntakeParse()));
  });

  await page.goto("/");
  const drawer = await openVoiceDrawer(page);
  await drawer.getByRole("button", { name: "语音输入" }).click();
  const listening = page.getByRole("dialog", { name: "正在听你说训练内容" });
  await expect(
    listening.getByText("语音识别暂时无法联网，请稍后重试。"),
  ).toBeVisible();
  await expect(
    listening.getByRole("textbox", { name: "训练描述" }),
  ).toHaveValue(heard);

  await listening.getByRole("button", { name: "改用打字" }).click();
  const typing = page.getByRole("dialog", { name: "文本录入训练" });
  const input = typing.getByRole("textbox", { name: "训练描述" });
  await expect(input).toHaveValue(heard);

  await typing.getByRole("button", { name: "生成训练记录" }).click();
  await expect(sessionPage(page)).toBeVisible();
  await expect(
    sessionPage(page)
      .locator('[id^="training-session-exercise-"]')
      .filter({ hasText: "杠铃卧推" }),
  ).toBeVisible();
  expect(parsed).toHaveLength(1);
  expect(parsed[0]).toMatchObject({ text: heard });
});

test("语音记录: 继续说 after a pause keeps what was heard, 完成 writes it all, 取消 drops it", async ({
  page,
}) => {
  await mockSpeech(page, {
    endsOnItsOwn: true,
    heard: [
      "杠铃卧推 80 公斤 5 组",
      "哑铃飞鸟 12 公斤 3 组",
      "高位下拉 50 公斤",
      "杠铃深蹲 100 公斤",
    ],
    started: true,
  });
  await installTrainingApp(page);

  await page.goto("/");
  const drawer = await openVoiceDrawer(page);
  await drawer.getByRole("button", { name: "语音输入" }).click();
  const listening = page.getByRole("dialog", { name: "正在听你说训练内容" });
  const heardBox = listening.getByRole("textbox", { name: "训练描述" });
  await expect(heardBox).toHaveValue("杠铃卧推 80 公斤 5 组");

  // The browser paused; going on adds to what was heard instead of
  // replacing it.
  await listening.getByRole("button", { name: "继续说" }).click();
  await expect(heardBox).toHaveValue(
    /^杠铃卧推 80 公斤 5 组\s*哑铃飞鸟 12 公斤 3 组$/,
  );

  await listening.getByRole("button", { name: "完成" }).click();
  const review = page.getByRole("dialog", { name: "确认训练内容" });
  await expect(review.getByRole("textbox", { name: "训练描述" })).toHaveValue(
    /^杠铃卧推 80 公斤 5 组\s*哑铃飞鸟 12 公斤 3 组$/,
  );

  // 取消 in the listening drawer drops everything that session heard, the
  // stretches before 继续说 included.
  await review.getByRole("button", { name: "取消" }).click();
  await expect(review).toBeHidden();
  await drawer.getByRole("button", { name: "语音输入" }).click();
  await expect(heardBox).toHaveValue("高位下拉 50 公斤");
  await listening.getByRole("button", { name: "继续说" }).click();
  await expect(heardBox).toHaveValue(/^高位下拉 50 公斤\s*杠铃深蹲 100 公斤$/);
  await listening.getByRole("button", { name: "取消" }).click();
  await expect(listening).toBeHidden();
  await drawer.getByRole("button", { name: "语音输入" }).click();
  await expect(heardBox).toHaveValue("");
});

test("语音追加动作 in a session: 改用打字 turns the same drawer to typing and adds to the session", async ({
  page,
}) => {
  const heard = "杠铃卧推 80 公斤 1 组 8 次";
  await mockSpeech(page, { error: "network", heard, started: true });
  await installTrainingApp(page);
  const parsed: unknown[] = [];
  await page.route("**/api/training/workout-intake/parse", (route) => {
    parsed.push(route.request().postDataJSON());

    return route.fulfill(jsonData(benchIntakeParse()));
  });

  await page.goto("/");
  await page.getByRole("button", { name: "开始训练" }).click();
  const session = sessionPage(page);
  await expect(session).toBeVisible();
  await session.getByRole("button", { name: "这次训练的操作" }).click();
  await page.getByRole("button", { name: "语音追加动作" }).click();
  const voice = page.getByRole("dialog", { name: "语音追加动作" });
  await voice.getByRole("button", { name: "语音输入" }).click();
  const listening = page.getByRole("dialog", { name: "正在听你说训练内容" });
  await listening.getByRole("button", { name: "改用打字" }).click();

  const typing = page.getByRole("dialog", { name: "打字追加动作" });
  await expect(typing.getByText(/^写下动作、重量、次数和组数/)).toBeVisible();
  await expect(typing.getByRole("textbox", { name: "训练描述" })).toHaveValue(
    heard,
  );
  await typing.getByRole("button", { name: "生成训练记录" }).click();

  await expect(typing).toBeHidden();
  expect(parsed).toHaveLength(1);
  expect(parsed[0]).toMatchObject({ text: heard });
  await expect(
    session
      .locator('[id^="training-session-exercise-"]')
      .filter({ hasText: "杠铃卧推" }),
  ).toBeVisible();
  await expect(session.getByText("已追加 1 个动作到本次训练。")).toBeVisible();

  // Next time the drawer opens on voice again.
  await session.getByRole("button", { name: "这次训练的操作" }).click();
  await page.getByRole("button", { name: "语音追加动作" }).click();
  await expect(
    page.getByRole("dialog", { name: "语音追加动作" }),
  ).toBeVisible();
});

test("语音记录 without speech recognition: says so up front and offers 改用打字", async ({
  page,
}) => {
  await mockSpeech(page, "unsupported");
  await installEmptyAuthenticatedApp(page);

  await page.goto("/");
  const drawer = await openVoiceDrawer(page);
  await expect(
    drawer.getByText(
      "当前浏览器暂不支持语音识别，请换用支持语音识别的浏览器。",
    ),
  ).toBeVisible();
  await expect(drawer.getByRole("button", { name: "语音输入" })).toHaveCount(0);

  await drawer.getByRole("button", { name: "改用打字" }).click();
  const typing = page.getByRole("dialog", { name: "文本录入训练" });
  await expect(typing.getByRole("textbox", { name: "训练描述" })).toBeFocused();
});

/** `upper` ends at or above where `lower` starts, so it covers none of it. */
async function expectAbove(upper: Locator, lower: Locator): Promise<void> {
  const upperBox = await upper.boundingBox();
  const lowerBox = await lower.boundingBox();

  expect(upperBox).not.toBeNull();
  expect(lowerBox).not.toBeNull();
  expect((upperBox?.y ?? 0) + (upperBox?.height ?? 0)).toBeLessThanOrEqual(
    lowerBox?.y ?? 0,
  );
}
