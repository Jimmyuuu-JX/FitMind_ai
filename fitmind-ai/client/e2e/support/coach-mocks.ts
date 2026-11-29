import type { Page, Route } from "@playwright/test";

import { jsonData } from "./core-ui-state-mocks";

/** Fixtures shaped like the real server responses the coach page reads. */

export const BENCH = "aaaa1111-1111-4111-8111-111111111111";
export const ROW = "bbbb2222-2222-4222-8222-222222222222";
export const SQUAT = "cccc3333-3333-4333-8333-333333333333";

export const W_NOV22 = "11110000-0000-4000-8000-000000000001";
export const W_NOV08 = "11110000-0000-4000-8000-000000000002";
export const W_OCT25 = "11110000-0000-4000-8000-000000000003";
export const W_NOV15 = "11110000-0000-4000-8000-000000000004";

export function sse(type: string, payload: Record<string, unknown>): string {
  return `event: ${type}\ndata: ${JSON.stringify({ type, ...payload })}\n\n`;
}

function set(
  id: string,
  exerciseId: string,
  setIndex: number,
  weightKg: number,
  reps: number,
) {
  return {
    created_at: "2026-11-22T12:00:00.000Z",
    exercise_id: exerciseId,
    id,
    is_warmup: false,
    notes: null,
    reps,
    rpe: null,
    set_index: setIndex,
    weight_kg: weightKg,
  };
}

function workout(
  id: string,
  performedAt: string,
  sets: ReturnType<typeof set>[],
) {
  return {
    duration_minutes: 60,
    ended_at: null,
    id,
    notes: null,
    performed_at: performedAt,
    sets,
    started_at: null,
  };
}

/**
 * Four workouts: one with cited and uncited sets of two exercises, one with
 * a cited set next to an uncited exercise, one with nothing cited, and one
 * whose first read fails.
 */
export const WORKOUTS: Record<string, ReturnType<typeof workout>> = {
  [W_NOV22]: workout(W_NOV22, "2026-11-22T12:00:00.000Z", [
    set("s1", BENCH, 1, 77.5, 5),
    set("s2", BENCH, 2, 77.5, 5),
    set("s3", BENCH, 3, 75, 6),
    set("s4", ROW, 1, 60, 8),
    set("s5", ROW, 2, 60, 8),
  ]),
  [W_NOV08]: workout(W_NOV08, "2026-11-08T12:00:00.000Z", [
    set("s6", BENCH, 1, 75, 5),
    set("s7", SQUAT, 1, 100, 5),
  ]),
  [W_OCT25]: workout(W_OCT25, "2026-10-25T12:00:00.000Z", [
    set("s8", SQUAT, 1, 95, 5),
    set("s9", SQUAT, 2, 95, 5),
  ]),
  [W_NOV15]: workout(W_NOV15, "2026-11-15T12:00:00.000Z", [
    set("s10", BENCH, 1, 72.5, 5),
  ]),
};

export const CITED_SET_IDS = ["s1", "s2", "s3", "s4", "s6", "s10"];

export const LIBRARY = [
  dictionaryExercise(BENCH, "bench_press", "Barbell Bench Press", "杠铃卧推"),
  dictionaryExercise(ROW, "barbell_row", "Barbell Row", "杠铃划船"),
  dictionaryExercise(SQUAT, "back_squat", "Back Squat", "杠铃深蹲"),
];

function dictionaryExercise(
  id: string,
  code: string,
  nameEn: string,
  nameZh: string,
) {
  return {
    code,
    common_mistakes_zh: [],
    equipment: "barbell",
    equipment_notes_zh: null,
    id,
    movement_pattern: null,
    muscles: [],
    name_en: nameEn,
    name_zh: nameZh,
    technique_cues_zh: [],
  };
}

interface AnswerOptions {
  messageId: string;
  intent?: string;
  summary?: string;
  workoutIds?: string[];
  setIds?: string[];
  sources?: Array<{ id: string; title: string }>;
  limitations?: string[];
  faithfulness?:
    | { status: "verified" | "flagged"; unverifiedClaims: string[] }
    | undefined;
  safety?: boolean;
  plan?: Record<string, unknown> | undefined;
}

/** `structured_output` as `MockAssistantTurnResponseData` carries it. */
export function structuredOutput(options: AnswerOptions) {
  const intent = options.intent ?? "progress";

  return {
    session_id: "session-coach",
    message_id: options.messageId,
    mode: "auto",
    assistant_type: "coach",
    intent,
    tool_calls: (options.workoutIds ?? []).length
      ? [
          {
            tool_name: "get_exercise_progress",
            status: "success",
            duration_ms: 0,
          },
        ]
      : [],
    answer: {
      summary: options.summary ?? "",
      bullets: [],
      conclusion: "",
      recommendation: "",
      evidence: {
        source: "deterministic_tool_executor",
        tool_names: (options.workoutIds ?? []).length
          ? ["get_exercise_progress"]
          : [],
        workout_ids: options.workoutIds ?? [],
        set_ids: options.setIds ?? [],
        calculation_rules: (options.workoutIds ?? []).length
          ? ["best_set_weight_kg_per_session"]
          : [],
      },
      sources: (options.sources ?? []).map((source) => ({
        ...source,
        category: "programming",
        chunk_text: "渐进超负荷是逐步增加训练刺激。",
        source_type: "seed",
        tags: ["progression"],
      })),
      intent,
      limitations: options.limitations ?? [],
    },
    ...(options.faithfulness
      ? {
          faithfulness: {
            status: options.faithfulness.status,
            checkedNumbers: 4,
            unverifiedClaims: options.faithfulness.unverifiedClaims,
          },
        }
      : {}),
    ...(options.safety ? { safety: { boundary: "medical_boundary" } } : {}),
    ...(options.plan ? { plan: options.plan } : {}),
  };
}

