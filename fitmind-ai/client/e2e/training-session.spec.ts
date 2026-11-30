import { expect, test, type Locator, type Page } from "@playwright/test";

import { jsonData } from "./support/core-ui-state-mocks";
import {
  LATEST_WORKOUT_ID,
  OLD_WORKOUT_ID,
  ROW_ID,
  SQUAT_ID,
  installTrainingApp,
  progressSession,
  summary,
} from "./support/training-session-mocks";

/** The open training page. */
function sessionPage(page: Page): Locator {
  return page.getByRole("dialog", { name: "训练记录" });
}

function card(page: Page, name: string): Locator {
  return sessionPage(page)
    .locator('[id^="training-session-exercise-"]')
    .filter({ hasText: name });
}

function row(exerciseCard: Locator, setNumber: number): Locator {
  return exerciseCard.getByRole("group", {
    exact: true,
    name: `第 ${setNumber} 组`,
  });
}

async function expectRows(
  exerciseCard: Locator,
  values: Array<[string, string]>,
): Promise<void> {
  await expect(exerciseCard.getByRole("group")).toHaveCount(values.length);

  for (const [index, [weight, reps]] of values.entries()) {
    const setNumber = index + 1;

    await expect(
      exerciseCard.getByRole("button", {
        exact: true,
        name: `第 ${setNumber} 组重量（公斤）`,
      }),
    ).toHaveText(weight);
    await expect(
      exerciseCard.getByRole("button", {
        exact: true,
        name: `第 ${setNumber} 组次数`,
      }),
    ).toHaveText(reps);
  }
}

async function startBlankSession(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "开始训练" }).click();
  await expect(sessionPage(page)).toBeVisible();
}

async function addExercise(page: Page, name: string): Promise<void> {
  await sessionPage(page)
    .getByRole("button", { exact: true, name: "加动作" })
    .click();
  const library = page.getByRole("dialog", { name: "添加动作" });

  await library.getByRole("textbox", { name: "搜索动作名称" }).fill(name);
  await library.getByRole("button", { exact: true, name }).click();
  await expect(card(page, name)).toBeVisible();
}

async function openSessionMenu(page: Page): Promise<Locator> {
  await sessionPage(page)
    .getByRole("button", { name: "这次训练的操作" })
    .click();

  return page.getByRole("dialog", { name: "这次训练" });
}

/** Opens 看历史 for an exercise on the page and returns its sheet. */
async function openHistory(page: Page, name: string): Promise<Locator> {
  await card(page, name)
    .getByRole("button", { name: `${name}的操作` })
    .click();
  await page
    .getByRole("dialog", { name })
    .getByRole("button", { name: "看历史" })
    .click();

  // The menu shares the exercise's name while it slides away.
  return page.getByRole("dialog", { name }).filter({ hasText: "最近记录" });
}

/** The 看历史 chart's scrolling bar row. */
function barRow(sheet: Locator): Locator {
  return sheet.locator("[data-workout-id]").first().locator("..");
}

/** Each bar's gap to the row's visible left and right edges (negative: cut off). */
async function barInsets(
  sheet: Locator,
): Promise<Array<{ left: number; right: number }>> {
  return barRow(sheet).evaluate((row) => {
    const box = row.getBoundingClientRect();

    return [...row.children].map((bar) => {
      const rect = bar.getBoundingClientRect();

      return {
        left: Math.round(rect.left - box.left),
        right: Math.round(box.right - rect.right),
      };
    });
  });
}

/** Drags a row to the left by the given distance, as a finger would. */
async function swipeLeft(target: Locator, distance: number): Promise<void> {
  const box = await target.boundingBox();

  if (!box) {
    throw new Error("row is not on screen");
  }

  const y = box.y + box.height / 2;
  // Start on the 「上次」 column, which is not a button.
  const startX = box.x + 80;

  await target.page().mouse.move(startX, y);
  await target.page().mouse.down();
  await target.page().mouse.move(startX - distance, y, { steps: 10 });
  await target.page().mouse.up();
}

