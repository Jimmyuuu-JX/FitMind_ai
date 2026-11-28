import type { CSSProperties } from "react";

/**
 * Colors of one theme. Values live in `lightTheme` / `darkTheme` below and
 * mirror docs/UI_SPEC.md 1.1; components read them through `useTheme()`.
 */
export interface ThemeColors {
  /** Page background, sheets. */
  bg: string;
  /** Cards, inputs. */
  card: string;
  /** Secondary buttons, number cells, skeletons. */
  sunk: string;
  /** One level below `sunk` (pressed, disabled fill). */
  sunkStrong: string;
  /** Hairlines and list dividers. */
  line: string;
  /** Outlines, dashed empty slots, grab handle. */
  lineStrong: string;
  ink: string;
  ink2: string;
  ink3: string;
  /** Icons only; never text. */
  ink4: string;
  primary: string;
  onPrimary: string;
  primarySoft: string;
  /** Completion, celebration, coach reminders only. */
  sun: string;
  onSun: string;
  sunSoft: string;
  onSunSoft: string;
  /** Mascot accents only; never text. */
  blush: string;
  ok: string;
  onOk: string;
  okSoft: string;
  onOkSoft: string;
  danger: string;
  dangerSoft: string;
  /** Floating surfaces: rest bar, toast. */
  float: string;
  onFloat: string;
  onFloat2: string;
  floatButton: string;
  scrim: string;
  tabBar: string;
}

export type TrainingTypeKey = "push" | "pull" | "upper" | "leg" | "other";

export interface TrainingTypeColors {
  /** Calendar dot and type marker. */
  dot: string;
  tagBg: string;
  tagText: string;
}

/** All sizes are numbers in px. */
export interface ThemeRadius {
  sheet: number;
  card: number;
  button: number;
  control: number;
  full: number;
}

export interface ThemeSpacing {
  xs: number;
  sm: number;
  md: number;
  lg: number;
  xl: number;
  xxl: number;
  xxxl: number;
}

export interface ThemeFonts {
  body: string;
  mono: string;
}

export interface ThemeShadows {
  /** The one lifted card per screen. */
  raised: string;
  /** Floating surfaces: rest bar, toast, sheet. */
  float: string;
}

export interface Theme {
  colors: ThemeColors;
  fonts: ThemeFonts;
  isDark: boolean;
  radius: ThemeRadius;
  shadows: ThemeShadows;
  spacing: ThemeSpacing;
  trainingTypes: Record<TrainingTypeKey, TrainingTypeColors>;
}

const sharedFonts: ThemeFonts = {
  body: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif',
  mono: "'SF Mono', 'Menlo', 'Consolas', monospace",
};

const sharedRadius: ThemeRadius = {
  sheet: 28,
  card: 20,
  button: 16,
  control: 12,
  full: 999,
};

const sharedSpacing: ThemeSpacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
};

export type TypeKey =
  | "title"
  | "number"
  | "conclusion"
  | "heading"
  | "row"
  | "body"
  | "caption"
  | "small";

export interface TypeStyle {
  fontSize: number;
  /** A px string: a bare number would be a unitless multiplier in CSS. */
  lineHeight: string;
  fontWeight: number;
}

/** Type scale from docs/UI_SPEC.md 1.2; spread into a style object. */
export const TYPE: Record<TypeKey, TypeStyle> = {
  title: { fontSize: 30, lineHeight: "36px", fontWeight: 700 },
  number: { fontSize: 24, lineHeight: "30px", fontWeight: 700 },
  conclusion: { fontSize: 20, lineHeight: "26px", fontWeight: 700 },
  heading: { fontSize: 17, lineHeight: "24px", fontWeight: 600 },
  row: { fontSize: 16, lineHeight: "22px", fontWeight: 400 },
  body: { fontSize: 15, lineHeight: "22px", fontWeight: 400 },
  caption: { fontSize: 13, lineHeight: "18px", fontWeight: 400 },
  small: { fontSize: 12, lineHeight: "16px", fontWeight: 400 },
};

/** Digits line up in columns. */
export const NUMERIC: CSSProperties = { fontVariantNumeric: "tabular-nums" };

