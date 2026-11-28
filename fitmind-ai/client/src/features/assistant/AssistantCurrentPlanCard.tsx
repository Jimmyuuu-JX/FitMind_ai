import { useState } from "react";

import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { Icon } from "../../components/Icon";
import { MOTION } from "../../components/motion";
import { Pill } from "../../components/Pill";
import { Skeleton } from "../../components/Skeleton";
import { useToast } from "../../components/ToastProvider";
import { useTheme } from "../../theme/ThemeContext";
import { NUMERIC, TYPE, type SemanticTone } from "../../theme/tokens";
import type {
  PlanAdherence,
  PlanAdherenceExercise,
  PlanAdherenceStatus,
} from "./planned-workout-api";
import {
  classifyPlanLifecycle,
  getLocalPlanToday,
} from "./assistant-plan-lifecycle";
import type { CurrentPlanStatus } from "./use-current-plan";
import type { PlannedWorkoutWithAdherence } from "./planned-workout-api";

export interface AssistantCurrentPlanCardProps {
  plan: PlannedWorkoutWithAdherence | null;
  status: CurrentPlanStatus;
  isMutating: boolean;
  actionError: string | null;
  /** During a conversation the card folds into one tappable line. */
  isCompact?: boolean | undefined;
  onAbandon: () => Promise<boolean>;
  onArchive: () => Promise<boolean>;
  onRefresh: () => Promise<boolean>;
}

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

type ThemeValue = ReturnType<typeof useTheme>["theme"];

/**
 * The weekly plan card at the top of the coach page (docs/UI_SPEC.md 4.6.4):
 * the active plan and how much of it the real workouts have covered.
 *
 * During a conversation it folds into one line, 「本周计划 · 已练 3/5」, that
 * opens the full card in place; tapping the card's title line folds it again.
 *
 * @param props - The current plan, load status, and archive/abandon actions
 * @returns The plan card (with loading / empty / error states)
 */