test("the live clock starts on open, has no play/pause and keeps running while minimized", async ({
  page,
}) => {
  await page.clock.install();
  await installTrainingApp(page);
  await startBlankSession(page);

  const session = sessionPage(page);

  // Real time keeps flowing on top of the fast-forwards, so each check
  // allows a few seconds past the jump.
  await expect(session.getByRole("timer")).toHaveAccessibleName(
    /^训练计时 00:0\d$/,
  );
  await expect(
    session.getByRole("button", { name: /开始计时|暂停计时|^暂停$|^继续$/ }),
  ).toHaveCount(0);

  await page.clock.fastForward(65_000);
  await expect(session.getByRole("timer")).toHaveAccessibleName(
    /^训练计时 01:(0[5-9]|1\d)$/,
  );

  await (await openSessionMenu(page))
    .getByRole("button", { name: /^最小化/ })
    .click();
  await expect(session).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /^01:(0[5-9]|[1-5]\d) 继续训练$/ }),
  ).toBeVisible();

  // Minimized, the clock keeps going: the floating button counts on.
  await page.clock.fastForward(60_000);
  const restore = page.getByRole("button", {
    name: /^02:(0[5-9]|[1-5]\d) 继续训练$/,
  });

  await expect(restore).toBeVisible();
  await restore.click();
  await expect(sessionPage(page).getByRole("timer")).toHaveAccessibleName(
    /^训练计时 02:(0[5-9]|[1-5]\d)$/,
  );
});

test("加动作 prefills from the latest session, fetching each workout once, and falls back to one blank set", async ({
  page,
}) => {
  const mocks = await installTrainingApp(page);
  await startBlankSession(page);

  await addExercise(page, "杠铃深蹲");
  const squat = card(page, "杠铃深蹲");

  // The latest of two sessions (7 days ago), not the older 90 kg one.
  await expectRows(squat, [
    ["100", "5"],
    ["100", "5"],
    ["100", "5"],
  ]);
  await expect(squat.getByText("上次 100 kg × 5 × 3")).toBeVisible();
  await expect(row(squat, 1).getByText("100×5")).toBeVisible();
  await expect(
    sessionPage(page).getByRole("button", { name: /^取消完成/ }),
  ).toHaveCount(0);

  await addExercise(page, "杠铃划船");
  await expectRows(card(page, "杠铃划船"), [
    ["60", "10"],
    ["60", "10"],
  ]);

  // No history, and a failing history request: one blank set, no error.
  await addExercise(page, "杠铃卧推");
  await expectRows(card(page, "杠铃卧推"), [["–", "–"]]);
  await addExercise(page, "杠铃硬拉");
  await expectRows(card(page, "杠铃硬拉"), [["–", "–"]]);
  await expect(card(page, "杠铃硬拉").getByText(/^上次 /)).toHaveCount(0);
  await expect(sessionPage(page).getByText("训练保存失败")).toHaveCount(0);

  // Squat and row share the latest workout: its detail was read once.
  expect(mocks.detailRequests).toEqual([LATEST_WORKOUT_ID]);
  expect(mocks.detailRequests).not.toContain(OLD_WORKOUT_ID);

  const squatQuery = mocks.progressRequests.find(
    (query) => query.get("exercise_id") === SQUAT_ID,
  );
  const end = new Date(`${squatQuery?.get("end_date")}T00:00:00`);
  const start = new Date(`${squatQuery?.get("start_date")}T00:00:00`);

  // 365 days back from today, ending a day late for the server's time zone.
  expect(Math.round((end.getTime() - start.getTime()) / 86_400_000)).toBe(366);
});

