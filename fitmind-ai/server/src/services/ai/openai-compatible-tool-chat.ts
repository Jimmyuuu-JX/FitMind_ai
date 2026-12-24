import { z } from "zod";

import { CHAT_COMPLETION_TIMEOUT_MS } from "./openai-compatible-chat-client.js";
import type { OpenAiCompatibleProviderConfig } from "./openai-compatible-provider-config.js";
import type { AssistantProviderUsage } from "./provider-types.js";

/** A tool the model may call, described with a JSON Schema object. */
export interface ToolChatToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ToolChatToolCall {
  id: string;
  name: string;
  arguments: string;
}

/** Conversation messages in OpenAI chat-completions shape. */
export type ToolChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: ToolChatToolCall[];
    }
  | { role: "tool"; tool_call_id: string; content: string };

export interface ToolChatRequest {
  messages: ToolChatMessage[];
  tools: ToolChatToolSpec[];
  /** `none` forces a text answer, used when the step budget is spent. */
  toolChoice: "auto" | "none";
  maxTokens: number;
  temperature: number;
}

export interface ToolChatResult {
  /** True once a network request was issued. */
  attempted: boolean;
  ok: boolean;
  status: number;
  model: string;
  content: string | null;
  toolCalls: ToolChatToolCall[];
  usage?: AssistantProviderUsage | undefined;
  /** True when the caller's signal ended the call; `content` keeps what arrived. */
  aborted?: boolean | undefined;
  /** Never contains the API key or request headers. */
  errorMessage?: string | undefined;
}

const responseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().nullable().optional(),
          tool_calls: z
            .array(
              z.object({
                id: z.string(),
                function: z.object({ name: z.string(), arguments: z.string() }),
              }),
            )
            .optional(),
        }),
      }),
    )
    .min(1),
});

const usageSchema = z.object({
  prompt_tokens: z.number().int().nonnegative(),
  completion_tokens: z.number().int().nonnegative(),
  total_tokens: z.number().int().nonnegative(),
  /** DeepSeek's name for the prompt tokens served from its cache. */
  prompt_cache_hit_tokens: z.number().int().nonnegative().optional(),
});

function toWireMessage(message: ToolChatMessage): Record<string, unknown> {
  if (message.role !== "assistant" || message.tool_calls === undefined) {
    return message;
  }

  return {
    role: "assistant",
    content: message.content,
    tool_calls: message.tool_calls.map((call) => ({
      id: call.id,
      type: "function",
      function: { name: call.name, arguments: call.arguments },
    })),
  };
}

const streamChunkSchema = z.object({
  choices: z
    .array(
      z.object({
        delta: z
          .object({
            content: z.string().nullable().optional(),
            tool_calls: z
              .array(
                z.object({
                  index: z.number().int().nonnegative().optional(),
                  id: z.string().nullable().optional(),
                  function: z
                    .object({
                      name: z.string().nullable().optional(),
                      arguments: z.string().nullable().optional(),
                    })
                    .optional(),
                }),
              )
              .nullable()
              .optional(),
          })
          .optional(),
        finish_reason: z.string().nullable().optional(),
      }),
    )
    .optional(),
  usage: z.unknown().optional(),
});

export interface ToolChatOptions {
  /** Longest wait for the response, and between two pieces of a stream. */
  timeoutMs?: number | undefined;
  /** Turns streaming on; called with each piece of the reply as it arrives. */
  onText?: ((text: string) => void | Promise<void>) | undefined;
  /** Ends the call early, for example when the user presses stop. */
  signal?: AbortSignal | undefined;
}

function parseUsage(value: unknown): AssistantProviderUsage | undefined {
  const usage = usageSchema.safeParse(value);

  if (!usage.success) {
    return undefined;
  }

  const { prompt_cache_hit_tokens: cached, ...counts } = usage.data;

  return cached === undefined
    ? counts
    : { ...counts, cached_prompt_tokens: cached };
}

/** Collects a streamed reply; tool calls arrive in fragments keyed by index. */
class StreamedReply {
  public content = "";
  public usage: AssistantProviderUsage | undefined;
  public finished = false;
  private readonly calls = new Map<number, ToolChatToolCall>();

  /** @returns The text this line added, or null when it added none. */
  public accept(line: string): string | null {
    if (!line.startsWith("data:")) {
      return null;
    }

    const data = line.slice("data:".length).trim();

    if (data === "[DONE]") {
      this.finished = true;
      return null;
    }

    const chunk = streamChunkSchema.parse(JSON.parse(data));
    const choice = chunk.choices?.[0];

    this.usage = parseUsage(chunk.usage) ?? this.usage;

    if (choice?.finish_reason) {
      this.finished = true;
    }

    for (const part of choice?.delta?.tool_calls ?? []) {
      const index = part.index ?? 0;
      const call = this.calls.get(index) ?? { id: "", name: "", arguments: "" };

      call.id = part.id || call.id;
      call.name = part.function?.name || call.name;
      call.arguments += part.function?.arguments ?? "";
      this.calls.set(index, call);
    }

    const text = choice?.delta?.content;

    if (!text) {
      return null;
    }

    this.content += text;
    return text;
  }

