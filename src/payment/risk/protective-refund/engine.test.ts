import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, mock, spyOn, test } from "bun:test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { createEndpointLogger } from "next-vibe/logger/server";

import { CreditRevokeReason } from "@/credits/admin-revoke/enum";
import { CreditTransactionType } from "@/credits/enum";
import { SubscriptionStatus } from "@/subscription/enum";

import { paymentTransactions } from "../../db";
import { CheckoutMode, PaymentProvider, PaymentStatus } from "../../enum";
import { PaymentRiskAction, PaymentRiskLevel } from "../enum";
import {
  protectiveRefundCases,
  protectiveRefundMemberships,
  protectiveRefundPayments,
} from "./db";
import type * as Engine from "./engine";
import { isProtectiveRefundCandidate } from "./policy";
import {
  type ProtectiveRefundProvider,
  protectiveRefundProvider,
  type RefundInspection,
} from "./providers";

const pg = new PGlite();
const testDb = drizzle(pg);
void mock.module("next-vibe/database", () => ({ db: testDb }));
void mock.module("../card-identity/network", () => ({
  loadPaymentNetworkAnchors: async (): Promise<string[]> => [],
}));

let engine: typeof Engine;
const logger = createEndpointLogger(false, defaultLocale);
const paidAt = "2026-11-29T12:15:00.000Z";
const refundedAt = "2026-12-10T10:20:00.000Z";

