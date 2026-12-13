import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it, mock } from "bun:test";
import { drizzle } from "drizzle-orm/pglite";

import { paymentTransactions, paymentWebhooks } from "../db";
import { CheckoutMode, PaymentProvider, PaymentStatus } from "../enum";
import { loadEarlyPurchaseActivity } from "./repository";

const pg = new PGlite();
const db = drizzle(pg);
void mock.module("next-vibe/database", () => ({ db }));

beforeAll(async () => {
  await pg.exec(`
    CREATE TABLE payment_transactions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, provider text,
      provider_session_id text, provider_payment_intent_id text, created_at timestamp,
      updated_at timestamp, status text, amount numeric(10, 2), currency text,
      metadata jsonb, mode text, deleted_user_ref text, provider_invoice_id text,
      failure_code text, failure_message text
    );
    CREATE TABLE payment_webhooks (id uuid DEFAULT gen_random_uuid(), provider_event_id text, event_type text, data jsonb, processed boolean DEFAULT false, created_at timestamp DEFAULT now(), processed_at timestamp);
  `);
});
afterAll(async () => pg.close());

it("counts the second distinct purchase within 15 minutes by settlement time", async () => {
  const userId = crypto.randomUUID();
  const signedUpAt = new Date("2026-01-03T12:00:00Z");
  const at = (minute: number): Date =>
    new Date(signedUpAt.getTime() + minute * 60_000);
  const base: Omit<typeof paymentTransactions.$inferInsert, "amount"> = {
    userId,
    provider: PaymentProvider.WHOP,
    mode: CheckoutMode.PAYMENT,
    status: PaymentStatus.SUCCEEDED,
    currency: "EUR",
  };
  await db.insert(paymentTransactions).values([
    {
      ...base,
      providerSessionId: "ch_first",
      providerPaymentIntentId: "pay_first",
      amount: "12.00",
      createdAt: at(1),
      updatedAt: at(2),
    },
    {
      ...base,
      providerSessionId: "ch_second",
      providerPaymentIntentId: "pay_second",
      amount: "5.00",
      createdAt: at(3),
      updatedAt: at(6),
    },
    {
      ...base,
      providerSessionId: "pay_retry",
      providerPaymentIntentId: "pay_retry",
      amount: "12.00",
      createdAt: at(4),
      updatedAt: at(4),
      status: PaymentStatus.FAILED,
      metadata: { checkoutSessionId: "ch_first" },
    },
    {
      ...base,
      providerSessionId: "ch_late",
      providerPaymentIntentId: "pay_late",
      amount: "5.00",
      createdAt: at(10),
      updatedAt: at(25),
    },
  ]);
  await db.insert(paymentWebhooks).values({
    providerEventId: "whop_payment_pay_late",
    eventType: "checkout.session.completed",
    data: JSON.stringify({ data: { paid_at: at(25).toISOString() } }),
  });
  expect(await loadEarlyPurchaseActivity(userId, signedUpAt, at(5))).toEqual({
    earlyRisingAttempts: 1,
    earlyPaidPurchases: 1,
  });
  expect(
    await loadEarlyPurchaseActivity(userId, signedUpAt, at(6), {
      sessionId: "ch_second",
      amountMinor: 500,
      currency: "EUR",
      paidAt: at(6),
    }),
  ).toEqual({ earlyRisingAttempts: 1, earlyPaidPurchases: 2 });
  expect(await loadEarlyPurchaseActivity(userId, signedUpAt, at(25))).toEqual({
    earlyRisingAttempts: 1,
    earlyPaidPurchases: 2,
  });
});
