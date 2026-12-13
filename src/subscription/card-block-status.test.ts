import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { drizzle } from "drizzle-orm/pglite";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { createEndpointLogger } from "next-vibe/logger/server";

import { PaymentProvider, type PaymentProviderValue } from "@/payment/enum";
import { paymentEnv } from "@/payment/env";
import type * as CardBlock from "@/payment/risk/card-block/state";

import type { SubscriptionRepository as SubscriptionRepo } from "./repository";

const pg = new PGlite();
const testDb = drizzle(pg);

let linkedAnchorsByUser: Record<string, string[]> = {};

void mock.module("next-vibe/database", () => ({ db: testDb }));
void mock.module("@/payment/risk/card-identity/resolver", () => ({
  hydrateAccountCardIdentities: async (): Promise<void> => undefined,
  resolveRelatedCardPaymentAnchors: async (
    userId: string,
  ): Promise<{ userIds: string[]; deletedUserRefs: string[] }> => ({
    userIds: linkedAnchorsByUser[userId] ?? [],
    deletedUserRefs: [],
  }),
}));
void mock.module("@/payment/providers/nowpayments/min-amounts", () => ({
  getCryptoMinimumUsd: async (): Promise<number> => 6.29,
  checkCryptoAmount: async (): Promise<null> => null,
}));
void mock.module("@/payment/checkout/unpaid", () => ({
  findUnpaidCheckout: async (): Promise<null> => null,
}));
let SubscriptionRepository: typeof SubscriptionRepo;
let cardBlockState: typeof CardBlock;
const logger = createEndpointLogger(false, defaultLocale);

beforeAll(async () => {
  const availability = await import("@/payment/providers/availability");
  await mock.module("@/payment/providers/availability", () => ({
    ...availability,
    checkBuyerCheckoutAvailable: async (): Promise<null> => null,
    getCheckoutProviders: async (): Promise<
      (typeof PaymentProviderValue)[]
    > => [
      PaymentProvider.STRIPE,
      PaymentProvider.WHOP,
      PaymentProvider.NOWPAYMENTS,
    ],
    nowPaymentsAcceptsCards: (): boolean =>
      paymentEnv.NOWPAYMENTS_FIAT_ENABLED === "true",
  }));
  ({ SubscriptionRepository } = await import("./repository"));
  cardBlockState = await import("@/payment/risk/card-block/state");
  await pg.exec(`
    CREATE TABLE users (
      id uuid PRIMARY KEY,
      stripe_customer_id text
    );
    CREATE TABLE subscriptions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid REFERENCES users(id),
      deleted_user_ref text,
      status text NOT NULL,
      plan_id text NOT NULL,
      billing_interval text NOT NULL,
      current_period_start timestamp,
      current_period_end timestamp,
      cancel_at_period_end boolean DEFAULT false,
      cancel_at timestamp,
      canceled_at timestamp,
      ended_at timestamp,
      cancellation_reason text,
      cancellation_feedback text,
      cancellation_comment text,
      cancellation_trigger text,
      cancellation_source text,
      cancellation_alerted_at timestamp,
      payment_failed_at timestamp,
      grace_period_ends_at timestamp,
      trial_start timestamp,
      trial_end timestamp,
      product_id text,
      interval text,
      provider text NOT NULL,
      provider_subscription_id text,
      provider_price_id text,
      provider_product_id text,
      catalog_product_id text,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
    CREATE TABLE card_payment_block_decisions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      deleted_user_ref text,
      actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      deleted_actor_user_ref text,
      blocked boolean NOT NULL,
      reason text NOT NULL,
      source_id uuid UNIQUE,
      decided_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );
  `);
});

afterAll(() => pg.close());

async function createAccount(): Promise<string> {
  const id = crypto.randomUUID();
  await pg.query("INSERT INTO users (id) VALUES ($1)", [id]);
  return id;
}

