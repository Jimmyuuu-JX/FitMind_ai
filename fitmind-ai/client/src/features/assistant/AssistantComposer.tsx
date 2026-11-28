import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Icon } from "../../components/Icon";
import { MOTION } from "../../components/motion";
import { useToast } from "../../components/ToastProvider";
import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";
import { useSpeechRecognition } from "../training/use-speech-recognition";

export interface AssistantComposerProps {
  /** Whether the 教练 tab is on screen; the bar only claims space then. */
  isActive: boolean;
  isStreaming: boolean;
  message: string;
  onChangeMessage: (value: string) => void;
  onStop: () => void;
  onSubmit: () => void;
}

/** Bottom navigation height, matching `AppShell`. */
const TAB_BAR_HEIGHT = "calc(84px + env(safe-area-inset-bottom, 0px))";

/**
 * The coach input bar (docs/UI_SPEC.md 3.7), always at the bottom: above the
 * tab bar normally, right on top of the keyboard while it is open.
 *
 * The round button on the right is the microphone while the field is empty
 * (when the browser can listen), send once there is text, and stop while an
 * answer is coming in.
 *
 * @param props - Field value plus send / stop handlers
 * @returns Fixed input bar
 */
export function AssistantComposer(props: AssistantComposerProps) {
  const { theme } = useTheme();
  const { setBottomOffset } = useToast();
  const barRef = useRef<HTMLFormElement | null>(null);
  const keyboardInset = useKeyboardInset();
  const speech = useSpeechRecognition();
  const [speechBase, setSpeechBase] = useState("");
  const { isActive, onChangeMessage } = props;
  const hasText = props.message.trim().length > 0;

  // While listening, the field shows what was typed before plus the words
  // heard so far.
  useEffect(() => {
    if (speech.isListening && speech.transcript) {
      onChangeMessage(`${speechBase}${speech.transcript}`);
    }
  }, [onChangeMessage, speech.isListening, speech.transcript, speechBase]);

  // Toasts float just above the bar instead of under it.
  useEffect(() => {
    const bar = barRef.current;

    if (!isActive || !bar) {
      return;
    }

    const report = () =>
      setBottomOffset(
        window.innerHeight - bar.getBoundingClientRect().top + 12,
      );
    const observer = new ResizeObserver(report);

    report();
    observer.observe(bar);

    return () => {
      observer.disconnect();
      setBottomOffset(null);
    };
  }, [isActive, keyboardInset, setBottomOffset]);

  function startListening(): void {
    setSpeechBase(props.message);
    speech.resetTranscript();
    speech.startListening();
  }

  const roundButton = props.isStreaming ? (
    <RoundButton icon="x" label="停止" onClick={props.onStop} />
  ) : !hasText && speech.isSupported ? (
    <RoundButton
      icon="mic"
      isActive={speech.isListening}
      label={speech.isListening ? "停止语音输入" : "语音输入"}
      onClick={speech.isListening ? speech.stopListening : startListening}
    />
  ) : (
    <RoundButton disabled={!hasText} icon="send" label="发送" type="submit" />
  );

  if (!isActive) {
    return null;
  }

  // Portaled: the tab section animates `transform`, which would otherwise
  // turn it into the containing block and pull the bar off the viewport edge.
  return createPortal(
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (speech.isListening) {
          speech.stopListening();
        }
        if (hasText && !props.isStreaming) {
          props.onSubmit();
        }
      }}
      ref={barRef}
      style={{
        backgroundColor: theme.colors.bg,
        bottom: keyboardInset > 0 ? keyboardInset : TAB_BAR_HEIGHT,
        display: "grid",
        gap: 6,
        left: "50%",
        maxWidth: 430,
        padding: "8px 20px",
        position: "fixed",
        transform: "translateX(-50%)",
        width: "100%",
        zIndex: 10,
      }}
    >
      {speech.errorMessage ? (
        <span style={{ color: theme.colors.ink3, ...TYPE.caption }}>
          {speech.errorMessage}
        </span>
      ) : null}
      <div
        style={{
          alignItems: "center",
          backgroundColor: theme.colors.card,
          border: `1px solid ${theme.colors.lineStrong}`,
          borderRadius: theme.radius.full,
          display: "flex",
          gap: 8,
          minHeight: 52,
          padding: "4px 4px 4px 18px",
        }}
      >
        <input
          aria-label="想问教练什么"
          enterKeyHint="send"
          onChange={(event) => onChangeMessage(event.target.value)}
          placeholder="想问什么都可以"
          style={{
            background: "transparent",
            border: "none",
            color: theme.colors.ink,
            flex: "1 1 auto",
            ...TYPE.row,
            minWidth: 0,
            outline: "none",
            padding: 0,
          }}
          type="text"
          value={props.message}
        />
        {roundButton}
      </div>
    </form>,
    document.body,
  );
}

function RoundButton(props: {
  disabled?: boolean | undefined;
  icon: "mic" | "send" | "x";
  isActive?: boolean | undefined;
  label: string;
  onClick?: (() => void) | undefined;
  type?: "button" | "submit" | undefined;
}) {
  const { theme } = useTheme();
  const isSolid = props.icon !== "mic" || props.isActive;

  return (
    <button
      aria-label={props.label}
      disabled={props.disabled}
      onClick={props.onClick}
      style={{
        alignItems: "center",
        backgroundColor: isSolid ? theme.colors.primary : theme.colors.sunk,
        border: "none",
        borderRadius: theme.radius.full,
        color: isSolid ? theme.colors.onPrimary : theme.colors.ink2,
        cursor: props.disabled ? "not-allowed" : "pointer",
        display: "inline-flex",
        flex: "0 0 44px",
        height: 44,
        justifyContent: "center",
        opacity: props.disabled ? 0.45 : 1,
        padding: 0,
        transition: `background-color ${MOTION.quickMs}ms ${MOTION.standard}, opacity ${MOTION.quickMs}ms ${MOTION.standard}`,
        width: 44,
      }}
      title={props.label}
      type={props.type ?? "button"}
    >
      <Icon name={props.icon} size={20} />
    </button>
  );
}

/**
 * How far the on-screen keyboard reaches up from the bottom of the layout
 * viewport, read from `visualViewport`; 0 when no keyboard is open.
 *
 * @returns Covered height in px
 */
function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);

  useEffect(() => {
    const viewport = window.visualViewport;

    if (!viewport) {
      return;
    }

    const update = () => {
      const covered = window.innerHeight - viewport.height - viewport.offsetTop;
      // Small differences are browser chrome, not a keyboard.
      setInset(covered > 80 ? Math.round(covered) : 0);
    };

    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);

    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, []);

  return inset;
}
