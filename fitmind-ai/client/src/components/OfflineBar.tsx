import { useSyncExternalStore } from "react";

import { useTheme } from "../theme/ThemeContext";
import { TYPE } from "../theme/tokens";
import { createLayerStack, useLayer } from "./layer-stack";

export interface OfflineBarProps {
  /**
   * Pads for the status bar; set it when the bar sits at the very top of the
   * screen rather than under a header that already does.
   */
  atScreenTop?: boolean | undefined;
  /**
   * What still works without a network on this surface. Promise nothing the
   * app cannot do: offline storage and sync are not built.
   */
  message: string;
}

/**
 * Every mounted bar in mount order. A surface opened over another (the
 * training page over the main pages) brings its own bar, and only the
 * frontmost one shows.
 */
const offlineBars = createLayerStack();

function subscribe(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);

  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

function getSnapshot(): boolean {
  return navigator.onLine;
}

/**
 * Top strip shown while the browser is offline (docs/UI_SPEC.md 3.9). It
 * takes its own row, so it never covers content or takes a tap. A bar behind
 * a frontmost one keeps its row but is hidden from sight and from assistive
 * technology, so the page under an overlay does not shift and nothing is
 * announced twice.
 *
 * @param props - The surface's message and whether the bar is at the top edge
 * @returns The bar, or null while online
 */
export function OfflineBar(props: OfflineBarProps) {
  const { theme } = useTheme();
  const online = useSyncExternalStore(subscribe, getSnapshot, () => true);
  const isFront = useLayer(offlineBars);

  if (online) {
    return null;
  }

  return (
    <div
      role="status"
      style={{
        backgroundColor: theme.colors.sunk,
        color: theme.colors.ink2,
        ...TYPE.caption,
        padding: `${
          props.atScreenTop
            ? `calc(${theme.spacing.sm}px + env(safe-area-inset-top, 0px))`
            : `${theme.spacing.sm}px`
        } ${theme.spacing.xl}px ${theme.spacing.sm}px`,
        textAlign: "center",
        visibility: isFront ? "visible" : "hidden",
      }}
    >
      {props.message}
    </div>
  );
}
