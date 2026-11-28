import { useTheme } from "../theme/ThemeContext";

export interface CardProps {
  children: React.ReactNode;
  /** Inner padding in px; 16 by default. */
  padding?: 16 | 20 | undefined;
  /** Lifted surface. At most one per screen (docs/UI_SPEC.md 1.5). */
  raised?: boolean | undefined;
}

/**
 * Shared card surface (docs/UI_SPEC.md 3.2): flat 1px line by default.
 *
 * @param props - Card body, optional padding and raised flag
 * @returns Card container
 */
export function Card(props: CardProps) {
  const { theme } = useTheme();

  return (
    <section
      style={{
        background: theme.colors.card,
        border: `1px solid ${props.raised ? "transparent" : theme.colors.line}`,
        borderRadius: theme.radius.card,
        boxShadow: props.raised ? theme.shadows.raised : "none",
        padding: props.padding ?? theme.spacing.lg,
      }}
    >
      {props.children}
    </section>
  );
}
