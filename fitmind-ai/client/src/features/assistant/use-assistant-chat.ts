import { useEffect, useRef, useState } from "react";

import { HttpClientError } from "../../services/http-client";
import { fetchAssistantSessionMessages } from "./assistant-session-api";
import { restoreAssistantChatMessages } from "./assistant-session-restore";
import {
  clearStoredAssistantSessionId,
  readStoredAssistantSessionId,
  storeAssistantSessionId,
} from "./assistant-session-storage";
import { streamAssistantChat } from "./assistant-stream-api";
import { mergeStructuredOutputIntoMessage } from "./assistant-structured-output";
import type {
  AssistantActiveToolCall,
  AssistantAgentStepKind,
  AssistantAgentStepStatus,
  AssistantAgentTrace,
  AssistantAgentTraceStep,
  AssistantChatMessage,
  AssistantChatRequestPayload,
  AssistantProvider,
  AssistantChatStatus,
  AssistantStreamEvent,
  AssistantStructuredOutput,
} from "./assistant-types";

/**
 * What the page shows at an answer that stopped before it finished: a dropped
 * stream, a server error event, a stop, or any failure without a more specific
 * message. The server's own messages are developer English, so they never
 * reach the page.
 */
export const UNFINISHED_ANSWER_MESSAGE = "这次没答完";

export interface UseAssistantChatResult {
  abort: () => void;
  activeToolCall: AssistantActiveToolCall | null;
  clearConversation: () => void;
  errorMessage: string | null;
  isStreaming: boolean;
  messages: AssistantChatMessage[];
  provider: AssistantProvider | null;
  retryLast: () => Promise<void>;
  sendMessage: (payload: AssistantChatRequestPayload) => Promise<void>;
  sessionId: string | null;
  status: AssistantChatStatus;
}

/**
 * Maintains the frontend assistant chat state machine over the SSE endpoint.
 *
 * The current session id is remembered per user on this device, and the
 * conversation is read back from the server when the page opens again.
 *
 * @param token - Current in-memory auth token.
 * @param userId - Authenticated user id, used to key the remembered session.
 * @returns Messages, stream status, tool state, and chat actions.
 */
