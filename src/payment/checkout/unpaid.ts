/**
 * The buyer's latest checkout that did not go through: opened in the last
 * 24 h, still pending (they came back without paying) or declined, and not
 * followed by any paid checkout. Drives the "payment didn't go through"
 * retry screen on the subscription pages. Server-only.
 */

import "server-only";

import {
  and,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  ne,
  notExists,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "next-vibe/database";
import { z } from "zod";

import {
  BillingIntervalDB,
  type BillingIntervalValue,
  SubscriptionPlanDB,
  type SubscriptionPlanValue,
} from "../../subscription/enum";
import { paymentTransactions } from "../db";
import {
  CheckoutMode,
  PaymentProvider,
  type PaymentProviderValue,
  PaymentStatus,
} from "../enum";

/** How far back an unfinished checkout still earns a retry screen. */
export const UNPAID_CHECKOUT_WINDOW_MS = 24 * 60 * 60 * 1000;
/** A pending checkout younger than this may still be in progress. */
export const UNPAID_CHECKOUT_GRACE_MS = 60 * 1000;

export interface UnpaidCheckout {
  status: "pending" | "failed";
  kind: "subscription" | "credits";
  provider: typeof PaymentProviderValue;
  planId?: typeof SubscriptionPlanValue;
  billingInterval?: typeof BillingIntervalValue;
  quantity?: number;
  failureCode?: string;
  createdAt: string;
}

type CheckoutRow = Pick<
  typeof paymentTransactions.$inferSelect,
  "status" | "provider" | "metadata" | "failureCode" | "createdAt"
>;

/** The checkout metadata fields the retry screen needs. */
const checkoutMetadataSchema = z.object({
  type: z.string().optional(),
  planId: z.string().optional(),
  billingInterval: z.string().optional(),
  quantity: z.coerce.string().optional(),
});

/** Pure mapping of the latest checkout row (exported for tests). */
export function toUnpaidCheckout(
  row: CheckoutRow | undefined,
  now: Date,
): UnpaidCheckout | null {
  if (!row) {
    return null;
  }
  const age = now.getTime() - row.createdAt.getTime();
  if (age > UNPAID_CHECKOUT_WINDOW_MS) {
    return null;
  }
  const failed = row.status === PaymentStatus.FAILED;
  const pending =
    row.status === PaymentStatus.PENDING && age >= UNPAID_CHECKOUT_GRACE_MS;
  if (!failed && !pending) {
    return null;
  }
  const parsed = checkoutMetadataSchema.safeParse(row.metadata);
  const metadata = parsed.success ? parsed.data : {};
  const type = metadata.type;
  if (type !== "subscription" && type !== "credit_pack") {
    return null;
  }
  const planId = SubscriptionPlanDB.find((plan) => plan === metadata.planId);
  const billingInterval = BillingIntervalDB.find(
    (interval) => interval === metadata.billingInterval,
  );
  const quantity = Number.parseInt(metadata.quantity ?? "", 10);
  return {
    status: failed ? "failed" : "pending",
    kind: type === "credit_pack" ? "credits" : "subscription",
    provider: row.provider,
    planId,
    billingInterval,
    quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : undefined,
    failureCode: row.failureCode ?? undefined,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function findUnpaidCheckout(
  userId: string,
  now: Date = new Date(),
): Promise<UnpaidCheckout | null> {
  const since = new Date(now.getTime() - UNPAID_CHECKOUT_WINDOW_MS);
  const settled = alias(paymentTransactions, "settled_checkout");
  // Whop attempts keep their own ledger rows. Once their checkout succeeds,
  // the retained failed attempts no longer offer a retry for the same link.
  const settledCheckout = db
    .select({ id: settled.id })
    .from(settled)
    .where(
      and(
        eq(settled.userId, userId),
        eq(settled.provider, PaymentProvider.WHOP),
        inArray(settled.status, [
          PaymentStatus.SUCCEEDED,
          PaymentStatus.REFUNDED,
        ]),
        sql`coalesce(${settled.metadata}->>'checkoutSessionId', ${settled.providerSessionId}) = ${paymentTransactions.metadata}->>'checkoutSessionId'`,
        eq(paymentTransactions.provider, PaymentProvider.WHOP),
        eq(paymentTransactions.status, PaymentStatus.FAILED),
      ),
    );
  // Latest checkout the buyer opened (renewals are created paid, setup
  // sessions take no money); a paid one after it means nothing to retry.
  const [latest] = await db
    .select({
      status: paymentTransactions.status,
      provider: paymentTransactions.provider,
      metadata: paymentTransactions.metadata,
      failureCode: paymentTransactions.failureCode,
      createdAt: paymentTransactions.createdAt,
    })
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.userId, userId),
        isNotNull(paymentTransactions.providerSessionId),
        ne(paymentTransactions.mode, CheckoutMode.SETUP),
        gt(paymentTransactions.createdAt, since),
        notExists(settledCheckout),
        inArray(sql`${paymentTransactions.metadata}->>'type'`, [
          "subscription",
          "credit_pack",
        ]),
      ),
    )
    .orderBy(desc(paymentTransactions.createdAt))
    .limit(1);
  return toUnpaidCheckout(latest, now);
}