test("getSubscription exposes viewer-only cardPaymentsBlocked (direct + linked anchors) without leaking internal reason or peers", async () => {
  const blockedUserId = await createAccount();
  const linkedUserId = await createAccount();
  const otherUserId = await createAccount();
  const secretReason = "Internal ops note: confirmed stolen card case 42";

  linkedAnchorsByUser = { [linkedUserId]: [blockedUserId] };

  await cardBlockState.setCardPaymentsBlock({
    userId: blockedUserId,
    blocked: true,
    reason: secretReason,
    actorUserId: null,
  });

  const savedFiat = paymentEnv.NOWPAYMENTS_FIAT_ENABLED;
  try {
    paymentEnv.NOWPAYMENTS_FIAT_ENABLED = "false";

    const guestRes = await SubscriptionRepository.getSubscription(
      undefined,
      logger,
      defaultLocale,
    );
    expect(guestRes.success).toBe(true);
    if (guestRes.success) {
      expect(guestRes.data.cardPaymentsBlocked).toBeUndefined();
      expect(guestRes.data.checkoutProviders).toEqual([
        PaymentProvider.STRIPE,
        PaymentProvider.WHOP,
        PaymentProvider.NOWPAYMENTS,
      ]);
    }

    const blockedCryptoRes = await SubscriptionRepository.getSubscription(
      blockedUserId,
      logger,
      defaultLocale,
    );
    expect(blockedCryptoRes.success).toBe(true);
    if (blockedCryptoRes.success) {
      expect(blockedCryptoRes.data.cardPaymentsBlocked).toBe(true);
      expect(blockedCryptoRes.data.checkoutProviders).toEqual([
        PaymentProvider.NOWPAYMENTS,
      ]);
      expect(JSON.stringify(blockedCryptoRes.data)).not.toContain(secretReason);
      expect(JSON.stringify(blockedCryptoRes.data)).not.toContain(otherUserId);
    }

    // Inherited-anchor linked account proactively hides cards without leaking anchor ID or reason.
    const linkedRes = await SubscriptionRepository.getSubscription(
      linkedUserId,
      logger,
      defaultLocale,
    );
    expect(linkedRes.success).toBe(true);
    if (linkedRes.success) {
      expect(linkedRes.data.cardPaymentsBlocked).toBe(true);
      expect(linkedRes.data.checkoutProviders).toEqual([
        PaymentProvider.NOWPAYMENTS,
      ]);
      expect(JSON.stringify(linkedRes.data)).not.toContain(secretReason);
      expect(JSON.stringify(linkedRes.data)).not.toContain(blockedUserId);
    }

    const otherRes = await SubscriptionRepository.getSubscription(
      otherUserId,
      logger,
      defaultLocale,
    );
    expect(otherRes.success).toBe(true);
    if (otherRes.success) {
      expect(otherRes.data.cardPaymentsBlocked).toBe(false);
      expect(otherRes.data.checkoutProviders).toEqual([
        PaymentProvider.STRIPE,
        PaymentProvider.WHOP,
        PaymentProvider.NOWPAYMENTS,
      ]);
    }

    paymentEnv.NOWPAYMENTS_FIAT_ENABLED = "true";
    const blockedMixedFiatRes = await SubscriptionRepository.getSubscription(
      blockedUserId,
      logger,
      defaultLocale,
    );
    expect(blockedMixedFiatRes.success).toBe(true);
    if (blockedMixedFiatRes.success) {
      expect(blockedMixedFiatRes.data.cardPaymentsBlocked).toBe(true);
      expect(blockedMixedFiatRes.data.nowPaymentsAcceptsCards).toBe(true);
      expect(blockedMixedFiatRes.data.checkoutProviders).toEqual([]);
      expect(JSON.stringify(blockedMixedFiatRes.data)).not.toContain(
        secretReason,
      );
    }
  } finally {
    linkedAnchorsByUser = {};
    paymentEnv.NOWPAYMENTS_FIAT_ENABLED = savedFiat;
  }
});
