/**
 * Accounting capture retry: which deliveries are retried, backoff, and the
 * row state after each attempt.
 */

import { describe, expect, it } from "bun:test";

import { PaymentProvider } from "../../enum";
import {
  captureRetryDelayMs,
  isAccountingCaptureEvent,
  isSettledPostStatus,
  MAX_CAPTURE_RETRY_ATTEMPTS,
  nextCaptureRetryState,
} from "./policy";

const MINUTE = 60_000;
const now = new Date("2026-12-10T11:46:00.000Z");

describe("isAccountingCaptureEvent", () => {
  it("retries sales, refunds and disputes of all three providers", () => {
    expect(
      isAccountingCaptureEvent(
        PaymentProvider.WHOP,
        "checkout.session.completed",
      ),
    ).toBe(true);
    expect(isAccountingCaptureEvent(PaymentProvider.WHOP, "invoice.paid")).toBe(
      true,
    );
    expect(
      isAccountingCaptureEvent(PaymentProvider.STRIPE, "charge.updated"),
    ).toBe(true);
    expect(
      isAccountingCaptureEvent(PaymentProvider.STRIPE, "refund.created"),
    ).toBe(true);
    expect(
      isAccountingCaptureEvent(
        PaymentProvider.NOWPAYMENTS,
        "checkout.session.completed",
      ),
    ).toBe(true);
    expect(
      isAccountingCaptureEvent(
        PaymentProvider.NOWPAYMENTS,
        "invoice.payment_succeeded",
      ),
    ).toBe(true);
  });

  it("skips events that never book money", () => {
    expect(
      isAccountingCaptureEvent(
        PaymentProvider.WHOP,
        "customer.subscription.updated",
      ),
    ).toBe(false);
    expect(
      isAccountingCaptureEvent(PaymentProvider.NOWPAYMENTS, "charge.updated"),
    ).toBe(false);
    expect(
      isAccountingCaptureEvent(
        PaymentProvider.STRIPE,
        "checkout.session.completed",
        { payment_status: "unpaid" },
      ),
    ).toBe(false);
    expect(
      isAccountingCaptureEvent(
        PaymentProvider.STRIPE,
        "checkout.session.completed",
        { payment_status: "paid", amount_total: 0 },
      ),
    ).toBe(false);
  });
});

describe("captureRetryDelayMs", () => {
  it("doubles from 10 minutes and caps at one day", () => {
    expect(captureRetryDelayMs(1)).toBe(10 * MINUTE);
    expect(captureRetryDelayMs(2)).toBe(20 * MINUTE);
    expect(captureRetryDelayMs(4)).toBe(80 * MINUTE);
    expect(captureRetryDelayMs(9)).toBe(24 * 60 * MINUTE);
    expect(captureRetryDelayMs(500)).toBe(24 * 60 * MINUTE);
  });

  it("spans several days before giving up", () => {
    let total = 0;
    for (let attempt = 1; attempt < MAX_CAPTURE_RETRY_ATTEMPTS; attempt++) {
      total += captureRetryDelayMs(attempt);
    }
    expect(total).toBeGreaterThan(3 * 24 * 60 * MINUTE);
    expect(total).toBeLessThan(7 * 24 * 60 * MINUTE);
  });
});

describe("nextCaptureRetryState", () => {
  it("schedules the first retry when the ledger does not show the sale yet", () => {
    const next = nextCaptureRetryState({
      result: { kind: "captureMissing" },
      attemptsBefore: 0,
      now,
    });
    expect(next).toEqual({
      status: "pending",
      stage: "capture",
      evidenceId: null,
      attempts: 1,
      nextAttemptAt: new Date(now.getTime() + 10 * MINUTE),
    });
  });

  it("keeps the evidence id while posting waits", () => {
    const next = nextCaptureRetryState({
      result: {
        kind: "postPending",
        evidenceId: "ev-1",
        status: "unmatchedTransaction",
      },
      attemptsBefore: 3,
      now,
    });
    expect(next.status).toBe("pending");
    expect(next.stage).toBe("post");
    expect(next.evidenceId).toBe("ev-1");
  });

  it("closes the row once posted, including an already posted replay", () => {
    for (const status of ["posted", "alreadyPosted", "feeNeedsBill"]) {
      expect(isSettledPostStatus(status)).toBe(true);
      expect(
        nextCaptureRetryState({
          result: { kind: "posted", evidenceId: "ev-1", status },
          attemptsBefore: 5,
          now,
        }),
      ).toEqual({ status: "done", stage: "post", evidenceId: "ev-1" });
    }
    expect(isSettledPostStatus("unmatchedTransaction")).toBe(false);
  });

  it("gives up after the last attempt", () => {
    const next = nextCaptureRetryState({
      result: { kind: "captureMissing" },
      attemptsBefore: MAX_CAPTURE_RETRY_ATTEMPTS - 1,
      now,
    });
    expect(next.status).toBe("abandoned");
  });
});
