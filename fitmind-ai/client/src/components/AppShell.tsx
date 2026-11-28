import type { AppTabKey } from "../app-navigation";

import { useTheme } from "../theme/ThemeContext";
import { TYPE } from "../theme/tokens";
import { Icon, type IconName } from "./Icon";
import { MOTION } from "./motion";

export type { AppTabKey } from "../app-navigation";

export interface AppShellProps {
  activeTab: AppTabKey;
  children: React.ReactNode;
  onSelectTab: (tab: AppTabKey) => void;
  secondaryAction?: React.ReactNode | undefined;
  subtitle: string;
}

type ThemeValue = ReturnType<typeof useTheme>["theme"];

/**
 * Transitional shell for batch 1: new colors, no theme switch. Batch 2
 * replaces it with the four-tab navigation.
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
        paddingBottom: "calc(92px + env(safe-area-inset-bottom, 0px))",
        width: "100%",
      }}
    >
      <header
        style={{
          backgroundColor: theme.colors.bg,
          borderBottom: `1px solid ${theme.colors.line}`,
          padding: "max(12px, env(safe-area-inset-top, 0px)) 16px 12px",
          position: "sticky",
          top: 0,
          zIndex: 50,
        }}
      >
        <div
          style={{
            alignItems: "center",
            display: "flex",
            gap: 8,
            justifyContent: "space-between",
          }}
        >
          <div
            style={{
              alignItems: "center",
              display: "flex",
              gap: 10,
              minWidth: 0,
            }}
          >
            <span style={logoStyle(theme)}>
              <Icon name="dumbbell" size={14} />
            </span>
            <div style={{ minWidth: 0 }}>
              <strong
                style={{ display: "block", ...TYPE.body, fontWeight: 600 }}
              >
                FitMind AI
              </strong>
              <span style={{ color: theme.colors.ink3, ...TYPE.small }}>
                {props.subtitle}
              </span>
            </div>
          </div>

          <div
            style={{
              alignItems: "center",
              display: "flex",
              flex: "0 0 auto",
              gap: 8,
            }}
          >
            {props.secondaryAction}
          </div>
        </div>
      </header>

      <main style={{ padding: "12px 16px 0" }}>{props.children}</main>

      <div style={bottomBarStyle}>
        <nav style={navStyle(theme)}>
          <div
            aria-hidden="true"
            style={navPillStyle(theme, props.activeTab)}
          />
          <TabButton
            active={props.activeTab === "training"}
            icon="dumbbell"
            label="训练"
            onClick={() => props.onSelectTab("training")}
          />
          <TabButton
            active={props.activeTab === "history"}
            icon="clock"
            label="历史"
            onClick={() => props.onSelectTab("history")}
          />
          <TabButton
            active={props.activeTab === "profile"}
            icon="user"
            label="个人"
            onClick={() => props.onSelectTab("profile")}
          />
        </nav>

        <button
          aria-label="AI 助手"
          onClick={() => props.onSelectTab("assistant")}
          style={assistantFabStyle(theme, props.activeTab === "assistant")}
          type="button"
        >
          <Icon name="bot" size={26} />
        </button>
      </div>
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
        minHeight: 48,
        minWidth: 0,
        padding: "5px 0",
        position: "relative",
        transition: `color ${MOTION.quickMs}ms ${MOTION.standard}`,
        WebkitTouchCallout: "none",
        WebkitUserSelect: "none",
        userSelect: "none",
      }}
      type="button"
    >
      <Icon name={props.icon} size={20} />
      <span
        style={{
          fontSize: 11,
          fontWeight: props.active ? 600 : 400,
          lineHeight: 1.2,
          whiteSpace: "nowrap",
        }}
      >
        {props.label}
      </span>
    </button>
  );
}

function logoStyle(theme: ThemeValue): React.CSSProperties {
  return {
    alignItems: "center",
    background: theme.colors.primary,
    borderRadius: theme.radius.control,
    color: theme.colors.onPrimary,
    display: "flex",
    flex: "0 0 30px",
    height: 30,
    justifyContent: "center",
    width: 30,
  };
}

/** Fixed bottom row that holds the tab nav (left) and the assistant button (right). */
const bottomBarStyle: React.CSSProperties = {
  alignItems: "flex-end",
  bottom: "max(10px, env(safe-area-inset-bottom, 0px))",
  display: "flex",
  gap: 12,
  left: "50%",
  maxWidth: 406,
  position: "fixed",
  transform: "translateX(-50%)",
  width: "calc(100% - 24px)",
  zIndex: 300,
};

function navStyle(theme: ThemeValue): React.CSSProperties {
  return {
    backgroundColor: theme.colors.card,
    border: `1px solid ${theme.colors.line}`,
    borderRadius: theme.radius.card,
    display: "grid",
    flex: "1 1 auto",
    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
    minWidth: 0,
    padding: "7px 6px",
    position: "relative",
  };
}

function assistantFabStyle(
  theme: ThemeValue,
  isAssistantActive: boolean,
): React.CSSProperties {
  return {
    alignItems: "center",
    background: isAssistantActive ? theme.colors.primary : theme.colors.card,
    border: `1px solid ${isAssistantActive ? theme.colors.primary : theme.colors.lineStrong}`,
    borderRadius: "50%",
    boxShadow: theme.shadows.float,
    color: isAssistantActive ? theme.colors.onPrimary : theme.colors.primary,
    cursor: "pointer",
    display: "flex",
    flex: "0 0 62px",
    height: 62,
    justifyContent: "center",
    marginBottom: 6,
    width: 62,
  };
}

const NAV_TAB_ORDER: AppTabKey[] = ["training", "history", "profile"];

function navPillStyle(
  theme: ThemeValue,
  activeTab: AppTabKey,
): React.CSSProperties {
  const activeIndex = Math.max(0, NAV_TAB_ORDER.indexOf(activeTab));

  return {
    background: theme.colors.primarySoft,
    borderRadius: theme.radius.control,
    height: "calc(100% - 14px)",
    left: 6,
    opacity: NAV_TAB_ORDER.includes(activeTab) ? 1 : 0,
    pointerEvents: "none",
    position: "absolute",
    top: 7,
    transform: `translateX(${activeIndex * 100}%)`,
    transition: `transform ${MOTION.quickMs}ms ${MOTION.standard}, opacity ${MOTION.quickMs}ms ${MOTION.standard}`,
    width: "calc((100% - 12px) / 3)",
  };
}
