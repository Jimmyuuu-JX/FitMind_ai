import { useState } from "react";

import type { NextSet, RestState } from "./training-session-rest";

import { MOTION } from "../../components/motion";
import { useTheme } from "../../theme/ThemeContext";
import { NUMERIC, TYPE, withAlpha } from "../../theme/tokens";
import { TrainingSessionAccordion } from "./TrainingSessionReveal";
import {
  REST_ADJUST_SECONDS,
  formatNextSetLoad,
  formatRestClock,
} from "./training-session-rest";

export interface TrainingSessionRestBarProps {
  /** The set after the one that started the rest, read from the draft. */
  next: NextSet | null;
  onAdjust: (deltaSeconds: number) => void;
  onDismiss: () => void;
  /** Whole seconds left, worked out from the page clock. */
  remainingSeconds: number;
  rest: RestState | null;
}

/**
 * Rest bar (docs/UI_SPEC.md 4.2.4): a floating strip above the bottom
 * action with 「休息 · 下一组 100 kg × 5」, the countdown, −15 / +15 / 跳过 and
 * a `sun` progress line. At 0 the whole strip turns `sun` and names the next
 * set; 「好」 puts it away. No system notification.
 *
 * @param props - Rest state, next set and handlers
 * @returns Rest bar that grows in and out of place
 */
export function TrainingSessionRestBar(props: TrainingSessionRestBarProps) {
  const { theme } = useTheme();
  const { colors } = theme;
  const [lastRest, setLastRest] = useState(props.rest);
  const [lastNext, setLastNext] = useState(props.next);
  const [lastRemaining, setLastRemaining] = useState(props.remainingSeconds);

  // Keep the last content on screen while the strip collapses away.
  if (props.rest && props.rest !== lastRest) {
    setLastRest(props.rest);
  }

  if (props.rest && props.next !== lastNext) {
    setLastNext(props.next);
  }

  if (props.rest && props.remainingSeconds !== lastRemaining) {
    setLastRemaining(props.remainingSeconds);
  }

  const rest = props.rest ?? lastRest;
  const next = props.rest ? props.next : lastNext;
  const remaining = props.rest ? props.remainingSeconds : lastRemaining;
  const isFinished = remaining === 0;
  const load = next ? formatNextSetLoad(next) : "";
  const ratio =
    rest && rest.totalSeconds > 0 ? remaining / rest.totalSeconds : 0;
  const ink = isFinished ? colors.onSun : colors.onFloat;
  const buttonStyle: React.CSSProperties = {
    backgroundColor: isFinished
      ? withAlpha(colors.onSun, 0.12)
      : colors.floatButton,
    border: "none",
    borderRadius: theme.radius.control,
    color: ink,
    cursor: "pointer",
    flex: "0 0 auto",
    ...TYPE.body,
    fontWeight: 600,
    ...NUMERIC,
    height: 44,
    minWidth: 44,
    padding: "0 10px",
  };

  return (
    <TrainingSessionAccordion open={props.rest !== null}>
      {rest ? (
        <div
          aria-label="休息"
          role="group"
          style={{
            alignItems: "center",
            backgroundColor: isFinished ? colors.sun : colors.float,
            borderRadius: theme.radius.card,
            boxShadow: theme.shadows.float,
            color: ink,
            display: "flex",
            gap: 8,
            margin: "0 12px 8px",
            overflow: "hidden",
            padding: "10px 10px 12px 16px",
            position: "relative",
            transition: `background-color ${MOTION.quickMs}ms ${MOTION.standard}`,
          }}
        >
          {isFinished ? (
            <>
              <span
                role="status"
                style={{
                  flex: "1 1 auto",
                  minWidth: 0,
                  ...TYPE.body,
                  fontWeight: 600,
                }}
              >
                {[
                  "休息结束",
                  next ? `${next.exerciseName} 第 ${next.setNumber} 组` : null,
                  load || null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <button
                onClick={props.onDismiss}
                style={buttonStyle}
                type="button"
              >
                好
              </button>
            </>
          ) : (
            <>
              <span style={{ display: "grid", flex: "1 1 auto", minWidth: 0 }}>
                <span
                  style={{
                    color: colors.onFloat2,
                    ...TYPE.small,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {load ? `休息 · 下一组 ${load}` : "休息"}
                </span>
                <span
                  aria-label={`休息剩余 ${formatRestClock(remaining)}`}
                  role="timer"
                  style={{ ...TYPE.number, ...NUMERIC }}
                >
                  {formatRestClock(remaining)}
                </span>
              </span>
              <button
                aria-label={`少休息 ${REST_ADJUST_SECONDS} 秒`}
                onClick={() => props.onAdjust(-REST_ADJUST_SECONDS)}
                style={buttonStyle}
                type="button"
              >
                −{REST_ADJUST_SECONDS}
              </button>
              <button
                aria-label={`多休息 ${REST_ADJUST_SECONDS} 秒`}
                onClick={() => props.onAdjust(REST_ADJUST_SECONDS)}
                style={buttonStyle}
                type="button"
              >
                +{REST_ADJUST_SECONDS}
              </button>
              <button
                onClick={props.onDismiss}
                style={buttonStyle}
                type="button"
              >
                跳过
              </button>
              <span
                aria-hidden="true"
                style={{
                  backgroundColor: colors.sun,
                  bottom: 0,
                  height: 3,
                  left: 0,
                  position: "absolute",
                  transition: "width 1s linear",
                  width: `${ratio * 100}%`,
                }}
              />
            </>
          )}
        </div>
      ) : null}
    </TrainingSessionAccordion>
  );
}
