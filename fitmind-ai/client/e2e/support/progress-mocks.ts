import type { Page, Request } from "@playwright/test";

import { turn } from "./coach-mocks";
import { installEmptyAuthenticatedApp, jsonData } from "./core-ui-state-mocks";

/**
 * Server-shaped fixtures for the 进展 page (docs/UI_SPEC.md 4.5).
 *
 * "Today" is Wednesday 2026-11-25, so 本周 starts Monday 2026-11-23, 近 12 周
 * starts Monday 2026-09-07 and 近 4 周 starts Monday 2026-11-02. Every
 * exercise is one 动作进展 state, every muscle-load data set lands on one 均衡
 * rule, and the weekly-volume variants cover an empty week, a skipped last
 * week, a skipped week before it and an account that started mid-window. The shapes follow the server DTOs of
 * `/api/training/summary`, `/api/training/exercise-progress`,
 * `/api/training/muscle-load` and `/api/training/weekly-volume`.
 */

/** Wednesday 2026-11-25, local noon. */
export const PROGRESS_NOW = new Date(2026, 10, 25, 12, 0);
export const TODAY_KEY = "2026-11-25";
/** Monday 11 weeks before this week's Monday. */
export const TWELVE_WEEKS_START = "2026-09-07";
/** Monday 3 weeks before this week's Monday. */
export const FOUR_WEEKS_START = "2026-11-02";
export const THIS_MONDAY = "2026-11-23";

export const P_BENCH = "a1a1a1a1-0000-4000-8000-000000000001";
export const P_ROW = "a1a1a1a1-0000-4000-8000-000000000002";
export const P_SQUAT = "a1a1a1a1-0000-4000-8000-000000000003";
export const P_DEADLIFT = "a1a1a1a1-0000-4000-8000-000000000004";
export const P_PULLUP = "a1a1a1a1-0000-4000-8000-000000000005";
export const P_CURL = "a1a1a1a1-0000-4000-8000-000000000006";

/** Display names, as `name_zh` in the dictionary and in summary rows. */
export const NAMES: Record<string, string> = {
  [P_BENCH]: "杠铃卧推",
  [P_CURL]: "哑铃弯举",
  [P_DEADLIFT]: "杠铃硬拉",
  [P_PULLUP]: "引体向上",
  [P_ROW]: "杠铃划船",
  [P_SQUAT]: "杠铃深蹲",
};

/** Local date + hour as the ISO timestamp the server stores. */
function at(month: number, day: number, hour = 9): string {
  return new Date(2026, month - 1, day, hour, 0).toISOString();
}

interface SessionSpec {
  /** [month, day] or [month, day, hour]. */
  when: [number, number] | [number, number, number];
  weight: number | null;
  reps: number;
  sets?: number;
}

let workoutSerial = 0;

function sessionRow(spec: SessionSpec) {
  workoutSerial += 1;
  const [month, day, hour = 9] = spec.when;
  const sets = spec.sets ?? 3;
  const weight = spec.weight;

  return {
    estimated_1rm_kg:
      weight === null
        ? null
        : Math.round(weight * (1 + spec.reps / 30) * 10) / 10,
    max_reps: spec.reps,
    max_weight_kg: weight,
    performed_at: at(month, day, hour),
    set_count: sets,
    set_ids: [],
    total_reps: sets * spec.reps,
    total_volume: (weight ?? 0) * spec.reps * sets,
    workout_id: `b2b2b2b2-0000-4000-8000-${`${workoutSerial}`.padStart(12, "0")}`,
  };
}

