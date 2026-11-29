import { expect, test, type Page, type Request } from "@playwright/test";

import {
  BENCH,
  CITED_SET_IDS,
  findBannedCopy,
  fulfillStream,
  installAnalysisExercises,
  LIBRARY,
  ROW,
  savedInsight,
  sse,
  structuredOutput,
  turn,
  W_NOV08,
  W_NOV15,
  W_NOV22,
  W_OCT25,
  WORKOUTS,
} from "./support/coach-mocks";
import {
  installEmptyAuthenticatedApp,
  jsonData,
} from "./support/core-ui-state-mocks";

const SESSION_KEY =
  "fitmind.assistant.session.11111111-1111-4111-8111-111111111111";

async function openCoach(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "教练", exact: true }).click();
}

async function ask(page: Page, question: string): Promise<void> {
  await page.getByRole("textbox", { name: "想问教练什么" }).fill(question);
  await page.getByRole("button", { name: "发送", exact: true }).click();
}

function bodyOf(request: Request): Record<string, unknown> {
  return request.postDataJSON() as Record<string, unknown>;
}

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

test.describe("coach page before the first question", () => {
  test("shows the first screen, sends a suggestion straight away, then turns into a conversation", async ({
    page,
  }) => {
    await installEmptyAuthenticatedApp(page);
    await installAnalysisExercises(page);
    await page.unroute("**/api/training/weekly-report-digest");
    await page.route("**/api/training/weekly-report-digest", (route) =>
      route.fulfill(jsonData({ digest: WEEKLY_DIGEST })),
    );
    const dismissed: string[] = [];
    await page.route("**/api/training/weekly-report-digests/*", (route) => {
      dismissed.push(route.request().method());
      return route.fulfill(jsonData({ dismissed: true, id: "digest-1" }));
    });
    const requests: Record<string, unknown>[] = [];
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/assistant/stream-turn**", async (route) => {
      requests.push(bodyOf(route.request()));
      if (requests.length === 1) {
        await held;
      }
      return fulfillStream(
        route,
        turn("你最近两周练了 4 次，卧推在涨。", {
          messageId: `m${requests.length}`,
        }),
      );
    });

    await openCoach(page);

    await expect(
      page.getByRole("heading", { level: 1, name: "教练" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "我的", exact: true }),
    ).toBeVisible();
    // The report takes the greeting's place; its title only restates dates.
    await expect(
      page.getByText("本周周报 · 第 47 周 · 11月17日–11月23日"),
    ).toBeVisible();
    await expect(
      page.getByText("练了 3 次，卧推又涨了 2.5 公斤。"),
    ).toBeVisible();
    await expect(page.getByText("这周练得很稳")).toHaveCount(0);
    await expect(page.getByText("想问什么都可以")).toHaveCount(0);
    // The weekly plan lives on 今天, not here.
    await expect(
      page.getByText(/本周计划/).filter({ visible: true }),
    ).toHaveCount(0);

    await page.getByRole("button", { name: "关闭本周周报" }).click();
    expect(dismissed).toEqual(["PATCH"]);
    await expect(
      page.getByText("练了 3 次，卧推又涨了 2.5 公斤。"),
    ).toHaveCount(0);
    await expect(page.getByText("想问什么都可以")).toBeVisible();
    await expect(page.getByText("我会先看你的训练记录再回答")).toBeVisible();
    const suggestions = page
      .getByRole("group", { name: "建议问题" })
      .getByRole("button");
    await expect(suggestions).toHaveText([
      "我最近练得怎么样",
      "今天练什么",
      "我是不是偏科",
      "帮我排一下下周计划",
    ]);
    // No saved answers yet, so no 收藏 in the header.
    await expect(
      page.getByRole("button", { exact: true, name: "收藏的回答" }),
    ).toHaveCount(0);
    for (const gone of [
      "主动训练洞察",
      "已保存洞察",
      "快捷问题",
      "请先在分析页选择一个重点动作",
    ]) {
      await expect(page.getByText(gone)).toHaveCount(0);
    }
    for (const gone of ["发送追问", "重试"]) {
      await expect(
        page.getByRole("button", { name: gone, exact: true }),
      ).toHaveCount(0);
    }

    await suggestions.filter({ hasText: "我最近练得怎么样" }).click();

    // Sent straight away, not just put into the field.
    await expect.poll(() => requests.length).toBe(1);
    expect(requests[0]).toMatchObject({
      message: "我最近练得怎么样",
      mode: "training_overview",
    });
    expect(requests[0]).not.toHaveProperty("exercise_id");
    await expect(
      page.getByRole("textbox", { name: "想问教练什么" }),
    ).toHaveValue("");

    // While the answer is on its way: compact header, 新对话 disabled, dots.
    await expect(
      page.getByRole("heading", { level: 1, name: "教练" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "新对话" })).toBeDisabled();
    await expect(page.getByText("正在整理回答")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "我的", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByText("想问什么都可以")).toHaveCount(0);

    release();
    await expect(
      page.getByText("你最近两周练了 4 次，卧推在涨。"),
    ).toBeVisible();
    await expect(page.getByText("正在整理回答")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "新对话" })).toBeEnabled();

    // No plan line in the conversation either.
    await expect(
      page.getByText(/本周计划/).filter({ visible: true }),
    ).toHaveCount(0);

    await page.getByRole("button", { name: "新对话" }).click();
    await expect(page.getByText("想问什么都可以")).toBeVisible();

    // With an exercise picked on 进展, its question replaces the broad one.
    await page.getByRole("button", { name: "进展", exact: true }).click();
    await page
      .getByRole("group", { name: "选择动作" })
      .getByRole("button", { name: "杠铃划船", exact: true })
      .click();
    await page.getByRole("button", { name: "教练", exact: true }).click();
    await expect(suggestions).toHaveText([
      "我最近练得怎么样",
      "今天练什么",
      "杠铃划船最近有进步吗",
      "帮我排一下下周计划",
    ]);
    await suggestions.filter({ hasText: "杠铃划船最近有进步吗" }).click();
    await expect.poll(() => requests.length).toBe(2);
    expect(requests[1]).toMatchObject({
      exercise_id: ROW,
      message: "杠铃划船最近有进步吗",
      mode: "exercise_progress",
    });

    // 今天练什么 and 偏科 carry their own modes.
    await page.getByRole("button", { name: "新对话" }).click();
    await suggestions.filter({ hasText: "今天练什么" }).click();
    await expect.poll(() => requests.length).toBe(3);
    expect(requests[2]).toMatchObject({
      mode: "next_training_focus",
      message: "今天练什么",
    });
  });

  test("the first screen fits a short phone: nothing scrolls and the questions sit right above the input", async ({
    page,
  }) => {
    await page.setViewportSize({ height: 667, width: 375 });
    await installEmptyAuthenticatedApp(page);
    // The busiest first screen: a weekly report and saved answers.
    await page.unroute("**/api/training/weekly-report-digest");
    await page.route("**/api/training/weekly-report-digest", (route) =>
      route.fulfill(jsonData({ digest: WEEKLY_DIGEST })),
    );
    await page.unroute("**/api/assistant/insights");
    await page.route("**/api/assistant/insights", (route) =>
      route.fulfill(
        jsonData({ items: [savedInsight("ins-1", "m-1", "上周训练报告")] }),
      ),
    );

    await openCoach(page);
    await expect(page.getByText(WEEKLY_DIGEST.summary)).toBeVisible();
    await expect(
      page.getByRole("button", { exact: true, name: "收藏的回答" }),
    ).toBeVisible();

    const input = page.getByRole("textbox", { name: "想问教练什么" });
    const layout = await input.evaluate((field) => {
      const bar = field.closest("form")?.getBoundingClientRect();
      const rows = document.querySelectorAll('[aria-label="建议问题"] button');
      const lastRow = rows[rows.length - 1]?.getBoundingClientRect();

      return {
        gap: bar && lastRow ? bar.top - lastRow.bottom : Number.NaN,
        overflow: document.documentElement.scrollHeight - window.innerHeight,
      };
    });
    expect(layout.overflow).toBeLessThanOrEqual(0);
    expect(layout.gap).toBeGreaterThanOrEqual(0);
    expect(layout.gap).toBeLessThanOrEqual(40);
  });

  test("in a long conversation the header with 收藏 and 新对话 stays on top", async ({
    page,
  }) => {
    await page.setViewportSize({ height: 667, width: 375 });
    await installEmptyAuthenticatedApp(page);
    await page.addInitScript(
      ([key]) => window.localStorage.setItem(key ?? "", "session-coach"),
      [SESSION_KEY],
    );
    await page.unroute("**/api/assistant/insights");
    await page.route("**/api/assistant/insights", (route) =>
      route.fulfill(
        jsonData({ items: [savedInsight("ins-1", "m-1", "上周训练报告")] }),
      ),
    );
    await page.route("**/api/assistant/sessions/*/messages", (route) =>
      route.fulfill(
        jsonData({
          messages: Array.from({ length: 6 }, (_, index) => [
            {
              created_at: "2026-11-22T12:00:00.000Z",
              id: `u${index}`,
              role: "user",
              text: `第 ${index + 1} 个问题`,
            },
            {
              created_at: "2026-11-22T12:00:05.000Z",
              id: `a${index}`,
              role: "assistant",
              structured_output: structuredOutput({
                intent: "knowledge",
                messageId: `a${index}`,
              }),
              text: "组间休息两到三分钟就行。\n大重量的复合动作休息久一点，三到五分钟。\n小肌群的孤立动作一分钟左右。",
            },
          ]).flat(),
        }),
      ),
    );

    await openCoach(page);
    const header = page
      .locator("header")
      .filter({ has: page.getByRole("button", { name: "新对话" }) });
    await expect(
      header.getByRole("button", { exact: true, name: "收藏的回答" }),
    ).toBeVisible();

    const scrolled = await page.evaluate(() => {
      const room = document.documentElement.scrollHeight - window.innerHeight;
      window.scrollTo(0, Math.floor(room / 2));
      return room;
    });
    expect(scrolled).toBeGreaterThan(300);
    await expect.poll(async () => (await header.boundingBox())?.y).toBe(0);
    await expect(
      header.getByRole("button", { name: "新对话" }),
    ).toBeInViewport();
  });
});

