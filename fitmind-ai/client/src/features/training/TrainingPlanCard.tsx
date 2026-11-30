import { useState } from "react";

import { ActionSheet } from "../../components/ActionSheet";
import { Button } from "../../components/Button";
import { ListGroup, ListRow } from "../../components/ListGroup";
import { MOTION } from "../../components/motion";
import { Pill } from "../../components/Pill";
import { useToast } from "../../components/ToastProvider";
import { useTheme } from "../../theme/ThemeContext";
import { NUMERIC, TYPE, type SemanticTone } from "../../theme/tokens";
import {
  classifyPlanLifecycle,
  getLocalPlanToday,
} from "../assistant/assistant-plan-lifecycle";
import type {
  PlanAdherenceExercise,
  PlanAdherenceStatus,
} from "../assistant/planned-workout-api";
import type { UseCurrentPlanResult } from "../assistant/use-current-plan";

export interface TrainingPlanCardProps {
  currentPlan: UseCurrentPlanResult;
  onOpenAssistant: () => void;
}

type CurrentPlan = NonNullable<UseCurrentPlanResult["plan"]>;
type CurrentPlanSnapshot = CurrentPlan["plan"];
type ThemeValue = ReturnType<typeof useTheme>["theme"];

const STATUS_LABEL: Record<PlanAdherenceStatus, string> = {
  done: "已完成",
  partial: "部分",
  missed: "未练",
};

const STATUS_TONE: Record<PlanAdherenceStatus, SemanticTone> = {
  done: "success",
  partial: "warning",
  missed: "neutral",
};

/**
 * The plan section inside the 本周 card of 今天 (docs/UI_SPEC.md 4.1), the one
 * place the weekly plan is shown, expanded, archived and abandoned.
 *
 * A plan past its end date reads as 计划回顾 and offers 归档. Loading, a failed
 * read and having no plan each say so, so none of them passes for another. A
 * failed read is said in plain words with a retry; only a failed change shows
 * the server's status and message (UI_SPEC 4.6.4). 放弃计划 asks first, every
 * action is held while one is under way, and the one under way says so.
 *
 * @param props - Current plan state and a callback to switch to the coach
 * @returns The plan section, or null before the plan is first requested
 */
export function TrainingPlanCard(props: TrainingPlanCardProps) {
  const { theme } = useTheme();
  const { showToast } = useToast();
  const [isExpanded, setIsExpanded] = useState(false);
  const [isConfirmingAbandon, setIsConfirmingAbandon] = useState(false);
  const {
    plan,
    status,
    isMutating,
    pendingMutation,
    actionError,
    abandon,
    archive,
    refresh,
  } = props.currentPlan;

  if (!plan && status === "loading") {
    return <p style={captionStyle(theme)}>正在加载本周计划…</p>;
  }

  if (!plan && status === "error") {
    return (
      <div style={sectionStyle}>
        <p style={{ ...captionStyle(theme), color: theme.colors.danger }}>
          本周计划没加载出来。你的训练记录都还在，再试一次就好。
        </p>
        <div style={actionRowStyle}>
          <Button onClick={() => void refresh()} variant="text">
            重试加载本周计划
          </Button>
        </div>
      </div>
    );
  }

  if (!plan) {
    return status === "ready" ? (
      <div style={sectionStyle}>
        <p style={captionStyle(theme)}>还没有本周计划。</p>
        <div style={actionRowStyle}>
          <Button onClick={props.onOpenAssistant} variant="text">
            让教练排一个
          </Button>
        </div>
      </div>
    ) : null;
  }

  const isExpired =
    classifyPlanLifecycle({
      endDate: plan.endDate,
      today: getLocalPlanToday(),
    }) === "expired";
  const adherence = plan.adherence;
  const setPercent = Math.round((adherence?.set_adherence_ratio ?? 0) * 100);
  const periodLine = `${formatPlanDate(plan.startDate)} ~ ${formatPlanDate(plan.endDate)}`;

  async function confirmAbandon(): Promise<void> {
    const didAbandon = await abandon();
    setIsConfirmingAbandon(false);
    showToast(
      didAbandon
        ? // Window-free: this also serves an expired plan, which 本周 would
          // misdescribe.
          "计划已放弃"
        : "放弃计划失败，请查看卡片中的错误信息。",
    );
  }

  return (
    <div style={sectionStyle}>
      {isExpired ? (
        <div style={{ display: "grid", gap: 4 }}>
          <div style={titleRowStyle}>
            <h3 style={{ color: theme.colors.ink, ...TYPE.heading, margin: 0 }}>
              计划回顾
            </h3>
            <Pill tone="warning">已过期</Pill>
          </div>
          <span style={{ ...captionStyle(theme), ...NUMERIC }}>
            {periodLine} · 已练 {adherence?.trained_exercise_count ?? 0}/
            {adherence?.planned_exercise_count ?? 0} 个动作 · 组数完成{" "}
            {setPercent}%
          </span>
        </div>
      ) : null}

      <div style={actionRowStyle}>
        <Button
          disabled={isMutating}
          onClick={() => setIsExpanded((currentValue) => !currentValue)}
          variant="text"
        >
          {isExpired
            ? isExpanded
              ? "收起计划"
              : "展开查看计划"
            : isExpanded
              ? "收起本周计划"
              : "展开查看本周计划"}
        </Button>
        {isExpired ? (
          <Button
            disabled={isMutating}
            onClick={() => {
              void archive().then((didArchive) => {
                showToast(
                  didArchive
                    ? "计划已归档"
                    : "归档失败，请查看卡片中的错误信息。",
                );
              });
            }}
            variant="secondary"
          >
            {pendingMutation === "archive" ? "归档中…" : "归档"}
          </Button>
        ) : (
          <Button onClick={props.onOpenAssistant} variant="text">
            和教练聊聊今天的安排
          </Button>
        )}
        <Button
          disabled={isMutating}
          onClick={() => setIsConfirmingAbandon(true)}
          variant="danger"
        >
          放弃计划
        </Button>
      </div>

      {isExpanded ? (
        <div
          style={{
            animation: `fmViewIn ${MOTION.quickMs}ms ${MOTION.standard} both`,
            display: "grid",
            gap: 12,
          }}
        >
          {isExpired ? null : (
            <span style={{ ...captionStyle(theme), ...NUMERIC }}>
              {periodLine} · 组数完成 {setPercent}%
            </span>
          )}
          <PlanDetails
            adherence={adherence?.exercises ?? []}
            plan={plan.plan}
          />
          {adherence && adherence.extra_exercise_count > 0 ? (
            <span style={captionStyle(theme)}>
              另有 {adherence.extra_exercise_count} 个计划外动作也练了。
            </span>
          ) : null}
        </div>
      ) : null}

      {actionError ? (
        <p style={{ ...captionStyle(theme), color: theme.colors.danger }}>
          {actionError}
        </p>
      ) : status === "error" ? (
        // A refresh on its own (after a workout was saved) failed: the plan
        // above is the last one loaded. A change whose confirming refresh
        // failed already says why in its own message.
        <div style={{ display: "grid", gap: 4 }}>
          <p style={{ ...captionStyle(theme), color: theme.colors.danger }}>
            计划的最新进度没加载出来。你的训练记录都还在，再试一次就好。
          </p>
          <div style={actionRowStyle}>
            <Button
              disabled={isMutating}
              onClick={() => void refresh()}
              variant="text"
            >
              再试一次
            </Button>
          </div>
        </div>
      ) : null}

      <ActionSheet
        description="放弃后今天页不再按它安排，已经练的记录都还在。"
        onClose={() => {
          if (!isMutating) {
            setIsConfirmingAbandon(false);
          }
        }}
        open={isConfirmingAbandon}
        title="放弃这份计划？"
        tone="danger"
      >
        <div style={{ display: "grid", gap: 8 }}>
          <Button
            disabled={isMutating}
            onClick={() => void confirmAbandon()}
            size="lg"
            style={{
              backgroundColor: theme.colors.danger,
              color: theme.colors.onPrimary,
            }}
            variant="danger"
          >
            {pendingMutation === "abandon" ? "放弃中…" : "放弃计划"}
          </Button>
          <Button
            disabled={isMutating}
            onClick={() => setIsConfirmingAbandon(false)}
            variant="secondary"
          >
            取消
          </Button>
        </div>
      </ActionSheet>
    </div>
  );
}

