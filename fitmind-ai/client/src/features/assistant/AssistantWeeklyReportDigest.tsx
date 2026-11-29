import { Card } from "../../components/Card";
import { IconButton } from "../../components/IconButton";
import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";
import type { WeeklyReportDigest } from "./weekly-report-digest-api";

export interface AssistantWeeklyReportDigestProps {
  digest: WeeklyReportDigest;
  isDismissing: boolean;
  onDismiss: () => void;
}

/**
 * The weekly report card (docs/UI_SPEC.md 4.6.1): one caption line naming the
 * week, the summary, and a close button. The server's title only restates the
 * dates, so it is not shown.
 *
 * @param props - The report and its close handler
 * @returns Weekly report card
 */
export function AssistantWeeklyReportDigest(
  props: AssistantWeeklyReportDigestProps,
) {
  const { theme } = useTheme();
  const { digest } = props;

  return (
    <Card>
      <section aria-label="本周周报" style={containerStyle}>
        <div style={contentStyle}>
          <span style={{ color: theme.colors.ink3, ...TYPE.caption }}>
            本周周报 · {formatDigestMeta(digest)}
          </span>
          <p style={{ color: theme.colors.ink, ...TYPE.body, margin: 0 }}>
            {digest.summary}
          </p>
        </div>
        <IconButton
          disabled={props.isDismissing}
          icon="x"
          label="关闭本周周报"
          onClick={props.onDismiss}
        />
      </section>
    </Card>
  );
}

/** 第 47 周 · 11月17日–11月23日, read straight from the date-only keys. */
function formatDigestMeta(digest: WeeklyReportDigest): string {
  return `第 ${digest.iso_week} 周 · ${formatDateKey(digest.week_start_date)}–${formatDateKey(digest.week_end_date)}`;
}

function formatDateKey(dateKey: string): string {
  const [, month, day] = dateKey.split("-");

  return month && day ? `${Number(month)}月${Number(day)}日` : dateKey;
}

const containerStyle: React.CSSProperties = {
  alignItems: "flex-start",
  display: "flex",
  gap: 12,
  justifyContent: "space-between",
};

const contentStyle: React.CSSProperties = {
  display: "grid",
  gap: 6,
  minWidth: 0,
};
