/**
 * `GET /api/assistant/sessions` and
 * `GET /api/assistant/sessions/:id/messages` response contracts.
 *
 * @remarks
 * The server cannot import this package (its `rootDir` is `server/src`), so
 * `server/src/services/assistant-session-service.ts` keeps a mirror of these
 * types. Change both together.
 */

/** One persisted user turn. */
export interface AssistantSessionUserMessageDto {
  id: string;
  role: "user";
  text: string;
  created_at: string;
}

/** One persisted assistant turn, with the structure the stream last emitted. */
export interface AssistantSessionAssistantMessageDto {
  id: string;
  role: "assistant";
  text: string;
  created_at: string;
  /** The final `structured_output` event payload, or null when none was stored. */
  structured_output: Record<string, unknown> | null;
}

export type AssistantSessionMessageDto =
  | AssistantSessionUserMessageDto
  | AssistantSessionAssistantMessageDto;

export interface AssistantSessionMessagesDto {
  session_id: string;
  /** Oldest first. `tool` rows are never returned. */
  messages: AssistantSessionMessageDto[];
  /**
   * A question still being answered, for a client that lost the stream; null
   * when none is. Read again later to get the answer.
   */
  pending_question: string | null;
}

export interface AssistantSessionSummaryDto {
  id: string;
  /** The first question, at most 200 characters. */
  title: string | null;
  /** Start of the newest message as one line, at most 120 characters. */
  preview: string;
  last_message_at: string;
}

export interface AssistantSessionListDto {
  /** Newest activity first. Sessions without messages are left out. */
  items: AssistantSessionSummaryDto[];
  /** Pass as `cursor` to read the next page; null on the last page. */
  next_cursor: string | null;
}