beforeAll(async () => {
  engine = await import("./engine");
  await pg.exec(`
    CREATE TABLE users (id uuid PRIMARY KEY, email text, locale text);
    CREATE TABLE free_pool_claims (kind text, pool_key text, period text, subnet text, created_at timestamptz DEFAULT now());
    CREATE TABLE payment_webhooks (provider_event_id text PRIMARY KEY, event_type text, data jsonb);
    CREATE TABLE payment_transactions (
      id uuid PRIMARY KEY, user_id uuid REFERENCES users(id) ON DELETE SET NULL, deleted_user_ref text,
      provider_session_id text, provider_payment_intent_id text, provider_invoice_id text,
      amount numeric(10,2), currency text, status text, provider text, mode text, metadata jsonb,
      failure_code text, failure_message text, created_at timestamp DEFAULT now(), updated_at timestamp DEFAULT now()
    );
    CREATE TABLE payment_card_identities (
      payment_transaction_id uuid REFERENCES payment_transactions(id), identity_key text, observed_at timestamptz DEFAULT now(),
      PRIMARY KEY (payment_transaction_id, identity_key)
    );
    CREATE TABLE payment_refunds (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      deleted_user_ref text, transaction_id uuid REFERENCES payment_transactions(id), provider_refund_id text,
      amount numeric(10,2), currency text, status text, reason text, metadata jsonb,
      created_at timestamp, updated_at timestamp
    );
    CREATE TABLE payment_risk_assessments (
      payment_transaction_id uuid PRIMARY KEY REFERENCES payment_transactions(id), score integer,
      level text, signals jsonb, attempt_activity jsonb, action text, rules_version integer,
      assessed_at timestamp DEFAULT now()
    );
    CREATE TABLE subscriptions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES users(id), deleted_user_ref text,
      status text, plan_id text, billing_interval text, current_period_start timestamptz, current_period_end timestamptz,
      cancel_at_period_end boolean, cancel_at timestamptz, canceled_at timestamptz, ended_at timestamptz,
      cancellation_reason text, cancellation_feedback text, cancellation_comment text, cancellation_trigger text,
      cancellation_source text, cancellation_alerted_at timestamptz, payment_failed_at timestamptz,
      grace_period_ends_at timestamptz, trial_start timestamptz, trial_end timestamptz, product_id text,
      interval text, provider text, provider_subscription_id text, provider_price_id text,
      provider_product_id text, catalog_product_id uuid, created_at timestamptz, updated_at timestamptz
    );
    CREATE TABLE credit_wallets (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES users(id), lead_id uuid,
      deleted_user_ref text, balance numeric, free_credits_remaining numeric, free_period_start timestamp,
      free_period_id text, created_at timestamp, updated_at timestamp
    );
    CREATE TABLE credit_packs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), wallet_id uuid, original_amount numeric,
      remaining numeric, type text, expires_at timestamp, source text, grant_reason text, metadata jsonb,
      created_at timestamp, updated_at timestamp
    );
    CREATE TABLE credit_transactions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), wallet_id uuid, amount numeric, balance_after numeric,
      type text, model_id text, feature text, message_id uuid, provider_job_id text, pack_id uuid,
      free_period_id text, funding_type text, grant_reason text, journal_entry_id uuid,
      metadata jsonb, created_at timestamp DEFAULT now()
    );
    CREATE TABLE referral_earnings (id uuid PRIMARY KEY, transaction_id uuid, status text);
    CREATE TABLE card_payment_block_decisions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      deleted_user_ref text, actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      deleted_actor_user_ref text, blocked boolean NOT NULL, reason text NOT NULL, source_id uuid UNIQUE,
      decided_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    CREATE TABLE payment_protective_refund_cases (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      deleted_user_ref text, actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      deleted_actor_user_ref text, scope text, trigger text DEFAULT 'manual', created_at timestamptz DEFAULT now(),
      completed_at timestamptz, mail_claimed_at timestamptz, mail_sent_at timestamptz
    );
    CREATE TABLE payment_protective_refund_payments (
      payment_transaction_id uuid PRIMARY KEY REFERENCES payment_transactions(id),
      case_id uuid REFERENCES payment_protective_refund_cases(id), status text NOT NULL DEFAULT 'pending',
      idempotency_key uuid DEFAULT gen_random_uuid(), provider_subscription_id text, dispatch_started_at timestamptz,
      confirmed_amount_minor bigint, confirmed_currency text, receipts jsonb
    );
    CREATE TABLE payment_protective_refund_memberships (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_id uuid REFERENCES payment_protective_refund_cases(id),
      user_id uuid REFERENCES users(id) ON DELETE SET NULL, deleted_user_ref text, provider text,
      provider_subscription_id text, local_subscription_id uuid, current_period_start timestamptz,
      membership_key text, status text NOT NULL DEFAULT 'pending', idempotency_key uuid DEFAULT gen_random_uuid(),
      UNIQUE (case_id, membership_key)
    );
  `);
});
afterAll(() => pg.close());

async function account(): Promise<string> {
  const id = crypto.randomUUID();
  await pg.query("INSERT INTO users (id) VALUES ($1)", [id]);
  return id;
}

async function insertPayment(
  userId: string,
  provider: (typeof PaymentProvider)[keyof typeof PaymentProvider],
  metadata: Record<string, string | boolean> = {},
): Promise<string> {
  const id = crypto.randomUUID();
  await pg.query(
    `INSERT INTO payment_transactions
    (id, user_id, provider_session_id, provider_payment_intent_id, amount, currency, status, provider, mode, metadata, created_at)
    VALUES ($1,$2,$3,$4,'10.20','GBP',$5,$6,$7,$8,$9)`,
    [
      id,
      userId,
      `session_${id}`,
      `pay_${id}`,
      PaymentStatus.SUCCEEDED,
      provider,
      metadata.subscriptionId
        ? CheckoutMode.SUBSCRIPTION
        : CheckoutMode.PAYMENT,
      metadata,
      paidAt,
    ],
  );
  return id;
}

function confirmed(id: string): RefundInspection {
  return {
    state: "confirmed",
    refund: {
      currency: "GBP",
      amountMinor: 1020,
      receipts: [
        {
          refundId: `rf_${id}`,
          currency: "GBP",
          amountMinor: 1020,
          refundedAt,
        },
      ],
    },
  };
}

