import { createDbPool } from "./pool.js";

interface DbPoolLike {
  query: (
    sql: string,
    params?: readonly unknown[],
  ) => Promise<{ rows: unknown[] }>;
  end?: () => Promise<void>;
}

export interface ChatSessionRow {
  id: string;
  user_id: string;
  title: string | null;
  created_at: string;
  last_message_at: string;
}

export interface ChatSessionListRow extends ChatSessionRow {
  /** `content` of the session's newest user or assistant message. */
  last_content: unknown;
}

export interface ChatMessageRow {
  id: string;
  session_id: string;
  role: "user" | "assistant" | "tool";
  content: unknown;
  structured_output: unknown;
  usage: unknown;
  metadata: unknown;
  token_input: number | null;
  token_output: number | null;
  created_at: string;
}

export interface CreateChatSessionInput {
  userId: string;
  title: string | null;
}

export interface CreateChatMessageInput {
  sessionId: string;
  role: "user" | "assistant" | "tool";
  content: unknown;
  structuredOutput: unknown;
  usage: unknown;
  metadata: unknown;
  tokenInput?: number | null | undefined;
  tokenOutput?: number | null | undefined;
}

/**
 * Create one user-owned chat session row.
 *
 * @param input - Authenticated session ownership and optional title.
 * @param pool - Optional shared database pool.
 * @returns Inserted session row.
 */
export async function createChatSession(
  input: CreateChatSessionInput,
  pool?: DbPoolLike,
): Promise<ChatSessionRow> {
  const activePool = pool ?? createDbPool();
  const ownsPool = pool === undefined;

  try {
    const result = await activePool.query(
      `
        INSERT INTO chat_sessions (user_id, title)
        VALUES ($1, $2)
        RETURNING
          id,
          user_id,
          title,
          created_at,
          last_message_at
      `,
      [input.userId, input.title],
    );

    return result.rows[0] as ChatSessionRow;
  } finally {
    if (ownsPool) {
      await activePool.end?.();
    }
  }
}

/**
 * Load one chat session row for the provided user id.
 *
 * @param sessionId - Session id.
 * @param userId - Authenticated user id.
 * @param pool - Optional shared database pool.
 * @returns Matching session row or null.
 */
export async function findChatSessionByIdForUser(
  sessionId: string,
  userId: string,
  pool?: DbPoolLike,
): Promise<ChatSessionRow | null> {
  const activePool = pool ?? createDbPool();
  const ownsPool = pool === undefined;

  try {
    const result = await activePool.query(
      `
        SELECT
          id,
          user_id,
          title,
          created_at,
          last_message_at
        FROM chat_sessions
        WHERE id = $1 AND user_id = $2
        LIMIT 1
      `,
      [sessionId, userId],
    );

    return (result.rows[0] as ChatSessionRow | undefined) ?? null;
  } finally {
    if (ownsPool) {
      await activePool.end?.();
    }
  }
}

/**
 * Load one chat message for the provided user id.
 *
 * @param messageId - Message id.
 * @param userId - Authenticated user id.
 * @param pool - Optional shared database pool.
 * @returns Matching message row or null.
 */
export async function findChatMessageByIdForUser(
  messageId: string,
  userId: string,
  pool?: DbPoolLike,
): Promise<ChatMessageRow | null> {
  const activePool = pool ?? createDbPool();
  const ownsPool = pool === undefined;

  try {
    const result = await activePool.query(
      `
        SELECT
          m.id,
          m.session_id,
          m.role,
          m.content,
          m.structured_output,
          m.usage,
          m.metadata,
          m.token_input,
          m.token_output,
          m.created_at
        FROM messages m
        JOIN chat_sessions s ON s.id = m.session_id
        WHERE m.id = $1
          AND s.user_id = $2
        LIMIT 1
      `,
      [messageId, userId],
    );

    return (result.rows[0] as ChatMessageRow | undefined) ?? null;
  } finally {
    if (ownsPool) {
      await activePool.end?.();
    }
  }
}

