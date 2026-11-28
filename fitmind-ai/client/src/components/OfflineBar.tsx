import { useSyncExternalStore } from "react";

import { useTheme } from "../theme/ThemeContext";
import { TYPE } from "../theme/tokens";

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
 * Top strip shown while the browser is offline (docs/UI_SPEC.md 3.9). The
 * copy promises nothing beyond keeping the draft: offline sync is not built.
 *
 * @returns The bar, or null while online
 */
export function OfflineBar() {
  const { theme } = useTheme();
  const online = useSyncExternalStore(subscribe, getSnapshot, () => true);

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
        padding: "8px 20px",
        textAlign: "center",
      }}
    >
      没有网络。可以接着记，联网后再保存
    </div>
  );
}
