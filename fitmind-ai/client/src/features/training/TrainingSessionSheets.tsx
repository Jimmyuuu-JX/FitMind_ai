import type { DraftSet, EffortLevel } from "./training-session-draft";

import { ActionSheet } from "../../components/ActionSheet";
import { Button } from "../../components/Button";
import { ListGroup, ListRow } from "../../components/ListGroup";
import { MOTION } from "../../components/motion";
import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";

/**
 * The training page's menus (docs/UI_SPEC.md 4.2.3, 4.2.6), all bottom
 * sheets with `ListGroup` rows: the session 「⋯」, an exercise's 「⋯」, a set's
 * number, and the confirmation for abandoning the session.
 */

/* ------------------------------------------------------------ session menu */

export interface SessionMenuSheetProps {
  abandonLabel: string;
  canEditTime: boolean;
  canMinimize: boolean;
  note: string;
  onAbandon: () => void;
  onClose: () => void;
  onEditTime: () => void;
  onMinimize: () => void;
  onNotes: () => void;
  onVoice: () => void;
  open: boolean;
  timeSummary: string;
}

export function SessionMenuSheet(props: SessionMenuSheetProps) {
  return (
    <ActionSheet onClose={props.onClose} open={props.open} title="这次训练">
      <ListGroup>
        <ListRow
          onClick={() => choose(props.onClose, props.onNotes)}
          subtitle={props.note.trim() || undefined}
          title="写备注"
        />
        <ListRow
          onClick={() => choose(props.onClose, props.onVoice)}
          title="语音追加动作"
        />
        {props.canEditTime ? (
          <ListRow
            onClick={() => choose(props.onClose, props.onEditTime)}
            subtitle={props.timeSummary}
            title="修改训练时间"
          />
        ) : null}
        {props.canMinimize ? (
          <ListRow
            onClick={() => choose(props.onClose, props.onMinimize)}
            subtitle="计时不会停"
            title="最小化"
          />
        ) : null}
      </ListGroup>
      <ListGroup>
        <ListRow
          onClick={() => choose(props.onClose, props.onAbandon)}
          title={props.abandonLabel}
          tone="danger"
        />
      </ListGroup>
    </ActionSheet>
  );
}

/* ----------------------------------------------------------- exercise menu */

export interface ExerciseMenuSheetProps {
  canMoveDown: boolean;
  canMoveUp: boolean;
  exerciseName: string;
  onClose: () => void;
  onMoveDown: () => void;
  onMoveUp: () => void;
  onRemove: () => void;
  onReplace: () => void;
  /** Present only when the exercise has history to show. */
  onShowHistory?: (() => void) | undefined;
  open: boolean;
}

export function ExerciseMenuSheet(props: ExerciseMenuSheetProps) {
  const { onShowHistory } = props;

  return (
    <ActionSheet
      onClose={props.onClose}
      open={props.open}
      title={props.exerciseName}
    >
      <ListGroup>
        {onShowHistory ? (
          <ListRow
            onClick={() => choose(props.onClose, onShowHistory)}
            title="看历史"
          />
        ) : null}
        <ListRow
          onClick={() => choose(props.onClose, props.onReplace)}
          title="换动作"
        />
        {props.canMoveUp ? (
          <ListRow
            onClick={() => choose(props.onClose, props.onMoveUp)}
            title="上移"
          />
        ) : null}
        {props.canMoveDown ? (
          <ListRow
            onClick={() => choose(props.onClose, props.onMoveDown)}
            title="下移"
          />
        ) : null}
      </ListGroup>
      <ListGroup>
        <ListRow
          onClick={() => choose(props.onClose, props.onRemove)}
          title="删掉这个动作"
          tone="danger"
        />
      </ListGroup>
    </ActionSheet>
  );
}

/* ---------------------------------------------------------------- set menu */

const EFFORT_OPTIONS: Array<{ label: string; value: EffortLevel }> = [
  { label: "简单", value: "easy" },
  { label: "正常", value: "normal" },
  { label: "困难", value: "hard" },
];

export interface SetMenuSheetProps {
  canDelete: boolean;
  onClose: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onSetEffort: (effort: EffortLevel) => void;
  onToggleWarmup: () => void;
  open: boolean;
  setDraft: DraftSet | null;
  title: string;
}

/**
 * The menu behind a set's number: warm-up switch, effort, copy and delete.
 * The switch and effort change in place; copy and delete close the menu.
 */
