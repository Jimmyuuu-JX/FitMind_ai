import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { Icon } from "../../components/Icon";
import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";
import type { StartPreview, TodayStatus } from "./today-model";

export interface TodayMainCardProps {
  /** Line under 「今天练完了」, e.g. 腿 · 3 个动作 · 52 分钟. */
  doneSummary: string;
  onRestart: () => void;
  onStart: () => void;
  onText: () => void;
  onViewDone: () => void;
  onVoice: () => void;
  /** 「开始后会练什么」; null hides the block. */
  preview: StartPreview | null;
  status: TodayStatus;
}

const FULL_WIDTH: React.CSSProperties = { width: "100%" };

/**
 * The one raised card of 今天 (docs/UI_SPEC.md 4.1): a suggestion, a finished
 * day, or the first-run welcome.
 *
 * @param props - Status, preview and the entry handlers
 * @returns Main card
 */
export function TodayMainCard(props: TodayMainCardProps) {
  const { theme } = useTheme();
  const { colors } = theme;
  const { status } = props;
  const isDone = status.status === "done";
  const title =
    status.status === "done"
      ? "今天练完了"
      : status.status === "new_user"
        ? "从这里开始"
        : status.suggestion.title;
  const body =
    status.status === "done"
      ? props.doneSummary
      : status.status === "new_user"
        ? "练完一次，下次的重量就会自动填好，建议和进展也从这里长出来。"
        : status.suggestion.reason;

  return (
    <Card padding={20} raised>
      <div style={{ alignItems: "center", display: "flex", gap: 16 }}>
        {isDone ? (
          <span
            aria-hidden="true"
            style={{
              alignItems: "center",
              backgroundColor: colors.sun,
              borderRadius: theme.radius.full,
              color: colors.onSun,
              display: "inline-flex",
              flex: "0 0 48px",
              height: 48,
              justifyContent: "center",
              width: 48,
            }}
          >
            <Icon name="check" size={26} />
          </span>
        ) : (
          <img
            alt=""
            height={72}
            src="/icons/icon-192.png"
            style={{ borderRadius: "28%", flex: "0 0 72px" }}
            width={72}
          />
        )}
        <div style={{ display: "grid", gap: 4, minWidth: 0 }}>
          {status.status === "suggestion" ? (
            <span style={{ color: colors.ink3, ...TYPE.caption }}>
              今天的建议
            </span>
          ) : null}
          <strong style={{ color: colors.ink, ...TYPE.title }}>{title}</strong>
          {body ? (
            <span style={{ color: colors.ink2, ...TYPE.body }}>{body}</span>
          ) : null}
        </div>
      </div>

      {status.status === "suggestion" && props.preview ? (
        <div
          style={{
            backgroundColor: colors.sunk,
            borderRadius: theme.radius.control,
            display: "grid",
            gap: 2,
            marginTop: 16,
            padding: 12,
          }}
        >
          <span style={{ color: colors.ink, ...TYPE.body, fontWeight: 600 }}>
            {props.preview.exercises}
          </span>
          <span style={{ color: colors.ink2, ...TYPE.caption }}>
            {props.preview.summary}
          </span>
        </div>
      ) : null}

      <div style={{ display: "grid", gap: 8, marginTop: 20 }}>
        {isDone ? (
          <>
            <Button
              onClick={props.onViewDone}
              size="lg"
              style={FULL_WIDTH}
              variant="secondary"
            >
              查看这次训练
            </Button>
            <Button onClick={props.onRestart} style={FULL_WIDTH} variant="text">
              再练一次
            </Button>
          </>
        ) : (
          <>
            <Button onClick={props.onStart} size="lg" style={FULL_WIDTH}>
              开始训练
            </Button>
            <Button
              onClick={props.onVoice}
              size="lg"
              style={FULL_WIDTH}
              variant="secondary"
            >
              <Icon name="mic" size={20} />
              语音记录
            </Button>
            <Button onClick={props.onText} style={FULL_WIDTH} variant="text">
              打字记录
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}
