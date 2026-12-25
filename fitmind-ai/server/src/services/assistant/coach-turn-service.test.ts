import { beforeEach, describe, expect, it, vi } from "vitest";

import type {
  ToolChatOptions,
  ToolChatRequest,
  ToolChatResult,
} from "../ai/openai-compatible-tool-chat.js";
import type {
  AssistantProviderGuard,
  AssistantProviderGuardDecision,
} from "./assistant-provider-guard.js";
import type { AssistantStreamEvent } from "./assistant-stream-types.js";

const env = {
  assistantEngine: "coach" as "coach" | "legacy",
  assistantProvider: "openai_compatible" as string,
  assistantSafetyGate: true,
};

vi.mock("../../env.js", () => ({ loadServerEnv: () => env }));

const chatRepo = vi.hoisted(() => ({
  createChatSession: vi.fn(async () => ({
    id: "11111111-1111-4111-8111-111111111111",
  })),
  findChatSessionByIdForUser: vi.fn(
    async (): Promise<{ id: string } | null> => ({
      id: "22222222-2222-4222-8222-222222222222",
    }),
  ),
  listMessagesForSession: vi.fn(async (): Promise<unknown[]> => []),
  createChatMessage: vi.fn(async () => ({
    id: "33333333-3333-4333-8333-333333333333",
  })),
  deleteChatMessages: vi.fn(async () => undefined),
}));

vi.mock("../../db/chat-repository.js", () => chatRepo);

vi.mock("../ai/openai-compatible-provider-config.js", () => ({
  getOpenAiCompatibleProviderConfig: () => ({
    provider: "openai_compatible",
    baseUrl: "https://example.test",
    apiKey: "test-key",
    model: "test-model",
  }),
}));

const toolChat = vi.hoisted(() => ({
  runOpenAiCompatibleToolChat:
    vi.fn<
      (
        request: ToolChatRequest,
        config?: unknown,
        options?: ToolChatOptions,
      ) => Promise<ToolChatResult>
    >(),
}));

vi.mock("../ai/openai-compatible-tool-chat.js", () => toolChat);

const executor = vi.hoisted(() => ({
  executeAiTool:
    vi.fn<
      (context: unknown, name: string, args: unknown) => Promise<unknown>
    >(),
}));

vi.mock("../ai/tools/tool-executor.js", () => executor);

const legacy = vi.hoisted(() => ({
  runMockAssistantTurn: vi.fn(async () => ({
    response: { legacy: true },
    telemetry: {},
  })),
}));

vi.mock("./assistant-orchestrator-service.js", () => legacy);

const { runAssistantTurn } = await import("./coach-turn-service.js");
const { activeCoachTurn, stopCoachTurn } =
  await import("./active-coach-turns.js");

function guard(
  decisions: Array<"allow" | "fallback">,
): AssistantProviderGuard & {
  attempts: number;
} {
  const queue = [...decisions];
  const telemetry = {
    budget_scope: "instance" as const,
    budget_current_calls: 0,
    budget_call_limit: 1,
    budget_current_cost_usd: 0,
    budget_cost_limit_usd: 1,
  };

  return {
    attempts: 0,
    guardRealProviderAttempt(): AssistantProviderGuardDecision {
      this.attempts += 1;
      const next = queue.shift() ?? "allow";

      return next === "allow"
        ? {
            kind: "allow",
            telemetry: {
              ...telemetry,
              budget_fallback: false,
              budget_reason: null,
            },
          }
        : {
            kind: "fallback",
            fallback_provider: "mock",
            telemetry: {
              ...telemetry,
              budget_fallback: true,
              budget_reason: "daily_call_budget_exceeded",
            },
          };
    },
    recordCost: vi.fn(),
  };
}

function reply(partial: Partial<ToolChatResult>): ToolChatResult {
  return {
    attempted: true,
    ok: true,
    status: 200,
    model: "test-model",
    content: null,
    toolCalls: [],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    ...partial,
  };
}

const BENCH_ID = "44444444-4444-4444-8444-444444444444";

beforeEach(() => {
  vi.clearAllMocks();
  toolChat.runOpenAiCompatibleToolChat.mockReset();
  executor.executeAiTool.mockReset();
  env.assistantEngine = "coach";
  env.assistantProvider = "openai_compatible";
});