/**
 * Check whether a chat message exists regardless of ownership.
 *
 * @param messageId - Message id.
 * @param pool - Optional shared database pool.
 * @returns True when the message id exists.
 */
export async function hasChatMessageById(
  messageId: string,
  pool?: DbPoolLike,
): Promise<boolean> {
  const activePool = pool ?? createDbPool();
  const ownsPool = pool === undefined;

  try {
    const result = await activePool.query(
      `
        SELECT id
        FROM messages
        WHERE id = $1
        LIMIT 1
      `,
      [messageId],
    );

    return result.rows.length > 0;
  } finally {
    if (ownsPool) {
      await activePool.end?.();
    }
  }
}

/**
 * Insert one chat message row and advance the parent session timestamp.
 *
 * @param input - Message payload.
 * @param pool - Optional shared database pool.
 * @returns Inserted message row.
 */
export async function createChatMessage(
  input: CreateChatMessageInput,
  pool?: DbPoolLike,
): Promise<ChatMessageRow> {
  const activePool = pool ?? createDbPool();
  const ownsPool = pool === undefined;

  try {
    const result = await activePool.query(
      `
        WITH inserted_message AS (
          INSERT INTO messages (
            session_id,
            role,
            content,
            structured_output,
            usage,
            metadata,
            token_input,
            token_output
          )
          VALUES ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb, $7, $8)
          RETURNING
            id,
            session_id,
            role,
            content,
            structured_output,
            usage,
            metadata,
            token_input,
            token_output,
            created_at
        )
        UPDATE chat_sessions
        SET last_message_at = inserted_message.created_at
        FROM inserted_message
        WHERE chat_sessions.id = inserted_message.session_id
        RETURNING
          inserted_message.id,
          inserted_message.session_id,
          inserted_message.role,
          inserted_message.content,
          inserted_message.structured_output,
          inserted_message.usage,
          inserted_message.metadata,
          inserted_message.token_input,
          inserted_message.token_output,
          inserted_message.created_at
      `,
      [
        input.sessionId,
        input.role,
        JSON.stringify(input.content),
        input.structuredOutput === null
          ? null
          : JSON.stringify(input.structuredOutput),
        input.usage === null ? null : JSON.stringify(input.usage),
        input.metadata === null ? null : JSON.stringify(input.metadata),
        input.tokenInput ?? null,
        input.tokenOutput ?? null,
      ],
    );

    return result.rows[0] as ChatMessageRow;
  } finally {
    if (ownsPool) {
      await activePool.end?.();
    }
  }
}

/**
 * List chat sessions for one authenticated user, newest activity first.
 *
 * @param userId - Authenticated user id.
 * @param pool - Optional shared database pool.
 * @returns User-owned session rows.
 */
export async function listChatSessionsForUser(
  userId: string,
  pool?: DbPoolLike,
): Promise<ChatSessionRow[]> {
  const activePool = pool ?? createDbPool();
  const ownsPool = pool === undefined;

  try {
    const result = await activePool.query(
      `
        SELECT
          id,
          user_id,
          title,
          created_at,
          last_message_at
        FROM chat_sessions
        WHERE user_id = $1
        ORDER BY last_message_at DESC, id DESC
      `,
      [userId],
    );

    return result.rows as ChatSessionRow[];
  } finally {
    if (ownsPool) {
      await activePool.end?.();
    }
  }
}

/**
 * List one page of a user's non-empty sessions, newest activity first.
 *
 * @remarks
 * A turn that fails can leave a session without messages; those are skipped.
 * The cursor is the last session id of the previous page. Its position is
 * looked up in the database because a JavaScript date would lose the
 * timestamp's microseconds and could skip or repeat rows.
 *
 * @param input - Owner, page size and the previous page's last session id.
 * @param pool - Optional shared database pool.
 * @returns At most `limit` user-owned session rows.
 */
