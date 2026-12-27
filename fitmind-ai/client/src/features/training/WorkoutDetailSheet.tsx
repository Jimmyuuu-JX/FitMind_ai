import { useState } from "react";

import type {
  WorkoutDetailDto,
  WorkoutSummaryDto,
} from "../../../../shared/src/training";

import { ActionSheet } from "../../components/ActionSheet";
import { Button } from "../../components/Button";
import { ErrorState } from "../../components/ErrorState";
import { Icon } from "../../components/Icon";
import { IconButton } from "../../components/IconButton";
import { ListGroup, ListRow } from "../../components/ListGroup";
import { MOTION, usePrefersReducedMotion } from "../../components/motion";
import { Skeleton } from "../../components/Skeleton";
import { SlideUpPage } from "../../components/SlideUpPage";
import { useTheme } from "../../theme/ThemeContext";
import { getWorkoutName, getWorkoutTrainingType } from "./body-part";
import { TRAINING_TYPE_LABELS } from "./today-model";
import { SKELETON_DELAY_MS, useDelayedFlag } from "./use-delayed-flag";
import {
  formatClock,
  formatSetWeight,
  formatWorkoutDuration,
  getWorkoutMinutes,
  groupWorkoutSets,
} from "./workout-detail-model";
import { formatTotalWeight } from "./workout-calendar-model";
import { formatWorkoutRowDate } from "./workout-list-model";

export interface WorkoutDetailSheetProps {
  detail: WorkoutDetailDto | null;
  exerciseNames: Map<string, string>;
  isDeleting: boolean;
  isLoading: boolean;
  /** Whether the detail request of the shown workout failed. */
  loadFailed: boolean;
  onClose: () => void;
  /** Deletes the workout; resolves true when it is gone. */
  onDelete: () => Promise<boolean>;
  onEdit: () => void;
  /** Asks for the shown workout's detail again. */
  onRetry: () => void;
  /** Opens another session from the same day. */
  onSwitchSession?: ((workoutId: string) => void) | undefined;
  open: boolean;
  /** All sessions on this workout's day, earliest first; tabs show when > 1. */
  sessions?: WorkoutSummaryDto[] | undefined;
  /** The list row that was opened; shown while the detail loads. */
  workout: WorkoutSummaryDto | null;
}

/**
 * Read-only page for one past workout, sliding up from the calendar or list.
 *
 * Mirrors the 训记 detail page: session name and body-part tag, a stat row
 * (volume, sets, duration with clock range, date), then each exercise with
 * its sets. Editing is a deliberate second step through 编辑数据, which opens
 * the session editor on top of this page.
 *
 * @param props - Workout, its detail load state, and the page actions
 * @returns Slide-up detail page
 */