function providerFake(
  input: Partial<ProtectiveRefundProvider>,
): ProtectiveRefundProvider {
  return {
    async inspectPayment({ id }) {
      return {
        state: "ready",
        payment: { provider: PaymentProvider.WHOP, providerPaymentId: id },
      };
    },
    async refund() {
      return "submitted";
    },
    async inspectMembership() {
      return "active";
    },
    async cancelMembership() {
      return "canceled";
    },
    ...input,
  };
}

test("claims before dispatch and reverses only the original payment's remaining credits once", async () => {
  const userId = await account();
  const actorUserId = await account();
  const paymentId = await insertPayment(userId, PaymentProvider.WHOP, {
    subscriptionId: "mem_selected",
  });
  await pg.query(
    "INSERT INTO payment_webhooks VALUES ($1,'checkout.session.completed',$2)",
    [
      `whop_payment_pay_${paymentId}`,
      {
        data: {
          payment_method_type: "card",
          payment_instrument: {
            card: {
              brand: "mastercard",
              issuer_identification_number: "55555500",
              last4: "2187",
              exp_month: 8,
              exp_year: 2030,
            },
          },
        },
      },
    ],
  );
  const wallet = crypto.randomUUID();
  const original = crypto.randomUUID();
  const unrelated = crypto.randomUUID();
  await pg.query(
    `INSERT INTO credit_wallets (id,user_id,balance,free_credits_remaining) VALUES ($1,$2,26,20)`,
    [wallet, userId],
  );
  await pg.query(
    `INSERT INTO credit_packs (id,wallet_id,original_amount,remaining,metadata)
    VALUES ($1,$2,12,6,$3),($4,$2,20,20,$5)`,
    [
      original,
      wallet,
      { sessionId: `session_${paymentId}` },
      unrelated,
      { sessionId: "unrelated" },
    ],
  );
  await pg.query(
    `INSERT INTO credit_transactions (wallet_id,amount,balance_after,type,pack_id,metadata) VALUES ($1,12,12,$2,$3,$4)`,
    [
      wallet,
      CreditTransactionType.PURCHASE,
      original,
      { sessionId: `session_${paymentId}` },
    ],
  );
  await pg.query(
    `INSERT INTO subscriptions (user_id,status,provider,provider_subscription_id,current_period_start)
    VALUES ($1,$2,$3,'mem_selected',$4)`,
    [userId, SubscriptionStatus.ACTIVE, PaymentProvider.WHOP, paidAt],
  );
  await pg.query(
    `INSERT INTO payment_risk_assessments (payment_transaction_id,score,level,signals,action,rules_version)
    VALUES ($1,94,$2,'[]',$3,4)`,
    [paymentId, PaymentRiskLevel.CLEAR, PaymentRiskAction.REFUND_REVIEW],
  );

  const outcomes = new Set<string>();
  const keyByPayment = new Map<string, string>();
  let cancellations = 0;
  const provider = providerFake({
    async inspectPayment({ id }) {
      return outcomes.has(id)
        ? confirmed(id)
        : {
            state: "ready",
            payment: { provider: PaymentProvider.WHOP, providerPaymentId: id },
          };
    },
    async refund(payment, key) {
      const [marker] = await testDb
        .select()
        .from(protectiveRefundPayments)
        .where(eq(protectiveRefundPayments.paymentId, paymentId));
      expect(marker).toMatchObject({
        status: "dispatching",
        idempotencyKey: key,
      });
      const [membership] = await testDb
        .select()
        .from(protectiveRefundMemberships)
        .where(eq(protectiveRefundMemberships.userId, userId));
      expect(membership).toMatchObject({
        caseId: marker?.caseId,
        providerSubscriptionId: "mem_selected",
      });
      const hold = await pg.query<{ blocked: boolean; source_id: string }>(
        "SELECT blocked, source_id FROM card_payment_block_decisions WHERE user_id = $1",
        [userId],
      );
      expect(hold.rows).toEqual([{ blocked: true, source_id: marker?.caseId }]);
      const historicalKeys = await pg.query<{ identity_key: string }>(
        "SELECT identity_key FROM payment_card_identities WHERE payment_transaction_id=$1",
        [paymentId],
      );
      expect(historicalKeys.rows).toHaveLength(1);
      expect(historicalKeys.rows[0]?.identity_key).toMatch(
        /^v2:[a-f0-9]{64}$/u,
      );
      const { recordProviderRefund } = await import("../../refund/record");
      const { PaymentClawbackRepository } =
        await import("../../refund/clawback");
      // A signed provider refund can win the race with the mutation response.
      await recordProviderRefund(
        {
          payment: {
            transactionId: paymentId,
            paymentIntentId: null,
            providerSessionId: null,
          },
          providerRefundId: `rf_${paymentId}`,
          amountMinor: 1020,
          reversedFraction: 1,
          currency: "GBP",
          refundedAt: new Date(refundedAt),
          reason: null,
          issuerAlert: false,
          source: "webhook",
        },
        logger,
      );
      await PaymentClawbackRepository.reverseCharge(
        {
          kind: "refund",
          transactionId: paymentId,
          paymentIntentId: null,
          providerSessionId: null,
          customerId: null,
          chargeCreatedAt: null,
          reversedFraction: 1,
          sourceRef: `rf_${paymentId}`,
        },
        logger,
      );
      outcomes.add(payment.providerPaymentId);
      keyByPayment.set(payment.providerPaymentId, key);
      return "submitted";
    },
    async cancelMembership(...[, id]) {
      expect(id).toBe("mem_selected");
      cancellations++;
      return "canceled";
    },
  });
  const input = {
    actorUserId,
    scope: { kind: "payments", paymentIds: [paymentId] },
  } satisfies Parameters<typeof engine.runProtectiveRefund>[0];
  const result = await engine.runProtectiveRefund(input, logger, provider);
  expect(result).toMatchObject({
    success: true,
    data: {
      complete: true,
      userId,
      payments: [
        { paymentId, status: "refunded", amountMinor: 1020, currency: "GBP" },
      ],
    },
  });
  expect(await engine.runProtectiveRefund(input, logger, provider)).toEqual(
    result,
  );
  const debits = await pg.query<{ amount: string; reason: string }>(
    `SELECT amount, metadata->>'revokeReason' AS reason FROM credit_transactions WHERE wallet_id=$1 AND type=$2`,
    [wallet, CreditTransactionType.REFUND],
  );
  expect(debits.rows).toEqual([
    { amount: "-6", reason: CreditRevokeReason.FRAUD_REFUND },
  ]);
  const untouched = await pg.query<{
    balance: string;
    free_credits_remaining: string;
  }>(`SELECT balance, free_credits_remaining FROM credit_wallets WHERE id=$1`, [
    wallet,
  ]);
  expect(untouched.rows).toEqual([
    { balance: "20", free_credits_remaining: "20" },
  ]);
  const receipts = await pg.query<{
    amount: string;
    currency: string;
    created_at: Date;
  }>(
    `SELECT amount,currency,created_at FROM payment_refunds WHERE transaction_id=$1`,
    [paymentId],
  );
  expect(receipts.rows).toEqual([
    { amount: "10.20", currency: "GBP", created_at: new Date(refundedAt) },
  ]);
  const review = await pg.query<{ action: string; score: number }>(
    `SELECT action,score FROM payment_risk_assessments WHERE payment_transaction_id=$1`,
    [paymentId],
  );
  expect(review.rows).toEqual([
    { action: PaymentRiskAction.REFUNDED, score: 94 },
  ]);
  expect(keyByPayment.size).toBe(1);
  expect(cancellations).toBe(1);
});