export async function listChatSessionPageForUser(
  input: { userId: string; limit: number; cursor?: string | undefined },
  pool?: DbPoolLike,
): Promise<ChatSessionListRow[]> {
  const activePool = pool ?? createDbPool();
  const ownsPool = pool === undefined;

  try {
    const result = await activePool.query(
      `
        SELECT
          s.id,
          s.user_id,
          s.title,
          s.created_at,
          s.last_message_at,
          last_message.content AS last_content
        FROM chat_sessions s
        CROSS JOIN LATERAL (
          SELECT m.content
          FROM messages m
          WHERE m.session_id = s.id
            AND m.role IN ('user', 'assistant')
          ORDER BY m.created_at DESC, m.id DESC
          LIMIT 1
        ) last_message
        WHERE s.user_id = $1
          AND (
            $2::uuid IS NULL
            OR (s.last_message_at, s.id) < (
              SELECT c.last_message_at, c.id
              FROM chat_sessions c
              WHERE c.id = $2::uuid
                AND c.user_id = $1
            )
          )
        ORDER BY s.last_message_at DESC, s.id DESC
        LIMIT $3
      `,
      [input.userId, input.cursor ?? null, input.limit],
    );

    return result.rows as ChatSessionListRow[];
  } finally {
    if (ownsPool) {
      await activePool.end?.();
    }
  }
}

/**
 * List persisted messages for one user-owned session.
 *
 * @param sessionId - Session id.
 * @param userId - Authenticated user id.
 * @param pool - Optional shared database pool.
 * @returns Session messages oldest-first.
 */
export async function listMessagesForSession(
  sessionId: string,
  userId: string,
  pool?: DbPoolLike,
): Promise<ChatMessageRow[]> {
  const activePool = pool ?? createDbPool();
  const ownsPool = pool === undefined;

  try {
    const result = await activePool.query(
      `
        SELECT
          m.id,
          m.session_id,
          m.role,
          m.content,
          m.structured_output,
          m.usage,
          m.metadata,
          m.token_input,
          m.token_output,
          m.created_at
        FROM messages m
        JOIN chat_sessions s ON s.id = m.session_id
        WHERE m.session_id = $1
          AND s.user_id = $2
        ORDER BY m.created_at ASC, m.id ASC
      `,
      [sessionId, userId],
    );

    return result.rows as ChatMessageRow[];
  } finally {
    if (ownsPool) {
      await activePool.end?.();
    }
  }
}

/**
 * Delete some messages of one user-owned session.
 *
 * @param input - Session, owner and message ids.
 * @param pool - Optional shared database pool.
 */
export async function deleteChatMessages(
  input: { sessionId: string; userId: string; messageIds: string[] },
  pool?: DbPoolLike,
): Promise<void> {
  const activePool = pool ?? createDbPool();
  const ownsPool = pool === undefined;

  try {
    await activePool.query(
      `
        DELETE FROM messages m
        USING chat_sessions s
        WHERE m.session_id = s.id
          AND s.id = $1
          AND s.user_id = $2
          AND m.id = ANY($3::uuid[])
      `,
      [input.sessionId, input.userId, input.messageIds],
    );
  } finally {
    if (ownsPool) {
      await activePool.end?.();
    }
  }
}

/**
 * Delete one user-owned session together with its messages.
 *
 * @param sessionId - Session id.
 * @param userId - Authenticated user id.
 * @param pool - Optional shared database pool.
 * @returns False when the session is absent or owned by someone else.
 */
export async function deleteChatSessionForUser(
  sessionId: string,
  userId: string,
  pool?: DbPoolLike,
): Promise<boolean> {
  const activePool = pool ?? createDbPool();
  const ownsPool = pool === undefined;

  try {
    const result = await activePool.query(
      `
        DELETE FROM chat_sessions
        WHERE id = $1 AND user_id = $2
        RETURNING id
      `,
      [sessionId, userId],
    );

    return result.rows.length > 0;
  } finally {
    if (ownsPool) {
      await activePool.end?.();
    }
  }
}
