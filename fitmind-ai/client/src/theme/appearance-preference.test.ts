import { describe, expect, it } from "vitest";

import {
  getAppearanceLabel,
  parseAppearancePreference,
  resolveIsDark,
} from "./appearance-preference";

describe("appearance preference", () => {
  it("reads only light and dark as fixed choices", () => {
    expect(parseAppearancePreference("light")).toBe("light");
    expect(parseAppearancePreference("dark")).toBe("dark");
    expect(parseAppearancePreference(null)).toBe("system");
    expect(parseAppearancePreference("system")).toBe("system");
    expect(parseAppearancePreference("Dark")).toBe("system");
    expect(parseAppearancePreference("")).toBe("system");
  });

  it("follows the system only for 跟随系统", () => {
    expect(resolveIsDark("system", true)).toBe(true);
    expect(resolveIsDark("system", false)).toBe(false);
    expect(resolveIsDark("dark", false)).toBe(true);
    expect(resolveIsDark("light", true)).toBe(false);
  });

  it("labels each choice in Chinese", () => {
    expect(getAppearanceLabel("system")).toBe("跟随系统");
    expect(getAppearanceLabel("light")).toBe("浅色");
    expect(getAppearanceLabel("dark")).toBe("深色");
  });
});
