/**
 * Whop webhook -> internal WebhookEvent mapping (pure, no IO).
 *
 * The shared handler (PaymentRepository.handleWebhook) is keyed on the
 * internal event names Stripe made up; Whop events are normalized onto them
 * so credits, subscriptions, renewals, refunds and disputes run the exact
 * same code as Stripe:
 *
 * | Whop                                   | internal                      |
 * | -------------------------------------- | ----------------------------- |
 * | payment.succeeded (first / one-time)   | checkout.session.completed    |
 * | payment.succeeded (subscription_cycle) | invoice.paid                  |
 * | payment.failed (subscription_cycle)    | invoice.payment_failed        |
 * | payment.failed (first / one-time)      | payment_intent.payment_failed |
 * |   (keyed by payment id, carries decline_code + failure_message)        |
 * | membership.updated / activated /       | provider.subscription.state   |
 * |   deactivated / cancel_at_period_end_changed                           |
 * | refund.created / refund.updated        | charge.refunded               |
 * | dispute.created                        | charge.dispute.created        |
 * | dispute.updated (won / lost)           | charge.dispute.closed         |
 *
 * Event ids: payments and refunds key on the Whop object id, so a payment
 * delivered twice (two webhook messages) is still granted once; membership
 * and dispute updates key on the message id (each update is its own event).
 */

import { z } from "zod";

import { whopCancellationDetails } from "@/subscription/cancellation-details";

import type { WebhookData, WebhookEvent } from "../types";
import {
  WHOP_DISPUTE_ALERT_REASON,
  whopDisputeSchema,
  type WhopMembership,
  whopMembershipSchema,
  type WhopMoney,
  whopMoneyToMinor,
  type WhopPayment,
  whopPaymentSchema,
  type WhopRefund,
  whopRefundSchema,
} from "./api";
import { whopAttemptEvidence } from "./attempt-evidence";

/** Internal event for a provider-side subscription state change. */
export const PROVIDER_SUBSCRIPTION_STATE_EVENT = "provider.subscription.state";

const DAY_SECONDS = 24 * 60 * 60;

export const whopEnvelopeSchema = z.object({
  id: z.string(),
  type: z.string(),
  timestamp: z.string().optional(),
  account_id: z.string().nullable().optional(),
  company_id: z.string().nullable().optional(),
  data: z.record(z.string(), z.json()),
});
export type WhopEnvelope = z.infer<typeof whopEnvelopeSchema>;

/** What verifyWebhook must fetch before mapping (webhook payloads are lean). */
export interface WhopRelatedLookups {
  membershipId: string | null;
  paymentId: string | null;
  /** Refund events: the refund itself (only the API carries its reason). */
  refundId?: string | null;
}

export interface WhopRelated {
  membership: WhopMembership | null;
  payment: WhopPayment | null;
  /** The refund as GET /refunds/{id} returns it (with `reason`). */
  refund?: WhopRefund | null;
}

/**
 * Dispute protection refunded on the card issuer's alert. Whop's refund
 * reason "dispute_alert" is the signal (the nested payment is often null);
 * the payment's dispute_alerted_at is the second one.
 */
export function whopRefundIsIssuerAlert(
  refund: Pick<WhopRefund, "reason" | "payment">,
  fetched: Pick<WhopRefund, "reason" | "payment"> | null | undefined,
  payment: Pick<WhopPayment, "dispute_alerted_at"> | null | undefined,
): boolean {
  return (
    refund.reason === WHOP_DISPUTE_ALERT_REASON ||
    fetched?.reason === WHOP_DISPUTE_ALERT_REASON ||
    Boolean(
      refund.payment?.dispute_alerted_at ??
      fetched?.payment?.dispute_alerted_at ??
      payment?.dispute_alerted_at,
    )
  );
}

export type WhopMapResult =
  | { kind: "event"; event: WebhookEvent }
  | { kind: "ignored"; reason: string };

function isoToSeconds(value: string | null | undefined): number | undefined {
  if (!value) {
    return undefined;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : undefined;
}

function stringMetadata(
  metadata: WhopPayment["metadata"],
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(metadata ?? {})) {
    if (value !== null && value !== undefined) {
      result[key] = String(value);
    }
  }
  return result;
}

function isRenewal(payment: WhopPayment): boolean {
  return payment.billing_reason === "subscription_cycle";
}

