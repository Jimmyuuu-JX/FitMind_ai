import type { AssistantClarificationChoice } from "./assistant-request-payload";
import type {
  AssistantChatMessage,
  AssistantPlanDraft,
} from "./assistant-types";
import { AssistantMessageBubble } from "./AssistantMessageBubble";
import type { UseEvidenceDetailsResult } from "./use-evidence-details";

export interface AssistantMessageListProps {
  evidence: UseEvidenceDetailsResult;
  /** What to say under each answer that stopped before it finished. */
  failures?: ReadonlyMap<string, string> | undefined;
  isMessageSaved?: ((message: AssistantChatMessage) => boolean) | undefined;
  isMessageSaving?: ((message: AssistantChatMessage) => boolean) | undefined;
  isPlanAccepting?: ((message: AssistantChatMessage) => boolean) | undefined;
  isPlanAccepted?: ((message: AssistantChatMessage) => boolean) | undefined;
  isSending?: boolean | undefined;
  messages: AssistantChatMessage[];
  onAcceptPlan?:
    | ((message: AssistantChatMessage, plan: AssistantPlanDraft) => void)
    | undefined;
  onClarificationChoice?:
    | ((choice: AssistantClarificationChoice) => void)
    | undefined;
  onCopy?: ((message: AssistantChatMessage) => void) | undefined;
  onRetry?: (() => void) | undefined;
  /** The unfinished answer 再试一次 sends again: the last one, if any. */
  retryMessageId?: string | null | undefined;
  onSave?: ((message: AssistantChatMessage) => void) | undefined;
  /** Opens 今天 from an accepted plan draft. */
  onViewPlan?: (() => void) | undefined;
  /** What the waiting dots say, from the live stream state. */
  waitingLabel: string | null;
}

/**
 * The conversation thread, straight on the page background.
 *
 * @param props - Messages plus per-message evidence, save and plan state
 * @returns Thread element
 */
export function AssistantMessageList(props: AssistantMessageListProps) {
  return (
    <div aria-label="对话" role="log" style={listStyle}>
      {props.messages.map((message) => {
        const failureText = props.failures?.get(message.id) ?? null;

        return (
          <AssistantMessageBubble
            evidence={props.evidence}
            failureText={failureText}
            isPlanAccepted={props.isPlanAccepted?.(message)}
            isPlanAccepting={props.isPlanAccepting?.(message)}
            isSaved={props.isMessageSaved?.(message)}
            isSaving={props.isMessageSaving?.(message)}
            isSending={props.isSending}
            key={message.id}
            message={message}
            onAcceptPlan={props.onAcceptPlan}
            onClarificationChoice={props.onClarificationChoice}
            onCopy={props.onCopy}
            onRetry={
              props.retryMessageId === message.id ? props.onRetry : undefined
            }
            onSave={props.onSave}
            onViewPlan={props.onViewPlan}
            waitingLabel={props.waitingLabel}
          />
        );
      })}
    </div>
  );
}

/** Answers carry more below them than bubbles do, so the thread breathes. */
const listStyle: React.CSSProperties = {
  display: "grid",
  gap: 20,
};
