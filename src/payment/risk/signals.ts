import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { toIntlLocale } from "next-vibe/core/i18n/core/language-utils";
import { z } from "zod";

import { PaymentRiskLevelDB } from "./enum";
import { scopedTranslation } from "./i18n";

export const cardRiskSchema = z.object({
  whopScore: z.number().nullable(),
  threeDsUnverified: z.boolean(),
  countryMismatch: z.boolean(),
  addressMismatch: z.boolean(),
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
): number {
  // 3DS, country differences and low usage provide context. A high score,
  // an inconsistent address and an early escalation can each flag the mail.
  return [
    typeof card?.whopScore === "number" && card.whopScore >= 50,
    card?.addressMismatch,
    purchases?.rapidLadder,
  ].filter(Boolean).length;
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
    card.countryMismatch ? t("countryMismatch") : "",
    card.addressMismatch ? t("addressMismatch") : "",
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