/** A cited workout deleted since the answer: its read is a 404. */
const W_GONE = "11110000-0000-4000-8000-0000000000ff";

test.describe("evidence under an answer", () => {
  test("reads the cited workouts on first open, labels them, and retries only the failed one", async ({
    page,
  }) => {
    await installEmptyAuthenticatedApp(page);
    const workoutReads = new Map<string, number>();
    let exercisesAvailable = false;
    let libraryReadsAfterOpen = 0;

    await page.unroute("**/api/exercises**");
    await page.route("**/api/exercises**", (route) => {
      if (exercisesAvailable) {
        libraryReadsAfterOpen += 1;
      }
      // The app's own first load comes back empty, so the evidence has to
      // fetch the names itself when it opens.
      return route.fulfill(
        jsonData({ items: exercisesAvailable ? LIBRARY : [] }),
      );
    });
    await page.route("**/api/workouts/*", (route) => {
      const id =
        new URL(route.request().url()).pathname.split("/").at(-1) ?? "";
      const count = (workoutReads.get(id) ?? 0) + 1;
      workoutReads.set(id, count);

      if (id === W_NOV15 && count === 1) {
        return route.fulfill(
          jsonData("Workout detail is unavailable right now.", 503),
        );
      }

      const found = WORKOUTS[id];
      return route.fulfill(
        found
          ? jsonData({ workout: found })
          : jsonData("Workout not found.", 404),
      );
    });
    await page.route("**/api/assistant/stream-turn**", (route) =>
      fulfillStream(
        route,
        turn("卧推这四周从 72.5 涨到 77.5 公斤。\n划船稳定在 60 公斤。", {
          faithfulness: { status: "verified", unverifiedClaims: [] },
          limitations: ["只统计已经保存的训练。"],
          messageId: "m-evidence",
          setIds: CITED_SET_IDS,
          workoutIds: [W_NOV22, W_NOV08, W_OCT25, W_NOV22, W_NOV15, W_GONE],
        }),
      ),
    );

    await openCoach(page);
    await ask(page, "我卧推最近怎么样");

    // Two paragraphs, 8 apart, then the capsule counting distinct workouts.
    await expect(page.getByText("划船稳定在 60 公斤。")).toBeVisible();
    const pill = page.getByRole("button", {
      name: "数字已核对 · 依据 5 次训练",
    });
    await expect(pill).toHaveAttribute("aria-expanded", "false");
    // Nothing is read until the evidence is opened.
    expect(workoutReads.size).toBe(0);

    exercisesAvailable = true;
    await pill.click();
    await expect(pill).toHaveAttribute("aria-expanded", "true");
    const evidence = page.getByTestId("answer-evidence");

    await expect(
      evidence.getByText("杠铃卧推 77.5 kg × 5 · 2 组，75 kg × 6"),
    ).toBeVisible();
    await expect(evidence.getByText("杠铃划船 60 kg × 8")).toBeVisible();
    await expect(evidence.getByText("杠铃卧推 75 kg × 5")).toBeVisible();
    // Cited as a whole, a workout says what it held.
    await expect(evidence.getByText("杠铃深蹲 · 2 组")).toBeVisible();
    // A deleted workout is said once, and is not a failed read.
    await expect(evidence.getByText("另有 1 次训练已经删除")).toBeVisible();
    await expect(evidence.getByText("依据没加载出来")).toBeVisible();
    // The source line waits until every workout is in.
    await expect(evidence.getByText(/^来源：/)).toHaveCount(0);

    await evidence.getByRole("button", { name: "再试一次" }).click();
    await expect(evidence.getByText("杠铃卧推 72.5 kg × 5")).toBeVisible();
    await expect(evidence.getByText("依据没加载出来")).toHaveCount(0);
    await expect(
      evidence.getByText(
        "来源：杠铃卧推、杠铃划船 · 10月25日–11月22日 · 4 次训练",
      ),
    ).toBeVisible();
    await expect(evidence.getByText("只统计已经保存的训练。")).toBeVisible();

    // Newest workout first.
    await expect(evidence.locator("div > span:first-child")).toHaveText([
      "11月22日",
      "11月15日",
      "11月8日",
      "10月25日",
    ]);
    // Only the failed workout was read twice; the names were read once.
    expect(Object.fromEntries(workoutReads)).toEqual({
      [W_NOV22]: 1,
      [W_NOV08]: 1,
      [W_OCT25]: 1,
      [W_NOV15]: 2,
      [W_GONE]: 1,
    });
    expect(libraryReadsAfterOpen).toBe(1);
    // Tool names and calculation rules never show.
    await expect(
      page.getByText(/get_exercise_progress|best_set_weight/),
    ).toHaveCount(0);

    // Closing and opening again uses what is already loaded.
    await pill.click();
    await expect(evidence).toHaveCount(0);
    await pill.click();
    await expect(
      page.getByTestId("answer-evidence").getByText(/^来源：/),
    ).toBeVisible();
    expect(workoutReads.get(W_NOV22)).toBe(1);
  });

  test("a restored conversation shows the knowledge, plain, flagged and safety rows", async ({
    page,
  }) => {
    await installEmptyAuthenticatedApp(page);
    await page.addInitScript(
      ([key]) => window.localStorage.setItem(key ?? "", "session-coach"),
      [SESSION_KEY],
    );
    const assistantMessage = (
      id: string,
      text: string,
      output: ReturnType<typeof structuredOutput>,
    ) => ({
      created_at: "2026-11-22T12:00:05.000Z",
      id,
      role: "assistant",
      structured_output: output,
      text,
    });
    const userMessage = (id: string, text: string) => ({
      created_at: "2026-11-22T12:00:00.000Z",
      id,
      role: "user",
      text,
    });
    await page.route("**/api/assistant/sessions/*/messages", (route) =>
      route.fulfill(
        jsonData({
          messages: [
            userMessage("u1", "什么是渐进超负荷"),
            assistantMessage(
              "a1",
              "渐进超负荷就是一点点加重量或次数。",
              structuredOutput({
                faithfulness: { status: "verified", unverifiedClaims: [] },
                intent: "knowledge",
                messageId: "a1",
                sources: [{ id: "k1", title: "渐进超负荷入门" }],
              }),
            ),
            userMessage("u2", "休息多久合适"),
            assistantMessage(
              "a2",
              "组间休息两到三分钟就行。",
              structuredOutput({
                faithfulness: { status: "verified", unverifiedClaims: [] },
                intent: "knowledge",
                messageId: "a2",
              }),
            ),
            userMessage("u3", "我卧推最好多少"),
            assistantMessage(
              "a3",
              "你卧推最好做到 92.5 公斤，做了 3 组。",
              structuredOutput({
                faithfulness: {
                  status: "flagged",
                  unverifiedClaims: ["92.5", "3"],
                },
                messageId: "a3",
                setIds: ["s1"],
                workoutIds: [W_NOV22],
              }),
            ),
            userMessage("u4", "我膝盖疼还能练腿吗"),
            assistantMessage(
              "a4",
              "听起来这可能涉及疼痛、伤病或医疗判断。",
              structuredOutput({
                intent: "unsupported",
                messageId: "a4",
                safety: true,
              }),
            ),
          ],
          session_id: "session-coach",
        }),
      ),
    );
    await page.route("**/api/workouts/*", (route) =>
      route.fulfill(jsonData({ workout: WORKOUTS[W_NOV22] })),
    );

    await openCoach(page);

    const answers = page.locator("[data-role=coach-answer]");
    await expect(answers).toHaveCount(4);

    const knowledge = answers.nth(0).getByRole("button", {
      name: "数字已核对 · 参考 1 篇资料",
    });
    await knowledge.click();
    await expect(
      answers.nth(0).getByText("参考：渐进超负荷入门"),
    ).toBeVisible();

    // Nothing to open: a plain label, not a button.
    await expect(
      answers.nth(1).getByText("数字已核对", { exact: true }),
    ).toBeVisible();
    await expect(
      answers.nth(1).getByRole("button", { name: /数字已核对/ }),
    ).toHaveCount(0);

    const flagged = answers
      .nth(2)
      .getByRole("button", { name: "有 2 处数字待核" });
    await flagged.click();
    await expect(
      answers.nth(2).getByText("这几个数字没在你的记录里对上：92.5、3"),
    ).toBeVisible();
    await expect(
      answers.nth(2).getByText("11月22日", { exact: true }),
    ).toBeVisible();

    // The safety answer: banner on top, no evidence row at all.
    await expect(answers.nth(3).getByText("这类情况先看医生")).toBeVisible();
    await expect(answers.nth(3).getByText(/数字已核对|数字待核/)).toHaveCount(
      0,
    );
    await expect(page.getByText("这类情况先看医生")).toHaveCount(1);
  });
});

