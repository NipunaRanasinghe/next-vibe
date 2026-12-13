/**
 * Payment Provider Abstraction
 * Interfaces for supporting multiple payment processors
 */

import type {
  Countries,
  CountryLanguage,
} from "next-vibe/core/i18n/core/config";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import type { EndpointLogger } from "next-vibe/logger/types";
import type Stripe from "stripe";

import type { ProductIds } from "../../products/repository-client";
import type { PaymentProviderValue } from "../enum";
import type { WhopAttemptEvidence } from "./whop/attempt-evidence";

export type PaymentInterval = "month" | "year" | "one_time";

export interface CheckoutSessionParams {
  userId: string;
  productId: ProductIds;
  interval: PaymentInterval;
  country: Countries;
  locale: CountryLanguage;
  successUrl: string;
  cancelUrl: string;
  metadata: Record<string, string>;
}

export interface CheckoutSessionResult {
  sessionId: string;
  checkoutUrl: string;
  // Provider-specific IDs (returned for recurring subscriptions to save in DB)
  providerPriceId?: string;
  providerProductId?: string;
}

export interface CustomerResult {
  customerId: string;
}

/**
 * Generic checkout session for credit pack purchases
 * Provider-agnostic interface for webhook handling
 */
export interface CreditPackCheckoutSession {
  id: string;
  paid?: { amountMinor: number; currency: string };
  metadata?: {
    userId?: string;
    totalCredits?: string;
    type?: string;
  };
}

/**
 * Why a subscription was canceled, as the provider reports it.
 * Stripe: cancellation_details; Whop: cancel_option, feedback_option.label,
 * cancellation_reason. Normalized in subscription/cancellation-details.ts.
 */
export interface WebhookCancellationDetails {
  /** What ended it (Stripe reason, e.g. cancellation_requested, payment_failed) */
  reason?: string;
  /** Customer's category code (Stripe feedback / Whop cancel_option) */
  feedback?: string;
  /** Account-defined option label the customer picked (Whop) */
  feedbackLabel?: string;
  /** Customer's free text */
  comment?: string;
}

/**
 * Base type for webhook data objects
 * All provider webhook data must have an id
 */
export interface WebhookData {
  id: string;
  metadata?: {
    userId?: string;
    planId?: string;
    billingInterval?: string;
    provider?: string;
    type?: string;
    totalCredits?: string;
    subscriptionPlanId?: string;
    [key: string]: string | undefined;
  };
  customer?: string | null;
  status?: string;
  cancel_at_period_end?: boolean;
  /** Subscription: why it was canceled (when the provider sends it) */
  cancellation?: WebhookCancellationDetails;
  current_period_start?: number;
  current_period_end?: number;
  amount_total?: number | null;
  /**
   * Checkout session: "paid", "unpaid" (async method still settling, e.g. a
   * delayed PayPal/bank payment) or "no_payment_required".
   */
  payment_status?: string;
  /** Checkout session / invoice: ISO currency of amount_total (lowercase on Stripe) */
  currency?: string;
  subscription?: string;
  billing_reason?: string;
  /** Service period on the recurring, non-proration invoice line (Unix seconds). */
  billingPeriod?: { start: number; end: number; priceId?: string };
  invoicePaidAt?: number;
  parent?: Stripe.InvoiceItem.Parent | Stripe.Invoice.Parent;
  /** Charge / dispute / checkout session: the payment intent it belongs to */
  payment_intent?: string;
  /** Charge or dispute amount in the smallest currency unit */
  amount?: number;
  /** Charge: cumulative refunded amount in the smallest currency unit */
  amount_refunded?: number;
  /** Dispute: the disputed charge id */
  charge?: string;
  /** Unix seconds when the object was created */
  created?: number;
  /** Dispute reason */
  reason?: string;
  /** Invoice / invoice payment: amount actually paid, smallest currency unit */
  amount_paid?: number;
  /**
   * Invoice the object belongs to: checkout session (subscription mode, the
   * first invoice) or invoice payment (`invoice_payment.paid`)
   */
  invoice?: string;
  /**
   * Failed payment: the checkout session it was attempted on, when the
   * provider reports it (Whop `checkout_configuration_id`). Whop failures
   * use the payment id in `id`; this only links the attempt to the checkout.
   */
  checkoutSessionId?: string;
  /** Minimal comparison evidence from a Whop payment attempt. */
  whopAttempt?: WhopAttemptEvidence;
  /** Whop's message supplied a reason when the decline code was absent. */
  whopFailureCodeInferred?: boolean;
  /** Failed payment: normalized decline code, e.g. "insufficient_funds". */
  failureCode?: string;
  /** Failed payment: the provider's plain-words failure reason. */
  failureMessage?: string;
  /**
   * Refund: the card issuer flagged the payment (dispute or fraud alert)
   * before it was refunded, e.g. a Whop auto-refund on an Ethoca alert.
   */
  disputeAlerted?: boolean;
  /**
   * Refund: the provider's refund object itself (Whop sends one per refund),
   * stored as a payment_refunds row. Stripe charges carry only the
   * cumulative amount_refunded and leave this unset.
   */
  refund?: {
    /** Refunded amount of this refund, smallest currency unit */
    amountMinor?: number;
    currency?: string;
    /** Unix seconds when the refund was made */
    created?: number;
    reason?: string;
    /** The provider's own refund reason code (Whop: "dispute_alert", ...) */
    providerReason?: string;
  };
}

/**
 * The customer's in-app cancel reason, forwarded to the provider so its
 * dashboard and later webhooks carry it too.
 */
export interface CancelSubscriptionFeedback {
  /** Stripe cancellation_details.feedback value */
  stripeFeedback?: StripeCancellationFeedbackValue;
  /** Human readable reason (category label + comment) for free-text fields */
  note?: string;
  comment?: string;
}

export type StripeCancellationFeedbackValue =
  | "customer_service"
  | "low_quality"
  | "missing_features"
  | "other"
  | "switched_service"
  | "too_complex"
  | "too_expensive"
  | "unused";

export interface WebhookEvent<T extends WebhookData = WebhookData> {
  id: string;
  type: string;
  data: T;
}

export interface PaymentProvider {
  name: typeof PaymentProviderValue;

  ensureCustomer(
    userId: string,
    email: string,
    name: string | null,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<CustomerResult>>;

  createCheckoutSession(
    params: CheckoutSessionParams,
    customerId: string,
    logger: EndpointLogger,
    callbackToken: string,
    locale: CountryLanguage,
  ): Promise<ResponseType<CheckoutSessionResult>>;

  verifyWebhook(
    body: string,
    signature: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<WebhookEvent>>;

  retrieveSubscription(
    subscriptionId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<
    ResponseType<{
      userId: string;
      currentPeriodStart?: number;
      currentPeriodEnd?: number;
    }>
  >;

  /**
   * atPeriodEnd=true keeps the paid period running and stops the next
   * renewal; false ends the subscription now.
   */
  cancelSubscription(
    subscriptionId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
    atPeriodEnd: boolean,
    feedback?: CancelSubscriptionFeedback,
  ): Promise<ResponseType<void>>;
}