function merchantMinor(
  amount: WhopMoney | null | undefined,
  currency: WhopPayment["currency"],
): number | null {
  if (
    typeof amount === "object" &&
    amount?.currency &&
    currency &&
    amount.currency.toUpperCase() !== currency.toUpperCase()
  ) {
    return null;
  }
  return whopMoneyToMinor(amount);
}

function paymentSubtotalMinor(payment: WhopPayment): number | null {
  const { currency, subtotal, total, tax_amount: tax, surcharge } = payment;
  if (subtotal !== null && subtotal !== undefined) {
    return merchantMinor(subtotal, currency);
  }
  const totalMinor = merchantMinor(total, currency);
  const taxMinor = merchantMinor(tax ?? 0, currency);
  const surchargeMinor = merchantMinor(surcharge ?? 0, currency);
  if (totalMinor === null || taxMinor === null || surchargeMinor === null) {
    return null;
  }
  const subtotalMinor = totalMinor - taxMinor - surchargeMinor;
  return subtotalMinor >= 0 ? subtotalMinor : null;
}

const highRiskMessage = /\bhigh[\s\p{Pd}]+risk\b/iu;
export type WhopFailureData = WebhookData & {
  whopAttempt: NonNullable<WebhookData["whopAttempt"]>;
};

/** One normalized event payload for signed delivery and the payments list. */
export function whopFailureData(
  payment: WhopPayment,
  signedEvent?: { type: string; occurredAt?: string },
): WhopFailureData | null {
  if (
    !/^pay_[a-z\d_-]+$/iu.test(payment.id) ||
    payment.status === "paid" ||
    payment.substatus === "succeeded" ||
    payment.paid_at
  ) {
    return null;
  }
  const failureMessage = payment.failure_message?.trim() || undefined;
  const declineCode = payment.decline_code?.trim() || undefined;
  const highRisk = highRiskMessage.test(failureMessage ?? "");
  const unpaid =
    payment.status === "open" ||
    payment.status === "uncollectible" ||
    payment.status === "unresolved";
  const failed =
    signedEvent?.type === "payment.failed" ||
    payment.status === "failed" ||
    payment.status === "blocked" ||
    payment.substatus === "failed" ||
    payment.substatus === "blocked" ||
    highRisk ||
    (unpaid &&
      payment.substatus !== "canceled" &&
      Boolean(declineCode ?? failureMessage)) ||
    ((payment.status === "void" || signedEvent?.type === "payment.canceled") &&
      Boolean(declineCode));
  if (!failed) {
    return null;
  }
  return {
    id: payment.id,
    checkoutSessionId: payment.checkout_configuration_id ?? undefined,
    subscription: payment.membership_id ?? undefined,
    billing_reason: payment.billing_reason ?? undefined,
    amount_total: paymentSubtotalMinor(payment),
    currency: payment.currency ?? undefined,
    metadata: stringMetadata(payment.metadata),
    failureCode: declineCode ?? (highRisk ? "high_risk" : undefined),
    whopFailureCodeInferred: !declineCode && highRisk ? true : undefined,
    failureMessage,
    whopAttempt: whopAttemptEvidence(payment, signedEvent?.occurredAt),
  };
}

export function whopRelatedLookups(envelope: WhopEnvelope): WhopRelatedLookups {
  if (envelope.type.startsWith("payment.")) {
    const payment = whopPaymentSchema.safeParse(envelope.data);
    return {
      membershipId:
        payment.success && envelope.type === "payment.succeeded"
          ? (payment.data.membership_id ?? null)
          : null,
      paymentId: null,
    };
  }
  if (envelope.type.startsWith("refund.")) {
    const refund = whopRefundSchema.safeParse(envelope.data);
    return {
      membershipId: null,
      paymentId: refund.success
        ? (refund.data.payment_id ?? refund.data.payment?.id ?? null)
        : null,
      refundId: refund.success ? refund.data.id : null,
    };
  }
  return { membershipId: null, paymentId: null };
}

