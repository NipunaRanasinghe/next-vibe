"use client";

/**
 * "Your payment didn't go through": shown on the subscription pages when the
 * buyer's latest checkout (last 24 h) was declined or left unfinished, or
 * when a provider sent them back with a failed/canceled status. Says why
 * (decline reason from the provider's code), then offers the two ways out
 * side by side: card again (same provider page, other card) and crypto
 * (NOWPayments). Packs also get the honest line about
 * Whop's local methods (one-time payments only, where Whop offers them).
 */

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";
import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { AlertCircle } from "next-vibe/ui/components/icons/AlertCircle";
import { CreditCard } from "next-vibe/ui/components/icons/CreditCard";
import { Loader2 } from "next-vibe/ui/components/icons/Loader2";
import { Link } from "next-vibe/ui/components/link";
import { Span } from "next-vibe/ui/components/span";
import { assignUrl } from "next-vibe/ui/lib/location";
import { useEndpoint } from "next-vibe/unified-ui/hooks/use-endpoint";
import type { JSX } from "react";
import { useEffect, useState } from "react";

import purchaseDefinitions from "@/credits/purchase/definition";
import {
  isCardPaymentsBlockedError,
  resolveCheckoutMethodVisibility,
} from "@/payment/checkout/card-access";
import { CardPaymentsBlockedNotice } from "@/payment/checkout/card-blocked-notice";
import { CryptoCheckoutOption } from "@/payment/checkout/crypto-checkout-option";
import {
  CRYPTO_FALLBACK_MIN_USD,
  cryptoAmountUsd,
} from "@/payment/checkout/crypto-coins";
import { declineReason } from "@/payment/checkout/decline-reason";
import { scopedTranslation as checkoutScopedTranslation } from "@/payment/checkout/i18n";
import { PaymentProvider, type PaymentProviderValue } from "@/payment/enum";
import { ProductIds } from "@/products/platform-products";
import { getTierProductForPlan } from "@/products/repository-client";

import subscriptionCreateDefinitions from "./create/definition";
import { BillingInterval } from "./enum";
import { useSubscription } from "./hooks";

export type CheckoutReturnStatus = "failed" | "canceled";
export type CheckoutRetryKind = "subscription" | "credits";

interface CheckoutRetryProps {
  locale: CountryLanguage;
  user: JwtPayloadType;
  logger: EndpointLogger;
  /** Status the provider sent the buyer back with (URL), if any. */
  returnStatus?: CheckoutReturnStatus | null;
  /** What the returning checkout was for (URL `type`). */
  returnKind?: CheckoutRetryKind;
}

