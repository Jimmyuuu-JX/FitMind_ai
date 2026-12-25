import type {
  AssistantAnswerSource,
  AssistantStructuredAnswer,
} from "./assistant-answer-composer.js";
import type { AssistantRoutedIntent } from "./assistant-intent-router.js";
import {
  PROPOSE_WORKOUT_TOOL_NAME as PROPOSE_TOOL,
  type WorkoutProposal,
} from "../ai/tools/workout-proposal.js";

/** One tool call the coach made in a turn, with the full result it received. */
export interface CoachToolRun {
  name: string;
  args: unknown;
  ok: boolean;
  output: unknown;
  durationMs?: number | undefined;
}

const BULLET_PREFIX = /^\s*(?:[-*•·]|\d+[.、)])\s*/u;
const RECOMMENDATION_PREFIX = /^\s*(?:建议|下一步)[:：]\s*/u;
/** Arrays the model does not need; they stay in the full output for evidence. */
const MODEL_OMITTED_KEYS = new Set(["workout_ids", "set_ids"]);

function collectStrings(value: unknown, key: string, into: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectStrings(item, key, into);
    }
    return;
  }

  if (value === null || typeof value !== "object") {
    return;
  }

  for (const [entryKey, entryValue] of Object.entries(value)) {
    if (entryKey === key && Array.isArray(entryValue)) {
      for (const item of entryValue) {
        if (typeof item === "string") {
          into.add(item);
        }
      }
    } else {
      collectStrings(entryValue, key, into);
    }
  }
}

/**
 * Serializes a tool result for the model, dropping id lists that cost tokens
 * and carry no meaning for an explanation. Counts stay.
 *
 * @param output - The full tool result.
 * @returns JSON text for the tool message.
 */
export function compactToolOutputForModel(output: unknown): string {
  return JSON.stringify(output, (key, value: unknown) => {
    if (MODEL_OMITTED_KEYS.has(key) && Array.isArray(value)) {
      return { count: value.length };
    }

    return value;
  });
}

function sourcesFrom(runs: CoachToolRun[]): AssistantAnswerSource[] {
  const sources = new Map<string, AssistantAnswerSource>();

  for (const run of runs) {
    if (!run.ok || run.name !== "search_training_knowledge") {
      continue;
    }

    const list =
      (run.output as { sources?: AssistantAnswerSource[] } | null)?.sources ??
      [];

    for (const source of list) {
      sources.set(source.id, source);
    }
  }

  return [...sources.values()];
}

/**
 * Picks the closest existing intent label for display and analytics.
 *
 * @param runs - Tool calls of the turn.
 * @returns The intent label.
 */
export function coachIntentFor(runs: CoachToolRun[]): AssistantRoutedIntent {
  const names = new Set(runs.filter((run) => run.ok).map((run) => run.name));
  const usedKnowledge = names.has("search_training_knowledge");
  const usedData = [...names].some(
    (name) =>
      name !== "search_training_knowledge" &&
      name !== "find_exercises" &&
      name !== PROPOSE_TOOL,
  );

  if (usedKnowledge && usedData) {
    return "mixed_tool_rag";
  }

  if (usedKnowledge) {
    return "knowledge";
  }

  if (names.has("get_exercise_progress")) {
    return "progress";
  }

  if (names.has("get_muscle_load")) {
    return "imbalance";
  }

  if (names.has("get_weekly_training_report")) {
    return "weekly_report";
  }

  if (names.has("get_recommendation_context") || names.has(PROPOSE_TOOL)) {
    return "recommendation";
  }

  return usedData ? "summary" : "unsupported";
}

/**
 * Removes headings, bold marks and blank lines, which the chat does not show.
 *
 * @param text - The model's reply, whole or the part received so far.
 * @returns The text as the user sees it.
 */
export function cleanAnswerText(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      line
        .replace(/^#+\s*/u, "")
        .replace(/\*\*/gu, "")
        .trim(),
    )
    .filter((line) => line !== "")
    .join("\n");
}

const TOOL_MARKUP = /<\/?\s*[|｜]/u;

/**
 * Cuts a reply at the first tool call written out as text. A model that is not
 * allowed another call sometimes does that, and none of it is for the user.
 *
 * @param text - The model's reply, whole or the part received so far.
 * @returns The part before it.
 */
export function withoutToolMarkup(text: string): string {
  const index = text.search(TOOL_MARKUP);

  return index === -1 ? text : text.slice(0, index);
}

const FOLLOW_UP_LABEL = "追问";
/** Without the colon the model is talking about the line, which is dropped. */
const FOLLOW_UP_LINE = /^\s*追问(?:\s*[:：]\s*(.*)|.*)$/u;
const MAX_FOLLOW_UPS = 3;
const MAX_FOLLOW_UP_LENGTH = 24;

/**
 * Takes the questions the model offers for the next turn out of its reply.
 *
 * @param reply - The model's reply, whole or the part received so far.
 * @returns The reply without that line, and the questions.
 */
