/**
 * Account-facing card checkout eligibility helpers (client + server safe, no IO).
 *
 * Keeps card provider visibility, mixed-fiat NOWPayments gating, appeal link
 * routing, and typed wire-error detection consistent across web, native, and
 * server status endpoints.
 */

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";

import { PaymentProvider, type PaymentProviderValue } from "../enum";
import {
  type CardCheckoutProvider,
  resolveCardCheckoutProvider,
} from "../providers/card-provider";

export const CARD_PAYMENTS_BLOCKED_REASON = "CARD_PAYMENTS_BLOCKED" as const;

export interface CardPaymentAccessErrorShape {
  success: boolean;
  cardPaymentAccess?: {
    reason?: string;
  };
}

/** True when an endpoint returned the typed card-payments-blocked refusal. */
export function isCardPaymentsBlockedError(
  response: CardPaymentAccessErrorShape | null | undefined,
): boolean {
  return (
    response?.success === false &&
    response.cardPaymentAccess?.reason === CARD_PAYMENTS_BLOCKED_REASON
  );
}

/** Supported product page where an account holder can appeal a card block. */
export function buildCardPaymentAppealPath(locale: CountryLanguage): string {
  return `/${locale}/user/support`;
}

/**
 * Filter configured checkout providers for a viewer.
 * Blocked viewers never see card rails (Stripe, Whop) and only keep NOWPayments
 * when it is configured as a crypto-only rail (fiat/card operations disabled).
 */
export function filterProvidersForCardBlock(
  providers: readonly (typeof PaymentProviderValue)[],
  cardPaymentsBlocked: boolean,
  nowPaymentsAcceptsCards: boolean,
): (typeof PaymentProviderValue)[] {
  if (!cardPaymentsBlocked) {
    return [...providers];
  }
  if (nowPaymentsAcceptsCards) {
    return [];
  }
  return providers.filter(
    (provider) => provider === PaymentProvider.NOWPAYMENTS,
  );
}

export interface CheckoutMethodVisibility {
  cardPaymentsBlocked: boolean;
  cardProvider: CardCheckoutProvider | null;
  showWhopOption: boolean;
  showStripeOption: boolean;
  showCardPausedNotice: boolean;
  showCryptoOption: boolean;
  cryptoAcceptsCards: boolean;
}

/**
 * Single decision for payment method dialogs and selectors.
 * When `cardPaymentsBlocked` is true:
 * - all card options (Stripe, Whop) and pause banners are hidden,
 * - NOWPayments is shown only if configured and crypto-only (`!nowPaymentsAcceptsCards`).
 */
export function resolveCheckoutMethodVisibility(params: {
  checkoutProviders: readonly (typeof PaymentProviderValue)[] | undefined;
  nowPaymentsAcceptsCards: boolean;
  cardPaymentsBlocked: boolean;
  allowStripe?: boolean;
}): CheckoutMethodVisibility {
  const {
    checkoutProviders,
    nowPaymentsAcceptsCards,
    cardPaymentsBlocked,
    allowStripe = true,
  } = params;

  const cryptoListed =
    checkoutProviders === undefined ||
    checkoutProviders.includes(PaymentProvider.NOWPAYMENTS);

  if (cardPaymentsBlocked) {
    return {
      cardPaymentsBlocked: true,
      cardProvider: null,
      showWhopOption: false,
      showStripeOption: false,
      showCardPausedNotice: false,
      showCryptoOption: cryptoListed && !nowPaymentsAcceptsCards,
      cryptoAcceptsCards: false,
    };
  }

  const cardProvider = resolveCardCheckoutProvider(checkoutProviders);
  const showWhopOption =
    checkoutProviders?.includes(PaymentProvider.WHOP) === true;
  const showCardPausedNotice = allowStripe
    ? cardProvider === null
    : !showWhopOption;
  const showStripeOption =
    allowStripe && (cardProvider === PaymentProvider.STRIPE || !showWhopOption);

  return {
    cardPaymentsBlocked: false,
    cardProvider,
    showWhopOption,
    showStripeOption,
    showCardPausedNotice,
    showCryptoOption: cryptoListed,
    cryptoAcceptsCards: nowPaymentsAcceptsCards,
  };
}
