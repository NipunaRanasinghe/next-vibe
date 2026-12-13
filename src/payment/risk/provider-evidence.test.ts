import { describe, expect, it } from "bun:test";

import { isCardPaymentMethod, stripeCardEvidence } from "./provider-evidence";

const charge = {
  created: 1_755_360_000,
  paid: true,
  payment_method_details: {
    type: "card",
    card: { country: "CA", three_d_secure: { result: "authenticated" } },
  },
  billing_details: { address: { country: "CA", state: "ON" } },
  outcome: { risk_score: 70, risk_level: "elevated" },
};

describe("Stripe Charge risk evidence", () => {
  it("reads Radar, issuer country and completed 3DS from the paid charge", () => {
    expect(stripeCardEvidence(charge)).toMatchObject({
      method: "card",
      cardCountry: "CA",
      country: "CA",
      threeDsVerified: true,
      riskScore: 70,
      riskLevel: "elevated",
    });
  });

  it("leaves missing Radar scores unknown and distinguishes PayPal", () => {
    expect(
      stripeCardEvidence({
        ...charge,
        payment_method_details: { type: "card", card: { country: "CA" } },
        outcome: { risk_level: "normal" },
      }),
    ).toMatchObject({ threeDsVerified: false, riskLevel: "normal" });
    expect(stripeCardEvidence({ ...charge, paid: false })).toBeUndefined();
    expect(
      isCardPaymentMethod(
        stripeCardEvidence({
          ...charge,
          payment_method_details: { type: "paypal" },
        })?.method,
      ),
    ).toBe(false);
  });
});
