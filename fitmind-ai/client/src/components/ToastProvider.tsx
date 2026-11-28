/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { useTheme } from "../theme/ThemeContext";
import { TYPE } from "../theme/tokens";
import { presenceTransition, usePresence } from "./motion";

export interface ToastOptions {
  actionLabel: string;
  onAction: () => void;
}

export interface ToastContextValue {
  /**
   * Shows one toast; a new call replaces the current one. With an action the
   * toast stays 5s and the action runs once, immediately, then dismisses it.
   * Returns the toast's id for {@link ToastContextValue.dismissToast}.
   */
  showToast: (message: string, options?: ToastOptions | undefined) => number;
  /**
   * Takes down the toast with this id if it is still the one showing, e.g.
   * an undo whose page has closed; a newer toast stays.
   */
  dismissToast: (id: number) => void;
  /**
   * A page that covers the tab bar with its own bottom bar reports where the
   * toast should sit instead (px from the viewport bottom); null puts it
   * back above the tab bar.
   */
  setBottomOffset: (offset: number | null) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

/** docs/UI_SPEC.md 3.5: plain notices clear after 2.2s, actionable ones after 5s. */
const NOTICE_DURATION_MS = 2200;
const ACTION_DURATION_MS = 5000;

interface ToastState {
  message: string;
  options: ToastOptions | undefined;
}

export interface ToastProviderProps {
  children: React.ReactNode;
}

/**
 * App-wide toast layer (docs/UI_SPEC.md 3.5): a floating bar above the bottom
 * navigation that slides up from below.
 *
 * @param props - Subtree that can raise toasts
 * @returns Provider with the toast layer mounted at the document root
 */
export function ToastProvider(props: ToastProviderProps) {
  const { theme } = useTheme();
  const [toast, setToast] = useState<ToastState | null>(null);
  const [open, setOpen] = useState(false);
  const [bottomOffset, setBottomOffset] = useState<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const lastIdRef = useRef(0);
  /** The id of the toast on screen, null once it is going away. */
  const shownIdRef = useRef<number | null>(null);
  const presence = usePresence(open);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const showToast = useCallback(
    (message: string, options?: ToastOptions | undefined) => {
      const id = lastIdRef.current + 1;

      lastIdRef.current = id;
      shownIdRef.current = id;
      clearTimer();
      setToast({ message, options });
      setOpen(true);
      timerRef.current = window.setTimeout(
        () => {
          shownIdRef.current = null;
          setOpen(false);
          timerRef.current = null;
        },
        options ? ACTION_DURATION_MS : NOTICE_DURATION_MS,
      );

      return id;
    },
    [clearTimer],
  );

  const dismissToast = useCallback(
    (id: number) => {
      if (shownIdRef.current !== id) {
        return;
      }

      shownIdRef.current = null;
      clearTimer();
      setOpen(false);
    },
    [clearTimer],
  );

  const runAction = useCallback(() => {
    shownIdRef.current = null;
    clearTimer();
    setOpen(false);
    toast?.options?.onAction();
  }, [clearTimer, toast]);

  return (
    <ToastContext value={{ dismissToast, setBottomOffset, showToast }}>
      {props.children}
      {toast === null || !presence.isMounted
        ? null
        : createPortal(
            <div
              aria-live="polite"
              role="status"
              style={{
                alignItems: "center",
                backgroundColor: theme.colors.float,
                borderRadius: theme.radius.card,
                bottom:
                  bottomOffset !== null
                    ? `${bottomOffset}px`
                    : "calc(84px + env(safe-area-inset-bottom, 0px) + 12px)",
                boxShadow: theme.shadows.float,
                color: theme.colors.onFloat,
                display: "flex",
                gap: 8,
                left: "50%",
                maxWidth: "min(390px, calc(100% - 40px))",
                minHeight: 52,
                opacity: presence.isVisible ? 1 : 0,
                padding: toast.options ? "4px 4px 4px 16px" : "12px 16px",
                position: "fixed",
                transform: presence.isVisible
                  ? "translate(-50%, 0)"
                  : "translate(-50%, 24px)",
                transition: presenceTransition(presence),
                // Above the bottom bar and the slide-up pages (1000, the
                // training page's notes page 1100), so their 撤销 shows;
                // below the action sheets.
                zIndex: 1500,
                ...TYPE.body,
              }}
            >
              <span style={{ flex: "1 1 auto" }}>{toast.message}</span>
              {toast.options ? (
                <button
                  onClick={runAction}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: theme.colors.onFloat,
                    cursor: "pointer",
                    flex: "0 0 auto",
                    ...TYPE.body,
                    fontWeight: 600,
                    minHeight: 44,
                    padding: "0 12px",
                  }}
                  type="button"
                >
                  {toast.options.actionLabel}
                </button>
              ) : null}
            </div>,
            document.body,
          )}
    </ToastContext>
  );
}

/**
 * Reads the toast action.
 *
 * @returns The toast context value
 * @throws When called outside {@link ToastProvider}
 */
export function useToast(): ToastContextValue {
  const value = use(ToastContext);

  if (!value) {
    throw new Error("useToast must be used inside a ToastProvider.");
  }

  return value;
}