export function useAssistantChat(
  token: string | null,
  userId: string | null = null,
): UseAssistantChatResult {
  const [messages, setMessages] = useState<AssistantChatMessage[]>([]);
  const [status, setStatus] = useState<AssistantChatStatus>("idle");
  const [activeToolCall, setActiveToolCall] =
    useState<AssistantActiveToolCall | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [provider, setProvider] = useState<AssistantProvider | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [lastSubmittedPayload, setLastSubmittedPayload] =
    useState<AssistantChatRequestPayload | null>(null);
  const activeAbortControllerRef = useRef<AbortController | null>(null);
  const activeAssistantMessageIdRef = useRef<string | null>(null);
  const requestSequenceRef = useRef(0);
  const lastUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (token && userId) {
      lastUserIdRef.current = userId;
    }
  }, [token, userId]);

  useEffect(() => {
    if (!token || !userId) {
      return;
    }

    const storedSessionId = readStoredAssistantSessionId(userId);

    if (storedSessionId === null) {
      return;
    }

    const controller = new AbortController();
    const restoreSequence = requestSequenceRef.current;

    void fetchAssistantSessionMessages(storedSessionId, {
      token,
      signal: controller.signal,
    })
      .then((session) => {
        // A turn sent while the restore was in flight wins over the restore.
        if (
          controller.signal.aborted ||
          requestSequenceRef.current !== restoreSequence
        ) {
          return;
        }

        if (session === null) {
          clearStoredAssistantSessionId(userId);
          return;
        }

        setMessages(restoreAssistantChatMessages(session));
        setSessionId(session.session_id);
      })
      .catch(() => {
        // Keep the remembered id: a network failure is not a missing session.
      });

    return () => {
      controller.abort();
    };
  }, [token, userId]);

  useEffect(() => {
    if (token) {
      return;
    }

    if (lastUserIdRef.current !== null) {
      clearStoredAssistantSessionId(lastUserIdRef.current);
      lastUserIdRef.current = null;
    }

    activeAbortControllerRef.current?.abort();
    activeAbortControllerRef.current = null;
    activeAssistantMessageIdRef.current = null;
    setMessages([]);
    setStatus("idle");
    setActiveToolCall(null);
    setErrorMessage(null);
    setIsStreaming(false);
    setProvider(null);
    setSessionId(null);
    setLastSubmittedPayload(null);
  }, [token]);

  return {
    abort,
    activeToolCall,
    clearConversation,
    errorMessage,
    isStreaming,
    messages,
    provider,
    retryLast,
    sendMessage,
    sessionId,
    status,
  };

  async function sendMessage(
    payload: AssistantChatRequestPayload,
    options: { isRetry?: boolean | undefined } = {},
  ): Promise<void> {
    if (!token) {
      setStatus("error");
      setErrorMessage("请先登录再提问。");
      return;
    }

    const trimmedMessage = payload.message.trim();

    if (trimmedMessage.length === 0) {
      setStatus("error");
      setErrorMessage("先写下想问的问题。");
      return;
    }

    activeAbortControllerRef.current?.abort();

    const requestId = requestSequenceRef.current + 1;
    requestSequenceRef.current = requestId;
    const abortController = new AbortController();
    const assistantMessageId = `assistant-${requestId}`;
    const userMessageId = `user-${requestId}`;
    const requestPayload: AssistantChatRequestPayload = {
      ...payload,
      message: trimmedMessage,
      session_id: sessionId ?? payload.session_id,
    };

    activeAbortControllerRef.current = abortController;
    activeAssistantMessageIdRef.current = assistantMessageId;
    setLastSubmittedPayload(requestPayload);
    setErrorMessage(null);
    setActiveToolCall(null);
    setProvider(null);
    setIsStreaming(true);
    setStatus("thinking");
    setMessages((currentMessages) => [
      ...(options.isRetry
        ? withoutUnfinishedAnswer(currentMessages)
        : currentMessages),
      ...(options.isRetry && endsWithUnfinishedAnswer(currentMessages)
        ? []
        : [
            {
              id: userMessageId,
              role: "user" as const,
              text: trimmedMessage,
            },
          ]),
      {
        id: assistantMessageId,
        role: "assistant",
        text: "",
        isStreaming: true,
      },
    ]);

    try {
      await streamAssistantChat(requestPayload, {
        token,
        signal: abortController.signal,
        onEvent: (event) => {
          if (requestSequenceRef.current !== requestId) {
            return;
          }

          handleStreamEvent(event, assistantMessageId);
        },
      });

      if (
        requestSequenceRef.current === requestId &&
        status !== "error" &&
        activeAbortControllerRef.current === abortController
      ) {
        activeAbortControllerRef.current = null;
      }
    } catch (error) {
      if (requestSequenceRef.current !== requestId) {
        return;
      }

      activeAbortControllerRef.current = null;
      setIsStreaming(false);
      setActiveToolCall(null);

      if (error instanceof HttpClientError && error.code === "NETWORK_ERROR") {
        if (abortController.signal.aborted) {
          setStatus("idle");
          finalizeAssistantMessage(assistantMessageId);
          return;
        }

        setStatus("error");
        setErrorMessage(UNFINISHED_ANSWER_MESSAGE);
        finalizeAssistantMessage(assistantMessageId);
        return;
      }

      setStatus("error");
      setErrorMessage(getReadableErrorMessage(error));
      finalizeAssistantMessage(assistantMessageId);
    }
  }

  async function retryLast(): Promise<void> {
    if (!lastSubmittedPayload || isStreaming) {
      return;
    }

    // The question is already on screen: the new answer replaces the
    // unfinished one under it instead of adding the question again.
    await sendMessage(
      {
        ...lastSubmittedPayload,
        session_id: sessionId ?? lastSubmittedPayload.session_id,
      },
      { isRetry: true },
    );
  }

  function abort(): void {
    const controller = activeAbortControllerRef.current;

    if (!controller) {
      return;
    }

    controller.abort();
    activeAbortControllerRef.current = null;
    setIsStreaming(false);
    setStatus("idle");
    setActiveToolCall(null);
  }

  function rememberSession(nextSessionId: string): void {
    setSessionId(nextSessionId);

    if (userId) {
      storeAssistantSessionId(userId, nextSessionId);
    }
  }

  function clearConversation(): void {
    if (userId) {
      clearStoredAssistantSessionId(userId);
    }

    activeAbortControllerRef.current?.abort();
    activeAbortControllerRef.current = null;
    activeAssistantMessageIdRef.current = null;
    setMessages([]);
    setStatus("idle");
    setActiveToolCall(null);
    setErrorMessage(null);
    setIsStreaming(false);
    setProvider(null);
    setSessionId(null);
    setLastSubmittedPayload(null);
  }

  function handleStreamEvent(
    event: AssistantStreamEvent,
    assistantMessageId: string,
  ): void {
    if (event.type === "state") {
      setStatus(event.state);
      return;
    }

    if (event.type === "provider_selected") {
      setProvider(event.provider);
      return;
    }

    if (event.type === "session") {
      rememberSession(event.session_id);
      return;
    }

    if (event.type === "tool_call_started") {
      setStatus("tool_calling");
      setActiveToolCall({
        toolName: event.tool_name,
        status: "running",
      });
      return;
    }

    if (event.type === "tool_call_finished") {
      setActiveToolCall({
        toolName: event.tool_name,
        status: event.status,
        durationMs: event.duration_ms,
      });
      return;
    }

    if (event.type === "agent_step_started") {
      setStatus("planning");
      setMessages((currentMessages) =>
        upsertAgentStep(currentMessages, assistantMessageId, {
          index: event.index,
          kind: event.kind,
          title: event.title,
          thought: event.thought,
          toolName: event.tool_name,
          status: "running",
        }),
      );
      return;
    }

    if (event.type === "agent_step_finished") {
      setMessages((currentMessages) =>
        patchAgentStep(currentMessages, assistantMessageId, event.index, {
          status: event.status,
          durationMs: event.duration_ms,
          observation: event.observation,
        }),
      );
      return;
    }

    if (event.type === "answer_delta") {
      setStatus("answering");
      setMessages((currentMessages) =>
        currentMessages.map((message) =>
          message.id === assistantMessageId
            ? {
                ...message,
                text: `${message.text}${event.text}`,
              }
            : message,
        ),
      );
      return;
    }

    if (event.type === "answer_reset") {
      setMessages((currentMessages) =>
        currentMessages.map((message) =>
          message.id === assistantMessageId
            ? { ...message, text: "" }
            : message,
        ),
      );
      return;
    }

    if (event.type === "structured_output") {
      setMessages((currentMessages) => {
        const merged = mergeStructuredOutputIntoMessage(
          currentMessages,
          assistantMessageId,
          event.output,
        );
        const trace = mapStructuredAgentTrace(event.output);

        if (!trace) {
          return merged;
        }

        return merged.map((message) =>
          message.id === assistantMessageId
            ? { ...message, agentTrace: trace }
            : message,
        );
      });
      return;
    }

    if (event.type === "done") {
      setIsStreaming(false);
      setStatus("done");
      if (event.session_id) {
        rememberSession(event.session_id);
      }
      if (event.message_id) {
        setMessages((currentMessages) =>
          currentMessages.map((message) =>
            message.id === assistantMessageId
              ? {
                  ...message,
                  messageId: event.message_id,
                }
              : message,
          ),
        );
      }
      setActiveToolCall((currentValue) =>
        currentValue?.status === "running" ? null : currentValue,
      );
      activeAbortControllerRef.current = null;
      finalizeAssistantMessage(assistantMessageId);
      return;
    }

    if (event.type === "error") {
      setIsStreaming(false);
      setStatus("error");
      setErrorMessage(UNFINISHED_ANSWER_MESSAGE);
      setActiveToolCall((currentValue) =>
        currentValue?.status === "running" ? null : currentValue,
      );
      activeAbortControllerRef.current = null;
      finalizeAssistantMessage(assistantMessageId);
      return;
    }

    // Forward-compatible: ignore any event types this client does not know yet.
  }

  function finalizeAssistantMessage(assistantMessageId: string): void {
    activeAssistantMessageIdRef.current = null;
    setMessages((currentMessages) =>
      currentMessages.map((message) =>
        message.id === assistantMessageId
          ? {
              ...message,
              isStreaming: false,
            }
          : message,
      ),
    );
  }
}

