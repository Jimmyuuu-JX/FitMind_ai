import { useRef, useState } from "react";

import type { DraftSet } from "./training-session-draft";
import type { SetValueField } from "./training-session-edits";
import type { PreviousSet, SetDelta } from "./training-session-prefill";

import { Icon } from "../../components/Icon";
import { MOTION } from "../../components/motion";
import { useTheme } from "../../theme/ThemeContext";
import { NUMERIC, TYPE } from "../../theme/tokens";

/** 组 / 上次 / kg / 次 / ✓ — shared by the header row and every set row. */
export const SET_ROW_COLUMNS = "44px minmax(0, 1fr) 64px 56px 44px";

/** How far a row slides to show 「删除」. */
const REVEAL_WIDTH = 88;
/** Horizontal travel before a press counts as a swipe. */
const SWIPE_SLOP = 8;

export interface TrainingSessionSetRowProps {
  canComplete: boolean;
  canDelete: boolean;
  delta: SetDelta;
  /** The cell whose stepper is open, highlighted. */
  editingField: SetValueField | null;
  index: number;
  isBodyweight: boolean;
  onDelete: () => void;
  onEditField: (field: SetValueField) => void;
  onOpenMenu: () => void;
  onToggleCompleted: () => void;
  previous: PreviousSet | undefined;
  setDraft: DraftSet;
}

interface Gesture {
  active: boolean;
  base: number;
  x: number;
  y: number;
}

/**
 * One set (docs/UI_SPEC.md 4.2.2): number (「热」 for a warm-up, opens the set
 * menu), 上次 or the change from it, kg and 次 cells that open the stepper,
 * and the 44×44 tick. Swiping left shows 「删除」.
 *
 * @param props - Set draft, history and handlers
 * @returns Set row
 */
