import { useTheme } from "../theme/ThemeContext";
import { TYPE } from "../theme/tokens";
import { MOTION } from "./motion";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** `lg` is the 52px main action; `md` is the 44px control. */
  size?: "lg" | "md" | undefined;
  variant?: "primary" | "secondary" | "text" | "danger" | undefined;
}

/**
 * Shared action button (docs/UI_SPEC.md 3.1). One solid primary per screen.
 *
 * @param props - Native button props plus visual variant and size
 * @returns Themed button
 */
export function Button(props: ButtonProps) {
  const { theme } = useTheme();
  const { disabled, size = "md", variant = "primary", style, ...rest } = props;
  const { colors } = theme;
  const isLarge = size === "lg";
  const palette = {
    primary: { background: colors.primary, color: colors.onPrimary },
    secondary: { background: colors.sunk, color: colors.ink },
    text: { background: "transparent", color: colors.primary },
    danger: { background: "transparent", color: colors.danger },
  }[variant];

  return (
    <button
      {...rest}
      disabled={disabled}
      style={{
        alignItems: "center",
        backgroundColor: palette.background,
        border: "none",
        borderRadius: isLarge ? theme.radius.button : theme.radius.control,
        color: palette.color,
        cursor: disabled ? "not-allowed" : "pointer",
        display: "inline-flex",
        ...(isLarge ? TYPE.heading : { ...TYPE.body, fontWeight: 600 }),
        gap: 8,
        justifyContent: "center",
        minHeight: isLarge ? 52 : 44,
        opacity: disabled ? 0.45 : 1,
        padding: isLarge ? "0 20px" : "0 16px",
        transition: `opacity ${MOTION.quickMs}ms ${MOTION.standard}, transform ${MOTION.pressMs}ms ${MOTION.standard}, background-color ${MOTION.quickMs}ms ${MOTION.standard}`,
        ...(style ?? {}),
      }}
    />
  );
}