/** Paid period of a renewal: the membership's period once it moved past paid_at. */
function renewalPeriod(
  payment: WhopPayment,
  membership: WhopMembership | null,
  metadata: Record<string, string>,
): { start: number; end: number } | undefined {
  const paidAt =
    isoToSeconds(payment.paid_at) ?? isoToSeconds(payment.created_at);
  const start = isoToSeconds(membership?.current_period_start);
  const end = isoToSeconds(membership?.current_period_end);
  if (start !== undefined && end !== undefined && end > (paidAt ?? 0)) {
    return { start, end };
  }
  if (paidAt === undefined) {
    return undefined;
  }
  const days =
    membership?.billing_period_days ??
    (metadata.billingInterval === "YEARLY" ||
    metadata.billingInterval?.endsWith("yearly") ||
    metadata.interval === "year"
      ? 365
      : 30);
  return { start: paidAt, end: paidAt + days * DAY_SECONDS };
}

function mapPayment(
  envelope: WhopEnvelope,
  related: WhopRelated,
): WhopMapResult {
  const parsed = whopPaymentSchema.safeParse(envelope.data);
  if (!parsed.success) {
    return { kind: "ignored", reason: "payment payload unreadable" };
  }
  const payment = parsed.data;
  const metadata = stringMetadata(payment.metadata);
  const membershipId = payment.membership_id ?? undefined;

  const failure =
    envelope.type === "payment.succeeded"
      ? null
      : whopFailureData(payment, {
          type: envelope.type,
          occurredAt: envelope.timestamp,
        });
  if (failure) {
    const accountId = envelope.account_id ?? envelope.company_id;
    if (accountId && payment.account_id && accountId !== payment.account_id) {
      return {
        kind: "ignored",
        reason: "payment account differs from webhook account",
      };
    }
    return {
      kind: "event",
      event: {
        id: `whop_${envelope.id}`,
        type:
          envelope.type === "payment.failed" &&
          isRenewal(payment) &&
          membershipId
            ? "invoice.payment_failed"
            : "payment_intent.payment_failed",
        data: failure,
      },
    };
  }

  if (envelope.type !== "payment.succeeded") {
    return { kind: "ignored", reason: `${envelope.type} needs no action` };
  }

  // Keep the merchant-currency subtotal. Whop remits buyer tax separately.
  const amountMinor = paymentSubtotalMinor(payment);
  if (isRenewal(payment)) {
    if (!membershipId) {
      return { kind: "ignored", reason: "renewal without membership" };
    }
    const period = renewalPeriod(payment, related.membership, metadata);
    const data: WebhookData = {
      id: payment.id,
      subscription: membershipId,
      status: "paid",
      billing_reason: "subscription_cycle",
      amount_paid: amountMinor ?? undefined,
      currency: payment.currency ?? undefined,
      payment_intent: payment.id,
      invoicePaidAt: isoToSeconds(payment.paid_at),
      billingPeriod: period,
      metadata,
    };
    return {
      kind: "event",
      event: { id: `whop_payment_${payment.id}`, type: "invoice.paid", data },
    };
  }

  if (payment.billing_reason === "subscription_update") {
    return { kind: "ignored", reason: "plan change payment" };
  }

  // First payment of a plan, or a one-time credit pack. Our checkout puts
  // userId + type in the checkout metadata; Whop copies it to the payment.
  if (!metadata.userId || !metadata.type) {
    return {
      kind: "ignored",
      reason: "payment without our checkout metadata (manual link?)",
    };
  }
  const data: WebhookData = {
    // Our payment transaction is keyed by the checkout configuration id.
    id: payment.checkout_configuration_id ?? payment.id,
    metadata: { ...metadata, provider: metadata.provider ?? "WHOP" },
    customer: metadata.userId,
    payment_status: "paid",
    amount_total: amountMinor,
    currency: payment.currency ?? undefined,
    payment_intent: payment.id,
    subscription: membershipId,
    current_period_start: isoToSeconds(
      related.membership?.current_period_start,
    ),
    current_period_end: isoToSeconds(related.membership?.current_period_end),
    created: isoToSeconds(payment.created_at),
  };
  return {
    kind: "event",
    event: {
      id: `whop_payment_${payment.id}`,
      type: "checkout.session.completed",
      data,
    },
  };
}

/** Use the same state event for webhook delivery and scheduled reconciliation. */
export function whopMembershipStateEvent(
  membership: WhopMembership,
  eventId: string,
): WebhookEvent {
  return {
    id: eventId,
    type: PROVIDER_SUBSCRIPTION_STATE_EVENT,
    data: {
      id: membership.id,
      status: membership.status,
      cancel_at_period_end: membership.cancel_at_period_end ?? undefined,
      cancellation: whopCancellationDetails(membership),
      current_period_start: isoToSeconds(membership.current_period_start),
      current_period_end: isoToSeconds(membership.current_period_end),
      metadata: stringMetadata(membership.metadata),
    },
  };
}

