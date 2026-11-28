import { Icon, type IconName } from "./Icon";
import { useTheme } from "../theme/ThemeContext";

export interface IconButtonProps {
  disabled?: boolean | undefined;
  label: string;
  onClick?: (() => void) | undefined;
  tone?: "default" | "danger" | undefined;
  type?: "button" | "submit" | undefined;
  icon: IconName;
}

/**
 * 44x44 icon button for shell and list actions (docs/UI_SPEC.md 1.6).
 *
 * @param props - Button icon, label, and click behavior
 * @returns Icon button
 */
export function IconButton(props: IconButtonProps) {
  const { theme } = useTheme();
  const color =
    props.tone === "danger" ? theme.colors.danger : theme.colors.ink2;

  return (
    <button
      aria-label={props.label}
      disabled={props.disabled}
      onClick={props.onClick}
      style={{
        alignItems: "center",
        backgroundColor: theme.colors.sunk,
        border: "none",
        borderRadius: theme.radius.control,
        color,
        cursor: props.disabled ? "not-allowed" : "pointer",
        display: "inline-flex",
        flex: "0 0 44px",
        height: 44,
        justifyContent: "center",
        opacity: props.disabled ? 0.45 : 1,
        padding: 0,
        width: 44,
      }}
      type={props.type ?? "button"}
    >
      <Icon name={props.icon} size={20} />
    </button>
  );
}
