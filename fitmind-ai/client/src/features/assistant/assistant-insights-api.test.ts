import { describe, expect, it } from "vitest";

import { getToneColors, lightTheme } from "../../theme/tokens";
import {
  getInsightDisplayTone,
  type AssistantInsightTone,
} from "./assistant-insights-api";

describe("getInsightDisplayTone", () => {
  // Every tone the server sends must draw: an unmapped one crashed the whole
  // app after login once the display tones were narrowed.
  const serverTones: AssistantInsightTone[] = [
    "accent",
    "analysis",
    "info",
    "warning",
  ];

  it.each(serverTones)("maps the server tone %s to drawable colors", (tone) => {
    const colors = getToneColors(lightTheme, getInsightDisplayTone(tone));

    expect(colors.text).toMatch(/^#[0-9A-F]{6}$/i);
    expect(colors.background).toMatch(/^#[0-9A-F]{6}$/i);
  });

  it("keeps warnings warning and accents accent", () => {
    expect(getInsightDisplayTone("warning")).toBe("warning");
    expect(getInsightDisplayTone("accent")).toBe("accent");
  });
});
