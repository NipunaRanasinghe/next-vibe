import { createEnumOptions } from "next-vibe/unified-ui/_shared/enum";

import { scopedTranslation } from "./i18n";

export const { enum: PaymentRiskLevel, Value: PaymentRiskLevelValue } =
  createEnumOptions(scopedTranslation, {
    LOW: "level.low",
    HIGH_UNCLEAR: "level.highUnclear",
    CLEAR: "level.clear",
  });

export const PaymentRiskLevelDB = [
  PaymentRiskLevel.LOW,
  PaymentRiskLevel.HIGH_UNCLEAR,
  PaymentRiskLevel.CLEAR,
] as const;

export const { enum: PaymentRiskAction, Value: PaymentRiskActionValue } =
  createEnumOptions(scopedTranslation, {
    NONE: "action.none",
    IDENTITY_REVIEW: "action.identityReview",
    REFUND_REVIEW: "action.refundReview",
    REFUNDED: "action.refunded",
    REFUND_FAILED: "action.refundFailed",
  });

export const PaymentRiskActionDB = [
  PaymentRiskAction.NONE,
  PaymentRiskAction.IDENTITY_REVIEW,
  PaymentRiskAction.REFUND_REVIEW,
  PaymentRiskAction.REFUNDED,
  PaymentRiskAction.REFUND_FAILED,
] as const;

export const {
  enum: PaymentRiskSignalCode,
  Value: PaymentRiskSignalCodeValue,
} = createEnumOptions(scopedTranslation, {
  PROCESSOR: "signal.processor",
  THREE_DS: "signal.threeDs",
  PAYMENT_COUNTRY: "signal.paymentCountry",
  DISPOSABLE_EMAIL: "signal.disposableEmail",
  NEW_EMAIL_DOMAIN: "signal.newEmailDomain",
  EMAIL_COUNTRY: "signal.emailCountry",
  ADDRESS: "signal.address",
  BILLING_NAME: "signal.billingName",
  LADDER: "signal.ladder",
  LOW_USAGE: "signal.lowUsage",
  FAST_PAYMENT: "signal.fastPayment",
  REPEATED_PAYMENTS: "signal.repeatedPayments",
  PAYMENT_IDENTITIES: "signal.paymentIdentities",
  CARD_NAME_CHURN: "signal.cardNameChurn",
  WHOP_PROFILE_NAMES: "signal.whopProfileNames",
  PROCESSOR_BLOCKS: "signal.processorBlocks",
  RELATED_ACCOUNTS: "signal.relatedAccounts",
  PRIOR_REFUNDS: "signal.priorRefunds",
  PRIOR_DISPUTES: "signal.priorDisputes",
  CONFIRMED_FRAUD: "signal.confirmedFraud",
});
