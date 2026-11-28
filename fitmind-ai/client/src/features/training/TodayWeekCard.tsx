import { Card } from "../../components/Card";
import { Icon } from "../../components/Icon";
import { useTheme } from "../../theme/ThemeContext";
import { NUMERIC, TYPE } from "../../theme/tokens";
import type { WeekSummary } from "./today-model";

export interface TodayWeekCardProps {
  /** The expandable plan section, rendered under the adherence line. */
  children?: React.ReactNode;
  week: WeekSummary;
}

/**
 * 本周 card (docs/UI_SPEC.md 4.1): seven day circles, a check on the days that
 * were trained (not colour alone), a ring on today, and plan progress when a
 * valid plan exists.
 *
 * @param props - Week summary and an optional plan section
 * @returns Week card
 */
export function TodayWeekCard(props: TodayWeekCardProps) {
  const { theme } = useTheme();
  const { colors } = theme;
  const { week } = props;

  return (
    <Card>
      <div
        style={{
          alignItems: "baseline",
          display: "flex",
          justifyContent: "space-between",
        }}
      >
        <strong style={{ color: colors.ink, ...TYPE.conclusion }}>本周</strong>
        <span style={{ color: colors.ink3, ...TYPE.caption, ...NUMERIC }}>
          已练 {week.trainedDays} 天
        </span>
      </div>

      <div
        aria-label="本周训练日"
        role="list"
        style={{
          display: "grid",
          gap: 4,
          gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
          marginTop: 12,
        }}
      >
        {week.days.map((day) => (
          <div
            aria-label={`周${day.label}${day.trained ? "，已练" : ""}${day.isToday ? "，今天" : ""}`}
            key={day.dateKey}
            role="listitem"
            style={{ display: "grid", gap: 4, justifyItems: "center" }}
          >
            <span style={{ color: colors.ink3, ...TYPE.small }}>
              {day.label}
            </span>
            <span
              aria-hidden="true"
              style={{
                alignItems: "center",
                backgroundColor: day.trained ? colors.sun : colors.sunk,
                border: `1.5px solid ${day.isToday ? colors.primary : "transparent"}`,
                borderRadius: theme.radius.full,
                boxSizing: "border-box",
                color: colors.onSun,
                display: "inline-flex",
                height: 36,
                justifyContent: "center",
                width: 36,
              }}
            >
              {day.trained ? <Icon name="check" size={18} /> : null}
            </span>
          </div>
        ))}
      </div>

      {week.plan ? (
        <p
          style={{
            color: colors.ink2,
            margin: "12px 0 0",
            ...TYPE.body,
            ...NUMERIC,
          }}
        >
          计划 {week.plan.planned} 个动作，已练 {week.plan.trained} 个
        </p>
      ) : null}

      {props.children}
    </Card>
  );
}
