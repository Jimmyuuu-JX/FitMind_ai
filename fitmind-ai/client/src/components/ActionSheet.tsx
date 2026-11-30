import { useId } from "react";
import { createPortal } from "react-dom";

import { useTheme } from "../theme/ThemeContext";
import { TYPE } from "../theme/tokens";
import { Icon } from "./Icon";
import { useEscapeToClose } from "./layer-stack";
import { presenceTransition, usePresence, type Presence } from "./motion";

export interface ActionSheetProps {
  children: React.ReactNode;
  /**
   * Whether tapping the scrim or pressing Escape closes the sheet. Turn it
   * off while the sheet's own close is unavailable (e.g. saving).
   */
  closeOnBackdrop?: boolean | undefined;
  description?: string | undefined;
  footer?: React.ReactNode | undefined;
  onClose: () => void;
  open: boolean;
  showCloseButton?: boolean | undefined;
  title: string;
  tone?: "default" | "danger" | undefined;
}

type ThemeValue = ReturnType<typeof useTheme>["theme"];

/**
 * Bottom sheet (docs/UI_SPEC.md 3.4): slides up in 320ms, leaves in 220ms,
 * 28px top corners, grab handle, scrim behind. Escape closes it when it is
 * the frontmost sheet and the scrim would.
 *
 * @param props - Sheet content, close behavior, and optional footer actions
 * @returns Portal-mounted action sheet
 */
export function ActionSheet(props: ActionSheetProps) {
  const { theme } = useTheme();
  const titleId = useId();
  const presence = usePresence(props.open);
  const closeOnBackdrop = props.closeOnBackdrop ?? true;

  useEscapeToClose(props.open, closeOnBackdrop ? props.onClose : null);

  if (!presence.isMounted) {
    return null;
  }

  return createPortal(
    <div
      aria-labelledby={titleId}
      aria-modal="true"
      onClick={() => {
        if (closeOnBackdrop) {
          props.onClose();
        }
      }}
      role="dialog"
      style={backdropStyle(theme, presence)}
    >
      <section
        onClick={(event) => event.stopPropagation()}
        style={sheetStyle(theme, presence)}
      >
        <div aria-hidden="true" style={grabStyle(theme)} />
        <header style={headerStyle}>
          <div style={headerTitleRowStyle}>
            <h2 id={titleId} style={titleStyle(theme, props.tone)}>
              {props.title}
            </h2>
            {props.showCloseButton ? (
              <button
                aria-label="关闭"
                onClick={props.onClose}
                style={closeButtonStyle(theme)}
                title="关闭"
                type="button"
              >
                <Icon name="x" size={18} />
              </button>
            ) : null}
          </div>
          {props.description ? (
            <p style={descriptionStyle(theme)}>{props.description}</p>
          ) : null}
        </header>

        <div style={bodyStyle}>{props.children}</div>

        {props.footer ? (
          <footer style={footerStyle(theme)}>{props.footer}</footer>
        ) : null}
      </section>
    </div>,
    document.body,
  );
}

const headerTitleRowStyle: React.CSSProperties = {
  alignItems: "center",
  display: "flex",
  gap: 12,
  justifyContent: "space-between",
};

function closeButtonStyle(theme: ThemeValue): React.CSSProperties {
  return {
    alignItems: "center",
    backgroundColor: theme.colors.sunk,
    border: "none",
    borderRadius: theme.radius.control,
    color: theme.colors.ink2,
    cursor: "pointer",
    display: "flex",
    flex: "0 0 auto",
    height: 44,
    justifyContent: "center",
    padding: 0,
    width: 44,
  };
}

function backdropStyle(
  theme: ThemeValue,
  presence: Presence,
): React.CSSProperties {
  return {
    opacity: presence.isVisible ? 1 : 0,
    transition: presenceTransition(presence, ["opacity"]),
    alignItems: "end",
    backgroundColor: theme.colors.scrim,
    bottom: 0,
    display: "flex",
    justifyContent: "center",
    left: 0,
    padding: "16px 0 0",
    position: "fixed",
    right: 0,
    top: 0,
    zIndex: 2147483647,
  };
}

function sheetStyle(
  theme: ThemeValue,
  presence: Presence,
): React.CSSProperties {
  return {
    transform: presence.isVisible ? "translateY(0)" : "translateY(100%)",
    transition: presenceTransition(presence, ["transform"]),
    backgroundColor: theme.colors.bg,
    borderRadius: `${theme.radius.sheet}px ${theme.radius.sheet}px 0 0`,
    boxShadow: theme.shadows.float,
    color: theme.colors.ink,
    display: "flex",
    flexDirection: "column",
    maxHeight: "min(720px, calc(100dvh - 16px))",
    maxWidth: 430,
    minHeight: 0,
    overflow: "hidden",
    width: "min(430px, 100%)",
  };
}

function grabStyle(theme: ThemeValue): React.CSSProperties {
  return {
    alignSelf: "center",
    backgroundColor: theme.colors.lineStrong,
    borderRadius: theme.radius.full,
    flex: "0 0 auto",
    height: 5,
    marginTop: 8,
    width: 36,
  };
}

const headerStyle: React.CSSProperties = {
  flex: "0 0 auto",
  padding: "12px 20px 8px",
};

function titleStyle(
  theme: ThemeValue,
  tone: ActionSheetProps["tone"],
): React.CSSProperties {
  return {
    color: tone === "danger" ? theme.colors.danger : theme.colors.ink,
    ...TYPE.conclusion,
    margin: 0,
  };
}

function descriptionStyle(theme: ThemeValue): React.CSSProperties {
  return {
    color: theme.colors.ink3,
    ...TYPE.caption,
    margin: "6px 0 0",
  };
}

const bodyStyle: React.CSSProperties = {
  display: "grid",
  flex: "1 1 auto",
  gap: 12,
  minHeight: 0,
  overflowY: "auto",
  padding: "8px 20px 20px",
  WebkitOverflowScrolling: "touch",
};

function footerStyle(theme: ThemeValue): React.CSSProperties {
  return {
    backgroundColor: theme.colors.bg,
    borderTop: `1px solid ${theme.colors.line}`,
    flex: "0 0 auto",
    padding: "12px 20px calc(16px + env(safe-area-inset-bottom, 0px))",
  };
}