test("按计划练 starts with the plan's exercises, sets and reps, and says which were not found", async ({
  page,
}) => {
  await installTrainingApp(page, {
    workouts: [summary(LATEST_WORKOUT_ID, 7, ["quads", "lats"])],
  });

  const today = new Date();
  const dateKey = (offset: number) => {
    const day = new Date(today);
    day.setDate(day.getDate() + offset);

    return `${day.getFullYear()}-${`${day.getMonth() + 1}`.padStart(2, "0")}-${`${day.getDate()}`.padStart(2, "0")}`;
  };
  const planned = (
    name: string,
    sets: number,
    repMin: number,
    repMax: number,
    target: number | null,
    exerciseId?: string,
  ) => ({
    basis: "按上次的表现",
    ...(exerciseId ? { exercise_id: exerciseId } : {}),
    exercise_name: name,
    rep_max: repMax,
    rep_min: repMin,
    rest_seconds: 120,
    sets,
    target_weight_kg: target,
  });
  const adherence = (name: string, sets: number) => ({
    exercise_name: name,
    performed_sets: 0,
    planned_sets: sets,
    set_completion_ratio: 0,
    status: "missed",
  });

  await page.route("**/api/planned-workouts/current", (route) =>
    route.fulfill(
      jsonData({
        plannedWorkout: {
          adherence: {
            exercise_adherence_ratio: 0,
            exercises: [
              adherence("杠铃深蹲", 3),
              adherence("杠铃划船", 2),
              adherence("坐姿划船机", 3),
            ],
            extra_exercise_count: 0,
            planned_exercise_count: 3,
            set_adherence_ratio: 0,
            trained_exercise_count: 0,
          },
          createdAt: today.toISOString(),
          endDate: dateKey(6),
          id: "22222222-2222-4222-8222-222222222222",
          plan: {
            exercises: [
              // Reps last time (5) are inside 4–6; the plan sets the weight.
              planned("杠铃深蹲", 3, 4, 6, 105, SQUAT_ID),
              // Matched by name; no target weight, so last time's 60 kg;
              // last reps (10) are outside 6–8, so the low end.
              planned("杠铃划船", 2, 6, 8, null),
              planned("坐姿划船机", 3, 10, 12, null),
            ],
            notes: [],
            strategy: "maintain",
          },
          sourceMessageId: null,
          startDate: dateKey(0),
          status: "active",
          updatedAt: today.toISOString(),
        },
      }),
    ),
  );

  // The picker's own list failed to load, as on a flaky network: plan names
  // must still be matched against the whole library.
  let isLibraryDown = true;
  await page.route("**/api/exercises**", (route) =>
    isLibraryDown
      ? route.fulfill(jsonData("library unavailable", 500))
      : route.fallback(),
  );
  const libraryFailed = page.waitForResponse(
    (response) =>
      response.url().includes("/api/exercises") && response.status() === 500,
  );

  await page.goto("/");
  await libraryFailed;
  await expect(page.getByText("按计划练", { exact: true })).toBeVisible();
  isLibraryDown = false;
  await page.getByRole("button", { name: "开始训练" }).click();

  await expect(
    sessionPage(page).getByText("1 个计划动作没在动作库里找到"),
  ).toBeVisible();
  await expect(
    sessionPage(page).locator('[id^="training-session-exercise-"]'),
  ).toHaveCount(2);
  await expect(
    sessionPage(page).locator('[id^="training-session-exercise-"]').first(),
  ).toContainText("杠铃深蹲");
  await expectRows(card(page, "杠铃深蹲"), [
    ["105", "5"],
    ["105", "5"],
    ["105", "5"],
  ]);
  await expectRows(card(page, "杠铃划船"), [
    ["60", "6"],
    ["60", "6"],
  ]);
  await expect(
    sessionPage(page).getByRole("button", { name: /^取消完成/ }),
  ).toHaveCount(0);
  // 105 vs last time's 100.
  await expect(row(card(page, "杠铃深蹲"), 1).getByText("+5 kg")).toBeVisible();
});

