import { useState } from "react";

import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { MOTION } from "../../components/motion";
import { Pill } from "../../components/Pill";
import { useTheme } from "../../theme/ThemeContext";
import { NUMERIC, TYPE } from "../../theme/tokens";
import {
  deletePlanExercise,
  getEditablePlanSessions,
  replacePlanExercise,
  updatePlanExercise,
  type EditableExercisePatch,
} from "./assistant-plan-editor";
import type {
  AssistantPlanDraft,
  AssistantPlanStrategy,
  AssistantPlannedExercise,
} from "./assistant-types";

export interface AssistantPlanCardProps {
  plan: AssistantPlanDraft;
  onAccept?: ((plan: AssistantPlanDraft) => void) | undefined;
  isAccepting?: boolean | undefined;
  isAccepted?: boolean | undefined;
  /** Opens 今天, where the accepted plan now lives. */
  onViewPlan?: (() => void) | undefined;
}

const STRATEGY_LABEL: Record<AssistantPlanStrategy, string> = {
  consolidate: "巩固 · 控制疲劳",
  add_frequency: "可小幅加量",
  maintain: "维持基线",
};

const REST_OPTIONS = [60, 75, 90, 120, 150, 180] as const;

type ThemeValue = ReturnType<typeof useTheme>["theme"];

/**
 * The weekly plan draft under an answer (docs/UI_SPEC.md 4.6.3).
 *
 * It reads as a plain card. 「调整」 turns every exercise into an editor (sets,
 * rep range, rest, swap, delete); 「设为本周计划」 sends whatever the card shows
 * now, edits included.
 *
 * @param props - The draft and the accept state
 * @returns Plan card, or null once every exercise is deleted
 */
export function AssistantPlanCard(props: AssistantPlanCardProps) {
  const { theme } = useTheme();
  const [editedPlan, setEditedPlan] = useState(props.plan);
  const [isEditing, setIsEditing] = useState(false);
  const sessions = getEditablePlanSessions(editedPlan);
  const isLocked = Boolean(props.isAccepting || props.isAccepted);
  const showSessionTitles = sessions.length > 1;

  if (editedPlan.exercises.length === 0) {
    return null;
  }

  return (
    <Card>
      <div style={{ display: "grid", gap: 16 }}>
        <div
          style={{
            alignItems: "flex-start",
            display: "flex",
            gap: 8,
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "grid", gap: 8, justifyItems: "start" }}>
            <h3
              style={{ color: theme.colors.ink, ...TYPE.conclusion, margin: 0 }}
            >
              下周 {editedPlan.exercises.length} 个动作
            </h3>
            <Pill tone="accent">{STRATEGY_LABEL[editedPlan.strategy]}</Pill>
          </div>
          {props.isAccepted ? null : (
            <Button
              disabled={isLocked}
              onClick={() => setIsEditing((current) => !current)}
              style={{ marginRight: -12, marginTop: -8 }}
              variant="text"
            >
              {isEditing ? "完成调整" : "调整"}
            </Button>
          )}
        </div>

        {sessions.map((session) => (
          <section
            key={session.sessionIndex}
            style={{ display: "grid", gap: 12 }}
          >
            {showSessionTitles ? (
              <span style={{ color: theme.colors.ink3, ...TYPE.caption }}>
                {session.title} · 约 {session.estimatedDurationMinutes} 分钟
              </span>
            ) : null}
            {session.exercises.map((exercise, exerciseIndex) => (
              <PlanExerciseRow
                exercise={exercise}
                isEditing={isEditing && !isLocked}
                key={`${session.sessionIndex}-${exercise.exerciseName}-${exerciseIndex}`}
                onDelete={() =>
                  setEditedPlan((current) =>
                    deletePlanExercise(
                      current,
                      session.sessionIndex,
                      exerciseIndex,
                    ),
                  )
                }
                onReplace={(alternativeIndex) => {
                  const alternative = exercise.alternatives?.[alternativeIndex];
                  if (alternative) {
                    setEditedPlan((current) =>
                      replacePlanExercise(
                        current,
                        session.sessionIndex,
                        exerciseIndex,
                        alternative,
                      ),
                    );
                  }
                }}
                onUpdate={(patch) =>
                  setEditedPlan((current) =>
                    updatePlanExercise(
                      current,
                      session.sessionIndex,
                      exerciseIndex,
                      patch,
                    ),
                  )
                }
              />
            ))}
          </section>
        ))}

        {editedPlan.notes.length > 0 ? (
          <ul
            style={{
              color: theme.colors.ink2,
              display: "grid",
              gap: 4,
              ...TYPE.caption,
              margin: 0,
              paddingLeft: 18,
            }}
          >
            {editedPlan.notes.map((note, index) => (
              <li key={index}>{note}</li>
            ))}
          </ul>
        ) : null}

        {props.onAccept ? (
          <Button
            disabled={isLocked}
            onClick={() => {
              setIsEditing(false);
              props.onAccept?.(editedPlan);
            }}
            size="lg"
            style={
              props.isAccepted
                ? {
                    backgroundColor: theme.colors.sunk,
                    color: theme.colors.ink2,
                    opacity: 1,
                  }
                : undefined
            }
            variant="primary"
          >
            {props.isAccepted
              ? "已设为本周计划"
              : props.isAccepting
                ? "设置中…"
                : "设为本周计划"}
          </Button>
        ) : null}
        {props.isAccepted && props.onViewPlan ? (
          <Button onClick={props.onViewPlan} variant="text">
            在今天页查看
          </Button>
        ) : null}
      </div>
    </Card>
  );
}

