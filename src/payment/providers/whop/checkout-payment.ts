/**
 * Whop checkout links take more than one payment.
 *
 * A checkout configuration stays payable until it is deleted, and every
 * buyer gets a fresh Whop account, so one link can be paid again (a second
 * card, a double click, a card-testing script: 2026-12-06 one Plus link took
 * 8 attempts from 8 Whop accounts in 30 s and paid twice). Our checkout row
 * is keyed by the link, so:
 *
 * - The first paid payment claims the row (providerPaymentIntentId).
 * - Every further payment on the link gets its own row, keyed by its payment
 *   id, so its grant, refund and renewal map to it and never to the first.
 * - Once paid, the link is deleted at Whop, and for a plan every other open
 *   plan link of the account too: no second membership from a second tab.
 */

import "server-only";

import { and, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import { paymentTransactions } from "../../db";
import { CheckoutMode, PaymentProvider, PaymentStatus } from "../../enum";
import { deleteWhopCheckoutConfiguration } from "./api";
import { lockWhopPayment, whopPaymentMatches } from "./attempt-repository";

type PaymentRow = typeof paymentTransactions.$inferSelect;

export interface WhopCheckoutPaymentClaim {
  /** The row this payment settles: the checkout row or its own extra row */
  transaction: PaymentRow;
  /** Paid a link another payment already paid */
  secondPayment: boolean;
  /** The extra row was created now (first delivery of this payment) */
  recordedNow: boolean;
  /** Payment that claimed the checkout row first */
  firstPaymentId: string | null;
}

/**
 * Claim the checkout row for this payment, or record the payment on its own
 * row when another payment already claimed it. Safe on webhook retries.
 */
export async function claimWhopCheckoutPayment(params: {
  checkoutId: string;
  paymentId: string;
  amount: string;
  currency: PaymentRow["currency"];
  metadata: Record<string, string>;
}): Promise<WhopCheckoutPaymentClaim | null> {
  const { checkoutId, paymentId } = params;
  return db.transaction(async (tx) => {
    await lockWhopPayment(tx, paymentId);
    // The first paid attempt can take over the checkout session id. Serialize
    // on that key before looking up its current transaction.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`whop-checkout:${checkoutId}`}, 0))`,
    );
    const [checkout] = await tx
      .select()
      .from(paymentTransactions)
      .where(
        and(
          eq(paymentTransactions.provider, PaymentProvider.WHOP),
          eq(paymentTransactions.providerSessionId, checkoutId),
        ),
      )
      .limit(1)
      .for("update");
    if (!checkout?.userId || checkout.deletedUserRef) {
      return null;
    }

    const firstPaymentId = checkout.providerPaymentIntentId;
    const secondPayment =
      firstPaymentId !== null && firstPaymentId !== paymentId;
    const [existing] = await tx
      .select()
      .from(paymentTransactions)
      .where(whopPaymentMatches(paymentId))
      .limit(1)
      .for("update");
    if (existing?.id === checkout.id) {
      return {
        transaction: checkout,
        secondPayment: false,
        recordedNow: false,
        firstPaymentId: null,
      };
    }
    if (existing) {
      if (existing.status !== PaymentStatus.FAILED || existing.deletedUserRef) {
        return {
          transaction: existing,
          secondPayment,
          recordedNow: false,
          firstPaymentId,
        };
      }
      if (!secondPayment) {
        // Keep the attempt's transaction id (risk evidence may already refer
        // to it) and move the checkout session key onto the settled payment.
        await tx
          .update(paymentTransactions)
          .set({
            providerSessionId: null,
            status: PaymentStatus.EXPIRED,
            updatedAt: new Date(),
          })
          .where(eq(paymentTransactions.id, checkout.id));
      }
      const [claimed] = await tx
        .update(paymentTransactions)
        .set({
          userId: checkout.userId,
          providerSessionId: secondPayment ? paymentId : checkoutId,
          mode: checkout.mode,
          status: PaymentStatus.PROCESSING,
          amount: params.amount,
          currency: params.currency,
          ...(!secondPayment && { createdAt: checkout.createdAt }),
          metadata: sql`COALESCE(${JSON.stringify(checkout.metadata)}::jsonb, '{}'::jsonb) ||
            COALESCE(${paymentTransactions.metadata}, '{}'::jsonb) ||
            ${JSON.stringify({
              ...params.metadata,
              ...(secondPayment && {
                checkoutSessionId: checkoutId,
                secondPaymentOfTransactionId: checkout.id,
                firstPaymentId,
              }),
            })}::jsonb`,
          updatedAt: new Date(),
        })
        .where(eq(paymentTransactions.id, existing.id))
        .returning();
      return {
        transaction: claimed,
        secondPayment,
        recordedNow: secondPayment,
        firstPaymentId,
      };
    }
    if (!secondPayment) {
      // Older checkout rows could hold a decline from an unknown pay id.
      // Keep that evidence only on rows already tied to the exact payment.
      const [claimed] = await tx
        .update(paymentTransactions)
        .set({
          providerPaymentIntentId: paymentId,
          failureCode: null,
          failureMessage: null,
          status: PaymentStatus.PROCESSING,
          amount: params.amount,
          currency: params.currency,
          updatedAt: new Date(),
        })
        .where(eq(paymentTransactions.id, checkout.id))
        .returning();
      return {
        transaction: claimed,
        secondPayment: false,
        recordedNow: false,
        firstPaymentId: null,
      };
    }
    const [inserted] = await tx
      .insert(paymentTransactions)
      .values({
        userId: checkout.userId,
        provider: PaymentProvider.WHOP,
        providerSessionId: paymentId,
        providerPaymentIntentId: paymentId,
        amount: params.amount,
        currency: params.currency,
        mode: checkout.mode,
        status: PaymentStatus.PENDING,
        metadata: {
          ...params.metadata,
          checkoutSessionId: checkoutId,
          secondPaymentOfTransactionId: checkout.id,
          ...(firstPaymentId && { firstPaymentId }),
        },
      })
      .returning();
    return {
      transaction: inserted,
      secondPayment: true,
      recordedNow: true,
      firstPaymentId,
    };
  });
}

