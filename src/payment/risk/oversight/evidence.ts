import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { toIntlLocale } from "next-vibe/core/i18n/core/language-utils";
import { z } from "zod";

import { billingNameIssueSchema } from "../billing-name";
import {
  assessmentSignalLabel,
  type PaymentRiskSignal,
  paymentRiskSignalSchema,
} from "../rules";
import { scopedTranslation } from "./i18n";

export const oversightSignalSchema = paymentRiskSignalSchema
  .pick({ code: true, points: true })
  .extend({
    label: z.string(),
    evidence: z.array(
      z.object({
        key: z.string(),
        label: z.string(),
        value: z.union([z.number(), z.string(), z.boolean()]),
        displayValue: z.string(),
      }),
    ),
  });

const NUMBER_KEYS = [
  "score",
  "days",
  "count",
  "minutes",
  "credits",
  "cardCount",
  "providerAccountCount",
  "earlyAvsFailedPayments",
] as const;
const STATE_KEYS = ["state", "zipState", "cityState"] as const;
const COUNTRY_KEYS = [
  "country",
  "billingCountry",
  "cardCountry",
  "accountCountry",
  "emailCountry",
  "checkoutCountry",
] as const;
const BOOLEAN_KEYS = [
  "verified",
  "ipBased",
  "avsAddressFailed",
  "avsZipFailed",
  "crossContinent",
  "rapidPaidPurchases",
] as const;
const processorLevels = z.enum([
  "normal",
  "elevated",
  "highest",
  "not_assessed",
  "unknown",
]);

/** Only evidence fields known to be safe for this view enter its response. */
export function describeOversightSignal(
  signal: PaymentRiskSignal,
  locale: CountryLanguage,
): z.infer<typeof oversightSignalSchema> {
  const { t } = scopedTranslation.scopedT(locale);
  const intlLocale = toIntlLocale(locale);
  const number = new Intl.NumberFormat(intlLocale, {
    maximumFractionDigits: 2,
  });
  const country = new Intl.DisplayNames(intlLocale, { type: "region" });
  const evidence: z.infer<typeof oversightSignalSchema>["evidence"] = [];

  for (const key of NUMBER_KEYS) {
    const value = signal.evidence[key];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      continue;
    }
    if (
      key === "earlyAvsFailedPayments" &&
      (!Number.isSafeInteger(value) || value < 2)
    ) {
      continue;
    }
    evidence.push({
      key,
      label: t(`evidence.${key}`),
      value,
      displayValue: number.format(value),
    });
  }
  for (const key of COUNTRY_KEYS) {
    const value = signal.evidence[key];
    if (typeof value === "string" && /^[A-Z]{2}$/u.test(value)) {
      evidence.push({
        key,
        label: t(`evidence.${key}`),
        value,
        displayValue: country.of(value) ?? value,
      });
    }
  }
  for (const key of STATE_KEYS) {
    const value = signal.evidence[key];
    if (typeof value === "string" && /^[A-Z]{2}$/u.test(value)) {
      evidence.push({
        key,
        label: t(`evidence.${key}`),
        value,
        displayValue: value,
      });
    }
  }
  for (const key of BOOLEAN_KEYS) {
    const value = signal.evidence[key];
    if (typeof value === "boolean") {
      evidence.push({
        key,
        label: t(`evidence.${key}`),
        value,
        displayValue: t(value ? "yes" : "no"),
      });
    }
  }
  const level = processorLevels.safeParse(signal.evidence.level);
  if (level.success) {
    evidence.push({
      key: "level",
      label: t("evidence.level"),
      value: level.data,
      displayValue: t(`processorLevel.${level.data}`),
    });
  }
  const billingNameIssue = billingNameIssueSchema.safeParse(
    signal.evidence.billingNameIssue,
  );
  if (billingNameIssue.success) {
    evidence.push({
      key: "billingNameIssue",
      label: t("evidence.billingNameIssue"),
      value: billingNameIssue.data,
      displayValue: t(`billingNameIssue.${billingNameIssue.data}`),
    });
  }

  return {
    code: signal.code,
    points: signal.points,
    label: assessmentSignalLabel(signal, locale),
    evidence,
  };
}
