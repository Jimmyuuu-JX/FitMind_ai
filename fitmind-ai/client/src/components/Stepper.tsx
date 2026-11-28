import { useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useTheme } from "../theme/ThemeContext";
import { NUMERIC, TYPE } from "../theme/tokens";
import { Button } from "./Button";
import { presenceTransition, usePresence } from "./motion";
import { stepNumericValue } from "./stepper-value";

export interface StepperProps {
  /** Context line above the value, e.g. 「杠铃深蹲 · 第 2 组」. */
  label: string;
  /** Number keyboard shown when the value is tapped. */
  inputMode: "decimal" | "numeric";
  /** Accepted while typing; anything else is ignored. */
  inputPattern: RegExp;
  onChange: (value: string) => void;
  onDone: () => void;
  open: boolean;
  /** What is being adjusted, for the buttons' names (重量 / 次数). */
  quantity: string;
  /** How much − and + move the value (2.5 for kg, 1 for reps). */
  step: number;
  unit: string;
  value: string;
}

/**
 * Bottom-floating stepper for weight and reps (docs/UI_SPEC.md 3.6): 60×52
 * − and + either side of the big current value, 「好了」 on the right. Tapping
 * the value swaps it for a number field so it can be typed directly.
 *
 * @param props - Value, step, labels and handlers
 * @returns Portal-mounted stepper, or null once fully closed
 */
export function Stepper(props: StepperProps) {
  const { theme } = useTheme();
  const { colors } = theme;
  const presence = usePresence(props.open);
  const [isTyping, setIsTyping] = useState(false);
  // What is in the field. A field emptied on the way to a new number is
  // not passed on (it would read as a cleared weight and untick a done set);
  // it counts only if it is still empty when typing ends.
  const [typed, setTyped] = useState("");
  // Enter swaps the field back for the big number; focus follows it there
  // instead of dropping to the page.
  const refocusValue = useRef(false);
  const [wasOpen, setWasOpen] = useState(props.open);
  const [lastLabel, setLastLabel] = useState(props.label);

  // Each opening, and each switch to another cell, starts on the big number.
  if (props.open !== wasOpen || props.label !== lastLabel) {
    setWasOpen(props.open);
    setLastLabel(props.label);
    setIsTyping(false);
  }

  if (!presence.isMounted) {
    return null;
  }

  const shown = props.value.trim() === "" ? "–" : props.value;

  function finishTyping(): void {
    if (typed === "" && props.value !== "") {
      props.onChange("");
    }

    setIsTyping(false);
  }

  return createPortal(
    <div
      aria-label={`调整${props.quantity}`}
      role="group"
      style={{
        backgroundColor: colors.card,
        borderRadius: theme.radius.card,
        bottom: "calc(12px + env(safe-area-inset-bottom, 0px))",
        boxShadow: theme.shadows.float,
        color: colors.ink,
        display: "flex",
        gap: 8,
        left: "50%",
        maxWidth: 406,
        opacity: presence.isVisible ? 1 : 0,
        padding: 12,
        position: "fixed",
        transform: `translate(-50%, ${presence.isVisible ? "0" : "24px"})`,
        transition: presenceTransition(presence),
        width: "calc(100% - 24px)",
        // Over the session page (1000), under its notes page and sheets.
        zIndex: 1050,
      }}
    >
      <StepButton
        label={`减少${props.quantity}`}
        onClick={() =>
          props.onChange(stepNumericValue(props.value, -props.step))
        }
        text="−"
      />

      <div
        style={{
          alignItems: "center",
          display: "grid",
          flex: "1 1 auto",
          justifyItems: "center",
          minWidth: 0,
        }}
      >
        <span
          style={{
            color: colors.ink3,
            ...TYPE.caption,
            maxWidth: "100%",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {props.label}
        </span>
        {isTyping ? (
          <input
            aria-label={`输入${props.quantity}`}
            autoFocus
            inputMode={props.inputMode}
            onBlur={finishTyping}
            onChange={(event) => {
              const next = event.target.value;

              if (!props.inputPattern.test(next)) {
                return;
              }

              setTyped(next);

              if (next !== "") {
                props.onChange(next);
              }
            }}
            onFocus={(event) => event.currentTarget.select()}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                // Otherwise the same Enter lands on the refocused number and
                // opens the field again.
                event.preventDefault();
                refocusValue.current = true;
                finishTyping();
              }
            }}
            style={{
              backgroundColor: colors.sunk,
              border: `1px solid ${colors.primary}`,
              borderRadius: theme.radius.control,
              color: colors.ink,
              ...TYPE.number,
              ...NUMERIC,
              height: 36,
              outline: "none",
              textAlign: "center",
              width: "min(140px, 100%)",
            }}
            type="text"
            value={typed}
          />
        ) : (
          <button
            aria-label={`${props.quantity} ${shown} ${props.unit}，点按输入`}
            onClick={() => {
              setTyped(props.value);
              setIsTyping(true);
            }}
            ref={(node) => {
              if (node && refocusValue.current) {
                refocusValue.current = false;
                node.focus();
              }
            }}
            style={{
              alignItems: "baseline",
              background: "transparent",
              border: "none",
              color: colors.ink,
              cursor: "text",
              display: "inline-flex",
              gap: 4,
              height: 36,
              padding: "0 8px",
            }}
            type="button"
          >
            <span style={{ ...TYPE.number, ...NUMERIC }}>{shown}</span>
            <span style={{ color: colors.ink3, ...TYPE.caption }}>
              {props.unit}
            </span>
          </button>
        )}
        <span
          aria-live="polite"
          style={{
            clip: "rect(0 0 0 0)",
            height: 1,
            overflow: "hidden",
            position: "absolute",
            width: 1,
          }}
        >
          {`${props.quantity} ${shown} ${props.unit}`}
        </span>
      </div>

      <StepButton
        label={`增加${props.quantity}`}
        onClick={() =>
          props.onChange(stepNumericValue(props.value, props.step))
        }
        text="+"
      />

      <Button
        onClick={props.onDone}
        style={{ alignSelf: "center", flex: "0 0 auto", minHeight: 52 }}
        type="button"
      >
        好了
      </Button>
    </div>,
    document.body,
  );
}

function StepButton(props: {
  label: string;
  onClick: () => void;
  text: string;
}) {
  const { theme } = useTheme();

  return (
    <button
      aria-label={props.label}
      onClick={props.onClick}
      style={{
        backgroundColor: theme.colors.sunk,
        border: "none",
        borderRadius: theme.radius.control,
        color: theme.colors.ink,
        cursor: "pointer",
        flex: "0 0 auto",
        ...TYPE.number,
        height: 52,
        padding: 0,
        width: 60,
      }}
      type="button"
    >
      {props.text}
    </button>
  );
}
