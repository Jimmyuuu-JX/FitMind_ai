import type { AssistantChatStatus, AssistantMode } from "./assistant-types";

/**
 * What the waiting dots say, read from the live stream state: looking at the
 * records while tools or retrieval run, writing the answer otherwise.
 *
 * @param status - `useAssistantChat` status
 * @returns Caption under the dots
 */
export function getWaitingLabel(status: AssistantChatStatus): string {
  return status === "tool_calling" || status === "retrieving"
    ? "正在看你的训练记录"
    : "正在整理回答";
}

/** One suggested question on the empty coach page. */
export interface CoachSuggestion {
  /** The sentence shown, and the one that appears as your message. */
  label: string;
  /** `next_week_plan` goes through the plan flow instead of being sent as is. */
  mode: AssistantMode;
  exerciseId?: string | undefined;
}

/**
 * The suggested questions (docs/UI_SPEC.md 4.6.1 / 4.6.5).
 *
 * @remarks
 * The exercise question only appears while the 进展 tab has an exercise
 * selected; without one it is left out rather than replaced by a prompt to
 * go and pick one. The list stays at four: the exercise question takes the
 * place of 「我是不是偏科」, the broadest of the others.
 *
 * @param selected - The exercise selected on 进展, if any
 * @returns Four suggestions in display order
 */
export function buildCoachSuggestions(
  selected: { id: string; name: string } | null,
): CoachSuggestion[] {
  return [
    { label: "我最近练得怎么样", mode: "training_overview" },
    { label: "今天练什么", mode: "next_training_focus" },
    selected
      ? {
          exerciseId: selected.id,
          label: `${selected.name}最近有进步吗`,
          mode: "exercise_progress",
        }
      : { label: "我是不是偏科", mode: "training_imbalance" },
    { label: "帮我排一下下周计划", mode: "next_week_plan" },
  ];
}
