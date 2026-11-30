import React from "react";

import { lightTheme } from "../theme/tokens";

// Rendered outside ThemeProvider, so it reads the light theme directly.
const colors = lightTheme.colors;

interface AppErrorBoundaryState {
  hasError: boolean;
}

/** Keeps one unexpected render error from leaving the user on a blank screen. */
export class AppErrorBoundary extends React.Component<
  React.PropsWithChildren,
  AppErrorBoundaryState
> {
  public state: AppErrorBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  public componentDidCatch(error: unknown): void {
    console.error("FitMind render error", error);
  }

  public render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <main style={fallbackStyle}>
        <section style={fallbackCardStyle}>
          <strong style={fallbackTitleStyle}>页面暂时无法显示</strong>
          <p style={fallbackCopyStyle}>
            已经保存的训练和记录都还在，刷新页面就能接着用。还没保存的内容（比如正在记的训练）刷新后不会保留。
          </p>
          <button
            onClick={() => window.location.reload()}
            style={reloadButtonStyle}
            type="button"
          >
            刷新页面
          </button>
        </section>
      </main>
    );
  }
}

const fallbackStyle: React.CSSProperties = {
  background: colors.bg,
  color: colors.ink,
  display: "grid",
  minHeight: "100vh",
  padding: 24,
  placeItems: "center",
};

const fallbackCardStyle: React.CSSProperties = {
  background: colors.card,
  border: `1px solid ${colors.line}`,
  borderRadius: lightTheme.radius.card,
  display: "grid",
  gap: 12,
  maxWidth: 420,
  padding: 24,
  width: "100%",
};

const fallbackTitleStyle: React.CSSProperties = { fontSize: 18 };
const fallbackCopyStyle: React.CSSProperties = {
  color: colors.ink2,
  lineHeight: 1.7,
  margin: 0,
};
const reloadButtonStyle: React.CSSProperties = {
  background: colors.primary,
  border: "none",
  borderRadius: lightTheme.radius.control,
  color: colors.onPrimary,
  cursor: "pointer",
  fontSize: 15,
  fontWeight: 600,
  minHeight: 44,
  padding: "0 16px",
};