  public toolCalls(): ToolChatToolCall[] {
    return [...this.calls.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, call]) => call);
  }
}

/**
 * Runs one chat-completions call that may return several tool calls.
 *
 * Unlike the single-call client, it accepts assistant and tool messages, so a
 * caller can feed tool results back and loop. It never throws on network,
 * HTTP or shape failures; the result says what happened, and a stream that
 * breaks off is a failure that still carries the text received so far.
 *
 * @param request - Messages, tools and sampling settings.
 * @param config - Provider endpoint, key and model.
 * @param options - Timeout, stream callback and abort signal.
 * @returns The normalized result.
 */
export async function runOpenAiCompatibleToolChat(
  request: ToolChatRequest,
  config: OpenAiCompatibleProviderConfig,
  options: ToolChatOptions = {},
): Promise<ToolChatResult> {
  const timeoutMs = options.timeoutMs ?? CHAT_COMPLETION_TIMEOUT_MS;
  const controller = new AbortController();
  const stop = (): void => controller.abort();
  let timedOut = false;
  let timer: NodeJS.Timeout | undefined;
  const restartTimer = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  };
  const streamed = new StreamedReply();
  const failure = (status: number, errorMessage: string): ToolChatResult => ({
    attempted: true,
    ok: false,
    status,
    model: config.model,
    content: streamed.content === "" ? null : streamed.content,
    toolCalls: [],
    usage: streamed.usage,
    ...(options.signal?.aborted === true ? { aborted: true } : {}),
    errorMessage: timedOut
      ? `Model request timed out after ${timeoutMs}ms.`
      : errorMessage,
  });

  if (options.signal?.aborted === true) {
    return { ...failure(0, "Stopped before the request."), attempted: false };
  }

  options.signal?.addEventListener("abort", stop, { once: true });
  restartTimer();

  let status = 0;

  try {
    const response = await fetch(
      `${config.baseUrl.replace(/\/+$/u, "")}/chat/completions`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${config.apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: request.maxTokens,
          temperature: request.temperature,
          messages: request.messages.map(toWireMessage),
          ...(options.onText === undefined
            ? {}
            : { stream: true, stream_options: { include_usage: true } }),
          ...(request.tools.length === 0
            ? {}
            : {
                tools: request.tools.map((tool) => ({
                  type: "function",
                  function: tool,
                })),
                tool_choice: request.toolChoice,
              }),
        }),
        signal: controller.signal,
      },
    );

    status = response.status;

    const isStream =
      response.headers.get("content-type")?.includes("text/event-stream") ===
      true;

    if (response.ok && isStream && response.body !== null) {
      const decoder = new TextDecoder();
      let buffer = "";

      for await (const bytes of response.body) {
        restartTimer();
        buffer += decoder.decode(bytes as Uint8Array, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const text = streamed.accept(line.trimEnd());

          if (text !== null) {
            await options.onText?.(text);
          }
        }
      }

      if (!streamed.finished) {
        return failure(status, "Model stream ended early.");
      }

      return {
        attempted: true,
        ok: true,
        status,
        model: config.model,
        content: streamed.content === "" ? null : streamed.content,
        toolCalls: streamed.toolCalls(),
        usage: streamed.usage,
      };
    }

    let payload: unknown;

    try {
      payload = await response.json();
    } catch {
      payload = undefined;
    }

    const usage = parseUsage(
      typeof payload === "object" && payload !== null
        ? (payload as { usage?: unknown }).usage
        : undefined,
    );

    if (!response.ok) {
      return {
        ...failure(status, `Model request failed with HTTP ${status}.`),
        usage,
      };
    }

    const parsed = responseSchema.safeParse(payload);

    if (!parsed.success) {
      return {
        ...failure(status, "Model returned an unexpected response shape."),
        usage,
      };
    }

    const message = parsed.data.choices[0]!.message;

    return {
      attempted: true,
      ok: true,
      status,
      model: config.model,
      content: message.content ?? null,
      toolCalls: (message.tool_calls ?? []).map((call) => ({
        id: call.id,
        name: call.function.name,
        arguments: call.function.arguments,
      })),
      usage,
    };
  } catch {
    return failure(
      status,
      status === 0
        ? "Model request failed before a response."
        : "Model stream broke off.",
    );
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", stop);
  }
}