function PlanExerciseRow(props: {
  exercise: AssistantPlannedExercise;
  isEditing: boolean;
  onDelete: () => void;
  onReplace: (alternativeIndex: number) => void;
  onUpdate: (patch: EditableExercisePatch) => void;
}) {
  const { theme } = useTheme();
  const { exercise } = props;
  const alternatives = exercise.alternatives ?? [];

  return (
    <article
      aria-label={exercise.exerciseName}
      style={{
        borderTop: `1px solid ${theme.colors.line}`,
        display: "grid",
        gap: 4,
        paddingTop: 12,
      }}
    >
      <div
        style={{
          alignItems: "baseline",
          display: "flex",
          gap: 8,
          justifyContent: "space-between",
        }}
      >
        <strong
          style={{ color: theme.colors.ink, ...TYPE.row, fontWeight: 600 }}
        >
          {exercise.exerciseName}
        </strong>
        {exercise.targetWeightKg !== null ? (
          <span style={{ color: theme.colors.ink, ...TYPE.body, ...NUMERIC }}>
            目标 {exercise.targetWeightKg}
            <span style={{ color: theme.colors.ink3, ...TYPE.caption }}>
              {" "}
              kg
            </span>
          </span>
        ) : (
          <span style={{ color: theme.colors.ink3, ...TYPE.caption }}>
            沿用上次重量
          </span>
        )}
      </div>
      <span style={{ color: theme.colors.ink2, ...TYPE.body, ...NUMERIC }}>
        {exercise.sets} 组 × {exercise.repMin}~{exercise.repMax} 次
      </span>
      {exercise.basis ? (
        <span style={{ color: theme.colors.ink3, ...TYPE.caption }}>
          {exercise.basis}
        </span>
      ) : null}

      {props.isEditing ? (
        <div
          style={{
            animation: `fmViewIn ${MOTION.quickMs}ms ${MOTION.standard} both`,
            display: "grid",
            gap: 8,
            marginTop: 8,
          }}
        >
          <div
            style={{
              display: "grid",
              gap: 8,
              gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
            }}
          >
            <NumberField
              label="组数"
              max={8}
              min={1}
              name={exercise.exerciseName}
              onChange={(sets) => props.onUpdate({ sets })}
              value={exercise.sets}
            />
            <NumberField
              label="最少次数"
              max={Math.min(30, exercise.repMax)}
              min={1}
              name={exercise.exerciseName}
              onChange={(repMin) => props.onUpdate({ repMin })}
              value={exercise.repMin}
            />
            <NumberField
              label="最多次数"
              max={30}
              min={Math.max(1, exercise.repMin)}
              name={exercise.exerciseName}
              onChange={(repMax) => props.onUpdate({ repMax })}
              value={exercise.repMax}
            />
          </div>
          <label style={fieldLabelStyle(theme)}>
            组间休息
            <select
              aria-label={`${exercise.exerciseName} 组间休息`}
              onChange={(event) =>
                props.onUpdate({ restSeconds: Number(event.target.value) })
              }
              style={controlStyle(theme)}
              value={exercise.restSeconds ?? 90}
            >
              {REST_OPTIONS.map((seconds) => (
                <option key={seconds} value={seconds}>
                  {seconds} 秒
                </option>
              ))}
            </select>
          </label>
          {alternatives.length > 0 ? (
            <label style={fieldLabelStyle(theme)}>
              换动作
              <select
                aria-label={`${exercise.exerciseName} 换动作`}
                defaultValue=""
                onChange={(event) => {
                  if (event.target.value !== "") {
                    props.onReplace(Number(event.target.value));
                  }
                }}
                style={controlStyle(theme)}
              >
                <option value="">换成同类动作</option>
                {alternatives.map((alternative, index) => (
                  <option key={alternative.exerciseId} value={index}>
                    {alternative.exerciseName}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <Button
            onClick={props.onDelete}
            style={{ justifySelf: "start", marginLeft: -16 }}
            variant="danger"
          >
            删除这个动作
          </Button>
        </div>
      ) : null}
    </article>
  );
}

function NumberField(props: {
  label: string;
  max: number;
  min: number;
  name: string;
  onChange: (value: number) => void;
  value: number;
}) {
  const { theme } = useTheme();

  return (
    <label style={fieldLabelStyle(theme)}>
      {props.label}
      <input
        aria-label={`${props.name} ${props.label}`}
        inputMode="numeric"
        max={props.max}
        min={props.min}
        onChange={(event) => {
          const value = Number(event.target.value);
          if (
            Number.isInteger(value) &&
            value >= props.min &&
            value <= props.max
          ) {
            props.onChange(value);
          }
        }}
        style={{ ...controlStyle(theme), ...NUMERIC }}
        type="number"
        value={props.value}
      />
    </label>
  );
}

function fieldLabelStyle(theme: ThemeValue): React.CSSProperties {
  return {
    color: theme.colors.ink3,
    display: "grid",
    gap: 4,
    ...TYPE.caption,
  };
}

function controlStyle(theme: ThemeValue): React.CSSProperties {
  return {
    backgroundColor: theme.colors.card,
    border: `1px solid ${theme.colors.lineStrong}`,
    borderRadius: theme.radius.control,
    color: theme.colors.ink,
    ...TYPE.row,
    minHeight: 44,
    minWidth: 0,
    padding: "0 10px",
    width: "100%",
  };
}
