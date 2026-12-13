/**
 * Refund / dispute clawback — integration tests against the real DB.
 *
 * A buyer gets a credit pack from a payment; refunds and disputes revoke the
 * credits that payment granted (cumulative, idempotent, never below zero) and
 * reduce the referral earnings it produced by the same share.
 */

import "server-only";

import { mock, spyOn } from "bun:test";
import { and, eq, sql } from "drizzle-orm";
import { ChatModelId } from "next-vibe/agent/ai-stream/models";
import { ApiProvider } from "next-vibe/agent/models/models";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { ErrorResponseTypes, fail } from "next-vibe/core/route/response.schema";
import { db } from "next-vibe/database";
import { createEndpointLogger } from "next-vibe/logger/server";
import {
  createTestUser,
  deleteTestUser,
  type TestUser,
} from "next-vibe/tooling/testing/testing-suite/test-users";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ADMIN_REVOKE_LEDGER_REASON } from "@/credits/admin-revoke/repository";
import { creditPacks, creditTransactions, creditWallets } from "@/credits/db";
import { CreditTransactionType } from "@/credits/enum";
import { scopedTranslation as creditsScopedTranslation } from "@/credits/i18n";
import { CreditRepository } from "@/credits/repository";
import {
  referralCodes,
  referralEarnings,
  userReferrals,
} from "@/referral/db";
import { ReferralEarningStatus } from "@/referral/enum";
import { ReferralRepository } from "@/referral/repository";

import { subscriptions } from "@/subscription/db";
import { SubscriptionPlan } from "@/subscription/enum";
import {
  nowPaymentsInvoiceGrantId,
  subscriptionRenewalSessionKey,
} from "@/subscription/renewal-key";

import { paymentTransactions } from "../db";
import { CheckoutMode, PaymentProvider, PaymentStatus } from "../enum";
import { scopedTranslation as paymentTranslation } from "../i18n";
import { PaymentClawbackRepository } from "./clawback";

const logger = createEndpointLogger(false, defaultLocale);
const creditsT = creditsScopedTranslation.scopedT(defaultLocale).t;
const stamp = Date.now();

let buyer: TestUser;
let referrer: TestUser;

async function walletBalance(userId: string): Promise<number> {
  const [wallet] = await db
    .select({ balance: creditWallets.balance })
    .from(creditWallets)
    .where(eq(creditWallets.userId, userId));
  return wallet?.balance ?? 0;
}

/** A paid credit pack: payment transaction + the 500-credit pack it granted. */
async function buyPack(tag: string): Promise<{
  transactionId: string;
  paymentIntentId: string;
  sessionId: string;
}> {
  const sessionId = `cs_test_clawback_${tag}_${stamp}`;
  const paymentIntentId = `pi_test_clawback_${tag}_${stamp}`;
  const [tx] = await db
    .insert(paymentTransactions)
    .values({
      userId: buyer.user.id,
      providerSessionId: sessionId,
      providerPaymentIntentId: paymentIntentId,
      amount: "5.00",
      currency: "USD",
      status: PaymentStatus.SUCCEEDED,
    })
    .returning({ id: paymentTransactions.id });
  const granted = await CreditRepository.addUserCredits(
    buyer.user.id,
    500,
    "permanent",
    logger,
    creditsT,
    undefined,
    sessionId,
  );
  expect(granted.success).toBe(true);
  return { transactionId: tx.id, paymentIntentId, sessionId };
}

function refundOf(
  paymentIntentId: string,
  reversedFraction: number,
): Parameters<typeof PaymentClawbackRepository.reverseCharge>[0] {
  return {
    kind: "refund",
    paymentIntentId,
    providerSessionId: null,
    customerId: null,
    chargeCreatedAt: new Date(),
    reversedFraction,
    sourceRef: `ch_test_${paymentIntentId}`,
  };
}