function PlanDetails(props: {
  adherence: PlanAdherenceExercise[];
  plan: CurrentPlanSnapshot;
}) {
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
            <PlanExerciseList
              adherence={props.adherence}
              exercises={session.exercises}
            />
          </section>
        ))}
      </div>
    );
  }

  return (
    <PlanExerciseList
      adherence={props.adherence}
      exercises={props.plan.exercises}
    />
  );
}

/** Each planned exercise with what it asks for and how far the week got. */
function PlanExerciseList(props: {
  adherence: PlanAdherenceExercise[];
  exercises: CurrentPlanSnapshot["exercises"];
}) {
  const { theme } = useTheme();

  return (
    <ListGroup>
      {props.exercises.map((exercise, index) => {
        const progress = props.adherence.find(
          (item) =>
            item.exercise_name.trim().toLowerCase() ===
            exercise.exercise_name.trim().toLowerCase(),
        );

        return (
          <ListRow
            key={`${exercise.exercise_name}-${index}`}
            subtitle={`${exercise.sets} 组 × ${formatRepRange(exercise.rep_min, exercise.rep_max)}${exercise.rest_seconds ? ` · 休息 ${exercise.rest_seconds} 秒` : ""}`}
            title={exercise.exercise_name}
            trailing={
              progress ? (
                <span style={{ alignItems: "center", display: "flex", gap: 8 }}>
                  <Pill tone={STATUS_TONE[progress.status]}>
                    {STATUS_LABEL[progress.status]}
                  </Pill>
                  <span
                    style={{
                      color: theme.colors.ink2,
                      ...TYPE.caption,
                      ...NUMERIC,
                    }}
                  >
                    {progress.performed_sets}/{progress.planned_sets} 组
                  </span>
                </span>
              ) : undefined
            }
          />
        );
      })}
    </ListGroup>
  );
}

/**
 * 11月24日 from the plan's date-only `YYYY-MM-DD`, without going through
 * `Date`, so no time zone can shift it.
 */
function formatPlanDate(dateKey: string): string {
  const [, month, day] = dateKey.split("-");

  return month && day ? `${Number(month)}月${Number(day)}日` : dateKey;
}

function formatRepRange(min: number, max: number): string {
  return min === max ? `${min} 次` : `${min}-${max} 次`;
}

const sectionStyle: React.CSSProperties = {
  display: "grid",
  gap: 8,
  marginTop: 8,
};

const titleRowStyle: React.CSSProperties = {
  alignItems: "center",
  display: "flex",
  flexWrap: "wrap",
  gap: 8,
};

const actionRowStyle: React.CSSProperties = {
  alignItems: "center",
  display: "flex",
  flexWrap: "wrap",
  gap: 4,
  marginLeft: -16,
};

function captionStyle(theme: ThemeValue): React.CSSProperties {
  return { color: theme.colors.ink3, ...TYPE.caption, margin: 0 };
}