export function AssistantCurrentPlanCard(props: AssistantCurrentPlanCardProps) {
  const { theme } = useTheme();
  const { showToast } = useToast();
  const { plan, status } = props;
  const [isExpanded, setIsExpanded] = useState(false);
  const [isUnfolded, setIsUnfolded] = useState(false);
  const isLoadingOnly = status === "loading" && !plan;
  const isErrorOnly = status === "error" && !plan;
  const adherence: PlanAdherence = plan?.adherence ?? EMPTY_PLAN_ADHERENCE;
  const isExpired =
    plan !== null &&
    classifyPlanLifecycle({
      endDate: plan.endDate,
      today: getLocalPlanToday(),
    }) === "expired";
  const title = isExpired ? "计划回顾" : "本周计划";

  if (props.isCompact && !isUnfolded) {
    return (
      <button
        aria-expanded={false}
        onClick={() => setIsUnfolded(true)}
        style={foldedRowStyle(theme)}
        type="button"
      >
        <span style={{ ...TYPE.body, fontWeight: 600 }}>
          {title}
          <span
            style={{
              color: isErrorOnly ? theme.colors.danger : theme.colors.ink3,
              fontWeight: 400,
              ...NUMERIC,
            }}
          >
            {isLoadingOnly
              ? " · 加载中…"
              : isErrorOnly
                ? " · 没加载出来"
                : plan
                  ? ` · 已练 ${adherence.trained_exercise_count}/${adherence.planned_exercise_count}`
                  : " · 还没有"}
          </span>
        </span>
        <span style={{ color: theme.colors.ink4, display: "inline-flex" }}>
          <Icon name="chevron-down" size={16} />
        </span>
      </button>
    );
  }

  /** The card's title line; in a conversation it also folds the card. */
  function renderTitleRow(children: React.ReactNode): React.ReactNode {
    if (!props.isCompact) {
      return <div style={headerRowStyle}>{children}</div>;
    }

    return (
      <button
        aria-expanded
        aria-label={`收起${title}`}
        disabled={props.isMutating}
        onClick={() => setIsUnfolded(false)}
        style={{
          ...headerRowStyle,
          background: "transparent",
          border: "none",
          color: "inherit",
          cursor: props.isMutating ? "default" : "pointer",
          margin: "-8px -16px 0",
          minHeight: 44,
          padding: "8px 16px 0",
          textAlign: "left",
          width: "calc(100% + 32px)",
        }}
        type="button"
      >
        {children}
        <span
          style={{
            color: theme.colors.ink4,
            display: "inline-flex",
            transform: "rotate(180deg)",
          }}
        >
          <Icon name="chevron-down" size={16} />
        </span>
      </button>
    );
  }

  if (isLoadingOnly) {
    return (
      <div style={unfoldStyle(props.isCompact)}>
        <Card>
          <div style={bodyStyle}>
            {props.isCompact
              ? renderTitleRow(<h3 style={titleStyle(theme)}>{title}</h3>)
              : null}
            <p style={captionStyle(theme)}>正在加载本周计划…</p>
            <Skeleton height={20} width="60%" />
            <Skeleton height={14} />
          </div>
        </Card>
      </div>
    );
  }

  if (isErrorOnly) {
    return (
      <div style={unfoldStyle(props.isCompact)}>
        <Card>
          <div style={bodyStyle}>
            {props.isCompact
              ? renderTitleRow(<h3 style={titleStyle(theme)}>{title}</h3>)
              : null}
            <p style={{ ...captionStyle(theme), color: theme.colors.danger }}>
              {props.actionError ?? "本周计划没加载出来，你的训练记录都还在。"}
            </p>
            <Button
              onClick={() => void props.onRefresh()}
              style={{ justifySelf: "start", marginLeft: -16 }}
              variant="text"
            >
              重试加载本周计划
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (!plan) {
    return (
      <div style={unfoldStyle(props.isCompact)}>
        <Card>
          <div style={bodyStyle}>
            {renderTitleRow(<h3 style={titleStyle(theme)}>本周计划</h3>)}
            <p style={captionStyle(theme)}>
              还没有本周计划。问教练排一个，点草案上的「设为本周计划」就会出现在这里。
            </p>
          </div>
        </Card>
      </div>
    );
  }

  const setAdherencePct = Math.round(adherence.set_adherence_ratio * 100);

  return (
    <div style={unfoldStyle(props.isCompact)}>
      <Card>
        <div style={bodyStyle}>
          {renderTitleRow(
            <div style={titleRowStyle}>
              <h3 style={titleStyle(theme)}>{title}</h3>
              {isExpired ? <Pill tone="warning">已过期</Pill> : null}
            </div>,
          )}

          <span style={{ ...captionStyle(theme), ...NUMERIC }}>
            {formatPlanDate(plan.startDate)} ~ {formatPlanDate(plan.endDate)} ·
            已练 {adherence.trained_exercise_count}/
            {adherence.planned_exercise_count} 个动作 · 组数完成{" "}
            {setAdherencePct}%
          </span>

          <div
            aria-hidden="true"
            style={{
              backgroundColor: theme.colors.sunk,
              borderRadius: theme.radius.full,
              height: 6,
              overflow: "hidden",
            }}
          >
            <div
              style={{
                backgroundColor: theme.colors.primary,
                height: "100%",
                transform: `scaleX(${Math.min(100, Math.max(0, setAdherencePct)) / 100})`,
                transformOrigin: "left center",
                transition: `transform ${MOTION.quickMs}ms ${MOTION.standard}`,
              }}
            />
          </div>

          {isExpanded ? (
            <div
              style={{
                animation: `fmViewIn ${MOTION.quickMs}ms ${MOTION.standard} both`,
                display: "grid",
                gap: 12,
              }}
            >
              {plan.plan.sessions && plan.plan.sessions.length > 0 ? (
                plan.plan.sessions.map((session) => (
                  <section key={session.session_index} style={listStyle}>
                    <span style={captionStyle(theme)}>
                      {session.title} · 约 {session.estimated_duration_minutes}{" "}
                      分钟
                    </span>
                    {session.exercises.map((plannedExercise, index) => {
                      const exerciseAdherence = adherence.exercises.find(
                        (item) =>
                          item.exercise_name.trim().toLowerCase() ===
                          plannedExercise.exercise_name.trim().toLowerCase(),
                      );
                      return exerciseAdherence ? (
                        <PlanAdherenceRow
                          exercise={exerciseAdherence}
                          key={`${plannedExercise.exercise_name}-${index}`}
                        />
                      ) : null;
                    })}
                  </section>
                ))
              ) : (
                <div style={listStyle}>
                  {adherence.exercises.map((exercise, index) => (
                    <PlanAdherenceRow
                      exercise={exercise}
                      key={`${exercise.exercise_name}-${index}`}
                    />
                  ))}
                </div>
              )}
              {adherence.extra_exercise_count > 0 ? (
                <span style={captionStyle(theme)}>
                  另有 {adherence.extra_exercise_count} 个计划外动作也练了。
                </span>
              ) : null}
            </div>
          ) : null}

          {props.actionError ? (
            <p style={{ ...captionStyle(theme), color: theme.colors.danger }}>
              {props.actionError}
            </p>
          ) : null}

          <div style={actionRowStyle}>
            {isExpired ? (
              <Button
                disabled={props.isMutating}
                onClick={() => {
                  void props.onArchive().then((didArchive) => {
                    showToast(
                      didArchive
                        ? "计划已归档"
                        : "归档失败，请查看卡片中的错误信息。",
                    );
                  });
                }}
                variant="secondary"
              >
                归档
              </Button>
            ) : null}
            <Button
              disabled={props.isMutating}
              onClick={() => setIsExpanded((currentValue) => !currentValue)}
              variant="text"
            >
              {isExpanded ? "收起" : "展开"}
            </Button>
            <Button
              disabled={props.isMutating}
              onClick={() => {
                void props.onAbandon().then((didAbandon) => {
                  showToast(
                    didAbandon
                      ? // Deliberately window-free: this button also serves an
                        // expired plan, which 本周 would misdescribe.
                        "计划已放弃"
                      : "放弃计划失败，请查看卡片中的错误信息。",
                  );
                });
              }}
              variant="danger"
            >
              放弃计划
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

const EMPTY_PLAN_ADHERENCE: PlanAdherence = {
  planned_exercise_count: 0,
  trained_exercise_count: 0,
  extra_exercise_count: 0,
  exercise_adherence_ratio: 0,
  set_adherence_ratio: 0,
  exercises: [],
};

/**
 * 11月24日 from the plan's date-only `YYYY-MM-DD`, without going through
 * `Date`, so no time zone can shift it.
 */
function formatPlanDate(dateKey: string): string {
  const [, month, day] = dateKey.split("-");

  return month && day ? `${Number(month)}月${Number(day)}日` : dateKey;
}

function PlanAdherenceRow(props: { exercise: PlanAdherenceExercise }) {
  const { theme } = useTheme();
  const { exercise } = props;

  return (
    <div
      style={{
        alignItems: "center",
        borderTop: `1px solid ${theme.colors.line}`,
        display: "flex",
        gap: 8,
        justifyContent: "space-between",
        minHeight: 44,
      }}
    >
      <span
        style={{
          color: theme.colors.ink,
          ...TYPE.body,
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {exercise.exercise_name}
      </span>
      <span
        style={{
          alignItems: "center",
          display: "flex",
          flex: "0 0 auto",
          gap: 8,
        }}
      >
        <Pill tone={STATUS_TONE[exercise.status]}>
          {STATUS_LABEL[exercise.status]}
        </Pill>
        <span style={{ color: theme.colors.ink2, ...TYPE.caption, ...NUMERIC }}>
          {exercise.performed_sets}/{exercise.planned_sets} 组
        </span>
      </span>
    </div>
  );
}

const bodyStyle: React.CSSProperties = {
  display: "grid",
  gap: 12,
};

const headerRowStyle: React.CSSProperties = {
  alignItems: "center",
  display: "flex",
  gap: 8,
  justifyContent: "space-between",
};

const titleRowStyle: React.CSSProperties = {
  alignItems: "center",
  display: "flex",
  flexWrap: "wrap",
  gap: 8,
  minWidth: 0,
};

const actionRowStyle: React.CSSProperties = {
  alignItems: "center",
  display: "flex",
  flexWrap: "wrap",
  gap: 4,
  marginLeft: -16,
};

const listStyle: React.CSSProperties = {
  display: "grid",
  gap: 4,
};

function titleStyle(theme: ThemeValue): React.CSSProperties {
  return { color: theme.colors.ink, ...TYPE.heading, margin: 0 };
}

function captionStyle(theme: ThemeValue): React.CSSProperties {
  return { color: theme.colors.ink3, ...TYPE.caption, margin: 0 };
}

function foldedRowStyle(theme: ThemeValue): React.CSSProperties {
  return {
    alignItems: "center",
    backgroundColor: theme.colors.card,
    border: `1px solid ${theme.colors.line}`,
    borderRadius: theme.radius.card,
    color: theme.colors.ink,
    cursor: "pointer",
    display: "flex",
    justifyContent: "space-between",
    minHeight: 48,
    padding: "0 16px",
    textAlign: "left",
    width: "100%",
  };
}

function unfoldStyle(isCompact: boolean | undefined): React.CSSProperties {
  return isCompact
    ? { animation: `fmViewIn ${MOTION.quickMs}ms ${MOTION.standard} both` }
    : {};
}