test("the stepper moves weight by 2.5 and reps by 1, takes typed numbers, and later open sets follow", async ({
  page,
}) => {
  await installTrainingApp(page);
  await startBlankSession(page);
  await addExercise(page, "杠铃深蹲");

  const squat = card(page, "杠铃深蹲");
  const stepper = page.getByRole("group", { name: "调整重量" });

  await expectRows(squat, [
    ["100", "5"],
    ["100", "5"],
    ["100", "5"],
  ]);
  await squat.getByRole("button", { name: "完成第 2 组" }).click();

  await squat.getByRole("button", { name: "第 1 组重量（公斤）" }).click();
  await expect(stepper.getByText("杠铃深蹲 · 第 1 组")).toBeVisible();
  await stepper.getByRole("button", { name: "增加重量" }).click();

  // Set 2 is done and keeps its weight; set 3 follows.
  await expectRows(squat, [
    ["102.5", "5"],
    ["100", "5"],
    ["102.5", "5"],
  ]);
  await expect(row(squat, 1).getByText("+2.5 kg")).toBeVisible();
  await expect(row(squat, 2).getByText("100×5")).toBeVisible();

  await stepper.getByRole("button", { name: "减少重量" }).click();
  await stepper.getByRole("button", { name: "减少重量" }).click();
  await expectRows(squat, [
    ["97.5", "5"],
    ["100", "5"],
    ["97.5", "5"],
  ]);

  await stepper.getByRole("button", { name: /^重量 97.5 kg/ }).click();
  const weightInput = stepper.getByRole("textbox", { name: "输入重量" });

  await expect(weightInput).toHaveAttribute("inputmode", "decimal");
  await weightInput.fill("107.5");
  await expectRows(squat, [
    ["107.5", "5"],
    ["100", "5"],
    ["107.5", "5"],
  ]);
  await stepper.getByRole("button", { name: "好了" }).click();
  await expect(stepper).toHaveCount(0);

  await squat.getByRole("button", { name: "第 1 组次数" }).click();
  const repsStepper = page.getByRole("group", { name: "调整次数" });

  await repsStepper.getByRole("button", { name: "减少次数" }).click();
  await expectRows(squat, [
    ["107.5", "4"],
    ["100", "5"],
    ["107.5", "4"],
  ]);
  await expect(row(squat, 1).getByText("-1 次")).toBeVisible();

  await repsStepper.getByRole("button", { name: /^次数 4 次/ }).click();
  const repsInput = repsStepper.getByRole("textbox", { name: "输入次数" });

  await expect(repsInput).toHaveAttribute("inputmode", "numeric");
  await repsInput.fill("8");
  await expectRows(squat, [
    ["107.5", "8"],
    ["100", "5"],
    ["107.5", "8"],
  ]);

  // Enter goes back to the big number and keeps focus there.
  await repsInput.press("Enter");
  await expect(
    repsStepper.getByRole("button", { name: /^次数 8 次/ }),
  ).toBeFocused();

  // Ticking the set being adjusted closes the stepper.
  await squat.getByRole("button", { name: "完成第 1 组" }).click();
  await expect(repsStepper).toHaveCount(0);
});

test("correcting a done set keeps it done; only a number left empty takes the tick away", async ({
  page,
}) => {
  await installTrainingApp(page);
  await startBlankSession(page);
  await addExercise(page, "杠铃深蹲");

  const squat = card(page, "杠铃深蹲");
  const repsCell = squat.getByRole("button", {
    exact: true,
    name: "第 1 组次数",
  });
  const isDone = squat.getByRole("button", { name: "取消完成第 1 组" });

  await squat.getByRole("button", { name: "完成第 1 组" }).click();
  await expect(isDone).toBeVisible();

  await repsCell.click();
  const repsStepper = page.getByRole("group", { name: "调整次数" });

  await repsStepper.getByRole("button", { name: "减少次数" }).click();
  await expect(repsCell).toHaveText("4");
  await expect(isDone).toBeVisible();

  // Emptying the field on the way to a new number is not a cleared set.
  await repsStepper.getByRole("button", { name: /^次数 4 次/ }).click();
  const repsInput = repsStepper.getByRole("textbox", { name: "输入次数" });

  await repsInput.fill("");
  await repsInput.fill("6");
  await expect(repsCell).toHaveText("6");
  await expect(isDone).toBeVisible();

  // Left empty, it is: an empty count is not a done set, and the later sets
  // keep their numbers.
  await repsInput.fill("");
  await repsInput.press("Enter");
  await expect(
    squat.getByRole("button", { name: "完成第 1 组" }),
  ).toBeVisible();
  await expect(
    squat.getByRole("button", { exact: true, name: "第 2 组次数" }),
  ).toHaveText("6");
});

