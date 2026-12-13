import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { z } from "zod";

import {
  PaymentRiskAction,
  type PaymentRiskActionValue,
  PaymentRiskLevel,
  type PaymentRiskLevelValue,
  PaymentRiskSignalCode,
} from "./enum";
import { crossContinentBillingMismatch, knownCountry } from "./geography";
import { scopedTranslation } from "./i18n";

export { knownCountry } from "./geography";

export const EARLY_PURCHASE_WINDOW_MINUTES = 15;

export const paymentRiskFactsSchema = z.object({
  processorScore: z.number().nullable(),
  processorRiskLevel: z.string().nullable(),
  threeDsVerified: z.boolean().nullable(),
  cardCountry: z.string().nullable(),
  billingCountry: z.string().nullable(),
  accountIpCountry: z.string().nullable(),
  checkoutIpCountry: z.string().nullish(),
  accountLocaleCountry: z.string().nullable(),
  emailDisposable: z.boolean(),
  emailDomainFirstSeenDays: z.number().nullable(),
  emailCountry: z.string().nullable(),
  billingAddressMismatch: z.boolean(),
  avsAddressFailed: z.boolean().optional(),
  avsZipFailed: z.boolean().optional(),
  billingNameIssue: z.enum(["placeholder", "city", "business_word"]).optional(),
  addressStates: z
    .object({
      state: z.string().nullable(),
      zipState: z.string().nullable(),
      cityState: z.string().nullable(),
    })
    .optional(),
  earlyRisingAttempts: z.number(),
  earlyPaidPurchases: z.number().int().nonnegative().optional(),
  earlyAvsFailedPayments: z.number().int().nonnegative().optional(),
  usageCredits: z.number().nullable(),
  paymentDelayMinutes: z.number().nonnegative().optional(),
  recentCardCount: z.number().nonnegative().optional(),
  differentCardholderNames: z.boolean().optional(),
  differentWhopAccountNames: z.boolean().optional(),
  globalCardholderNames: z.number().int().nonnegative().optional(),
  recentWhopAccountCount: z.number().nonnegative().optional(),
  recentPaidCount: z.number().nonnegative().optional(),
  processorBlockedAttempts: z.number().nonnegative().optional(),
  observedUsageCredits: z.number().nonnegative().optional(),
  relatedAccounts: z.number(),
  priorRefunds: z.number(),
  priorDisputes: z.number(),
  priorLostFraudDisputes: z.number(),
});
export type PaymentRiskFacts = z.infer<typeof paymentRiskFactsSchema>;

export const paymentRiskSignalSchema = z.object({
  code: z.enum(PaymentRiskSignalCode),
  points: z.number(),
  evidence: z.record(
    z.string(),
    z.union([z.string(), z.number(), z.boolean(), z.null()]),
  ),
});
export type PaymentRiskSignal = z.infer<typeof paymentRiskSignalSchema>;

export interface PaymentRiskAssessment {
  score: number;
  level: typeof PaymentRiskLevelValue;
  action: typeof PaymentRiskActionValue;
  signals: PaymentRiskSignal[];
}

export const LOW_USAGE_CREDITS = 25;
export const PAYMENT_RISK_RULES_VERSION = 6;

