/**
 * Subscription Widget
 * Displays subscription information - exact copy of SubscriptionStatusCard
 */

"use client";

import { Badge } from "next-vibe/ui/components/badge";
import { Button } from "next-vibe/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "next-vibe/ui/components/card";
import { Div } from "next-vibe/ui/components/div";
import { AlertCircle } from "next-vibe/ui/components/icons/AlertCircle";
import { Bitcoin } from "next-vibe/ui/components/icons/Bitcoin";
import { CreditCard } from "next-vibe/ui/components/icons/CreditCard";
import { ExternalLink } from "next-vibe/ui/components/icons/ExternalLink";
import { MotionDiv } from "next-vibe/ui/components/motion";
import { P } from "next-vibe/ui/components/typography";
import { useRouter } from "next-vibe/ui/hooks/use-navigation";
import { assignUrl, getCurrentOrigin } from "next-vibe/ui/lib/location";
import {
  useWidgetLocale,
  useWidgetLogger,
  useWidgetPlatform,
  useWidgetTranslation,
  useWidgetUser,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { EndpointsPage } from "next-vibe/unified-ui/renderers/web/EndpointsPage";
import type { JSX } from "react";

import { resolveCheckoutMethodVisibility } from "@/payment/checkout/card-access";
import { CardPaymentsBlockedNotice } from "@/payment/checkout/card-blocked-notice";
import { PaymentProvider } from "@/payment/enum";
import { useCustomerPortal } from "@/payment/portal/hooks";
import { scopedTranslation as productsScopedTranslation } from "@/products/i18n";
import {
  getSubscriptionTiers,
  getTierProductForPlan,
} from "@/products/repository-client";

import { WhopSubscriptionCancel } from "./cancel/widget";
import type definition from "./definition";
import { SubscriptionStatus } from "./enum";
import { SubscriptionPastDueNotice } from "./past-due-notice";
import providerSwitchDefinitions from "./provider-switch/definition";
import { useProviderSwitchOffer } from "./provider-switch/hooks";
import { scopedTranslation as providerSwitchScopedTranslation } from "./provider-switch/i18n";

/**
 * Format date for display
 */
function formatDate(date: string | Date, locale: string): string {
  return new Date(date).toLocaleDateString(locale);
}

function getSubscriptionProviderIcon(provider?: string): JSX.Element {
  if (provider === PaymentProvider.NOWPAYMENTS) {
    return <Bitcoin className="h-5 w-5 text-orange-500" />;
  }
  return <CreditCard className="h-5 w-5 text-primary" />;
}

/**
 * Subscription Overview Container Widget
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function SubscriptionOverviewContainer(_props: {
  field: (typeof definition.GET)["fields"];
}): JSX.Element {
  const t = useWidgetTranslation<typeof definition.GET>();
  const subscription = useWidgetValue<typeof definition.GET>();
  const locale = useWidgetLocale();
  const user = useWidgetUser();
  const logger = useWidgetLogger();
  const router = useRouter();
  const platform = useWidgetPlatform();
  const portal = useCustomerPortal(logger, user);
  const { t: productsT } = productsScopedTranslation.scopedT(locale);
  const { t: switchT } = providerSwitchScopedTranslation.scopedT(locale);
  // Card plans on the paused processor get the "move your plan" card; it
  // renders nothing until a switch provider is live.
  const canMoveProvider =
    Boolean(subscription?.hasSubscription) &&
    subscription?.provider === PaymentProvider.STRIPE &&
    subscription?.status !== SubscriptionStatus.CANCELED;
  const { live: moveOfferLive, pastDue: moveOfferPastDue } =
    useProviderSwitchOffer(logger, user, canMoveProvider);

  if (!subscription) {
    return <Div />;
  }

  const { status, billingInterval, currentPeriodStart } = subscription;
  const checkoutVisibility = resolveCheckoutMethodVisibility({
    checkoutProviders: subscription.checkoutProviders,
    nowPaymentsAcceptsCards: subscription.nowPaymentsAcceptsCards === true,
    cardPaymentsBlocked: subscription.cardPaymentsBlocked === true,
  });

  if (!subscription.hasSubscription || !status || !billingInterval) {
    return (
      <MotionDiv
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2 }}
      >
        <Card className="border-2 border-dashed">
          <CardHeader>
            <CardTitle className="flex items-center gap-3">
              <Div className="p-2 rounded-lg bg-primary/10">
                <CreditCard className="h-6 w-6 text-primary" />
              </Div>
              {t("noSubscription.title")}
            </CardTitle>
            <CardDescription>{t("noSubscription.description")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {checkoutVisibility.cardPaymentsBlocked && (
              <CardPaymentsBlockedNotice
                locale={locale}
                cryptoAvailable={checkoutVisibility.showCryptoOption}
              />
            )}
            <Button
              type="button"
              onClick={() => {
                router.push(`/${locale}/subscription/buy`);
              }}
              className="w-full"
            >
              {t("noSubscription.cta")}
            </Button>
          </CardContent>
        </Card>
      </MotionDiv>
    );
  }

  const tierProduct = subscription.plan
    ? getTierProductForPlan(subscription.plan)
    : null;
  const tier = tierProduct
    ? getSubscriptionTiers(locale).find(
        (entry) => entry.productId === tierProduct,
      )
    : undefined;

  const isCanceled = status === SubscriptionStatus.CANCELED;
  const isWhop = subscription.provider === PaymentProvider.WHOP;
  const cancelAt =
    subscription.cancelAt ??
    (subscription.cancelAtPeriodEnd
      ? subscription.currentPeriodEnd
      : undefined);
  const isCanceling =
    !isCanceled && (subscription.cancelAtPeriodEnd || Boolean(cancelAt));
  const isPastDue = status === SubscriptionStatus.PAST_DUE || moveOfferPastDue;
  const showEndDate = isCanceling || !isPastDue;

  const getProviderName = (provider?: string): string => {
    if (provider === PaymentProvider.NOWPAYMENTS) {
      return t("enums.paymentProvider.nowpayments");
    }
    if (provider === PaymentProvider.WHOP) {
      return t("enums.paymentProvider.whop");
    }
    return t("enums.paymentProvider.stripe");
  };

  const handleManageSubscription = async (): Promise<void> => {
    if (subscription.provider === PaymentProvider.NOWPAYMENTS) {
      alert(t("manage.nowpayments.info")); // TODO should not use alert at all. super shitty ux. needs proper solution with brain activated!

      return;
    }

    portal.create.setValue(
      "returnUrl",
      `${getCurrentOrigin()}/${locale}/subscription`,
    );
    await portal.create.submitForm({
      onSuccess: ({ responseData }) => {
        if (responseData.customerPortalUrl) {
          assignUrl(responseData.customerPortalUrl);
        } else {
          // Click did nothing for the user - no URL to send them to
          logger.error("Customer portal response had no URL", undefined, {
            component: "SubscriptionOverviewContainer",
            operation: "manageSubscription",
            provider: subscription.provider ?? null,
          });
        }
      },
      onError: ({ error }) => {
        alert(error.message ?? t("manage.portal.error")); // TODO should not use alert at all. super shitty ux. needs proper solution with brain activated!
      },
    });
  };

  return (
    <MotionDiv
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.2 }}
    >
      {canMoveProvider && (
        <EndpointsPage
          logger={logger}
          endpoint={providerSwitchDefinitions}
          forceMethod="GET"
          locale={locale}
          user={user}
          platform={platform}
        />
      )}
      <Card className="border-2 border-primary">
        <CardHeader>
          <Div className="flex flex-wrap items-start justify-between gap-3">
            <Div className="flex flex-col gap-1">
              <CardTitle className="flex items-center gap-3">
                <Div className="p-2 rounded-lg bg-primary/10">
                  <CreditCard className="h-6 w-6 text-primary" />
                </Div>
                {t("title")}
              </CardTitle>
              <CardDescription>
                {tier
                  ? t("tiers.picked", {
                      plan: productsT(tier.name),
                      credits: tier.creditsLabel,
                    })
                  : t("description")}
              </CardDescription>
            </Div>
            <Div className="flex flex-wrap gap-2">
              <Badge
                className={
                  isCanceled
                    ? "bg-destructive text-destructive-foreground"
                    : isCanceling || isPastDue
                      ? "bg-warning text-warning-foreground"
                      : "bg-success text-success-foreground"
                }
              >
                {isCanceled
                  ? t(status)
                  : isCanceling
                    ? t("enums.status.canceling")
                    : t(isPastDue ? SubscriptionStatus.PAST_DUE : status)}
              </Badge>
              <Badge variant="outline" className="flex items-center gap-1">
                {getSubscriptionProviderIcon(subscription.provider)}
                {getProviderName(subscription.provider)}
              </Badge>
            </Div>
          </Div>
        </CardHeader>
        <CardContent>
          {isCanceled ? (
            <Div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Div className="p-4 rounded-lg bg-accent border">
                <Div className="text-sm text-muted-foreground mb-1">
                  {t("canceledOn")}
                </Div>
                <Div className="text-lg font-semibold">
                  {subscription.canceledAt
                    ? formatDate(subscription.canceledAt, locale)
                    : subscription.endedAt
                      ? formatDate(subscription.endedAt, locale)
                      : t("notAvailable")}
                </Div>
              </Div>
              <Div className="p-4 rounded-lg bg-accent border">
                <Div className="text-sm text-muted-foreground mb-1">
                  {t("endedOn")}
                </Div>
                <Div className="text-lg font-semibold">
                  {subscription.endedAt
                    ? formatDate(subscription.endedAt, locale)
                    : subscription.currentPeriodEnd
                      ? formatDate(subscription.currentPeriodEnd, locale)
                      : t("notAvailable")}
                </Div>
              </Div>
            </Div>
          ) : (
            <Div
              className={
                showEndDate
                  ? "grid grid-cols-1 md:grid-cols-3 gap-4"
                  : "grid grid-cols-1 md:grid-cols-2 gap-4"
              }
            >
              <Div className="p-4 rounded-lg bg-accent border">
                <Div className="text-sm text-muted-foreground mb-1">
                  {t("billingInterval")}
                </Div>
                <Div className="text-lg font-semibold capitalize">
                  {t(billingInterval)}
                </Div>
              </Div>
              <Div className="p-4 rounded-lg bg-accent border">
                <Div className="text-sm text-muted-foreground mb-1">
                  {t("currentPeriodStart")}
                </Div>
                <Div className="text-lg font-semibold">
                  {currentPeriodStart
                    ? formatDate(currentPeriodStart, locale)
                    : t("notAvailable")}
                </Div>
              </Div>
              {showEndDate && (
                <Div className="p-4 rounded-lg bg-accent border">
                  <Div className="text-sm text-muted-foreground mb-1">
                    {isCanceling ? t("endsOn") : t("nextBillingDate")}
                  </Div>
                  <Div className="text-lg font-semibold">
                    {isCanceling
                      ? cancelAt
                        ? formatDate(cancelAt, locale)
                        : t("notAvailable")
                      : subscription.currentPeriodEnd
                        ? formatDate(subscription.currentPeriodEnd, locale)
                        : t("notAvailable")}
                  </Div>
                </Div>
              )}
            </Div>
          )}

          {/* Cancellation Warning */}
          {isCanceling && (
            <Div className="mt-4 p-4 rounded-lg bg-warning/10 border border-warning/30">
              <Div className="flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-warning shrink-0 mt-0.5" />
                <Div className="text-sm text-warning-foreground">
                  <Div className="font-semibold mb-1">
                    {t("cancellation.title")}
                  </Div>
                  <Div>
                    {t("cancellation.description", {
                      date: cancelAt
                        ? formatDate(cancelAt, locale)
                        : t("notAvailable"),
                    })}
                  </Div>
                </Div>
              </Div>
            </Div>
          )}

          {isPastDue && (
            <SubscriptionPastDueNotice
              locale={locale}
              gracePeriodEndsAt={subscription.gracePeriodEndsAt}
              retryPaymentUrl={subscription.retryPaymentUrl}
              cardCountry={subscription.cardCountry}
              switchAvailable={moveOfferLive}
              cardPaymentsBlocked={checkoutVisibility.cardPaymentsBlocked}
              cryptoAvailable={checkoutVisibility.showCryptoOption}
              onUpdatePaymentMethod={handleManageSubscription}
            />
          )}

          {/* Canceled Info */}
          {isCanceled && (
            <Div className="mt-4 p-4 rounded-lg bg-destructive/10 border border-destructive/30">
              <Div className="flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
                <Div className="text-sm text-destructive-foreground">
                  <Div className="font-semibold mb-1">
                    {t("canceled.title")}
                  </Div>
                  <Div>{t("canceled.description")}</Div>
                </Div>
              </Div>
            </Div>
          )}

          {/* Management Button */}
          {!isCanceled && (
            <Div className="mt-6 pt-4 border-t flex flex-col gap-2">
              {moveOfferLive && (
                <P className="m-0 text-sm text-muted-foreground">
                  {switchT("manage.moveFirst")}
                </P>
              )}
              {isWhop &&
                !isCanceling &&
                subscription.providerSubscriptionId && (
                  <WhopSubscriptionCancel
                    locale={locale}
                    user={user}
                    logger={logger}
                    platform={platform}
                  />
                )}
              <Button
                type="button"
                onClick={() => {
                  void handleManageSubscription();
                }}
                variant={isWhop ? "ghost" : "outline"}
                className="w-full h-auto min-h-10 whitespace-normal"
              >
                <ExternalLink className="h-4 w-4 mr-2" />
                {moveOfferLive
                  ? switchT("manage.cancelOld")
                  : subscription.provider === PaymentProvider.NOWPAYMENTS
                    ? t("manage.nowpayments.button")
                    : isWhop
                      ? t("manage.whop.button")
                      : t("manage.stripe.button")}
              </Button>
            </Div>
          )}
        </CardContent>
      </Card>
    </MotionDiv>
  );
}