/**
 * Every exercise's whole history (2000-01-01 to today), oldest first.
 *
 * - 杠铃卧推: plateau — the 12-week peak 77.5 kg first appears 10/19, then
 *   11/02 75, 11/09 77.5, 11/23 77.5: 4 sessions, 35 days → 5 周停在 77.5 kg.
 *   Its all-time best (80 kg on 6/1) is outside the 12 weeks.
 * - 杠铃划船: rising — 9/29 60 → 11/24 70, 56 days → 8 周涨了 10 kg.
 * - 杠铃深蹲: lapsed — last on 10/30, 26 days ago → 3 周没练了, although its
 *   numbers were rising.
 * - 杠铃硬拉: steady — 140, then two sessions on 11/17 at the same 130 kg.
 * - 引体向上: no weight at all — reps 8 → 10, 2 周涨了 2 次.
 * - 哑铃弯举: recorded once; not in the top 5, reached through 更多.
 */
export const PROGRESS_SESSIONS: Record<
  string,
  ReturnType<typeof sessionRow>[]
> = {
  [P_BENCH]: [
    sessionRow({ reps: 3, weight: 80, when: [6, 1] }),
    sessionRow({ reps: 5, weight: 70, when: [9, 14] }),
    sessionRow({ reps: 5, weight: 72.5, when: [9, 28] }),
    sessionRow({ reps: 5, weight: 75, when: [10, 12] }),
    sessionRow({ reps: 5, weight: 77.5, when: [10, 19] }),
    sessionRow({ reps: 6, weight: 75, when: [11, 2] }),
    sessionRow({ reps: 4, weight: 77.5, when: [11, 9] }),
    sessionRow({ reps: 5, weight: 77.5, when: [11, 23] }),
  ],
  [P_CURL]: [sessionRow({ reps: 10, weight: 12.5, when: [11, 20] })],
  [P_DEADLIFT]: [
    sessionRow({ reps: 3, weight: 140, when: [11, 3] }),
    sessionRow({ reps: 5, weight: 130, when: [11, 17, 9] }),
    sessionRow({ reps: 5, weight: 130, when: [11, 17, 18] }),
  ],
  [P_PULLUP]: [
    sessionRow({ reps: 8, weight: null, when: [11, 5] }),
    sessionRow({ reps: 10, weight: null, when: [11, 19] }),
  ],
  [P_ROW]: [
    sessionRow({ reps: 8, weight: 60, when: [9, 29] }),
    sessionRow({ reps: 8, weight: 62.5, when: [10, 13] }),
    sessionRow({ reps: 8, weight: 65, when: [10, 27] }),
    sessionRow({ reps: 8, weight: 67.5, when: [11, 10] }),
    sessionRow({ reps: 8, weight: 70, when: [11, 24] }),
  ],
  [P_SQUAT]: [
    sessionRow({ reps: 5, weight: 100, when: [9, 10] }),
    sessionRow({ reps: 5, weight: 102.5, when: [9, 24] }),
    sessionRow({ reps: 5, weight: 105, when: [10, 30] }),
  ],
};

/** 近 12 周 summary rows, by set count: the five pills, then 哑铃弯举. */
const SUMMARY_SET_COUNTS: Array<[string, number]> = [
  [P_BENCH, 21],
  [P_ROW, 15],
  [P_DEADLIFT, 12],
  [P_PULLUP, 9],
  [P_SQUAT, 8],
  [P_CURL, 3],
];

/** Pill order the page must show (top 5 by sets) before 更多. */
export const PILL_ORDER = [
  "杠铃卧推",
  "杠铃划船",
  "杠铃硬拉",
  "引体向上",
  "杠铃深蹲",
];

function muscle(code: string, weight: number, isPrimary: boolean) {
  return { code, contribution_weight: weight, is_primary: isPrimary };
}

function dictionaryExercise(
  id: string,
  code: string,
  nameEn: string,
  muscles: ReturnType<typeof muscle>[],
  equipment = "barbell",
  cues: string[] = [],
) {
  return {
    code,
    common_mistakes_zh: [],
    equipment,
    equipment_notes_zh: null,
    id,
    movement_pattern: null,
    muscles,
    name_en: nameEn,
    name_zh: NAMES[id] ?? nameEn,
    technique_cues_zh: cues,
  };
}