function mapMembership(envelope: WhopEnvelope): WhopMapResult {
  const parsed = whopMembershipSchema.safeParse(envelope.data);
  if (!parsed.success) {
    return { kind: "ignored", reason: "membership payload unreadable" };
  }
  return {
    kind: "event",
    event: whopMembershipStateEvent(parsed.data, `whop_${envelope.id}`),
  };
}

/** The refund's own amount, currency, date and note (stored per refund). */
export function whopRefundDetails(
  refund: z.infer<typeof whopRefundSchema>,
): NonNullable<WebhookData["refund"]> {
  const reason = refund.metadata?.reason;
  return {
    amountMinor: whopMoneyToMinor(refund.amount) ?? undefined,
    currency: refund.currency ?? undefined,
    created: isoToSeconds(refund.created_at),
    reason: typeof reason === "string" && reason ? reason : undefined,
  };
}

function mapRefund(
  envelope: WhopEnvelope,
  related: WhopRelated,
): WhopMapResult {
  const parsed = whopRefundSchema.safeParse(envelope.data);
  if (!parsed.success) {
    return { kind: "ignored", reason: "refund payload unreadable" };
  }
  const refund = parsed.data;
  if (refund.status && refund.status !== "succeeded") {
    return { kind: "ignored", reason: `refund ${refund.status}` };
  }
  const paymentId = refund.payment_id ?? refund.payment?.id;
  if (!paymentId) {
    return { kind: "ignored", reason: "refund without payment" };
  }
  // The payment carries the cumulative refunded amount (what the clawback
  // expects); the refund's own amount is only the fallback.
  // Fractions only: both amounts include tax, so the share is the same.
  const total = whopMoneyToMinor(related.payment?.total);
  const refunded =
    whopMoneyToMinor(related.payment?.refunded_amount) ??
    whopMoneyToMinor(refund.amount);
  return {
    kind: "event",
    event: {
      id: `whop_refund_${refund.id}`,
      type: "charge.refunded",
      data: {
        id: refund.id,
        payment_intent: paymentId,
        amount: total ?? undefined,
        amount_refunded: refunded ?? undefined,
        created: isoToSeconds(related.payment?.created_at),
        disputeAlerted: whopRefundIsIssuerAlert(
          refund,
          related.refund,
          related.payment,
        ),
        refund: {
          ...whopRefundDetails(refund),
          providerReason: refund.reason ?? related.refund?.reason ?? undefined,
        },
      },
    },
  };
}

function mapDispute(envelope: WhopEnvelope): WhopMapResult {
  const parsed = whopDisputeSchema.safeParse(envelope.data);
  if (!parsed.success) {
    return { kind: "ignored", reason: "dispute payload unreadable" };
  }
  const dispute = parsed.data;
  const paymentId = dispute.payment?.id;
  if (!paymentId) {
    return { kind: "ignored", reason: "dispute without payment" };
  }
  const closed = dispute.status === "won" || dispute.status === "lost";
  if (envelope.type === "dispute.updated" && !closed) {
    return { kind: "ignored", reason: `dispute ${dispute.status ?? ""}` };
  }
  return {
    kind: "event",
    event: {
      id: `whop_${envelope.id}`,
      type:
        envelope.type === "dispute.created"
          ? "charge.dispute.created"
          : "charge.dispute.closed",
      data: {
        id: dispute.id,
        payment_intent: paymentId,
        status: dispute.status ?? undefined,
        reason: dispute.reason ?? undefined,
        amount: whopMoneyToMinor(dispute.amount) ?? undefined,
      },
    },
  };
}

export function mapWhopWebhook(
  envelope: WhopEnvelope,
  related: WhopRelated,
): WhopMapResult {
  if (envelope.type.startsWith("payment.")) {
    return mapPayment(envelope, related);
  }
  if (envelope.type.startsWith("membership.")) {
    return mapMembership(envelope);
  }
  if (
    envelope.type === "refund.created" ||
    envelope.type === "refund.updated"
  ) {
    return mapRefund(envelope, related);
  }
  if (
    envelope.type === "dispute.created" ||
    envelope.type === "dispute.updated"
  ) {
    return mapDispute(envelope);
  }
  return { kind: "ignored", reason: `${envelope.type} not handled` };
}
