import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, mock } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { createEndpointLogger } from "next-vibe/logger/server";
import { afterEach, expect, it, vi } from "vitest";

import { subscriptionRenewalSessionKey } from "../../../subscription/renewal-key";
import { paymentTransactions, paymentWebhooks } from "../../db";
import { CheckoutMode, PaymentProvider, PaymentStatus } from "../../enum";
import { cardholderTokenKeys } from "../../risk/card-identity/name-tokens";
import { whopCardFingerprint } from "../../risk/card-identity/whop";
import { backfillWhopAttempts } from "./attempt-backfill";
import { cardholderComparisonKey } from "./attempt-evidence";
import {
  recordWhopFailure,
  settleWhopRenewalAttempt,
} from "./attempt-repository";
import { claimWhopCheckoutPayment } from "./checkout-payment";
import * as whopConfig from "./config";
import { WhopProvider } from "./repository";
import { encodeWhopSignatureHeaders, signWhopPayload } from "./signature";

const pg = new PGlite();
const db = drizzle(pg);
void mock.module("next-vibe/database", () => ({ db }));

beforeAll(async () => {
  await pg.exec(`
    CREATE TABLE users (id uuid PRIMARY KEY);
    CREATE TABLE subscriptions (
      user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      deleted_user_ref text,
      provider text NOT NULL,
      provider_subscription_id text NOT NULL,
      updated_at timestamp NOT NULL DEFAULT now(),
      current_period_end timestamp
    );
    CREATE TABLE payment_transactions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      deleted_user_ref text,
      provider_session_id text,
      provider_payment_intent_id text,
      provider_invoice_id text UNIQUE,
      amount numeric(10, 2) NOT NULL,
      currency text NOT NULL,
      status text NOT NULL,
      provider text NOT NULL,
      mode text NOT NULL,
      metadata jsonb,
      failure_code text,
      failure_message text,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
    CREATE TABLE payment_webhooks (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      provider_event_id text NOT NULL UNIQUE,
      event_type text NOT NULL,
      processed boolean NOT NULL DEFAULT false,
      data jsonb NOT NULL,
      created_at timestamp NOT NULL DEFAULT now(),
      processed_at timestamp
    );
  `);
});

it("keeps a verified earlier decline on a settled payment and ignores failures after paid_at", async () => {
  const paymentId = `pay_${crypto.randomUUID()}`;
  const secret = "ws_fixture_attempt_test";
  const now = Math.floor(Date.now() / 1000);
  const paidAt = new Date(now * 1000).toISOString();
  vi.spyOn(whopConfig, "getWhopCredentials").mockReturnValue({
    environment: "sandbox",
    baseUrl: "https://whop.example.test/api/v1",
    apiKey: "fixture_key",
    webhookSecret: secret,
    accountId: "biz_fixture_only",
  });
  const [before] = await db
    .insert(paymentTransactions)
    .values({
      provider: PaymentProvider.WHOP,
      providerPaymentIntentId: paymentId,
      status: PaymentStatus.SUCCEEDED,
      mode: CheckoutMode.PAYMENT,
      amount: "20.00",
      currency: "USD",
      metadata: { type: "credit_pack" },
    })
    .returning();
  await db.insert(paymentWebhooks).values({
    providerEventId: `whop_payment_${paymentId}`,
    eventType: "checkout.session.completed",
    data: JSON.stringify({ data: { id: paymentId, paid_at: paidAt } }),
  });
  const provider = new WhopProvider();
  const logger = createEndpointLogger(false, "en-US");
  const deliver = async (attemptDate: string, last4: string): Promise<void> => {
    const id = `msg_${crypto.randomUUID()}`;
    const timestamp = String(now);
    const body = JSON.stringify({
      id,
      type: "payment.failed",
      data: {
        id: paymentId,
        status: "open",
        substatus: "failed",
        decline_code: "bank_declined",
        last_payment_attempt_at: attemptDate,
        payment_instrument: {
          card: {
            brand: "visa",
            issuer_identification_number: "42424200",
            last4,
            exp_month: 8,
            exp_year: 2030,
          },
        },
      },
    });
    const verified = await provider.verifyWebhook(
      body,
      encodeWhopSignatureHeaders({
        id,
        timestamp,
        signature: signWhopPayload({ secret, id, timestamp, body }),
      }),
      logger,
      "en-US",
    );
    expect(verified.success).toBe(true);
    if (verified.success && verified.data.data.whopAttempt) {
      expect(verified.data.data.id).toBe(paymentId);
      await recordWhopFailure(
        {
          ...verified.data.data,
          whopAttempt: verified.data.data.whopAttempt,
        },
        { signed: true },
      );
    }
  };
  const beforePay = new Date((now - 60) * 1000).toISOString();
  await deliver(beforePay, "4444");
  await deliver(new Date((now + 60) * 1000).toISOString(), "5555");
  const rows = await db
    .select()
    .from(paymentTransactions)
    .where(eq(paymentTransactions.providerPaymentIntentId, paymentId));
  expect(rows).toEqual([
    expect.objectContaining({
      id: before.id,
      status: PaymentStatus.SUCCEEDED,
      amount: "20.00",
      updatedAt: before.updatedAt,
      failureCode: "bank_declined",
      metadata: {
        type: "credit_pack",
        whopAttempt: {
          attemptedAt: beforePay,
          cardFingerprint: whopCardFingerprint({
            brand: "visa",
            issuer_identification_number: "42424200",
            last4: "4444",
            exp_month: 8,
            exp_year: 2030,
          }),
          cardholderTokens: [],
        },
      },
    }),
  ]);
});