test("reconciles an ambiguous mutation without repeating it and reports unsupported crypto", async () => {
  const userId = await account();
  const actorUserId = await account();
  const whop = await insertPayment(userId, PaymentProvider.WHOP);
  const cryptoPayment = await insertPayment(
    userId,
    PaymentProvider.NOWPAYMENTS,
  );
  let settled = false;
  let calls = 0;
  const provider = providerFake({
    async inspectPayment(payment) {
      if (payment.provider === PaymentProvider.NOWPAYMENTS) {
        return { state: "unsupported" };
      }
      return settled
        ? confirmed(payment.id)
        : {
            state: "ready",
            payment: {
              provider: PaymentProvider.WHOP,
              providerPaymentId: payment.id,
            },
          };
    },
    async refund() {
      calls++;
      return "ambiguous";
    },
  });
  const input = {
    actorUserId,
    scope: { kind: "user", userId },
  } satisfies Parameters<typeof engine.runProtectiveRefund>[0];
  const first = await engine.runProtectiveRefund(input, logger, provider);
  expect(first.success).toBe(true);
  if (!first.success) {
    return;
  }
  expect(first.data.complete).toBe(false);
  expect(first.data.payments).toContainEqual({
    paymentId: whop,
    status: "ambiguous",
  });
  expect(first.data.payments).toContainEqual({
    paymentId: cryptoPayment,
    status: "unsupported",
  });
  expect(await engine.runProtectiveRefund(input, logger, provider)).toEqual(
    first,
  );
  settled = true;
  const reconciled = await engine.reconcileProtectiveRefund(
    whop,
    logger,
    provider,
  );
  expect(reconciled?.complete).toBe(false);
  expect(reconciled?.payments).toContainEqual({
    paymentId: whop,
    status: "refunded",
    amountMinor: 1020,
    currency: "GBP",
  });
  expect(calls).toBe(1);
});