/**
 * Whether the thread ends in an answer that is no longer streaming, i.e. the
 * one a retry replaces.
 */
function endsWithUnfinishedAnswer(messages: AssistantChatMessage[]): boolean {
  const lastMessage = messages.at(-1);

  return lastMessage?.role === "assistant" && !lastMessage.isStreaming;
}

/**
 * Drops the unfinished answer a retry replaces. The partial text it showed is
 * discarded rather than kept beside the new answer, so the two never mix.
 */
function withoutUnfinishedAnswer(
  messages: AssistantChatMessage[],
): AssistantChatMessage[] {
  return endsWithUnfinishedAnswer(messages) ? messages.slice(0, -1) : messages;
}

function upsertAgentStep(
  messages: AssistantChatMessage[],
  messageId: string,
  step: AssistantAgentTraceStep,
): AssistantChatMessage[] {
  return messages.map((message) => {
    if (message.id !== messageId) {
      return message;
    }

    const currentSteps = message.agentTrace?.steps ?? [];
    const existingIndex = currentSteps.findIndex(
      (candidate) => candidate.index === step.index,
    );
    const nextSteps =
      existingIndex >= 0
        ? currentSteps.map((candidate, index) =>
            index === existingIndex ? { ...candidate, ...step } : candidate,
          )
        : [...currentSteps, step];

    return {
      ...message,
      agentTrace: {
        ...(message.agentTrace ?? {}),
        steps: nextSteps,
      },
    };
  });
}