test("ticking a set starts the rest, the bar adjusts and turns sun at 0, and the last set adds nothing", async ({
  page,
}) => {
  await page.clock.install();
  await installTrainingApp(page);
  await startBlankSession(page);
  await addExercise(page, "杠铃深蹲");

  const squat = card(page, "杠铃深蹲");
  const restBar = sessionPage(page).getByRole("group", { name: "休息" });

  await expect(restBar).toHaveCount(0);
  await squat.getByRole("button", { name: "完成第 1 组" }).click();

  await expect(restBar.getByText("休息 · 下一组 100 kg × 5")).toBeVisible();

  // Real time keeps flowing, so the countdown is read before and after each
  // step and compared with a couple of seconds' slack.
  const timer = restBar.getByRole("timer");
  const seconds = async () => {
    const [minutes = "0", rest = "0"] = (
      (await timer.textContent()) ?? ""
    ).split(":");

    return Number(minutes) * 60 + Number(rest);
  };
  const start = await seconds();

  expect(start).toBeGreaterThanOrEqual(87);
  expect(start).toBeLessThanOrEqual(90);
  const within = (low: number, high: number) => async () => {
    const value = await seconds();

    return value >= low && value <= high ? "in range" : `${value}`;
  };

  await restBar.getByRole("button", { name: "多休息 15 秒" }).click();
  await expect.poll(within(start + 9, start + 15)).toBe("in range");

  const longer = await seconds();
  await restBar.getByRole("button", { name: "少休息 15 秒" }).click();
  await restBar.getByRole("button", { name: "少休息 15 秒" }).click();
  await expect.poll(within(longer - 36, longer - 30)).toBe("in range");

  await page.clock.fastForward((await seconds()) * 1000 + 1000);
  await expect(restBar.getByRole("status")).toHaveText(
    "休息结束 · 杠铃深蹲 第 2 组 · 100 kg × 5",
  );
  await restBar.getByRole("button", { name: "好", exact: true }).click();
  await expect(restBar).toHaveCount(0);

  await squat.getByRole("button", { name: "完成第 2 组" }).click();
  await restBar.getByRole("button", { name: "跳过" }).click();
  await expect(restBar).toHaveCount(0);

  // The last set: everything done, the badge turns into a tick, no new set.
  await squat.getByRole("button", { name: "完成第 3 组" }).click();
  await expect(squat.getByRole("group")).toHaveCount(3);
  await expect(squat.getByRole("img", { name: "已做完" })).toBeVisible();
  await expect(restBar.getByText("休息", { exact: true })).toBeVisible();
  await expect(
    sessionPage(page).getByRole("progressbar", { name: "已完成 3/3 组" }),
  ).toBeVisible();
});

test("swiping a set left deletes it and 撤销 puts it back exactly; deleting an exercise undoes the same way", async ({
  page,
}) => {
  await installTrainingApp(page);
  await startBlankSession(page);
  await addExercise(page, "杠铃深蹲");
  await addExercise(page, "杠铃划船");

  const squat = card(page, "杠铃深蹲");

  // Make each row distinct: set 2 done, set 3 at 3 reps.
  await squat.getByRole("button", { name: "完成第 2 组" }).click();
  await squat.getByRole("button", { name: "第 3 组次数" }).click();
  for (let index = 0; index < 2; index += 1) {
    await page
      .getByRole("group", { name: "调整次数" })
      .getByRole("button", { name: "减少次数" })
      .click();
  }
  await page.getByRole("button", { name: "好了" }).click();
  await expectRows(squat, [
    ["100", "5"],
    ["100", "5"],
    ["100", "3"],
  ]);

  // A short drag snaps back; a long one shows 删除.
  await swipeLeft(row(squat, 2), 20);
  // Hidden from assistive tech until revealed, so found by its label.
  const hiddenDelete = squat.locator('button[aria-label="删除第 2 组"]');

  await expect(hiddenDelete).toHaveAttribute("aria-hidden", "true");
  // At rest 「删除」 is transparent (its red bled through the row's edges)
  // and inside the row: past the edge it made the row scrollable, and a
  // scroll shifted the row as if swiped.
  await expect
    .poll(() =>
      hiddenDelete.evaluate((button) => {
        const rowBox = button.parentElement!;

        return {
          opacity: getComputedStyle(button).opacity,
          overflow: rowBox.scrollWidth - rowBox.clientWidth,
        };
      }),
    )
    .toEqual({ opacity: "0", overflow: 0 });
  await swipeLeft(row(squat, 2), 120);
  await squat.getByRole("button", { name: "删除第 2 组" }).click();

  await expectRows(squat, [
    ["100", "5"],
    ["100", "3"],
  ]);
  await expect(squat.getByRole("button", { name: /^取消完成/ })).toHaveCount(0);

  const toast = page.getByRole("status").filter({ hasText: "已删除第 2 组" });
  await toast.getByRole("button", { name: "撤销" }).click();

  await expectRows(squat, [
    ["100", "5"],
    ["100", "5"],
    ["100", "3"],
  ]);
  await expect(
    squat.getByRole("button", { name: "取消完成第 2 组" }),
  ).toHaveAttribute("aria-pressed", "true");

  await squat.getByRole("button", { name: "杠铃深蹲的操作" }).click();
  await page
    .getByRole("dialog", { name: "杠铃深蹲" })
    .getByRole("button", { name: /^删掉这个动作/ })
    .click();
  await expect(squat).toHaveCount(0);

  await page
    .getByRole("status")
    .filter({ hasText: "已删掉杠铃深蹲" })
    .getByRole("button", { name: "撤销" })
    .click();

  const cards = sessionPage(page).locator('[id^="training-session-exercise-"]');
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText("杠铃深蹲");
  await expectRows(squat, [
    ["100", "5"],
    ["100", "5"],
    ["100", "3"],
  ]);
  await expect(
    squat.getByRole("button", { name: "取消完成第 2 组" }),
  ).toBeVisible();
});

