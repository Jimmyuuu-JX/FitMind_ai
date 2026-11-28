import type { AssistantClarificationChoice } from "./assistant-request-payload";
import type {
  AssistantChatMessage,
  AssistantPlanDraft,
} from "./assistant-types";
import { AssistantMessageBubble } from "./AssistantMessageBubble";
import type { UseEvidenceDetailsResult } from "./use-evidence-details";

export interface AssistantMessageListProps {
  evidence: UseEvidenceDetailsResult;
  /** The answer that stopped before it finished, with what to say there. */
  failure?: { messageId: string; text: string } | null | undefined;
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
  onSave?: ((message: AssistantChatMessage) => void) | undefined;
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
        const isFailed = props.failure?.messageId === message.id;

        return (
          <AssistantMessageBubble
            evidence={props.evidence}
            failureText={isFailed ? props.failure?.text : null}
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
            onRetry={isFailed ? props.onRetry : undefined}
            onSave={props.onSave}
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
