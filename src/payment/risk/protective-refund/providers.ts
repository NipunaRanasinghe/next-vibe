import "server-only";

import Stripe from "stripe";

import type { paymentTransactions } from "../../db";
import { CheckoutMode, PaymentProvider } from "../../enum";
import { StripeProvider } from "../../providers/stripe/repository";
import {
  getWhopMembership,
  getWhopPayment,
  listWhopPaymentRefunds,
  refundWhopPayment,
  whopMembershipSchema,
  type WhopMoney,
  type WhopPayment,
  type WhopRefund,
  whopRequest,
} from "../../providers/whop/api";
import { getWhopCredentials } from "../../providers/whop/config";
import type { ProtectiveRefundReceipt } from "./db";

type Payment = Pick<
  typeof paymentTransactions.$inferSelect,
  | "id"
  | "provider"
  | "providerPaymentIntentId"
  | "providerSessionId"
  | "providerInvoiceId"
  | "mode"
>;
type CardProvider = typeof PaymentProvider.WHOP | typeof PaymentProvider.STRIPE;

type ProviderPayment = { provider: CardProvider; providerPaymentId: string };
interface Money {
  amountMinor: number;
  currency: string;
}

interface Confirmed extends Money {
  receipts: ProtectiveRefundReceipt[];
}

export type RefundInspection = (
  | { state: "confirmed"; refund: Confirmed }
  | { state: "ready"; payment: ProviderPayment }
  | { state: "ambiguous" | "failed" | "unsupported" }
) & { subscriptionId?: string | null; paymentIntentId?: string };

export interface ProtectiveRefundProvider {
  inspectPayment(payment: Payment): Promise<RefundInspection>;
  refund(
    payment: ProviderPayment,
    idempotencyKey: string,
  ): Promise<"submitted" | "failed" | "ambiguous">;
  inspectMembership(
    provider: CardProvider,
    subscriptionId: string,
  ): Promise<"active" | "canceled" | "failed">;
  cancelMembership(
    provider: CardProvider,
    subscriptionId: string,
    idempotencyKey: string,
  ): Promise<"canceled" | "failed" | "ambiguous">;
}

function providerId(
  value: string | { id: string } | null | undefined,
): string | null {
  return typeof value === "string" ? value : (value?.id ?? null);
}

function money(amountMinor: number, currency: string): Money | null {
  const code = currency.toUpperCase();
  return Number.isSafeInteger(amountMinor) &&
    amountMinor >= 0 &&
    /^[A-Z]{3}$/u.test(code)
    ? { amountMinor, currency: code }
    : null;
}

function whopMoney(
  value: WhopMoney | null | undefined,
  currency: string | null = null,
): Money | null {
  if (value === null || value === undefined) {
    return null;
  }
  const raw = typeof value === "object" ? value.amount : value;
  const code =
    typeof value === "object" ? (value.currency ?? currency) : currency;
  const decimals = typeof value === "object" ? (value.decimals ?? 2) : 2;
  const match = /^(\d+)(?:\.(\d+))?$/u.exec(String(raw));
  if (!code || !match?.[1] || ![0, 1, 2, 3].includes(decimals)) {
    return null;
  }
  const fraction = match[2] ?? "";
  if (fraction.length > decimals) {
    return null;
  }
  return money(
    Number(match[1]) * 10 ** decimals + Number(fraction.padEnd(decimals, "0")),
    code,
  );
}

function whopReceipt(refund: WhopRefund): ProtectiveRefundReceipt | null {
  const amount = whopMoney(refund.amount, refund.currency ?? null);
  const timestamp = refund.provider_created_at ?? refund.created_at;
  const date = timestamp ? new Date(timestamp) : null;
  return amount &&
    amount.amountMinor > 0 &&
    date &&
    Number.isFinite(date.getTime())
    ? { ...amount, refundId: refund.id, refundedAt: date.toISOString() }
    : null;
}

