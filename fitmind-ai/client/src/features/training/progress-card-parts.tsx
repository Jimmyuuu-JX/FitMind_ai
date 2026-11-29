import type { ReactNode } from "react";

import { ErrorState } from "../../components/ErrorState";
import { MOTION, usePrefersReducedMotion } from "../../components/motion";
import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";

/**
 * Pieces shared by the three 进展 cards: the small card name above the
 * conclusion, the in-card failure, and the fade used when content changes.
 */

export const PROGRESS_FAILURE_MESSAGE =
  "没加载出来。你的训练记录都还在，再试一次就好。";

/** The card's name in `caption` above its conclusion. */
export function CardEyebrow(props: { children: ReactNode }) {
  const { theme } = useTheme();

  return (
    <span style={{ ...TYPE.caption, color: theme.colors.ink3 }}>
      {props.children}
    </span>
  );
}

/** The conclusion line: `conclusion` type, the card's heading. */
export function CardConclusion(props: { children: ReactNode }) {
  const { theme } = useTheme();

  return (
    <h2 style={{ ...TYPE.conclusion, color: theme.colors.ink, margin: 0 }}>
      {props.children}
    </h2>
  );
}

/** 没加载出来 + 再试一次, inside the card; retries only this card. */
export function CardFailure(props: { onRetry: () => void }) {
  return (
    <ErrorState message={PROGRESS_FAILURE_MESSAGE} onRetry={props.onRetry} />
  );
}

/**
 * Wraps content that is swapped (another exercise, another range) so the new
 * content fades in. Keyed by the caller; switches directly under
 * `prefers-reduced-motion`.
 */
export function FadeIn(props: { children: ReactNode }) {
  const reducedMotion = usePrefersReducedMotion();

  return (
    <div
      style={{
        animation: reducedMotion
          ? undefined
          : `fmViewIn ${MOTION.quickMs}ms ${MOTION.standard} both`,
        display: "grid",
        gap: 16,
      }}
    >
      {props.children}
    </div>
  );
}
