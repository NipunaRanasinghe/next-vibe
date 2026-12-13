import { describe, expect, it } from "bun:test";

import { stripeCardLinkKeys, whopCardLinkKeys } from "./keys";

const card = { issuer_identification_number: "42424200", last4: "4588" };
const first = {
  payment_instrument: { card },
  billing_address: { name: "Fixture Buyer" },
  user: { id: "user_one", username: "reserved_fixture" },
};

describe("card identity evidence", () => {
  it("links the same complete card and name across separate Whop profiles", () => {
    const firstKeys = whopCardLinkKeys(first);
    const secondKeys = whopCardLinkKeys({
      ...first,
      billing_address: { name: "  FIXTURE  Buyer " },
      user: { id: "user_two", username: "different_fixture" },
    });
    const matches = firstKeys.filter((key) => secondKeys.includes(key));
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatch(/^[a-f0-9]{64}$/u);
    expect(JSON.stringify(firstKeys)).not.toContain(card.last4);
  });

  it("does not match only a shared last four, issuer or reused username", () => {
    const keys = whopCardLinkKeys(first);
    expect(
      whopCardLinkKeys({
        ...first,
        payment_instrument: {
          card: { ...card, issuer_identification_number: "42424211" },
        },
        user: { id: "user_two", username: first.user.username },
      }).some((key) => keys.includes(key)),
    ).toBe(false);
    expect(
      whopCardLinkKeys({
        payment_instrument: { card },
        user: { username: first.user.username },
      }),
    ).toEqual([]);
    expect(
      whopCardLinkKeys({ payment_method_type: "crypto", user: first.user }),
    ).toEqual([]);
  });

  it("matches reissued Stripe payment-method IDs using the provider fingerprint", () => {
    const details = { type: "card", card: { fingerprint: "stripe_fixture" } };
    const keys = stripeCardLinkKeys({
      payment_method: "pm_one",
      payment_method_details: details,
    });
    expect(
      stripeCardLinkKeys({
        payment_method: { id: "pm_two" },
        payment_method_details: details,
      }).filter((key) => keys.includes(key)),
    ).toHaveLength(1);
    expect(
      stripeCardLinkKeys({
        payment_method: "pm_one",
        payment_method_details: { type: "paypal" },
      }),
    ).toEqual([]);
  });
});
