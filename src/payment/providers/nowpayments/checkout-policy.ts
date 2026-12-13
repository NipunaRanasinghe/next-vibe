import "server-only";

import { and, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "next-vibe/database";
import { users } from "next-vibe/identity/user/db";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { paymentInvoices, paymentTransactions } from "../../db";
import { InvoiceStatus, PaymentProvider, PaymentStatus } from "../../enum";
import type { WebhookEvent } from "../types";

export const NOWPAYMENTS_REFUND_REVIEW_CODE =
  "nowpayments_late_payment_refund_review";
const REFUND_REVIEW_NOTE =
  "Payment received after checkout was closed. No credits or subscription were granted. Review the deposit with NOWPayments for a refund.";
const cancelledAt = sql<
  string | null
>`${paymentTransactions.metadata}->>'nowpaymentsCancelledAt'`;
const latePaymentsSchema = z.record(z.string(), z.enum(["review", "refunded"]));
const latePayments = sql<
  typeof paymentTransactions.$inferSelect.metadata
>`${paymentTransactions.metadata}->'nowpaymentsLatePayments'`;

/** Close an unpaid checkout in the app. The hosted invoice can still receive funds. */
export async function cancelPendingNowPaymentsInvoice(
  transactionId: string,
  adminId: string,
): Promise<{ userId: string | null } | null> {
  const now = new Date();
  return db.transaction(async (tx) => {
    const [closed] = await tx
      .update(paymentTransactions)
      .set({
        status: PaymentStatus.EXPIRED,
        metadata: sql`COALESCE(${paymentTransactions.metadata}, '{}'::jsonb) ||
          jsonb_build_object('nowpaymentsCancelledAt', ${now.toISOString()}::text,
            'nowpaymentsCancelledBy', ${adminId}::text)`,
        updatedAt: now,
      })
      .where(
        and(
          eq(paymentTransactions.id, transactionId),
          eq(paymentTransactions.provider, PaymentProvider.NOWPAYMENTS),
          isNotNull(paymentTransactions.providerSessionId),
          eq(paymentTransactions.status, PaymentStatus.PENDING),
        ),
      )
      .returning({
        invoiceId: paymentTransactions.providerSessionId,
        userId: paymentTransactions.userId,
      });
    if (closed?.invoiceId && closed.userId) {
      await tx
        .update(paymentInvoices)
        .set({ status: InvoiceStatus.VOID, updatedAt: now })
        .where(
          and(
            eq(paymentInvoices.providerInvoiceId, closed.invoiceId),
            eq(paymentInvoices.userId, closed.userId),
            eq(paymentInvoices.status, InvoiceStatus.DRAFT),
          ),
        );
    }
    if (closed) {
      return { userId: closed.userId };
    }
    const [alreadyCancelled] = await tx
      .select({ userId: paymentTransactions.userId })
      .from(paymentTransactions)
      .where(
        and(
          eq(paymentTransactions.id, transactionId),
          eq(paymentTransactions.provider, PaymentProvider.NOWPAYMENTS),
          isNotNull(cancelledAt),
        ),
      );
    return alreadyCancelled ?? null;
  });
}

/**
 * Runs on both signed IPNs and reconciliation. The row lock orders an
 * arriving payment against admin cancellation. Once money starts arriving
 * the row leaves PENDING and can no longer be cancelled as unpaid.
 */
export async function withholdNowPaymentsEvent(
  event: WebhookEvent,
  logger: EndpointLogger,
): Promise<boolean> {
  const metadata = event.data.metadata;
  const providerStatus = metadata?.paymentStatus;
  const invoiceId = metadata?.invoiceId ?? event.data.checkoutSessionId;
  const fundsStarted =
    Number(metadata?.actuallyPaid) > 0 ||
    providerStatus === "partially_paid" ||
    providerStatus === "confirming" ||
    providerStatus === "confirmed" ||
    providerStatus === "sending" ||
    providerStatus === "finished";
  const decision = await db.transaction(async (tx) => {
    const [checkout] = invoiceId
      ? await tx
          .select({
            id: paymentTransactions.id,
            userId: paymentTransactions.userId,
            status: paymentTransactions.status,
            failureCode: paymentTransactions.failureCode,
            cancelledAt,
            latePayments,
          })
          .from(paymentTransactions)
          .where(
            and(
              eq(paymentTransactions.provider, PaymentProvider.NOWPAYMENTS),
              eq(paymentTransactions.providerSessionId, invoiceId),
            ),
          )
          .limit(1)
          .for("update")
      : [];
    // Older callbacks may have no local checkout row. The customer in a
    // verified event comes from the order ID generated at invoice creation.
    const eventCustomer = z.uuid().safeParse(event.data.customer);
    const userId = checkout ? checkout.userId : eventCustomer.data;
    const [owner] = userId
      ? await tx
          .select({ isBanned: users.isBanned })
          .from(users)
          .where(eq(users.id, userId))
          .for("share")
      : [];

    if (checkout?.status === PaymentStatus.SUCCEEDED) {
      return {
        withheld: (owner?.isBanned ?? false) && providerStatus === "finished",
        review: false,
      };
    }
    const stored = latePaymentsSchema.safeParse(checkout?.latePayments);
    const deposits = new Map(Object.entries(stored.success ? stored.data : {}));
    const withheld =
      Boolean(checkout?.cancelledAt) ||
      checkout?.failureCode === NOWPAYMENTS_REFUND_REVIEW_CODE ||
      checkout?.status === PaymentStatus.REFUNDED ||
      deposits.size > 0 ||
      (owner?.isBanned ?? false);
    if (!checkout) {
      return { withheld, review: withheld && fundsStarted };
    }
    if (checkout.status === PaymentStatus.REFUNDED && deposits.size === 0) {
      return { withheld: true, review: false };
    }
    if (withheld) {
      const paymentId = metadata?.paymentId;
      const previous = paymentId ? deposits.get(paymentId) : undefined;
      const recorded =
        providerStatus === "refunded"
          ? "refunded"
          : fundsStarted && previous !== "refunded"
            ? "review"
            : previous;
      const changed = Boolean(paymentId && recorded && recorded !== previous);
      if (paymentId && recorded) {
        deposits.set(paymentId, recorded);
      }
      const needsRefund = [...deposits.values()].includes("review");
      const status =
        deposits.size > 0 && !needsRefund
          ? PaymentStatus.REFUNDED
          : PaymentStatus.EXPIRED;
      if (changed || status !== checkout.status) {
        await tx
          .update(paymentTransactions)
          .set({
            status,
            ...(changed
              ? {
                  metadata: sql`COALESCE(${paymentTransactions.metadata}, '{}'::jsonb) ||
                jsonb_build_object('nowpaymentsLatePayments', ${JSON.stringify(Object.fromEntries(deposits))}::jsonb)`,
                  failureCode: needsRefund
                    ? NOWPAYMENTS_REFUND_REVIEW_CODE
                    : null,
                  failureMessage: needsRefund ? REFUND_REVIEW_NOTE : null,
                }
              : {}),
            updatedAt: new Date(),
          })
          .where(eq(paymentTransactions.id, checkout.id));
      }
      return { withheld: true, review: changed && recorded === "review" };
    }
    if (fundsStarted && checkout.status !== PaymentStatus.PROCESSING) {
      await tx
        .update(paymentTransactions)
        .set({ status: PaymentStatus.PROCESSING, updatedAt: new Date() })
        .where(eq(paymentTransactions.id, checkout.id));
    }
    return { withheld: false, review: false };
  });
  if (decision.review) {
    logger.warn("NOWPayments late payment requires refund review", {
      invoiceId,
      paymentId: metadata?.paymentId,
      reason: REFUND_REVIEW_NOTE,
    });
  }
  return decision.withheld;
}
