import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { toIntlLocale } from "next-vibe/core/i18n/core/language-utils";
import type { InferenceAccessRefusal } from "next-vibe/core/route/response.schema";

import { API_KEYS_PAGE_PATH } from "@/api-keys/constants";
import { formatCreditAmount } from "@/products/credit-money";

import { scopedTranslation } from "./i18n";

export function inferenceVerificationUrl(
  remoteUrl: string,
  locale: CountryLanguage,
): string | undefined {
  const remote = URL.parse(remoteUrl);
  if (
    !remote ||
    (remote.protocol !== "https:" && remote.protocol !== "http:")
  ) {
    return undefined;
  }
  return `${remote.origin}/${locale}/${API_KEYS_PAGE_PATH}?verify=1`;
}

export function describeInferenceAccess(
  refusal: InferenceAccessRefusal,
  locale: CountryLanguage,
): {
  title: string;
  reason: string;
  remaining: string;
  unlocks: string | null;
  verificationUrl: string | undefined;
} {
  const { t } = scopedTranslation.scopedT(locale);
  const needsId = refusal.reason === "id_check_required";
  return {
    title: t(needsId ? "inferenceAccess.idTitle" : "inferenceAccess.capTitle"),
    reason: t(
      needsId ? "inferenceAccess.idReason" : "inferenceAccess.capReason",
    ),
    remaining: t("inferenceAccess.remaining", {
      credits: formatCreditAmount(refusal.remainingCredits, locale),
    }),
    unlocks: refusal.unlocksAt
      ? t("inferenceAccess.unlocks", {
          date: new Intl.DateTimeFormat(toIntlLocale(locale), {
            dateStyle: "medium",
            timeStyle: "short",
          }).format(new Date(refusal.unlocksAt)),
        })
      : null,
    verificationUrl: inferenceVerificationUrl(refusal.verificationUrl, locale),
  };
}