describe("PaymentClawbackRepository", () => {
  beforeAll(async () => {
    const b = await createTestUser(`clawback-buyer-${stamp}@example.com`);
    const r = await createTestUser(`clawback-referrer-${stamp}@example.com`);
    expect(b.success && r.success).toBe(true);
    if (!b.success || !r.success) {
      return;
    }
    buyer = b.data;
    referrer = r.data;
    const [code] = await db
      .insert(referralCodes)
      .values({ code: `CLAWBACK${stamp}`, ownerUserId: referrer.user.id })
      .returning({ id: referralCodes.id });
    await db.insert(userReferrals).values({
      referrerUserId: referrer.user.id,
      referredUserId: buyer.user.id,
      referralCodeId: code.id,
    });
  });

  afterAll(async () => {
    await deleteTestUser(buyer.user.id);
    await deleteTestUser(referrer.user.id);
  });

  it("partial refund revokes the refunded share; retries never double-revoke", async () => {
    const { paymentIntentId } = await buyPack("partial");
    const before = await walletBalance(buyer.user.id);

    const half = await PaymentClawbackRepository.reverseCharge(
      refundOf(paymentIntentId, 0.5),
      logger,
    );
    expect(half.success).toBe(true);
    if (!half.success) {
      return;
    }
    expect(half.data.mapped).toBe(true);
    expect(half.data.revokedCredits).toBe(250);
    expect(half.data.unrecoveredCredits).toBe(0);
    expect(await walletBalance(buyer.user.id)).toBe(before - 250);

    // Same webhook delivered again → nothing more revoked
    const replay = await PaymentClawbackRepository.reverseCharge(
      refundOf(paymentIntentId, 0.5),
      logger,
    );
    expect(replay.success && replay.data.revokedCredits).toBe(0);
    expect(await walletBalance(buyer.user.id)).toBe(before - 250);

    // Rest refunded later (cumulative amount_refunded) → the other half
    const full = await PaymentClawbackRepository.reverseCharge(
      refundOf(paymentIntentId, 1),
      logger,
    );
    expect(full.success && full.data.revokedCredits).toBe(250);
    expect(await walletBalance(buyer.user.id)).toBe(before - 500);
  });

  it("marks a fully refunded payment REFUNDED", async () => {
    const { paymentIntentId, transactionId } = await buyPack("status");
    await PaymentClawbackRepository.reverseCharge(
      refundOf(paymentIntentId, 1),
      logger,
    );
    const [tx] = await db
      .select({ status: paymentTransactions.status })
      .from(paymentTransactions)
      .where(eq(paymentTransactions.id, transactionId));
    expect(tx?.status).toBe(PaymentStatus.REFUNDED);
  });

  it("already-spent credits are flagged unrecovered, wallet never negative", async () => {
    const { paymentIntentId, sessionId } = await buyPack("spent");
    // Simulate usage: 400 of the 500 already spent from this pack
    await db
      .update(creditPacks)
      .set({ remaining: 100 })
      .where(sql`${creditPacks.metadata}->>'sessionId' = ${sessionId}`);
    const [wallet] = await db
      .select({ id: creditWallets.id })
      .from(creditWallets)
      .where(eq(creditWallets.userId, buyer.user.id));
    await db
      .update(creditWallets)
      .set({ balance: sql`GREATEST(0, ${creditWallets.balance} - 400)` })
      .where(eq(creditWallets.id, wallet.id));
    const before = await walletBalance(buyer.user.id);

    const error = mock();
    const result = await PaymentClawbackRepository.reverseCharge(
      { ...refundOf(paymentIntentId, 1), kind: "dispute" },
      { ...logger, error },
    );
    expect(error).toHaveBeenCalledWith(
      "Payment reversal left credits unrecovered and needs manual review",
      expect.objectContaining({
        refusalDetail: expect.objectContaining({ recoveryEvidence: "insufficient-pack-balance" }),
      }),
    );
    expect(result.success).toBe(true);
    if (!result.success) {
      return;
    }
    expect(result.data.revokedCredits).toBe(500);
    expect(result.data.recoveredCredits).toBe(100);
    expect(result.data.unrecoveredCredits).toBe(400);
    const after = await walletBalance(buyer.user.id);
    expect(after).toBe(Math.max(0, before - 100));
    expect(after).toBeGreaterThanOrEqual(0);

    const [refundTx] = await db
      .select({ metadata: creditTransactions.metadata })
      .from(creditTransactions)
      .where(
        and(
          eq(creditTransactions.walletId, wallet.id),
          eq(creditTransactions.type, CreditTransactionType.REFUND),
          sql`${creditTransactions.metadata}->>'reason' = 'payment_dispute'`,
        ),
      );
    expect(refundTx?.metadata).toMatchObject({ unrecoveredCredits: 400 });
  });

  it("reports a committed shortfall before a referral failure can hide it on replay", async () => {
    const { paymentIntentId, sessionId } = await buyPack("referral-failure");
    await db
      .update(creditPacks)
      .set({ remaining: 0 })
      .where(sql`${creditPacks.metadata}->>'sessionId' = ${sessionId}`);
    await db
      .update(creditWallets)
      .set({ balance: sql`GREATEST(0, ${creditWallets.balance} - 500)` })
      .where(eq(creditWallets.userId, buyer.user.id));
    const error = mock();
    const referral = spyOn(ReferralRepository, "reverseEarningsForTransaction");
    const { t } = paymentTranslation.scopedT(defaultLocale);
    referral.mockResolvedValueOnce(fail({
      message: t("errors.server.detail", { error: "Fixture referral unavailable" }),
      errorType: ErrorResponseTypes.INTERNAL_ERROR,
    }));
    const reversal = refundOf(paymentIntentId, 1);
    try {
      const failed = await PaymentClawbackRepository.reverseCharge(reversal, { ...logger, error });
      expect(failed.success).toBe(false);
      expect(error).toHaveBeenCalledWith(
        "Payment reversal left credits unrecovered and needs manual review",
        expect.objectContaining({
          unrecoveredCredits: 500,
          refusalDetail: expect.objectContaining({ ledgerReceiptId: expect.any(String) }),
        }),
      );
      const replay = await PaymentClawbackRepository.reverseCharge(reversal, { ...logger, error });
      expect(replay.success && replay.data.revokedCredits).toBe(0);
      expect(error).toHaveBeenCalledTimes(1);
    } finally {
      referral.mockRestore();
    }
  });

  it("subtracts prior admin_revoke recoveries on the payment pack before flagging unrecovered credits", async () => {
    // Full pack already revoked by admin_revoke before webhook arrives: 0 unrecovered, no error.
    const full = await buyPack("admin-revoked-full");
    const [wallet] = await db
      .select({ id: creditWallets.id, freePeriodId: creditWallets.freePeriodId })
      .from(creditWallets)
      .where(eq(creditWallets.userId, buyer.user.id));
    expect(wallet).toBeDefined();
    if (!wallet) {
      return;
    }
    const [fullPack] = await db
      .select({ id: creditPacks.id })
      .from(creditPacks)
      .where(sql`${creditPacks.metadata}->>'sessionId' = ${full.sessionId}`);
    expect(fullPack).toBeDefined();
    if (!fullPack) {
      return;
    }
    await db
      .update(creditPacks)
      .set({ remaining: 0 })
      .where(eq(creditPacks.id, fullPack.id));
    await db
      .update(creditWallets)
      .set({ balance: sql`GREATEST(0, ${creditWallets.balance} - 500)` })
      .where(eq(creditWallets.id, wallet.id));
    await db.insert(creditTransactions).values({
      walletId: wallet.id,
      amount: -500,
      balanceAfter: 0,
      type: CreditTransactionType.REFUND,
      packId: fullPack.id,
      freePeriodId: wallet.freePeriodId,
      metadata: {
        reason: ADMIN_REVOKE_LEDGER_REASON,
        revokedCredits: 500,
        unrecoveredCredits: 0,
      },
    });
    const fullError = mock();
    const fullResult = await PaymentClawbackRepository.reverseCharge(
      refundOf(full.paymentIntentId, 1),
      { ...logger, error: fullError },
    );
    expect(fullResult.success).toBe(true);
    if (fullResult.success) {
      expect(fullResult.data.revokedCredits).toBe(0);
      expect(fullResult.data.recoveredCredits).toBe(0);
      expect(fullResult.data.unrecoveredCredits).toBe(0);
    }
    expect(fullError).not.toHaveBeenCalled();

    // Partial spend (25 credits) + admin_revoke took remaining 475: webhook flags only 25 unrecovered.
    const partial = await buyPack("admin-revoked-partial");
    const [partialPack] = await db
      .select({ id: creditPacks.id })
      .from(creditPacks)
      .where(sql`${creditPacks.metadata}->>'sessionId' = ${partial.sessionId}`);
    expect(partialPack).toBeDefined();
    if (!partialPack) {
      return;
    }
    await db
      .update(creditPacks)
      .set({ remaining: 0 })
      .where(eq(creditPacks.id, partialPack.id));
    await db
      .update(creditWallets)
      .set({ balance: sql`GREATEST(0, ${creditWallets.balance} - 500)` })
      .where(eq(creditWallets.id, wallet.id));
    await db.insert(creditTransactions).values({
      walletId: wallet.id,
      amount: -475,
      balanceAfter: 0,
      type: CreditTransactionType.REFUND,
      packId: partialPack.id,
      freePeriodId: wallet.freePeriodId,
      metadata: {
        reason: ADMIN_REVOKE_LEDGER_REASON,
        revokedCredits: 475,
        unrecoveredCredits: 0,
      },
    });
    const partialError = mock();
    const partialResult = await PaymentClawbackRepository.reverseCharge(
      refundOf(partial.paymentIntentId, 1),
      { ...logger, error: partialError },
    );
    expect(partialResult.success).toBe(true);
    if (partialResult.success) {
      expect(partialResult.data.revokedCredits).toBe(25);
      expect(partialResult.data.recoveredCredits).toBe(0);
      expect(partialResult.data.unrecoveredCredits).toBe(25);
    }
    expect(partialError).toHaveBeenCalledWith(
      "Payment reversal left credits unrecovered and needs manual review",
      expect.objectContaining({
        revokedCredits: 25,
        unrecoveredCredits: 25,
        refusalDetail: expect.objectContaining({
          priorAdminRevokedCredits: 475,
          recoveryEvidence: "insufficient-pack-balance",
        }),
      }),
    );

    // Replay is idempotent and does not re-emit the shortfall.
    const replay = await PaymentClawbackRepository.reverseCharge(
      refundOf(partial.paymentIntentId, 1),
      { ...logger, error: partialError },
    );
    expect(replay.success && replay.data.revokedCredits).toBe(0);
    expect(partialError).toHaveBeenCalledTimes(1);
  });

  it("a won dispute restores what the dispute revoked, once", async () => {
    const { paymentIntentId } = await buyPack("won");
    const before = await walletBalance(buyer.user.id);
    await PaymentClawbackRepository.reverseCharge(
      { ...refundOf(paymentIntentId, 1), kind: "dispute" },
      logger,
    );
    expect(await walletBalance(buyer.user.id)).toBe(before - 500);

    const base = {
      paymentIntentId,
      providerSessionId: null,
      customerId: null,
      chargeCreatedAt: new Date(),
      sourceRef: "dp_test",
    };
    const won = await PaymentClawbackRepository.restoreWonDispute(
      base,
      `dp_test_won_${stamp}`,
      logger,
    );
    expect(won.success && won.data.restoredCredits).toBe(500);
    const again = await PaymentClawbackRepository.restoreWonDispute(
      base,
      `dp_test_won_${stamp}`,
      logger,
    );
    expect(again.success && again.data.restoredCredits).toBe(0);
    expect(await walletBalance(buyer.user.id)).toBe(before);
  });

  it("refund cancels the payment's referral earnings (pending and confirmed)", async () => {
    const { paymentIntentId, transactionId } = await buyPack("referral");
    const applied = await ReferralRepository.applyReferralPayoutOnPayment(
      transactionId,
      buyer.user.id,
      500,
      logger,
      defaultLocale,
      500,
    );
    expect(applied.success).toBe(true);

    const [earning] = await db
      .select()
      .from(referralEarnings)
      .where(eq(referralEarnings.transactionId, transactionId));
    expect(earning?.status).toBe(ReferralEarningStatus.PENDING);
    expect(earning?.baseCredits).toBe(500);
    expect(earning?.baseAmountUsdCents).toBe(500);

    // Confirm it (as the cron would after the hold window) — credits granted
    const confirmed = await ReferralRepository.confirmMaturedEarnings(
      logger,
      creditsT,
      new Date(Date.now() + 31 * 24 * 60 * 60 * 1000),
    );
    expect(confirmed.success).toBe(true);
    const earnedBefore = await CreditRepository.getEarnedCreditsBalance(
      referrer.user.id,
      logger,
      creditsT,
    );
    expect(earnedBefore.success && earnedBefore.data.total).toBeGreaterThanOrEqual(
      earning?.amountCents ?? 0,
    );

    const reversed = await PaymentClawbackRepository.reverseCharge(
      refundOf(paymentIntentId, 1),
      logger,
    );
    expect(reversed.success && reversed.data.referralReversedConfirmed).toBe(1);

    const [after] = await db
      .select({ status: referralEarnings.status })
      .from(referralEarnings)
      .where(eq(referralEarnings.id, earning?.id ?? ""));
    expect(after?.status).toBe(ReferralEarningStatus.CANCELED);
    const earnedAfter = await CreditRepository.getEarnedCreditsBalance(
      referrer.user.id,
      logger,
      creditsT,
    );
    expect(earnedAfter.success && earnedBefore.success).toBe(true);
    if (earnedAfter.success && earnedBefore.success) {
      expect(earnedAfter.data.total).toBe(
        earnedBefore.data.total - (earning?.amountCents ?? 0),
      );
    }
  });

  it("commission is 10% of revenue: an $88 annual plan pays $8.80, not $0.80", async () => {
    const { transactionId } = await buyPack("annual");
    const applied = await ReferralRepository.applyReferralPayoutOnPayment(
      transactionId,
      buyer.user.id,
      8800,
      logger,
      defaultLocale,
      800,
    );
    expect(applied.success).toBe(true);
    const [earning] = await db
      .select()
      .from(referralEarnings)
      .where(eq(referralEarnings.transactionId, transactionId));
    expect(earning?.level).toBe(0);
    expect(earning?.amountCents).toBe(880);
    expect(earning?.baseAmountUsdCents).toBe(8800);
    expect(earning?.baseCredits).toBe(800);
  });

  it("partial refunds reduce referral earnings proportionally, retries never double-reverse", async () => {
    // Pending earning: 10% of $20 = 200, half refunded -> 100 left
    const pending = await buyPack("ref-partial-pending");
    await ReferralRepository.applyReferralPayoutOnPayment(
      pending.transactionId,
      buyer.user.id,
      2000,
      logger,
      defaultLocale,
    );
    const half = await PaymentClawbackRepository.reverseCharge(
      refundOf(pending.paymentIntentId, 0.5),
      logger,
    );
    expect(half.success && half.data.referralCanceledPending).toBe(1);
    const again = await PaymentClawbackRepository.reverseCharge(
      refundOf(pending.paymentIntentId, 0.5),
      logger,
    );
    expect(again.success && again.data.referralCanceledPending).toBe(0);
    const [p] = await db
      .select()
      .from(referralEarnings)
      .where(eq(referralEarnings.transactionId, pending.transactionId));
    expect(p?.status).toBe(ReferralEarningStatus.PENDING);
    expect(p?.amountCents).toBe(100);
    expect(p?.originalAmountCents).toBe(200);

    // Confirmed earning: 10% of $40 = 400, 25% refunded -> 100 clawed back
    const confirmedPay = await buyPack("ref-partial-confirmed");
    await ReferralRepository.applyReferralPayoutOnPayment(
      confirmedPay.transactionId,
      buyer.user.id,
      4000,
      logger,
      defaultLocale,
    );
    const confirmed = await ReferralRepository.confirmMaturedEarnings(
      logger,
      creditsT,
      new Date(Date.now() + 31 * 24 * 60 * 60 * 1000),
    );
    expect(confirmed.success).toBe(true);
    const earnedBefore = await CreditRepository.getEarnedCreditsBalance(
      referrer.user.id,
      logger,
      creditsT,
    );
    const quarter = await PaymentClawbackRepository.reverseCharge(
      refundOf(confirmedPay.paymentIntentId, 0.25),
      logger,
    );
    expect(quarter.success && quarter.data.referralReversedConfirmed).toBe(1);
    const [c] = await db
      .select()
      .from(referralEarnings)
      .where(eq(referralEarnings.transactionId, confirmedPay.transactionId));
    expect(c?.status).toBe(ReferralEarningStatus.CONFIRMED);
    expect(c?.amountCents).toBe(300);
    const earnedAfter = await CreditRepository.getEarnedCreditsBalance(
      referrer.user.id,
      logger,
      creditsT,
    );
    expect(earnedBefore.success && earnedAfter.success).toBe(true);
    if (earnedBefore.success && earnedAfter.success) {
      expect(earnedAfter.data.total).toBe(earnedBefore.data.total - 100);
    }

    // Rest refunded: the earning is canceled and the remaining 300 reversed
    const full = await PaymentClawbackRepository.reverseCharge(
      refundOf(confirmedPay.paymentIntentId, 1),
      logger,
    );
    expect(full.success && full.data.referralReversedConfirmed).toBe(1);
    const [cAfter] = await db
      .select()
      .from(referralEarnings)
      .where(eq(referralEarnings.transactionId, confirmedPay.transactionId));
    expect(cAfter?.status).toBe(ReferralEarningStatus.CANCELED);
    expect(cAfter?.amountCents).toBe(0);
    expect(cAfter?.originalAmountCents).toBe(400);
  });

  it("an unmappable charge is reported unmapped, not guessed", async () => {
    const result = await PaymentClawbackRepository.reverseCharge(
      refundOf(`pi_test_unknown_${stamp}`, 1),
      logger,
    );
    expect(result.success && result.data.mapped).toBe(false);
  });
});