export const PROGRESS_LIBRARY = [
  dictionaryExercise(P_BENCH, "bench_press_barbell", "Barbell Bench Press", [
    muscle("chest", 0.6, true),
    muscle("triceps", 0.2, false),
    muscle("front_delts", 0.2, false),
  ]),
  dictionaryExercise(P_ROW, "bent_over_row_barbell", "Barbell Row", [
    muscle("lats", 0.6, true),
    muscle("biceps", 0.4, false),
  ]),
  dictionaryExercise(P_SQUAT, "back_squat_barbell", "Back Squat", [
    muscle("quads", 0.6, true),
    muscle("glutes", 0.4, true),
  ]),
  dictionaryExercise(P_DEADLIFT, "deadlift_barbell", "Deadlift", [
    muscle("hamstrings", 0.5, true),
    muscle("glutes", 0.5, true),
  ]),
  dictionaryExercise(
    P_PULLUP,
    "pull_up",
    "Pull-up",
    [muscle("lats", 0.7, true), muscle("biceps", 0.3, false)],
    "bodyweight",
  ),
  dictionaryExercise(
    P_CURL,
    "biceps_curl_dumbbell",
    "Dumbbell Curl",
    [muscle("biceps", 1, true)],
    "dumbbell",
    ["肘部贴紧身体，不借力甩"],
  ),
];

/** Seeded dictionary codes by name_zh. */
const CODE_BY_NAME: Record<string, string> = {
  三角肌前束: "front_delts",
  三角肌后束: "rear_delts",
  核心: "core",
  肱三头肌: "triceps",
  肱二头肌: "biceps",
  股四头肌: "quads",
  胸: "chest",
  背阔肌: "lats",
  臀部: "glutes",
};

/** One muscle group row of a muscle-load response. */
function group(id: number, name: string, weightedVolume: number, sets: number) {
  const code = CODE_BY_NAME[name];

  if (!code) {
    throw new Error(`No seeded code for ${name}`);
  }

  return {
    contribution_ratio: 0,
    muscle_group_code: code,
    muscle_group_id: `c3c3c3c3-0000-4000-8000-${`${id}`.padStart(12, "0")}`,
    muscle_group_name: name,
    raw_volume: weightedVolume,
    set_count: sets,
    top_exercises: [],
    total_reps: sets * 8,
    weighted_volume: weightedVolume,
  };
}

/**
 * `by_muscle_group` data sets, each landing on one 均衡 rule. Names are the
 * seeded `name_zh` values; 核心 is other.
 *
 * - upper: 推 55%, 拉 35%, 腿 5%, 其他 5% → 训练量全在上肢
 * - even: 推 35%, 拉 30%, 腿 30%, 其他 5% → 这 N 周比较均衡
 * - mixed: 推 50%, 拉 30%, 腿 10%, 其他 10% → 练推最多，练腿最少
 * - dominant: 推 65%, 拉 15%, 腿 15%, 其他 5% → 这 N 周大多在练推
 * - none: no training in the range
 */
export const BALANCE_SETS = {
  dominant: [
    group(1, "胸", 5000, 16),
    group(2, "肱三头肌", 1500, 6),
    group(3, "背阔肌", 1500, 5),
    group(4, "股四头肌", 1500, 4),
    group(5, "核心", 500, 3),
  ],
  even: [
    group(1, "胸", 2500, 9),
    group(6, "三角肌前束", 1000, 4),
    group(3, "背阔肌", 2000, 8),
    group(7, "肱二头肌", 1000, 5),
    group(4, "股四头肌", 2000, 7),
    group(8, "臀部", 1000, 4),
    group(5, "核心", 500, 3),
  ],
  mixed: [
    group(1, "胸", 3500, 12),
    group(2, "肱三头肌", 1500, 6),
    group(3, "背阔肌", 3000, 10),
    group(4, "股四头肌", 1000, 3),
    group(5, "核心", 1000, 4),
  ],
  none: [],
  upper: [
    group(1, "胸", 4000, 14),
    group(2, "肱三头肌", 1500, 6),
    group(3, "背阔肌", 2500, 9),
    group(7, "肱二头肌", 1000, 5),
    group(4, "股四头肌", 500, 2),
    group(5, "核心", 500, 2),
  ],
} as const;

