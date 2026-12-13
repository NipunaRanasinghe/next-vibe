"use client";

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { formatSimpleDate } from "next-vibe/core/i18n/core/localization-utils";
import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { AlertCircle } from "next-vibe/ui/components/icons/AlertCircle";
import { Bitcoin } from "next-vibe/ui/components/icons/Bitcoin";
import { Coins } from "next-vibe/ui/components/icons/Coins";
import { RefreshCw } from "next-vibe/ui/components/icons/RefreshCw";
import { Link } from "next-vibe/ui/components/link";
import { assignUrl } from "next-vibe/ui/lib/location";
import { type JSX, useEffect, useState } from "react";

import { CardPaymentsBlockedNotice } from "@/payment/checkout/card-blocked-notice";

import { scopedTranslation } from "./i18n";
import { PROVIDER_SWITCH_ANCHOR } from "./provider-switch/anchor";
import { scopedTranslation as switchScopedTranslation } from "./provider-switch/i18n";

interface SubscriptionPastDueNoticeProps {
  locale: CountryLanguage;
  /** Last day the plan stays live while Stripe retries. */
  gracePeriodEndsAt: string | undefined;
  /** Stripe-hosted page of the failed invoice (approve 3DS / e-mandate, or pay with another card). */
  retryPaymentUrl: string | undefined;
  /** ISO country of the card on file (from Stripe, not IP). */
  cardCountry: string | undefined;
  switchAvailable?: boolean;
  /** True when card payments are blocked on the viewer's account. */
  cardPaymentsBlocked?: boolean;
  /** True when crypto-only NOWPayments checkout is available. */
  cryptoAvailable?: boolean;
  /** Fallback when no open invoice page is known: the provider's billing portal. */
  onUpdatePaymentMethod: () => void | Promise<void>;
}

function scheduleGraceExpiry(
  end: number,
  refresh: (now: number) => void,
): ReturnType<typeof setTimeout> {
  return setTimeout(() => refresh(Date.now()), Math.max(0, end - Date.now()));
}

/**
 * Gives past-due subscribers the available renewal and top-up options.
 */
export function SubscriptionPastDueNotice({
  locale,
  gracePeriodEndsAt,
  retryPaymentUrl,
  cardCountry,
  switchAvailable,
  cardPaymentsBlocked = false,
  cryptoAvailable = true,
  onUpdatePaymentMethod,
}: SubscriptionPastDueNoticeProps): JSX.Element {
  const { t } = scopedTranslation.scopedT(locale);
  const { t: switchT } = switchScopedTranslation.scopedT(locale);
  const buyPath = `/${locale}/subscription/buy`;
  const [checkedAt, setCheckedAt] = useState(Date.now);
  const graceEnd = gracePeriodEndsAt ? new Date(gracePeriodEndsAt) : null;
  const graceEndMs = graceEnd?.getTime();
  const liveGrace = graceEnd && graceEnd.getTime() > checkedAt;

  useEffect(() => {
    if (graceEndMs === undefined || !Number.isFinite(graceEndMs)) {
      return undefined;
    }
    const timer = scheduleGraceExpiry(graceEndMs, setCheckedAt);
    return (): void => clearTimeout(timer);
  }, [graceEndMs]);

  const handleRetry = async (): Promise<void> => {
    if (retryPaymentUrl) {
      assignUrl(retryPaymentUrl);
      return;
    }
    await onUpdatePaymentMethod();
  };

  return (
    <Div className="mt-4 p-4 rounded-lg bg-warning/10 border border-warning/30">
      <Div className="flex items-start gap-3">
        <AlertCircle className="h-5 w-5 text-warning shrink-0 mt-0.5" />
        <Div className="flex min-w-0 flex-1 flex-col gap-2 text-sm">
          <Div className="font-semibold text-warning">
            {t(switchAvailable ? "pastDue.renewalPaused" : "pastDue.title")}
          </Div>
          {liveGrace && (
            <Div>
              {t("pastDue.description", {
                date: formatSimpleDate(graceEnd, locale),
              })}
            </Div>
          )}
          <Div className="text-muted-foreground">
            {switchAvailable ? switchT("widget.pastDue") : t("pastDue.reason")}
          </Div>
          {!cardPaymentsBlocked && !switchAvailable && cardCountry === "IN" && (
            <Div className="text-muted-foreground">
              {t("pastDue.indiaMandate")}
            </Div>
          )}
          {cardPaymentsBlocked && (
            <CardPaymentsBlockedNotice
              locale={locale}
              cryptoAvailable={cryptoAvailable}
            />
          )}
          <Div className="mt-2 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {cardPaymentsBlocked ? null : switchAvailable ? (
              <Button
                asChild
                size="sm"
                className="h-auto min-h-9 whitespace-normal"
              >
                <Link href={`#${PROVIDER_SWITCH_ANCHOR}`}>
                  {switchT("widget.cta")}
                </Link>
              </Button>
            ) : (
              <Button
                type="button"
                onClick={handleRetry}
                size="sm"
                className="h-auto min-h-9 whitespace-normal"
              >
                <RefreshCw className="h-4 w-4 mr-2" />
                {t("pastDue.retry")}
              </Button>
            )}
            {liveGrace && (!cardPaymentsBlocked || cryptoAvailable) && (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-auto min-h-9 whitespace-normal"
              >
                <Link href={buyPath}>
                  <Coins className="h-4 w-4 mr-2" />
                  {t("pastDue.buyPack")}
                </Link>
              </Button>
            )}
            {(!cardPaymentsBlocked || cryptoAvailable) && (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-auto min-h-9 whitespace-normal"
              >
                <Link href={buyPath}>
                  <Bitcoin className="h-4 w-4 mr-2 text-orange-500" />
                  {t("pastDue.payCrypto")}
                </Link>
              </Button>
            )}
          </Div>
        </Div>
      </Div>
    </Div>
  );
}
