import { beforeEach, describe, expect, it, vi } from "vitest";

const repo = vi.hoisted(() => ({
  deleteChatSessionForUser: vi.fn(),
  findChatSessionByIdForUser: vi.fn(),
  listChatSessionPageForUser: vi.fn(),
  listMessagesForSession: vi.fn(),
}));

vi.mock("../db/chat-repository.js", () => repo);

const {
  deleteAssistantSession,
  getAssistantSessionMessages,
  listAssistantSessions,
  stopAssistantSession,
} = await import("./assistant-session-service.js");
const { beginCoachTurn } = await import("./assistant/active-coach-turns.js");

const USER_ID = "11111111-1111-4111-8111-111111111111";
const SESSION_ID = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("listAssistantSessions", () => {
  const row = (id: string) => ({
    id,
    user_id: USER_ID,
    title: `问题 ${id}`,
    created_at: "2026-12-01T00:00:00.000Z",
    last_message_at: new Date("2026-12-24T10:00:00.000Z"),
    last_content: [
      { type: "text", text: `**结论**\n- 先减重 ${"💪".repeat(200)}` },
    ],
  });

  it("returns a page without leaking the owner id and points at the next one", async () => {
    repo.listChatSessionPageForUser.mockResolvedValueOnce(
      ["a", "b", "c"].map(row),
    );

    const result = await listAssistantSessions({
      userId: USER_ID,
      limit: 2,
      cursor: SESSION_ID,
    });

    expect(repo.listChatSessionPageForUser).toHaveBeenCalledWith({
      userId: USER_ID,
      limit: 3,
      cursor: SESSION_ID,
    });
    expect(result).toEqual({
      items: ["a", "b"].map((id) => ({
        id,
        title: `问题 ${id}`,
        preview: `结论 先减重 ${"💪".repeat(113)}`,
        last_message_at: "2026-12-24T10:00:00.000Z",
      })),
      next_cursor: "b",
    });
  });

  it("ends the list when the page is not overfull", async () => {
    repo.listChatSessionPageForUser.mockResolvedValueOnce([row("a")]);

    const result = await listAssistantSessions({ userId: USER_ID, limit: 1 });

    expect(result.items).toHaveLength(1);
    expect(result.next_cursor).toBeNull();
  });
});

describe("getAssistantSessionMessages", () => {
  it("returns user and assistant messages oldest first, without tool rows", async () => {
    repo.findChatSessionByIdForUser.mockResolvedValueOnce({ id: SESSION_ID });
    repo.listMessagesForSession.mockResolvedValueOnce([
      {
        id: "m1",
        role: "user",
        content: [{ type: "text", text: "我卧推最近怎么样" }],
        structured_output: null,
        created_at: new Date("2026-11-20T10:00:00.000Z"),
      },
      {
        id: "m2",
        role: "tool",
        content: [],
        structured_output: null,
        created_at: "2026-11-20T10:00:01.000Z",
      },
      {
        id: "m3",
        role: "assistant",
        content: [{ type: "text", text: "卧推持平" }],
        structured_output: { answer: { summary: "卧推持平" } },
        usage: { total_tokens: 10 },
        metadata: { tool_names: ["get_exercise_progress"] },
        created_at: "2026-11-20T10:00:05.000Z",
      },
    ]);

    const result = await getAssistantSessionMessages({
      sessionId: SESSION_ID,
      userId: USER_ID,
    });

    expect(repo.findChatSessionByIdForUser).toHaveBeenCalledWith(
      SESSION_ID,
      USER_ID,
    );
    expect(repo.listMessagesForSession).toHaveBeenCalledWith(
      SESSION_ID,
      USER_ID,
    );
    expect(result).toEqual({
      session_id: SESSION_ID,
      pending_question: null,
      messages: [
        {
          id: "m1",
          role: "user",
          text: "我卧推最近怎么样",
          created_at: "2026-11-20T10:00:00.000Z",
        },
        {
          id: "m3",
          role: "assistant",
          text: "卧推持平",
          created_at: "2026-11-20T10:00:05.000Z",
          structured_output: {
            answer: { summary: "卧推持平" },
            message_id: "m3",
          },
        },
      ],
    });
  });

  it("answers a session the user does not own exactly like a missing one", async () => {
    repo.findChatSessionByIdForUser.mockResolvedValueOnce(null);

    await expect(
      getAssistantSessionMessages({ sessionId: SESSION_ID, userId: USER_ID }),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: "NOT_FOUND",
      message: "Chat session was not found.",
    });
    expect(repo.listMessagesForSession).not.toHaveBeenCalled();
  });

  it("returns null structure when an assistant row stored none", async () => {
    repo.findChatSessionByIdForUser.mockResolvedValueOnce({ id: SESSION_ID });
    repo.listMessagesForSession.mockResolvedValueOnce([
      {
        id: "m4",
        role: "assistant",
        content: "not blocks",
        structured_output: null,
        created_at: "t",
      },
    ]);

    const result = await getAssistantSessionMessages({
      sessionId: SESSION_ID,
      userId: USER_ID,
    });

    expect(result.messages).toEqual([
      {
        id: "m4",
        role: "assistant",
        text: "",
        created_at: "t",
        structured_output: null,
      },
    ]);
  });
});