export const lightTheme: Theme = {
  isDark: false,
  colors: {
    bg: "#FBF7EF",
    card: "#FFFFFF",
    sunk: "#F3ECDF",
    sunkStrong: "#EAE1D0",
    line: "#EFE8DB",
    lineStrong: "#DCD1BC",
    ink: "#15333A",
    ink2: "#4A6166",
    ink3: "#586C6F",
    ink4: "#7C8D8F",
    primary: "#1D5C66",
    onPrimary: "#FFFFFF",
    primarySoft: "#E3EFEF",
    sun: "#FFD54A",
    onSun: "#15333A",
    sunSoft: "#FFF3C4",
    onSunSoft: "#5F4F16",
    blush: "#F49AAE",
    ok: "#2E7D50",
    onOk: "#FFFFFF",
    okSoft: "#EAF4EC",
    onOkSoft: "#246A42",
    danger: "#B93A2B",
    dangerSoft: "#FBE9E6",
    float: "#15333A",
    onFloat: "#FFFFFF",
    onFloat2: "#B9C9C8",
    floatButton: "rgba(255,255,255,.12)",
    scrim: "rgba(21,51,58,.32)",
    tabBar: "rgba(251,247,239,.94)",
  },
  fonts: sharedFonts,
  radius: sharedRadius,
  shadows: {
    raised: "0 1px 2px rgba(21,51,58,.05), 0 10px 30px rgba(21,51,58,.07)",
    float: "0 12px 30px rgba(21,51,58,.26)",
  },
  spacing: sharedSpacing,
  trainingTypes: {
    push: { dot: "#E8798F", tagBg: "#FDE5EA", tagText: "#8A2E44" },
    pull: { dot: "#1D5C66", tagBg: "#E3EFEF", tagText: "#1D5C66" },
    upper: { dot: "#D9A400", tagBg: "#FFF3C4", tagText: "#5F4F16" },
    leg: { dot: "#B9783F", tagBg: "#F3E6D6", tagText: "#7A4A1F" },
    other: { dot: "#7C8D8F", tagBg: "#F3ECDF", tagText: "#4A6166" },
  },
};

export const darkTheme: Theme = {
  isDark: true,
  colors: {
    bg: "#12191A",
    card: "#1A2426",
    sunk: "#243033",
    sunkStrong: "#2C3A3D",
    line: "#263336",
    lineStrong: "#3A4D51",
    ink: "#F3EEE4",
    ink2: "#C5CFCD",
    ink3: "#9FB0AF",
    ink4: "#7F9092",
    primary: "#5FB3BA",
    onPrimary: "#0E2226",
    primarySoft: "#1B3336",
    sun: "#FFD54A",
    onSun: "#15333A",
    sunSoft: "#3A3212",
    onSunSoft: "#F4DE8C",
    blush: "#F49AAE",
    ok: "#6CC08B",
    onOk: "#0E2226",
    okSoft: "#1C3327",
    onOkSoft: "#8FD6A8",
    danger: "#F0897A",
    dangerSoft: "#3A1F1B",
    float: "#2D3D40",
    onFloat: "#F3EEE4",
    onFloat2: "#A9B8B7",
    floatButton: "rgba(255,255,255,.10)",
    scrim: "rgba(0,0,0,.55)",
    tabBar: "rgba(18,25,26,.94)",
  },
  fonts: sharedFonts,
  radius: sharedRadius,
  shadows: {
    raised: "0 0 0 1px #263336",
    float: "0 12px 30px rgba(0,0,0,.5)",
  },
  spacing: sharedSpacing,
  trainingTypes: {
    push: { dot: "#F08BA0", tagBg: "#40222B", tagText: "#F4A9B9" },
    pull: { dot: "#5FB3BA", tagBg: "#1B3336", tagText: "#8ED0D6" },
    upper: { dot: "#E5B62A", tagBg: "#3A3212", tagText: "#F4DE8C" },
    leg: { dot: "#D9A06A", tagBg: "#3A2C1E", tagText: "#E9C29A" },
    other: { dot: "#7F9092", tagBg: "#243033", tagText: "#C5CFCD" },
  },
};

export type SemanticTone =
  | "accent"
  | "success"
  | "warning"
  | "danger"
  | "neutral";

/**
 * Soft background plus readable text for one semantic tone
 * (docs/UI_SPEC.md 1.1, "语义提示").
 *
 * @param theme - Active theme
 * @param tone - Semantic tone
 * @returns Background, border (same as background) and text colors
 */
export function getToneColors(
  theme: Theme,
  tone: SemanticTone,
): {
  background: string;
  border: string;
  text: string;
} {
  const { colors } = theme;

  switch (tone) {
    case "accent":
      return soft(colors.primarySoft, colors.primary);
    case "success":
      return soft(colors.okSoft, colors.onOkSoft);
    case "warning":
      return soft(colors.sunSoft, colors.onSunSoft);
    case "danger":
      return soft(colors.dangerSoft, colors.danger);
    case "neutral":
      return soft(colors.sunk, colors.ink2);
  }
}

function soft(background: string, text: string) {
  return { background, border: background, text };
}

/**
 * Hex color with an alpha channel, for the rare place that needs a
 * translucent value.
 *
 * @param hex - `#rrggbb` color
 * @param alpha - Opacity between 0 and 1
 * @returns An `rgba()` string
 */
export function withAlpha(hex: string, alpha: number): string {
  const normalized = hex.replace("#", "");
  const safeAlpha = Math.max(0, Math.min(alpha, 1));
  const red = Number.parseInt(normalized.slice(0, 2), 16);
  const green = Number.parseInt(normalized.slice(2, 4), 16);
  const blue = Number.parseInt(normalized.slice(4, 6), 16);

  return `rgba(${red}, ${green}, ${blue}, ${safeAlpha.toFixed(2)})`;
}