test("a swapped card takes its new exercise, so adding the old one back is a card of its own", async ({
  page,
}) => {
  await installTrainingApp(page);
  await startBlankSession(page);
  await addExercise(page, "杠铃深蹲");

  await card(page, "杠铃深蹲")
    .getByRole("button", { name: "杠铃深蹲的操作" })
    .click();
  await page
    .getByRole("dialog", { name: "杠铃深蹲" })
    .getByRole("button", { name: /^换动作/ })
    .click();
  const library = page.getByRole("dialog", { name: "换动作" });

  await library.getByRole("textbox", { name: "搜索动作名称" }).fill("杠铃划船");
  await library.getByRole("button", { exact: true, name: "杠铃划船" }).click();
  await expect(card(page, "杠铃划船")).toBeVisible();

  await addExercise(page, "杠铃深蹲");
  await card(page, "杠铃深蹲")
    .getByRole("button", { name: "杠铃深蹲的操作" })
    .click();
  await page
    .getByRole("dialog", { name: "杠铃深蹲" })
    .getByRole("button", { name: /^删掉这个动作/ })
    .click();

  await expect(
    page.getByRole("status").filter({ hasText: "已删掉杠铃深蹲" }),
  ).toBeVisible();
  await expect(card(page, "杠铃深蹲")).toHaveCount(0);
  await expect(card(page, "杠铃划船")).toHaveCount(1);
});

test("看历史 draws a bar per session, even two on one day at the same weight", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  // Two 100 kg squat sessions on the same day, then the latest one.
  await installTrainingApp(page, {
    progressSessions: {
      [SQUAT_ID]: [
        progressSession(OLD_WORKOUT_ID, 40, 2),
        progressSession("abababab-abab-4bab-8bab-abababababab", 40, 2, 18),
        progressSession(LATEST_WORKOUT_ID, 7, 3),
      ],
    },
    workouts: [summary(LATEST_WORKOUT_ID, 7, ["quads", "lats"])],
  });
  await startBlankSession(page);
  await addExercise(page, "杠铃深蹲");

  const sheet = await openHistory(page, "杠铃深蹲");
  await expect(sheet).toContainText(
    "范围内 3 次带重量的记录 · 最大重量 100 → 100 公斤（持平）。",
  );
  await expect(sheet.locator("[data-workout-id]")).toHaveCount(3);
  expect(errors.filter((text) => /same key/i.test(text))).toEqual([]);

  // Three bars fit, so they sit centred.
  const insets = await barInsets(sheet);
  expect(
    Math.abs((insets[0]?.left ?? 0) - (insets.at(-1)?.right ?? 0)),
  ).toBeLessThanOrEqual(1);
});