/** Compare the confirmed buyer refund with the buyer's actual charged currency. */
export function inspectWhopRefunds(
  payment: WhopPayment,
  refunds: WhopRefund[],
): RefundInspection {
  const subscriptionId = payment.membership_id ?? null;
  const report: RefundInspection = { state: "ambiguous", subscriptionId };
  const settled = whopMoney(payment.total, payment.currency ?? null);
  const payable =
    whopMoney(payment.payment_totals?.presentment_total) ??
    whopMoney(payment.presentment_total) ??
    whopMoney(payment.amount_charged) ??
    settled;
  if (
    !payable ||
    !settled ||
    payable.amountMinor <= 0 ||
    settled.amountMinor <= 0
  ) {
    return { state: "failed", subscriptionId };
  }

  const unique = new Map(refunds.map((refund) => [refund.id, refund]));
  const receipts: ProtectiveRefundReceipt[] = [];
  let confirmedMinor = 0;
  let confirmedSettlementMinor = 0;
  let presentmentKnown = true;
  for (const refund of unique.values()) {
    const refundPayment = refund.payment_id ?? refund.payment?.id;
    if (refundPayment && refundPayment !== payment.id) {
      return report;
    }
    if (refund.status === "failed" || refund.status === "canceled") {
      continue;
    }
    if (refund.status !== "succeeded") {
      return report;
    }
    const receipt = whopReceipt(refund);
    const presentment =
      whopMoney(refund.presentment_amount, payable.currency) ??
      whopMoney(refund.original_amount) ??
      (receipt?.currency === payable.currency ? receipt : null);
    if (!receipt || receipt.currency !== settled.currency) {
      return report;
    }
    if (presentment?.currency === payable.currency) {
      confirmedMinor += presentment.amountMinor;
    } else {
      presentmentKnown = false;
    }
    confirmedSettlementMinor += receipt.amountMinor;
    receipts.push(receipt);
  }

  const providerRefunded = whopMoney(
    payment.presentment_refunded_amount,
    payable.currency,
  );
  const providerSettled = whopMoney(payment.refunded_amount, settled.currency);
  const allSettledRefunds =
    providerSettled?.currency === settled.currency &&
    providerSettled.amountMinor === confirmedSettlementMinor;
  const confirmed =
    presentmentKnown && confirmedMinor === payable.amountMinor
      ? payable
      : receipts.length &&
          allSettledRefunds &&
          providerRefunded?.currency === payable.currency &&
          (providerRefunded.amountMinor === payable.amountMinor ||
            payment.substatus === "refunded")
        ? providerRefunded
        : null;
  if (confirmed && confirmed.amountMinor > 0) {
    return {
      state: "confirmed",
      subscriptionId,
      refund: { ...confirmed, receipts },
    };
  }
  if (
    confirmedMinor > payable.amountMinor ||
    confirmedSettlementMinor >= settled.amountMinor ||
    (providerSettled &&
      providerSettled.amountMinor > confirmedSettlementMinor) ||
    payment.substatus === "refunded" ||
    payment.refundable === false
  ) {
    return report;
  }
  if (payment.status !== "paid" && payment.substatus !== "succeeded") {
    return { state: "failed", subscriptionId };
  }
  return {
    state: "ready",
    subscriptionId,
    payment: { provider: PaymentProvider.WHOP, providerPaymentId: payment.id },
  };
}

async function inspectWhopPayment(payment: Payment): Promise<RefundInspection> {
  const id = payment.providerPaymentIntentId;
  if (!id?.startsWith("pay_")) {
    return { state: "failed" };
  }
  const result = await getWhopPayment(id);
  const accountId = getWhopCredentials().accountId;
  if (
    !result.ok ||
    result.data.id !== id ||
    (accountId && result.data.account_id !== accountId)
  ) {
    return { state: "failed" };
  }
  const refunds: WhopRefund[] = [];
  const cursors = new Set<string>();
  let after: string | undefined;
  for (;;) {
    const page = await listWhopPaymentRefunds(id, after);
    if (!page.ok) {
      return { state: "failed", subscriptionId: result.data.membership_id };
    }
    refunds.push(...page.data.data);
    if (page.data.page_info?.has_next_page !== true) {
      return inspectWhopRefunds(result.data, refunds);
    }
    const cursor = page.data.page_info.end_cursor;
    if (!cursor || cursors.has(cursor)) {
      return { state: "failed", subscriptionId: result.data.membership_id };
    }
    cursors.add(cursor);
    after = cursor;
  }
}

