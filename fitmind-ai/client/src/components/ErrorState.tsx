import { useTheme } from "../theme/ThemeContext";
import { TYPE } from "../theme/tokens";
import { Button } from "./Button";

export interface ErrorStateProps {
  message?: string | undefined;
  onRetry: () => void;
}

/**
 * Plain-language failure that says the data is safe and offers a retry
 * (docs/UI_SPEC.md 3.9).
 *
 * @param props - Optional message override and retry handler
 * @returns Error block
 */
export function ErrorState(props: ErrorStateProps) {
  const { theme } = useTheme();

  return (
    <div
      role="alert"
      style={{
        display: "grid",
        gap: 12,
        justifyItems: "center",
        padding: "24px 20px",
        textAlign: "center",
      }}
    >
      <p style={{ color: theme.colors.ink2, ...TYPE.body, margin: 0 }}>
        {props.message ??
          "可能是网络不太稳。你的训练记录都还在，再试一次就好。"}
      </p>
      <Button onClick={props.onRetry} variant="secondary">
        再试一次
      </Button>
    </div>
  );
}
