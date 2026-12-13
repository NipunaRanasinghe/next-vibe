/**
 * Rebuild paid Stripe subscription payments that never became transactions
 *
 * Before renewals were recorded (RENEWAL_RECORDING_START) a paid renewal
 * invoice only granted credits; a few first invoices also lost their checkout
 * row. Without a transaction the accounting runner cannot match the invoice
 * evidence, so those sales are missing from the ledger.
 *
 * This replays every paid live Stripe invoice of a date window from the
 * webhook log through PaymentRenewalRepository.recordPaidRenewal:
 * - keyed by the Stripe invoice id (UNIQUE), so reruns record nothing twice;
 * - dated at the payment (status_transitions.paid_at);
 * - ledger only: no credit grant and no referral commission (both happened,
 *   or were decided, when the invoice was paid);
 * - first invoices are recorded under the checkout session that sold them;
 *   a buyer whose account is gone stays without owner.
 *
 * The accounting runner (scripts/erp-accounting-backfill.ts) then posts the
 * sales; the preview (`planStripePaymentRebuild`) never writes.
 */

import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { db } from "next-vibe/database";
import { users } from "next-vibe/identity/user/db";
import type { EndpointLogger } from "next-vibe/logger/types";

import { subscriptions } from "@/subscription/db";

import { paymentTransactions, paymentWebhooks } from "../db";
import { PaymentProvider } from "../enum";
import { PaymentRenewalRepository } from "./renewal";

const PAID_INVOICE_EVENTS = ["invoice.paid", "invoice.payment_succeeded"];
const CHECKOUT_COMPLETED_EVENT = "checkout.session.completed";
const INITIAL_BILLING_REASON = "subscription_create";

export type RebuildOwner = "subscription" | "checkout" | "customer" | "none";

export interface StripePaymentRebuildCandidate {
  invoiceId: string;
  subscriptionId: string;
  billingReason: string | null;
  amountPaidMinor: number;
  currency: string;
  customerId: string | null;
  paymentIntentId: string | null;
  paidAt: Date;
  periodStart: Date | null;
  periodEnd: Date | null;
  /** First invoices: the checkout session that sold the subscription */
  checkoutSessionId: string | null;
  /** First invoices: buyer named by the checkout metadata */
  checkoutUserId: string | null;
  /** How recordPaidRenewal will attribute the payment */
  owner: RebuildOwner;
  /** Why it cannot be rebuilt, null when it can */
  blocked: "noCheckoutSession" | "checkoutRecorded" | "noSubscription" | null;
}

export interface StripePaymentRebuildPlan {
  candidates: StripePaymentRebuildCandidate[];
  /** `YYYY-MM/<billing reason>/<owner|blocked>` -> count */
  counts: Record<string, number>;
}

const eventObject = sql`((${paymentWebhooks.data} #>> '{}')::jsonb -> 'data' -> 'object')`;
const eventLivemode = sql`(((${paymentWebhooks.data} #>> '{}')::jsonb ->> 'livemode')::boolean)`;

const toDate = (seconds: number | string | null): Date | null =>
  seconds === null ? null : new Date(Number(seconds) * 1000);

