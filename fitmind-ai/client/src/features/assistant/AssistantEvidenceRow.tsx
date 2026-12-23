import { useState } from "react";

import { Button } from "../../components/Button";
import { MOTION } from "../../components/motion";
import { Skeleton } from "../../components/Skeleton";
import { useTheme } from "../../theme/ThemeContext";
import { getToneColors, NUMERIC, TYPE } from "../../theme/tokens";
import {
  buildEvidenceSourceLine,
  buildEvidenceWorkoutRows,
  formatSuggestedNumbersLine,
  formatUnverifiedClaimsLine,
  getEvidencePill,
  getEvidenceWorkoutIds,
} from "./assistant-evidence";
import type { AssistantChatMessage } from "./assistant-types";
import type { UseEvidenceDetailsResult } from "./use-evidence-details";

export interface AssistantEvidenceRowProps {
  evidence: UseEvidenceDetailsResult;
  message: AssistantChatMessage;
}

/**
 * The capsule under a finished answer and, once tapped, the evidence it rests
 * on (docs/UI_SPEC.md 4.6.2).
 *
 * The workouts are read only when the evidence is first opened, never just
 * because an answer arrived.
 *
 * @param props - The answer and the page's evidence loader
 * @returns The evidence row, or null when the answer has no check result
 */
export function AssistantEvidenceRow(props: AssistantEvidenceRowProps) {
  const { evidence, message } = props;
  const { theme } = useTheme();
  const [isOpen, setIsOpen] = useState(false);
  const pill = getEvidencePill(message);

  if (pill === null) {
    return null;
  }

  const tone = getToneColors(theme, pill.tone);
  const workoutIds = getEvidenceWorkoutIds(message);
  const citedSetIds = message.evidence?.setIds ?? [];
  const pillStyle: React.CSSProperties = {
    alignItems: "center",
    backgroundColor: tone.background,
    border: "none",
    borderRadius: theme.radius.full,
    color: tone.text,
    display: "inline-flex",
    ...TYPE.small,
    fontWeight: 600,
    justifySelf: "start",
    minHeight: 28,
    padding: "0 12px",
  };

  if (!pill.isExpandable) {
    return <span style={pillStyle}>{pill.label}</span>;
  }

  function toggle(): void {
    if (!isOpen) {
      evidence.load(message.id, workoutIds, citedSetIds);
    }
    setIsOpen((current) => !current);
  }

  const details = evidence.get(message.id);
  const claimsLine = formatUnverifiedClaimsLine(
    message.faithfulness?.status === "flagged"
      ? message.faithfulness.unverifiedClaims
      : [],
  );
  const suggestedLine = formatSuggestedNumbersLine(
    message.faithfulness?.suggestedNumbers ?? [],
  );
  const loadedWorkouts = details?.workouts ?? [];
  const rows = buildEvidenceWorkoutRows(
    loadedWorkouts,
    citedSetIds,
    evidence.exerciseNames,
  );
  const sourceLine =
    details !== null && !details.isLoading && details.failedIds.length === 0
      ? buildEvidenceSourceLine(
          loadedWorkouts,
          citedSetIds,
          evidence.exerciseNames,
        )
      : null;
  const lineStyle: React.CSSProperties = {
    color: theme.colors.ink2,
    ...TYPE.caption,
    margin: 0,
  };

  return (
    <div style={{ display: "grid", gap: 8, justifyItems: "start" }}>
      <button
        aria-expanded={isOpen}
        onClick={toggle}
        style={{ ...pillStyle, cursor: "pointer" }}
        type="button"
      >
        {pill.label}
      </button>

      {isOpen ? (
        <div
          data-testid="answer-evidence"
          style={{
            animation: `fmViewIn ${MOTION.quickMs}ms ${MOTION.standard} both`,
            backgroundColor: theme.colors.card,
            border: `1px solid ${theme.colors.line}`,
            borderRadius: theme.radius.control,
            display: "grid",
            gap: 8,
            padding: "12px 14px",
            width: "100%",
          }}
        >
          {claimsLine ? (
            <p style={{ ...lineStyle, color: theme.colors.ink }}>
              {claimsLine}
            </p>
          ) : null}

          {suggestedLine ? <p style={lineStyle}>{suggestedLine}</p> : null}

          {rows.map((row) => (
            <div
              key={row.workoutId}
              style={{
                display: "grid",
                gap: 12,
                gridTemplateColumns: "auto minmax(0, 1fr)",
              }}
            >
              <span style={{ ...lineStyle, color: theme.colors.ink3 }}>
                {row.dateLabel}
              </span>
              <span
                style={{
                  ...lineStyle,
                  ...NUMERIC,
                  color: theme.colors.ink,
                  display: "grid",
                  gap: 2,
                  textAlign: "right",
                }}
              >
                {row.lines.map((line) => (
                  <span key={line}>{line}</span>
                ))}
              </span>
            </div>
          ))}

          {details?.showSkeleton ? (
            <div aria-hidden="true" style={{ display: "grid", gap: 8 }}>
              <Skeleton height={18} />
              <Skeleton height={18} width="70%" />
            </div>
          ) : null}

          {details && !details.isLoading && details.failedIds.length > 0 ? (
            <div
              style={{
                alignItems: "center",
                display: "flex",
                gap: 8,
                justifyContent: "space-between",
              }}
            >
              <p style={{ ...lineStyle, color: theme.colors.danger }}>
                依据没加载出来
              </p>
              <Button
                onClick={() =>
                  evidence.load(message.id, details.failedIds, citedSetIds)
                }
                variant="text"
              >
                再试一次
              </Button>
            </div>
          ) : null}

          {details && details.missingCount > 0 ? (
            <p style={{ ...lineStyle, color: theme.colors.ink3 }}>
              {`另有 ${details.missingCount} 次训练已经删除`}
            </p>
          ) : null}

          {sourceLine ? (
            // Wrap at the 「 · 」 breaks, never inside a date like 11月4日.
            <p style={{ ...lineStyle, wordBreak: "keep-all" }}>{sourceLine}</p>
          ) : null}

          {(message.sources ?? []).map((source) => (
            <p key={source.id} style={lineStyle}>
              参考：{source.title}
            </p>
          ))}

          {(message.limitations ?? []).map((limitation) => (
            <p
              key={limitation}
              style={{ ...lineStyle, color: theme.colors.ink3 }}
            >
              {limitation}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}