test("requires same-account list ownership and verified quarantine for the webhook entry point", async () => {
  const userId = await account();
  const other = await account();
  const actorUserId = await account();
  const quarantined = await insertPayment(
    userId,
    PaymentProvider.WHOP,
    engine.blockedCardQuarantine,
  );
  const ordinary = await insertPayment(other, PaymentProvider.WHOP);
  const provider = providerFake({
    async inspectPayment(payment) {
      return confirmed(payment.id);
    },
  });
  const mismatched = await engine.runProtectiveRefund(
    {
      actorUserId,
      scope: { kind: "payments", paymentIds: [quarantined, ordinary] },
    },
    logger,
    provider,
  );
  expect(mismatched.success).toBe(false);
  expect(
    (
      await engine.runBlockedCardProtectiveRefund(
        {
          paymentId: ordinary,
          userId: other,
          provider: PaymentProvider.WHOP,
          providerPaymentId: `pay_${ordinary}`,
        },
        logger,
        provider,
      )
    ).success,
  ).toBe(false);
  const result = await engine.runBlockedCardProtectiveRefund(
    {
      paymentId: quarantined,
      userId,
      provider: PaymentProvider.WHOP,
      providerPaymentId: `pay_${quarantined}`,
    },
    logger,
    provider,
  );
  expect(result).toMatchObject({
    success: true,
    data: { complete: true, userId },
  });
  if (result.success) {
    const [row] = await testDb
      .select()
      .from(protectiveRefundCases)
      .where(eq(protectiveRefundCases.id, result.data.caseId));
    expect(row).toMatchObject({ trigger: "blocked_card", actorUserId: null });
  }
});

