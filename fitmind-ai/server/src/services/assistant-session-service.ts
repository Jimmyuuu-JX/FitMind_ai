import {
  deleteChatSessionForUser,
  findChatSessionByIdForUser,
  listChatSessionPageForUser,
  listMessagesForSession,
  type ChatMessageRow,
} from "../db/chat-repository.js";
import { HttpError } from "../utils/http-error.js";
import {
  activeCoachTurn,
  stopCoachTurn,
} from "./assistant/active-coach-turns.js";

/** One restored chat message; mirrors `shared/src/assistant-session.ts`. */
export type AssistantSessionMessageDto =
  | {
      id: string;
      role: "user";
      text: string;
      created_at: string;
    }
  | {
      id: string;
      role: "assistant";
      text: string;
      created_at: string;
      structured_output: Record<string, unknown> | null;
    };

export interface AssistantSessionMessagesDto {
  session_id: string;
  messages: AssistantSessionMessageDto[];
  pending_question: string | null;
}

export interface AssistantSessionSummaryDto {
  id: string;
  title: string | null;
  preview: string;
  last_message_at: string;
}

export interface AssistantSessionListDto {
  items: AssistantSessionSummaryDto[];
  next_cursor: string | null;
}

const DEFAULT_SESSION_PAGE_SIZE = 30;
const PREVIEW_LENGTH = 120;

/**
 * List the user's chat sessions for the coach page.
 *
 * @param input - Authenticated user id, page size and cursor.
 * @returns Sessions that have messages, newest activity first.
 */
export async function listAssistantSessions(input: {
  userId: string;
  limit?: number | undefined;
  cursor?: string | undefined;
}): Promise<AssistantSessionListDto> {
  const limit = input.limit ?? DEFAULT_SESSION_PAGE_SIZE;
  // One extra row tells whether another page exists.
  const rows = await listChatSessionPageForUser({
    userId: input.userId,
    limit: limit + 1,
    cursor: input.cursor,
  });
  const page = rows.slice(0, limit);

  return {
    items: page.map((row) => ({
      id: row.id,
      title: row.title,
      preview: toPreview(readTextBlocks(row.last_content)),
      last_message_at: toIsoTimestamp(row.last_message_at),
    })),
    next_cursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
  };
}

export interface GetAssistantSessionMessagesInput {
  sessionId: string;
  userId: string;
}

/**
 * Read back one user-owned chat session for the coach page.
 *
 * @param input - Session id and the authenticated user id.
 * @returns The session's user and assistant messages, oldest first.
 * @throws HttpError 404 when the session is absent or owned by someone else;
 * both cases share one response so callers cannot probe for foreign sessions.
 */
export async function getAssistantSessionMessages(
  input: GetAssistantSessionMessagesInput,
): Promise<AssistantSessionMessagesDto> {
  const session = await findChatSessionByIdForUser(
    input.sessionId,
    input.userId,
  );

  if (session === null) {
    throw new HttpError(404, "NOT_FOUND", "Chat session was not found.");
  }

  let turn = activeCoachTurn(input.userId, session.id);
  let rows = await listMessagesForSession(session.id, input.userId);

  // A turn that ended while reading is stored by now; without reading again it
  // could show up as both pending and stored.
  while (turn !== null && turn !== activeCoachTurn(input.userId, session.id)) {
    turn = activeCoachTurn(input.userId, session.id);
    rows = await listMessagesForSession(session.id, input.userId);
  }

  const replaced = new Set(turn?.replacedMessageIds);

  return {
    session_id: session.id,
    messages: rows
      .filter((row) => !replaced.has(row.id))
      .flatMap(mapMessageRow),
    pending_question: turn?.question ?? null,
  };
}

/**
 * Delete one user-owned chat session with all its messages.
 *
 * @param input - Session id and the authenticated user id.
 * @throws HttpError 404 when the session is absent or owned by someone else.
 */
export async function deleteAssistantSession(
  input: GetAssistantSessionMessagesInput,
): Promise<void> {
  // Otherwise the running turn would try to store into a deleted session.
  await stopCoachTurn(input.userId, input.sessionId);

  if (!(await deleteChatSessionForUser(input.sessionId, input.userId))) {
    throw new HttpError(404, "NOT_FOUND", "Chat session was not found.");
  }
}

/**
 * Stop the answer being written in one session.
 *
 * @param input - Session id and the authenticated user id.
 * @returns Whether an answer was being written.
 */
export async function stopAssistantSession(
  input: GetAssistantSessionMessagesInput,
): Promise<{ stopped: boolean }> {
  return { stopped: await stopCoachTurn(input.userId, input.sessionId) };
}

function mapMessageRow(row: ChatMessageRow): AssistantSessionMessageDto[] {
  const createdAt = toIsoTimestamp(row.created_at);
  const text = readTextBlocks(row.content);

  if (row.role === "user") {
    return [{ id: row.id, role: "user", text, created_at: createdAt }];
  }

  if (row.role === "assistant") {
    return [
      {
        id: row.id,
        role: "assistant",
        text,
        created_at: createdAt,
        structured_output: withMessageId(row.structured_output, row.id),
      },
    ];
  }

  return [];
}

/**
 * Join the text blocks of a persisted `content` value.
 *
 * @param content - JSONB content column; expected to be `[{type:"text",text}]`.
 * @returns Concatenated text, or an empty string when no text block exists.
 */
function readTextBlocks(content: unknown): string {
  if (!Array.isArray(content)) {
    return "";
  }

  return content
    .flatMap((block: unknown) => {
      if (
        typeof block === "object" &&
        block !== null &&
        "type" in block &&
        block.type === "text" &&
        "text" in block &&
        typeof block.text === "string"
      ) {
        return [block.text];
      }

      return [];
    })
    .join("\n");
}

/**
 * Restore `message_id` on the stored structure.
 *
 * @remarks
 * The orchestrator persists the response before the row id exists and only
 * then sets `message_id` on the copy it streams, so the stored JSON lacks it.
 * Putting the row id back makes the restored structure match the one the
 * client originally received. A missing or non-object value becomes `null`.
 */
function withMessageId(
  structuredOutput: unknown,
  messageId: string,
): Record<string, unknown> | null {
  if (
    typeof structuredOutput !== "object" ||
    structuredOutput === null ||
    Array.isArray(structuredOutput)
  ) {
    return null;
  }

  return { ...structuredOutput, message_id: messageId };
}

/** One line without list and bold marks; cuts by code point to keep emoji whole. */
function toPreview(text: string): string {
  const line = text
    .replace(/^\s*[-*•]\s+/gm, "")
    .replaceAll("**", "")
    .replace(/\s+/g, " ")
    .trim();

  return Array.from(line).slice(0, PREVIEW_LENGTH).join("");
}

function toIsoTimestamp(value: unknown): string {
  if (value instanceof Date) {
    return value.toISOString();
  }

  return String(value);
}