it("keeps checkout retention and session lookup intact through paid claim before fulfillment", async () => {
  const checkoutId = `ch_${crypto.randomUUID()}`;
  const first = `pay_${crypto.randomUUID()}`;
  const second = `pay_${crypto.randomUUID()}`;
  const userId = crypto.randomUUID();
  await pg.query("INSERT INTO users (id) VALUES ($1)", [userId]);
  const [checkout] = await db
    .insert(paymentTransactions)
    .values({
      provider: PaymentProvider.WHOP,
      providerSessionId: checkoutId,
      userId,
      status: PaymentStatus.FAILED,
      mode: CheckoutMode.PAYMENT,
      amount: "20.00",
      currency: "USD",
      failureCode: "old_checkout_decline",
      metadata: { type: "credit_pack", totalCredits: "2000" },
    })
    .returning();
  const whopAttempt = { attemptedAt: "2026-12-10T12:00:00.000Z" };
  const record = (id: string): ReturnType<typeof recordWhopFailure> =>
    recordWhopFailure({
      id,
      checkoutSessionId: checkoutId,
      failureCode: "bank_declined",
      whopAttempt,
    });
  await record(first);
  await record(second);
  const failedRows = await db
    .select()
    .from(paymentTransactions)
    .where(
      inArray(paymentTransactions.providerPaymentIntentId, [first, second]),
    );

  const claim = await claimWhopCheckoutPayment({
    checkoutId,
    paymentId: second,
    amount: "18.00",
    currency: "USD",
    metadata: { type: "credit_pack" },
  });
  expect(claim).toMatchObject({
    secondPayment: false,
    transaction: {
      id: failedRows.find((row) => row.providerPaymentIntentId === second)?.id,
      providerSessionId: checkoutId,
      providerPaymentIntentId: second,
      status: PaymentStatus.PROCESSING,
      amount: "18.00",
      failureCode: "bank_declined",
      metadata: {
        whopAttempt,
        totalCredits: "2000",
        checkoutSessionId: checkoutId,
      },
    },
  });
  const checkoutLookup = await db
    .select()
    .from(paymentTransactions)
    .where(eq(paymentTransactions.providerSessionId, checkoutId));
  expect(checkoutLookup).toEqual([claim?.transaction]);
  const [retained] = await db
    .select()
    .from(paymentTransactions)
    .where(eq(paymentTransactions.id, checkout.id));
  expect(retained).toMatchObject({
    providerSessionId: null,
    status: PaymentStatus.EXPIRED,
  });
  const [other] = await db
    .select()
    .from(paymentTransactions)
    .where(eq(paymentTransactions.providerPaymentIntentId, first));
  expect(other).toMatchObject({
    providerSessionId: first,
    userId,
    status: PaymentStatus.FAILED,
  });
});