test("a medical question gets the see-a-doctor banner and no evidence row", async ({
  page,
}) => {
  await installEmptyAuthenticatedApp(page);
  await page.route("**/api/assistant/stream-turn**", (route) =>
    fulfillStream(
      route,
      turn(
        "听起来这可能涉及疼痛、伤病或医疗判断。\n请优先停止训练并尽快就医。",
        {
          intent: "unsupported",
          limitations: ["这是安全边界提示，不是医疗诊断。"],
          messageId: "m-safety",
          safety: true,
        },
      ),
    ),
  );

  await openCoach(page);
  await ask(page, "我膝盖疼还能练腿吗");

  const answer = page.locator("[data-role=coach-answer]");
  await expect(answer.getByText("请优先停止训练并尽快就医。")).toBeVisible();
  // The banner comes first, above the text.
  await expect(answer.locator("p").first()).toHaveText("这类情况先看医生");
  await expect(answer.getByText(/数字已核对|数字待核/)).toHaveCount(0);
});

test.describe("an answer that does not finish", () => {
  test("keeps the text so far and 再试一次 sends the same question without repeating it", async ({
    page,
  }) => {
    await installEmptyAuthenticatedApp(page);
    const requests: Record<string, unknown>[] = [];
    await page.route("**/api/assistant/stream-turn**", (route) => {
      requests.push(bodyOf(route.request()));

      return fulfillStream(
        route,
        requests.length === 1
          ? [
              sse("session", { session_id: "session-coach" }),
              sse("state", { state: "answering" }),
              sse("answer_delta", { text: "卧推这四周从 72.5" }),
              sse("error", {
                code: "AGENT_ERROR",
                message: "Next-week-plan agent failed.",
              }),
            ].join("")
          : turn("卧推这四周从 72.5 涨到 77.5 公斤。", {
              messageId: "m-retry",
            }),
      );
    });

    await openCoach(page);
    await ask(page, "我卧推最近怎么样");

    await expect(
      page.getByText("卧推这四周从 72.5", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("这次没答完")).toBeVisible();
    await expect(page.getByText(/agent failed/)).toHaveCount(0);

    await page.getByRole("button", { name: "再试一次" }).click();

    await expect(
      page.getByText("卧推这四周从 72.5 涨到 77.5 公斤。"),
    ).toBeVisible();
    await expect(page.getByText("这次没答完")).toHaveCount(0);
    expect(requests).toHaveLength(2);
    expect(requests[1]).toMatchObject({
      message: requests[0]?.["message"],
      mode: requests[0]?.["mode"],
      session_id: "session-coach",
    });
    // One question, one answer: the retry neither repeats the question nor
    // leaves the broken answer beside the new one.
    await expect(page.locator("[data-role=user-message]")).toHaveCount(1);
    await expect(page.locator("[data-role=coach-answer]")).toHaveCount(1);
    await expect(
      page.getByText("卧推这四周从 72.5", { exact: true }),
    ).toHaveCount(0);
  });

  test("429 answers say how long to wait, or that today's questions are used up", async ({
    page,
  }) => {
    await installEmptyAuthenticatedApp(page);
    const replies = [
      { code: "RATE_LIMITED", details: { retry_after_seconds: 12 } },
      { code: "RATE_LIMITED" },
      { code: "AI_QUOTA_EXCEEDED", details: { retry_after_seconds: 3600 } },
    ];
    let index = 0;
    await page.route("**/api/assistant/stream-turn**", (route) => {
      const reply = replies[index] ?? replies[0];
      index += 1;

      return route.fulfill({
        body: JSON.stringify({
          error: { ...reply, message: "Too many requests." },
          ok: false,
        }),
        contentType: "application/json",
        status: 429,
      });
    });

    await openCoach(page);
    await ask(page, "我卧推最近怎么样");
    await expect(page.getByText("问得有点快，约 12 秒后再试。")).toBeVisible();

    await page.getByRole("button", { name: "再试一次" }).click();
    await expect(page.getByText("问得有点快，稍等片刻再试。")).toBeVisible();

    await page.getByRole("button", { name: "再试一次" }).click();
    await expect(
      page.getByText("今天的提问次数用完了，明天再来。"),
    ).toBeVisible();
    await expect(page.getByText("Too many requests.")).toHaveCount(0);
    await expect(page.locator("[data-role=user-message]")).toHaveCount(1);
  });
});

test.describe("saved answers", () => {
  test("收藏 turns into 已收藏, the header opens the list mid-conversation, and deleting asks first and waits for the server", async ({
    context,
    page,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await installEmptyAuthenticatedApp(page);
    let items = [savedInsight("ins-old", "m-old", "上周训练报告")];
    const posted: Record<string, unknown>[] = [];
    const deleted: string[] = [];
    let failNextDelete = true;

    await page.unroute("**/api/assistant/insights");
    await page.route("**/api/assistant/insights", (route) => {
      if (route.request().method() === "POST") {
        const body = bodyOf(route.request());
        posted.push(body);
        const created = savedInsight(
          "ins-new",
          String(body["message_id"]),
          "本周训练报告",
        );
        items = [created, ...items];
        return route.fulfill({ ...jsonData(created), status: 201 });
      }
      return route.fulfill(jsonData({ items }));
    });
    await page.route("**/api/assistant/insights/*", (route) => {
      const id =
        new URL(route.request().url()).pathname.split("/").at(-1) ?? "";
      deleted.push(`${route.request().method()} ${id}`);
      if (failNextDelete) {
        failNextDelete = false;
        return route.fulfill(jsonData("Saved insight deletion failed.", 500));
      }
      items = items.filter((item) => item.id !== id);
      return route.fulfill(jsonData({ deleted: true, id }));
    });
    await page.route("**/api/assistant/stream-turn**", (route) =>
      fulfillStream(
        route,
        turn("这周练了 3 次，卧推稳定在 77.5 公斤。", {
          faithfulness: { status: "verified", unverifiedClaims: [] },
          intent: "weekly_report",
          messageId: "m-week",
          setIds: ["s1"],
          workoutIds: [W_NOV22],
        }),
      ),
    );

    await openCoach(page);
    const entry = page.getByRole("button", { exact: true, name: "收藏的回答" });
    await expect(entry).toHaveText("收藏");

    await ask(page, "这周练得怎么样");
    const save = page.getByRole("button", { name: "收藏", exact: true });
    await save.click();
    const saved = page.getByRole("button", { name: "已收藏" });
    await expect(saved).toBeDisabled();
    expect(posted).toEqual([{ message_id: "m-week" }]);
    // The button says it; no toast repeats it.
    await expect(
      page.getByRole("status").filter({ hasText: "收藏" }),
    ).toHaveCount(0);

    await page.getByRole("button", { name: "复制", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("已复制");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
      "这周练了 3 次",
    );

    // Still in the conversation: the header's 收藏 opens the list.
    await expect(page.getByRole("button", { name: "新对话" })).toBeVisible();
    await entry.click();

    const list = page.getByRole("dialog", { exact: true, name: "收藏的回答" });
    await expect(list.getByText("本周训练报告", { exact: true })).toBeVisible();
    await expect(list.getByText("上周训练报告", { exact: true })).toBeVisible();
    await list.getByText("上周训练报告", { exact: true }).click();
    await expect(list.getByText(/上周训练报告的全文/)).toBeVisible();

    await list.getByRole("button", { name: "上周训练报告 更多操作" }).click();
    const menu = page.getByRole("dialog", { name: "上周训练报告" });
    await menu.getByRole("button", { name: "删除这条收藏" }).click();
    // Second step before anything is sent.
    const confirm = page.getByRole("dialog", { name: "删除这条收藏？" });
    await expect(confirm).toBeVisible();
    expect(deleted).toEqual([]);

    await confirm.getByRole("button", { name: "删除这条收藏" }).click();
    await expect(page.getByRole("status")).toHaveText(
      "没删掉，这条收藏还在，稍后再试",
    );
    await expect(list.getByText("上周训练报告", { exact: true })).toBeVisible();

    await list.getByRole("button", { name: "上周训练报告 更多操作" }).click();
    await page
      .getByRole("dialog", { name: "上周训练报告" })
      .getByRole("button", { name: "删除这条收藏" })
      .click();
    await page
      .getByRole("dialog", { name: "删除这条收藏？" })
      .getByRole("button", { name: "删除这条收藏" })
      .click();
    await expect(list.getByText("上周训练报告", { exact: true })).toHaveCount(
      0,
    );
    expect(deleted).toEqual(["DELETE ins-old", "DELETE ins-old"]);

    await list.getByRole("button", { name: "关闭收藏的回答" }).click();
    await expect(entry).toBeVisible();
    await expect(
      page.getByText("这周练了 3 次，卧推稳定在 77.5 公斤。"),
    ).toBeVisible();
  });

  test("a failed save says so and leaves 收藏 to try again", async ({
    page,
  }) => {
    await installEmptyAuthenticatedApp(page);
    await page.unroute("**/api/assistant/insights");
    await page.route("**/api/assistant/insights", (route) =>
      route.request().method() === "POST"
        ? route.fulfill(jsonData("Saved insight write failed.", 500))
        : route.fulfill(jsonData({ items: [] })),
    );
    await page.route("**/api/assistant/stream-turn**", (route) =>
      fulfillStream(
        route,
        turn("这周练了 3 次。", {
          intent: "weekly_report",
          messageId: "m-week",
        }),
      ),
    );

    await openCoach(page);
    await ask(page, "这周练得怎么样");
    await page.getByRole("button", { name: "收藏", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("没收藏上，稍后再试");
    await expect(
      page.getByRole("button", { name: "收藏", exact: true }),
    ).toBeEnabled();
  });
});

test.describe("planning next week", () => {
  test("with a training profile the plan is asked for straight away", async ({
    page,
  }) => {
    await installEmptyAuthenticatedApp(page, {
      athleteProfile: {
        availableEquipment: ["barbell", "dumbbell"],
        goal: "strength",
        injuryConstraints: [],
        weeklyDays: 4,
      },
    });
    const requests: Record<string, unknown>[] = [];
    await page.route("**/api/assistant/stream-turn**", (route) => {
      requests.push(bodyOf(route.request()));
      return fulfillStream(
        route,
        turn("排好了。", {
          intent: "next_week_plan",
          messageId: `p${requests.length}`,
        }),
      );
    });

    await openCoach(page);
    await page.getByRole("button", { name: "帮我排一下下周计划" }).click();

    await expect.poll(() => requests.length).toBe(1);
    expect(requests[0]).toMatchObject({
      message: "帮我排一下下周计划",
      mode: "next_week_plan",
      plan_preferences: {
        available_equipment: ["barbell", "dumbbell"],
        focus_areas: [],
        readiness: "ready",
        session_duration_minutes: 60,
        weekly_days: 4,
      },
    });
    await expect(page.getByRole("dialog", { name: "排下周计划" })).toHaveCount(
      0,
    );
    await expect(page.locator("[data-role=user-message]")).toHaveText(
      "帮我排一下下周计划",
    );

    // A typed request takes the same path.
    await ask(page, "帮我做一个下周训练计划");
    await expect.poll(() => requests.length).toBe(2);
    expect(requests[1]).toMatchObject({
      message: "帮我做一个下周训练计划",
      mode: "next_week_plan",
      plan_preferences: { weekly_days: 4 },
    });
  });

  test("without a profile the settings sheet opens first", async ({ page }) => {
    await installEmptyAuthenticatedApp(page, { athleteProfile: null });
    const requests: Record<string, unknown>[] = [];
    await page.route("**/api/assistant/stream-turn**", (route) => {
      requests.push(bodyOf(route.request()));
      return fulfillStream(
        route,
        turn("排好了。", { intent: "next_week_plan", messageId: "p1" }),
      );
    });

    await openCoach(page);
    await page.getByRole("button", { name: "帮我排一下下周计划" }).click();

    const sheet = page.getByRole("dialog", { name: "排下周计划" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText(/还没有训练档案/)).toBeVisible();
    expect(requests).toHaveLength(0);

    await sheet.getByRole("button", { name: "5 天" }).click();
    await sheet.getByRole("button", { name: "哑铃" }).click();
    await sheet.getByRole("button", { name: "开始排计划" }).click();

    await expect.poll(() => requests.length).toBe(1);
    expect(requests[0]).toMatchObject({
      message: "帮我排一下下周计划",
      mode: "next_week_plan",
      plan_preferences: {
        available_equipment: ["bodyweight", "dumbbell"],
        weekly_days: 5,
      },
    });
    await expect(page.locator("[data-role=user-message]")).toHaveText(
      "帮我排一下下周计划",
    );
  });

  test("the draft reads plainly; 调整 edits it and 设为本周计划 sends the edited plan", async ({
    page,
  }) => {
    await installEmptyAuthenticatedApp(page);
    const accepted: Record<string, unknown>[] = [];
    await page.route("**/api/planned-workouts", (route) => {
      const body = bodyOf(route.request());
      accepted.push(body);
      return route.fulfill({
        ...jsonData({
          plannedWorkout: {
            createdAt: "2026-11-24T00:00:00.000Z",
            endDate: String(body["endDate"]),
            id: "plan-1",
            plan: body["plan"],
            sourceMessageId: "m-plan",
            startDate: String(body["startDate"]),
            status: "active",
            updatedAt: "2026-11-24T00:00:00.000Z",
          },
        }),
        status: 201,
      });
    });
    const plan = {
      strategy: "consolidate",
      exercises: [
        {
          alternatives: [
            {
              equipment: "dumbbell",
              exercise_id: "dddd4444-4444-4444-8444-444444444444",
              exercise_name: "哑铃卧推",
              movement_pattern: "horizontal_push",
              primary_muscles: ["chest"],
              rest_seconds: 90,
            },
          ],
          basis: "最近 4 次最好 77.5 公斤，先稳住。",
          equipment: "barbell",
          exercise_id: BENCH,
          exercise_name: "杠铃卧推",
          movement_pattern: "horizontal_push",
          primary_muscles: ["chest"],
          rep_max: 8,
          rep_min: 5,
          rest_seconds: 120,
          sets: 3,
          target_weight_kg: 77.5,
        },
        {
          basis: "还没有这个动作的记录。",
          equipment: "barbell",
          exercise_id: ROW,
          exercise_name: "杠铃划船",
          movement_pattern: "horizontal_pull",
          primary_muscles: ["back"],
          rep_max: 10,
          rep_min: 8,
          rest_seconds: 90,
          sets: 3,
          target_weight_kg: null,
        },
      ],
      notes: ["感觉疲劳时减一组。"],
    };
    await page.route("**/api/assistant/stream-turn**", (route) =>
      fulfillStream(
        route,
        turn("下周先巩固。", {
          intent: "next_week_plan",
          messageId: "m-plan",
          plan,
        }),
      ),
    );

    await openCoach(page);
    await ask(page, "下周怎么练");

    await expect(
      page.getByRole("heading", { name: "下周 2 个动作" }),
    ).toBeVisible();
    await expect(page.getByText("巩固 · 控制疲劳")).toBeVisible();
    await expect(page.getByText("目标 77.5")).toBeVisible();
    await expect(page.getByText("沿用上次重量")).toBeVisible();
    await expect(page.getByText("3 组 × 5~8 次")).toBeVisible();
    await expect(page.getByText("感觉疲劳时减一组。")).toBeVisible();
    // Plain until 调整.
    await expect(page.getByRole("spinbutton")).toHaveCount(0);

    await page.getByRole("button", { name: "调整", exact: true }).click();
    await expect(page.getByRole("button", { name: "完成调整" })).toBeVisible();
    await expect(
      page.getByRole("combobox", { name: "杠铃卧推 换动作" }),
    ).toBeVisible();
    await expect(
      page.getByRole("combobox", { name: "杠铃划船 换动作" }),
    ).toHaveCount(0);
    await page.getByRole("spinbutton", { name: "杠铃卧推 组数" }).fill("5");
    await expect(page.getByText("5 组 × 5~8 次")).toBeVisible();
    await page.getByRole("button", { name: "完成调整" }).click();

    await page.getByRole("button", { name: "设为本周计划" }).click();
    await expect(
      page.getByRole("button", { name: "已设为本周计划" }),
    ).toBeDisabled();
    expect(accepted).toHaveLength(1);
    const sentPlan = accepted[0]?.["plan"] as {
      exercises: Array<Record<string, unknown>>;
    };
    expect(sentPlan.exercises[0]).toMatchObject({
      exercise_name: "杠铃卧推",
      sets: 5,
    });
    expect(sentPlan.exercises[1]).toMatchObject({
      exercise_name: "杠铃划船",
      sets: 3,
    });
    await expect(
      page.getByRole("button", { name: "调整", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("status").filter({ hasText: "已设为本周计划" }),
    ).toHaveCount(0);
  });
});

test("no English, AI or developer words anywhere on the coach page", async ({
  context,
  page,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await installEmptyAuthenticatedApp(page);
  await page.unroute("**/api/exercises**");
  await page.route("**/api/exercises**", (route) =>
    route.fulfill(jsonData({ items: LIBRARY })),
  );
  await page.unroute("**/api/assistant/insights");
  await page.route("**/api/assistant/insights", (route) =>
    route.fulfill(
      jsonData({ items: [savedInsight("ins-1", "m-old", "本周训练报告")] }),
    ),
  );
  await page.route("**/api/workouts/*", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1) ?? "";
    return route.fulfill(
      jsonData({ workout: WORKOUTS[id] ?? WORKOUTS[W_NOV22] }),
    );
  });
  await page.route("**/api/assistant/stream-turn**", (route) =>
    fulfillStream(
      route,
      turn("卧推这四周从 72.5 涨到 77.5 kg。", {
        faithfulness: { status: "flagged", unverifiedClaims: ["92.5"] },
        intent: "weekly_report",
        limitations: ["只统计已经保存的训练。"],
        messageId: "m-scan",
        setIds: CITED_SET_IDS,
        sources: [{ id: "k1", title: "渐进超负荷入门" }],
        workoutIds: [W_NOV22, W_NOV08, W_OCT25, W_NOV15],
      }),
    ),
  );

  await openCoach(page);
  await expect(page.getByText("想问什么都可以")).toBeVisible();
  expect(await findBannedCopy(page), "before the first question").toEqual([]);

  await ask(page, "我卧推最近怎么样");
  await expect(
    page.getByRole("button", { name: "收藏", exact: true }),
  ).toBeVisible();
  expect(await findBannedCopy(page), "a finished answer").toEqual([]);

  await page.getByRole("button", { name: "有 1 处数字待核" }).click();
  await expect(
    page.getByTestId("answer-evidence").getByText(/^来源：/),
  ).toBeVisible();
  expect(await findBannedCopy(page), "opened evidence").toEqual([]);

  await page.getByRole("button", { name: "新对话" }).click();
  await page.getByRole("button", { exact: true, name: "收藏的回答" }).click();
  await expect(
    page
      .getByRole("dialog", { exact: true, name: "收藏的回答" })
      .getByText("本周训练报告", { exact: true }),
  ).toBeVisible();
  expect(await findBannedCopy(page), "saved answers").toEqual([]);
});

test.describe("after review", () => {
  test("an unfinished answer keeps its mark after the next question, and list lines read as bullets", async ({
    page,
  }) => {
    await installEmptyAuthenticatedApp(page);
    let calls = 0;
    await page.route("**/api/assistant/stream-turn**", (route) => {
      calls += 1;

      return fulfillStream(
        route,
        calls === 1
          ? [
              sse("session", { session_id: "session-coach" }),
              sse("state", { state: "answering" }),
              sse("answer_delta", { text: "卧推这四周从 72.5" }),
              sse("error", { code: "AGENT_ERROR", message: "agent failed" }),
            ].join("")
          : turn("今天练腿。\n- 深蹲 3 组\n- 腿举 3 组", {
              messageId: "m-legs",
            }),
      );
    });

    await openCoach(page);
    await ask(page, "我卧推最近怎么样");
    await expect(page.getByText("这次没答完")).toBeVisible();

    // Asked something else instead of 再试一次.
    await ask(page, "今天练什么");
    await expect(page.getByText("腿举 3 组", { exact: true })).toBeVisible();

    // The half answer still says it did not finish; only the last answer
    // could be sent again, and that one finished.
    const answers = page.locator("[data-role=coach-answer]");
    await expect(answers).toHaveCount(2);
    await expect(answers.nth(0).getByText("这次没答完")).toBeVisible();
    await expect(page.getByRole("button", { name: "再试一次" })).toHaveCount(0);
    await expect(answers.nth(1).getByText("这次没答完")).toHaveCount(0);

    // 「- 」 lines show as bullets, not hyphens.
    await expect(
      answers.nth(1).getByText("深蹲 3 组", { exact: true }),
    ).toBeVisible();
    await expect(answers.nth(1)).not.toContainText("- 深蹲");
  });

  test("saved answers that could not be read still have an entry that retries", async ({
    page,
  }) => {
    await installEmptyAuthenticatedApp(page);
    let isAvailable = false;
    let readsAfterRecovery = 0;
    await page.unroute("**/api/assistant/insights");
    await page.route("**/api/assistant/insights", (route) => {
      if (!isAvailable) {
        return route.fulfill(jsonData("Saved insights are unavailable.", 503));
      }

      readsAfterRecovery += 1;
      return route.fulfill(
        jsonData({ items: [savedInsight("ins-1", "m-1", "上周训练报告")] }),
      );
    });

    await openCoach(page);
    // Saves that could not be read still get the entry.
    const entry = page.getByRole("button", { exact: true, name: "收藏的回答" });
    await expect(entry).toHaveText("收藏");
    await entry.click();

    const list = page.getByRole("dialog", { exact: true, name: "收藏的回答" });
    await expect(
      list.getByText("收藏没加载出来。你收藏的回答都还在，再试一次就好。"),
    ).toBeVisible();
    isAvailable = true;
    await list.getByRole("button", { name: "再试一次" }).click();
    await expect(list.getByText("上周训练报告", { exact: true })).toBeVisible();
    expect(readsAfterRecovery).toBe(1);
  });

  test("新对话 waits while the profile is read, so the plan request stays in this conversation", async ({
    page,
  }) => {
    await installEmptyAuthenticatedApp(page, {
      athleteProfile: {
        availableEquipment: ["barbell"],
        goal: "strength",
        injuryConstraints: [],
        weeklyDays: 3,
      },
    });
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/athlete-profile", async (route) => {
      if (route.request().method() === "GET") {
        await held;
      }
      return route.fallback();
    });
    const requests: Record<string, unknown>[] = [];
    await page.route("**/api/assistant/stream-turn**", (route) => {
      requests.push(bodyOf(route.request()));
      return fulfillStream(
        route,
        turn("好的。", { messageId: `m${requests.length}` }),
      );
    });

    await openCoach(page);
    await ask(page, "我最近练得怎么样");
    await expect(page.getByText("好的。")).toBeVisible();

    await ask(page, "帮我排一下下周计划");
    const newConversation = page.getByRole("button", { name: "新对话" });
    await expect(newConversation).toBeDisabled();

    release();
    await expect.poll(() => requests.length).toBe(2);
    expect(requests[1]).toMatchObject({
      mode: "next_week_plan",
      session_id: "session-coach",
    });
    await expect(newConversation).toBeEnabled();
  });

  test("a restored draft that became this week's plan says so", async ({
    page,
  }) => {
    await installEmptyAuthenticatedApp(page);
    await page.addInitScript(
      ([key]) => window.localStorage.setItem(key ?? "", "session-coach"),
      [SESSION_KEY],
    );
    const plan = {
      strategy: "consolidate",
      exercises: [
        {
          basis: "最近 4 次最好 77.5 公斤，先稳住。",
          equipment: "barbell",
          exercise_id: BENCH,
          exercise_name: "杠铃卧推",
          movement_pattern: "horizontal_push",
          primary_muscles: ["chest"],
          rep_max: 8,
          rep_min: 5,
          rest_seconds: 120,
          sets: 3,
          target_weight_kg: 77.5,
        },
      ],
      notes: [],
    };
    await page.route("**/api/assistant/sessions/*/messages", (route) =>
      route.fulfill(
        jsonData({
          messages: [
            {
              created_at: "2026-11-24T08:00:00.000Z",
              id: "u-plan",
              role: "user",
              text: "帮我排一下下周计划",
            },
            {
              created_at: "2026-11-24T08:00:05.000Z",
              id: "m-plan",
              role: "assistant",
              structured_output: structuredOutput({
                intent: "next_week_plan",
                messageId: "m-plan",
                plan,
              }),
              text: "下周先巩固。",
            },
          ],
        }),
      ),
    );
    await page.unroute("**/api/planned-workouts/current");
    await page.route("**/api/planned-workouts/current", (route) =>
      route.fulfill(
        jsonData({
          plannedWorkout: {
            adherence: {
              exercise_adherence_ratio: 0,
              exercises: [
                {
                  exercise_name: "杠铃卧推",
                  performed_sets: 0,
                  planned_sets: 3,
                  set_completion_ratio: 0,
                  status: "missed",
                },
              ],
              extra_exercise_count: 0,
              planned_exercise_count: 1,
              set_adherence_ratio: 0,
              trained_exercise_count: 0,
            },
            createdAt: "2026-11-24T08:01:00.000Z",
            endDate: "2099-12-31",
            id: "plan-1",
            plan,
            sourceMessageId: "m-plan",
            startDate: "2026-11-24",
            status: "active",
            updatedAt: "2026-11-24T08:01:00.000Z",
          },
        }),
      ),
    );

    await openCoach(page);

    await expect(
      page.getByRole("button", { name: "已设为本周计划" }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "调整", exact: true }),
    ).toHaveCount(0);

    // The plan lives on 今天, and the draft links there.
    await expect(
      page.getByText(/^本周计划/).filter({ visible: true }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "在今天页查看" }).click();
    await expect(page.getByText("计划 1 个动作，已练 0 个")).toBeVisible();
    await page.getByRole("button", { name: "展开查看本周计划" }).click();
    await expect(page.getByText("3 组 × 5-8 次 · 休息 120 秒")).toBeVisible();
    await expect(page.getByText("0/3 组")).toBeVisible();
  });
});
