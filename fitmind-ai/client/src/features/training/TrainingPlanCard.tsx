import { useState } from "react";

import { Button } from "../../components/Button";
import { ListGroup, ListRow } from "../../components/ListGroup";
import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";
import type { UseCurrentPlanResult } from "../assistant/use-current-plan";

export interface TrainingPlanCardProps {
  currentPlan: UseCurrentPlanResult;
  onOpenAssistant: () => void;
}

type CurrentPlanSnapshot = NonNullable<UseCurrentPlanResult["plan"]>["plan"];

/**
 * Plan section inside the 本周 card of 今天 (docs/UI_SPEC.md 4.1, 4.6.4): an
 * in-place expander for the whole plan, a shortcut into the coach and the
 * abandon action. Renders nothing until a plan exists.
 *
 * @param props - Current plan state and a callback to switch to the coach
 * @returns The plan section, or null when there is no plan
 */
export function TrainingPlanCard(props: TrainingPlanCardProps) {
  const { theme } = useTheme();
  const [isExpanded, setIsExpanded] = useState(false);
  const { plan, isMutating, actionError, abandon } = props.currentPlan;

  if (!plan) {
    return null;
  }

  return (
    <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 0 }}>
        <Button
          onClick={() => setIsExpanded((currentValue) => !currentValue)}
          variant="text"
        >
          {isExpanded ? "收起本周计划" : "展开查看本周计划"}
        </Button>
        <Button onClick={props.onOpenAssistant} variant="text">
          和教练聊聊今天的安排
        </Button>
        <Button
          disabled={isMutating}
          onClick={() => void abandon()}
          variant="danger"
        >
          放弃计划
        </Button>
      </div>

      {isExpanded ? <PlanDetails plan={plan.plan} /> : null}

      {actionError ? (
        <p style={{ color: theme.colors.danger, margin: 0, ...TYPE.caption }}>
          {actionError}
        </p>
      ) : null}
    </div>
  );
}

function PlanDetails(props: { plan: CurrentPlanSnapshot }) {
  const { theme } = useTheme();
  const sessions = props.plan.sessions;

  if (sessions && sessions.length > 0) {
    return (
      <div style={{ display: "grid", gap: 12 }}>
        {sessions.map((session) => (
          <section
            key={session.session_index}
            style={{ display: "grid", gap: 8 }}
          >
            <div
              style={{
                alignItems: "baseline",
                display: "flex",
                justifyContent: "space-between",
              }}
            >
              <strong style={{ color: theme.colors.ink, ...TYPE.heading }}>
                {session.title}
              </strong>
              <span style={{ color: theme.colors.ink3, ...TYPE.caption }}>
                约 {session.estimated_duration_minutes} 分钟
              </span>
            </div>
            <PlanExerciseList exercises={session.exercises} />
          </section>
        ))}
      </div>
    );
  }

  return <PlanExerciseList exercises={props.plan.exercises} />;
}

function PlanExerciseList(props: {
  exercises: CurrentPlanSnapshot["exercises"];
}) {
  return (
    <ListGroup>
      {props.exercises.map((exercise) => (
        <ListRow
          key={exercise.exercise_name}
          subtitle={`${exercise.sets} 组 × ${formatRepRange(exercise.rep_min, exercise.rep_max)}${exercise.rest_seconds ? ` · 休息 ${exercise.rest_seconds} 秒` : ""}`}
          title={exercise.exercise_name}
        />
      ))}
    </ListGroup>
  );
}

function formatRepRange(min: number, max: number): string {
  return min === max ? `${min} 次` : `${min}-${max} 次`;
}