async function inspectStripePayment(
  stripe: Stripe,
  payment: Payment,
): Promise<RefundInspection> {
  let intentId = payment.providerPaymentIntentId;
  let invoiceId = payment.providerInvoiceId;
  let subscriptionId: string | null = null;
  if (
    payment.providerSessionId?.startsWith("cs_") &&
    (!intentId || (payment.mode === CheckoutMode.SUBSCRIPTION && !invoiceId))
  ) {
    const checkout = await stripe.checkout.sessions.retrieve(
      payment.providerSessionId,
    );
    intentId ??= providerId(checkout.payment_intent);
    invoiceId ??= providerId(checkout.invoice);
    subscriptionId = providerId(checkout.subscription);
  }
  if (
    invoiceId &&
    payment.mode === CheckoutMode.SUBSCRIPTION &&
    !subscriptionId
  ) {
    const invoice = await stripe.invoices.retrieve(invoiceId);
    subscriptionId = providerId(
      invoice.parent?.subscription_details?.subscription,
    );
  }
  if (!intentId && invoiceId) {
    const paid = await stripe.invoicePayments.list({
      invoice: invoiceId,
      status: "paid",
      limit: 2,
    });
    if (paid.has_more || paid.data.length !== 1) {
      return { state: "failed", subscriptionId };
    }
    const [invoicePayment] = paid.data;
    intentId = providerId(invoicePayment?.payment.payment_intent);
  }
  if (!intentId?.startsWith("pi_")) {
    return { state: "unsupported", subscriptionId };
  }
  const intent = await stripe.paymentIntents.retrieve(intentId);
  const chargeId = providerId(intent.latest_charge);
  if (!chargeId?.startsWith("ch_")) {
    return { state: "failed", subscriptionId };
  }
  const charge = await stripe.charges.retrieve(chargeId);
  const payable = money(charge.amount_captured, charge.currency);
  if (
    !charge.paid ||
    !charge.captured ||
    !payable ||
    payable.amountMinor <= 0
  ) {
    return { state: "failed", subscriptionId };
  }
  if (invoiceId) {
    const allocations = await stripe.invoicePayments.list({
      payment: { type: "payment_intent", payment_intent: intentId },
      status: "paid",
      limit: 2,
    });
    const [allocation] = allocations.data;
    if (
      allocations.has_more ||
      allocations.data.length !== 1 ||
      providerId(allocation?.invoice) !== invoiceId ||
      allocation?.amount_paid !== charge.amount_captured
    ) {
      return { state: "unsupported", subscriptionId };
    }
  }
  const reversed: Stripe.Refund[] = [];
  for await (const refund of stripe.refunds.list({
    charge: charge.id,
    limit: 100,
  })) {
    if (refund.status === "failed" || refund.status === "canceled") {
      continue;
    }
    if (
      refund.status !== "succeeded" ||
      refund.currency.toUpperCase() !== payable.currency
    ) {
      return { state: "ambiguous", subscriptionId };
    }
    reversed.push(refund);
  }
  const amountMinor = reversed.reduce(
    (total, refund) => total + refund.amount,
    0,
  );
  if (amountMinor === payable.amountMinor) {
    const latest = reversed.reduce(
      (time, refund) => Math.max(time, refund.created),
      0,
    );
    return {
      state: "confirmed",
      subscriptionId,
      paymentIntentId: intentId,
      refund: {
        ...payable,
        // The Stripe refund webhook stores one cumulative refund per charge.
        receipts: [
          {
            ...payable,
            refundedAt: new Date(latest * 1000).toISOString(),
            refundId: charge.id,
          },
        ],
      },
    };
  }
  if (
    amountMinor > payable.amountMinor ||
    charge.amount_refunded > amountMinor ||
    charge.disputed
  ) {
    return { state: "ambiguous", subscriptionId };
  }
  return {
    state: "ready",
    subscriptionId,
    paymentIntentId: intentId,
    payment: { provider: PaymentProvider.STRIPE, providerPaymentId: charge.id },
  };
}