it("uses the latest failure reason and gives a real code precedence only at the same time", async () => {
  const id = `pay_${crypto.randomUUID()}`;
  const first = "2026-12-10T12:00:00.000Z";
  const second = "2026-12-10T12:01:00.000Z";
  await recordWhopFailure({
    id,
    whopAttempt: { attemptedAt: first },
    failureCode: "bank_declined",
  });
  const block = async (attemptedAt: string): Promise<void> => {
    await recordWhopFailure({
      id,
      whopAttempt: { attemptedAt },
      failureCode: "high_risk",
      whopFailureCodeInferred: true,
    });
  };
  const row = async (): Promise<
    typeof paymentTransactions.$inferSelect | undefined
  > =>
    (
      await db
        .select()
        .from(paymentTransactions)
        .where(eq(paymentTransactions.providerPaymentIntentId, id))
    )[0];
  await block(first);
  expect((await row())?.failureCode).toBe("bank_declined");
  await block(second);
  expect((await row())?.failureCode).toBe("high_risk");
  await recordWhopFailure({
    id,
    whopAttempt: { attemptedAt: first },
    failureCode: "bank_declined",
  });
  expect((await row())?.failureCode).toBe("high_risk");
  await recordWhopFailure({
    id,
    whopAttempt: { attemptedAt: second },
    failureCode: "fraudulent",
  });
  await block(second);
  expect((await row())?.failureCode).toBe("fraudulent");
});

it("reuses the Whop renewal invoice row and preserves the verified failure snapshot", async () => {
  const id = `pay_${crypto.randomUUID()}`;
  const subscriptionId = `mem_${crypto.randomUUID()}`;
  const userId = crypto.randomUUID();
  await pg.query("INSERT INTO users (id) VALUES ($1)", [userId]);
  await pg.query(
    "INSERT INTO subscriptions (user_id, provider, provider_subscription_id) VALUES ($1, $2, $3)",
    [userId, PaymentProvider.WHOP, subscriptionId],
  );
  const whopAttempt = { attemptedAt: "2026-12-10T12:00:00.000Z" };
  await recordWhopFailure({
    id,
    subscription: subscriptionId,
    billing_reason: "subscription_cycle",
    failureCode: "bank_declined",
    whopAttempt,
  });
  const [unpaid] = await db
    .select()
    .from(paymentTransactions)
    .where(eq(paymentTransactions.providerInvoiceId, id));
  expect(unpaid).toMatchObject({ userId, status: PaymentStatus.FAILED });
  const period = { start: 1796904001, end: 1799496001 };
  await settleWhopRenewalAttempt(
    unpaid.id,
    {
      id,
      subscription: subscriptionId,
      amount_paid: 800,
      currency: "usd",
      billing_reason: "subscription_cycle",
      billingPeriod: period,
      invoicePaidAt: period.start,
    },
    subscriptionId,
  );
  const rows = await db
    .select()
    .from(paymentTransactions)
    .where(eq(paymentTransactions.providerPaymentIntentId, id));
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    id: unpaid.id,
    userId,
    status: PaymentStatus.SUCCEEDED,
    providerInvoiceId: id,
    providerSessionId: subscriptionRenewalSessionKey(
      subscriptionId,
      period.end * 1000,
    ),
    amount: "8.00",
    failureCode: "bank_declined",
    metadata: { whopAttempt, type: "subscription_renewal" },
  });
});

afterAll(async () => pg.close());

afterEach(() => {
  vi.restoreAllMocks();
});