/**
 * Delete the paid link at Whop and, after a plan payment, the account's
 * other open plan links (last 7 days). Never fails the caller.
 */
export async function closeWhopCheckouts(
  params: {
    userId: string;
    paidCheckoutId: string;
    subscription: boolean;
  },
  logger: EndpointLogger,
): Promise<void> {
  const ids = new Set<string>([params.paidCheckoutId]);
  if (params.subscription) {
    const open = await db
      .select({ id: paymentTransactions.providerSessionId })
      .from(paymentTransactions)
      .where(
        and(
          eq(paymentTransactions.userId, params.userId),
          eq(paymentTransactions.provider, PaymentProvider.WHOP),
          eq(paymentTransactions.mode, CheckoutMode.SUBSCRIPTION),
          inArray(paymentTransactions.status, [
            PaymentStatus.PENDING,
            PaymentStatus.PROCESSING,
            PaymentStatus.FAILED,
          ]),
          ne(paymentTransactions.providerSessionId, params.paidCheckoutId),
          gte(
            paymentTransactions.createdAt,
            new Date(Date.now() - 7 * 86_400_000),
          ),
        ),
      );
    for (const row of open) {
      if (row.id?.startsWith("ch_")) {
        ids.add(row.id);
      }
    }
  }
  for (const id of ids) {
    const deleted = await deleteWhopCheckoutConfiguration(id);
    if (!deleted.ok) {
      logger.warn("Whop checkout link could not be closed", {
        checkoutId: id,
        status: deleted.status,
        error: deleted.message,
      });
      continue;
    }
    if (id !== params.paidCheckoutId) {
      await db
        .update(paymentTransactions)
        .set({ status: PaymentStatus.EXPIRED, updatedAt: new Date() })
        .where(
          and(
            eq(paymentTransactions.provider, PaymentProvider.WHOP),
            eq(paymentTransactions.providerSessionId, id),
            inArray(paymentTransactions.status, [
              PaymentStatus.PENDING,
              PaymentStatus.PROCESSING,
            ]),
          ),
        );
    }
  }
}
