import { useEffect, useState } from "react";

import { Card } from "../../components/Card";
import { IconButton } from "../../components/IconButton";
import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";
import {
  dismissWeeklyReportDigest,
  getWeeklyReportDigest,
  type WeeklyReportDigest,
} from "./weekly-report-digest-api";

export interface AssistantWeeklyReportDigestProps {
  token: string | null;
}

export function AssistantWeeklyReportDigest(
  props: AssistantWeeklyReportDigestProps,
) {
  const { theme } = useTheme();
  const [digest, setDigest] = useState<WeeklyReportDigest | null>(null);
  const [isDismissing, setIsDismissing] = useState(false);

  useEffect(() => {
    if (!props.token) {
      setDigest(null);
      return;
    }

    let isActive = true;

    getWeeklyReportDigest(props.token)
      .then((nextDigest) => {
        if (isActive) {
          setDigest(nextDigest);
        }
      })
      .catch(() => {
        if (isActive) {
          setDigest(null);
        }
      });

    return () => {
      isActive = false;
    };
  }, [props.token]);

  async function dismissDigest(): Promise<void> {
    if (!props.token || digest === null) {
      return;
    }

    setIsDismissing(true);

    try {
      await dismissWeeklyReportDigest(props.token, digest.id);
      setDigest(null);
    } finally {
      setIsDismissing(false);
    }
  }

  if (digest === null) {
    return null;
  }

  return (
    <Card>
      <section style={containerStyle}>
        <div style={contentStyle}>
          <span style={{ color: theme.colors.ink3, ...TYPE.caption }}>
            本周周报 · {formatDigestMeta(digest)}
          </span>
          <h3
            style={{ color: theme.colors.ink, ...TYPE.conclusion, margin: 0 }}
          >
            {digest.title}
          </h3>
          <p style={{ color: theme.colors.ink2, ...TYPE.body, margin: 0 }}>
            {digest.summary}
          </p>
        </div>
        <IconButton
          disabled={isDismissing}
          icon="x"
          label="关闭本周周报"
          onClick={() => void dismissDigest()}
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
