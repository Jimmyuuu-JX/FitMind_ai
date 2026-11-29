import { expect, test, type Page } from "@playwright/test";

import { installEmptyAuthenticatedApp } from "./support/core-ui-state-mocks";

/**
 * 进展 weekly buckets (docs/UI_SPEC.md 4.5.4): a week runs Monday to Sunday in
 * local dates, and the newest bucket (本周) runs from this Monday to today.
 * The page clock is pinned, and the ranges are read off the requests the page
 * actually sends.
 */

interface Range {
  end: string;
  start: string;
}

/** Records every summary request's date range as the page sends it. */
function recordSummaryRanges(page: Page): Range[] {
  const ranges: Range[] = [];

  page.on("request", (request) => {
    const url = new URL(request.url());

    if (url.pathname !== "/api/training/summary") {
      return;
    }

    ranges.push({
      end: url.searchParams.get("end_date") ?? "",
      start: url.searchParams.get("start_date") ?? "",
    });
  });

  return ranges;
}

async function openAnalysis(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "进展", exact: true }).click();
  await expect(page.getByText("按周统计 · 周一起算")).toBeVisible();
}

function has(ranges: Range[], start: string, end: string): boolean {
  return ranges.some((range) => range.start === start && range.end === end);
}

test("on a Sunday the current week bucket is Monday to that Sunday, not a single day", async ({
  page,
}) => {
  // 2026-11-29 is a Sunday: its week started Monday 2026-11-23.
  await page.clock.setFixedTime(new Date(2026, 10, 29, 12, 0));
  await installEmptyAuthenticatedApp(page);
  const ranges = recordSummaryRanges(page);

  await openAnalysis(page);

  await expect.poll(() => has(ranges, "2026-11-23", "2026-11-29")).toBe(true);
  // The complete weeks before it are Monday to Sunday too.
  expect(has(ranges, "2026-11-16", "2026-11-22")).toBe(true);
  expect(has(ranges, "2026-11-09", "2026-11-15")).toBe(true);
  // A Sunday-first week would have made today a one-day bucket.
  expect(has(ranges, "2026-11-29", "2026-11-29")).toBe(false);
  expect(has(ranges, "2026-11-22", "2026-11-28")).toBe(false);
});

test("on a Wednesday the current week bucket runs from Monday to today", async ({
  page,
}) => {
  // 2026-11-25 is a Wednesday: this week started Monday 2026-11-23.
  await page.clock.setFixedTime(new Date(2026, 10, 25, 12, 0));
  await installEmptyAuthenticatedApp(page);
  const ranges = recordSummaryRanges(page);

  await openAnalysis(page);

  await expect.poll(() => has(ranges, "2026-11-23", "2026-11-25")).toBe(true);
  expect(has(ranges, "2026-11-16", "2026-11-22")).toBe(true);
  // The old Sunday-first bucket for this day.
  expect(has(ranges, "2026-11-22", "2026-11-25")).toBe(false);
});