function definitiveRejection(status: number): boolean {
  return [400, 401, 403, 404, 422].includes(status);
}

function whopEnded(status: string): boolean {
  return status === "canceled" || status === "expired";
}

function stripeEnded(status: Stripe.Subscription.Status): boolean {
  return status === "canceled" || status === "incomplete_expired";
}

export const protectiveRefundProvider: ProtectiveRefundProvider = {
  async inspectPayment(payment) {
    try {
      if (payment.provider === PaymentProvider.WHOP) {
        return await inspectWhopPayment(payment);
      }
      if (payment.provider === PaymentProvider.NOWPAYMENTS) {
        // Settled non-custodial funds are held in the merchant wallet.
        return { state: "unsupported" };
      }
      const stripe = StripeProvider.getStripe();
      return stripe
        ? await inspectStripePayment(stripe, payment)
        : { state: "failed" };
    } catch {
      return { state: "failed" };
    }
  },
  async refund(payment, idempotencyKey) {
    if (payment.provider === PaymentProvider.WHOP) {
      const result = await refundWhopPayment(
        payment.providerPaymentId,
        idempotencyKey,
      );
      return result.ok
        ? "submitted"
        : definitiveRejection(result.status)
          ? "failed"
          : "ambiguous";
    }
    const stripe = StripeProvider.getStripe();
    if (!stripe) {
      return "failed";
    }
    try {
      const result = await stripe.refunds.create(
        {
          charge: payment.providerPaymentId,
          metadata: { protective_refund_id: idempotencyKey },
        },
        { idempotencyKey, maxNetworkRetries: 0 },
      );
      return result.status === "failed" || result.status === "canceled"
        ? "failed"
        : "submitted";
    } catch (error) {
      return error instanceof Stripe.errors.StripeError &&
        definitiveRejection(error.statusCode ?? 0)
        ? "failed"
        : "ambiguous";
    }
  },
  async inspectMembership(provider, subscriptionId) {
    try {
      if (provider === PaymentProvider.WHOP) {
        const result = await getWhopMembership(subscriptionId);
        return !result.ok
          ? "failed"
          : whopEnded(result.data.status)
            ? "canceled"
            : "active";
      }
      const membership =
        await StripeProvider.getStripe()?.subscriptions.retrieve(
          subscriptionId,
        );
      return !membership
        ? "failed"
        : stripeEnded(membership.status)
          ? "canceled"
          : "active";
    } catch {
      return "failed";
    }
  },
  async cancelMembership(provider, subscriptionId, idempotencyKey) {
    try {
      if (provider === PaymentProvider.WHOP) {
        const result = await whopRequest({
          method: "POST",
          path: `/memberships/${encodeURIComponent(subscriptionId)}/cancel`,
          schema: whopMembershipSchema,
          idempotencyKey,
          body: { cancel_at_period_end: false },
        });
        if (!result.ok) {
          return definitiveRejection(result.status) ? "failed" : "ambiguous";
        }
        return whopEnded(result.data.status) ? "canceled" : "ambiguous";
      }
      const stripe = StripeProvider.getStripe();
      if (!stripe) {
        return "failed";
      }
      const membership = await stripe.subscriptions.cancel(
        subscriptionId,
        { invoice_now: false, prorate: false },
        { maxNetworkRetries: 0 },
      );
      return stripeEnded(membership.status) ? "canceled" : "ambiguous";
    } catch {
      return "ambiguous";
    }
  },
};
