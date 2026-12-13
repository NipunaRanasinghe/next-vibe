import { describe, expect, it } from "bun:test";

import { getCanonicalMethodRouteHint, getReadAliasHint } from "./path";

describe("getReadAliasHint", () => {
  it("suggests the published API unlock read alias", () => {
    expect(getReadAliasHint("api-unlock-status")).toBe("api-unlock");
  });

  it("preserves the meaning of registered and write-only names", () => {
    expect(getReadAliasHint("api-unlock")).toBeNull();
    expect(getReadAliasHint("api-unlock-submit-status")).toBeNull();
    expect(getReadAliasHint("constructor-status")).toBeNull();
  });
});

describe("getCanonicalMethodRouteHint", () => {
  it("finds the registered method for an alias with an appended verb", () => {
    expect(getCanonicalMethodRouteHint("credits-public-cap_POST")).toBe(
      "credits_public-cap_POST",
    );
  });

  it("leaves registered names and unknown methods without a hint", () => {
    for (const name of [
      "credits_public-cap_POST",
      "credits-public-cap",
      "credits-public-cap_DELETE",
      "constructor_POST",
    ]) {
      expect(getCanonicalMethodRouteHint(name)).toBeNull();
    }
  });
});
