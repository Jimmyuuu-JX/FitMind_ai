/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  APPEARANCE_STORAGE_KEY,
  parseAppearancePreference,
  readAppearancePreference,
  resolveIsDark,
  saveAppearancePreference,
  type AppearancePreference,
} from "./appearance-preference";
import { darkTheme, lightTheme, type Theme } from "./tokens";

export interface ThemeContextValue {
  isDark: boolean;
  /** 跟随系统, or a fixed light or dark chosen in 我的 → 外观. */
  preference: AppearancePreference;
  setPreference: (preference: AppearancePreference) => void;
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
 * Provides the UI theme. By default it follows the system color scheme live;
 * 我的 → 外观 can fix it to light or dark, remembered on this device.
 *
 * @param props - Child tree that should receive the current theme
 * @returns Theme provider wrapper
 */
export function ThemeProvider(props: ThemeProviderProps) {
  const [systemDark, setSystemDark] = useState(readSystemDark);
  const [preference, setPreferenceState] = useState(readAppearancePreference);
  const isDark = resolveIsDark(preference, systemDark);
  const theme = isDark ? darkTheme : lightTheme;

  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      return;
    }

    const query = window.matchMedia(DARK_QUERY);
    const onChange = () => setSystemDark(query.matches);
    query.addEventListener("change", onChange);

    return () => query.removeEventListener("change", onChange);
  }, []);

  // Another open tab of the app changed the setting.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === APPEARANCE_STORAGE_KEY || event.key === null) {
        setPreferenceState(parseAppearancePreference(event.newValue));
      }
    };
    window.addEventListener("storage", onStorage);

    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const setPreference = useCallback((next: AppearancePreference) => {
    setPreferenceState(next);
    saveAppearancePreference(next);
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
    () => ({ isDark, preference, setPreference, theme }),
    [isDark, preference, setPreference, theme],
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
 * @returns Current theme, mode flag, and the 外观 setting
 */
export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);

  if (!value) {
    throw new Error("useTheme must be used within ThemeProvider.");
  }

  return value;
}