test("a newly presented card links to a blocked account and is refunded before fulfillment", async () => {
  const { admitVerifiedCardPurchase } =
    await import("../card-identity/admission");
  const { hydrateAccountCardIdentities } =
    await import("../card-identity/resolver");
  const { checkCardCheckout, loadCardPaymentsBlock, setCardPaymentsBlock } =
    await import("../card-block/state");
  const anchor = await account();
  const buyer = await account();
  const originalId = await insertPayment(anchor, PaymentProvider.WHOP);
  const paymentId = await insertPayment(buyer, PaymentProvider.WHOP);
  for (const [id, profile] of [
    [originalId, "shopper_one"],
    [paymentId, "shopper_two"],
  ]) {
    await pg.query(
      "INSERT INTO payment_webhooks VALUES ($1,'payment.succeeded',$2)",
      [
        `whop_payment_pay_${id}`,
        {
          data: {
            payment_method_type: "card",
            payment_instrument: {
              card: {
                brand: "visa",
                issuer_identification_number: "42424200",
                last4: "8123",
                exp_month: 8,
                exp_year: 2030,
              },
            },
            billing_address: { name: "Fixture Shopper" },
            user: { id: profile },
          },
        },
      ],
    );
  }
  await hydrateAccountCardIdentities(anchor);
  await setCardPaymentsBlock({
    userId: anchor,
    blocked: true,
    reason: "Synthetic verified incident",
    actorUserId: null,
  });
  const provider = PaymentProvider.WHOP;
  expect(
    await checkCardCheckout(buyer, provider, defaultLocale, logger),
  ).toBeNull();

  const [payment] = await testDb
    .select()
    .from(paymentTransactions)
    .where(eq(paymentTransactions.id, paymentId));
  expect(payment).toBeDefined();
  if (!payment) {
    return;
  }
  const providerPaymentId = `pay_${paymentId}`;
  let submitted = false;
  const inspect = spyOn(
    protectiveRefundProvider,
    "inspectPayment",
  ).mockImplementation(async (): Promise<RefundInspection> =>
    submitted
      ? confirmed(paymentId)
      : { state: "ready", payment: { provider, providerPaymentId } },
  );
  const refund = spyOn(protectiveRefundProvider, "refund").mockImplementation(
    async (): Promise<"submitted"> => {
      expect((await loadCardPaymentsBlock(buyer)).blocked).toBe(true);
      submitted = true;
      return "submitted";
    },
  );
  try {
    expect(
      await admitVerifiedCardPurchase({
        payment,
        userId: buyer,
        providerPaymentId,
        locale: defaultLocale,
        logger,
      }),
    ).toEqual({ success: true, data: { blocked: true } });
    expect(refund).toHaveBeenCalledTimes(1);
    const [saved] = await testDb
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.id, paymentId));
    expect(saved).toMatchObject({
      status: PaymentStatus.REFUNDED,
      metadata: { cardPaymentQuarantined: true },
    });
    const credits = await pg.query(
      "SELECT id FROM credit_wallets WHERE user_id = $1",
      [buyer],
    );
    expect(credits.rows).toHaveLength(0);
  } finally {
    refund.mockRestore();
    inspect.mockRestore();
  }
});

test("ordinary CLEAR entry policy only admits owned unsettled-review card providers with paid status", () => {
  const payment = {
    userId: crypto.randomUUID(),
    provider: PaymentProvider.WHOP,
    status: PaymentStatus.SUCCEEDED,
  };
  const assessment = {
    level: PaymentRiskLevel.CLEAR,
    action: PaymentRiskAction.REFUND_REVIEW,
  };
  expect(
    isProtectiveRefundCandidate(payment, { kind: "clear", assessment }),
  ).toBe(true);
  expect(
    isProtectiveRefundCandidate(
      { ...payment, userId: null },
      { kind: "clear", assessment },
    ),
  ).toBe(false);
  expect(
    isProtectiveRefundCandidate(
      { ...payment, provider: PaymentProvider.NOWPAYMENTS },
      { kind: "clear", assessment },
    ),
  ).toBe(false);
  expect(
    isProtectiveRefundCandidate(payment, {
      kind: "clear",
      assessment: { ...assessment, level: PaymentRiskLevel.HIGH_UNCLEAR },
    }),
  ).toBe(false);
});

