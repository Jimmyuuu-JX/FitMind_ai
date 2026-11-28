import type { DraftExercise } from "./training-session-draft";
import type { SetValueField } from "./training-session-edits";

import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { Icon } from "../../components/Icon";
import { Pill } from "../../components/Pill";
import { MOTION } from "../../components/motion";
import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";
import { TrainingSessionReveal } from "./TrainingSessionReveal";
import {
  SET_ROW_COLUMNS,
  TrainingSessionSetRow,
} from "./TrainingSessionSetRow";
import { isDraftSetValid } from "./training-session-draft";
import {
  formatPreviousSummary,
  getSetDelta,
  matchPreviousSet,
  type PreviousSet,
} from "./training-session-prefill";
import { getExerciseProgress } from "./training-session-progress";

export interface TrainingSessionExerciseCardProps {
  draftExercise: DraftExercise;
  /** The set and field whose stepper is open, if it is in this card. */
  editing: { field: SetValueField; setId: string } | null;
  onAddSet: () => void;
  onDeleteSet: (setId: string) => void;
  onEditField: (setId: string, field: SetValueField) => void;
  onOpenMenu: () => void;
  onOpenSetMenu: (setId: string) => void;
  onResolveCandidate: (exerciseId: string) => void;
  onToggleSetCompleted: (setId: string) => void;
  /** 1-based position in the session. */
  order: number;
  /** Sets of this exercise's previous session, once loaded. */
  previous: PreviousSet[] | undefined;
}

/**
 * One exercise (docs/UI_SPEC.md 4.2.2): name, 「上次 100 kg × 5 × 3」 and 「⋯」,
 * the set table, and 「加一组」. The corner badge turns into an `ok` tick
 * once every set is done.
 *
 * @param props - Exercise draft, its history and handlers
 * @returns Exercise card
 */
export function TrainingSessionExerciseCard(
  props: TrainingSessionExerciseCardProps,
) {
  const { theme } = useTheme();
  const { colors } = theme;
  const { draftExercise } = props;
  const isDone = getExerciseProgress(draftExercise).isDone;
  const previous = props.previous ?? [];
  const summary = formatPreviousSummary(previous);
  const isMatched = draftExercise.matchStatus === "matched";
  const isBodyweight = draftExercise.loadType === "bodyweight";

  return (
    <div id={`training-session-exercise-${draftExercise.id}`}>
      <Card>
        <div style={{ alignItems: "center", display: "flex", gap: 12 }}>
          <span
            aria-label={isDone ? "已做完" : `第 ${props.order} 个动作`}
            role="img"
            style={{
              alignItems: "center",
              backgroundColor: isDone ? colors.ok : colors.sunk,
              borderRadius: theme.radius.full,
              color: isDone ? colors.onOk : colors.ink2,
              display: "inline-flex",
              flex: "0 0 28px",
              height: 28,
              justifyContent: "center",
              ...TYPE.small,
              fontWeight: 600,
              transition: `background-color ${MOTION.quickMs}ms ${MOTION.standard}`,
            }}
          >
            {isDone ? <Icon name="check" size={16} /> : props.order}
          </span>

          <div style={{ display: "grid", flex: "1 1 auto", minWidth: 0 }}>
            <strong
              style={{
                color: colors.ink,
                ...TYPE.heading,
                overflowWrap: "anywhere",
              }}
            >
              {draftExercise.name}
            </strong>
            {summary ? (
              <span style={{ color: colors.ink3, ...TYPE.caption }}>
                上次 {summary}
              </span>
            ) : null}
          </div>

          {!isMatched ? <Pill tone="warning">需要确认</Pill> : null}

          <button
            aria-label={`${draftExercise.name}的操作`}
            onClick={props.onOpenMenu}
            style={{
              alignItems: "center",
              background: "transparent",
              border: "none",
              borderRadius: theme.radius.control,
              color: colors.ink2,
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
        </div>

        {!isMatched ? (
          <div
            style={{
              backgroundColor: colors.sunSoft,
              borderRadius: theme.radius.control,
              color: colors.onSunSoft,
              display: "grid",
              gap: 8,
              marginTop: 12,
              padding: 12,
              ...TYPE.caption,
            }}
          >
            <span>
              {draftExercise.matchStatus === "ambiguous"
                ? "这个动作需要先确认是哪一个。"
                : "没认出这个动作，从「⋯」里换成动作库里的动作，或删掉它。"}
            </span>
            {draftExercise.inputName ? (
              <span>原话：{draftExercise.inputName}</span>
            ) : null}
            {draftExercise.candidateExercises.length > 0 ? (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {draftExercise.candidateExercises.map((candidate) => (
                  <Button
                    key={candidate.exerciseId}
                    onClick={() =>
                      props.onResolveCandidate(candidate.exerciseId)
                    }
                    type="button"
                    variant="secondary"
                  >
                    {candidate.exerciseName}
                  </Button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {draftExercise.sets.length > 0 ? (
          <div
            aria-hidden="true"
            style={{
              color: colors.ink3,
              display: "grid",
              gap: 8,
              gridTemplateColumns: SET_ROW_COLUMNS,
              marginTop: 12,
              paddingBottom: 4,
              textAlign: "center",
              ...TYPE.small,
            }}
          >
            <span>组</span>
            <span style={{ textAlign: "left" }}>上次</span>
            <span>{isBodyweight ? "+kg" : "kg"}</span>
            <span>次</span>
            <span>✓</span>
          </div>
        ) : null}

        <div>
          {draftExercise.sets.map((setDraft, index) => {
            const match = matchPreviousSet(previous, draftExercise.sets, index);

            return (
              <TrainingSessionReveal key={setDraft.id} spacing={4}>
                <TrainingSessionSetRow
                  canComplete={isDraftSetValid(setDraft, draftExercise)}
                  canDelete={draftExercise.sets.length > 1}
                  delta={getSetDelta(setDraft, match)}
                  editingField={
                    props.editing?.setId === setDraft.id
                      ? props.editing.field
                      : null
                  }
                  index={index}
                  isBodyweight={isBodyweight}
                  onDelete={() => props.onDeleteSet(setDraft.id)}
                  onEditField={(field) => props.onEditField(setDraft.id, field)}
                  onOpenMenu={() => props.onOpenSetMenu(setDraft.id)}
                  onToggleCompleted={() =>
                    props.onToggleSetCompleted(setDraft.id)
                  }
                  previous={match}
                  setDraft={setDraft}
                />
              </TrainingSessionReveal>
            );
          })}
        </div>

        <Button
          onClick={props.onAddSet}
          style={{ marginTop: 4, paddingLeft: 0 }}
          type="button"
          variant="text"
        >
          <Icon name="plus" size={18} />
          加一组
        </Button>
      </Card>
    </div>
  );
}