export type BalanceSet = keyof typeof BALANCE_SETS;

/**
 * Weekly `total_volume` for the 12 buckets from 9/07 (index 0) to 本周
 * (index 11). Workouts per bucket are 0 exactly where the volume is 0.
 *
 * - normal: an empty first and fourth week; 上周 13.5 吨 against 12.5 吨 (+8%);
 *   the mean of the 11 completed weeks is 10.2 吨 (with 本周's 5 吨 it would
 *   be 9.8 吨).
 * - lastWeekOff: 上周 0 → 上周没练.
 * - weekBeforeOff: the week before 上周 is 0 → 前一周没练.
 * - startedMidWindow: first workout ever on 10/20, in the 7th bar; the mean
 *   counts weeks 7–11 only, the skipped 9th included: 8.4 吨 (over all 11 it
 *   would be 3.8 吨). 上周 12.1 吨 against 11 吨 (+10%).
 * - empty: nothing in 12 weeks.
 *
 * The first three started long before the 12 weeks, so every ended week
 * counts (`WEEKLY_FIRST_WORKOUT`).
 */
export const WEEKLY_SETS = {
  empty: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  lastWeekOff: [
    0, 10000, 14000, 0, 11000, 13000, 12500, 12000, 14000, 12500, 0, 5000,
  ],
  normal: [
    0, 10000, 14000, 0, 11000, 13000, 12500, 12000, 14000, 12500, 13500, 5000,
  ],
  startedMidWindow: [0, 0, 0, 0, 0, 0, 9000, 10000, 0, 11000, 12100, 3000],
  weekBeforeOff: [
    0, 10000, 14000, 0, 11000, 13000, 12500, 12000, 14000, 0, 13500, 5000,
  ],
} as const;

export type WeeklySet = keyof typeof WEEKLY_SETS;

/** `first_workout_date` the server reports with each weekly set. */
export const WEEKLY_FIRST_WORKOUT: Record<WeeklySet, string | null> = {
  empty: null,
  lastWeekOff: "2026-06-01",
  normal: "2026-06-01",
  startedMidWindow: "2026-10-20",
  weekBeforeOff: "2026-06-01",
};

export interface ProgressMockOptions {
  /** muscle-load data per range start; defaults to even for both. */
  balance?: Partial<Record<"4w" | "12w", BalanceSet>> | undefined;
  weekly?: WeeklySet | undefined;
  /** Delay before every exercise-progress answer, in ms. */
  progressDelayMs?: number | undefined;
}

export interface ProgressMocks {
  /** Every /api/training/* request the page sent, in order. */
  trainingRequests: URLSearchParams[];
  trainingPaths: string[];
  /** Bodies of every POST /api/assistant/stream-turn. */
  coachRequests: Record<string, unknown>[];
  /** Hold the next coach answer until the returned function is called. */
  holdNextCoachAnswer: () => () => void;
}

function addDays(dateKey: string, days: number): string {
  const [year = 0, month = 1, day = 1] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));

  return date.toISOString().slice(0, 10);
}

