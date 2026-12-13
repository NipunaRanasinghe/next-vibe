import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { Span } from "next-vibe/ui/components/span";
import { cn } from "next-vibe/unified-ui/_shared/cn";
import type { JSX } from "react";

import { scopedTranslation } from "../i18n";
import {
  formatMediaRefusalCredits,
  type MediaRefusalQuote,
} from "../media-refusal";

export function MediaRefusalWarning({
  quote,
  locale,
  className,
}: {
  quote?: MediaRefusalQuote;
  locale: CountryLanguage;
  className?: string;
}): JSX.Element | null {
  if (!quote) {
    return null;
  }
  const { t } = scopedTranslation.scopedT(locale);
  return (
    <Span
      className={cn(
        "block whitespace-normal text-xs text-amber-700 dark:text-amber-300",
        className,
      )}
    >
      {t("mediaRefusal.warning", {
        provider: quote.provider,
        credits: formatMediaRefusalCredits(quote.credits, locale),
      })}
    </Span>
  );
}
