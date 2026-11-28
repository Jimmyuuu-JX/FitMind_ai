import { Icon, type IconName } from "./Icon";
import { useTheme } from "../theme/ThemeContext";
import { getToneColors, TYPE } from "../theme/tokens";

export interface StateNoticeProps {
  description: string;
  icon?: IconName | undefined;
  title: string;
  tone?: "default" | "error" | "warning" | undefined;
}

/**
 * In-place notice for loading, empty, and error cases (docs/UI_SPEC.md 3.9).
 *
 * @param props - State copy and optional semantic styling
 * @returns Shared notice UI
 */
export function StateNotice(props: StateNoticeProps) {
  const { theme } = useTheme();
  const tone = getToneColors(
    theme,
    props.tone === "error"
      ? "danger"
      : props.tone === "warning"
        ? "warning"
        : "neutral",
  );

  return (
    <div
      style={{
        alignItems: "center",
        backgroundColor: tone.background,
        borderRadius: theme.radius.card,
        display: "grid",
        gap: 8,
        justifyItems: "center",
        padding: "18px 16px",
        textAlign: "center",
      }}
    >
      {props.icon ? (
        <div
          style={{
            alignItems: "center",
            backgroundColor: theme.colors.card,
            borderRadius: theme.radius.control,
            color: tone.text,
            display: "inline-flex",
            height: 36,
            justifyContent: "center",
            width: 36,
          }}
        >
          <Icon name={props.icon} size={18} />
        </div>
      ) : null}
      <strong
        style={{ color: theme.colors.ink, ...TYPE.body, fontWeight: 600 }}
      >
        {props.title}
      </strong>
      <p
        style={{
          color: tone.text,
          ...TYPE.caption,
          margin: 0,
        }}
      >
        {props.description}
      </p>
    </div>
  );
}
