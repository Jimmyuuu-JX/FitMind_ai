import { Button } from "../../components/Button";
import { MOTION } from "../../components/motion";
import { useTheme } from "../../theme/ThemeContext";
import { getToneColors, TYPE } from "../../theme/tokens";
import { AssistantEvidenceRow } from "./AssistantEvidenceRow";
import { AssistantPlanCard } from "./AssistantPlanCard";
import type { AssistantClarificationChoice } from "./assistant-request-payload";
import { isAssistantMessageSaveEligible } from "./assistant-saved-insights";
import type {
  AssistantChatMessage,
  AssistantPlanDraft,
} from "./assistant-types";
import type { UseEvidenceDetailsResult } from "./use-evidence-details";

export interface AssistantMessageBubbleProps {
  evidence: UseEvidenceDetailsResult;
  /** Set on the answer that stopped before it finished. */
  failureText?: string | null | undefined;
  isSaved?: boolean | undefined;
  isSaving?: boolean | undefined;
  isPlanAccepting?: boolean | undefined;
  isPlanAccepted?: boolean | undefined;
  /** Disables candidate buttons while another turn is already streaming. */
  isSending?: boolean | undefined;
  message: AssistantChatMessage;
  onAcceptPlan?:
    | ((message: AssistantChatMessage, plan: AssistantPlanDraft) => void)
    | undefined;
  onClarificationChoice?:
    | ((choice: AssistantClarificationChoice) => void)
    | undefined;
  onCopy?: ((message: AssistantChatMessage) => void) | undefined;
  /** Present only when the failed question can be sent again. */
  onRetry?: (() => void) | undefined;
  onSave?: ((message: AssistantChatMessage) => void) | undefined;
  /** Opens 今天 from an accepted plan draft. */
  onViewPlan?: (() => void) | undefined;
  /** What the dots say while this answer has no text yet. */
  waitingLabel?: string | null | undefined;
}

/** 「- 」「• 」「* 」 at the start of a line of the answer. */
const LIST_ITEM_MARKER = /^[-•*]\s+/;

/**
 * One message in the thread (docs/UI_SPEC.md 4.6.2).
 *
 * Yours is a primary bubble on the right. The coach's answer sits on the page
 * with no bubble; under it come the evidence capsule, 收藏 / 复制, and the plan
 * draft when there is one.
 *
 * @param props - The message plus its evidence, save and plan state
 * @returns Message element
 */