export function CheckoutRetry({
  locale,
  user,
  logger,
  returnStatus = null,
  returnKind = "subscription",
}: CheckoutRetryProps): JSX.Element | null {
  const { t } = checkoutScopedTranslation.scopedT(locale);
  const [dismissed, setDismissed] = useState(false);

  const subscription = useSubscription(logger, user);
  const data = subscription.read?.data;
  const unpaid = data?.unpaidCheckout;

  const packEndpoint = useEndpoint(purchaseDefinitions, {}, logger, user);
  const planEndpoint = useEndpoint(
    subscriptionCreateDefinitions,
    {},
    logger,
    user,
  );
  const packResponse = packEndpoint.create?.response;
  const planResponse = planEndpoint.create?.response;
  const packBlockedError = isCardPaymentsBlockedError(packResponse);
  const planBlockedError = isCardPaymentsBlockedError(planResponse);
  const checkoutUrl =
    (packResponse?.success === true ? packResponse.data.checkoutUrl : null) ??
    (planResponse?.success === true ? planResponse.data.checkoutUrl : null);
  const submitError =
    packResponse?.success === false && !packBlockedError
      ? packResponse.message
      : planResponse?.success === false && !planBlockedError
        ? planResponse.message
        : null;
  const submitting =
    (packEndpoint.create?.isSubmitting ?? false) ||
    (planEndpoint.create?.isSubmitting ?? false) ||
    Boolean(checkoutUrl);

  useEffect(() => {
    if (checkoutUrl) {
      assignUrl(checkoutUrl);
    }
  }, [checkoutUrl]);

  if (
    user.isPublic ||
    dismissed ||
    (subscription.read?.isLoading && !data) ||
    (!unpaid && !returnStatus)
  ) {
    return null;
  }

  const failed = unpaid
    ? unpaid.status === "failed"
    : returnStatus === "failed";
  const kind: CheckoutRetryKind = unpaid?.kind ?? returnKind;
  const quantity = unpaid?.quantity ?? 1;
  const planId = unpaid?.planId;
  const interval = unpaid?.billingInterval ?? BillingInterval.MONTHLY;
  const tierProductId = planId ? getTierProductForPlan(planId) : null;
  // A plan retry needs the plan it was for; without it the buttons go to
  // the buy page instead.
  const canResubmit = kind === "credits" || Boolean(planId && tierProductId);
  const cardPaymentsBlocked =
    packBlockedError || planBlockedError || data?.cardPaymentsBlocked === true;
  const visibility = resolveCheckoutMethodVisibility({
    checkoutProviders: data?.checkoutProviders,
    nowPaymentsAcceptsCards: data?.nowPaymentsAcceptsCards === true,
    cardPaymentsBlocked,
  });
  const cardProvider = visibility.cardProvider;
  const amountUsd =
    kind === "credits"
      ? cryptoAmountUsd(ProductIds.CREDIT_PACK, "one_time") * quantity
      : tierProductId
        ? cryptoAmountUsd(
            tierProductId,
            interval === BillingInterval.YEARLY ? "year" : "month",
          )
        : 0;

  const startCheckout = (provider: typeof PaymentProviderValue): void => {
    if (kind === "credits") {
      const form = packEndpoint.create?.form;
      form?.setValue("productId", ProductIds.CREDIT_PACK);
      form?.setValue("quantity", quantity);
      form?.setValue("provider", provider);
      void packEndpoint.create?.onSubmit?.();
      return;
    }
    if (!planId) {
      return;
    }
    const form = planEndpoint.create?.form;
    form?.setValue("plan", planId, { shouldDirty: true });
    form?.setValue("billingInterval", interval, { shouldDirty: true });
    form?.setValue("provider", provider, { shouldDirty: true });
    void planEndpoint.create?.onSubmit?.();
  };

  const buyHref = `/${locale}/subscription/buy`;

  return (
    <Div
      role="alert"
      data-testid="checkout-retry"
      data-status={failed ? "failed" : "pending"}
      className="mx-4 mb-4 flex flex-col gap-4 rounded-xl border border-warning/40 bg-warning/10 p-4 sm:p-5"
    >
      <Div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
        <Div className="flex min-w-0 flex-col gap-1">
          <Span className="text-base font-semibold">
            {failed ? t("retry.failedTitle") : t("retry.pendingTitle")}
          </Span>
          <Span className="text-sm">
            {failed
              ? `${t(`retry.reason.${declineReason(unpaid?.failureCode)}`)} ${t("retry.nothingCharged")}`
              : `${t("retry.nothingCharged")} ${t("retry.pendingBody")}`}
          </Span>
        </Div>
      </Div>

      {cardPaymentsBlocked && (
        <CardPaymentsBlockedNotice
          locale={locale}
          cryptoAvailable={visibility.showCryptoOption}
        />
      )}

      {canResubmit ? (
        (cardProvider !== null || visibility.showCryptoOption) && (
          <Div className="grid gap-3 sm:grid-cols-2">
            {cardProvider !== null && (
              <Button
                type="button"
                variant="outline"
                data-testid="checkout-retry-card"
                className="h-auto justify-start whitespace-normal p-4"
                disabled={submitting}
                onClick={() => startCheckout(cardProvider)}
              >
                {submitting ? (
                  <Loader2 className="mr-3 h-6 w-6 shrink-0 animate-spin" />
                ) : (
                  <CreditCard className="mr-3 h-6 w-6 shrink-0 text-primary" />
                )}
                <Div className="min-w-0 text-left">
                  <Div className="font-semibold">
                    {submitting ? t("retry.opening") : t("retry.retryCard")}
                  </Div>
                  <Div className="text-sm text-muted-foreground">
                    {t("retry.retryCardHint")}
                  </Div>
                </Div>
              </Button>
            )}
            {visibility.showCryptoOption && (
              <CryptoCheckoutOption
                amountUsd={amountUsd}
                minimumUsd={data?.cryptoMinUsd ?? CRYPTO_FALLBACK_MIN_USD}
                acceptsCards={visibility.cryptoAcceptsCards}
                title={t("retry.payCrypto")}
                description={t("retry.payCryptoHint")}
                belowMinimumNotice={t("availability.cryptoAmountBelowMinimum")}
                onSelect={() => startCheckout(PaymentProvider.NOWPAYMENTS)}
              />
            )}
          </Div>
        )
      ) : !cardPaymentsBlocked || visibility.showCryptoOption ? (
        <Link
          href={buyHref}
          className="w-fit text-sm font-medium underline"
          data-testid="checkout-retry-buy-link"
        >
          {t("retry.seePlans")}
        </Link>
      ) : null}

      {submitError && (
        <Div role="alert" className="text-sm text-destructive">
          {submitError}
        </Div>
      )}

      <Div className="flex flex-wrap items-end justify-between gap-3">
        {!cardPaymentsBlocked ? (
          <Span className="max-w-prose text-xs text-muted-foreground">
            {kind === "credits"
              ? t("retry.localMethods")
              : t("retry.planMethods")}
          </Span>
        ) : (
          <Span />
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setDismissed(true)}
        >
          {t("retry.dismiss")}
        </Button>
      </Div>
    </Div>
  );
}