test("Whop authorizes from presentment and reports buyer GBP with the settlement receipt date", async () => {
  const { inspectWhopRefunds } = await import("./providers");
  const payment = {
    id: "pay_test",
    status: "paid",
    total: { amount: "12.30", currency: "USD" },
    payment_totals: { presentment_total: { amount: "10.20", currency: "GBP" } },
  };
  const refund = {
    id: "rf_test",
    payment_id: payment.id,
    status: "succeeded",
    amount: { amount: "12.14", currency: "USD" },
    original_amount: { amount: "10.20", currency: "GBP" },
    created_at: paidAt,
    provider_created_at: refundedAt,
  };
  expect(inspectWhopRefunds(payment, [refund])).toMatchObject({
    state: "confirmed",
    refund: {
      amountMinor: 1020,
      currency: "GBP",
      receipts: [
        { refundId: "rf_test", currency: "USD", amountMinor: 1214, refundedAt },
      ],
    },
  });
  expect(
    inspectWhopRefunds(payment, [{ ...refund, status: "pending" }]),
  ).toMatchObject({ state: "ambiguous" });
  expect(inspectWhopRefunds(payment, [])).toMatchObject({ state: "ready" });
});

test("concurrent requests share one dispatch and a reused local subscription survives the original membership cancellation", async () => {
  const userId = await account();
  const actorUserId = await account();
  const paymentId = await insertPayment(userId, PaymentProvider.WHOP, {
    subscriptionId: "mem_original",
  });
  await pg.query(
    `INSERT INTO subscriptions (user_id,status,provider,provider_subscription_id,current_period_start)
    VALUES ($1,$2,$3,'mem_original',$4)`,
    [userId, SubscriptionStatus.ACTIVE, PaymentProvider.WHOP, paidAt],
  );
  const started = Promise.withResolvers<void>();
  const response = Promise.withResolvers<void>();
  let calls = 0;
  let settled = false;
  const cancellations: string[] = [];
  const provider = providerFake({
    async inspectPayment({ id }) {
      return settled
        ? confirmed(id)
        : {
            state: "ready",
            payment: { provider: PaymentProvider.WHOP, providerPaymentId: id },
          };
    },
    async refund() {
      calls++;
      started.resolve();
      await response.promise;
      await pg.query(
        `UPDATE subscriptions SET provider_subscription_id='mem_replacement', status=$2 WHERE user_id=$1`,
        [userId, SubscriptionStatus.ACTIVE],
      );
      settled = true;
      return "submitted";
    },
    async cancelMembership(...[, id]) {
      cancellations.push(id);
      return "canceled";
    },
  });
  const input = {
    actorUserId,
    scope: { kind: "user", userId },
  } satisfies Parameters<typeof engine.runProtectiveRefund>[0];
  const first = engine.runProtectiveRefund(input, logger, provider);
  await Promise.race([started.promise, first]);
  const second = await engine.runProtectiveRefund(input, logger, provider);
  const original = await pg.query<{ status: string }>(
    `SELECT status FROM subscriptions WHERE user_id=$1`,
    [userId],
  );
  expect(original.rows).toEqual([{ status: SubscriptionStatus.CANCELED }]);
  response.resolve();
  const result = await first;
  expect(second).toMatchObject({
    success: true,
    data: { complete: false, payments: [{ paymentId, status: "dispatching" }] },
  });
  expect(result).toMatchObject({
    success: true,
    data: { complete: true, payments: [{ paymentId, status: "refunded" }] },
  });
  expect(calls).toBe(1);
  expect(cancellations).toEqual(["mem_original"]);
  const replacement = await pg.query<{
    status: string;
    provider_subscription_id: string;
  }>(
    `SELECT status,provider_subscription_id FROM subscriptions WHERE user_id=$1`,
    [userId],
  );
  expect(replacement.rows).toEqual([
    {
      status: SubscriptionStatus.ACTIVE,
      provider_subscription_id: "mem_replacement",
    },
  ]);
});