export function AssistantMessageBubble(props: AssistantMessageBubbleProps) {
  const { message } = props;
  const { theme } = useTheme();
  const enter = `fmViewIn ${MOTION.enterMs}ms ${MOTION.easeOut} both`;

  if (message.role === "user") {
    return (
      <div
        data-role="user-message"
        style={{
          animation: enter,
          display: "flex",
          justifyContent: "flex-end",
        }}
      >
        <p
          style={{
            backgroundColor: theme.colors.primary,
            borderRadius: "20px 20px 6px 20px",
            color: theme.colors.onPrimary,
            ...TYPE.body,
            margin: 0,
            maxWidth: "85%",
            padding: "10px 14px",
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
          }}
        >
          {message.text}
        </p>
      </div>
    );
  }

  const isWaiting = message.isStreaming && message.text.length === 0;
  const isFinished = !message.isStreaming && !props.failureText;
  const paragraphs = message.text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const dangerTone = getToneColors(theme, "danger");

  return (
    <article
      data-role="coach-answer"
      style={{ animation: enter, display: "grid", gap: 12 }}
    >
      {message.safety ? (
        <p
          style={{
            backgroundColor: dangerTone.background,
            borderRadius: theme.radius.control,
            color: dangerTone.text,
            ...TYPE.body,
            fontWeight: 600,
            margin: 0,
            padding: "10px 14px",
          }}
        >
          这类情况先看医生
        </p>
      ) : null}

      {isWaiting ? (
        <div
          aria-live="polite"
          role="status"
          style={{ display: "grid", gap: 6 }}
        >
          <span aria-hidden="true" style={{ display: "flex", gap: 6 }}>
            {[0, 1, 2].map((index) => (
              <span
                key={index}
                style={{
                  animation: `fmDot 1.2s ${MOTION.standard} ${index * 0.2}s infinite`,
                  backgroundColor: theme.colors.ink3,
                  borderRadius: theme.radius.full,
                  height: 8,
                  width: 8,
                }}
              />
            ))}
          </span>
          <span style={{ color: theme.colors.ink3, ...TYPE.caption }}>
            {props.waitingLabel}
          </span>
        </div>
      ) : null}

      {paragraphs.length > 0 ? (
        <div style={{ display: "grid", gap: 8 }}>
          {paragraphs.map((paragraph, index) => {
            // A line written as a list item reads as one, with a hanging
            // indent, instead of starting with a bare hyphen.
            const bullet = LIST_ITEM_MARKER.exec(paragraph);
            const style: React.CSSProperties = {
              color: theme.colors.ink,
              ...TYPE.body,
              margin: 0,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
            };

            return bullet ? (
              <p
                key={index}
                style={{
                  ...style,
                  columnGap: 8,
                  display: "grid",
                  gridTemplateColumns: "auto minmax(0, 1fr)",
                }}
              >
                <span aria-hidden="true" style={{ color: theme.colors.ink3 }}>
                  •
                </span>
                <span>{paragraph.slice(bullet[0].length)}</span>
              </p>
            ) : (
              <p key={index} style={style}>
                {paragraph}
              </p>
            );
          })}
        </div>
      ) : null}

      {props.failureText ? (
        <div style={{ alignItems: "center", display: "flex", gap: 4 }}>
          <span style={{ color: theme.colors.danger, ...TYPE.caption }}>
            {props.failureText}
          </span>
          {props.onRetry ? (
            <Button onClick={props.onRetry} variant="text">
              再试一次
            </Button>
          ) : null}
        </div>
      ) : null}

      {isFinished &&
      message.clarification !== undefined &&
      message.clarification.options.length > 0 ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {message.clarification.kind === "exercise"
            ? message.clarification.options.map((option) => (
                <Button
                  disabled={props.isSending}
                  key={option.exerciseId}
                  onClick={() =>
                    props.onClarificationChoice?.({ kind: "exercise", option })
                  }
                  variant="secondary"
                >
                  {option.exerciseName}
                </Button>
              ))
            : message.clarification.options.map((option) => (
                <Button
                  disabled={props.isSending}
                  key={`${option.startDate}-${option.endDate}`}
                  onClick={() =>
                    props.onClarificationChoice?.({
                      kind: "date_range",
                      option,
                    })
                  }
                  variant="secondary"
                >
                  {option.label}
                </Button>
              ))}
        </div>
      ) : null}

      {isFinished ? (
        <AssistantEvidenceRow evidence={props.evidence} message={message} />
      ) : null}

      {isFinished && message.plan ? (
        <AssistantPlanCard
          isAccepted={props.isPlanAccepted}
          isAccepting={props.isPlanAccepting}
          onAccept={
            props.onAcceptPlan
              ? (editedPlan) => props.onAcceptPlan?.(message, editedPlan)
              : undefined
          }
          onViewPlan={props.onViewPlan}
          plan={message.plan}
        />
      ) : null}

      {isFinished && isAssistantMessageSaveEligible(message) ? (
        <div style={{ display: "flex", gap: 4, marginLeft: -16 }}>
          <Button
            disabled={props.isSaving || props.isSaved}
            onClick={() => props.onSave?.(message)}
            variant="text"
          >
            {props.isSaved ? "已收藏" : props.isSaving ? "收藏中…" : "收藏"}
          </Button>
          <Button onClick={() => props.onCopy?.(message)} variant="text">
            复制
          </Button>
        </div>
      ) : null}
    </article>
  );
}
