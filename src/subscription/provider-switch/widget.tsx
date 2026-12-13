/**
 * Subscription Provider Switch Widget
 *
 * GET: the "move your plan" card on the subscription page. Renders nothing
 * unless a switch provider is live and this account has a card plan to move.
 * POST: start the move from the tools page and show the checkout link.
 */

"use client";

import { Methods } from "next-vibe/core/definition/enums";
import { formatSimpleDate } from "next-vibe/core/i18n/core/localization-utils";
import { Badge } from "next-vibe/ui/components/badge";
import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { EmptyBlock } from "next-vibe/ui/components/empty-block";
import { AlertCircle } from "next-vibe/ui/components/icons/AlertCircle";
import { ArrowRight } from "next-vibe/ui/components/icons/ArrowRight";
import { Shield } from "next-vibe/ui/components/icons/Shield";
import { Link } from "next-vibe/ui/components/link";
import { LoadingBlock } from "next-vibe/ui/components/loading-block";
import { P } from "next-vibe/ui/components/typography";
import { WidgetHeader } from "next-vibe/ui/components/widget-header";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import { assignUrl } from "next-vibe/ui/lib/location";
import {
  useWidgetEndpoint,
  useWidgetForm,
  useWidgetIsInteractive,
  useWidgetLocale,
  useWidgetLogger,
  useWidgetResponseOnly,
  useWidgetTranslation,
  useWidgetUser,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { useApiMutation } from "next-vibe/unified-ui/hooks/use-api-mutation";
import { useApiQuery } from "next-vibe/unified-ui/hooks/use-api-query";
import { SelectFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/select-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import { type JSX, useState } from "react";

import {
  filterProvidersForCardBlock,
  isCardPaymentsBlockedError,
  resolveCheckoutMethodVisibility,
} from "@/payment/checkout/card-access";
import { CardPaymentsBlockedNotice } from "@/payment/checkout/card-blocked-notice";
import {
  CRYPTO_FALLBACK_MIN_USD,
  cryptoAmountUsd,
} from "@/payment/checkout/crypto-coins";
import { PaymentProvider, type PaymentProviderValue } from "@/payment/enum";
import { getTierProductForPlan } from "@/products/repository-client";

import { PlanProviderDialog } from "../create/plan-provider-dialog";
import { BillingInterval } from "../enum";
import { PROVIDER_SWITCH_ANCHOR } from "./anchor";
import definitions from "./definition";
import { SwitchCarryOver, SwitchOfferState } from "./enum";

interface ProviderSwitchWidgetProps {
  field: (typeof definitions.GET)["fields"];
}

export function ProviderSwitchWidget(
  // oxlint-disable-next-line no-unused-vars -- widget contract: the framework passes the field
  _props: ProviderSwitchWidgetProps,
): JSX.Element {
  const endpoint = useWidgetEndpoint<typeof definitions.POST>();
  if (endpoint?.method === Methods.POST) {
    return <ProviderSwitchCheckout />;
  }
  return <ProviderSwitchCard />;
}

function ProviderSwitchCheckout(): JSX.Element {
  const t = useWidgetTranslation<typeof definitions.POST>();
  const data = useWidgetValue<typeof definitions.POST>();
  const responseOnly = useWidgetResponseOnly();
  const interactive = useWidgetIsInteractive() && !responseOnly;
  if (!data) {
    return interactive ? (
      <ProviderSwitchStart />
    ) : (
      <FormAlertWidget field={{}} />
    );
  }
  return (
    <Div className="flex flex-col gap-2">
      <P className="m-0 text-sm">{t("widget.checkoutReady")}</P>
      <Link href={data.checkoutUrl} className="text-sm text-primary underline">
        {t("widget.openCheckout")}
      </Link>
    </Div>
  );
}

function ProviderSwitchStart(): JSX.Element {
  const t = useWidgetTranslation<typeof definitions.POST>();
  const locale = useWidgetLocale();
  const form = useWidgetForm<typeof definitions.POST>();
  const logger = useWidgetLogger();
  const user = useWidgetUser();
  const offer = useApiQuery({
    endpoint: definitions.GET,
    options: {},
    logger,
    user,
  });
  const provider = definitions.POST.fields.children.provider;
  const target = offer.data?.targetProvider;
  const rawProviders = offer.data?.providers ?? (target ? [target] : []);
  const cardPaymentsBlocked = offer.data?.cardPaymentsBlocked === true;
  const providers = filterProvidersForCardBlock(
    rawProviders,
    cardPaymentsBlocked,
    offer.data?.nowPaymentsAcceptsCards === true,
  );
  const options = provider.options.filter(
    (option) =>
      option.value !== PaymentProvider.STRIPE &&
      providers.includes(option.value),
  );
  const selectedProvider = form?.watch("provider");
  const canStart = options.some((option) => option.value === selectedProvider);

  return (
    <WidgetShell className="max-w-xl">
      <WidgetHeader
        size="page"
        title={t("post.title")}
        subtitle={t("post.description")}
      />
      {cardPaymentsBlocked && (
        <CardPaymentsBlockedNotice
          locale={locale}
          cryptoAvailable={options.some(
            (option) => option.value === PaymentProvider.NOWPAYMENTS,
          )}
        />
      )}
      {offer.isLoading ? (
        <LoadingBlock />
      ) : offer.isError ? (
        <EmptyBlock
          title={t("errors.server.title")}
          message={offer.error?.message ?? t("errors.network.description")}
        />
      ) : offer.data?.offer === SwitchOfferState.PLAN_NOT_SUPPORTED ? (
        <EmptyBlock
          title={t("errors.unsupportedPlan.title")}
          message={t("widget.unsupportedPlan")}
        />
      ) : offer.data?.offer === SwitchOfferState.AVAILABLE &&
        options.length > 0 ? (
        <>
          <SelectFieldWidget
            field={{ ...provider, options }}
            fieldName="provider"
          />
          <FormAlertWidget field={{}} />
          {canStart && (
            <SubmitButtonWidget<typeof definitions.POST>
              field={{ text: "widget.cta", loadingText: "widget.ctaLoading" }}
            />
          )}
        </>
      ) : (
        <EmptyBlock title={t("widget.notEligible")} />
      )}
    </WidgetShell>
  );
}

function ProviderSwitchCard(): JSX.Element {
  const t = useWidgetTranslation<typeof definitions.GET>();
  const data = useWidgetValue<typeof definitions.GET>();
  const locale = useWidgetLocale();
  const logger = useWidgetLogger();
  const user = useWidgetUser();
  const mutation = useApiMutation(definitions.POST, logger, user);
  const [error, setError] = useState<string | null>(null);
  const [choiceOpen, setChoiceOpen] = useState(false);
  const [cardBlockedFromError, setCardBlockedFromError] = useState(false);

  if (
    !data ||
    (data.offer !== SwitchOfferState.AVAILABLE &&
      data.offer !== SwitchOfferState.PLAN_NOT_SUPPORTED)
  ) {
    return <Div />;
  }

  const fmt = (value: Date | string | undefined): string =>
    value ? formatSimpleDate(new Date(value), locale) : "";
  const tierProductId = data.plan ? getTierProductForPlan(data.plan) : null;
  const planUsd = tierProductId
    ? cryptoAmountUsd(
        tierProductId,
        data.billingInterval === BillingInterval.YEARLY ? "year" : "month",
      )
    : 0;

  const cardPaymentsBlocked =
    cardBlockedFromError || data.cardPaymentsBlocked === true;
  const visibility = resolveCheckoutMethodVisibility({
    checkoutProviders: data.providers,
    nowPaymentsAcceptsCards: data.nowPaymentsAcceptsCards === true,
    cardPaymentsBlocked,
    allowStripe: false,
  });

  const handleMove = async (
    provider: typeof PaymentProviderValue,
  ): Promise<void> => {
    setChoiceOpen(false);
    setError(null);
    const result = await mutation.mutateAsync({ requestData: { provider } });
    if (result.success) {
      assignUrl(result.data.checkoutUrl);
      return;
    }
    if (isCardPaymentsBlockedError(result)) {
      setCardBlockedFromError(true);
      return;
    }
    setError(result.message);
  };

  const carryLine =
    data.offer !== SwitchOfferState.AVAILABLE
      ? null
      : data.carryOver === SwitchCarryOver.DEFERRED_START &&
          data.billingStartAt &&
          !data.pastDue
        ? t("widget.carryDeferred", { date: fmt(data.billingStartAt) })
        : t(
            data.billingInterval === BillingInterval.YEARLY
              ? "widget.carryExtendYear"
              : "widget.carryExtend",
            { date: fmt(data.firstPeriodEnd) },
          );

  return (
    <Div
      id={PROVIDER_SWITCH_ANCHOR}
      className="mb-4 w-full min-w-0 max-w-full scroll-mt-24 rounded-lg border-2 border-warning/50 bg-warning/10 p-4 sm:p-5"
    >
      <Div className="flex min-w-0 flex-col gap-3">
        <Div className="flex flex-wrap items-center gap-2">
          <Badge className="bg-warning text-warning-foreground">
            {t("widget.badge")}
          </Badge>
        </Div>
        <Div className="flex min-w-0 flex-col gap-1">
          <P className="m-0 break-words text-lg font-semibold text-foreground">
            {t("widget.title")}
          </P>
          {!data.pastDue && (
            <P className="m-0 break-words text-sm text-foreground">
              {t("widget.description")}
            </P>
          )}
        </Div>

        {data.pastDue ? (
          <Div className="flex items-start gap-2 text-sm text-foreground">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <P className="m-0 min-w-0 break-words leading-5">
              {t("widget.pastDue")}
            </P>
          </Div>
        ) : (
          data.deadline && (
            <P className="m-0 break-words text-sm font-medium text-foreground">
              {t("widget.deadline", { date: fmt(data.deadline) })}
            </P>
          )
        )}

        {carryLine && (
          <P className="m-0 break-words text-sm text-muted-foreground">
            {carryLine}
          </P>
        )}

        {data.offer === SwitchOfferState.PLAN_NOT_SUPPORTED && (
          <P className="m-0 break-words text-sm text-muted-foreground">
            {t("widget.unsupportedPlan")}
          </P>
        )}

        {cardPaymentsBlocked && (
          <CardPaymentsBlockedNotice
            locale={locale}
            cryptoAvailable={visibility.showCryptoOption}
          />
        )}

        {error && (
          <Div className="flex items-start gap-2 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <P className="m-0 min-w-0 break-words leading-5">{error}</P>
          </Div>
        )}

        <Div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          {data.offer === SwitchOfferState.AVAILABLE &&
            (!cardPaymentsBlocked || visibility.showCryptoOption) && (
              <Button
                type="button"
                onClick={() => {
                  setChoiceOpen(true);
                }}
                disabled={mutation.isPending}
                className="h-auto min-h-10 whitespace-normal"
              >
                {mutation.isPending ? t("widget.ctaLoading") : t("widget.cta")}
                {!mutation.isPending && <ArrowRight className="ml-2 h-4 w-4" />}
              </Button>
            )}
        </Div>

        <PlanProviderDialog
          open={choiceOpen}
          onOpenChange={setChoiceOpen}
          locale={locale}
          checkoutProviders={data.providers}
          nowPaymentsAcceptsCards={data.nowPaymentsAcceptsCards === true}
          cardPaymentsBlocked={cardPaymentsBlocked}
          cryptoMinUsd={data.cryptoMinUsd ?? CRYPTO_FALLBACK_MIN_USD}
          amountUsd={planUsd}
          allowStripe={false}
          onSelect={(provider) => {
            void handleMove(provider);
          }}
        />

        <Div className="flex items-start gap-2 text-xs text-muted-foreground">
          <Shield className="mt-0.5 h-4 w-4 shrink-0" />
          <P className="m-0 min-w-0 break-words leading-5">
            {t("widget.noDoubleCharge")}
          </P>
        </Div>
      </Div>
    </Div>
  );
}
