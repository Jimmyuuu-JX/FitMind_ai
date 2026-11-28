import { useTheme } from "../theme/ThemeContext";
import { getToneColors, TYPE, type SemanticTone } from "../theme/tokens";

export interface PillProps {
  children: React.ReactNode;
  tone?: SemanticTone | undefined;
}

/**
 * Capsule label in a semantic tone (docs/UI_SPEC.md 3.10).
 *
 * @param props - Pill label and optional semantic tone
 * @returns Pill element
 */
export function Pill(props: PillProps) {
  const { theme } = useTheme();
  const tone = getToneColors(theme, props.tone ?? "neutral");

  return (
    <span
      style={{
        alignItems: "center",
        backgroundColor: tone.background,
        borderRadius: theme.radius.full,
        color: tone.text,
        display: "inline-flex",
        ...TYPE.small,
        fontWeight: 600,
        minHeight: 24,
        padding: "0 10px",
        whiteSpace: "nowrap",
      }}
    >
      {props.children}
    </span>
  );
}