/** Read-only: every paid live Stripe invoice of [from, until) without a transaction */
export async function planStripePaymentRebuild(
  from: Date,
  until: Date,
): Promise<StripePaymentRebuildPlan> {
  const object = eventObject;
  const paidAt = sql`(${object} #>> '{status_transitions,paid_at}')::bigint`;
  const rows = await db
    .selectDistinctOn([sql`${object} ->> 'id'`], {
      invoiceId: sql<string>`${object} ->> 'id'`,
      subscriptionId: sql<
        string | null
      >`COALESCE(${object} #>> '{parent,subscription_details,subscription}', ${object} ->> 'subscription')`,
      billingReason: sql<string | null>`${object} ->> 'billing_reason'`,
      amountPaidMinor: sql<number>`(${object} ->> 'amount_paid')::integer`,
      currency: sql<string>`upper(${object} ->> 'currency')`,
      customerId: sql<string | null>`${object} ->> 'customer'`,
      paymentIntentId: sql<string | null>`${object} ->> 'payment_intent'`,
      paidAtSec: sql<string>`${paidAt}`,
      periodStartSec: sql<
        string | null
      >`(${object} #>> '{lines,data,0,period,start}')::bigint`,
      periodEndSec: sql<
        string | null
      >`(${object} #>> '{lines,data,0,period,end}')::bigint`,
    })
    .from(paymentWebhooks)
    .where(
      and(
        inArray(paymentWebhooks.eventType, PAID_INVOICE_EVENTS),
        sql`${eventLivemode} IS TRUE`,
        sql`${object} ->> 'status' = 'paid'`,
        sql`COALESCE((${object} ->> 'amount_paid')::integer, 0) > 0`,
        sql`${paidAt} >= ${Math.floor(from.getTime() / 1000)}`,
        sql`${paidAt} < ${Math.floor(until.getTime() / 1000)}`,
        sql`NOT EXISTS (SELECT 1 FROM ${paymentTransactions} WHERE ${paymentTransactions.providerInvoiceId} = ${object} ->> 'id')`,
      ),
    )
    .orderBy(sql`${object} ->> 'id'`, paymentWebhooks.createdAt);

  const candidates: StripePaymentRebuildCandidate[] = [];
  for (const row of rows) {
    const paid = toDate(row.paidAtSec);
    if (!paid || !row.subscriptionId) {
      continue;
    }
    const initial = row.billingReason === INITIAL_BILLING_REASON;
    const checkout = initial
      ? await checkoutOfSubscription(row.subscriptionId)
      : null;
    const owner = await previewOwner(
      row.subscriptionId,
      checkout?.userId ?? null,
      row.customerId,
    );
    candidates.push({
      invoiceId: row.invoiceId,
      subscriptionId: row.subscriptionId,
      billingReason: row.billingReason,
      amountPaidMinor: row.amountPaidMinor,
      currency: row.currency,
      customerId: row.customerId,
      paymentIntentId: row.paymentIntentId,
      paidAt: paid,
      periodStart: toDate(row.periodStartSec),
      periodEnd: toDate(row.periodEndSec),
      checkoutSessionId: checkout?.sessionId ?? null,
      checkoutUserId: checkout?.userId ?? null,
      owner,
      blocked:
        initial && !checkout?.sessionId
          ? "noCheckoutSession"
          : checkout?.recorded
            ? "checkoutRecorded"
            : !initial && owner === "none"
              ? "noSubscription"
              : null,
    });
  }
  candidates.sort(
    (a, b) =>
      a.paidAt.getTime() - b.paidAt.getTime() ||
      a.invoiceId.localeCompare(b.invoiceId),
  );
  const counts: Record<string, number> = {};
  for (const candidate of candidates) {
    const key = `${candidate.paidAt.toISOString().slice(0, 7)}/${
      candidate.billingReason ?? "unknown"
    }/${candidate.blocked ?? candidate.owner}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return { candidates, counts };
}

async function checkoutOfSubscription(subscriptionId: string): Promise<{
  sessionId: string;
  userId: string | null;
  recorded: boolean;
} | null> {
  const object = eventObject;
  const [row] = await db
    .select({
      sessionId: sql<string>`${object} ->> 'id'`,
      userId: sql<string | null>`${object} #>> '{metadata,userId}'`,
    })
    .from(paymentWebhooks)
    .where(
      and(
        eq(paymentWebhooks.eventType, CHECKOUT_COMPLETED_EVENT),
        sql`${eventLivemode} IS TRUE`,
        sql`${object} ->> 'mode' = 'subscription'`,
        sql`${object} ->> 'subscription' = ${subscriptionId}`,
      ),
    )
    .orderBy(paymentWebhooks.createdAt)
    .limit(1);
  if (!row?.sessionId) {
    return null;
  }
  // The checkout recorded this payment under its session: never a second row
  const [recorded] = await db
    .select({ id: paymentTransactions.id })
    .from(paymentTransactions)
    .where(eq(paymentTransactions.providerSessionId, row.sessionId))
    .limit(1);
  return { ...row, recorded: Boolean(recorded) };
}

/** Attribution the way recordPaidRenewal resolves it */
async function previewOwner(
  subscriptionId: string,
  checkoutUserId: string | null,
  customerId: string | null,
): Promise<RebuildOwner> {
  const [sub] = await db
    .select({ userId: subscriptions.userId })
    .from(subscriptions)
    .where(eq(subscriptions.providerSubscriptionId, subscriptionId))
    .limit(1);
  if (sub?.userId) {
    return "subscription";
  }
  if (checkoutUserId && /^[0-9a-f-]{36}$/u.test(checkoutUserId)) {
    const [user] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, checkoutUserId))
      .limit(1);
    if (user) {
      return "checkout";
    }
  }
  if (customerId) {
    const [user] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.stripeCustomerId, customerId))
      .limit(1);
    if (user) {
      return "customer";
    }
  }
  return "none";
}

export interface StripePaymentRebuildResult {
  recorded: number;
  skipped: number;
  failed: number;
}

/** Record the plan's candidates; idempotent per Stripe invoice id */
export async function applyStripePaymentRebuild(
  plan: StripePaymentRebuildPlan,
  logger: EndpointLogger,
  locale: CountryLanguage,
): Promise<StripePaymentRebuildResult> {
  const result: StripePaymentRebuildResult = {
    recorded: 0,
    skipped: 0,
    failed: 0,
  };
  for (const candidate of plan.candidates) {
    if (candidate.blocked) {
      result.skipped++;
      continue;
    }
    const recorded = await PaymentRenewalRepository.recordPaidRenewal(
      {
        invoiceId: candidate.invoiceId,
        subscriptionId: candidate.subscriptionId,
        billingReason: candidate.billingReason,
        amountPaidMinor: candidate.amountPaidMinor,
        currency: candidate.currency,
        customerId: candidate.customerId,
        providerOwner:
          candidate.owner === "checkout" && candidate.checkoutUserId
            ? {
                userId: candidate.checkoutUserId,
                provider: PaymentProvider.STRIPE,
              }
            : null,
        paymentIntentId: candidate.paymentIntentId,
        paidAt: candidate.paidAt,
        periodStart: candidate.periodStart ?? undefined,
        periodEnd: candidate.periodEnd ?? undefined,
      },
      logger,
      locale,
      {
        initialCheckoutSessionId: candidate.checkoutSessionId ?? undefined,
        referralPayout: false,
        allowUnattributed: true,
      },
    );
    if (!recorded.success || !recorded.data.transactionId) {
      result.failed++;
      logger.error("Stripe payment rebuild: invoice not recorded", {
        invoiceId: candidate.invoiceId,
        error: recorded.success ? "nothing recorded" : recorded.message,
      });
      continue;
    }
    result.recorded++;
  }
  return result;
}
