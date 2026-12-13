import { describe, expect, it } from "bun:test";

import {
  PaymentRiskAction,
  PaymentRiskLevel,
  PaymentRiskSignalCode,
} from "./enum";
import {
  emailDomainCountry,
  type PaymentRiskFacts,
  scorePaymentRisk,
} from "./rules";
import { usAddressMismatch } from "./us-address";

const missingEvidence: PaymentRiskFacts = {
  processorScore: null,
  processorRiskLevel: null,
  threeDsVerified: null,
  cardCountry: null,
  billingCountry: null,
  accountIpCountry: null,
  accountLocaleCountry: null,
  emailDisposable: false,
  emailDomainFirstSeenDays: null,
  emailCountry: null,
  billingAddressMismatch: false,
  earlyRisingAttempts: 1,
  usageCredits: null,
  relatedAccounts: 0,
  priorRefunds: 0,
  priorDisputes: 0,
  priorLostFraudDisputes: 0,
};

const risingPlans: PaymentRiskFacts = {
  ...missingEvidence,
  processorScore: 63,
  threeDsVerified: false,
  cardCountry: "US",
  billingCountry: "US",
  accountIpCountry: "CL",
  accountLocaleCountry: "US",
  billingAddressMismatch: true,
  earlyRisingAttempts: 2,
  usageCredits: 10,
};

