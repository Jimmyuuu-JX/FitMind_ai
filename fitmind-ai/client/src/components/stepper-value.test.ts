import { describe, expect, it } from "vitest";

import {
  DECIMAL_INPUT_PATTERN,
  INTEGER_INPUT_PATTERN,
  stepNumericValue,
} from "./stepper-value";

describe("stepNumericValue", () => {
  it("steps weight by 2.5 and reps by 1", () => {
    expect(stepNumericValue("100", 2.5)).toBe("102.5");
    expect(stepNumericValue("102.5", -2.5)).toBe("100");
    expect(stepNumericValue("5", 1)).toBe("6");
    expect(stepNumericValue("5", -1)).toBe("4");
  });

  it("treats blank as 0 and never goes below 0", () => {
    expect(stepNumericValue("", 2.5)).toBe("2.5");
    expect(stepNumericValue("", -1)).toBe("0");
    expect(stepNumericValue("1", -2.5)).toBe("0");
  });

  it("stays exact over many decimal steps", () => {
    expect(stepNumericValue("0.1", 0.2)).toBe("0.3");
    expect(stepNumericValue("0.3", -0.1)).toBe("0.2");

    let value = "0";

    for (let index = 0; index < 7; index += 1) {
      value = stepNumericValue(value, 0.1);
    }

    expect(value).toBe("0.7");
  });
});

describe("input patterns", () => {
  it("accept partial decimals and whole numbers only", () => {
    expect(
      ["", "62", "62.", "62.5", "62.25"].every((value) =>
        DECIMAL_INPUT_PATTERN.test(value),
      ),
    ).toBe(true);
    expect(
      ["-1", "62.255", "a", "1e3"].some((value) =>
        DECIMAL_INPUT_PATTERN.test(value),
      ),
    ).toBe(false);
    expect(INTEGER_INPUT_PATTERN.test("12")).toBe(true);
    expect(INTEGER_INPUT_PATTERN.test("1.5")).toBe(false);
  });
});