/**
 * Whop subscriptions: the first payment is stored under its checkout id
 * (`ch_...`) and the refund arrives with the Whop payment id, while the
 * credits are keyed by the membership period (`renewal_mem_<id>_<end>`).
 */
describe("PaymentClawbackRepository - Whop subscription payments", () => {
  let subscriber: TestUser;
  const periodEnd = Date.now() + 30 * 24 * 60 * 60 * 1000;

  async function grantPeriod(
    membershipId: string,
    endMs: number,
    paidInvoiceId?: string,
  ): Promise<string> {
    const sessionId = subscriptionRenewalSessionKey(membershipId, endMs);
    const granted = await CreditRepository.addUserCredits(
      subscriber.user.id,
      800,
      "subscription",
      logger,
      creditsT,
      new Date(endMs),
      sessionId,
      paidInvoiceId,
    );
    expect(granted.success).toBe(true);
    return sessionId;
  }

  async function packRemaining(sessionId: string): Promise<number> {
    const [pack] = await db
      .select({ remaining: creditPacks.remaining })
      .from(creditPacks)
      .where(sql`${creditPacks.metadata}->>'sessionId' = ${sessionId}`);
    return pack?.remaining ?? -1;
  }

  /** The first-payment row exactly as the Whop checkout flow stores it. */
  async function firstPayment(
    tag: string,
    membershipId: string | null,
  ): Promise<string> {
    const paymentId = `pay_test_whop_${tag}_${stamp}`;
    await db.insert(paymentTransactions).values({
      userId: subscriber.user.id,
      provider: PaymentProvider.WHOP,
      mode: CheckoutMode.SUBSCRIPTION,
      providerSessionId: `ch_test_whop_${tag}_${stamp}`,
      providerPaymentIntentId: paymentId,
      amount: "8.00",
      currency: "USD",
      status: PaymentStatus.SUCCEEDED,
      metadata: membershipId
        ? { type: "subscription", subscriptionId: membershipId }
        : { type: "subscription" },
    });
    return paymentId;
  }

  beforeAll(async () => {
    const created = await createTestUser(
      `clawback-whop-${stamp}@example.com`,
    );
    expect(created.success).toBe(true);
    if (created.success) {
      subscriber = created.data;
    }
  });

  afterAll(async () => {
    await deleteTestUser(subscriber.user.id);
  });

  it("first payment revokes its membership period grant, never another membership's", async () => {
    const membershipId = `mem_test_first_${stamp}`;
    const own = await grantPeriod(membershipId, periodEnd);
    const other = await grantPeriod(`mem_test_other_${stamp}`, periodEnd);
    const paymentId = await firstPayment("first", membershipId);
    const before = await walletBalance(subscriber.user.id);

    const result = await PaymentClawbackRepository.reverseCharge(
      refundOf(paymentId, 1),
      logger,
    );
    expect(result.success).toBe(true);
    if (!result.success) {
      return;
    }
    expect(result.data.mapped).toBe(true);
    expect(result.data.revokedCredits).toBe(800);
    expect(result.data.recoveredCredits).toBe(800);
    expect(await packRemaining(own)).toBe(0);
    expect(await packRemaining(other)).toBe(800);
    expect(await walletBalance(subscriber.user.id)).toBe(before - 800);

    const replay = await PaymentClawbackRepository.reverseCharge(
      refundOf(paymentId, 1),
      logger,
    );
    expect(replay.success && replay.data.revokedCredits).toBe(0);
  });

  it("legacy first payment (no membership stored) resolves through the owner's Whop subscription", async () => {
    const membershipId = `mem_test_legacy_${stamp}`;
    await db.insert(subscriptions).values({
      userId: subscriber.user.id,
      planId: SubscriptionPlan.SUBSCRIPTION,
      provider: PaymentProvider.WHOP,
      providerSubscriptionId: membershipId,
    });
    const own = await grantPeriod(membershipId, periodEnd);
    const paymentId = await firstPayment("legacy", null);

    const result = await PaymentClawbackRepository.reverseCharge(
      refundOf(paymentId, 0.5),
      logger,
    );
    expect(result.success && result.data.revokedCredits).toBe(400);
    expect(await packRemaining(own)).toBe(400);
  });

  it("renewal revokes the grant its payment paid for, even when the period key drifted", async () => {
    const membershipId = `mem_test_renewal_${stamp}`;
    const paymentId = `pay_test_whop_renewal_${stamp}`;
    // Granted for the membership's period end; recorded with the payment's
    // own period estimate, so the session keys differ.
    const own = await grantPeriod(membershipId, periodEnd, paymentId);
    await db.insert(paymentTransactions).values({
      userId: subscriber.user.id,
      provider: PaymentProvider.WHOP,
      mode: CheckoutMode.SUBSCRIPTION,
      providerInvoiceId: paymentId,
      providerPaymentIntentId: paymentId,
      providerSessionId: subscriptionRenewalSessionKey(
        membershipId,
        periodEnd + 60_000,
      ),
      amount: "8.00",
      currency: "USD",
      status: PaymentStatus.SUCCEEDED,
      metadata: {
        type: "subscription_renewal",
        subscriptionId: membershipId,
        invoiceId: paymentId,
      },
    });

    const result = await PaymentClawbackRepository.reverseCharge(
      refundOf(paymentId, 1),
      logger,
    );
    expect(result.success && result.data.revokedCredits).toBe(800);
    expect(await packRemaining(own)).toBe(0);
  });

  it("first payment that granted nothing never takes a renewal's credits", async () => {
    const membershipId = `mem_test_switch_${stamp}`;
    const renewalPaymentId = `pay_test_whop_switch_renewal_${stamp}`;
    const renewalKey = await grantPeriod(
      membershipId,
      periodEnd,
      renewalPaymentId,
    );
    await db.insert(paymentTransactions).values({
      userId: subscriber.user.id,
      provider: PaymentProvider.WHOP,
      mode: CheckoutMode.SUBSCRIPTION,
      providerInvoiceId: renewalPaymentId,
      providerPaymentIntentId: renewalPaymentId,
      providerSessionId: renewalKey,
      amount: "8.00",
      currency: "USD",
      status: PaymentStatus.SUCCEEDED,
      metadata: { type: "subscription_renewal", subscriptionId: membershipId },
    });
    const paymentId = await firstPayment("switch", membershipId);

    const result = await PaymentClawbackRepository.reverseCharge(
      refundOf(paymentId, 1),
      logger,
    );
    expect(result.success && result.data.mapped).toBe(true);
    expect(result.success && result.data.revokedCredits).toBe(0);
    expect(await packRemaining(renewalKey)).toBe(800);
  });
});