test("看历史 bars that overflow a phone open on the latest one and scroll back to the oldest", async ({
  page,
}) => {
  await page.setViewportSize({ height: 812, width: 375 });
  // Eight sessions, a week apart, ending with the latest workout.
  await installTrainingApp(page, {
    progressSessions: {
      [SQUAT_ID]: [
        ...Array.from({ length: 7 }, (_, index) =>
          progressSession(
            `1111111${index}-1111-4111-8111-111111111111`,
            56 - index * 7,
            2,
          ),
        ),
        progressSession(LATEST_WORKOUT_ID, 7, 3),
      ],
    },
    workouts: [summary(LATEST_WORKOUT_ID, 7, ["quads", "lats"])],
  });
  await startBlankSession(page);
  await addExercise(page, "杠铃深蹲");

  const sheet = await openHistory(page, "杠铃深蹲");
  await expect(sheet.locator("[data-workout-id]")).toHaveCount(8);
  const row = barRow(sheet);
  expect(
    await row.evaluate((element) => element.scrollWidth > element.clientWidth),
  ).toBe(true);

  // Opens on the latest bar, whole.
  const latest = (await barInsets(sheet)).at(-1);
  expect(latest?.left).toBeGreaterThanOrEqual(0);
  expect(latest?.right).toBeGreaterThanOrEqual(0);

  // Scrolled all the way back, the oldest bar is whole too.
  await row.evaluate((element) => element.scrollTo({ left: 0 }));
  const oldest = (await barInsets(sheet))[0];
  expect(oldest?.left).toBeGreaterThanOrEqual(0);
  expect(oldest?.right).toBeGreaterThanOrEqual(0);
});

test("closing the page takes its 撤销 with it", async ({ page }) => {
  await installTrainingApp(page);
  await startBlankSession(page);
  await addExercise(page, "杠铃深蹲");
  await addExercise(page, "杠铃划船");

  await card(page, "杠铃划船")
    .getByRole("button", { name: "杠铃划船的操作" })
    .click();
  await page
    .getByRole("dialog", { name: "杠铃划船" })
    .getByRole("button", { name: /^删掉这个动作/ })
    .click();
  const undo = page.getByRole("status").filter({ hasText: "已删掉杠铃划船" });

  await expect(undo).toBeVisible();
  await (await openSessionMenu(page))
    .getByRole("button", { name: /^放弃这次训练/ })
    .click();
  await page
    .getByRole("dialog", { name: "放弃这次训练？" })
    .getByRole("button", { name: "放弃", exact: true })
    .click();
  await expect(sessionPage(page)).toHaveCount(0);
  // Well inside the toast's own 5 seconds.
  await expect(undo).toHaveCount(0, { timeout: 1500 });
});

