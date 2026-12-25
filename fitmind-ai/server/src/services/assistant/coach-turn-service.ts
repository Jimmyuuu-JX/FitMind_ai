import { z } from "zod";

import {
  createChatMessage,
  createChatSession,
  deleteChatMessages,
  findChatSessionByIdForUser,
  listMessagesForSession,
  type ChatMessageRow,
} from "../../db/chat-repository.js";
import { loadServerEnv } from "../../env.js";
import { HttpError } from "../../utils/http-error.js";
import { getOpenAiCompatibleProviderConfig } from "../ai/openai-compatible-provider-config.js";
import {
  runOpenAiCompatibleToolChat,
  type ToolChatMessage,
  type ToolChatResult,
  type ToolChatToolCall,
} from "../ai/openai-compatible-tool-chat.js";
import type { FindExercisesResult } from "../ai/tools/coach-tools.js";
import { executeAiTool } from "../ai/tools/tool-executor.js";
import { PROPOSE_WORKOUT_TOOL_NAME } from "../ai/tools/workout-proposal.js";
import { beginCoachTurn } from "./active-coach-turns.js";
import {
  verifiedNumbersIn,
  verifyAnswerFaithfulness,
  type AnswerFaithfulnessResult,
} from "./answer-faithfulness.js";
import type { AssistantStructuredAnswer } from "./assistant-answer-composer.js";
import {
  runMockAssistantTurn,
  type AssistantOrchestratorOptions,
  type AssistantTurnExecutionResult,
  type MockAssistantTurnResponseData,
} from "./assistant-orchestrator-service.js";
import {
  getDefaultAssistantProviderGuard,
  type AssistantProviderGuard,
} from "./assistant-provider-guard.js";
import {
  classifyAssistantSafety,
  composeMedicalSafetyAnswer,
  isAssistantSafetyGateEnabled,
} from "./assistant-safety.js";
import type { AssistantStreamEvent } from "./assistant-stream-types.js";
import {
  estimateAssistantProviderCallCostUsd,
  summarizeTurnLlmCalls,
  type AssistantLlmCallRecord,
} from "./assistant-turn-observability.js";
import {
  AnswerStream,
  answerToHistoryText,
  buildCoachAnswer,
  compactToolOutputForModel,
  splitFollowUps,
  withoutToolMarkup,
  workoutDraftFrom,
  type CoachToolRun,
} from "./coach-answer.js";
import {
  buildCoachSystemPrompt,
  COACH_TOOL_SPECS,
  PROPOSE_WORKOUT_SPEC,
} from "./coach-prompt.js";

/** Model calls per turn, including the final answer. */
const MAX_MODEL_CALLS = 6;
/** Words that promise a workout under the answer. */
const CLAIMS_WORKOUT =
  /(?:排|安排|准备)好了|(?:已经|给你|帮你)(?:安排|排)了|照着练|(?:清单|安排|草稿)在下面|下面(?:是|有|这|给你)[^。\n]{0,12}(?:安排|排了|一套|一份|清单|草稿)/u;
/** Said once when they come without a workout. */
const LAY_IT_OUT = `你说安排好了，但这次还没有用 ${PROPOSE_WORKOUT_TOOL_NAME}，用户什么也看不到。先用它安排，再重新回答；如果说的不是这次的训练安排，照原意再答一遍就行。不要提这条提醒。`;
/** Shown over a workout the model laid out without saying anything about it. */
const WORKOUT_READY = "安排好了，可以直接照着练。";
/** Said before the last call, which may not use tools. */
const ANSWER_NOW = "查到这里为止，不能再调用工具。现在直接写给用户看的回答。";
/** Latest messages (user and assistant) sent word for word. */
const HISTORY_MESSAGE_LIMIT = 8;
/** Messages before those, sent as one short line each. */
const EARLIER_MESSAGE_LIMIT = 24;
const EARLIER_QUESTION_LENGTH = 60;
const EARLIER_ANSWER_LENGTH = 100;
/**
 * Reasoning tokens count against this limit too. At 900 a longer question used
 * it up before the answer was written, and the reply came back empty or cut.
 */
