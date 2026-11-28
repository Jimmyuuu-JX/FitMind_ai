/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useEffect, useMemo, useState } from "react";

import { darkTheme, lightTheme, type Theme } from "./tokens";

export interface ThemeContextValue {
  isDark: boolean;
  theme: Theme;
}

const DARK_QUERY = "(prefers-color-scheme: dark)";

const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
  children: React.ReactNode;
}

function readSystemDark(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(DARK_QUERY).matches
  );
}

/**
 * Provides the UI theme. The theme follows the system color scheme live;
 * there is no manual switch.
 *
 * @param props - Child tree that should receive the current theme
 * @returns Theme provider wrapper
 */
export function ThemeProvider(props: ThemeProviderProps) {
  const [isDark, setIsDark] = useState(readSystemDark);
  const theme = isDark ? darkTheme : lightTheme;

  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      return;
    }

    const query = window.matchMedia(DARK_QUERY);
    const onChange = () => setIsDark(query.matches);
    query.addEventListener("change", onChange);

    return () => query.removeEventListener("change", onChange);
  }, []);

  // The few values global CSS and the browser chrome need; the colors
  // themselves stay defined once, in tokens.ts.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = isDark ? "dark" : "light";
    root.style.colorScheme = isDark ? "dark" : "light";
    root.style.setProperty("--fm-bg", theme.colors.bg);
    root.style.setProperty("--fm-ink", theme.colors.ink);
    root.style.setProperty("--fm-ink3", theme.colors.ink3);
    root.style.setProperty("--fm-primary", theme.colors.primary);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", theme.colors.bg);
  }, [isDark, theme]);

  const value = useMemo<ThemeContextValue>(
    () => ({ isDark, theme }),
    [isDark, theme],
  );

  return (
    <ThemeContext.Provider value={value}>
      {props.children}
    </ThemeContext.Provider>
  );
}

/**
 * Reads the current frontend theme context.
 *
 * @returns Current theme and mode flag
 */
export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);

  if (!value) {
    throw new Error("useTheme must be used within ThemeProvider.");
  }

  return value;
}
