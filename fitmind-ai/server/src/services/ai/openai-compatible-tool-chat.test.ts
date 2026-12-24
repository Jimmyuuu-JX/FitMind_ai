import { afterEach, describe, expect, it, vi } from "vitest";

import {
  runOpenAiCompatibleToolChat,
  type ToolChatOptions,
} from "./openai-compatible-tool-chat.js";

const CONFIG = {
  provider: "openai_compatible" as const,
  baseUrl: "https://example.test/v1/",
  apiKey: "test-key",
  model: "test-model",
};
const REQUEST = {
  messages: [{ role: "user" as const, content: "你好" }],
  tools: [],
  toolChoice: "auto" as const,
  maxTokens: 100,
  temperature: 0,
};

function chunk(value: unknown): string {
  return `data: ${JSON.stringify(value)}\n\n`;
}

function delta(value: unknown): string {
  return chunk({ choices: [{ delta: value, finish_reason: null }] });
}

/** Serves the parts one by one as bytes, cut where the test cuts them. */
function serve(parts: Array<string | Uint8Array>, status = 200) {
  const encoder = new TextEncoder();
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    const signal = init.signal;
    return new Response(
      new ReadableStream({
        async start(controller) {
          for (const part of parts) {
            controller.enqueue(
              typeof part === "string" ? encoder.encode(part) : part,
            );
          }
          if (parts.at(-1) === HANG) {
            signal?.addEventListener("abort", () =>
              controller.error(new Error("aborted")),
            );
            return;
          }
          controller.close();
        },
      }),
      { status, headers: { "content-type": "text/event-stream" } },
    );
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const HANG = ": waiting\n\n";
const END =
  chunk({ choices: [{ delta: {}, finish_reason: "stop" }] }) +
  chunk({
    choices: [],
    usage: {
      prompt_tokens: 10,
      completion_tokens: 5,
      total_tokens: 15,
      prompt_cache_hit_tokens: 8,
    },
  }) +
  "data: [DONE]\n\n";

async function run(options: ToolChatOptions = {}) {
  const pieces: string[] = [];
  const result = await runOpenAiCompatibleToolChat(REQUEST, CONFIG, {
    onText: (text) => void pieces.push(text),
    ...options,
  });

  return { pieces, result };
}

afterEach(() => vi.unstubAllGlobals());

describe("runOpenAiCompatibleToolChat streaming", () => {
  it("passes text on piece by piece and reports usage and cache hits", async () => {
    const fetchMock = serve([
      delta({ content: "卧推" }) + delta({ content: "没掉" }),
      END,
    ]);

    const { pieces, result } = await run();

    expect(pieces).toEqual(["卧推", "没掉"]);
    expect(result).toMatchObject({
      ok: true,
      content: "卧推没掉",
      toolCalls: [],
      usage: { total_tokens: 15, cached_prompt_tokens: 8 },
    });
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1].body))).toMatchObject({
      stream: true,
      stream_options: { include_usage: true },
    });
  });

  it("reads characters and lines cut anywhere", async () => {
    const bytes = new TextEncoder().encode(delta({ content: "深蹲" }) + END);
    serve(Array.from(bytes, (byte) => Uint8Array.of(byte)));

    expect((await run()).result.content).toBe("深蹲");
  });

  it("puts tool calls together from their fragments", async () => {
    serve([
      delta({
        tool_calls: [
          { index: 0, id: "a", function: { name: "one", arguments: "" } },
        ],
      }),
      delta({
        tool_calls: [
          { index: 1, id: "b", function: { name: "two", arguments: '{"x":' } },
        ],
      }),
      delta({ tool_calls: [{ index: 0, function: { arguments: "{}" } }] }),
      delta({ tool_calls: [{ index: 1, function: { arguments: "1}" } }] }),
      END,
    ]);

    expect((await run()).result.toolCalls).toEqual([
      { id: "a", name: "one", arguments: "{}" },
      { id: "b", name: "two", arguments: '{"x":1}' },
    ]);
  });

  it("reports a stream that ends early as failed, with the text so far", async () => {
    serve([delta({ content: "说到一" })]);

    expect((await run()).result).toMatchObject({
      ok: false,
      status: 200,
      content: "说到一",
    });
  });

  it("stops at once when the caller aborts", async () => {
    serve([delta({ content: "说到一" }), HANG]);
    const controller = new AbortController();

    const { result } = await run({
      signal: controller.signal,
      onText: () => controller.abort(),
    });

    expect(result).toMatchObject({
      ok: false,
      aborted: true,
      content: "说到一",
    });
  });

  it("gives up on a stream that goes quiet", async () => {
    serve([delta({ content: "说到一" }), HANG]);

    const { result } = await run({ timeoutMs: 30 });

    expect(result.ok).toBe(false);
    expect(result.aborted).toBeUndefined();
    expect(result.errorMessage).toContain("timed out");
  });

  it("accepts a provider that answers in one piece", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ choices: [{ message: { content: "好" } }] }),
      ),
    );

    expect((await run()).result).toMatchObject({ ok: true, content: "好" });
  });
});
