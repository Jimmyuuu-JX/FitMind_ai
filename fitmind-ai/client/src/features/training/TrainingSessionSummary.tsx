import { createPortal } from "react-dom";

import { Button } from "../../components/Button";
import {
  MOTION,
  presenceTransition,
  usePresence,
  usePrefersReducedMotion,
} from "../../components/motion";
import { useTheme } from "../../theme/ThemeContext";
import { NUMERIC, TYPE } from "../../theme/tokens";
import { formatRecordText, type NewRecord } from "./finish-summary-model";

export interface FinishSummaryCell {
  label: string;
  unit: string;
  value: string;
}

export interface TrainingSessionSummaryProps {
  /** The one line under 「练完了」, worked out from real data. */
  headline: string;
  /** 「好」: back to 今天. */
  onDone: () => void;
  /** 「查看这次训练」: opens this workout's detail. */
  onView: () => void;
  open: boolean;
  records: readonly NewRecord[];
  /** 时长 / 组数 / 总重量. */
  stats: readonly FinishSummaryCell[];
  /** 「还有 N 组没打勾，不会记入」, or null when every set was ticked. */
  untickedNote: string | null;
}

/** Where each spark sits around the mascot, in percent of its box. */
const SPARKS = [
  { color: "sun", left: 6, size: 12, top: 18 },
  { color: "blush", left: 82, size: 10, top: 10 },
  { color: "sun", left: 90, size: 8, top: 62 },
  { color: "blush", left: 4, size: 9, top: 70 },
  { color: "sun", left: 48, size: 8, top: 0 },
  { color: "blush", left: 60, size: 10, top: 90 },
] as const;

/**
 * 练完总结 (docs/UI_SPEC.md 4.3): covers the session page once the workout is
 * saved. The sparks pop once (`popMs`) and then stay still; with reduced
 * motion nothing plays. Only transform and opacity move.
 *
 * @param props - The numbers, the line and the two actions
 * @returns Full-screen summary, or null once fully closed
 */
export function TrainingSessionSummary(props: TrainingSessionSummaryProps) {
  const { theme } = useTheme();
  const { colors } = theme;
  const presence = usePresence(props.open);
  const reducedMotion = usePrefersReducedMotion();

  if (!presence.isMounted) {
    return null;
  }

  return createPortal(
    <section
      aria-label="练完总结"
      aria-modal="true"
      role="dialog"
      style={{
        backgroundColor: colors.bg,
        color: colors.ink,
        inset: 0,
        opacity: presence.isVisible ? 1 : 0,
        overflowY: "auto",
        position: "fixed",
        transform: presence.isVisible ? "none" : "translateY(24px)",
        transition: presenceTransition(presence),
        // Above the session page (1000) and its sheets, below the toast.
        zIndex: 1200,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 24,
          margin: "0 auto",
          maxWidth: 430,
          minHeight: "100%",
          padding:
            "calc(48px + env(safe-area-inset-top, 0px)) 20px calc(152px + env(safe-area-inset-bottom, 0px))",
        }}
      >
        <div style={{ display: "grid", gap: 12, justifyItems: "center" }}>
          <div style={{ height: 120, position: "relative", width: 120 }}>
            <img
              alt=""
              height={72}
              src="/icons/icon-192.png"
              style={{
                borderRadius: "28%",
                left: 24,
                position: "absolute",
                top: 24,
              }}
              width={72}
            />
            {SPARKS.map((spark) => (
              <span
                aria-hidden="true"
                key={`${spark.left}-${spark.top}`}
                style={{
                  animation: reducedMotion
                    ? undefined
                    : `fmPop ${MOTION.popMs}ms ${MOTION.standard} both`,
                  backgroundColor: colors[spark.color],
                  borderRadius: theme.radius.full,
                  height: spark.size,
                  left: `${spark.left}%`,
                  position: "absolute",
                  top: `${spark.top}%`,
                  width: spark.size,
                }}
              />
            ))}
          </div>
          <h1 style={{ color: colors.ink, margin: 0, ...TYPE.title }}>
            练完了
          </h1>
          <p
            style={{
              color: colors.ink2,
              margin: 0,
              textAlign: "center",
              ...TYPE.body,
            }}
          >
            {props.headline}
          </p>
        </div>

        <div
          style={{
            backgroundColor: colors.sunk,
            borderRadius: theme.radius.card,
            display: "grid",
            gridTemplateColumns: `repeat(${props.stats.length}, minmax(0, 1fr))`,
            overflow: "hidden",
          }}
        >
          {props.stats.map((cell, index) => (
            <div
              key={cell.label}
              style={{
                borderRight:
                  index < props.stats.length - 1
                    ? `1px solid ${colors.line}`
                    : "none",
                display: "grid",
                gap: 4,
                padding: "16px 12px",
                textAlign: "center",
              }}
            >
              <span style={{ color: colors.ink3, ...TYPE.caption }}>
                {cell.label}
              </span>
              <span style={{ whiteSpace: "nowrap" }}>
                <strong
                  style={{ color: colors.ink, ...TYPE.number, ...NUMERIC }}
                >
                  {cell.value}
                </strong>
                {cell.unit ? (
                  <span style={{ color: colors.ink3, ...TYPE.caption }}>
                    {` ${cell.unit}`}
                  </span>
                ) : null}
              </span>
            </div>
          ))}
        </div>

        {props.records.length > 0 ? (
          <div style={{ display: "grid", gap: 8 }}>
            {props.records.map((record) => (
              <div
                key={record.exerciseId}
                style={{
                  backgroundColor: colors.sun,
                  borderRadius: theme.radius.control,
                  color: colors.onSun,
                  padding: "12px 16px",
                  ...TYPE.body,
                  fontWeight: 600,
                  ...NUMERIC,
                }}
              >
                {formatRecordText(record)}
              </div>
            ))}
          </div>
        ) : null}

        {props.untickedNote ? (
          <p
            style={{
              color: colors.ink3,
              margin: 0,
              textAlign: "center",
              ...TYPE.caption,
            }}
          >
            {props.untickedNote}
          </p>
        ) : null}

        <div style={{ display: "grid", gap: 8, marginTop: "auto" }}>
          <Button
            onClick={props.onDone}
            size="lg"
            style={{ width: "100%" }}
            type="button"
          >
            好
          </Button>
          <Button
            onClick={props.onView}
            style={{ width: "100%" }}
            type="button"
            variant="text"
          >
            查看这次训练
          </Button>
        </div>
      </div>
    </section>,
    document.body,
  );
}
