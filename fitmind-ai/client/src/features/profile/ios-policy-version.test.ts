import { readFileSync } from "node:fs";

import { expect, it } from "vitest";

import { CURRENT_PRIVACY_POLICY_VERSION } from "../../../../shared/src/consent";

it("the iPhone app asks for consent to the current privacy policy", () => {
  const source = readFileSync(
    new URL(
      "../../../../ios/FitMind/Profile/ProfileModels.swift",
      import.meta.url,
    ),
    "utf8",
  );

  expect(source.match(/static let policyVersion = "([^"]+)"/u)?.[1]).toBe(
    CURRENT_PRIVACY_POLICY_VERSION,
  );
});
