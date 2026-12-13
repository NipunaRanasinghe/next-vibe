import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { toIntlLocale } from "next-vibe/core/i18n/core/language-utils";
import { z } from "zod";

import {
  ATTEMPT_REVIEW_WINDOW_MINUTES,
  CARD_IDENTITY_WINDOW_DAYS,
  type PaymentAttemptActivity,
} from "./attempt-rules";
import { PaymentRiskLevelDB } from "./enum";
import { scopedTranslation } from "./i18n";

export const cardRiskSchema = z.object({
  whopScore: z.number().nullable(),
  threeDsUnverified: z.boolean(),
  countryMismatch: z.boolean(),
  addressMismatch: z.boolean(),
  avsFailed: z.boolean().optional(),
  crossContinent: z.boolean().optional(),
  billingNameAnomaly: z.boolean().optional(),
});
export type CardRisk = z.infer<typeof cardRiskSchema>;

export const purchaseRiskSchema = z.object({
  rapidLadder: z.boolean(),
  lowUsageCredits: z.number().nullable(),
});
export type PurchaseRisk = z.infer<typeof purchaseRiskSchema>;

export const paymentRiskSummarySchema = z.object({
  score: z.number(),
  level: z.enum(PaymentRiskLevelDB),
});
type PaymentRiskSummary = z.infer<typeof paymentRiskSummarySchema>;

export function riskAssessmentLabel(
  assessment: PaymentRiskSummary | undefined,
  locale: CountryLanguage,
): string {
  if (!assessment) {
    return "";
  }
  const { t } = scopedTranslation.scopedT(locale);
  return `${t("assessmentScore", { score: assessment.score })} · ${t(assessment.level)}`;
}

export function strongSignalCount(
  card: CardRisk | undefined,
  purchases: PurchaseRisk | undefined,
  attempts?: PaymentAttemptActivity,
): number {
  return [
    typeof card?.whopScore === "number" && card.whopScore >= 50,
    card?.addressMismatch || card?.avsFailed,
    card?.crossContinent,
    purchases?.rapidLadder,
    attempts && attempts.processorBlockedAttempts >= 2,
    attempts &&
      (attempts.recentCardCount >= 2 || attempts.recentWhopAccountCount >= 2),
  ].filter(Boolean).length;
}

export function describePaymentAttemptActivity(
  activity: PaymentAttemptActivity | null | undefined,
  locale: CountryLanguage,
): Array<{
  title: string;
  fields: Array<{ label: string; value: string }>;
}> {
  if (!activity) {
    return [];
  }
  const { t } = scopedTranslation.scopedT(locale);
  const number = new Intl.NumberFormat(toIntlLocale(locale));
  const counts = [
    "processorBlockedAttempts",
    "hardFraudDeclines",
    "softDeclines",
    "cardProblemDeclines",
    "otherDeclines",
  ] as const;

  return [
    {
      title: t("attemptActivity.attemptWindow", {
        minutes: number.format(ATTEMPT_REVIEW_WINDOW_MINUTES),
      }),
      fields: counts.map((key) => ({
        label: t(`attemptActivity.${key}`),
        value: number.format(activity[key]),
      })),
    },
    {
      title: t("attemptActivity.identityWindow", {
        days: number.format(CARD_IDENTITY_WINDOW_DAYS),
      }),
      fields: [
        {
          label: t("attemptActivity.recentCardCount"),
          value: number.format(activity.recentCardCount),
        },
        {
          label: t("attemptActivity.recentWhopAccountCount"),
          value: number.format(activity.recentWhopAccountCount),
        },
        {
          label: t("attemptActivity.differentCardholderNames"),
          value: t(
            activity.differentCardholderNames
              ? "attemptActivity.yes"
              : "attemptActivity.no",
          ),
        },
      ],
    },
  ];
}

export function cardRiskLabels(
  card: CardRisk | undefined,
  locale: CountryLanguage,
): string[] {
  if (!card) {
    return [];
  }
  const { t } = scopedTranslation.scopedT(locale);
  return [
    card.whopScore === null ? "" : t("whopScore", { score: card.whopScore }),
    card.threeDsUnverified ? t("threeDsUnverified") : "",
    card.crossContinent
      ? t("crossContinent")
      : card.countryMismatch
        ? t("countryMismatch")
        : "",
    card.addressMismatch ? t("addressMismatch") : "",
    card.avsFailed ? t("avsFailed") : "",
    card.billingNameAnomaly ? t("signal.billingName") : "",
  ].filter(Boolean);
}

export function purchaseRiskLabels(
  purchases: PurchaseRisk | undefined,
  locale: CountryLanguage,
): string[] {
  if (!purchases) {
    return [];
  }
  const { t } = scopedTranslation.scopedT(locale);
  return [
    purchases.rapidLadder ? t("rapidLadder") : "",
    purchases.lowUsageCredits === null
      ? ""
      : t("lowUsage", {
          credits: new Intl.NumberFormat(toIntlLocale(locale), {
            maximumFractionDigits: 2,
          }).format(purchases.lowUsageCredits),
        }),
  ].filter(Boolean);
}
