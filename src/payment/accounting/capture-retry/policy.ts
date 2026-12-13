/**
 * Which webhook deliveries the accounting capture retries, and when.
 * Client+server safe.
 */

import { PaymentProvider, type PaymentProviderValue } from "../../enum";

export const captureRetryStages = ["capture", "post"] as const;
export type CaptureRetryStage = (typeof captureRetryStages)[number];

export const captureRetryStatuses = ["pending", "done", "abandoned"] as const;
export type CaptureRetryStatus = (typeof captureRetryStatuses)[number];

/** After this many retries the row is abandoned and logged as an error. */
export const MAX_CAPTURE_RETRY_ATTEMPTS = 12;

const FIRST_DELAY_MS = 5 * 60 * 1000;
const MAX_DELAY_MS = 24 * 60 * 60 * 1000;

/**
 * Delay after `attempts` failed attempts (the webhook delivery is attempt 1):
 * 10 min, 20, 40 min, 1h20, 2h40, 5h20, 10h40, 21h20, then daily. Twelve
 * attempts span about five days, enough for a provider ledger to catch up.
 */
export function captureRetryDelayMs(attempts: number): number {
  const exponent = Math.max(0, Math.min(attempts, 20));
  return Math.min(FIRST_DELAY_MS * 2 ** exponent, MAX_DELAY_MS);
}

const accountingEventTypes: Record<
  typeof PaymentProviderValue,
  readonly string[]
> = {
  [PaymentProvider.WHOP]: [
    "checkout.session.completed",
    "invoice.paid",
    "charge.refunded",
    "charge.dispute.closed",
  ],
  [PaymentProvider.STRIPE]: [
    "checkout.session.completed",
    "checkout.session.async_payment_succeeded",
    "invoice.paid",
    "invoice.payment_succeeded",
    "invoice_payment.paid",
    "charge.succeeded",
    "charge.updated",
    "charge.refunded",
    "refund.created",
    "refund.updated",
    "charge.dispute.closed",
  ],
  [PaymentProvider.NOWPAYMENTS]: [
    "checkout.session.completed",
    "invoice.payment_succeeded",
  ],
};

/**
 * Deliveries that carry money the ledger must see (sale, fee, refund,
 * dispute). A checkout that is still unpaid or needed no payment books
 * nothing, so it is never retried.
 */
export function isAccountingCaptureEvent(
  provider: typeof PaymentProviderValue,
  eventType: string,
  data?: { payment_status?: string; amount_total?: number | null },
): boolean {
  if (!accountingEventTypes[provider].includes(eventType)) {
    return false;
  }
  return !(
    data?.payment_status === "unpaid" ||
    data?.payment_status === "no_payment_required" ||
    data?.amount_total === 0
  );
}

/** Posting outcomes after which the delivery needs no retry. */
const settledPostStatuses: readonly string[] = [
  "posted",
  "alreadyPosted",
  "feeNeedsBill",
  "feeBillLinked",
];

export function isSettledPostStatus(status: string): boolean {
  return settledPostStatuses.includes(status);
}

export type CaptureAttemptResult =
  | { kind: "posted"; evidenceId: string; status: string }
  | { kind: "postPending"; evidenceId: string; status: string }
  | { kind: "captureMissing" }
  | { kind: "notApplicable" };

/** What to do with the retry row after one attempt. */
export function nextCaptureRetryState(input: {
  result: CaptureAttemptResult;
  attemptsBefore: number;
  now: Date;
}):
  | { status: "done"; stage: CaptureRetryStage; evidenceId: string | null }
  | {
      status: "pending" | "abandoned";
      stage: CaptureRetryStage;
      evidenceId: string | null;
      attempts: number;
      nextAttemptAt: Date;
    } {
  const { result, now } = input;
  if (result.kind === "posted" || result.kind === "notApplicable") {
    return {
      status: "done",
      stage: result.kind === "posted" ? "post" : "capture",
      evidenceId: result.kind === "posted" ? result.evidenceId : null,
    };
  }
  const attempts = input.attemptsBefore + 1;
  return {
    status: attempts >= MAX_CAPTURE_RETRY_ATTEMPTS ? "abandoned" : "pending",
    stage: result.kind === "postPending" ? "post" : "capture",
    evidenceId: result.kind === "postPending" ? result.evidenceId : null,
    attempts,
    nextAttemptAt: new Date(now.getTime() + captureRetryDelayMs(attempts)),
  };
}
