import { describe, expect, it } from "vitest";

import { getFeedbackSourceRoute } from "./app-navigation";

describe("getFeedbackSourceRoute", () => {
  it("gives every page its own route", () => {
    expect(getFeedbackSourceRoute("training")).toBe("/training");
    expect(getFeedbackSourceRoute("history")).toBe("/history");
    expect(getFeedbackSourceRoute("analysis")).toBe("/analysis");
    expect(getFeedbackSourceRoute("assistant")).toBe("/assistant");
    expect(getFeedbackSourceRoute("profile")).toBe("/profile");
  });
});
