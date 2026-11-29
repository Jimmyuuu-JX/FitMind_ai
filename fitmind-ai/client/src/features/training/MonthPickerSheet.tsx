import { useState } from "react";

import { ActionSheet } from "../../components/ActionSheet";
import { Button } from "../../components/Button";
import { MOTION } from "../../components/motion";
import { useTheme } from "../../theme/ThemeContext";
import { NUMERIC, TYPE } from "../../theme/tokens";

export interface MonthPickerSheetProps {
  onClose: () => void;
  /** Called with the first day of the chosen month. */
  onPick: (month: Date) => void;
  open: boolean;
  viewMonth: Date;
  /** Selectable years, newest first. */
  yearOptions: number[];
}

const MONTH_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/**
 * Year and month picker opened from the 记录 month title (docs/UI_SPEC.md
 * 4.4.1). The body mounts only while the sheet is open, so every opening
 * starts on the year being viewed.
 *
 * @param props - Open state, the month being viewed and the pick handlers
 * @returns Bottom sheet with a year select and a 12-month grid
 */
export function MonthPickerSheet(props: MonthPickerSheetProps) {
  return (
    <ActionSheet
      description="选择要查看的年份和月份。"
      footer={
        <Button
          onClick={() => {
            const now = new Date();

            props.onPick(new Date(now.getFullYear(), now.getMonth(), 1));
          }}
          type="button"
          variant="secondary"
        >
          回到本月
        </Button>
      }
      onClose={props.onClose}
      open={props.open}
      showCloseButton
      title="选择时间范围"
    >
      <PickerBody
        onPick={props.onPick}
        viewMonth={props.viewMonth}
        yearOptions={props.yearOptions}
      />
    </ActionSheet>
  );
}

function PickerBody(props: {
  onPick: (month: Date) => void;
  viewMonth: Date;
  yearOptions: number[];
}) {
  const { theme } = useTheme();
  const [year, setYear] = useState(props.viewMonth.getFullYear());

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <label
        style={{
          color: theme.colors.ink2,
          display: "grid",
          gap: 8,
          ...TYPE.caption,
        }}
      >
        <span>年份</span>
        <select
          aria-label="选择年份"
          onChange={(event) => setYear(Number(event.target.value))}
          style={{
            backgroundColor: theme.colors.card,
            border: `1px solid ${theme.colors.lineStrong}`,
            borderRadius: theme.radius.control,
            color: theme.colors.ink,
            font: "inherit",
            fontSize: 16,
            height: 44,
            padding: "0 12px",
            width: "100%",
          }}
          value={year}
        >
          {props.yearOptions.map((option) => (
            <option key={option} value={option}>
              {option}年
            </option>
          ))}
        </select>
      </label>
      <div
        aria-label="选择月份"
        role="group"
        style={{
          display: "grid",
          gap: 8,
          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
        }}
      >
        {MONTH_NUMBERS.map((month) => {
          const isActive =
            year === props.viewMonth.getFullYear() &&
            month === props.viewMonth.getMonth() + 1;

          return (
            <button
              aria-pressed={isActive}
              key={month}
              onClick={() => props.onPick(new Date(year, month - 1, 1))}
              style={{
                backgroundColor: isActive
                  ? theme.colors.primarySoft
                  : theme.colors.sunk,
                border: "none",
                borderRadius: theme.radius.control,
                color: isActive ? theme.colors.primary : theme.colors.ink2,
                cursor: "pointer",
                height: 44,
                transition: `background-color ${MOTION.quickMs}ms ${MOTION.standard}, color ${MOTION.quickMs}ms ${MOTION.standard}`,
                ...TYPE.body,
                ...NUMERIC,
                fontWeight: 600,
              }}
              type="button"
            >
              {month}月
            </button>
          );
        })}
      </div>
    </div>
  );
}