/** Provider-agnostic scoring. Missing evidence cannot fire a signal. */
export function scorePaymentRisk(
  facts: PaymentRiskFacts,
): PaymentRiskAssessment {
  const signals: PaymentRiskSignal[] = [];
  const {
    processorScore,
    processorRiskLevel,
    threeDsVerified,
    cardCountry,
    billingCountry,
    accountIpCountry,
    accountLocaleCountry,
    emailDisposable,
    emailDomainFirstSeenDays,
    emailCountry,
    billingAddressMismatch,
    earlyRisingAttempts,
    usageCredits,
    relatedAccounts,
    priorRefunds,
    priorDisputes,
    priorLostFraudDisputes,
  } = facts;
  const highProcessorRisk =
    (processorScore !== null && processorScore >= 80) ||
    processorRiskLevel === "highest";
  const elevatedProcessorRisk =
    highProcessorRisk ||
    processorRiskLevel === "elevated" ||
    (processorScore !== null && processorScore >= 50);
  if (processorScore !== null || processorRiskLevel !== null) {
    const points = highProcessorRisk
      ? 40
      : processorScore !== null && processorScore >= 60
        ? 28
        : processorRiskLevel === "elevated" ||
            (processorScore !== null && processorScore >= 50)
          ? 15
          : 0;
    signals.push({
      code: PaymentRiskSignalCode.PROCESSOR,
      points,
      evidence: { score: processorScore, level: processorRiskLevel },
    });
  }
  if (threeDsVerified === false) {
    signals.push({
      code: PaymentRiskSignalCode.THREE_DS,
      points: 8,
      evidence: { verified: false },
    });
  }
  const checkoutCountry = knownCountry(facts.checkoutIpCountry);
  const leadCountry = knownCountry(accountIpCountry);
  const ipCountry = checkoutCountry ?? leadCountry;
  const crossContinent = crossContinentBillingMismatch(
    billingCountry,
    checkoutCountry,
    leadCountry,
  );
  const accountCountry = ipCountry ?? knownCountry(accountLocaleCountry);
  const paymentCountryMismatch =
    accountCountry !== null &&
    ((billingCountry !== null && billingCountry !== accountCountry) ||
      (cardCountry !== null && cardCountry !== accountCountry));
  if (paymentCountryMismatch) {
    signals.push({
      code: PaymentRiskSignalCode.PAYMENT_COUNTRY,
      points: crossContinent ? 22 : ipCountry ? 12 : 4,
      evidence: {
        billingCountry,
        cardCountry,
        accountCountry,
        checkoutCountry,
        crossContinent,
        ipBased: ipCountry !== null,
      },
    });
  }
  if (emailDisposable) {
    signals.push({
      code: PaymentRiskSignalCode.DISPOSABLE_EMAIL,
      points: 12,
      evidence: {},
    });
  }
  // First seen on this service. This does not assert a domain registration date.
  const recentDomain =
    emailDomainFirstSeenDays !== null && emailDomainFirstSeenDays <= 7;
  if (recentDomain) {
    signals.push({
      code: PaymentRiskSignalCode.NEW_EMAIL_DOMAIN,
      points: 5,
      evidence: { days: emailDomainFirstSeenDays },
    });
  }
  if (emailCountry && cardCountry && emailCountry !== cardCountry) {
    signals.push({
      code: PaymentRiskSignalCode.EMAIL_COUNTRY,
      points: 4,
      evidence: { emailCountry, cardCountry },
    });
  }
  const { avsAddressFailed, avsZipFailed, billingNameIssue } = facts;
  const avsFailed = avsAddressFailed === true || avsZipFailed === true;
  const earlyAvsFailedPayments = facts.earlyAvsFailedPayments ?? 0;
  const addressMismatch = billingAddressMismatch || avsFailed;
  if (addressMismatch) {
    signals.push({
      code: PaymentRiskSignalCode.ADDRESS,
      points: avsFailed ? 30 : 20,
      evidence: {
        country: billingCountry,
        ...facts.addressStates,
        ...(avsAddressFailed && { avsAddressFailed }),
        ...(avsZipFailed && { avsZipFailed }),
        ...(earlyAvsFailedPayments >= 2 && { earlyAvsFailedPayments }),
      },
    });
  }
  if (billingNameIssue) {
    signals.push({
      code: PaymentRiskSignalCode.BILLING_NAME,
      points: billingNameIssue === "business_word" ? 6 : 12,
      evidence: { billingNameIssue },
    });
  }
  const earlyPaidPurchases = facts.earlyPaidPurchases ?? 0;
  const rapidPaidPurchases = earlyRisingAttempts < 2 && earlyPaidPurchases >= 2;
  if (earlyRisingAttempts >= 2 || rapidPaidPurchases) {
    signals.push({
      code: PaymentRiskSignalCode.LADDER,
      points: rapidPaidPurchases ? 16 : earlyRisingAttempts >= 3 ? 26 : 20,
      evidence: {
        count: rapidPaidPurchases ? earlyPaidPurchases : earlyRisingAttempts,
        minutes: EARLY_PURCHASE_WINDOW_MINUTES,
        ...(rapidPaidPurchases && { rapidPaidPurchases }),
      },
    });
  }
  if (usageCredits !== null && usageCredits <= LOW_USAGE_CREDITS) {
    signals.push({
      code: PaymentRiskSignalCode.LOW_USAGE,
      points: 8,
      evidence: { credits: usageCredits },
    });
  }
  const {
    paymentDelayMinutes,
    recentCardCount = 0,
    recentWhopAccountCount = 0,
    recentPaidCount = 0,
    processorBlockedAttempts = 0,
    differentCardholderNames = false,
    observedUsageCredits,
  } = facts;
  const lowObservedUsage =
    observedUsageCredits !== undefined &&
    observedUsageCredits <= LOW_USAGE_CREDITS;
  const fastRiskyPayment =
    elevatedProcessorRisk &&
    paymentDelayMinutes !== undefined &&
    paymentDelayMinutes <= 5 &&
    (recentDomain ||
      emailDisposable ||
      relatedAccounts >= 3 ||
      (ipCountry !== null && paymentCountryMismatch && lowObservedUsage));
  if (fastRiskyPayment) {
    signals.push({
      code: PaymentRiskSignalCode.FAST_PAYMENT,
      points: 15,
      evidence: { minutes: paymentDelayMinutes },
    });
  }
  const identityChanges = recentCardCount >= 2 || recentWhopAccountCount >= 2;
  if (identityChanges) {
    signals.push({
      code: PaymentRiskSignalCode.PAYMENT_IDENTITIES,
      points: differentCardholderNames && recentCardCount >= 2 ? 25 : 15,
      evidence: {
        cardCount: recentCardCount,
        differentCardholderNames,
        providerAccountCount: recentWhopAccountCount,
      },
    });
  }
  const globalCardholderNames = facts.globalCardholderNames ?? 0;
  const cardNameChurn = globalCardholderNames >= 2;
  if (cardNameChurn) {
    signals.push({
      code: PaymentRiskSignalCode.CARD_NAME_CHURN,
      points: globalCardholderNames >= 3 ? 35 : 25,
      evidence: { count: globalCardholderNames },
    });
  }
  if (facts.differentWhopAccountNames) {
    signals.push({
      code: PaymentRiskSignalCode.WHOP_PROFILE_NAMES,
      points: 25,
      evidence: { providerAccountCount: recentWhopAccountCount },
    });
  }
  if (recentPaidCount >= 3 && !rapidPaidPurchases) {
    signals.push({
      code: PaymentRiskSignalCode.REPEATED_PAYMENTS,
      points: lowObservedUsage ? 20 : 10,
      evidence: {
        count: recentPaidCount,
        minutes: 15,
        credits: observedUsageCredits ?? null,
      },
    });
  }
  if (processorBlockedAttempts >= 2) {
    signals.push({
      code: PaymentRiskSignalCode.PROCESSOR_BLOCKS,
      points: 15,
      evidence: { count: processorBlockedAttempts },
    });
  }
  if (relatedAccounts > 0) {
    signals.push({
      code: PaymentRiskSignalCode.RELATED_ACCOUNTS,
      points: Math.min(relatedAccounts * 2, 8),
      evidence: { count: relatedAccounts },
    });
  }
  if (priorRefunds > 0) {
    signals.push({
      code: PaymentRiskSignalCode.PRIOR_REFUNDS,
      points: Math.min(priorRefunds * 2, 6),
      evidence: { count: priorRefunds },
    });
  }
  if (priorDisputes > 0) {
    signals.push({
      code: PaymentRiskSignalCode.PRIOR_DISPUTES,
      points: Math.min(priorDisputes * 5, 15),
      evidence: { count: priorDisputes },
    });
  }
  if (priorLostFraudDisputes > 0) {
    signals.push({
      code: PaymentRiskSignalCode.CONFIRMED_FRAUD,
      points: 20,
      evidence: { count: priorLostFraudDisputes },
    });
  }
  const score = Math.min(
    100,
    signals.reduce((total, signal) => total + signal.points, 0),
  );
  const immediateEscalation =
    (processorScore ?? 0) >= 65 &&
    threeDsVerified === false &&
    ipCountry !== null &&
    paymentCountryMismatch &&
    addressMismatch &&
    earlyRisingAttempts >= 2 &&
    usageCredits !== null &&
    usageCredits <= LOW_USAGE_CREDITS;
  const repeatedVerificationFailure =
    avsFailed &&
    earlyAvsFailedPayments >= 2 &&
    earlyPaidPurchases >= 3 &&
    crossContinent &&
    (billingNameIssue === "placeholder" || billingNameIssue === "city") &&
    threeDsVerified === false;
  const clear =
    (score >= 95 && (immediateEscalation || repeatedVerificationFailure)) ||
    (score >= 95 &&
      highProcessorRisk &&
      ((priorLostFraudDisputes > 0 &&
        (addressMismatch || earlyRisingAttempts >= 2)) ||
        (threeDsVerified === false &&
          ipCountry !== null &&
          paymentCountryMismatch &&
          addressMismatch &&
          earlyRisingAttempts >= 3)));
  const needsIdentityReview =
    score >= 50 ||
    cardNameChurn ||
    facts.differentWhopAccountNames === true ||
    fastRiskyPayment ||
    (elevatedProcessorRisk &&
      (recentWhopAccountCount >= 2 ||
        (recentPaidCount >= 3 && identityChanges)));
  const level = clear
    ? PaymentRiskLevel.CLEAR
    : needsIdentityReview
      ? PaymentRiskLevel.HIGH_UNCLEAR
      : PaymentRiskLevel.LOW;
  const action = clear
    ? PaymentRiskAction.REFUND_REVIEW
    : level === PaymentRiskLevel.HIGH_UNCLEAR
      ? PaymentRiskAction.IDENTITY_REVIEW
      : PaymentRiskAction.NONE;
  return { score, level, action, signals };
}

export function assessmentSignalLabel(
  signal: PaymentRiskSignal,
  locale: CountryLanguage,
): string {
  return scopedTranslation.scopedT(locale).t(signal.code);
}

/** Country suffixes used broadly as generic domains carry little geographic evidence. */
const genericCountrySuffixes = new Set([
  "AI",
  "AM",
  "CC",
  "CO",
  "FM",
  "GG",
  "IO",
  "LY",
  "ME",
  "NU",
  "TO",
  "TV",
  "VC",
  "WS",
]);

export function emailDomainCountry(emailDomain: string): string | null {
  const suffix = emailDomain.includes(".")
    ? knownCountry(emailDomain.split(".").at(-1))
    : null;
  if (!suffix || genericCountrySuffixes.has(suffix)) {
    return null;
  }
  return suffix === "UK" ? "GB" : suffix === "EU" ? null : suffix;
}