const MAX_OUTPUT_TOKENS = 4_000;
/** Later calls carry several tool results, so they get more time than routing calls. */
const MODEL_CALL_TIMEOUT_MS = 90_000;
/** A call that failed this fast is worth one more try; a slow one is not. */
const RETRY_WINDOW_MS = 20_000;
const RETRY_DELAY_MS = 400;
const SUBJECT_LENGTH = 20;
const INCOMPLETE_ANSWER = "这次没能完成分析，请稍后再试，或换个更具体的问法。";
const FALLBACK_TIME_ZONE = "Asia/Shanghai";

/**
 * The coach answers free text only. Requests that carry structure (a quick
 * prompt mode, an explicit range, a tapped exercise, plan preferences) keep the
 * rule-routed pipeline that was built for them.
 */
const coachTurnSchema = z
  .object({
    mode: z.literal("auto"),
    message: z.string().trim().min(1),
    session_id: z.string().uuid().optional(),
    timezone: z.string().trim().min(1).optional(),
  })
  .strict();

/**
 * Fields of a turn request that both pipelines share, taken off before either
 * one validates the rest.
 */
const turnExtrasSchema = z.object({
  /** What the client can show besides text; unknown names are ignored. */
  client_features: z.array(z.string().max(40)).max(20).optional(),
  /** The session's last answer, to be replaced by this turn. */
  replace_message_id: z.string().uuid().optional(),
});

interface TurnExtras {
  canProposeWorkout: boolean;
  offerFollowUps: boolean;
  replaced: ReplacedTurn | null;
}

/** The last question and answer of a session, about to be asked again. */
interface ReplacedTurn {
  sessionId: string;
  messageIds: string[];
}

type CoachTurnInput = z.infer<typeof coachTurnSchema>;

/**
 * Whether the model-led coach is selected for this process.
 *
 * @returns True when `ASSISTANT_ENGINE=coach` and the provider can run it.
 */
export function isCoachEngineEnabled(): boolean {
  const env = loadServerEnv();

  return (
    env.assistantEngine === "coach" &&
    env.assistantProvider === "openai_compatible"
  );
}

/**
 * Runs one assistant turn with whichever pipeline is selected.
 *
 * @param userId - Authenticated user.
 * @param rawInput - Request body.
 * @param options - Stream callback and request-scoped guards.
 * @returns The turn result.
 */
export async function runAssistantTurn(
  userId: string,
  rawInput: unknown,
  options?: AssistantOrchestratorOptions,
): Promise<AssistantTurnExecutionResult> {
  const { turnInput, extras } = await readTurnRequest(userId, rawInput);
  const parsed = coachTurnSchema.safeParse(turnInput);

  if (!isCoachEngineEnabled() || !parsed.success) {
    return runLegacyTurn(userId, turnInput, extras, options);
  }

  return runCoachTurn(userId, parsed.data, extras, options);
}

async function readTurnRequest(
  userId: string,
  rawInput: unknown,
): Promise<{ turnInput: unknown; extras: TurnExtras }> {
  if (
    typeof rawInput !== "object" ||
    rawInput === null ||
    Array.isArray(rawInput)
  ) {
    return {
      turnInput: rawInput,
      extras: {
        canProposeWorkout: false,
        offerFollowUps: false,
        replaced: null,
      },
    };
  }

  const { client_features, replace_message_id, ...turnInput } =
    rawInput as Record<string, unknown>;
  const extras = turnExtrasSchema.parse({
    client_features,
    replace_message_id,
  });
  const features = new Set(extras.client_features);

  return {
    turnInput,
    extras: {
      canProposeWorkout: features.has("workout_draft"),
      offerFollowUps: features.has("follow_ups"),
      replaced:
        extras.replace_message_id === undefined
          ? null
          : await findReplacedTurn(
              userId,
              turnInput.session_id,
              extras.replace_message_id,
            ),
    },
  };
}

async function findReplacedTurn(
  userId: string,
  sessionId: unknown,
  answerId: string,
): Promise<ReplacedTurn> {
  const session = z.string().uuid().parse(sessionId);
  const rows = await listMessagesForSession(session, userId);
  const answer = rows.at(-1);
  const question = rows.at(-2);

  if (answer?.id !== answerId || question?.role !== "user") {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "Only the last answer of a session can be replaced.",
    );
  }

  return { sessionId: session, messageIds: [question.id, answer.id] };
}