describe("a session with an answer on the way", () => {
  it("tells its owner which question is being answered", async () => {
    repo.findChatSessionByIdForUser.mockResolvedValue({ id: SESSION_ID });
    repo.listMessagesForSession.mockResolvedValue([]);
    const turn = beginCoachTurn(USER_ID, SESSION_ID, {
      question: "卧推怎么样",
      replacedMessageIds: ["old"],
    });
    const pending = async (userId: string) =>
      (await getAssistantSessionMessages({ sessionId: SESSION_ID, userId }))
        .pending_question;

    expect(await pending(USER_ID)).toBe("卧推怎么样");
    expect(await pending("someone-else")).toBeNull();
    turn.end();
    expect(await pending(USER_ID)).toBeNull();
  });

  it("leaves out what the answer will replace, and never shows it twice", async () => {
    const row = (id: string) => ({
      id,
      role: "user",
      content: [{ type: "text", text: id }],
      created_at: "2026-12-24T10:00:00.000Z",
    });
    const read = async () => {
      const { messages, pending_question } = await getAssistantSessionMessages({
        sessionId: SESSION_ID,
        userId: USER_ID,
      });
      return [messages.map((message) => message.id), pending_question];
    };
    repo.findChatSessionByIdForUser.mockResolvedValue({ id: SESSION_ID });
    const turn = beginCoachTurn(USER_ID, SESSION_ID, {
      question: "卧推怎么样",
      replacedMessageIds: ["old"],
    });

    repo.listMessagesForSession.mockResolvedValueOnce([row("a"), row("old")]);
    expect(await read()).toEqual([["a"], "卧推怎么样"]);

    // The answer is stored and the turn ends while the messages are read.
    repo.listMessagesForSession
      .mockImplementationOnce(async () => {
        turn.end();
        return [row("a"), row("old")];
      })
      .mockResolvedValueOnce([row("a"), row("new")]);
    expect(await read()).toEqual([["a", "new"], null]);
  });

  it("stops only for its owner", async () => {
    const turn = beginCoachTurn(USER_ID, SESSION_ID, {
      question: "卧推怎么样",
      replacedMessageIds: ["old"],
    });
    turn.signal.addEventListener("abort", () => turn.end());

    expect(
      await stopAssistantSession({ sessionId: SESSION_ID, userId: "other" }),
    ).toEqual({ stopped: false });
    expect(turn.signal.aborted).toBe(false);
    expect(
      await stopAssistantSession({ sessionId: SESSION_ID, userId: USER_ID }),
    ).toEqual({ stopped: true });
  });

  it("is stopped before it is deleted", async () => {
    const turn = beginCoachTurn(USER_ID, SESSION_ID, {
      question: "卧推怎么样",
      replacedMessageIds: ["old"],
    });
    turn.signal.addEventListener("abort", () => turn.end());
    repo.deleteChatSessionForUser.mockImplementationOnce(async () => {
      expect(turn.signal.aborted).toBe(true);
      return true;
    });

    await deleteAssistantSession({ sessionId: SESSION_ID, userId: USER_ID });

    expect(repo.deleteChatSessionForUser).toHaveBeenCalledWith(
      SESSION_ID,
      USER_ID,
    );
  });
});

describe("deleteAssistantSession", () => {
  it("answers a foreign session like a missing one", async () => {
    repo.deleteChatSessionForUser.mockResolvedValueOnce(false);

    await expect(
      deleteAssistantSession({ sessionId: SESSION_ID, userId: USER_ID }),
    ).rejects.toMatchObject({ statusCode: 404, code: "NOT_FOUND" });
  });
});