/** Splits a range into 7-day buckets from its start, like the server. */
function weeklyBuckets(
  startDate: string,
  endDate: string,
  volumes: readonly number[],
) {
  const weeks = [];
  let index = 0;

  for (let start = startDate; start <= endDate; start = addDays(start, 7)) {
    const end = addDays(start, 6) < endDate ? addDays(start, 6) : endDate;
    const volume = volumes[index] ?? 0;

    weeks.push({
      end_date: end,
      set_count: volume > 0 ? Math.round(volume / 500) : 0,
      start_date: start,
      total_volume: volume,
      workout_count: volume > 0 ? 3 : 0,
    });
    index += 1;
  }

  return weeks;
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/** One workout in the list, so the account is not empty. */
const LIST_ITEM = {
  duration_minutes: 55,
  ended_at: null,
  exercise_ids: [P_BENCH],
  id: "d4d4d4d4-0000-4000-8000-000000000001",
  muscle_groups: ["chest", "triceps"],
  notes: null,
  performed_at: at(11, 23),
  sets_count: 5,
  started_at: null,
};

/**
 * An authenticated account with training history and every 进展 endpoint
 * mocked. The clock is pinned to {@link PROGRESS_NOW}.
 *
 * @param page - Page to install on
 * @param options - Data sets for 均衡 and 每周训练
 * @returns Recorded requests and a way to hold a coach answer
 */
export async function installProgressApp(
  page: Page,
  options: ProgressMockOptions = {},
): Promise<ProgressMocks> {
  await page.clock.setFixedTime(PROGRESS_NOW);
  await installEmptyAuthenticatedApp(page);

  const mocks: ProgressMocks = {
    coachRequests: [],
    holdNextCoachAnswer: () => () => undefined,
    trainingPaths: [],
    trainingRequests: [],
  };
  let held: Promise<void> | null = null;

  mocks.holdNextCoachAnswer = () => {
    let release!: () => void;
    held = new Promise<void>((resolve) => {
      release = resolve;
    });

    return () => release();
  };

  page.on("request", (request: Request) => {
    const url = new URL(request.url());

    if (url.pathname.startsWith("/api/training/")) {
      mocks.trainingPaths.push(url.pathname);
      mocks.trainingRequests.push(url.searchParams);
    }
  });

  await page.route("**/api/workouts?**", (route) =>
    route.fulfill(jsonData({ items: [LIST_ITEM], next_cursor: null })),
  );
  await page.route("**/api/exercises**", (route) =>
    route.fulfill(jsonData({ items: PROGRESS_LIBRARY })),
  );
  await page.route("**/api/training/summary?**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const rows = SUMMARY_SET_COUNTS.map(([id, sets]) => ({
      exercise_id: id,
      exercise_name: NAMES[id] ?? "",
      set_count: sets,
      total_reps: sets * 6,
      total_volume: sets * 400,
    }));

    return route.fulfill(
      jsonData({
        by_exercise: rows,
        evidence: { calculation_rules: [], workout_ids: [LIST_ITEM.id] },
        range: {
          end_date: query.get("end_date"),
          start_date: query.get("start_date"),
        },
        totals: {
          set_count: sum(rows.map((row) => row.set_count)),
          total_reps: sum(rows.map((row) => row.total_reps)),
          total_volume: sum(rows.map((row) => row.total_volume)),
          workout_count: 20,
        },
      }),
    );
  });
  await page.route("**/api/training/exercise-progress?**", async (route) => {
    const query = new URL(route.request().url()).searchParams;
    const exerciseId = query.get("exercise_id") ?? "";
    const sessions = PROGRESS_SESSIONS[exerciseId] ?? [];
    const weights = sessions
      .map((session) => session.max_weight_kg)
      .filter((value): value is number => value !== null);

    if (options.progressDelayMs) {
      await new Promise((resolve) =>
        setTimeout(resolve, options.progressDelayMs),
      );
    }

    return route.fulfill(
      jsonData({
        evidence: {
          calculation_rules: [],
          set_ids: [],
          workout_ids: sessions.map((session) => session.workout_id),
        },
        exercise: {
          exercise_id: exerciseId,
          exercise_name: NAMES[exerciseId] ?? null,
        },
        range: {
          end_date: query.get("end_date"),
          start_date: query.get("start_date"),
        },
        sessions,
        totals: {
          estimated_1rm_kg: null,
          max_reps: sessions.length
            ? Math.max(...sessions.map((session) => session.max_reps))
            : null,
          max_weight_kg: weights.length ? Math.max(...weights) : null,
          set_count: sum(sessions.map((session) => session.set_count)),
          total_reps: sum(sessions.map((session) => session.total_reps)),
          total_volume: sum(sessions.map((session) => session.total_volume)),
          workout_count: sessions.length,
        },
      }),
    );
  });
  await page.route("**/api/training/muscle-load?**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const range = query.get("start_date") === FOUR_WEEKS_START ? "4w" : "12w";
    const groups = BALANCE_SETS[options.balance?.[range] ?? "even"].map(
      (row) => ({ ...row }),
    );
    const total = sum(groups.map((row) => row.weighted_volume));

    for (const row of groups) {
      row.contribution_ratio = total > 0 ? row.weighted_volume / total : 0;
    }

    return route.fulfill(
      jsonData({
        by_muscle_group: groups,
        evidence: { calculation_rules: [], set_ids: [], workout_ids: [] },
        low_volume_muscle_groups: groups.slice(-2),
        range: {
          end_date: query.get("end_date"),
          start_date: query.get("start_date"),
        },
        top_muscle_groups: groups.slice(0, 3),
        totals: {
          muscle_group_count: groups.length,
          set_count: sum(groups.map((row) => row.set_count)),
          total_raw_volume: total,
          total_reps: sum(groups.map((row) => row.total_reps)),
          total_weighted_volume: total,
          workout_count: groups.length > 0 ? 6 : 0,
        },
      }),
    );
  });
  await page.route("**/api/training/weekly-volume?**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const start = query.get("start_date") ?? "";
    const end = query.get("end_date") ?? "";

    return route.fulfill(
      jsonData({
        first_workout_date: WEEKLY_FIRST_WORKOUT[options.weekly ?? "normal"],
        range: { end_date: end, start_date: start },
        weeks: weeklyBuckets(
          start,
          end,
          WEEKLY_SETS[options.weekly ?? "normal"],
        ),
      }),
    );
  });
  await page.route("**/api/assistant/stream-turn**", async (route) => {
    mocks.coachRequests.push(
      route.request().postDataJSON() as Record<string, unknown>,
    );
    const wait = held;
    held = null;

    if (wait) {
      await wait;
    }

    return route.fulfill({
      body: turn("先保持这个重量，再加一组。", {
        messageId: `m-${mocks.coachRequests.length}`,
      }),
      contentType: "text/event-stream",
      status: 200,
    });
  });

  return mocks;
}

/**
 * Words the 进展 page must not show (docs/UI_SPEC.md 6 and the 进展 brief):
 * any English word but kg, and the terms below.
 */
export const BANNED_PROGRESS_TERMS = [
  "容量",
  "加权",
  "确定性",
  "证据",
  "口径",
  "1RM",
  "区间",
];

/**
 * Reads the visible text of the page (hidden tabs are `display: none` and do
 * not count) and returns every banned match.
 *
 * @param page - Page on the 进展 tab
 * @returns Offending words, empty when clean
 */
export async function findBannedProgressCopy(page: Page): Promise<string[]> {
  const { avatar, text } = await page.evaluate(() => ({
    // The avatar is the first letter of the user's nickname: their data.
    avatar:
      document.querySelector('[aria-label="我的"]')?.textContent?.trim() ?? "",
    text: document.body.innerText,
  }));
  const english = [...text.matchAll(/[A-Za-z][A-Za-z_]*/g)]
    .map((match) => match[0])
    .filter((word) => word !== "kg" && word !== avatar);
  const terms = BANNED_PROGRESS_TERMS.filter((term) => text.includes(term));

  return [...english, ...terms];
}