describe("Card payment risk", () => {
  it("leaves missing evidence and ordinary country differences low", () => {
    expect(scorePaymentRisk(missingEvidence)).toEqual({
      score: 0,
      level: PaymentRiskLevel.LOW,
      action: PaymentRiskAction.NONE,
      signals: [],
    });
    expect(
      scorePaymentRisk({
        ...missingEvidence,
        cardCountry: "GB",
        accountIpCountry: "IE",
        threeDsVerified: false,
        relatedAccounts: 6,
        usageCredits: 0,
      }).level,
    ).toBe(PaymentRiskLevel.LOW);
  });

  it("requires an ID check for cardholder name churn with independent weights", () => {
    for (const [count, points] of [
      [2, 25],
      [3, 35],
    ]) {
      const assessment = scorePaymentRisk({
        ...missingEvidence,
        globalCardholderNames: count,
      });
      expect(assessment.level).toBe(PaymentRiskLevel.HIGH_UNCLEAR);
      expect(assessment.action).toBe(PaymentRiskAction.IDENTITY_REVIEW);
      expect(assessment.signals).toContainEqual({
        code: PaymentRiskSignalCode.CARD_NAME_CHURN,
        points,
        evidence: { count },
      });
    }
    expect(
      scorePaymentRisk({
        ...missingEvidence,
        recentWhopAccountCount: 2,
        differentWhopAccountNames: true,
      }).level,
    ).toBe(PaymentRiskLevel.HIGH_UNCLEAR);
  });

  it("assigns zero points to a single blocked attempt", () => {
    expect(
      scorePaymentRisk({ ...missingEvidence, processorBlockedAttempts: 1 }),
    ).toEqual(scorePaymentRisk(missingEvidence));
    expect(
      scorePaymentRisk({ ...missingEvidence, processorBlockedAttempts: 2 })
        .signals,
    ).toContainEqual({
      code: PaymentRiskSignalCode.PROCESSOR_BLOCKS,
      points: 15,
      evidence: { count: 2 },
    });
  });

  it("weights different names only when the evidence covers multiple cards", () => {
    expect(
      scorePaymentRisk({ ...missingEvidence, differentCardholderNames: true }),
    ).toEqual(scorePaymentRisk(missingEvidence));
    expect(
      scorePaymentRisk({
        ...missingEvidence,
        recentCardCount: 2,
        recentWhopAccountCount: 2,
        differentCardholderNames: true,
      }).signals,
    ).toContainEqual({
      code: PaymentRiskSignalCode.PAYMENT_IDENTITIES,
      points: 25,
      evidence: {
        cardCount: 2,
        providerAccountCount: 2,
        differentCardholderNames: true,
      },
    });
  });

  it("requires ID review for the fast two-plan ladder with multiple independent mismatches", () => {
    const result = scorePaymentRisk(risingPlans);
    expect(result.level).toBe(PaymentRiskLevel.HIGH_UNCLEAR);
    expect(result.action).toBe(PaymentRiskAction.IDENTITY_REVIEW);
    expect(result.signals.map((signal) => signal.code)).toEqual([
      PaymentRiskSignalCode.PROCESSOR,
      PaymentRiskSignalCode.THREE_DS,
      PaymentRiskSignalCode.PAYMENT_COUNTRY,
      PaymentRiskSignalCode.ADDRESS,
      PaymentRiskSignalCode.LADDER,
      PaymentRiskSignalCode.LOW_USAGE,
    ]);
  });

  it("requires a high processor assessment and independent corroboration for clear risk", () => {
    expect(
      scorePaymentRisk({
        ...risingPlans,
        processorScore: 91,
        billingAddressMismatch: false,
      }).level,
    ).toBe(PaymentRiskLevel.HIGH_UNCLEAR);
    expect(
      scorePaymentRisk({
        ...risingPlans,
        processorScore: 91,
        earlyRisingAttempts: 3,
      }),
    ).toMatchObject({
      score: 100,
      level: PaymentRiskLevel.CLEAR,
      action: PaymentRiskAction.REFUND_REVIEW,
    });
    expect(
      scorePaymentRisk({
        ...risingPlans,
        processorRiskLevel: "highest",
        priorLostFraudDisputes: 1,
      }),
    ).toMatchObject({
      level: PaymentRiskLevel.CLEAR,
      action: PaymentRiskAction.REFUND_REVIEW,
    });
  });

  it("classifies a corroborated two-plan escalation as clear at the upgrade", () => {
    const result = scorePaymentRisk({
      ...risingPlans,
      processorScore: 68,
      observedUsageCredits: 148,
      processorBlockedAttempts: 2,
    });
    expect(result).toMatchObject({
      level: PaymentRiskLevel.CLEAR,
      action: PaymentRiskAction.REFUND_REVIEW,
    });
    expect(
      result.signals.some(
        (signal) => signal.code === PaymentRiskSignalCode.PROCESSOR_BLOCKS,
      ),
    ).toBe(true);
    expect(scorePaymentRisk({ ...risingPlans, processorScore: 68 }).level).toBe(
      PaymentRiskLevel.CLEAR,
    );
  });

  it("rates a rapid purchase sequence with repeated AVS failures on one card as clear", () => {
    const shared: PaymentRiskFacts = {
      ...missingEvidence,
      processorScore: 29,
      cardCountry: "US",
      billingCountry: "US",
      accountIpCountry: "TN",
      checkoutIpCountry: "TN",
      threeDsVerified: false,
      billingNameIssue: "placeholder",
    };
    const first = scorePaymentRisk({
      ...shared,
      earlyPaidPurchases: 1,
      avsAddressFailed: true,
      avsZipFailed: true,
      earlyAvsFailedPayments: 1,
    });
    expect(first).toMatchObject({
      score: 72,
      level: PaymentRiskLevel.HIGH_UNCLEAR,
    });
    expect(
      first.signals.filter(
        ({ code }) => code === PaymentRiskSignalCode.ADDRESS,
      ),
    ).toEqual([
      {
        code: PaymentRiskSignalCode.ADDRESS,
        points: 30,
        evidence: { country: "US", avsAddressFailed: true, avsZipFailed: true },
      },
    ]);
    const second = scorePaymentRisk({
      ...shared,
      earlyRisingAttempts: 2,
      earlyPaidPurchases: 2,
      earlyAvsFailedPayments: 1,
    });
    expect(second).toMatchObject({
      score: 62,
      level: PaymentRiskLevel.HIGH_UNCLEAR,
    });
    expect(
      second.signals.some(({ code }) => code === PaymentRiskSignalCode.LADDER),
    ).toBe(true);
    expect(
      second.signals.some(({ code }) => code === PaymentRiskSignalCode.ADDRESS),
    ).toBe(false);
    const third = {
      ...shared,
      earlyRisingAttempts: 3,
      earlyPaidPurchases: 3,
      avsZipFailed: true,
      earlyAvsFailedPayments: 2,
      recentPaidCount: 3,
      observedUsageCredits: 125,
    };
    expect(scorePaymentRisk(third)).toMatchObject({
      score: 100,
      level: PaymentRiskLevel.CLEAR,
      action: PaymentRiskAction.REFUND_REVIEW,
    });
    for (const weaker of [
      { earlyAvsFailedPayments: 1 },
      { earlyPaidPurchases: 2 },
      { billingNameIssue: undefined },
      { threeDsVerified: true },
      { checkoutIpCountry: "CA" },
    ]) {
      expect(scorePaymentRisk({ ...third, ...weaker }).level).toBe(
        PaymentRiskLevel.HIGH_UNCLEAR,
      );
    }
  });

  it("uses verified geography for cross-continent weight and leaves ordinary mismatches at their existing weight", () => {
    const facts = { ...missingEvidence, billingCountry: "CA" };
    const countrySignal = (
      changes: Partial<PaymentRiskFacts>,
    ): number | undefined =>
      scorePaymentRisk({ ...facts, ...changes }).signals.find(
        ({ code }) => code === PaymentRiskSignalCode.PAYMENT_COUNTRY,
      )?.points;
    expect(countrySignal({ accountIpCountry: "US" })).toBe(12);
    expect(countrySignal({ accountIpCountry: "DE" })).toBe(22);
    expect(countrySignal({ checkoutIpCountry: "DE" })).toBe(22);
    expect(
      countrySignal({ checkoutIpCountry: "DE", accountIpCountry: "CA" }),
    ).toBe(12);
    expect(countrySignal({ accountLocaleCountry: "DE" })).toBe(4);
    expect(
      countrySignal({ accountIpCountry: "ZZ", accountLocaleCountry: "GLOBAL" }),
    ).toBeUndefined();
  });

  it("flags a second settled purchase even when checkout amounts did not rise", () => {
    const { level, signals } = scorePaymentRisk({
      ...missingEvidence,
      earlyPaidPurchases: 2,
    });
    expect(level).toBe(PaymentRiskLevel.LOW);
    expect(signals).toEqual([
      {
        code: PaymentRiskSignalCode.LADDER,
        points: 16,
        evidence: { count: 2, minutes: 15, rapidPaidPurchases: true },
      },
    ]);
    expect(
      scorePaymentRisk({ ...missingEvidence, earlyPaidPurchases: 1 }).signals,
    ).toEqual([]);
  });

  it("routes rapid repeat payments on two cards with no usage to review", () => {
    expect(
      scorePaymentRisk({
        ...missingEvidence,
        processorScore: 64,
        threeDsVerified: false,
        recentPaidCount: 4,
        recentCardCount: 2,
        observedUsageCredits: 0,
      }).level,
    ).toBe(PaymentRiskLevel.HIGH_UNCLEAR);
  });

  it("routes a fast mismatched card with no usage to review even when the city is unknown", () => {
    expect(
      usAddressMismatch({
        city: "North Glassfield",
        state: "CA",
        postal_code: "90027",
      }),
    ).toBe(false);
    expect(
      scorePaymentRisk({
        ...missingEvidence,
        processorScore: 54,
        threeDsVerified: false,
        cardCountry: "US",
        accountIpCountry: "CL",
        paymentDelayMinutes: 4,
        observedUsageCredits: 0,
      }).level,
    ).toBe(PaymentRiskLevel.HIGH_UNCLEAR);
  });

  it("routes a reused card across two provider accounts with substantial usage to review", () => {
    expect(
      scorePaymentRisk({
        ...missingEvidence,
        processorScore: 53,
        threeDsVerified: false,
        recentCardCount: 1,
        recentWhopAccountCount: 2,
        observedUsageCredits: 1310,
      }).level,
    ).toBe(PaymentRiskLevel.HIGH_UNCLEAR);
  });

  it("routes a fast payment using a newly observed domain to review despite substantial usage", () => {
    expect(
      scorePaymentRisk({
        ...missingEvidence,
        processorScore: 51,
        threeDsVerified: false,
        paymentDelayMinutes: 2,
        emailDomainFirstSeenDays: 0,
        observedUsageCredits: 710,
      }).level,
    ).toBe(PaymentRiskLevel.HIGH_UNCLEAR);
  });

  it("routes a fast risky payment with several related accounts to review when domain history is absent", () => {
    expect(
      scorePaymentRisk({
        ...missingEvidence,
        processorScore: 51,
        threeDsVerified: false,
        paymentDelayMinutes: 2,
        relatedAccounts: 4,
        observedUsageCredits: 710,
      }).level,
    ).toBe(PaymentRiskLevel.HIGH_UNCLEAR);
  });

  it("treats a global locale as missing geography and unverified 3DS as weak", () => {
    const result = scorePaymentRisk({
      ...missingEvidence,
      accountLocaleCountry: "GLOBAL",
      cardCountry: "US",
      billingCountry: "US",
      threeDsVerified: false,
    });
    expect(result.level).toBe(PaymentRiskLevel.LOW);
    expect(result.signals.map((signal) => signal.code)).toEqual([
      PaymentRiskSignalCode.THREE_DS,
    ]);
  });

  it("checks known US ZIP prefixes and a few unambiguous city labels", () => {
    expect(
      usAddressMismatch({
        city: "Los Angeles",
        state: "CA",
        postal_code: "90027-1234",
      }),
    ).toBe(false);
    expect(
      usAddressMismatch({
        city: "Los Angeles",
        state: "WA",
        postal_code: "90027",
      }),
    ).toBe(true);
    expect(
      usAddressMismatch({ city: "Seattle", state: "CA", postal_code: "90027" }),
    ).toBe(true);
    expect(
      usAddressMismatch({
        city: "Springfield",
        state: "OR",
        postal_code: "00000",
      }),
    ).toBe(false);
  });

  it("uses geographically meaningful email suffixes", () => {
    expect(emailDomainCountry("mail.example.co.uk")).toBe("GB");
    expect(emailDomainCountry("mail.example.com")).toBeNull();
    expect(emailDomainCountry("mail.example.ai")).toBeNull();
  });
});
