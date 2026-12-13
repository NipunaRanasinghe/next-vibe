/**
 * Accounting capture retry rows (real DB): a delivery whose capture cannot
 * finish is stored once, a redelivery keeps its schedule instead of adding a
 * second row, and a later successful capture closes it.
 */

import { and, eq, inArray } from "drizzle-orm";
import { db } from "next-vibe/database";
import { pgliteReady } from "next-vibe/database/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { paymentWebhooks } from "../../db";
import { PaymentProvider } from "../../enum";
import type { WebhookEvent } from "../../providers/types";
import * as whopConfig from "../../providers/whop/config";
import { deferWhopSaleLedgerCapture } from "../capture";
import { paymentAccountingCaptureRetries } from "./db";
import { PaymentAccountingCaptureRepository } from "./repository";

const MINUTE = 60_000;
const table = paymentAccountingCaptureRetries;

describe("payment accounting capture retry rows", () => {
  const eventIds: string[] = [];

  function event(): WebhookEvent {
    const id = `whop_payment_test_${crypto.randomUUID()}`;
    eventIds.push(id);
    return {
      id,
      type: "checkout.session.completed",
      data: { id: `pay_${crypto.randomUUID()}`, payment_status: "paid" },
    };
  }

  async function rows(eventId: string): Promise<
    (typeof table.$inferSelect)[]
  > {
    return db
      .select()
      .from(table)
      .where(
        and(
          eq(table.provider, PaymentProvider.WHOP),
          eq(table.providerEventId, eventId),
        ),
      );
  }

  beforeAll(async () => {
    await pgliteReady;
  });

  afterAll(async () => {
    if (eventIds.length > 0) {
      await db.delete(table).where(inArray(table.providerEventId, eventIds));
      await db
        .delete(paymentWebhooks)
        .where(inArray(paymentWebhooks.providerEventId, eventIds));
    }
  });

  it("schedules corroboration only after delivery and preserves retry progress", async () => {
    const delivery = event();
    const credentials = vi.spyOn(whopConfig, "getWhopCredentials").mockReturnValue({
      environment: "sandbox",
      baseUrl: "https://whop.example.test/api/v1",
      accountId: "biz_fixture",
      apiKey: undefined,
      webhookSecret: undefined,
    });
    const now = new Date("2026-12-10T11:46:00.000Z");
    const money = (amount: string) => ({ amount, currency: "usd", decimals: 2 });
    const payment = {
      id: "pay_fixture",
      status: "paid",
      billing_reason: "one_time",
      variant_id: "plan_fixture",
      currency: "usd",
      paid_at: now.toISOString(),
      total: money("6.00"),
      subtotal: money("6.00"),
      tax_amount: null,
    };
    const body = (accountId: string, proceeds: string) =>
      JSON.stringify({
        id: "msg_fixture",
        type: "payment.succeeded",
        account_id: accountId,
        data: { ...payment, amount_after_fees: money(proceeds) },
      });
    const needsLedger = body("biz_fixture", "5.51");
    try {
      await db.insert(paymentWebhooks).values({
        providerEventId: delivery.id,
        eventType: delivery.type,
        processed: false,
        data: needsLedger,
      });
      expect(await deferWhopSaleLedgerCapture(needsLedger, delivery, now)).toBe(true);
      expect(await rows(delivery.id)).toEqual([]);
      await db.update(paymentWebhooks)
        .set({ processed: true })
        .where(eq(paymentWebhooks.providerEventId, delivery.id));

      expect(await deferWhopSaleLedgerCapture(body("biz_fixture", "6.00"), delivery, now)).toBe(false);
      expect(await deferWhopSaleLedgerCapture(body("biz_other", "5.51"), delivery, now)).toBe(false);
      expect(await rows(delivery.id)).toEqual([]);
      expect(await deferWhopSaleLedgerCapture(needsLedger, delivery, now)).toBe(true);
      expect((await rows(delivery.id))[0]).toMatchObject({
        stage: "capture",
        status: "pending",
        attempts: 0,
        lastOutcome: "scheduledLedgerCapture",
        nextAttemptAt: new Date(now.getTime() + 10 * MINUTE),
      });

      const evidenceId = crypto.randomUUID();
      await db.update(table)
        .set({ stage: "post", evidenceId, attempts: 1, lastOutcome: "missingMapping" })
        .where(eq(table.providerEventId, delivery.id));
      expect(await deferWhopSaleLedgerCapture(needsLedger, delivery, new Date())).toBe(true);
      expect(await rows(delivery.id)).toHaveLength(1);
      expect((await rows(delivery.id))[0]).toMatchObject({
        stage: "post",
        evidenceId,
        attempts: 1,
        lastOutcome: "missingMapping",
        nextAttemptAt: new Date(now.getTime() + 10 * MINUTE),
      });
    } finally {
      credentials.mockRestore();
    }
  });

  it.each(["refund.created", "refund.updated"])(
    "queues signed Whop %s for ledger corroboration after processing",
    async (rawType) => {
      const delivery: WebhookEvent = { ...event(), type: "charge.refunded" };
      const credentials = vi.spyOn(whopConfig, "getWhopCredentials").mockReturnValue({
        environment: "sandbox",
        baseUrl: "https://whop.example.test/api/v1",
        accountId: "biz_fixture",
        apiKey: undefined,
        webhookSecret: undefined,
      });
      const now = new Date("2026-12-10T11:46:00.000Z");
      const body = (accountId: string) => JSON.stringify({
        id: "msg_fixture",
        type: rawType,
        company_id: accountId,
        data: {
          id: "rf_fixture",
          status: "succeeded",
          payment_id: "pay_fixture",
          amount: { amount: "6.00", currency: "eur", decimals: 2 },
          created_at: now.toISOString(),
        },
      });
      try {
        const signedRefund = body("biz_fixture");
        await db.insert(paymentWebhooks).values({
          providerEventId: delivery.id,
          eventType: delivery.type,
          processed: false,
          data: signedRefund,
        });
        expect(await deferWhopSaleLedgerCapture(signedRefund, delivery, now)).toBe(true);
        expect(await rows(delivery.id)).toEqual([]);
        await db.update(paymentWebhooks)
          .set({ processed: true })
          .where(eq(paymentWebhooks.providerEventId, delivery.id));
        expect(await deferWhopSaleLedgerCapture(body("biz_other"), delivery, now)).toBe(false);
        expect(await deferWhopSaleLedgerCapture(signedRefund, delivery, now)).toBe(true);
        expect(await deferWhopSaleLedgerCapture(signedRefund, delivery, new Date())).toBe(true);
        expect(await rows(delivery.id)).toMatchObject([{
          eventType: "charge.refunded",
          stage: "capture",
          status: "pending",
          attempts: 0,
          lastOutcome: "scheduledLedgerCapture",
          nextAttemptAt: new Date(now.getTime() + 10 * MINUTE),
        }]);
      } finally {
        credentials.mockRestore();
      }
    },
  );

  it("stores a missing capture once and keeps its schedule on redelivery", async () => {
    const delivery = event();
    const first = new Date("2026-12-10T11:46:00.000Z");
    await PaymentAccountingCaptureRepository.recordDelivery(
      PaymentProvider.WHOP,
      delivery,
      { kind: "captureMissing" },
      first,
    );
    await PaymentAccountingCaptureRepository.recordDelivery(
      PaymentProvider.WHOP,
      delivery,
      { kind: "captureMissing" },
      new Date(first.getTime() + 3 * MINUTE),
    );
    const stored = await rows(delivery.id);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.status).toBe("pending");
    expect(stored[0]?.stage).toBe("capture");
    expect(stored[0]?.attempts).toBe(1);
    expect(stored[0]?.nextAttemptAt.getTime()).toBe(
      first.getTime() + 10 * MINUTE,
    );
    expect(stored[0]?.eventData.id).toBe(delivery.data.id);
  });

  it("moves to the posting stage, then closes once posted", async () => {
    const delivery = event();
    const now = new Date("2026-12-10T12:00:00.000Z");
    await PaymentAccountingCaptureRepository.recordDelivery(
      PaymentProvider.WHOP,
      delivery,
      { kind: "captureMissing" },
      now,
    );
    const evidenceId = crypto.randomUUID();
    await PaymentAccountingCaptureRepository.recordDelivery(
      PaymentProvider.WHOP,
      delivery,
      { kind: "postPending", evidenceId, status: "unmatchedTransaction" },
      now,
    );
    expect((await rows(delivery.id))[0]).toMatchObject({
      status: "pending",
      stage: "post",
      evidenceId,
      lastOutcome: "unmatchedTransaction",
      attempts: 1,
    });
    await PaymentAccountingCaptureRepository.recordDelivery(
      PaymentProvider.WHOP,
      delivery,
      { kind: "posted", evidenceId, status: "alreadyPosted" },
      now,
    );
    expect((await rows(delivery.id))[0]).toMatchObject({
      status: "done",
      lastOutcome: "alreadyPosted",
    });
  });

  it("stores nothing for a delivery that posted at once or books no money", async () => {
    const posted = event();
    await PaymentAccountingCaptureRepository.recordDelivery(
      PaymentProvider.WHOP,
      posted,
      { kind: "posted", evidenceId: crypto.randomUUID(), status: "posted" },
      new Date(),
    );
    const ignored = event();
    await PaymentAccountingCaptureRepository.recordDelivery(
      PaymentProvider.WHOP,
      ignored,
      { kind: "notApplicable" },
      new Date(),
    );
    expect(await rows(posted.id)).toHaveLength(0);
    expect(await rows(ignored.id)).toHaveLength(0);
  });
});