export function WorkoutDetailSheet(props: WorkoutDetailSheetProps) {
  const { theme } = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  const { detail, workout } = props;
  const isCurrent =
    detail !== null && workout !== null && detail.id === workout.id;
  const shownDetail = isCurrent ? detail : null;
  // Opening a workout or switching 第 N 次: a detail back within 300ms draws
  // no skeleton.
  const showSkeleton = useDelayedFlag(
    props.open && !shownDetail && !props.loadFailed,
    SKELETON_DELAY_MS,
  );
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const type = workout ? getWorkoutTrainingType(workout) : "other";
  const typeColors = theme.trainingTypes[type];
  const groups = shownDetail
    ? groupWorkoutSets(shownDetail.sets, props.exerciseNames)
    : [];
  const totalVolume = groups.reduce((sum, group) => sum + group.totalVolume, 0);
  const minutes = shownDetail ? getWorkoutMinutes(shownDetail) : null;
  const performedAt = workout ? new Date(workout.performed_at) : null;
  const title = workout
    ? getWorkoutName(workout) ||
      `${TRAINING_TYPE_LABELS[type]} · ${formatWorkoutRowDate(workout.performed_at)}`
    : "训练记录";

  return (
    <SlideUpPage
      ariaLabel={`训练详情：${title}`}
      footer={
        <div style={{ ...footerStyle(theme), gridTemplateColumns: "1fr" }}>
          <Button
            disabled={!shownDetail || props.isDeleting}
            onClick={props.onEdit}
            size="lg"
            type="button"
            variant="secondary"
          >
            编辑
          </Button>
        </div>
      }
      header={
        <div style={topBarStyle(theme)}>
          <button
            aria-label="关闭训练详情"
            onClick={props.onClose}
            style={closeButtonStyle(theme)}
            type="button"
          >
            <Icon name="x" size={20} />
          </button>
          <span aria-hidden="true" style={grabberStyle(theme)} />
          <IconButton
            disabled={!workout || props.isDeleting}
            icon="more"
            label="更多操作"
            onClick={() => setIsMenuOpen(true)}
          />
        </div>
      }
      onClose={props.onClose}
      open={props.open}
      zIndex={900}
    >
      <style>{DETAIL_KEYFRAMES}</style>
      <ActionSheet
        onClose={() => setIsMenuOpen(false)}
        open={isMenuOpen}
        title="这次训练"
      >
        <ListGroup>
          <ListRow
            onClick={() => {
              setIsMenuOpen(false);
              setIsConfirmOpen(true);
            }}
            title="删除这次训练"
            tone="danger"
          />
        </ListGroup>
      </ActionSheet>
      <ActionSheet
        closeOnBackdrop={!props.isDeleting}
        description="删除后找不回来"
        footer={
          <div style={{ display: "grid", gap: 8 }}>
            <Button
              disabled={props.isDeleting}
              onClick={() => {
                void props.onDelete().then(() => setIsConfirmOpen(false));
              }}
              style={{
                backgroundColor: theme.colors.danger,
                color: theme.colors.onPrimary,
              }}
              type="button"
            >
              {props.isDeleting ? "删除中…" : "删除这次训练"}
            </Button>
            <Button
              disabled={props.isDeleting}
              onClick={() => setIsConfirmOpen(false)}
              type="button"
              variant="secondary"
            >
              取消
            </Button>
          </div>
        }
        onClose={() => setIsConfirmOpen(false)}
        open={isConfirmOpen}
        title="删除这次训练？"
        tone="danger"
      >
        {null}
      </ActionSheet>
      <div style={{ display: "grid", gap: 18, padding: "18px 18px 24px" }}>
        <header style={{ display: "grid", gap: 14 }}>
          <div style={titleRowStyle}>
            <h2 style={titleStyle}>{title}</h2>
            {workout ? (
              <span
                style={{
                  background: typeColors.tagBg,
                  borderRadius: theme.radius.full,
                  color: typeColors.tagText,
                  flex: "0 0 auto",
                  fontSize: 13,
                  fontWeight: 600,
                  padding: "4px 12px",
                }}
              >
                {TRAINING_TYPE_LABELS[type]}
              </span>
            ) : null}
          </div>

          {props.sessions && props.sessions.length > 1 ? (
            <div
              aria-label="当天的训练"
              role="tablist"
              style={sessionTabsStyle}
            >
              {props.sessions.map((session, index) => {
                const isActive = session.id === workout?.id;

                return (
                  <button
                    aria-selected={isActive}
                    key={session.id}
                    onClick={() => props.onSwitchSession?.(session.id)}
                    role="tab"
                    style={sessionTabStyle(theme, isActive)}
                    type="button"
                  >
                    第 {index + 1} 次 · {formatClock(session.performed_at)}
                  </button>
                );
              })}
            </div>
          ) : null}

          <div style={statRowStyle}>
            <Stat
              label="总重量"
              value={
                shownDetail ? (formatTotalWeight(totalVolume) ?? "—") : "—"
              }
            />
            <Stat
              label="组数"
              unit="组"
              value={`${shownDetail?.sets.length ?? workout?.sets_count ?? 0}`}
            />
            <Stat
              label="时长"
              note={
                shownDetail?.started_at && shownDetail.ended_at
                  ? `${formatClock(shownDetail.started_at)}–${formatClock(shownDetail.ended_at)}`
                  : undefined
              }
              value={formatWorkoutDuration(minutes) ?? "—"}
            />
            <Stat
              label="日期"
              note={performedAt ? `${performedAt.getFullYear()}` : undefined}
              value={
                performedAt
                  ? `${performedAt.getMonth() + 1}月${performedAt.getDate()}日`
                  : "—"
              }
            />
          </div>
          {typeof workout?.name === "string" && workout.notes?.trim() ? (
            <p
              style={{
                color: theme.colors.ink2,
                fontSize: 15,
                lineHeight: 1.5,
                margin: 0,
                overflowWrap: "anywhere",
                whiteSpace: "pre-wrap",
              }}
            >
              {workout.notes.trim()}
            </p>
          ) : null}
        </header>

        {props.loadFailed ? (
          <ErrorState
            message="训练详情没加载出来。你的训练记录都还在，再试一次就好。"
            onRetry={props.onRetry}
          />
        ) : null}

        {showSkeleton ? <DetailSkeleton /> : null}

        {groups.map((group, groupIndex) => (
          <section
            key={group.exerciseId}
            style={{
              ...groupStyle(theme),
              animation: reducedMotion
                ? undefined
                : `fmDetailIn ${MOTION.enterMs}ms ${MOTION.easeOut} ${Math.min(groupIndex, 8) * 40}ms both`,
            }}
          >
            <span aria-hidden="true" style={thumbStyle(theme, typeColors.dot)}>
              {group.exerciseName.slice(0, 1)}
            </span>
            <div style={{ display: "grid", gap: 10, minWidth: 0 }}>
              <div>
                <h3 style={exerciseNameStyle}>{group.exerciseName}</h3>
                <span style={{ color: theme.colors.ink2, fontSize: 13 }}>
                  {formatTotalWeight(group.totalVolume) ?? "—"}
                </span>
              </div>
              <ol style={setListStyle}>
                {group.sets.map((set) => (
                  <li key={set.id} style={setRowStyle(theme, set.is_warmup)}>
                    <span style={setIndexStyle(theme)}>
                      {set.set_index}
                      {set.is_warmup ? " 热" : ""}
                    </span>
                    <span style={setValueStyle}>
                      {set.weight_kg > 0 || (set.left_weight_kg ?? 0) > 0 ? (
                        <>
                          {formatSetWeight(set)}
                          <small style={unitStyle(theme)}> kg </small>
                          <small style={unitStyle(theme)}>×</small> {set.reps}
                        </>
                      ) : (
                        <>
                          {set.reps}
                          <small style={unitStyle(theme)}> 次</small>
                        </>
                      )}
                    </span>
                    {set.rpe !== null ? (
                      <span style={effortStyle(theme, set.rpe)}>
                        强度 {set.rpe}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ol>
            </div>
          </section>
        ))}
      </div>
    </SlideUpPage>
  );
}

const DETAIL_KEYFRAMES = `@keyframes fmDetailIn {
  from { opacity: 0; transform: translateY(10px); }
  to { opacity: 1; transform: translateY(0); }
}`;

function Stat(props: {
  label: string;
  note?: string | undefined;
  unit?: string;
  value: string;
}) {
  const { theme } = useTheme();

  return (
    <div style={{ display: "grid", gap: 2, minWidth: 0 }}>
      <span style={statValueStyle}>
        {props.value}
        {props.unit ? (
          <small style={{ ...unitStyle(theme), fontSize: 12 }}>
            {props.unit}
          </small>
        ) : null}
      </span>
      <span style={statLabelStyle(theme)}>{props.label}</span>
      {props.note ? (
        <span style={statLabelStyle(theme)}>{props.note}</span>
      ) : null}
    </div>
  );
}

/** Exercise groups drawn as skeleton blocks: thumb, name, total, set rows. */
function DetailSkeleton() {
  const { theme } = useTheme();

  return (
    <div
      aria-busy="true"
      aria-label="正在加载训练详情"
      role="status"
      style={{ display: "grid", gap: 18 }}
    >
      {[0, 1].map((group) => (
        <div key={group} style={groupStyle(theme)}>
          <Skeleton height={52} radius={theme.radius.full} width={52} />
          <div style={{ display: "grid", gap: 10, minWidth: 0 }}>
            <div style={{ display: "grid", gap: 6 }}>
              <Skeleton height={22} width="50%" />
              <Skeleton height={16} width={72} />
            </div>
            {[0, 1, 2].map((row) => (
              <Skeleton height={24} key={row} width="60%" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function topBarStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    alignItems: "center",
    background: theme.colors.card,
    borderBottom: `1px solid ${theme.colors.line}`,
    display: "flex",
    justifyContent: "space-between",
    padding: "10px 12px",
  };
}

function closeButtonStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    alignItems: "center",
    background: "transparent",
    border: "none",
    borderRadius: 12,
    color: theme.colors.ink,
    cursor: "pointer",
    display: "inline-flex",
    height: 40,
    justifyContent: "center",
    width: 40,
  };
}

function grabberStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    background: theme.colors.lineStrong,
    borderRadius: 999,
    height: 5,
    width: 38,
  };
}

const titleRowStyle: React.CSSProperties = {
  alignItems: "center",
  display: "flex",
  gap: 12,
  justifyContent: "space-between",
};

const titleStyle: React.CSSProperties = {
  fontSize: 24,
  fontWeight: 800,
  letterSpacing: "-0.4px",
  lineHeight: 1.25,
  margin: 0,
  minWidth: 0,
  overflowWrap: "anywhere",
};

const sessionTabsStyle: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 8,
};

function sessionTabStyle(
  theme: ReturnType<typeof useTheme>["theme"],
  isActive: boolean,
): React.CSSProperties {
  return {
    background: isActive ? theme.colors.primary : theme.colors.sunk,
    border: `1px solid ${isActive ? theme.colors.primary : theme.colors.line}`,
    borderRadius: 999,
    color: isActive ? theme.colors.onPrimary : theme.colors.ink2,
    cursor: "pointer",
    fontSize: 12,
    fontWeight: 700,
    padding: "6px 12px",
    transition: `background ${MOTION.quickMs}ms ${MOTION.standard}, color ${MOTION.quickMs}ms ${MOTION.standard}`,
  };
}

const statRowStyle: React.CSSProperties = {
  display: "grid",
  gap: 8,
  gridTemplateColumns: "1fr 0.7fr 1.3fr 1fr",
};

const statValueStyle: React.CSSProperties = {
  fontSize: 17,
  fontVariantNumeric: "tabular-nums",
  fontWeight: 700,
  letterSpacing: "-0.3px",
  whiteSpace: "nowrap",
};

function statLabelStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    color: theme.colors.ink2,
    fontSize: 11,
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
  };
}

function groupStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    borderTop: `1px solid ${theme.colors.line}`,
    display: "grid",
    gap: 14,
    gridTemplateColumns: "52px minmax(0, 1fr)",
    paddingTop: 16,
  };
}

function thumbStyle(
  theme: ReturnType<typeof useTheme>["theme"],
  color: string,
): React.CSSProperties {
  return {
    alignItems: "center",
    background: theme.colors.card,
    border: `3px solid ${color}`,
    borderRadius: "50%",
    color: theme.colors.ink,
    display: "flex",
    fontSize: 18,
    fontWeight: 800,
    height: 52,
    justifyContent: "center",
    width: 52,
  };
}

const exerciseNameStyle: React.CSSProperties = {
  fontSize: 18,
  fontWeight: 800,
  margin: 0,
};

const setListStyle: React.CSSProperties = {
  display: "grid",
  gap: 2,
  listStyle: "none",
  margin: 0,
  padding: 0,
};

function setRowStyle(
  theme: ReturnType<typeof useTheme>["theme"],
  isWarmup: boolean,
): React.CSSProperties {
  return {
    alignItems: "baseline",
    color: isWarmup ? theme.colors.ink3 : theme.colors.ink,
    display: "grid",
    gap: 10,
    gridTemplateColumns: "48px minmax(0, 1fr) auto",
    minHeight: 32,
  };
}

function setIndexStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    color: theme.colors.ink2,
    fontSize: 12,
    fontVariantNumeric: "tabular-nums",
  };
}

const setValueStyle: React.CSSProperties = {
  fontSize: 18,
  fontVariantNumeric: "tabular-nums",
  fontWeight: 500,
};

function unitStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return { color: theme.colors.ink3, fontSize: 13, fontWeight: 500 };
}

function effortStyle(
  theme: ReturnType<typeof useTheme>["theme"],
  rpe: number,
): React.CSSProperties {
  const color =
    rpe >= 9
      ? theme.colors.danger
      : rpe >= 8
        ? theme.colors.onSunSoft
        : theme.colors.ok;

  return { color, fontSize: 11, fontWeight: 700 };
}

function footerStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    background: theme.colors.card,
    borderTop: `1px solid ${theme.colors.line}`,
    display: "grid",
    gap: 10,
    gridTemplateColumns: "2fr 1fr",
    padding: "12px 16px calc(12px + env(safe-area-inset-bottom, 0px))",
  };
}
