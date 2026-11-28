import { useState } from "react";

import { ActionSheet } from "../../components/ActionSheet";
import { Button } from "../../components/Button";
import { useTheme } from "../../theme/ThemeContext";
import {
  formatDateTimeLocalValue,
  formatTrainingTimeSummary,
  getDurationMinutesFromLocalValues,
  parseDateTimeLocalValue,
} from "./training-time";

export interface TrainingSessionTimeEditorProps {
  endedAt: string | null;
  onClose: () => void;
  onSave: (value: {
    durationMin: number | null;
    endedAt: string | null;
    startedAt: string | null;
  }) => void;
  open: boolean;
  performedAt: string | null;
  startedAt: string | null;
}

/**
 * 修改训练时间 for edited and imported sessions: start and end time, with the
 * length worked out from them.
 *
 * @param props - Current times and save/close handlers
 * @returns Time sheet
 */
export function TrainingSessionTimeEditor(
  props: TrainingSessionTimeEditorProps,
) {
  const { theme } = useTheme();
  const [startValue, setStartValue] = useState(
    formatDateTimeLocalValue(props.startedAt ?? props.performedAt),
  );
  const [endValue, setEndValue] = useState(
    formatDateTimeLocalValue(props.endedAt),
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(props.open);
  const durationMin = getDurationMinutesFromLocalValues(startValue, endValue);

  // Each visit starts from the draft's current times.
  if (props.open !== wasOpen) {
    setWasOpen(props.open);
    if (props.open) {
      setStartValue(
        formatDateTimeLocalValue(props.startedAt ?? props.performedAt),
      );
      setEndValue(formatDateTimeLocalValue(props.endedAt));
      setErrorMessage(null);
    }
  }

  return (
    <ActionSheet
      description={formatTrainingTimeSummary({
        durationMin,
        endedAt: parseDateTimeLocalValue(endValue),
        performedAt: props.performedAt,
        startedAt: parseDateTimeLocalValue(startValue),
      })}
      footer={
        <div style={actionRowStyle}>
          <Button onClick={props.onClose} type="button" variant="secondary">
            取消
          </Button>
          <Button onClick={handleSave} type="button">
            保存时间
          </Button>
        </div>
      }
      onClose={props.onClose}
      open={props.open}
      title="训练时间"
    >
      <label style={labelStyle(theme)}>
        开始时间
        <input
          onChange={(event) => {
            setStartValue(event.target.value);
            setErrorMessage(null);
          }}
          style={inputStyle(theme)}
          type="datetime-local"
          value={startValue}
        />
      </label>

      <label style={labelStyle(theme)}>
        结束时间
        <input
          onChange={(event) => {
            setEndValue(event.target.value);
            setErrorMessage(null);
          }}
          style={inputStyle(theme)}
          type="datetime-local"
          value={endValue}
        />
      </label>

      <p style={summaryStyle(theme)}>
        {durationMin === null
          ? "训练时长：未设置"
          : `训练时长：${durationMin} 分钟`}
      </p>

      {errorMessage ? <p style={errorStyle(theme)}>{errorMessage}</p> : null}
    </ActionSheet>
  );

  function handleSave(): void {
    if (!startValue && !endValue) {
      props.onSave({
        durationMin: null,
        endedAt: null,
        startedAt: null,
      });
      return;
    }

    if (!startValue || !endValue) {
      setErrorMessage("请同时填写开始和结束时间。");
      return;
    }

    const startedAt = parseDateTimeLocalValue(startValue);
    const endedAt = parseDateTimeLocalValue(endValue);

    if (!startedAt || !endedAt) {
      setErrorMessage("请填写有效的训练时间。");
      return;
    }

    const startedAtMs = new Date(startedAt).getTime();
    const endedAtMs = new Date(endedAt).getTime();

    if (startedAtMs >= endedAtMs) {
      setErrorMessage("结束时间必须晚于开始时间。");
      return;
    }

    props.onSave({
      durationMin: Math.max(1, Math.round((endedAtMs - startedAtMs) / 60000)),
      endedAt,
      startedAt,
    });
  }
}

type ThemeValue = ReturnType<typeof useTheme>["theme"];

const actionRowStyle: React.CSSProperties = {
  display: "grid",
  gap: 10,
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
};

function labelStyle(theme: ThemeValue): React.CSSProperties {
  return {
    color: theme.colors.ink2,
    display: "grid",
    fontSize: 12,
    fontWeight: 700,
    gap: 8,
  };
}

function inputStyle(theme: ThemeValue): React.CSSProperties {
  return {
    backgroundColor: theme.colors.sunk,
    border: `1px solid ${theme.colors.line}`,
    borderRadius: theme.radius.control,
    color: theme.colors.ink,
    padding: "10px 12px",
  };
}

function summaryStyle(theme: ThemeValue): React.CSSProperties {
  return {
    color: theme.colors.ink2,
    fontSize: 12,
    lineHeight: 1.6,
    margin: "4px 0 0",
  };
}

function errorStyle(theme: ThemeValue): React.CSSProperties {
  return {
    color: theme.colors.danger,
    fontSize: 12,
    lineHeight: 1.6,
    margin: 0,
  };
}
