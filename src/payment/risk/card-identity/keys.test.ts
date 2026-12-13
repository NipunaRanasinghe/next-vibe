import { describe, expect, it } from "bun:test";

import { stripeCardLinkKeys, whopCardLinkKeys } from "./keys";
import { cardholderTokenKeys } from "./name-tokens";
import { areDifferentCardholderNames, countCardholderNames } from "./names";

const card = {
  brand: "visa",
  issuer_identification_number: "42424200",
  last4: "4588",
  exp_month: 8,
  exp_year: 2030,
};
const first = {
  payment_instrument: { card },
  billing_address: { name: "Fixture Buyer" },
  user: { id: "user_one", username: "fixture_one" },
  payment_method_id: "payt_fixture_one",
};

describe("card identity evidence", () => {
  it("links a complete instrument across profiles, names and Whop payment methods", () => {
    const firstKeys = whopCardLinkKeys(first);
    const secondKeys = whopCardLinkKeys({
      ...first,
      billing_address: { name: "Different Fixture" },
      payment_instrument: { card: { ...card, exp_month: "08" } },
      user: { id: "user_two", username: "fixture_two" },
      payment_method_id: "payt_fixture_two",
    });
    const matches = firstKeys.filter((key) => secondKeys.includes(key));
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatch(/^v2:[a-f0-9]{64}$/u);
    expect(JSON.stringify(firstKeys)).not.toContain(card.last4);
  });

  it("requires the full instrument or the same verified Whop profile", () => {
    const keys = whopCardLinkKeys(first);
    for (const other of [
      { ...card, issuer_identification_number: "42424211" },
      { ...card, issuer_identification_number: "424242" },
      { ...card, exp_year: 2031 },
      { ...card, exp_month: 9 },
      { ...card, brand: "mastercard" },
      { last4: card.last4 },
    ]) {
      expect(
        whopCardLinkKeys({
          payment_instrument: { card: other },
          payment_method_id: first.payment_method_id,
          user: { id: "user_two", username: first.user.username },
        }).some((key) => keys.includes(key)),
      ).toBe(false);
    }
    expect(
      whopCardLinkKeys({
        payment_method_type: "card",
        user: { id: first.user.id },
      }).filter((key) => keys.includes(key)),
    ).toHaveLength(1);
    expect(
      whopCardLinkKeys({ payment_method_type: "crypto", user: first.user }),
    ).toEqual([]);
  });

  it("uses the Stripe fingerprint even when a new payment method is issued", () => {
    const details = { type: "card", card: { fingerprint: "stripe_fixture" } };
    const keys = stripeCardLinkKeys({
      payment_method: "pm_one",
      payment_method_details: details,
    });
    expect(keys).toHaveLength(1);
    expect(
      stripeCardLinkKeys({
        payment_method: { id: "pm_two" },
        payment_method_details: details,
      }),
    ).toEqual(keys);
    expect(
      stripeCardLinkKeys({
        payment_method: "pm_one",
        payment_method_details: { type: "card" },
      }),
    ).toEqual([]);
  });

  it("ignores accent, case, spacing and token subsets without merging incompatible full names", () => {
    const shorter = cardholderTokenKeys("  ÉMİLIO ");
    const longer = cardholderTokenKeys("Emilio   Fixture Parra");
    const different = cardholderTokenKeys("Emilio Apples");
    expect(areDifferentCardholderNames(shorter, longer)).toBe(false);
    expect(areDifferentCardholderNames(longer, different)).toBe(true);
    expect(countCardholderNames([shorter, longer, different])).toBe(2);
  });
});
