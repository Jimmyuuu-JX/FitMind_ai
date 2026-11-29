import { useEffect, useState } from "react";

/** A first load that is back within this long shows no skeleton (docs/UI_SPEC.md 5). */
export const SKELETON_DELAY_MS = 300;

/**
 * True only once `active` has stayed true for `delayMs`, so a fast response
 * never flashes a placeholder.
 *
 * @param active - Whether something is loading
 * @param delayMs - How long to wait before showing the placeholder
 * @returns Whether the placeholder should be on screen
 */
export function useDelayedFlag(active: boolean, delayMs: number): boolean {
  const [elapsed, setElapsed] = useState(false);

  useEffect(() => {
    if (!active) {
      return;
    }

    const timer = setTimeout(() => setElapsed(true), delayMs);

    return () => {
      clearTimeout(timer);
      setElapsed(false);
    };
  }, [active, delayMs]);

  return active && elapsed;
}
