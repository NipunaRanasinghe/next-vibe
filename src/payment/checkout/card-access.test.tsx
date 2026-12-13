import { describe, expect, it, mock } from "bun:test";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import type { JSX, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { scopedTranslation as subscriptionScopedTranslation } from "@/subscription/i18n";
import { SubscriptionPastDueNotice } from "@/subscription/past-due-notice";
import { scopedTranslation as providerSwitchScopedTranslation } from "@/subscription/provider-switch/i18n";

import { PaymentProvider } from "../enum";
import {
  buildCardPaymentAppealPath,
  CARD_PAYMENTS_BLOCKED_REASON,
  filterProvidersForCardBlock,
  isCardPaymentsBlockedError,
  resolveCheckoutMethodVisibility,
} from "./card-access";
import { CardPaymentsBlockedNotice } from "./card-blocked-notice";
import { scopedTranslation as checkoutScopedTranslation } from "./i18n";

void mock.module("next-vibe/ui/components/dialog", () => ({
  Dialog: ({
    open,
    children,
  }: {
    open: boolean;
    children: ReactNode;
  }): JSX.Element | null =>
    open ? <div data-testid="dialog">{children}</div> : null,
  DialogContent: ({ children }: { children: ReactNode }): JSX.Element => (
    <div>{children}</div>
  ),
  DialogDescription: ({ children }: { children: ReactNode }): JSX.Element => (
    <p>{children}</p>
  ),
  DialogHeader: ({ children }: { children: ReactNode }): JSX.Element => (
    <div>{children}</div>
  ),
  DialogTitle: ({ children }: { children: ReactNode }): JSX.Element => (
    <h2>{children}</h2>
  ),
}));

const ALL_PROVIDERS = [
  PaymentProvider.STRIPE,
  PaymentProvider.WHOP,
  PaymentProvider.NOWPAYMENTS,
];

describe("card checkout access helpers", () => {
  it("filters providers for blocked viewers and respects mixed-fiat NOWPayments", () => {
    expect(filterProvidersForCardBlock(ALL_PROVIDERS, false, false)).toEqual(
      ALL_PROVIDERS,
    );
    expect(filterProvidersForCardBlock(ALL_PROVIDERS, false, true)).toEqual(
      ALL_PROVIDERS,
    );
    expect(filterProvidersForCardBlock(ALL_PROVIDERS, true, false)).toEqual([
      PaymentProvider.NOWPAYMENTS,
    ]);
    expect(filterProvidersForCardBlock(ALL_PROVIDERS, true, true)).toEqual([]);
  });

  it("hides all card choices and pause notices when blocked", () => {
    expect(
      resolveCheckoutMethodVisibility({
        checkoutProviders: ALL_PROVIDERS,
        nowPaymentsAcceptsCards: false,
        cardPaymentsBlocked: true,
      }),
    ).toEqual({
      cardPaymentsBlocked: true,
      cardProvider: null,
      showWhopOption: false,
      showStripeOption: false,
      showCardPausedNotice: false,
      showCryptoOption: true,
      cryptoAcceptsCards: false,
    });

    expect(
      resolveCheckoutMethodVisibility({
        checkoutProviders: ALL_PROVIDERS,
        nowPaymentsAcceptsCards: true,
        cardPaymentsBlocked: true,
      }),
    ).toEqual({
      cardPaymentsBlocked: true,
      cardProvider: null,
      showWhopOption: false,
      showStripeOption: false,
      showCardPausedNotice: false,
      showCryptoOption: false,
      cryptoAcceptsCards: false,
    });
  });

  it("detects only the typed CARD_PAYMENTS_BLOCKED refusal", () => {
    expect(
      isCardPaymentsBlockedError({
        success: false,
        cardPaymentAccess: { reason: CARD_PAYMENTS_BLOCKED_REASON },
      }),
    ).toBe(true);
    expect(
      isCardPaymentsBlockedError({
        success: true,
        cardPaymentAccess: { reason: CARD_PAYMENTS_BLOCKED_REASON },
      }),
    ).toBe(false);
    expect(isCardPaymentsBlockedError({ success: false })).toBe(false);
    expect(isCardPaymentsBlockedError(undefined)).toBe(false);
  });

  it("builds a product support appeal path and never links /tools", () => {
    const path = buildCardPaymentAppealPath("en-US");
    expect(path).toBe("/en-US/user/support");
    expect(path).not.toContain("/tools");
  });
});

describe("CardPaymentsBlockedNotice and checkout widgets", () => {
  it("renders fraud-protection copy and appeal link with and without crypto", () => {
    const { t } = checkoutScopedTranslation.scopedT(defaultLocale);
    const withCrypto = renderToStaticMarkup(
      <CardPaymentsBlockedNotice locale={defaultLocale} cryptoAvailable />,
    );
    expect(withCrypto).toContain('data-testid="card-payments-blocked-notice"');
    expect(withCrypto).toContain(`href="/${defaultLocale}/user/support"`);
    expect(withCrypto).not.toContain("/tools");
    expect(withCrypto).toContain(t("availability.cardBlocked"));
    expect(withCrypto).toContain(t("availability.cardBlockedAppeal"));

    const withoutCrypto = renderToStaticMarkup(
      <CardPaymentsBlockedNotice
        locale={defaultLocale}
        cryptoAvailable={false}
      />,
    );
    expect(withoutCrypto).toContain(t("availability.cardBlockedNoCrypto"));
    expect(withoutCrypto).not.toContain(t("availability.cardBlocked"));
    expect(withoutCrypto).toContain(`href="/${defaultLocale}/user/support"`);
  });

  it("renders PlanProviderDialog with crypto-only for blocked viewers and hides NOWPayments when mixed-fiat is on", async () => {
    const { PlanProviderDialog } =
      await import("@/subscription/create/plan-provider-dialog");
    const { t } = subscriptionScopedTranslation.scopedT(defaultLocale);
    const { t: tCheckout } = checkoutScopedTranslation.scopedT(defaultLocale);

    const blockedCryptoOnly = renderToStaticMarkup(
      <PlanProviderDialog
        open
        onOpenChange={() => undefined}
        locale={defaultLocale}
        checkoutProviders={ALL_PROVIDERS}
        nowPaymentsAcceptsCards={false}
        cardPaymentsBlocked
        cryptoMinUsd={6}
        amountUsd={20}
        onSelect={() => undefined}
      />,
    );
    expect(blockedCryptoOnly).toContain(
      'data-testid="card-payments-blocked-notice"',
    );
    expect(blockedCryptoOnly).toContain('data-testid="crypto-checkout-option"');
    expect(blockedCryptoOnly).toContain(t("buy.provider.nowpayments"));
    expect(blockedCryptoOnly).not.toContain('data-testid="whop-card-option"');
    expect(blockedCryptoOnly).not.toContain(t("buy.provider.stripe"));
    expect(blockedCryptoOnly).not.toContain(
      'data-testid="card-checkout-paused"',
    );
    expect(blockedCryptoOnly).not.toContain(
      tCheckout("availability.nowpaymentsCardLabel"),
    );

    const blockedMixedFiat = renderToStaticMarkup(
      <PlanProviderDialog
        open
        onOpenChange={() => undefined}
        locale={defaultLocale}
        checkoutProviders={ALL_PROVIDERS}
        nowPaymentsAcceptsCards
        cardPaymentsBlocked
        cryptoMinUsd={6}
        amountUsd={20}
        onSelect={() => undefined}
      />,
    );
    expect(blockedMixedFiat).toContain(
      'data-testid="card-payments-blocked-notice"',
    );
    expect(blockedMixedFiat).toContain(
      tCheckout("availability.cardBlockedNoCrypto"),
    );
    expect(blockedMixedFiat).not.toContain(
      'data-testid="crypto-checkout-option"',
    );
    expect(blockedMixedFiat).not.toContain('data-testid="whop-card-option"');
    expect(blockedMixedFiat).not.toContain(t("buy.provider.stripe"));
  });

  it("hides card retry actions in SubscriptionPastDueNotice when card payments are blocked", () => {
    const { t } = subscriptionScopedTranslation.scopedT(defaultLocale);
    const blockedCrypto = renderToStaticMarkup(
      <SubscriptionPastDueNotice
        locale={defaultLocale}
        gracePeriodEndsAt={new Date(Date.now() + 86400000).toISOString()}
        retryPaymentUrl="https://invoice.stripe.com/i/fixture"
        cardCountry="IN"
        cardPaymentsBlocked
        cryptoAvailable
        onUpdatePaymentMethod={() => undefined}
      />,
    );
    expect(blockedCrypto).toContain(
      'data-testid="card-payments-blocked-notice"',
    );
    expect(blockedCrypto).not.toContain(t("pastDue.retry"));
    expect(blockedCrypto).toContain(t("pastDue.payCrypto"));

    const blockedNoCrypto = renderToStaticMarkup(
      <SubscriptionPastDueNotice
        locale={defaultLocale}
        gracePeriodEndsAt={new Date(Date.now() + 86400000).toISOString()}
        retryPaymentUrl="https://invoice.stripe.com/i/fixture"
        cardCountry="IN"
        cardPaymentsBlocked
        cryptoAvailable={false}
        onUpdatePaymentMethod={() => undefined}
      />,
    );
    expect(blockedNoCrypto).toContain(
      'data-testid="card-payments-blocked-notice"',
    );
    expect(blockedNoCrypto).not.toContain(t("pastDue.retry"));
    expect(blockedNoCrypto).not.toContain(t("pastDue.payCrypto"));
    expect(blockedNoCrypto).not.toContain(t("pastDue.buyPack"));
  });

  it("translates all card-block keys in all 10 locales without em dashes", () => {
    const locales = [
      "en-US",
      "de-DE",
      "pl-PL",
      "fr-FR",
      "it-IT",
      "es-ES",
      "sk-SK",
      "hi-IN",
      "pt-BR",
      "id-ID",
    ] as const;
    const { t: enCheckout } = checkoutScopedTranslation.scopedT("en-US");
    const { t: enSub } = subscriptionScopedTranslation.scopedT("en-US");
    const { t: enSwitch } = providerSwitchScopedTranslation.scopedT("en-US");

    for (const locale of locales) {
      const { t: checkoutT } = checkoutScopedTranslation.scopedT(locale);
      const { t: subT } = subscriptionScopedTranslation.scopedT(locale);
      const { t: switchT } = providerSwitchScopedTranslation.scopedT(locale);

      const strings = [
        checkoutT("availability.cardBlocked"),
        checkoutT("availability.cardBlockedNoCrypto"),
        checkoutT("availability.cardBlockedAppeal"),
        subT("response.cardPaymentsBlocked"),
        switchT("response.cardPaymentsBlocked"),
      ];

      for (const value of strings) {
        expect(value.length).toBeGreaterThan(0);
        expect(value).not.toContain("\u2014");
        expect(value).not.toMatch(/[०-९]/);
      }

      if (locale !== "en-US") {
        expect(checkoutT("availability.cardBlocked")).not.toBe(
          enCheckout("availability.cardBlocked"),
        );
        expect(checkoutT("availability.cardBlockedNoCrypto")).not.toBe(
          enCheckout("availability.cardBlockedNoCrypto"),
        );
        expect(checkoutT("availability.cardBlockedAppeal")).not.toBe(
          enCheckout("availability.cardBlockedAppeal"),
        );
        expect(subT("response.cardPaymentsBlocked")).not.toBe(
          enSub("response.cardPaymentsBlocked"),
        );
        expect(switchT("response.cardPaymentsBlocked")).not.toBe(
          enSwitch("response.cardPaymentsBlocked"),
        );
      }
    }
  });
});
