import type { AppTabKey } from "../app-navigation";

import { useTheme } from "../theme/ThemeContext";
import { Icon, type IconName } from "./Icon";
import { MOTION } from "./motion";
import { OfflineBar } from "./OfflineBar";

export type { AppTabKey } from "../app-navigation";

export interface AppShellProps {
  activeTab: AppTabKey;
  children: React.ReactNode;
  /** The offline bar's text on every main page (docs/UI_SPEC.md 3.9). */
  offlineMessage: string;
  onSelectTab: (tab: AppTabKey) => void;
}

type ThemeValue = ReturnType<typeof useTheme>["theme"];

/** Height of the bottom navigation, including the safe-area padding. */
const TAB_BAR_HEIGHT = "calc(84px + env(safe-area-inset-bottom, 0px))";

const TABS: ReadonlyArray<{ icon: IconName; key: AppTabKey; label: string }> = [
  { icon: "today", key: "training", label: "今天" },
  { icon: "calendar", key: "history", label: "记录" },
  { icon: "trend", key: "analysis", label: "进展" },
  { icon: "chat", key: "assistant", label: "教练" },
];

/**
 * App frame (docs/UI_SPEC.md 2.1, 2.3): centered 430px content with 20px page
 * margins and the four-tab bottom navigation. Pages draw their own headers;
 * 我的 is not a tab and leaves every tab unselected. While offline one bar
 * sits above whichever page is showing.
 *
 * @param props - Active page, page content and the tab handler
 * @returns App shell
 */
export function AppShell(props: AppShellProps) {
  const { theme } = useTheme();

  return (
    <div
      style={{
        backgroundColor: theme.colors.bg,
        color: theme.colors.ink,
        margin: "0 auto",
        maxWidth: 430,
        minHeight: "100dvh",
        paddingBottom: TAB_BAR_HEIGHT,
        width: "100%",
      }}
    >
      <OfflineBar atScreenTop message={props.offlineMessage} />
      <main style={{ padding: "0 20px" }}>{props.children}</main>

      <nav aria-label="主导航" style={navStyle(theme)}>
        {TABS.map((tab) => (
          <TabButton
            active={props.activeTab === tab.key}
            icon={tab.icon}
            key={tab.key}
            label={tab.label}
            onClick={() => props.onSelectTab(tab.key)}
          />
        ))}
      </nav>
    </div>
  );
}

interface TabButtonProps {
  active: boolean;
  icon: IconName;
  label: string;
  onClick: () => void;
}

function TabButton(props: TabButtonProps) {
  const { theme } = useTheme();

  return (
    <button
      aria-current={props.active ? "page" : undefined}
      onClick={props.onClick}
      style={{
        alignItems: "center",
        background: "transparent",
        border: "none",
        color: props.active ? theme.colors.primary : theme.colors.ink3,
        cursor: "pointer",
        display: "flex",
        flexDirection: "column",
        gap: 4,
        justifyContent: "center",
        minHeight: 56,
        minWidth: 0,
        padding: 0,
        transition: `color ${MOTION.quickMs}ms ${MOTION.standard}`,
        WebkitTouchCallout: "none",
        WebkitUserSelect: "none",
        userSelect: "none",
      }}
      type="button"
    >
      <Icon name={props.icon} size={24} />
      <span
        style={{
          fontSize: 11,
          fontWeight: props.active ? 600 : 400,
          lineHeight: "14px",
          whiteSpace: "nowrap",
        }}
      >
        {props.label}
      </span>
    </button>
  );
}

function navStyle(theme: ThemeValue): React.CSSProperties {
  return {
    backdropFilter: "saturate(160%) blur(16px)",
    backgroundColor: theme.colors.tabBar,
    borderTop: `1px solid ${theme.colors.line}`,
    bottom: 0,
    boxSizing: "border-box",
    display: "grid",
    gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
    height: TAB_BAR_HEIGHT,
    left: "50%",
    maxWidth: 430,
    paddingBottom: "env(safe-area-inset-bottom, 0px)",
    position: "fixed",
    transform: "translateX(-50%)",
    WebkitBackdropFilter: "saturate(160%) blur(16px)",
    width: "100%",
    zIndex: 300,
  };
}
