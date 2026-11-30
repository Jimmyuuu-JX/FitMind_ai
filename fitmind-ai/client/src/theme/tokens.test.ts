import { describe, expect, it } from "vitest";

import { darkTheme, getToneColors, lightTheme, withAlpha } from "./tokens";

const MIN_TEXT_CONTRAST = 4.5;

const SPEC_COLOR_KEYS = [
  "bg",
  "card",
  "sunk",
  "sunkStrong",
  "line",
  "lineStrong",
  "ink",
  "ink2",
  "ink3",
  "ink4",
  "primary",
  "onPrimary",
  "primarySoft",
  "sun",
  "onSun",
  "sunSoft",
  "onSunSoft",
  "blush",
  "ok",
  "onOk",
  "okSoft",
  "onOkSoft",
  "danger",
  "dangerSoft",
  "float",
  "onFloat",
  "onFloat2",
  "floatButton",
  "scrim",
  "tabBar",
].sort();

/** WCAG 2.x relative luminance of a `#rrggbb` color. */
function luminance(hex: string): number {
  expect(hex).toMatch(/^#[0-9a-fA-F]{6}$/);
  const value = hex.replace("#", "");
  const channel = (offset: number) => {
    const s = Number.parseInt(value.slice(offset, offset + 2), 16) / 255;

    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };

  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

function contrast(foreground: string, background: string): number {
  const a = luminance(foreground);
  const b = luminance(background);

  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const themes = [
  ["light", lightTheme],
  ["dark", darkTheme],
] as const;

describe.each(themes)("%s theme", (_name, theme) => {
  const { colors } = theme;

  it("has exactly the fields of the design spec", () => {
    expect(Object.keys(colors).sort()).toEqual(SPEC_COLOR_KEYS);
  });

  it("keeps text contrast at 4.5:1 or better", () => {
    const pairs: Array<[string, string, string]> = [];

    for (const ink of ["ink", "ink2", "ink3"] as const) {
      for (const surface of ["bg", "card", "sunk"] as const) {
        pairs.push([ink, colors[ink], colors[surface]]);
      }
    }

    // Tappable text and selected chips are drawn in primary.
    for (const surface of ["bg", "card", "sunk", "primarySoft"] as const) {
      pairs.push([`primary on ${surface}`, colors.primary, colors[surface]]);
    }

    pairs.push(["onPrimary on primary", colors.onPrimary, colors.primary]);
    pairs.push(["onSunSoft on sunSoft", colors.onSunSoft, colors.sunSoft]);
    pairs.push(["onOkSoft on okSoft", colors.onOkSoft, colors.okSoft]);
    pairs.push(["danger on bg", colors.danger, colors.bg]);
    pairs.push(["danger on card", colors.danger, colors.card]);
    pairs.push(["danger on dangerSoft", colors.danger, colors.dangerSoft]);
    pairs.push(["onFloat on float", colors.onFloat, colors.float]);
    pairs.push(["onFloat2 on float", colors.onFloat2, colors.float]);

    for (const [type, { tagText, tagBg }] of Object.entries(
      theme.trainingTypes,
    )) {
      pairs.push([`${type} tag`, tagText, tagBg]);
    }

    for (const [label, foreground, background] of pairs) {
      expect(
        contrast(foreground, background),
        `${label}: ${foreground} on ${background}`,
      ).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    }
  });

  it("defines the five training types", () => {
    expect(Object.keys(theme.trainingTypes).sort()).toEqual([
      "leg",
      "other",
      "pull",
      "push",
      "upper",
    ]);
  });
});

describe("getToneColors", () => {
  it("maps tones to the spec's soft pairs", () => {
    const light = lightTheme.colors;

    expect(getToneColors(lightTheme, "accent")).toMatchObject({
      background: light.primarySoft,
      text: light.primary,
    });
    expect(getToneColors(lightTheme, "success")).toMatchObject({
      background: light.okSoft,
      text: light.onOkSoft,
    });
    expect(getToneColors(lightTheme, "warning")).toMatchObject({
      background: light.sunSoft,
      text: light.onSunSoft,
    });
    expect(getToneColors(lightTheme, "danger")).toMatchObject({
      background: light.dangerSoft,
      text: light.danger,
    });
    expect(getToneColors(lightTheme, "neutral")).toMatchObject({
      background: light.sunk,
      text: light.ink2,
    });
  });
});

describe("withAlpha", () => {
  it("turns a hex color into rgba", () => {
    expect(withAlpha("#15333A", 0.5)).toBe("rgba(21, 51, 58, 0.50)");
  });

  it("clamps alpha into 0..1", () => {
    expect(withAlpha("#FFFFFF", 2)).toBe("rgba(255, 255, 255, 1.00)");
    expect(withAlpha("#FFFFFF", -1)).toBe("rgba(255, 255, 255, 0.00)");
  });
});