export function SetMenuSheet(props: SetMenuSheetProps) {
  const { theme } = useTheme();
  const { colors } = theme;
  const setDraft = props.setDraft;

  return (
    <ActionSheet onClose={props.onClose} open={props.open} title={props.title}>
      {setDraft ? (
        <>
          <ListGroup>
            <ListRow
              title="热身组"
              trailing={
                <Switch
                  checked={setDraft.isWarmup}
                  label="热身组"
                  onToggle={props.onToggleWarmup}
                />
              }
            />
            <ListRow
              title="强度"
              trailing={
                <span
                  aria-label="强度"
                  role="group"
                  style={{ display: "inline-flex", gap: 6 }}
                >
                  {EFFORT_OPTIONS.map((option) => {
                    const selected = setDraft.effort === option.value;

                    return (
                      <button
                        aria-pressed={selected}
                        key={option.value}
                        onClick={() => props.onSetEffort(option.value)}
                        style={{
                          backgroundColor: selected
                            ? colors.primarySoft
                            : colors.sunk,
                          border: "none",
                          borderRadius: theme.radius.full,
                          color: selected ? colors.primary : colors.ink2,
                          cursor: "pointer",
                          ...TYPE.body,
                          fontWeight: 600,
                          height: 44,
                          padding: "0 12px",
                          transition: `background-color ${MOTION.quickMs}ms ${MOTION.standard}, color ${MOTION.quickMs}ms ${MOTION.standard}`,
                        }}
                        type="button"
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </span>
              }
            />
            <ListRow
              onClick={() => choose(props.onClose, props.onCopy)}
              title="复制这一组"
            />
          </ListGroup>
          {props.canDelete ? (
            <ListGroup>
              <ListRow
                onClick={() => choose(props.onClose, props.onDelete)}
                title="删除这一组"
                tone="danger"
              />
            </ListGroup>
          ) : null}
        </>
      ) : null}
    </ActionSheet>
  );
}

function Switch(props: {
  checked: boolean;
  label: string;
  onToggle: () => void;
}) {
  const { theme } = useTheme();
  const { colors } = theme;

  return (
    <button
      aria-checked={props.checked}
      aria-label={props.label}
      onClick={props.onToggle}
      role="switch"
      style={{
        alignItems: "center",
        background: "transparent",
        border: "none",
        cursor: "pointer",
        display: "inline-flex",
        height: 44,
        justifyContent: "flex-end",
        padding: 0,
        width: 56,
      }}
      type="button"
    >
      <span
        style={{
          backgroundColor: props.checked ? colors.primary : colors.lineStrong,
          borderRadius: theme.radius.full,
          display: "inline-block",
          height: 30,
          position: "relative",
          transition: `background-color ${MOTION.quickMs}ms ${MOTION.standard}`,
          width: 50,
        }}
      >
        <span
          style={{
            backgroundColor: colors.card,
            borderRadius: theme.radius.full,
            height: 26,
            left: 2,
            position: "absolute",
            top: 2,
            transform: `translateX(${props.checked ? 20 : 0}px)`,
            transition: `transform ${MOTION.quickMs}ms ${MOTION.standard}`,
            width: 26,
          }}
        />
      </span>
    </button>
  );
}

/* ---------------------------------------------------------- abandon confirm */

export interface AbandonConfirmSheetProps {
  confirmLabel: string;
  description: string;
  onClose: () => void;
  onConfirm: () => void;
  open: boolean;
  title: string;
}

/** Second step before throwing a session away (docs/UI_SPEC.md 4.2.6). */
export function AbandonConfirmSheet(props: AbandonConfirmSheetProps) {
  const { theme } = useTheme();

  return (
    <ActionSheet
      description={props.description}
      footer={
        <div
          style={{
            display: "grid",
            gap: 12,
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
          }}
        >
          <Button
            onClick={props.onClose}
            size="lg"
            type="button"
            variant="secondary"
          >
            再练一会儿
          </Button>
          <Button
            onClick={props.onConfirm}
            size="lg"
            style={{
              backgroundColor: theme.colors.danger,
              color: theme.colors.onPrimary,
            }}
            type="button"
            variant="danger"
          >
            {props.confirmLabel}
          </Button>
        </div>
      }
      onClose={props.onClose}
      open={props.open}
      title={props.title}
      tone="danger"
    >
      {null}
    </ActionSheet>
  );
}

/** Closes the sheet, then runs the chosen action. */
function choose(close: () => void, action: () => void): void {
  close();
  action();
}
