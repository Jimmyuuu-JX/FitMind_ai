import { expect, test, type Page } from "@playwright/test";

import { installProgressApp } from "./support/progress-mocks";

/**
 * 进展 weeks (docs/UI_SPEC.md 4.5.4): a week runs Monday to Sunday in local
 * dates. 每周训练 asks once for 12 weekly buckets starting on the Monday 11
 * weeks before this week's Monday, through today, so 本周 runs from this
 * Monday to today; 均衡's 近 4 周 starts 3 Mondays back. The page clock is
 * pinned, and the ranges are read off the requests the page actually sends.
 */

interface Range {
  end: string;
  start: string;
}

/** Records the date range of every request to one training endpoint. */
function recordRanges(page: Page, path: string): Range[] {
  const ranges: Range[] = [];

  page.on("request", (request) => {
    const url = new URL(request.url());

    if (url.pathname !== `/api/training/${path}`) {
      return;
    }

    ranges.push({
      end: url.searchParams.get("end_date") ?? "",
      start: url.searchParams.get("start_date") ?? "",
    });
  });

  return ranges;
}

async function openAnalysis(page: Page, now: Date) {
  await installProgressApp(page);
  // Pin "today" to the day under test (installProgressApp pins its own).
  await page.clock.setFixedTime(now);
  const weekly = recordRanges(page, "weekly-volume");
  const balance = recordRanges(page, "muscle-load");

  await page.goto("/");
  await page.getByRole("button", { name: "进展", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "每周训练" }).getByText("本周", {
      exact: true,
    }),
  ).toBeVisible();

  return { balance, weekly };
}

test("on a Sunday 本周 is Monday to that Sunday, not a single day", async ({
  page,
}) => {
  // 2026-11-29 is a Sunday: its week started Monday 2026-11-23, and 11 weeks
  // before that is Monday 2026-09-07.
  const { balance, weekly } = await openAnalysis(
    page,
    new Date(2026, 10, 29, 12, 0),
  );

  expect(weekly).toEqual([{ end: "2026-11-29", start: "2026-09-07" }]);
  expect(balance).toEqual([{ end: "2026-11-29", start: "2026-11-02" }]);
  // The last bar is the bucket 11/23–11/29: a Sunday-first week would have
  // started the series on Sunday 9/13 and made today a one-day bucket.
  await expect(
    page.locator('[data-bar-key="2026-11-23"][data-highlight="true"]'),
  ).toHaveCount(1);
});

test("on a Wednesday 本周 runs from Monday to today", async ({ page }) => {
  // 2026-11-25 is a Wednesday: this week started Monday 2026-11-23.
  const { balance, weekly } = await openAnalysis(
    page,
    new Date(2026, 10, 25, 12, 0),
  );

  expect(weekly).toEqual([{ end: "2026-11-25", start: "2026-09-07" }]);
  expect(balance).toEqual([{ end: "2026-11-25", start: "2026-11-02" }]);
  await expect(
    page.locator('[data-bar-key="2026-11-23"][data-highlight="true"]'),
  ).toHaveCount(1);
});

test("on a Monday 本周 is that one day", async ({ page }) => {
  // 2026-11-23 is a Monday: the series still starts on Monday 2026-09-07.
  const { weekly } = await openAnalysis(page, new Date(2026, 10, 23, 12, 0));

  expect(weekly).toEqual([{ end: "2026-11-23", start: "2026-09-07" }]);
});
