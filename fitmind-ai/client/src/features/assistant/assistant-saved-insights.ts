import type { AssistantChatMessage } from "./assistant-types";

export type AssistantSavedInsightType =
  | "weekly_report"
  | "plateau_diagnosis"
  | "next_week_plan";

const ELIGIBLE_INTENTS = new Set<string>([
  "weekly_report",
  "plateau_diagnosis",
  "next_week_plan",
]);

export function isAssistantMessageSaveEligible(
  message: AssistantChatMessage,
): message is AssistantChatMessage & {
  intent: AssistantSavedInsightType;
  messageId: string;
} {
  return (
    message.role === "assistant" &&
    !message.isStreaming &&
    // A clarification is half an answer: it asks the user for an entity rather
    // than reporting anything. Saving one would put a question in the insight
    // library. (ER-1C)
    message.clarification === undefined &&
    typeof message.messageId === "string" &&
    typeof message.intent === "string" &&
    ELIGIBLE_INTENTS.has(message.intent)
  );
}

/**
 * What 复制 puts on the clipboard for an answer: the answer itself, then its
 * sources and limits in plain Chinese. Tool names and internal labels stay out.
 *
 * @param message - A saveable coach answer
 * @returns Plain text
 */
export function buildAssistantInsightCopyText(
  message: AssistantChatMessage,
): string {
  const sourceLines = (message.sources ?? []).map(
    (source) => `参考：${source.title}`,
  );
  const limitationLines = message.limitations ?? [];

  return [message.text, ...sourceLines, ...limitationLines]
    .filter((line) => line.trim().length > 0)
    .join("\n\n");
}

/**
 * Full text of a saved answer: the answer as it was shown, from the stored
 * snapshot, falling back to the summary for snapshots that lack it.
 *
 * @param item - One saved answer
 * @returns Text to show and copy
 */
export function getSavedAnswerText(item: {
  structured_snapshot: unknown;
  summary: string;
}): string {
  const snapshot = item.structured_snapshot;

  if (
    typeof snapshot === "object" &&
    snapshot !== null &&
    "message_text" in snapshot &&
    typeof snapshot.message_text === "string" &&
    snapshot.message_text.trim().length > 0
  ) {
    return snapshot.message_text;
  }

  return item.summary;
}
