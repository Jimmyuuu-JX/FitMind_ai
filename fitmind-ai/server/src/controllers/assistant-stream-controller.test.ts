import type { Request, Response } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AssistantStreamEvent } from "../services/assistant/assistant-stream-types.js";

const turn = vi.hoisted(() => ({ runAssistantTurn: vi.fn() }));
vi.mock("../services/assistant/coach-turn-service.js", () => turn);
vi.mock("../services/assistant/assistant-turn-observability.js", () => ({
  logAssistantTurnEvent: vi.fn(),
  logFailedAssistantTurnEvent: vi.fn(),
}));

const { postAssistantStreamTurnController } =
  await import("./assistant-stream-controller.js");

function response() {
  const written: string[] = [];
  const res = {
    locals: { userId: "u1" },
    writableEnded: false,
    destroyed: false,
    status: () => res,
    setHeader: () => res,
    flushHeaders: () => undefined,
    write: (text: string) => written.push(text),
    end: () => {
      res.writableEnded = true;
    },
  };

  return { res: res as unknown as Response<unknown, never>, written };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("postAssistantStreamTurnController", () => {
  it("repeats the last state while the turn is quiet, and stops at the end", async () => {
    turn.runAssistantTurn.mockImplementation(
      async (
        _userId: string,
        _body: unknown,
        options: { onEvent: (event: AssistantStreamEvent) => Promise<void> },
      ) => {
        await options.onEvent({ type: "state", state: "tool_calling" });
        await new Promise((resolve) => setTimeout(resolve, 40_000));
        return { response: { tool_calls: [] }, telemetry: {} };
      },
    );
    const { res, written } = response();
    const done = postAssistantStreamTurnController(
      { body: {} } as Request,
      res,
    );

    await vi.advanceTimersByTimeAsync(40_000);
    await done;
    const frames = written.filter((text) => text.startsWith("data: "));

    expect(frames).toHaveLength(3);
    // A real event every time: the web client rejects anything else.
    expect(new Set(frames)).toEqual(
      new Set(['data: {"type":"state","state":"tool_calling"}\n\n']),
    );
    expect(vi.getTimerCount()).toBe(0);
  });
});
