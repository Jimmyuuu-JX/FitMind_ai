import { createPortal } from "react-dom";

import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import {
  MOTION,
  presenceTransition,
  usePresence,
} from "../../components/motion";
import { useTheme } from "../../theme/ThemeContext";
import { NUMERIC, TYPE } from "../../theme/tokens";
import { SessionIcon } from "./TrainingSessionIcons";
import { formatSessionClock } from "./training-session-progress";

/* ------------------------------------------------------------------ header */

export interface TrainingSessionHeaderProps {
  canComplete: boolean;
  completedSets: number;
  isSubmitting: boolean;
  onComplete: () => void;
  onOpenMenu: () => void;
  /** Time part of the second line: the live clock or the session length. */
  timeText: string;
  /** Accessible name of the time part (a live clock is a timer). */
  timeLabel: string;
  isLiveClock: boolean;
  title: string;
  totalSets: number;
}

/**
 * Session top bar (docs/UI_SPEC.md 4.2.2): 「⋯」 on the left, the title and
 * 「12:08 · 3/9 组」 in the middle, 「完成」 on the right, then the 3px progress
 * line (done sets / all sets).
 *
 * @param props - Title, time, progress and the two actions
 * @returns Top bar with progress line
 */
export function TrainingSessionHeader(props: TrainingSessionHeaderProps) {
  const { theme } = useTheme();
  const { colors } = theme;
  const ratio = props.totalSets > 0 ? props.completedSets / props.totalSets : 0;

  return (
    <header style={{ backgroundColor: colors.bg }}>
      <div
        style={{
          alignItems: "center",
          display: "flex",
          gap: 12,
          padding: "max(8px, env(safe-area-inset-top, 8px)) 12px 8px",
        }}
      >
        <button
          aria-label="这次训练的操作"
          onClick={props.onOpenMenu}
          style={{
            alignItems: "center",
            backgroundColor: colors.sunk,
            border: "none",
            borderRadius: theme.radius.control,
            color: colors.ink,
            cursor: "pointer",
            display: "flex",
            flex: "0 0 auto",
            height: 44,
            justifyContent: "center",
            padding: 0,
            width: 44,
          }}
          type="button"
        >
          <Icon name="more" size={22} />
        </button>

        <div style={{ display: "grid", flex: "1 1 auto", minWidth: 0 }}>
          <strong
            style={{
              color: colors.ink,
              ...TYPE.heading,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {props.title}
          </strong>
          <span style={{ color: colors.ink3, ...TYPE.caption, ...NUMERIC }}>
            <span
              aria-label={props.timeLabel}
              role={props.isLiveClock ? "timer" : undefined}
            >
              {props.timeText}
            </span>
            {` · ${props.completedSets}/${props.totalSets} 组`}
          </span>
        </div>

        <Button
          disabled={!props.canComplete || props.isSubmitting}
          onClick={props.onComplete}
          style={{ flex: "0 0 auto", minWidth: 64, padding: "0 12px" }}
          type="button"
        >
          {props.isSubmitting ? "保存中…" : "完成"}
        </Button>
      </div>

      <div
        aria-label={`已完成 ${props.completedSets}/${props.totalSets} 组`}
        aria-valuemax={props.totalSets}
        aria-valuemin={0}
        aria-valuenow={props.completedSets}
        role="progressbar"
        style={{ backgroundColor: colors.line, height: 3 }}
      >
        <div
          style={{
            backgroundColor: colors.primary,
            height: "100%",
            transition: `width ${MOTION.quickMs}ms ${MOTION.standard}`,
            width: `${ratio * 100}%`,
          }}
        />
      </div>
    </header>
  );
}

/* ---------------------------------------------------------- minimized pill */

export interface TrainingSessionMinimizedPillProps {
  elapsedSeconds: number;
  onRestore: () => void;
  open: boolean;
}

/**
 * While the live session is minimized, a floating 「12:08 继续训练」 button
 * above the tab bar keeps the clock visible and brings the session back.
 *
 * @param props - Clock, visibility and restore handler
 * @returns Portal-mounted button, or null when hidden
 */
export function TrainingSessionMinimizedPill(
  props: TrainingSessionMinimizedPillProps,
) {
  const { theme } = useTheme();
  const presence = usePresence(props.open);

  if (!presence.isMounted) {
    return null;
  }

  const clock = formatSessionClock(props.elapsedSeconds);

  return createPortal(
    <button
      aria-label={`${clock} 继续训练`}
      onClick={props.onRestore}
      style={{
        alignItems: "center",
        backgroundColor: theme.colors.float,
        border: "none",
        borderRadius: theme.radius.full,
        bottom: "calc(84px + env(safe-area-inset-bottom, 0px) + 12px)",
        boxShadow: theme.shadows.float,
        color: theme.colors.onFloat,
        cursor: "pointer",
        display: "flex",
        ...TYPE.body,
        fontWeight: 600,
        gap: 8,
        left: "50%",
        minHeight: 44,
        opacity: presence.isVisible ? 1 : 0,
        padding: "0 18px",
        position: "fixed",
        transform: `translate(-50%, ${presence.isVisible ? "0" : "24px"})`,
        transition: presenceTransition(presence),
        zIndex: 350,
      }}
      type="button"
    >
      <SessionIcon name="timer" size={16} />
      <span style={NUMERIC}>{clock}</span>
      <span>继续训练</span>
    </button>,
    document.body,
  );
}