export function splitFollowUps(reply: string): {
  text: string;
  followUps: string[];
} {
  const lines = reply.split("\n");
  const index = lines.findIndex((line) => FOLLOW_UP_LINE.test(line));

  if (index === -1) {
    return { text: reply, followUps: [] };
  }

  const listed = (FOLLOW_UP_LINE.exec(lines[index]!)?.[1] ?? "").split(
    /[|｜]/u,
  );
  // A lone entry is not the list asked for; usually it says 「不写」.
  const questions = (listed.length < 2 ? [] : listed)
    .map((question) => question.trim())
    .filter(
      (question) =>
        question !== "" && Array.from(question).length <= MAX_FOLLOW_UP_LENGTH,
    );

  return {
    text: lines.slice(0, index).join("\n"),
    followUps: [...new Set(questions)].slice(0, MAX_FOLLOW_UPS),
  };
}

/** The part of an unfinished reply that is certain to stay as it is. */
function settledText(raw: string): string {
  const { text } = splitFollowUps(withoutToolMarkup(raw));
  const lastBreak = text.lastIndexOf("\n");
  const lastLine = text.slice(lastBreak + 1).trim();
  const mayBeLabel = lastLine !== "" && FOLLOW_UP_LABEL.startsWith(lastLine);

  return cleanAnswerText(
    mayBeLabel ? text.slice(0, Math.max(0, lastBreak)) : text,
  ).replace(/[*#\s</]+$/u, "");
}

/**
 * Passes a reply on while it is being written.
 *
 * What it sends is always the beginning of the cleaned final text, so the
 * pieces add up to the stored answer. Marks that may still turn into bold, a
 * heading or a tool call, or into the line with follow-up questions, are held back until the
 * next piece decides.
 */
export class AnswerStream {
  private raw = "";
  private sent = "";

  /** @returns The new visible text, or an empty string. */
  public push(piece: string): string {
    this.raw += piece;
    return this.advance(settledText(this.raw));
  }

  public get hasSent(): boolean {
    return this.sent !== "";
  }

  /** The visible text so far, for a reply the user stopped. */
  public get visible(): string {
    return this.sent;
  }

  /**
   * @param text - The final answer text.
   * @returns What is still missing, or null when the text sent so far is not
   *   its beginning and has to be replaced.
   */
  public rest(text: string): string | null {
    return text.startsWith(this.sent) ? text.slice(this.sent.length) : null;
  }

  public reset(): void {
    this.raw = "";
    this.sent = "";
  }

  private advance(text: string): string {
    if (!text.startsWith(this.sent)) {
      return "";
    }

    const added = text.slice(this.sent.length);

    this.sent = text;
    return added;
  }
}

/** The last workout the coach laid out in a turn, for the app to open. */
export function workoutDraftFrom(
  runs: CoachToolRun[],
): WorkoutProposal | undefined {
  const run = runs
    .filter((item) => item.ok && item.name === PROPOSE_TOOL)
    .at(-1);

  return run === undefined ? undefined : (run.output as WorkoutProposal);
}

/**
 * Turns the model's reply into the structured answer the client renders.
 *
 * `text` is the reply as written, which is what the chat shows. The first line
 * also becomes the summary, a line starting with 建议/下一步 the recommendation
 * and the rest bullets, for readers of the structured fields. Evidence and
 * sources come from the tool results, never from the model's text.
 *
 * @param text - The model's final reply.
 * @param runs - Tool calls of the turn.
 * @returns The structured answer.
 */
export function buildCoachAnswer(
  text: string,
  runs: CoachToolRun[],
): AssistantStructuredAnswer {
  const lines = cleanAnswerText(text).split("\n");
  const summary = lines[0] ?? "";
  const bullets: string[] = [];
  let recommendation = "";

  for (const line of lines.slice(1)) {
    if (RECOMMENDATION_PREFIX.test(line)) {
      recommendation = line.replace(RECOMMENDATION_PREFIX, "");
    } else {
      bullets.push(line.replace(BULLET_PREFIX, ""));
    }
  }

  const okRuns = runs.filter((run) => run.ok);
  const outputs = okRuns.map((run) => run.output);
  const workoutIds = new Set<string>();
  const setIds = new Set<string>();
  const rules = new Set<string>();

  collectStrings(outputs, "workout_ids", workoutIds);
  collectStrings(outputs, "set_ids", setIds);
  collectStrings(outputs, "calculation_rules", rules);

  return {
    text: lines.join("\n"),
    summary,
    bullets,
    conclusion: "",
    recommendation,
    evidence: {
      source: "deterministic_tool_executor",
      tool_names: [...new Set(okRuns.map((run) => run.name))],
      workout_ids: [...workoutIds],
      set_ids: [...setIds],
      calculation_rules: [...rules],
    },
    sources: sourcesFrom(runs),
    intent: coachIntentFor(runs),
    limitations: [],
  };
}

/**
 * Renders an answer as the plain text the chat and the history show.
 *
 * @param answer - A structured answer from an earlier turn.
 * @returns Text the model can read as its own earlier reply.
 */
export function answerToHistoryText(answer: AssistantStructuredAnswer): string {
  if (answer.text !== undefined && answer.text !== "") {
    return answer.text;
  }

  return [
    answer.summary,
    ...answer.bullets.map((bullet) => `- ${bullet}`),
    answer.recommendation === "" ? "" : `建议：${answer.recommendation}`,
  ]
    .filter((line) => line !== "")
    .join("\n");
}
