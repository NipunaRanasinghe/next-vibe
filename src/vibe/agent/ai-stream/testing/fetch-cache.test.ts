import { describe, expect, it } from "bun:test";

import { parseFixtureRequestBody } from "./fetch-cache";

describe("fixture request bodies", () => {
  const body = JSON.stringify({ key: "test-credential", prompt: "A red ball" });

  it("masks the ModelsLab credential without removing request details", () => {
    expect(
      parseFixtureRequestBody(body, "https://modelslab.com/api/v6/video"),
    ).toEqual({ key: "[redacted]", prompt: "A red ball" });
    expect(
      parseFixtureRequestBody(body, "https://api.modelslab.com/api/v6/video"),
    ).toEqual({ key: "[redacted]", prompt: "A red ball" });
  });

  it("preserves ordinary key fields sent to other hosts", () => {
    expect(
      parseFixtureRequestBody(body, "https://example.test/modelslab.com"),
    ).toEqual({ key: "test-credential", prompt: "A red ball" });
  });

  it("masks the caller pseudonym in recorded inference requests", () => {
    expect(
      parseFixtureRequestBody(
        JSON.stringify({ safety_identifier: "a".repeat(64), prompt: "A red ball" }),
        "https://api.aimlapi.com/v1/images/generations",
      ),
    ).toEqual({ safety_identifier: "[redacted]", prompt: "A red ball" });
  });
});