/** One full turn: session, the text in two chunks, the output, done. */
export function turn(text: string, options: AnswerOptions): string {
  const half = Math.ceil(text.length / 2);

  return [
    sse("session", { session_id: "session-coach" }),
    sse("state", { state: "thinking" }),
    sse("answer_delta", { text: text.slice(0, half) }),
    sse("answer_delta", { text: text.slice(half) }),
    sse("structured_output", {
      output: structuredOutput({ ...options, summary: text }),
    }),
    sse("done", { message_id: options.messageId, session_id: "session-coach" }),
  ].join("");
}

export function fulfillStream(route: Route, body: string) {
  return route.fulfill({
    body,
    contentType: "text/event-stream",
    status: 200,
  });
}

/**
 * An account with one workout and a 12-week training summary on 进展 with two
 * exercises to pick from (the 进展 pills).
 */
export async function installAnalysisExercises(page: Page): Promise<void> {
  await page.unroute("**/api/workouts?**");
  await page.route("**/api/workouts?**", (route) =>
    route.fulfill(
      jsonData({
        items: [
          {
            duration_minutes: 60,
            ended_at: null,
            exercise_ids: [BENCH, ROW],
            id: W_NOV22,
            muscle_groups: ["chest", "lats"],
            notes: null,
            performed_at: "2026-11-22T12:00:00.000Z",
            sets_count: 5,
            started_at: null,
          },
        ],
        next_cursor: null,
      }),
    ),
  );
  await page.unroute("**/api/training/summary?**");
  await page.route("**/api/training/summary?**", (route) => {
    const query = new URL(route.request().url()).searchParams;

    return route.fulfill(
      jsonData({
        by_exercise: [
          {
            exercise_id: BENCH,
            exercise_name: "杠铃卧推",
            set_count: 8,
            total_reps: 40,
            total_volume: 3000,
          },
          {
            exercise_id: ROW,
            exercise_name: "杠铃划船",
            set_count: 6,
            total_reps: 48,
            total_volume: 2880,
          },
        ],
        evidence: { calculation_rules: [], workout_ids: [W_NOV22] },
        range: {
          end_date: query.get("end_date") ?? "2026-11-30",
          start_date: query.get("start_date") ?? "2026-11-01",
        },
        totals: {
          set_count: 14,
          total_reps: 88,
          total_volume: 5880,
          workout_count: 2,
        },
      }),
    );
  });
}

/** A saved answer the way `GET /api/assistant/insights` returns it. */
export function savedInsight(id: string, messageId: string, title: string) {
  return {
    id,
    message_id: messageId,
    insight_type: "weekly_report",
    title,
    summary: `${title}的摘要：本周练了 3 次，卧推稳定在 77.5 公斤。`,
    structured_snapshot: {
      message_text: `${title}的全文：本周练了 3 次。\n卧推稳定在 77.5 公斤，下周可以试试 80 公斤。`,
      intent: "weekly_report",
      evidence: {
        workout_count: 3,
        set_count: 12,
        tool_names: ["get_weekly_training_report"],
        calculation_rule_count: 1,
      },
      sources: [],
      limitations: [],
    },
    share_text: `FitMind Insight: ${title}`,
    created_at: "2026-11-20T12:00:00.000Z",
    updated_at: "2026-11-20T12:00:00.000Z",
  };
}

/**
 * Words the coach page must never show: English words other than FitMind
 * and kg, and the developer terms docs/UI_SPEC.md 6 rules out.
 *
 * @param page - Page to read the visible text of
 * @returns Every offending match, empty when clean
 */
export async function findBannedCopy(page: Page): Promise<string[]> {
  const { avatar, text } = await page.evaluate(() => ({
    // The avatar shows the first letter of the user's own nickname: their
    // data, not page copy.
    avatar:
      document.querySelector('[aria-label="我的"]')?.textContent?.trim() ?? "",
    text: document.body.innerText,
  }));
  const english = [...text.matchAll(/[A-Za-z][A-Za-z_]*/g)]
    .map((match) => match[0])
    .filter((word) => word !== "FitMind" && word !== "kg" && word !== avatar);
  const terms = ["智能助手", "洞察"].filter((term) => text.includes(term));

  return [...english, ...terms];
}
