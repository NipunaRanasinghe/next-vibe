"use client";

/**
 * Account-facing notice shown when card payments are blocked on the viewer's
 * account. Explains stolen-card fraud protection concisely and links to the
 * account support page for appeals. Works on both web and native via next-vibe/ui.
 */

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { Div } from "next-vibe/ui/components/div";
import { Shield } from "next-vibe/ui/components/icons/Shield";
import { Link } from "next-vibe/ui/components/link";
import { Span } from "next-vibe/ui/components/span";
import { cn } from "next-vibe/unified-ui/_shared/cn";
import type { JSX } from "react";

import { buildCardPaymentAppealPath } from "./card-access";
import { scopedTranslation } from "./i18n";

interface CardPaymentsBlockedNoticeProps {
  locale: CountryLanguage;
  /** True when the crypto-only NOWPayments checkout rail is open for this viewer. */
  cryptoAvailable: boolean;
  className?: string;
}

export function CardPaymentsBlockedNotice({
  locale,
  cryptoAvailable,
  className,
}: CardPaymentsBlockedNoticeProps): JSX.Element {
  const { t } = scopedTranslation.scopedT(locale);

  return (
    <Div
      aria-live="polite"
      data-testid="card-payments-blocked-notice"
      className={cn(
        "flex items-start gap-2.5 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-foreground",
        className,
      )}
    >
      <Shield className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
      <Div className="flex min-w-0 flex-col gap-1">
        <Span>
          {cryptoAvailable
            ? t("availability.cardBlocked")
            : t("availability.cardBlockedNoCrypto")}
        </Span>
        <Link
          href={buildCardPaymentAppealPath(locale)}
          className="w-fit font-medium text-primary underline underline-offset-4 hover:text-primary/80"
        >
          {t("availability.cardBlockedAppeal")}
        </Link>
      </Div>
    </Div>
  );
}