function patchAgentStep(
  messages: AssistantChatMessage[],
  messageId: string,
  index: number,
  patch: Partial<AssistantAgentTraceStep>,
): AssistantChatMessage[] {
  return messages.map((message) => {
    if (message.id !== messageId || !message.agentTrace) {
      return message;
    }

    return {
      ...message,
      agentTrace: {
        ...message.agentTrace,
        steps: message.agentTrace.steps.map((step) =>
          step.index === index ? { ...step, ...patch } : step,
        ),
      },
    };
  });
}

function mapStructuredAgentTrace(
  output: AssistantStructuredOutput,
): AssistantAgentTrace | null {
  const trace = output.agent_trace;

  if (!trace || !Array.isArray(trace.steps)) {
    return null;
  }

  const steps: AssistantAgentTraceStep[] = trace.steps.map((step, index) => ({
    index: typeof step.index === "number" ? step.index : index + 1,
    kind: normalizeAgentStepKind(step.kind),
    title: step.title ?? "",
    thought: step.thought ?? "",
    toolName: step.tool_name ?? null,
    observation: step.observation,
    status: normalizeAgentStepStatus(step.status),
    durationMs: step.duration_ms,
  }));

  return {
    goal: trace.goal,
    steps,
    stopReason: trace.stop_reason,
  };
}

function normalizeAgentStepKind(
  value: string | undefined,
): AssistantAgentStepKind {
  if (value === "tool" || value === "retrieval" || value === "synthesis") {
    return value;
  }

  return "tool";
}

function normalizeAgentStepStatus(
  value: string | undefined,
): AssistantAgentStepStatus {
  if (
    value === "running" ||
    value === "success" ||
    value === "error" ||
    value === "skipped"
  ) {
    return value;
  }

  return "success";
}

function getReadableErrorMessage(error: unknown): string {
  if (error instanceof HttpClientError) {
    if (error.code === "RATE_LIMITED") {
      const retryAfter = readRetryAfterSeconds(error.details);

      return retryAfter
        ? `问得有点快，约 ${retryAfter} 秒后再试。`
        : "问得有点快，稍等片刻再试。";
    }

    if (error.code === "AI_QUOTA_EXCEEDED") {
      return "今天的提问次数用完了，明天再来。";
    }
  }

  return UNFINISHED_ANSWER_MESSAGE;
}

function readRetryAfterSeconds(
  details: Record<string, unknown> | undefined,
): number | null {
  const value = details?.["retry_after_seconds"];

  return typeof value === "number" && value > 0 ? value : null;
}
