import { describe, expect, it } from "vitest";

import {
  buildAssistantInsightCopyText,
  getSavedAnswerText,
  isAssistantMessageSaveEligible,
} from "./assistant-saved-insights";
import type { AssistantChatMessage } from "./assistant-types";

describe("assistant saved insight helpers", () => {
  it("marks eligible coach replies as saveable", () => {
    const message: AssistantChatMessage = {
      id: "assistant-1",
      messageId: "message-1",
      role: "assistant",
      text: "Weekly report summary",
      intent: "weekly_report",
    };

    expect(isAssistantMessageSaveEligible(message)).toBe(true);
  });

  it("does not mark user, unsupported, streaming, or unpersisted messages as saveable", () => {
    expect(
      isAssistantMessageSaveEligible({
        id: "user-1",
        role: "user",
        text: "Save this",
      }),
    ).toBe(false);
    expect(
      isAssistantMessageSaveEligible({
        id: "assistant-1",
        messageId: "message-1",
        role: "assistant",
        text: "Unsupported",
        intent: "unsupported",
      }),
    ).toBe(false);
    expect(
      isAssistantMessageSaveEligible({
        id: "assistant-2",
        messageId: "message-2",
        role: "assistant",
        text: "Streaming",
        intent: "next_week_plan",
        isStreaming: true,
      }),
    ).toBe(false);
    expect(
      isAssistantMessageSaveEligible({
        id: "assistant-3",
        role: "assistant",
        text: "No persisted id",
        intent: "plateau_diagnosis",
      }),
    ).toBe(false);
  });

  it("builds stable copy text without raw ids", () => {
    const text = buildAssistantInsightCopyText({
      id: "assistant-1",
      messageId: "message-1",
      role: "assistant",
      text: "Keep next week conservative.",
      intent: "next_week_plan",
      evidence: {
        calculationRules: ["rule-1"],
        setIds: ["set-1", "set-2"],
        toolNames: ["get_weekly_training_report"],
        workoutIds: ["workout-1"],
      },
      limitations: ["Draft only."],
      sources: [
        {
          category: "programming",
          chunkText: "raw source excerpt",
          id: "source-1",
          sourceType: "markdown",
          tags: [],
          title: "Volume Landmarks",
        },
      ],
    });

    expect(text).toBe(
      [
        "Keep next week conservative.",
        "参考：Volume Landmarks",
        "Draft only.",
      ].join("\n\n"),
    );
    expect(text).not.toContain("workout-1");
    expect(text).not.toContain("get_weekly_training_report");
    expect(text).not.toMatch(/Evidence|Sources|Insight/);
  });

  it("shows a saved answer's full text, falling back to its summary", () => {
    expect(
      getSavedAnswerText({
        structured_snapshot: { message_text: "完整回答" },
        summary: "摘要",
      }),
    ).toBe("完整回答");
    expect(
      getSavedAnswerText({ structured_snapshot: null, summary: "摘要" }),
    ).toBe("摘要");
  });

  it("refuses to save a message that is still asking for clarification", () => {
    expect(
      isAssistantMessageSaveEligible({
        clarification: {
          kind: "exercise",
          options: [{ exerciseId: "ex-1", exerciseName: "杠铃卧推" }],
          reason: "ambiguous",
        },
        id: "assistant-1",
        intent: "weekly_report",
        messageId: "message-1",
        role: "assistant",
        text: "我找到了多个可能的动作",
      }),
    ).toBe(false);
  });
});
