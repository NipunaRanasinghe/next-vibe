/**
 * Provider refunds -> payment_refunds rows.
 *
 * Every refund the provider confirms (Whop refund, Stripe charge refund,
 * NOWPayments refunded invoice) is stored as one row next to the payment, so
 * the payments list, the revenue reports, the customer view and the API
 * unlock see the money that went back. The clawback (./clawback.ts) handles
 * credits and commissions; this file only keeps the money record.
 *
 * Idempotent: one row per (payment, provider refund id). Stripe reports the
 * cumulative refunded amount per charge, so its row is keyed by the charge
 * and updated when a further partial refund arrives. A row that learns
 * later that the issuer forced the refund (Whop's reason is only in its API)
 * gets the flag added on the next delivery or backfill run.
 */

import "server-only";

import { and, eq } from "drizzle-orm";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { paymentRefunds, paymentTransactions } from "../db";
import { RefundStatus } from "../enum";
import { decimalToMinor, minorToDecimal } from "../money";

type Currency = typeof paymentTransactions.$inferSelect.currency;

export interface ProviderRefundInput {
  /** The refunded payment: our row id, else its provider references */
  payment: {
    transactionId: string | null;
    paymentIntentId: string | null;
    providerSessionId: string | null;
  };
  /** Whop refund id, Stripe charge id, NOWPayments invoice id */
  providerRefundId: string;
  /** Refunded amount in minor units; null = the reversed share of the payment */
  amountMinor: number | null;
  /** Share of the payment that went back (used when amountMinor is null) */
  reversedFraction: number;
  /** Currency the provider refunded in; falls back to the payment's */
  currency: string | null;
  /** When the provider made the refund */
  refundedAt: Date | null;
  reason: string | null;
  /** Refund the issuer forced (fraud or dispute alert) */
  issuerAlert: boolean;
  /** The provider's own refund reason code (Whop: "dispute_alert"), when known */
  providerReason?: string | null;
  source: "webhook" | "backfill" | "protective";
}

const storedMetadataSchema = z.object({
  source: z.string().optional(),
  issuerAlert: z.boolean().optional(),
  providerReason: z.string().optional(),
});
export type StoredRefundMetadata = z.infer<typeof storedMetadataSchema>;

/** The stored metadata of a refund row (unknown shapes read as empty). */
export function readRefundMetadata(
  value: (typeof paymentRefunds.$inferSelect)["metadata"],
): StoredRefundMetadata {
  const parsed = storedMetadataSchema.safeParse(value);
  return parsed.success ? parsed.data : {};
}

export type ProviderRefundOutcome =
  | "recorded"
  | "updated"
  | "unchanged"
  | "missingPayment";

function currencyOf(value: string | null, fallback: Currency): Currency | null {
  if (!value) {
    return fallback;
  }
  const upper = value.toUpperCase();
  return upper === fallback ? fallback : null;
}

export async function recordProviderRefund(
  input: ProviderRefundInput,
  logger: EndpointLogger,
): Promise<ProviderRefundOutcome> {
  return db.transaction(async (tx) => {
    const { transactionId, paymentIntentId, providerSessionId } = input.payment;
    const match = transactionId
      ? eq(paymentTransactions.id, transactionId)
      : paymentIntentId
        ? eq(paymentTransactions.providerPaymentIntentId, paymentIntentId)
        : providerSessionId
          ? eq(paymentTransactions.providerSessionId, providerSessionId)
          : undefined;
    const [payment] = match
      ? await tx
          .select({
            id: paymentTransactions.id,
            userId: paymentTransactions.userId,
            deletedUserRef: paymentTransactions.deletedUserRef,
            amount: paymentTransactions.amount,
            currency: paymentTransactions.currency,
          })
          .from(paymentTransactions)
          .where(match)
          .for("update")
          .limit(1)
      : [];
    if (!payment) {
      logger.warn("Refund could not be matched to a payment", {
        providerRefundId: input.providerRefundId,
        paymentIntentId,
        providerSessionId,
      });
      return "missingPayment";
    }

    const paymentMinor = decimalToMinor(payment.amount) ?? 0;
    // A refund in another currency than the payment (never seen so far) is
    // stored as the reversed share of the payment, in the payment's currency.
    const currency = currencyOf(input.currency, payment.currency);
    const fraction = Math.min(1, Math.max(0, input.reversedFraction));
    const amountMinor =
      currency !== null && input.amountMinor !== null && input.amountMinor > 0
        ? input.amountMinor
        : Math.round(paymentMinor * fraction);
    const amount = minorToDecimal(amountMinor);
    const createdAt = input.refundedAt ?? new Date();
    const metadata: StoredRefundMetadata = {
      source: input.source,
      ...(input.issuerAlert ? { issuerAlert: true } : {}),
      ...(input.providerReason ? { providerReason: input.providerReason } : {}),
    };

    const [existing] = await tx
      .select({
        id: paymentRefunds.id,
        amount: paymentRefunds.amount,
        metadata: paymentRefunds.metadata,
      })
      .from(paymentRefunds)
      .where(
        and(
          eq(paymentRefunds.transactionId, payment.id),
          eq(paymentRefunds.providerRefundId, input.providerRefundId),
        ),
      )
      .limit(1);
    if (existing) {
      const stored = readRefundMetadata(existing.metadata);
      const learnedIssuerAlert =
        input.issuerAlert && stored.issuerAlert !== true;
      const learnedReason =
        Boolean(input.providerReason) && stored.providerReason === undefined;
      const storedMinor = decimalToMinor(existing.amount) ?? 0;
      const amountChanged = input.providerRefundId.startsWith("ch_")
        ? amountMinor > storedMinor
        : amountMinor !== storedMinor;
      if (!amountChanged && !learnedIssuerAlert && !learnedReason) {
        return "unchanged";
      }
      const merged: StoredRefundMetadata = {
        ...stored,
        ...(input.issuerAlert ? { issuerAlert: true } : {}),
        ...(input.providerReason && stored.providerReason === undefined
          ? { providerReason: input.providerReason }
          : {}),
      };
      await tx
        .update(paymentRefunds)
        .set({
          ...(amountChanged && { amount }),
          status: RefundStatus.SUCCEEDED,
          metadata: merged,
          updatedAt: new Date(),
        })
        .where(eq(paymentRefunds.id, existing.id));
      logger.info("Payment refund updated", {
        transactionId: payment.id,
        providerRefundId: input.providerRefundId,
        amount,
        issuerAlert: merged.issuerAlert === true,
        providerReason: merged.providerReason ?? null,
      });
      return "updated";
    }

    await tx.insert(paymentRefunds).values({
      userId: payment.userId,
      deletedUserRef: payment.deletedUserRef,
      transactionId: payment.id,
      providerRefundId: input.providerRefundId,
      amount,
      currency: payment.currency,
      status: RefundStatus.SUCCEEDED,
      reason: input.reason?.slice(0, 500) ?? null,
      metadata,
      createdAt,
      updatedAt: new Date(),
    });
    logger.info("Payment refund recorded", {
      transactionId: payment.id,
      providerRefundId: input.providerRefundId,
      amount,
      currency: payment.currency,
      source: input.source,
    });
    return "recorded";
  });
}
