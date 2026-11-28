import { useTheme } from "../theme/ThemeContext";
import { TYPE } from "../theme/tokens";
import { Button } from "./Button";

export interface EmptyStateProps {
  actionLabel?: string | undefined;
  description?: string | undefined;
  onAction?: (() => void) | undefined;
  title: string;
}

/**
 * Empty area: mascot, one sentence, one next step (docs/UI_SPEC.md 3.9).
 *
 * @param props - Copy and an optional single action
 * @returns Centered empty state
 */
export function EmptyState(props: EmptyStateProps) {
  const { theme } = useTheme();

  return (
    <div
      style={{
        display: "grid",
        gap: 8,
        justifyItems: "center",
        padding: "32px 20px",
        textAlign: "center",
      }}
    >
      <img
        alt=""
        height={48}
        src="/icons/icon-192.png"
        style={{ borderRadius: "28%" }}
        width={48}
      />
      <strong style={{ color: theme.colors.ink, ...TYPE.number }}>
        {props.title}
      </strong>
      {props.description ? (
        <p style={{ color: theme.colors.ink2, ...TYPE.body, margin: 0 }}>
          {props.description}
        </p>
      ) : null}
      {props.actionLabel && props.onAction ? (
        <div style={{ marginTop: 8 }}>
          <Button onClick={props.onAction}>{props.actionLabel}</Button>
        </div>
      ) : null}
    </div>
  );
}