export function TrainingSessionSetRow(props: TrainingSessionSetRowProps) {
  const { theme } = useTheme();
  const { colors } = theme;
  const { setDraft } = props;
  const setNumber = props.index + 1;
  const [openOffset, setOpenOffset] = useState(0);
  const [dragOffset, setDragOffset] = useState<number | null>(null);
  const [isPopping, setIsPopping] = useState(false);
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const offset = props.canDelete ? (dragOffset ?? openOffset) : 0;
  const isRevealed = offset < 0;
  const hasDelta = props.delta.weight !== null || props.delta.reps !== null;

  return (
    <div
      aria-label={`第 ${setNumber} 组`}
      role="group"
      style={{
        borderRadius: theme.radius.control,
        overflow: "hidden",
        position: "relative",
      }}
    >
      <button
        aria-hidden={!isRevealed}
        aria-label={`删除第 ${setNumber} 组`}
        onClick={props.onDelete}
        style={{
          backgroundColor: colors.danger,
          border: "none",
          bottom: 0,
          color: colors.onPrimary,
          cursor: "pointer",
          ...TYPE.body,
          fontWeight: 600,
          // 「删除」 stays inside the row, under it: placed past the edge, it
          // made the row scrollable and a scroll shifted the row. At rest it
          // is transparent, since its red bled through the row's edges; it
          // hides only once the row has slid back over it.
          opacity: isRevealed ? 1 : 0,
          position: "absolute",
          right: 0,
          top: 0,
          transition: isRevealed
            ? "none"
            : `opacity 0ms linear ${MOTION.quickMs}ms`,
          width: REVEAL_WIDTH,
        }}
        tabIndex={isRevealed ? 0 : -1}
        type="button"
      >
        删除
      </button>

      <div
        onClickCapture={(event) => {
          if (suppressClick.current) {
            suppressClick.current = false;
            event.preventDefault();
            event.stopPropagation();
            return;
          }

          if (openOffset !== 0) {
            setOpenOffset(0);
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        onPointerCancel={finishSwipe}
        onPointerDown={(event) => {
          suppressClick.current = false;

          if (!props.canDelete || event.button !== 0) {
            gesture.current = null;
            return;
          }

          gesture.current = {
            active: false,
            base: openOffset,
            x: event.clientX,
            y: event.clientY,
          };
        }}
        onPointerMove={(event) => {
          const current = gesture.current;

          if (!current) {
            return;
          }

          const dx = event.clientX - current.x;
          const dy = event.clientY - current.y;

          if (!current.active) {
            if (Math.abs(dy) > SWIPE_SLOP && Math.abs(dy) > Math.abs(dx)) {
              gesture.current = null;
              return;
            }

            if (Math.abs(dx) < SWIPE_SLOP) {
              return;
            }

            current.active = true;
            event.currentTarget.setPointerCapture(event.pointerId);
          }

          setDragOffset(clampOffset(current.base + dx));
        }}
        onPointerUp={finishSwipe}
        style={{
          alignItems: "center",
          backgroundColor: colors.card,
          display: "grid",
          gap: 8,
          gridTemplateColumns: SET_ROW_COLUMNS,
          minHeight: 52,
          position: "relative",
          touchAction: "pan-y",
          // A drag must not select the row's numbers.
          userSelect: "none",
          transform: `translateX(${offset}px)`,
          transition:
            dragOffset === null
              ? `transform ${MOTION.quickMs}ms ${MOTION.standard}`
              : "none",
        }}
      >
        <button
          aria-label={`第 ${setNumber} 组操作${setDraft.isWarmup ? "（热身组）" : ""}`}
          onClick={props.onOpenMenu}
          style={{
            background: "transparent",
            border: "none",
            borderRadius: theme.radius.control,
            color: setDraft.isWarmup ? colors.onSunSoft : colors.ink2,
            cursor: "pointer",
            ...TYPE.body,
            fontWeight: 600,
            ...NUMERIC,
            height: 44,
            padding: 0,
          }}
          type="button"
        >
          {setDraft.isWarmup ? "热" : setNumber}
        </button>

        <span
          style={{
            display: "grid",
            minWidth: 0,
            ...NUMERIC,
          }}
        >
          {hasDelta ? (
            <>
              {props.delta.weight ? (
                <span style={deltaStyle(theme)}>{props.delta.weight}</span>
              ) : null}
              {props.delta.reps ? (
                <span style={deltaStyle(theme)}>{props.delta.reps}</span>
              ) : null}
            </>
          ) : props.previous ? (
            <span
              style={{
                color: colors.ink3,
                ...TYPE.caption,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {props.previous.weightKg === 0 && props.isBodyweight
                ? `× ${props.previous.reps}`
                : `${props.previous.weightKg}×${props.previous.reps}`}
            </span>
          ) : null}
        </span>

        <ValueCell
          isEditing={props.editingField === "weightKg"}
          isCompleted={setDraft.completed}
          label={`第 ${setNumber} 组重量（公斤）`}
          onClick={() => props.onEditField("weightKg")}
          value={setDraft.weightKg}
        />
        <ValueCell
          isEditing={props.editingField === "reps"}
          isCompleted={setDraft.completed}
          label={`第 ${setNumber} 组次数`}
          onClick={() => props.onEditField("reps")}
          value={setDraft.reps}
        />

        <button
          aria-label={
            setDraft.completed
              ? `取消完成第 ${setNumber} 组`
              : `完成第 ${setNumber} 组`
          }
          aria-pressed={setDraft.completed}
          disabled={!props.canComplete}
          onAnimationEnd={() => setIsPopping(false)}
          onClick={() => {
            if (!setDraft.completed) {
              setIsPopping(true);
            }

            props.onToggleCompleted();
          }}
          style={{
            alignItems: "center",
            animation: isPopping
              ? `fmjelly ${MOTION.popMs}ms ${MOTION.standard}`
              : "none",
            backgroundColor: setDraft.completed ? colors.ok : "transparent",
            border: setDraft.completed ? "none" : `2px solid ${colors.ink4}`,
            borderRadius: theme.radius.control,
            color: setDraft.completed ? colors.onOk : colors.ink4,
            cursor: props.canComplete ? "pointer" : "not-allowed",
            display: "flex",
            height: 44,
            justifyContent: "center",
            opacity: props.canComplete || setDraft.completed ? 1 : 0.45,
            padding: 0,
            transition: `background-color ${MOTION.quickMs}ms ${MOTION.standard}, color ${MOTION.quickMs}ms ${MOTION.standard}`,
            width: 44,
          }}
          type="button"
        >
          <Icon name="check" size={22} />
        </button>
      </div>
    </div>
  );

  function finishSwipe(event: React.PointerEvent<HTMLDivElement>): void {
    const current = gesture.current;
    gesture.current = null;

    if (!current?.active) {
      return;
    }

    suppressClick.current = true;
    const final = clampOffset(current.base + (event.clientX - current.x));
    setOpenOffset(final < -REVEAL_WIDTH / 2 ? -REVEAL_WIDTH : 0);
    setDragOffset(null);
  }
}

function clampOffset(value: number): number {
  return Math.max(-REVEAL_WIDTH - 24, Math.min(0, value));
}

function ValueCell(props: {
  isCompleted: boolean;
  isEditing: boolean;
  label: string;
  onClick: () => void;
  value: string;
}) {
  const { theme } = useTheme();
  const { colors } = theme;
  const isBlank = props.value.trim() === "";

  return (
    <button
      aria-label={props.label}
      onClick={props.onClick}
      style={{
        backgroundColor: props.isCompleted ? colors.okSoft : colors.sunk,
        border: "none",
        borderRadius: theme.radius.control,
        boxShadow: props.isEditing
          ? `inset 0 0 0 2px ${colors.primary}`
          : "none",
        color: isBlank ? colors.ink3 : colors.ink,
        cursor: "pointer",
        ...TYPE.row,
        fontWeight: 600,
        ...NUMERIC,
        height: 44,
        minWidth: 0,
        padding: 0,
        transition: `background-color ${MOTION.quickMs}ms ${MOTION.standard}, box-shadow ${MOTION.quickMs}ms ${MOTION.standard}`,
      }}
      type="button"
    >
      {isBlank ? "–" : props.value}
    </button>
  );
}

function deltaStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    color: theme.colors.primary,
    ...TYPE.small,
    fontWeight: 600,
    whiteSpace: "nowrap",
  };
}
