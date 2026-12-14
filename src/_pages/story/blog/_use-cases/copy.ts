import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { TranslatedKeyType } from "next-vibe/core/i18n/core/scoped-translation";

import { getPricingParams } from "@/products/repository-client";

import { subjectModelName, type UseCase } from "./catalog";
import { scopedTranslation } from "./i18n";

/**
 * Copy params: the subject's model name plus canonical prices and free-credit
 * amounts, so no locale file hardcodes a price or a credit count.
 */
export function buildUseCaseParams(
  subject: UseCase,
  locale: CountryLanguage,
): Record<string, string> {
  return { ...getPricingParams(locale), model: subjectModelName(subject) };
}

/** Shared by the article, metadata, blog index and structured data. */
export function getUseCaseSummary(
  subject: UseCase,
  locale: CountryLanguage,
): Record<"title" | "excerpt" | "category" | "readTime", TranslatedKeyType> {
  const { t } = scopedTranslation.scopedT(locale);
  const params = buildUseCaseParams(subject, locale);
  return {
    title: t(`posts.${subject}.title`, params),
    excerpt: t(`posts.${subject}.description`, params),
    category: t("common.category"),
    readTime: t("common.readTime"),
  };
}