describe("PaymentClawbackRepository - NOWPayments and Whop packs", () => {
  let payer: TestUser;
  const periodEnd = Date.now() + 30 * 24 * 60 * 60 * 1000;

  async function packRemaining(sessionId: string): Promise<number> {
    const [pack] = await db
      .select({ remaining: creditPacks.remaining })
      .from(creditPacks)
      .where(sql`${creditPacks.metadata}->>'sessionId' = ${sessionId}`);
    return pack?.remaining ?? -1;
  }

  async function payment(
    provider: (typeof paymentTransactions.$inferInsert)["provider"],
    mode: (typeof paymentTransactions.$inferInsert)["mode"],
    sessionId: string,
    paymentRef: string | null,
  ): Promise<void> {
    await db.insert(paymentTransactions).values({
      userId: payer.user.id,
      provider,
      mode,
      providerSessionId: sessionId,
      providerPaymentIntentId: paymentRef,
      amount: "8.00",
      currency: "USD",
      status: PaymentStatus.SUCCEEDED,
    });
  }

  function byInvoice(
    invoiceId: string,
    fraction: number,
  ): Parameters<typeof PaymentClawbackRepository.reverseCharge>[0] {
    return { ...refundOf("unused", fraction), paymentIntentId: null, providerSessionId: invoiceId };
  }

  beforeAll(async () => {
    const created = await createTestUser(`clawback-now-${stamp}@example.com`);
    expect(created.success).toBe(true);
    if (created.success) {
      payer = created.data;
    }
  });

  afterAll(async () => {
    await deleteTestUser(payer.user.id);
  });

  it("NOWPayments plan payment (mode payment, no invoice column) revokes its period grant, partial then full, idempotent", async () => {
    const invoiceId = `now${stamp}1`;
    const key = subscriptionRenewalSessionKey(invoiceId, periodEnd);
    const granted = await CreditRepository.addUserCredits(
      payer.user.id,
      800,
      "subscription",
      logger,
      creditsT,
      new Date(periodEnd),
      key,
    );
    expect(granted.success).toBe(true);
    await payment(PaymentProvider.NOWPAYMENTS, CheckoutMode.PAYMENT, invoiceId, null);

    const half = await PaymentClawbackRepository.reverseCharge(byInvoice(invoiceId, 0.5), logger);
    expect(half.success && half.data.revokedCredits).toBe(400);
    expect(await packRemaining(key)).toBe(400);
    const replay = await PaymentClawbackRepository.reverseCharge(byInvoice(invoiceId, 0.5), logger);
    expect(replay.success && replay.data.revokedCredits).toBe(0);
    const rest = await PaymentClawbackRepository.reverseCharge(byInvoice(invoiceId, 1), logger);
    expect(rest.success && rest.data.revokedCredits).toBe(400);
    expect(await packRemaining(key)).toBe(0);
  });

  it("NOWPayments plan payment resolves the nowpayments-<invoice> receipt", async () => {
    const invoiceId = `now${stamp}2`;
    const key = subscriptionRenewalSessionKey(invoiceId, periodEnd);
    const granted = await CreditRepository.addUserCredits(
      payer.user.id,
      800,
      "subscription",
      logger,
      creditsT,
      new Date(periodEnd),
      key,
      nowPaymentsInvoiceGrantId(invoiceId),
    );
    expect(granted.success).toBe(true);
    await payment(PaymentProvider.NOWPAYMENTS, CheckoutMode.PAYMENT, invoiceId, null);
    const result = await PaymentClawbackRepository.reverseCharge(byInvoice(invoiceId, 1), logger);
    expect(result.success && result.data.revokedCredits).toBe(800);
    expect(await packRemaining(key)).toBe(0);
  });

  it("NOWPayments pack and Whop pack revoke their pack by session id", async () => {
    for (const [provider, sessionId, ref] of [
      [PaymentProvider.NOWPAYMENTS, `now${stamp}pack`, null],
      [PaymentProvider.WHOP, `ch_test_pack_${stamp}`, `pay_test_pack_${stamp}`],
    ] as const) {
      const granted = await CreditRepository.addUserCredits(
        payer.user.id,
        500,
        "permanent",
        logger,
        creditsT,
        undefined,
        sessionId,
      );
      expect(granted.success).toBe(true);
      await payment(provider, CheckoutMode.PAYMENT, sessionId, ref);
      const result = await PaymentClawbackRepository.reverseCharge(
        ref ? refundOf(ref, 1) : byInvoice(sessionId, 1),
        logger,
      );
      expect(result.success && result.data.revokedCredits).toBe(500);
      expect(await packRemaining(sessionId)).toBe(0);
    }
  });

  it("settles a Whop refund while usage debits are running without charging empty packs", async () => {
    const created = await createTestUser(`clawback-whop-race-${stamp}@example.com`);
    expect(created.success).toBe(true);
    if (!created.success) {
      return;
    }
    const { user } = created.data;
    const providerCost = {
      upstreamCostUsd: 0.01023452,
      fallbackCostUsd: 0,
      upstreamProvider: "offline-fixture",
      billingBasis: "upstream_cost",
    } satisfies Parameters<typeof CreditRepository.deductCreditsForModelUsage>[6];
    const asset = async (label: string, credits: number) => {
      const sessionId = `whop_clawback_${stamp}_${label}`;
      const paymentId = `whop_payment_${stamp}_${label}`;
      await db.insert(paymentTransactions).values({
        userId: user.id,
        provider: PaymentProvider.WHOP,
        mode: CheckoutMode.PAYMENT,
        providerSessionId: sessionId,
        providerPaymentIntentId: paymentId,
        amount: "8.00",
        currency: "USD",
        status: PaymentStatus.SUCCEEDED,
      });
      const result = await CreditRepository.addUserCredits(
        user.id, credits, "permanent", logger, creditsT, undefined, sessionId,
      );
      expect(result.success).toBe(true);
      return { paymentId, sessionId };
    };
    const usage = (amount: number) =>
      CreditRepository.deductCreditsForModelUsage(
        user,
        amount,
        ChatModelId.GLM_5_3_FLASH_UNCENSORED,
        logger,
        creditsT,
        defaultLocale,
        providerCost,
        ApiProvider.NANO_GPT,
      );
    try {
      const primary = await asset("partly-spent", 800);
      const initialBalance = await CreditRepository.getBalance(user, logger, creditsT, defaultLocale);
      expect(initialBalance.success).toBe(true);
      if (!initialBalance.success) {
        return;
      }
      const consumed = 153.123456;
      const firstDebit = await usage(initialBalance.data.free + consumed);
      expect(firstDebit.success).toBe(true);
      expect(await packRemaining(primary.sessionId)).toBeCloseTo(800 - consumed, 6);

      const empty = await asset("already-refunded", 2);
      const earlierRefund = await PaymentClawbackRepository.reverseCharge(
        refundOf(empty.paymentId, 1),
        logger,
      );
      expect(earlierRefund.success && earlierRefund.data.recoveredCredits).toBe(2);
      const [refund, debits] = await Promise.all([
        PaymentClawbackRepository.reverseCharge(refundOf(primary.paymentId, 1), logger),
        Promise.all(Array.from({ length: 4 }, () => usage(1.7))),
      ]);
      expect(refund.success).toBe(true);
      for (const result of debits) {
        expect(result.success).toBe(true);
      }
      expect(await usage(1.7)).toMatchObject({
        success: true,
        data: { deducted: 0, partialDeduction: true },
      });
      expect(await packRemaining(primary.sessionId)).toBe(0);
      expect(await packRemaining(empty.sessionId)).toBe(0);
      expect(await walletBalance(user.id)).toBe(0);

      if (refund.success) {
        const [wallet] = await db.select({ id: creditWallets.id }).from(creditWallets)
          .where(eq(creditWallets.userId, user.id));
        expect(wallet).toBeDefined();
        if (wallet) {
          const rows = await db.select().from(creditTransactions)
            .where(and(eq(creditTransactions.walletId, wallet.id),
              eq(creditTransactions.type, CreditTransactionType.USAGE)));
          expect(rows.every((row) => row.amount < 0)).toBe(true);
          const paidUsed = -rows.reduce((total, row) => total + row.amount, 0);
          expect(paidUsed).toBeCloseTo(refund.data.unrecoveredCredits, 6);
        }
        expect(refund.data.recoveredCredits + refund.data.unrecoveredCredits).toBeCloseTo(800, 6);
      }
    } finally {
      await deleteTestUser(user.id);
    }
  });

  it("already-spent NOWPayments plan credits are flagged unrecovered", async () => {
    const invoiceId = `now${stamp}3`;
    const key = subscriptionRenewalSessionKey(invoiceId, periodEnd);
    await CreditRepository.addUserCredits(payer.user.id, 800, "subscription", logger, creditsT, new Date(periodEnd), key);
    await db
      .update(creditPacks)
      .set({ remaining: 300 })
      .where(sql`${creditPacks.metadata}->>'sessionId' = ${key}`);
    await payment(PaymentProvider.NOWPAYMENTS, CheckoutMode.PAYMENT, invoiceId, null);
    const result = await PaymentClawbackRepository.reverseCharge(byInvoice(invoiceId, 1), logger);
    expect(result.success && result.data.revokedCredits).toBe(800);
    expect(result.success && result.data.recoveredCredits).toBe(300);
    expect(result.success && result.data.unrecoveredCredits).toBe(500);
  });
});