test("the set number opens warm-up, effort, copy and delete", async ({
  page,
}) => {
  const mocks = await installTrainingApp(page);
  await startBlankSession(page);
  await addExercise(page, "杠铃划船");

  const rowCard = card(page, "杠铃划船");

  await rowCard.getByRole("button", { name: "第 1 组操作" }).click();
  const menu = page.getByRole("dialog", { name: "杠铃划船 · 第 1 组" });

  await menu.getByRole("switch", { name: "热身组" }).click();
  await expect(menu.getByRole("switch", { name: "热身组" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await menu.getByRole("button", { name: "困难" }).click();
  await expect(menu.getByRole("button", { name: "困难" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await menu.getByRole("button", { name: /^复制这一组/ }).click();

  await expect(rowCard.getByRole("group")).toHaveCount(3);
  await expect(
    rowCard.getByRole("button", { name: "第 1 组操作（热身组）" }),
  ).toHaveText("热");

  for (const setNumber of [1, 2]) {
    await rowCard
      .getByRole("button", { name: `完成第 ${setNumber} 组` })
      .click();
  }
  await sessionPage(page)
    .getByRole("button", { name: "完成", exact: true })
    .click();

  await expect.poll(() => mocks.writes.length).toBe(1);
  expect((mocks.writes[0]?.body as { sets: unknown[] }).sets).toEqual([
    {
      exercise_id: ROW_ID,
      is_warmup: true,
      reps: 10,
      rpe: 9,
      set_index: 1,
      weight_kg: 60,
    },
    {
      exercise_id: ROW_ID,
      is_warmup: false,
      reps: 10,
      rpe: 8,
      set_index: 2,
      weight_kg: 60,
    },
  ]);
});

test("放弃这次训练 closes at once when nothing was entered and asks first otherwise; offline shows the bar", async ({
  context,
  page,
}) => {
  const mocks = await installTrainingApp(page);
  await startBlankSession(page);

  await (await openSessionMenu(page))
    .getByRole("button", { name: /^放弃这次训练/ })
    .click();
  await expect(sessionPage(page)).toHaveCount(0);
  await expect(
    page.getByRole("dialog", { name: "放弃这次训练？" }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "开始训练" }).click();
  await addExercise(page, "杠铃深蹲");

  await context.setOffline(true);
  await expect(
    sessionPage(page).getByText("没有网络。可以接着记，联网后再保存"),
  ).toBeVisible();
  await context.setOffline(false);
  await expect(
    sessionPage(page).getByText("没有网络。可以接着记，联网后再保存"),
  ).toHaveCount(0);

  await (await openSessionMenu(page))
    .getByRole("button", { name: /^放弃这次训练/ })
    .click();
  const confirm = page.getByRole("dialog", { name: "放弃这次训练？" });

  await expect(confirm.getByText("放弃后这次记的数据不会保存")).toBeVisible();
  await confirm.getByRole("button", { name: "再练一会儿" }).click();
  await expect(card(page, "杠铃深蹲")).toBeVisible();

  await (await openSessionMenu(page))
    .getByRole("button", { name: /^放弃这次训练/ })
    .click();
  await page
    .getByRole("dialog", { name: "放弃这次训练？" })
    .getByRole("button", { name: "放弃", exact: true })
    .click();
  await expect(sessionPage(page)).toHaveCount(0);
  expect(mocks.writes).toEqual([]);
});

test("editing a past workout uses the same page without a clock and writes nothing when unchanged", async ({
  page,
}) => {
  await page.clock.install();
  const mocks = await installTrainingApp(page, {
    workouts: [summary(LATEST_WORKOUT_ID, 7, ["quads", "lats"])],
  });

  await page.goto("/");
  await page.getByRole("button", { name: /5 组 · 50 分钟/ }).click();
  await page
    .getByRole("dialog", { name: /^训练详情：/ })
    .getByRole("button", { exact: true, name: "编辑" })
    .click();

  const session = sessionPage(page);

  await expect(session.getByText("编辑训练")).toBeVisible();
  await expect(session.getByLabel("训练时长 50 分钟")).toBeVisible();
  await expect(session.getByRole("timer")).toHaveCount(0);
  await expectRows(card(page, "杠铃深蹲"), [
    ["100", "5"],
    ["100", "5"],
    ["100", "5"],
  ]);
  // 「上次」 is the session before this one (90 kg × 6), not itself.
  await expect(
    card(page, "杠铃深蹲").getByText("上次 90 kg × 6 × 2"),
  ).toBeVisible();

  // Ticking keeps working, but no rest starts outside a live session.
  await card(page, "杠铃深蹲")
    .getByRole("button", { name: "取消完成第 3 组" })
    .click();
  await card(page, "杠铃深蹲")
    .getByRole("button", { name: "完成第 3 组" })
    .click();
  await expect(session.getByRole("group", { name: "休息" })).toHaveCount(0);

  await page.clock.fastForward(120_000);
  await expect(session.getByLabel("训练时长 50 分钟")).toBeVisible();

  const menu = await openSessionMenu(page);

  await expect(
    menu.getByRole("button", { name: /^修改训练时间/ }),
  ).toBeVisible();
  await expect(menu.getByRole("button", { name: /^最小化/ })).toHaveCount(0);
  await expect(menu.getByRole("button", { name: /^放弃修改/ })).toBeVisible();
  // Escape closes the menu only; the page under it stays open.
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(session).toBeVisible();
  await (await openSessionMenu(page))
    .getByRole("button", { name: /^修改训练时间/ })
    .click();
  await expect(page.getByRole("dialog", { name: "训练时间" })).toBeVisible();
  await page.getByRole("button", { name: "取消", exact: true }).click();

  await session.getByRole("button", { name: "完成", exact: true }).click();
  await expect(session).toHaveCount(0);
  expect(mocks.writes).toEqual([]);
});
