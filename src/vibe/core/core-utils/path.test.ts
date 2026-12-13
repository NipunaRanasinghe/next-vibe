import { describe, expect, it } from "bun:test";

import { getCanonicalMethodRouteHint } from "./path";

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
