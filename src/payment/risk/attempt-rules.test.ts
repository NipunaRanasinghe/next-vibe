import { describe, expect, it } from "bun:test";

import {
  type PaymentAttemptObservation,
  summarizePaymentAttempts,
} from "./attempt-rules";

const now = new Date("2026-01-03T12:15:00Z");

function attempt(
  minutesAgo: number,
  failureCode: string | null,
  evidence: Partial<PaymentAttemptObservation> = {},
): PaymentAttemptObservation {
  return {
    attemptedAt: new Date(now.getTime() - minutesAgo * 60_000),
    failed: failureCode !== null,
    failureCode,
    cardIdentity: null,
    cardholderKey: null,
    providerAccount: null,
    ...evidence,
  };
}

describe("processor attempts", () => {
  it("counts block and decline classes for only the completed observation window", () => {
    expect(
      summarizePaymentAttempts(
        [
          attempt(0, "high_risk"),
          attempt(15, "suspected_fraud"),
          attempt(1, "merchant_blacklist"),
          attempt(4, "lost_card"),
          attempt(4, "stolen"),
          attempt(1, "bank_declined"),
          attempt(2, "generic"),
          attempt(3, "do_not_honor"),
          attempt(4, "insufficient_funds"),
          attempt(5, "expired_card"),
          attempt(6, "3ds_failed"),
          attempt(16, "high_risk"),
          attempt(-1, "high_risk"),
          attempt(0, null, { failed: true }),
        ],
        now,
      ),
    ).toMatchObject({
      processorBlockedAttempts: 3,
      hardFraudDeclines: 4,
      softDeclines: 3,
      cardProblemDeclines: 3,
      otherDeclines: 2,
    });
  });

  it("deduplicates paid and declined cards across profiles and compares names across distinct cards", () => {
    const one = { cardIdentity: "card-a", providerAccount: "whop-a" };
    const two = { cardIdentity: "card-b", providerAccount: "whop-b" };
    const rows = [
      attempt(5, "do_not_honor", { ...one, cardholderKey: "name-a" }),
      attempt(4, "insufficient_funds", { ...one, cardholderKey: "name-b" }),
      attempt(0, null, two),
      attempt(-2, null, { ...two, cardholderKey: "name-b" }),
    ];
    expect(summarizePaymentAttempts(rows, now)).toMatchObject({
      recentCardCount: 2,
      recentWhopAccountCount: 2,
      differentCardholderNames: false,
    });
    rows.push(attempt(6, "do_not_honor", { ...two, cardholderKey: "name-c" }));
    expect(summarizePaymentAttempts(rows, now)).toMatchObject({
      recentCardCount: 2,
      recentWhopAccountCount: 2,
      differentCardholderNames: true,
    });
  });
});