/** Runs once the new turn is stored, so a failed turn keeps the old one. */
async function dropReplacedTurn(
  userId: string,
  replaced: ReplacedTurn | null,
): Promise<void> {
  if (replaced !== null) {
    await deleteChatMessages({ userId, ...replaced });
  }
}

async function runLegacyTurn(
  userId: string,
  turnInput: unknown,
  extras: TurnExtras,
  options: AssistantOrchestratorOptions | undefined,
): Promise<AssistantTurnExecutionResult> {
  const result = await runMockAssistantTurn(userId, turnInput, options);

  await dropReplacedTurn(userId, extras.replaced);
  return result;
}

function todayIn(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

async function emit(
  options: AssistantOrchestratorOptions | undefined,
  event: AssistantStreamEvent,
): Promise<void> {
  await options?.onEvent?.(event);
}

function textOf(content: unknown): string {
  if (!Array.isArray(content)) {
    return "";
  }

  return content
    .map((block) =>
      typeof block === "object" &&
      block !== null &&
      typeof (block as { text?: unknown }).text === "string"
        ? (block as { text: string }).text
        : "",
    )
    .join("\n");
}

type StoredTurn = Partial<MockAssistantTurnResponseData>;

function answerTextOf(row: ChatMessageRow): string {
  const answer = (row.structured_output as StoredTurn | null)?.answer;

  return answer === undefined
    ? textOf(row.content)
    : answerToHistoryText(answer);
}

/** An earlier answer with what the user saw around its text. */
function answerInHistory(row: ChatMessageRow): string {
  const stored = row.structured_output as StoredTurn | null;
  const draft = stored?.workout_draft;
  const notes = [
    draft === undefined
      ? ""
      : `（给用户安排了：${draft.exercises
          .map(
            (item) => `${item.exercise_name} ${item.sets} 组 ${item.reps} 次`,
          )
          .join("、")}）`,
    stored?.ended === "stopped" ? "（说到这里，用户让你停下了）" : "",
  ];

  return [answerTextOf(row), ...notes].filter((text) => text !== "").join("\n");
}

function clip(text: string, length: number): string {
  const line = text.replace(/\s+/gu, " ").trim();
  const characters = Array.from(line);

  // A number cut in half would read as another number.
  return characters.length <= length
    ? line
    : `${characters
        .slice(0, length)
        .join("")
        .replace(/[\d.,]+$/u, "")}…`;
}

function earlierRows(rows: ChatMessageRow[]): ChatMessageRow[] {
  return rows
    .slice(0, -HISTORY_MESSAGE_LIMIT)
    .slice(-EARLIER_MESSAGE_LIMIT)
    .filter((row) => row.role !== "tool");
}

function earlierLine(row: ChatMessageRow): string {
  return row.role === "user"
    ? `用户：${clip(textOf(row.content), EARLIER_QUESTION_LENGTH)}`
    : `你：${clip(answerTextOf(row), EARLIER_ANSWER_LENGTH)}`;
}

/**
 * What a long conversation covered before the messages that are sent in full,
 * one short line per message.
 *
 * @param rows - All messages of the session, oldest first.
 * @returns The lines, or undefined when everything is sent in full.
 */
export function earlierConversationFrom(
  rows: ChatMessageRow[],
): string | undefined {
  const lines = earlierRows(rows).map(earlierLine);

  return lines.length === 0 ? undefined : lines.join("\n");
}

/** Earlier turns of the session as chat messages, oldest first. */
export function historyMessagesFrom(rows: ChatMessageRow[]): ToolChatMessage[] {
  const messages: ToolChatMessage[] = [];

  for (const row of rows.slice(-HISTORY_MESSAGE_LIMIT)) {
    if (row.role === "user") {
      const text = textOf(row.content);

      if (text !== "") {
        messages.push({ role: "user", content: text });
      }
    } else if (row.role === "assistant") {
      const text = answerInHistory(row);

      if (text !== "") {
        messages.push({ role: "assistant", content: text });
      }
    }
  }

  return messages;
}

/**
 * Numbers in the earlier answers that {@link historyMessagesFrom} and
 * {@link earlierConversationFrom} send, which passed those answers' own check. The model sees those answers but not the
 * tool results behind them, so this turn's check accepts them too.
 */
export function historyVerifiedNumbersFrom(rows: ChatMessageRow[]): number[] {
  const numbers: number[] = [];

  const sent = [
    ...earlierRows(rows).map((row) => ({ row, text: earlierLine(row) })),
    ...rows
      .slice(-HISTORY_MESSAGE_LIMIT)
      .map((row) => ({ row, text: answerTextOf(row) })),
  ];

  for (const { row, text } of sent) {
    if (row.role !== "assistant") {
      continue;
    }

    const output = row.structured_output as {
      answer?: AssistantStructuredAnswer;
      faithfulness?: AnswerFaithfulnessResult;
    } | null;

    // An answer that was never checked carries nothing over.
    if (output?.answer === undefined || output.faithfulness === undefined) {
      continue;
    }

    numbers.push(
      ...verifiedNumbersIn(text, [
        ...output.faithfulness.unverifiedClaims,
        // Advice given earlier is not something the user lifted.
        ...(output.faithfulness.suggestedNumbers ?? []),
      ]),
    );
  }

  return numbers;
}

async function resolveSession(
  userId: string,
  input: CoachTurnInput,
): Promise<string> {
  if (input.session_id === undefined) {
    const session = await createChatSession({
      userId,
      title: input.message.slice(0, 200),
    });

    return session.id;
  }

  const session = await findChatSessionByIdForUser(input.session_id, userId);

  if (session === null) {
    throw new HttpError(404, "NOT_FOUND", "Chat session was not found.");
  }

  return session.id;
}

/** Sends whatever the client still lacks of the final answer text. */
async function sendRest(
  text: string,
  stream: AnswerStream | undefined,
  options: AssistantOrchestratorOptions | undefined,
): Promise<void> {
  const rest = stream === undefined ? text : stream.rest(text);

  if (rest === "") {
    return;
  }

  if (rest === null) {
    await emit(options, { type: "answer_reset" });
  }

  await emit(options, { type: "state", state: "answering" });
  await emit(options, { type: "answer_delta", text: rest ?? text });
}

async function finishTurn(input: {
  userId: string;
  sessionId: string;
  message: string;
  answer: AssistantStructuredAnswer;
  runs: CoachToolRun[];
  llmCalls: AssistantLlmCallRecord[];
  checkFaithfulness: boolean;
  /** Checked numbers of the earlier answers in this turn's history. */
  carriedNumbers?: readonly number[] | undefined;
  /** Set only for the medical-boundary answer; stored with the turn. */
  safety?: MockAssistantTurnResponseData["safety"] | undefined;
  /** What the client has already received of the answer. */
  stream?: AnswerStream | undefined;
  followUps?: string[] | undefined;
  ended?: MockAssistantTurnResponseData["ended"];
  replaced: ReplacedTurn | null;
  options: AssistantOrchestratorOptions | undefined;
}): Promise<AssistantTurnExecutionResult> {
  const { answer, options } = input;
  const faithfulness = input.checkFaithfulness
    ? verifyAnswerFaithfulness(
        answer,
        // Sets and reps the coach proposed are not something the user did.
        input.runs
          .filter((run) => run.ok && run.name !== PROPOSE_WORKOUT_TOOL_NAME)
          .map((run) => run.output),
        input.carriedNumbers,
        { allowAdvice: true },
      )
    : undefined;
  const draft =
    input.ended === undefined ? workoutDraftFrom(input.runs) : undefined;
  const followUps = input.followUps ?? [];
  const response: MockAssistantTurnResponseData = {
    session_id: input.sessionId,
    mode: "auto",
    assistant_type: "coach",
    intent: answer.intent,
    tool_calls: input.runs.map((run) => ({
      tool_name: run.name,
      status: run.ok ? "success" : "error",
      duration_ms: run.durationMs ?? 0,
    })),
    answer,
    ...(faithfulness === undefined ? {} : { faithfulness }),
    ...(input.safety === undefined ? {} : { safety: input.safety }),
    ...(draft === undefined ? {} : { workout_draft: draft }),
    ...(followUps.length === 0 ? {} : { follow_ups: followUps }),
    ...(input.ended === undefined ? {} : { ended: input.ended }),
  };

  await sendRest(answerToHistoryText(answer), input.stream, options);

  await createChatMessage({
    sessionId: input.sessionId,
    role: "user",
    content: [{ type: "text", text: input.message }],
    structuredOutput: null,
    usage: null,
    metadata: { mode: "auto", engine: "coach" },
  });
  const assistantMessage = await createChatMessage({
    sessionId: input.sessionId,
    role: "assistant",
    content: [{ type: "text", text: answerToHistoryText(answer) }],
    structuredOutput: response,
    usage: null,
    metadata: {
      assistant_type: "coach",
      mode: "auto",
      tool_names: answer.evidence.tool_names,
    },
  });
  await dropReplacedTurn(input.userId, input.replaced);
  const withId = { ...response, message_id: assistantMessage.id };

  await emit(options, { type: "structured_output", output: withId });
  await emit(options, {
    type: "done",
    message_id: assistantMessage.id,
    session_id: input.sessionId,
  });

  return {
    response: withId,
    telemetry: { llm: summarizeTurnLlmCalls(input.llmCalls) },
  };
}

async function runTool(
  userId: string,
  name: string,
  rawArguments: string,
): Promise<CoachToolRun> {
  let args: unknown;

  try {
    args = JSON.parse(rawArguments === "" ? "{}" : rawArguments);
  } catch {
    return {
      name,
      args: rawArguments,
      ok: false,
      output: { error: "arguments are not valid JSON" },
    };
  }

  try {
    return {
      name,
      args,
      ok: true,
      output: await executeAiTool({ userId }, name, args),
    };
  } catch (error) {
    const issues = (error as { issues?: unknown }).issues;

    return {
      name,
      args,
      ok: false,
      output: {
        error: error instanceof Error ? error.message : "tool failed",
        ...(issues === undefined ? {} : { issues }),
      },
    };
  }
}

/** What a tool call is about, for the client to say while it runs. */
function subjectOf(
  name: string,
  rawArguments: string,
  runs: CoachToolRun[],
): string | undefined {
  let args: { query?: unknown; exercise_id?: unknown } | null;

  try {
    args = JSON.parse(rawArguments) as typeof args;
  } catch {
    return undefined;
  }

  if (typeof args?.query === "string") {
    return name === "find_exercises"
      ? clip(args.query, SUBJECT_LENGTH)
      : undefined;
  }

  const exercise = runs
    .filter((run) => run.ok && run.name === "find_exercises")
    .flatMap((run) => (run.output as FindExercisesResult).candidates)
    .find((candidate) => candidate.exercise_id === args?.exercise_id);

  return exercise?.exercise_name;
}

/** Runs the calls of one model reply side by side; results keep their order. */
async function runToolCalls(
  userId: string,
  calls: ToolChatToolCall[],
  earlierRuns: CoachToolRun[],
  options: AssistantOrchestratorOptions | undefined,
): Promise<CoachToolRun[]> {
  return Promise.all(
    calls.map(async (call) => {
      const subject = subjectOf(call.name, call.arguments, earlierRuns);

      await emit(options, {
        type: "tool_call_started",
        tool_name: call.name,
        ...(subject === undefined ? {} : { subject }),
      });
      const startedAt = Date.now();
      const run = await runTool(userId, call.name, call.arguments);
      const durationMs = Date.now() - startedAt;

      await emit(options, {
        type: "tool_call_finished",
        tool_name: call.name,
        status: run.ok ? "success" : "error",
        duration_ms: durationMs,
      });
      return { ...run, durationMs };
    }),
  );
}

function isWorthRetrying(result: ToolChatResult, elapsedMs: number): boolean {
  return (
    elapsedMs < RETRY_WINDOW_MS &&
    // 200 is a reply that broke off half way.
    (result.status === 0 ||
      result.status === 200 ||
      result.status === 429 ||
      result.status >= 500)
  );
}

async function runCoachTurn(
  userId: string,
  input: CoachTurnInput,
  extras: TurnExtras,
  options: AssistantOrchestratorOptions | undefined,
): Promise<AssistantTurnExecutionResult> {
  // Requests over the per-IP real-provider cap keep the deterministic path.
  if (options?.assistantIpGuardDecision?.kind === "fallback") {
    return runLegacyTurn(userId, input, extras, options);
  }

  const safety = isAssistantSafetyGateEnabled()
    ? classifyAssistantSafety(input.message)
    : null;
  const medical =
    safety !== null &&
    safety.boundary === "medical_boundary" &&
    safety.reason !== null;
  const guard = options?.providerGuard ?? getDefaultAssistantProviderGuard();

  // Decide the budget before anything is written or streamed, so a denied
  // turn can still be handed to the deterministic pipeline cleanly. Safety
  // redirects never call the model and do not spend budget.
  if (!medical && guard.guardRealProviderAttempt().kind === "fallback") {
    return runLegacyTurn(userId, input, extras, options);
  }

  await emit(options, { type: "state", state: "thinking" });
  const sessionId = await resolveSession(userId, input);
  const turn = beginCoachTurn(userId, sessionId, {
    question: input.message,
    replacedMessageIds: extras.replaced?.messageIds ?? [],
  });

  try {
    await emit(options, { type: "session", session_id: sessionId });

    if (medical) {
      return await finishTurn({
        userId,
        sessionId,
        message: input.message,
        answer: composeMedicalSafetyAnswer(safety),
        runs: [],
        llmCalls: [],
        checkFaithfulness: false,
        safety: { boundary: "medical_boundary" },
        replaced: extras.replaced,
        options,
      });
    }

    return await answerWithModel({
      userId,
      sessionId,
      input,
      extras,
      guard,
      signal: turn.signal,
      options,
    });
  } finally {
    turn.end();
  }
}

async function answerWithModel(context: {
  userId: string;
  sessionId: string;
  input: CoachTurnInput;
  extras: TurnExtras;
  guard: AssistantProviderGuard;
  signal: AbortSignal;
  options: AssistantOrchestratorOptions | undefined;
}): Promise<AssistantTurnExecutionResult> {
  const { userId, sessionId, input, extras, guard, signal, options } = context;
  const config = getOpenAiCompatibleProviderConfig();
  await emit(options, {
    type: "provider_selected",
    provider: "openai_compatible",
  });

  const timeZone = input.timezone ?? FALLBACK_TIME_ZONE;
  const replacedIds = new Set(extras.replaced?.messageIds);
  const sessionRows = (await listMessagesForSession(sessionId, userId)).filter(
    (row) => !replacedIds.has(row.id),
  );
  const messages: ToolChatMessage[] = [
    {
      role: "system",
      content: buildCoachSystemPrompt({
        today: todayIn(timeZone),
        timeZone,
        earlier: earlierConversationFrom(sessionRows),
        canProposeWorkout: extras.canProposeWorkout,
        offerFollowUps: extras.offerFollowUps,
      }),
    },
    ...historyMessagesFrom(sessionRows),
    { role: "user", content: input.message },
  ];
  const tools = extras.canProposeWorkout
    ? [...COACH_TOOL_SPECS, PROPOSE_WORKOUT_SPEC]
    : COACH_TOOL_SPECS;
  const runs: CoachToolRun[] = [];
  const llmCalls: AssistantLlmCallRecord[] = [];
  const stream = new AnswerStream();

  async function dropStreamed(): Promise<void> {
    if (stream.hasSent) {
      await emit(options, { type: "answer_reset" });
    }
    stream.reset();
  }

  async function callModel(
    toolChoice: "auto" | "none",
  ): Promise<{ result: ToolChatResult; canRetry: boolean }> {
    const startedAt = Date.now();
    const result = await runOpenAiCompatibleToolChat(
      {
        messages,
        tools,
        toolChoice,
        maxTokens: MAX_OUTPUT_TOKENS,
        temperature: 0.5,
      },
      config,
      {
        timeoutMs: MODEL_CALL_TIMEOUT_MS,
        signal,
        onText: async (piece) => {
          const isFirst = !stream.hasSent;
          const text = stream.push(piece);

          if (text === "") {
            return;
          }

          if (isFirst) {
            await emit(options, { type: "state", state: "answering" });
          }
          await emit(options, { type: "answer_delta", text });
        },
      },
    );
    const record: AssistantLlmCallRecord = {
      attempted: result.attempted,
      errored: !result.ok && result.aborted !== true,
      provider: config.provider,
      model: result.model,
      usage: result.usage,
    };

    llmCalls.push(record);
    guard.recordCost(estimateAssistantProviderCallCostUsd(record));

    return {
      result,
      canRetry: !result.ok && isWorthRetrying(result, Date.now() - startedAt),
    };
  }

  async function callModelWithRetry(
    toolChoice: "auto" | "none",
  ): Promise<ToolChatResult> {
    const first = await callModel(toolChoice);

    if (!first.canRetry || signal.aborted) {
      return first.result;
    }

    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));

    if (
      signal.aborted ||
      guard.guardRealProviderAttempt().kind === "fallback"
    ) {
      return first.result;
    }

    await dropStreamed();
    return (await callModel(toolChoice)).result;
  }

  let finalText: string | null = null;
  let wasAskedForWorkout = false;

  for (let call = 0; call < MAX_MODEL_CALLS && !signal.aborted; call += 1) {
    if (call > 0 && guard.guardRealProviderAttempt().kind === "fallback") {
      break;
    }

    const lastCall = call === MAX_MODEL_CALLS - 1;

    if (lastCall) {
      messages.push({ role: "system", content: ANSWER_NOW });
    }

    const result = await callModelWithRetry(lastCall ? "none" : "auto");

    if (signal.aborted) {
      break;
    }

    if (!result.ok) {
      // With nothing looked up or said yet, the deterministic pipeline can
      // still answer; later failures end the loop.
      if (runs.length === 0 && !stream.hasSent) {
        return runLegacyTurn(
          userId,
          { ...input, session_id: sessionId },
          extras,
          options,
        );
      }

      break;
    }

    if (result.toolCalls.length === 0) {
      finalText = withoutToolMarkup(result.content ?? "").trim();

      if (
        extras.canProposeWorkout &&
        !lastCall &&
        !wasAskedForWorkout &&
        workoutDraftFrom(runs) === undefined &&
        CLAIMS_WORKOUT.test(finalText)
      ) {
        wasAskedForWorkout = true;
        await dropStreamed();
        messages.push(
          { role: "assistant", content: finalText },
          { role: "system", content: LAY_IT_OUT },
        );
        continue;
      }

      break;
    }

    // Text before a lookup is thinking aloud, not the answer.
    await dropStreamed();
    messages.push({
      role: "assistant",
      content: result.content,
      tool_calls: result.toolCalls,
    });
    await emit(options, { type: "state", state: "tool_calling" });

    const newRuns = await runToolCalls(userId, result.toolCalls, runs, options);

    runs.push(...newRuns);
    newRuns.forEach((run, index) => {
      messages.push({
        role: "tool",
        tool_call_id: result.toolCalls[index]!.id,
        content: compactToolOutputForModel(run.output),
      });
    });
    await emit(options, { type: "state", state: "thinking" });
  }

  const written = splitFollowUps(finalText ?? "");

  // The workout is laid out and only the words are missing: hand it over.
  if (
    finalText !== null &&
    written.text.trim() === "" &&
    workoutDraftFrom(runs) !== undefined
  ) {
    written.text = WORKOUT_READY;
  }

  const ended =
    written.text.trim() !== ""
      ? undefined
      : signal.aborted
        ? ("stopped" as const)
        : ("failed" as const);

  if (ended === "stopped" && !stream.hasSent) {
    return leaveUnanswered({ sessionId, runs, llmCalls, options });
  }

  // A number the stop cut in half would read as another number.
  const partial = stream.visible.replace(/[\d.,]+$/u, "").trimEnd();

  return finishTurn({
    userId,
    sessionId,
    message: input.message,
    answer: buildCoachAnswer(
      ended === undefined ? written.text : partial || INCOMPLETE_ANSWER,
      runs,
    ),
    runs,
    llmCalls,
    checkFaithfulness: true,
    carriedNumbers: historyVerifiedNumbersFrom(sessionRows),
    stream,
    followUps: ended === undefined ? written.followUps : [],
    ended,
    replaced: extras.replaced,
    options,
  });
}

/** Stopped before a word was written: nothing is stored. */
async function leaveUnanswered(input: {
  sessionId: string;
  runs: CoachToolRun[];
  llmCalls: AssistantLlmCallRecord[];
  options: AssistantOrchestratorOptions | undefined;
}): Promise<AssistantTurnExecutionResult> {
  await emit(input.options, { type: "done", session_id: input.sessionId });
  const answer = buildCoachAnswer("", input.runs);

  return {
    response: {
      session_id: input.sessionId,
      mode: "auto",
      assistant_type: "coach",
      intent: answer.intent,
      tool_calls: [],
      answer,
      ended: "stopped",
    },
    telemetry: { llm: summarizeTurnLlmCalls(input.llmCalls) },
  };
}
