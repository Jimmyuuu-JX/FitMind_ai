import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { darkTheme, lightTheme, type ThemeColors } from "./tokens";

const source = readFileSync(
  new URL("../../../ios/Shared/Palette.swift", import.meta.url),
  "utf8",
);
const swiftColors = [
  ...source.matchAll(
    /static let (\w+) = Color\(light: 0x([0-9A-F]{6}), dark: 0x([0-9A-F]{6})\)/gu,
  ),
].map(([, name, light, dark]) => ({
  dark: `#${dark}`,
  light: `#${light}`,
  name: name as keyof ThemeColors,
}));

describe("iOS palette", () => {
  it("reads every color declared in Palette.swift", () => {
    expect(swiftColors.length).toBeGreaterThan(0);
    expect(swiftColors).toHaveLength(source.match(/static let/gu)?.length ?? 0);
  });

  it.each(swiftColors)("$name matches tokens.ts", ({ dark, light, name }) => {
    expect({ dark, light }).toEqual({
      dark: darkTheme.colors[name],
      light: lightTheme.colors[name],
    });
  });
});