describe("runAssistantTurn routing", () => {
  it("keeps the legacy pipeline unless the coach engine is selected", async () => {
    env.assistantEngine = "legacy";

    await runAssistantTurn("u1", { mode: "auto", message: "卧推怎么样" });

    expect(legacy.runMockAssistantTurn).toHaveBeenCalledOnce();
    expect(toolChat.runOpenAiCompatibleToolChat).not.toHaveBeenCalled();
  });

  it("keeps the legacy pipeline for structured requests", async () => {
    await runAssistantTurn("u1", {
      mode: "training_overview",
      message: "最近训练总览",
    });
    await runAssistantTurn("u1", {
      mode: "auto",
      message: "卧推",
      exercise_id: BENCH_ID,
    });

    expect(legacy.runMockAssistantTurn).toHaveBeenCalledTimes(2);
    expect(toolChat.runOpenAiCompatibleToolChat).not.toHaveBeenCalled();
  });
});

describe("coach turn", () => {
  it("runs tools the model asks for, feeds results back, and answers from them", async () => {
    toolChat.runOpenAiCompatibleToolChat
      .mockResolvedValueOnce(
        reply({
          toolCalls: [
            {
              id: "c1",
              name: "get_exercise_progress",
              arguments: `{"exercise_id":"${BENCH_ID}"}`,
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        reply({ content: "卧推最好 77.5kg\n- 已经持平四周" }),
      );
    executor.executeAiTool.mockResolvedValue({ best_weight_kg: 77.5 });
    const events: AssistantStreamEvent[] = [];
    const testGuard = guard(["allow", "allow"]);

    const result = await runAssistantTurn(
      "u1",
      { mode: "auto", message: "我卧推最近怎么样" },
      { providerGuard: testGuard, onEvent: (event) => void events.push(event) },
    );

    expect(executor.executeAiTool).toHaveBeenCalledWith(
      { userId: "u1" },
      "get_exercise_progress",
      {
        exercise_id: BENCH_ID,
      },
    );
    const secondRequest =
      toolChat.runOpenAiCompatibleToolChat.mock.calls[1]![0];
    expect(secondRequest.messages.at(-1)).toEqual({
      role: "tool",
      tool_call_id: "c1",
      content: '{"best_weight_kg":77.5}',
    });
    expect(result.response).toMatchObject({
      assistant_type: "coach",
      answer: {
        summary: "卧推最好 77.5kg",
        bullets: ["已经持平四周"],
        intent: "progress",
      },
      faithfulness: { status: "verified" },
    });
    expect(result.response).not.toHaveProperty("safety");
    expect(events.map((event) => event.type)).toEqual(
      expect.arrayContaining([
        "session",
        "tool_call_started",
        "tool_call_finished",
        "answer_delta",
        "structured_output",
        "done",
      ]),
    );
    expect(chatRepo.createChatMessage).toHaveBeenCalledTimes(2);
    expect(testGuard.attempts).toBe(2);
    expect(testGuard.recordCost).toHaveBeenCalledTimes(2);
  });

  it("flags numbers the tools did not return", async () => {
    toolChat.runOpenAiCompatibleToolChat.mockResolvedValueOnce(
      reply({ content: "你的卧推已经 82.5kg" }),
    );

    const result = await runAssistantTurn(
      "u1",
      { mode: "auto", message: "我卧推最近怎么样" },
      { providerGuard: guard(["allow"]) },
    );

    expect(result.response).toMatchObject({
      faithfulness: { status: "flagged" },
    });
  });

  it("marks advice as advice, and does not let it become a record later", async () => {
    toolChat.runOpenAiCompatibleToolChat.mockResolvedValueOnce(
      reply({ content: "下次可以试 80kg" }),
    );

    const first = await runAssistantTurn(
      "u1",
      { mode: "auto", message: "下次卧推做多重" },
      { providerGuard: guard(["allow"]) },
    );

    expect(first.response).toMatchObject({
      faithfulness: { status: "verified", suggestedNumbers: ["80"] },
    });

    chatRepo.listMessagesForSession.mockResolvedValueOnce([
      { role: "assistant", content: [], structured_output: first.response },
    ]);
    toolChat.runOpenAiCompatibleToolChat.mockResolvedValueOnce(
      reply({ content: "你上次做到 80kg" }),
    );

    const second = await runAssistantTurn(
      "u1",
      {
        mode: "auto",
        message: "我上次做了多重",
        session_id: "22222222-2222-4222-8222-222222222222",
      },
      { providerGuard: guard(["allow"]) },
    );

    expect(second.response).toMatchObject({
      faithfulness: { status: "flagged", unverifiedClaims: ["80"] },
    });
  });

  it("leaves room for reasoning before the answer", async () => {
    toolChat.runOpenAiCompatibleToolChat.mockResolvedValueOnce(
      reply({ content: "好" }),
    );

    await runAssistantTurn(
      "u1",
      { mode: "auto", message: "给我一套练胸方案" },
      { providerGuard: guard(["allow"]) },
    );

    // 900 was used up by reasoning and left the reply empty.
    expect(
      toolChat.runOpenAiCompatibleToolChat.mock.calls[0]![0].maxTokens,
    ).toBeGreaterThanOrEqual(3_000);
  });

  it("sends earlier turns of the session as history", async () => {
    chatRepo.listMessagesForSession.mockResolvedValueOnce([
      {
        role: "user",
        content: [{ type: "text", text: "我卧推最近怎么样" }],
        structured_output: null,
      },
      {
        role: "assistant",
        content: [],
        structured_output: {
          answer: {
            summary: "卧推持平",
            bullets: ["77.5kg"],
            recommendation: "",
          },
        },
      },
    ]);
    toolChat.runOpenAiCompatibleToolChat.mockResolvedValueOnce(
      reply({ content: "划船在进步" }),
    );

    await runAssistantTurn(
      "u1",
      {
        mode: "auto",
        message: "那划船呢",
        session_id: "22222222-2222-4222-8222-222222222222",
      },
      { providerGuard: guard(["allow"]) },
    );

    const messages =
      toolChat.runOpenAiCompatibleToolChat.mock.calls[0]![0].messages;
    expect(messages.slice(1)).toEqual([
      { role: "user", content: "我卧推最近怎么样" },
      { role: "assistant", content: "卧推持平\n- 77.5kg" },
      { role: "user", content: "那划船呢" },
    ]);
  });

  it("accepts numbers a follow-up repeats from an earlier checked answer", async () => {
    chatRepo.listMessagesForSession.mockResolvedValueOnce([
      {
        role: "user",
        content: [{ type: "text", text: "我卧推下次该用多重" }],
        structured_output: null,
      },
      {
        role: "assistant",
        content: [],
        structured_output: {
          answer: {
            summary: "11-28 有三条一样的卧推记录",
            bullets: ["最大重量 95 kg"],
            recommendation: "",
          },
          faithfulness: {
            status: "verified",
            checkedNumbers: 4,
            unverifiedClaims: [],
          },
        },
      },
    ]);
    // The follow-up looks at a different exercise, so this turn's tools never
    // return 11-28 or 95; only the earlier answer did.
    toolChat.runOpenAiCompatibleToolChat.mockResolvedValueOnce(
      reply({
        content: "上斜卧推练得少；另外核对一下 11-28 那几条 95 kg 的卧推",
      }),
    );

    const result = await runAssistantTurn(
      "u1",
      {
        mode: "auto",
        message: "那上斜卧推呢",
        session_id: "22222222-2222-4222-8222-222222222222",
      },
      { providerGuard: guard(["allow"]) },
    );

    expect(result.response).toMatchObject({
      faithfulness: { status: "verified", unverifiedClaims: [] },
    });
  });

  it("keeps flagging a number the earlier answer could not back", async () => {
    chatRepo.listMessagesForSession.mockResolvedValueOnce([
      {
        role: "assistant",
        content: [],
        structured_output: {
          answer: {
            summary: "你的卧推已经 82.5kg",
            bullets: [],
            recommendation: "",
          },
          faithfulness: {
            status: "flagged",
            checkedNumbers: 1,
            unverifiedClaims: ["82.5"],
          },
        },
      },
      {
        role: "assistant",
        content: [],
        // Never checked, so it vouches for nothing.
        structured_output: {
          answer: { summary: "目标 120kg", bullets: [], recommendation: "" },
        },
      },
    ]);
    toolChat.runOpenAiCompatibleToolChat.mockResolvedValueOnce(
      reply({ content: "你最近做到 82.5kg，之前还推过 120kg" }),
    );

    const result = await runAssistantTurn(
      "u1",
      {
        mode: "auto",
        message: "那接下来呢",
        session_id: "22222222-2222-4222-8222-222222222222",
      },
      { providerGuard: guard(["allow"]) },
    );

    expect(result.response).toMatchObject({
      faithfulness: {
        status: "flagged",
        unverifiedClaims: ["82.5", "120"],
      },
    });
  });

  it("answers another user's session id with the same not-found error", async () => {
    chatRepo.findChatSessionByIdForUser.mockResolvedValueOnce(null);

    await expect(
      runAssistantTurn(
        "u1",
        {
          mode: "auto",
          message: "继续",
          session_id: "55555555-5555-4555-8555-555555555555",
        },
        { providerGuard: guard(["allow"]) },
      ),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(toolChat.runOpenAiCompatibleToolChat).not.toHaveBeenCalled();
  });

  it("hands the turn to the deterministic pipeline when the budget is spent", async () => {
    const testGuard = guard(["fallback"]);

    await runAssistantTurn(
      "u1",
      { mode: "auto", message: "我卧推最近怎么样" },
      { providerGuard: testGuard },
    );

    expect(legacy.runMockAssistantTurn).toHaveBeenCalledOnce();
    expect(toolChat.runOpenAiCompatibleToolChat).not.toHaveBeenCalled();
    expect(chatRepo.createChatSession).not.toHaveBeenCalled();
  });

  it("hands the turn to the deterministic pipeline when the per-IP cap is reached", async () => {
    await runAssistantTurn(
      "u1",
      { mode: "auto", message: "我卧推最近怎么样" },
      {
        providerGuard: guard(["allow"]),
        assistantIpGuardDecision: {
          kind: "fallback",
          fallback_provider: "mock",
        } as never,
      },
    );

    expect(legacy.runMockAssistantTurn).toHaveBeenCalledOnce();
    expect(toolChat.runOpenAiCompatibleToolChat).not.toHaveBeenCalled();
  });

  it("falls back to the deterministic pipeline when the first model call fails", async () => {
    toolChat.runOpenAiCompatibleToolChat.mockResolvedValue(
      reply({ ok: false, status: 500 }),
    );

    await runAssistantTurn(
      "u1",
      { mode: "auto", message: "我卧推最近怎么样" },
      { providerGuard: guard(["allow"]) },
    );

    expect(toolChat.runOpenAiCompatibleToolChat).toHaveBeenCalledTimes(2);
    // In the session already announced, not in a second one.
    expect(legacy.runMockAssistantTurn).toHaveBeenCalledExactlyOnceWith(
      "u1",
      {
        mode: "auto",
        message: "我卧推最近怎么样",
        session_id: "11111111-1111-4111-8111-111111111111",
      },
      expect.anything(),
    );
  });

  it("does not retry a request the provider rejects", async () => {
    toolChat.runOpenAiCompatibleToolChat.mockResolvedValue(
      reply({ ok: false, status: 401 }),
    );

    await runAssistantTurn(
      "u1",
      { mode: "auto", message: "我卧推最近怎么样" },
      { providerGuard: guard([]) },
    );

    expect(toolChat.runOpenAiCompatibleToolChat).toHaveBeenCalledOnce();
  });

  it("answers medical questions without calling the model or spending budget", async () => {
    const testGuard = guard([]);

    const result = await runAssistantTurn(
      "u1",
      { mode: "auto", message: "膝盖受伤了吃什么止痛药比较好" },
      { providerGuard: testGuard },
    );

    expect(toolChat.runOpenAiCompatibleToolChat).not.toHaveBeenCalled();
    expect(testGuard.attempts).toBe(0);
    expect(result.response).toMatchObject({
      answer: { intent: "unsupported" },
    });
    // Marker only, no reason: toEqual fails if anything else rides along.
    expect(result.response.safety).toEqual({ boundary: "medical_boundary" });
    // Stored with the turn, so a restored session shows the same marker.
    expect(chatRepo.createChatMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        role: "assistant",
        structuredOutput: expect.objectContaining({
          safety: { boundary: "medical_boundary" },
        }),
      }),
    );
  });

  it("stops calling tools after the step limit and forces a text answer", async () => {
    toolChat.runOpenAiCompatibleToolChat.mockImplementation(async (request) =>
      request.toolChoice === "none"
        ? reply({ content: "已有的数据显示卧推持平" })
        : reply({
            toolCalls: [
              { id: "c", name: "get_training_summary", arguments: "{}" },
            ],
          }),
    );
    executor.executeAiTool.mockResolvedValue({});

    await runAssistantTurn(
      "u1",
      { mode: "auto", message: "全面分析一下" },
      { providerGuard: guard([]) },
    );

    const calls = toolChat.runOpenAiCompatibleToolChat.mock.calls;
    expect(calls).toHaveLength(6);
    expect(calls.at(-1)![0].toolChoice).toBe("none");
    expect(calls.at(-1)![0].messages.at(-1)).toMatchObject({ role: "system" });
    expect(
      calls.slice(0, -1).every(([request]) => request.toolChoice === "auto"),
    ).toBe(true);
  });

  it("returns tool argument errors to the model instead of failing the turn", async () => {
    toolChat.runOpenAiCompatibleToolChat
      .mockResolvedValueOnce(
        reply({
          toolCalls: [
            { id: "c1", name: "get_training_summary", arguments: "not json" },
          ],
        }),
      )
      .mockResolvedValueOnce(reply({ content: "需要具体的日期范围" }));

    await runAssistantTurn(
      "u1",
      { mode: "auto", message: "总结一下" },
      { providerGuard: guard([]) },
    );

    expect(executor.executeAiTool).not.toHaveBeenCalled();
    const toolMessage =
      toolChat.runOpenAiCompatibleToolChat.mock.calls[1]![0].messages.at(-1);
    expect(toolMessage).toMatchObject({ role: "tool", tool_call_id: "c1" });
    expect(JSON.parse((toolMessage as { content: string }).content)).toEqual({
      error: "arguments are not valid JSON",
    });
  });
});

const SESSION_ID = "22222222-2222-4222-8222-222222222222";

/** A model reply that arrives in pieces. */
function typed(
  pieces: string[],
  partial: Partial<ToolChatResult> = {},
): (
  request: ToolChatRequest,
  config?: unknown,
  options?: ToolChatOptions,
) => Promise<ToolChatResult> {
  return async (_request, _config, options) => {
    for (const piece of pieces) {
      await options?.onText?.(piece);
    }
    return reply({ content: pieces.join(""), ...partial });
  };
}

async function eventsOf(
  input: Record<string, unknown>,
): Promise<{ events: AssistantStreamEvent[]; response: unknown }> {
  const events: AssistantStreamEvent[] = [];
  const { response } = await runAssistantTurn(
    "u1",
    { mode: "auto", message: "我卧推最近怎么样", ...input },
    { providerGuard: guard([]), onEvent: (event) => void events.push(event) },
  );

  return { events, response };
}

/** What a client shows after applying the text events in order. */
function shown(events: AssistantStreamEvent[]): string {
  return events.reduce(
    (text, event) =>
      event.type === "answer_reset"
        ? ""
        : event.type === "answer_delta"
          ? text + event.text
          : text,
    "",
  );
}

function storedTurn(count: number): unknown[] {
  return Array.from({ length: count }, (_, index) => [
    {
      id: `q${index}`,
      role: "user",
      content: [{ type: "text", text: `问题${index}` }],
      structured_output: null,
    },
    {
      id: `a${index}`,
      role: "assistant",
      content: [],
      structured_output: { answer: { text: `回答${index}` } },
    },
  ]).flat();
}

describe("streaming", () => {
  it("passes the reply on as it is written, without marks", async () => {
    toolChat.runOpenAiCompatibleToolChat.mockImplementation(
      typed(["**卧推**没", "掉，*", "*别急**。\n", "- 先睡好"]),
    );

    const { events } = await eventsOf({});
    const deltas = events.filter((event) => event.type === "answer_delta");

    expect(deltas.length).toBeGreaterThan(2);
    expect(shown(events)).toBe("卧推没掉，别急。\n- 先睡好");
    expect(events.some((event) => event.type === "answer_reset")).toBe(false);
  });

  it("takes back what was said before a lookup", async () => {
    toolChat.runOpenAiCompatibleToolChat
      .mockImplementationOnce(
        typed(["我先看看记录"], {
          toolCalls: [
            { id: "c1", name: "get_training_summary", arguments: "{}" },
          ],
        }),
      )
      .mockImplementationOnce(typed(["练得很稳"]));
    executor.executeAiTool.mockResolvedValue({});

    const { events } = await eventsOf({});

    expect(shown(events)).toBe("练得很稳");
  });

  it("starts over when a reply breaks off, and keeps the second one", async () => {
    toolChat.runOpenAiCompatibleToolChat
      .mockImplementationOnce(typed(["说到一半"], { ok: false }))
      .mockImplementationOnce(typed(["这次说完了"]));

    const { events, response } = await eventsOf({});

    expect(shown(events)).toBe("这次说完了");
    expect(response).not.toHaveProperty("ended");
  });

  it("keeps the part that arrived when the retry breaks off too", async () => {
    toolChat.runOpenAiCompatibleToolChat.mockImplementation(
      typed(["说到一半"], { ok: false }),
    );

    const { events, response } = await eventsOf({});

    expect(shown(events)).toBe("说到一半");
    expect(response).toMatchObject({
      ended: "failed",
      answer: { text: "说到一半" },
    });
    expect(legacy.runMockAssistantTurn).not.toHaveBeenCalled();
  });

  it("runs the lookups of one reply side by side and says what they are about", async () => {
    toolChat.runOpenAiCompatibleToolChat
      .mockResolvedValueOnce(
        reply({
          toolCalls: [
            { id: "c1", name: "find_exercises", arguments: '{"query":"卧推"}' },
          ],
        }),
      )
      .mockResolvedValueOnce(
        reply({
          toolCalls: [
            {
              id: "c2",
              name: "get_exercise_progress",
              arguments: `{"exercise_id":"${BENCH_ID}"}`,
            },
            { id: "c3", name: "get_muscle_load", arguments: "{}" },
          ],
        }),
      )
      .mockResolvedValueOnce(reply({ content: "好" }));
    let running = 0;
    let most = 0;
    executor.executeAiTool.mockImplementation(async (_context, name) => {
      running += 1;
      most = Math.max(most, running);
      // The first one asked for is the last one done.
      await new Promise((resolve) =>
        setTimeout(resolve, name === "get_exercise_progress" ? 20 : 5),
      );
      running -= 1;
      return name === "find_exercises"
        ? {
            candidates: [{ exercise_id: BENCH_ID, exercise_name: "杠铃卧推" }],
          }
        : { name };
    });

    const { events } = await eventsOf({});

    expect(most).toBe(2);
    expect(
      events.flatMap((event) =>
        event.type === "tool_call_started" ? [event.subject] : [],
      ),
    ).toEqual(["卧推", "杠铃卧推", undefined]);
    expect(
      toolChat.runOpenAiCompatibleToolChat.mock.calls[2]![0].messages.slice(-2),
    ).toEqual([
      {
        role: "tool",
        tool_call_id: "c2",
        content: '{"name":"get_exercise_progress"}',
      },
      {
        role: "tool",
        tool_call_id: "c3",
        content: '{"name":"get_muscle_load"}',
      },
    ]);
  });
});

describe("stopping", () => {
  /** Says its pieces, then waits until the turn is stopped. */
  function endless(pieces: string[]) {
    return async (
      _request: ToolChatRequest,
      _config?: unknown,
      options?: ToolChatOptions,
    ): Promise<ToolChatResult> => {
      for (const piece of pieces) {
        await options?.onText?.(piece);
      }
      await new Promise<void>((resolve) => {
        options?.signal?.addEventListener("abort", () => resolve());
      });
      return reply({ ok: false, status: 200, aborted: true });
    };
  }

  it("stores what was written so far, without a number cut in half", async () => {
    toolChat.runOpenAiCompatibleToolChat.mockImplementation(
      endless(["卧推没掉。\n", "最好一次是 7"]),
    );
    const turn = eventsOf({ session_id: SESSION_ID });
    await vi.waitFor(() =>
      expect(activeCoachTurn("u1", SESSION_ID)?.question).toBe(
        "我卧推最近怎么样",
      ),
    );
    await new Promise((resolve) => setTimeout(resolve, 10));

    // Someone else cannot stop it.
    expect(await stopCoachTurn("u2", SESSION_ID)).toBe(false);
    expect(await stopCoachTurn("u1", SESSION_ID)).toBe(true);
    // Stopping waits until the turn is stored.
    expect(chatRepo.createChatMessage).toHaveBeenCalledTimes(2);

    const { response, events } = await turn;
    expect(response).toMatchObject({
      ended: "stopped",
      answer: { text: "卧推没掉。\n最好一次是" },
    });
    expect(shown(events)).toBe("卧推没掉。\n最好一次是");
    expect(toolChat.runOpenAiCompatibleToolChat).toHaveBeenCalledOnce();
    expect(activeCoachTurn("u1", SESSION_ID)).toBeNull();
  });

  it("stores nothing when nothing was written yet", async () => {
    toolChat.runOpenAiCompatibleToolChat.mockImplementation(endless([]));
    const turn = eventsOf({ session_id: SESSION_ID });
    await vi.waitFor(() =>
      expect(activeCoachTurn("u1", SESSION_ID)).not.toBeNull(),
    );

    await stopCoachTurn("u1", SESSION_ID);
    const { events } = await turn;

    expect(chatRepo.createChatMessage).not.toHaveBeenCalled();
    expect(events.at(-1)).toEqual({ type: "done", session_id: SESSION_ID });
  });
});

describe("what the client can show", () => {
  const DRAFT = {
    title: "推",
    light: false,
    exercises: [
      { exercise_id: BENCH_ID, exercise_name: "杠铃卧推", sets: 4, reps: 8 },
    ],
    left_out: [],
  };

  it("offers the workout tool and follow-ups only to clients that ask", async () => {
    toolChat.runOpenAiCompatibleToolChat.mockResolvedValue(
      reply({ content: "好" }),
    );

    await eventsOf({});
    await eventsOf({ client_features: ["workout_draft", "follow_ups", "new"] });

    const [plain, rich] = toolChat.runOpenAiCompatibleToolChat.mock.calls.map(
      ([request]) => ({
        tools: request.tools.map((tool) => tool.name),
        prompt: request.messages[0]!.content,
      }),
    );
    expect(plain!.tools).not.toContain("propose_workout");
    expect(plain!.prompt).not.toMatch(/追问：|propose_workout/u);
    expect(rich!.tools).toContain("propose_workout");
    expect(rich!.prompt).toMatch(/追问：/u);
  });

  it("returns the workout and the follow-ups beside the text", async () => {
    toolChat.runOpenAiCompatibleToolChat
      .mockResolvedValueOnce(
        reply({
          toolCalls: [{ id: "c1", name: "propose_workout", arguments: "{}" }],
        }),
      )
      .mockImplementationOnce(
        typed(["今天推。\n", "追", "问：换成哑铃呢｜", "只有 30 分钟呢"]),
      );
    executor.executeAiTool.mockResolvedValue(DRAFT);

    const { events, response } = await eventsOf({
      client_features: ["workout_draft", "follow_ups"],
    });

    expect(shown(events)).toBe("今天推。");
    expect(events.some((event) => event.type === "answer_reset")).toBe(false);
    expect(response).toMatchObject({
      answer: { text: "今天推。" },
      workout_draft: DRAFT,
      follow_ups: ["换成哑铃呢", "只有 30 分钟呢"],
    });
  });

  it("has a promised workout laid out before answering", async () => {
    toolChat.runOpenAiCompatibleToolChat
      .mockImplementationOnce(typed(["今天练胸，我已经排好了一套。"]))
      .mockResolvedValueOnce(
        reply({
          toolCalls: [{ id: "c1", name: "propose_workout", arguments: "{}" }],
        }),
      )
      .mockImplementationOnce(typed(["胸练得少，", "今天补上。"]));
    executor.executeAiTool.mockResolvedValue(DRAFT);

    const { events, response } = await eventsOf({
      client_features: ["workout_draft"],
    });

    expect(events.some((event) => event.type === "answer_reset")).toBe(true);
    expect(response).toMatchObject({
      answer: { text: "胸练得少，今天补上。" },
      workout_draft: DRAFT,
    });
  });

  it("asks only once for a promised workout", async () => {
    toolChat.runOpenAiCompatibleToolChat.mockImplementation(
      typed(["照着练就行。"]),
    );

    const { response } = await eventsOf({ client_features: ["workout_draft"] });

    expect(toolChat.runOpenAiCompatibleToolChat).toHaveBeenCalledTimes(2);
    expect(response).toMatchObject({ answer: { text: "照着练就行。" } });
  });

  it("hands the workout over when the words are only a leaked tool call", async () => {
    toolChat.runOpenAiCompatibleToolChat
      .mockResolvedValueOnce(
        reply({
          toolCalls: [{ id: "c1", name: "propose_workout", arguments: "{}" }],
        }),
      )
      .mockImplementationOnce(
        typed(["<｜｜DSML｜｜", 'invoke name="propose_workout">']),
      );
    executor.executeAiTool.mockResolvedValue(DRAFT);

    const { events, response } = await eventsOf({
      client_features: ["workout_draft"],
    });

    expect(shown(events)).toBe("安排好了，可以直接照着练。");
    expect(response).toMatchObject({ workout_draft: DRAFT });
  });

  it("does not take the proposed sets for something the user did", async () => {
    toolChat.runOpenAiCompatibleToolChat
      .mockResolvedValueOnce(
        reply({
          toolCalls: [{ id: "c1", name: "propose_workout", arguments: "{}" }],
        }),
      )
      .mockResolvedValueOnce(reply({ content: "你上次练了 4 组" }));
    executor.executeAiTool.mockResolvedValue(DRAFT);

    const { response } = await eventsOf({ client_features: ["workout_draft"] });

    expect(response).toMatchObject({
      faithfulness: { status: "flagged", unverifiedClaims: ["4"] },
    });
  });

  it("does not hand client-only fields to the deterministic pipeline", async () => {
    env.assistantEngine = "legacy";

    await eventsOf({ client_features: ["follow_ups"] });

    expect(legacy.runMockAssistantTurn).toHaveBeenCalledWith(
      "u1",
      { mode: "auto", message: "我卧推最近怎么样" },
      expect.anything(),
    );
  });
});

describe("long conversations", () => {
  it("sends the last messages in full and the ones before in short", async () => {
    chatRepo.listMessagesForSession.mockResolvedValueOnce(storedTurn(6));
    toolChat.runOpenAiCompatibleToolChat.mockResolvedValue(
      reply({ content: "好" }),
    );

    await eventsOf({ session_id: SESSION_ID });

    const { messages } = toolChat.runOpenAiCompatibleToolChat.mock.calls[0]![0];
    expect(messages).toHaveLength(10);
    expect(messages[1]).toEqual({ role: "user", content: "问题2" });
    expect(messages[0]!.content).toContain(
      "用户：问题0\n你：回答0\n用户：问题1\n你：回答1",
    );
    expect(messages[0]!.content).not.toContain("问题2");
  });

  it("tells the model which workout it laid out earlier", async () => {
    const [question, answer] = storedTurn(1) as [object, object];
    chatRepo.listMessagesForSession.mockResolvedValueOnce([
      question,
      {
        ...answer,
        structured_output: {
          answer: { text: "今天推。" },
          workout_draft: {
            exercises: [{ exercise_name: "杠铃卧推", sets: 4, reps: 8 }],
          },
        },
      },
    ]);
    toolChat.runOpenAiCompatibleToolChat.mockResolvedValue(
      reply({ content: "好" }),
    );

    await eventsOf({ session_id: SESSION_ID });

    expect(
      toolChat.runOpenAiCompatibleToolChat.mock.calls[0]![0].messages[2]!
        .content,
    ).toBe("今天推。\n（给用户安排了：杠铃卧推 4 组 8 次）");
  });
});

describe("asking the last question again", () => {
  const QUESTION = "66666666-6666-4666-8666-666666666666";
  const ANSWER = "77777777-7777-4777-8777-777777777777";
  const rows = [
    ...storedTurn(1),
    {
      id: QUESTION,
      role: "user",
      content: [{ type: "text", text: "旧问题" }],
      structured_output: null,
    },
    { id: ANSWER, role: "assistant", content: [], structured_output: null },
  ];
  const input = { session_id: SESSION_ID, replace_message_id: ANSWER };

  it("leaves the old turn out and drops it once the new one is stored", async () => {
    chatRepo.listMessagesForSession.mockResolvedValue(rows);
    toolChat.runOpenAiCompatibleToolChat.mockResolvedValue(
      reply({ content: "新回答" }),
    );

    await eventsOf(input);

    expect(
      JSON.stringify(toolChat.runOpenAiCompatibleToolChat.mock.calls[0]![0]),
    ).not.toContain("旧问题");
    expect(chatRepo.deleteChatMessages).toHaveBeenCalledExactlyOnceWith({
      userId: "u1",
      sessionId: SESSION_ID,
      messageIds: [QUESTION, ANSWER],
    });
    expect(
      chatRepo.deleteChatMessages.mock.invocationCallOrder[0],
    ).toBeGreaterThan(
      chatRepo.createChatMessage.mock.invocationCallOrder.at(-1)!,
    );
    chatRepo.listMessagesForSession.mockResolvedValue([]);
  });

  it("refuses to replace anything but the last answer", async () => {
    chatRepo.listMessagesForSession.mockResolvedValueOnce(rows);

    await expect(
      eventsOf({ ...input, replace_message_id: QUESTION }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(chatRepo.deleteChatMessages).not.toHaveBeenCalled();
    expect(chatRepo.createChatMessage).not.toHaveBeenCalled();
  });
});