it("scopes Whop backfill by account, follows cursors, and defaults to dry-run", async () => {
  const run = crypto.randomUUID();
  const accountId = "biz_fixture_only";
  const requested: URLSearchParams[] = [];
  vi.spyOn(whopConfig, "getWhopCredentials").mockReturnValue({
    environment: "sandbox",
    baseUrl: "https://whop.example.test/api/v1",
    apiKey: "fixture_key",
    webhookSecret: undefined,
    accountId: undefined,
  });
  const since = "2026-12-01T00:00:00.000Z";
  const before = "2026-12-14T00:00:00.000Z";
  const attemptedAt = "2026-12-10T12:00:00.000Z";
  const blocked = {
    id: `pay_${run}_blocked`,
    account_id: accountId,
    status: "open",
    substatus: "blocked",
    failure_message: "This payment is high risk.",
    total: { currency: "usd", amount: "12.00" },
    currency: "usd",
    created_at: "2026-12-03T08:00:00.000Z",
    last_payment_attempt_at: attemptedAt,
    checkout_configuration_id: `ch_${run}`,
    billing_address: {
      name: "  Ａda    Test ",
      line1: "A private fixture address",
    },
    user: { id: "user_fixture_whop" },
    payment_instrument: {
      card: {
        brand: "visa",
        issuer_identification_number: "42424299",
        last4: "3456",
        exp_month: 8,
        exp_year: 2030,
      },
    },
    // Unknown/deleted application owner: must never be treated as an FK.
    metadata: { userId: crypto.randomUUID(), type: "credit_pack" },
  };
  const declined = {
    ...blocked,
    id: `pay_${run}_declined`,
    substatus: "failed",
    decline_code: "insufficient_funds",
  };
  const foreign = {
    ...blocked,
    id: `pay_${run}_other`,
    account_id: "biz_other",
  };
  const paid = {
    ...blocked,
    id: `pay_${run}_paid`,
    status: "paid",
    substatus: "succeeded",
  };
  const ids = [blocked.id, declined.id, foreign.id, paid.id];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    expect(url.pathname).toBe("/api/v1/payments");
    expect(init?.method).toBe("GET");
    requested.push(url.searchParams);
    return url.searchParams.has("after")
      ? Response.json({
          data: [blocked, declined],
          page_info: { has_next_page: false, end_cursor: null },
        })
      : Response.json({
          data: [blocked, foreign, paid],
          page_info: { has_next_page: true, end_cursor: "fixture_next" },
        });
  });
  const match = inArray(paymentTransactions.providerPaymentIntentId, ids);
  const rows = (): Promise<(typeof paymentTransactions.$inferSelect)[]> =>
    db.select().from(paymentTransactions).where(match);
  try {
    const dryRun = await backfillWhopAttempts({ accountId, since, before });
    expect(dryRun).toMatchObject({
      ok: true,
      dryRun: true,
      counts: { pages: 2, scanned: 5, skipped: 2, outOfScope: 1, inserted: 2 },
    });
    expect(await rows()).toEqual([]);
    expect(requested[0]?.get("account_id")).toBe(accountId);
    expect(requested[0]?.get("created_after")).toBe(since);
    expect(requested[0]?.get("created_before")).toBe(before);
    expect(requested[1]?.get("after")).toBe("fixture_next");
    const applied = await backfillWhopAttempts({
      accountId,
      since,
      before,
      apply: true,
    });
    expect(applied).toMatchObject({
      ok: true,
      dryRun: false,
      counts: { inserted: 2 },
    });
    const appliedRows = await rows();
    expect(appliedRows).toHaveLength(2);
    expect(appliedRows).toContainEqual(
      expect.objectContaining({
        userId: null,
        providerPaymentIntentId: blocked.id,
        status: PaymentStatus.FAILED,
        failureCode: "high_risk",
        createdAt: new Date(attemptedAt),
        metadata: {
          type: "credit_pack",
          checkoutSessionId: blocked.checkout_configuration_id,
          whopAttempt: {
            attemptedAt,
            cardFingerprint: whopCardFingerprint({
              brand: "visa",
              issuer_identification_number: "42424299",
              last4: "3456",
              exp_month: 8,
              exp_year: 2030,
            }),
            cardholderTokens: cardholderTokenKeys("ada test"),
            cardholderKey: cardholderComparisonKey("ada test"),
            providerAccount: "user_fixture_whop",
          },
        },
      }),
    );
    expect(appliedRows).toContainEqual(
      expect.objectContaining({
        providerPaymentIntentId: declined.id,
        failureCode: "insufficient_funds",
      }),
    );
    const replay = await backfillWhopAttempts({
      accountId,
      since,
      before,
      apply: true,
    });
    expect(replay).toMatchObject({
      ok: true,
      counts: { inserted: 0, updated: 0, unchanged: 2 },
    });
    expect(await rows()).toEqual(appliedRows);
    expect(JSON.stringify(applied)).not.toContain("fixture_whop");
    expect(JSON.stringify(appliedRows)).not.toContain(
      "private fixture address",
    );
    expect(JSON.stringify(appliedRows)).not.toContain("424242");
  } finally {
    await db.delete(paymentTransactions).where(match);
  }
});
