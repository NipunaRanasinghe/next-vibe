import { afterEach, expect, it } from "bun:test";
import { eq, or } from "drizzle-orm";
import { chatThreads } from "next-vibe/agent/chat/db";
import { DefaultFolderId } from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { db } from "next-vibe/database";
import { leads } from "next-vibe/identity/lead/db";
import { users } from "next-vibe/identity/user/db";
import { createEndpointLogger } from "next-vibe/logger/server";
import { resolveTestAdminUser } from "next-vibe/tooling/testing/testing-suite/resolve-test-user";
import { sendTestRequest } from "next-vibe/tooling/testing/testing-suite/send-test-request";
import { createTestUser, deleteTestUser } from "next-vibe/tooling/testing/testing-suite/test-users";

import { creditGrantAudit, creditPacks, creditTransactions, creditWallets } from "@/credits/db";
import { deletedAccountReference } from "@/credits/deleted-account-reference";
import { CreditGrantReason, CreditGrantSurface, CreditPackType, CreditTransactionType } from "@/credits/enum";
import history from "@/credits/history/definition";
import { CreditUsageChannel } from "@/credits/usage-channel";
import { paymentRefunds, paymentTransactions } from "@/payment/db";
import { PaymentStatus, RefundStatus } from "@/payment/enum";
import { recordProviderRefund } from "@/payment/refund/record";
import { paymentRiskAppeals } from "@/payment/risk/appeal/db";
import { paymentRiskAssessments } from "@/payment/risk/db";
import { PaymentRiskAction, PaymentRiskLevel } from "@/payment/risk/enum";
import { subscriptions } from "@/subscription/db";
import { CancellationReason, SubscriptionPlan, SubscriptionStatus } from "@/subscription/enum";
import adminUser from "@/users/user/[id]/definition";

import me from "./definition";

const logger = createEndpointLogger(false, defaultLocale);
const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const remove of cleanup.splice(0).reverse()) {
    await remove();
  }
});

for (const byAdmin of [false, true]) {
  it(`pseudonymizes the financial trail through ${byAdmin ? "admin" : "self-service"} deletion`, async () => {
    const email = `erasure-${crypto.randomUUID()}@example.com`;
    const created = await createTestUser(email, "Deletion Test");
    expect(created.success).toBe(true);
    if (!created.success) {
      return;
    }
    const { user } = created.data;
    const userRef = deletedAccountReference(user.id);
    cleanup.push(async () => {
      if ((await db.select({ id: users.id }).from(users).where(eq(users.id, user.id))).length) {
        await deleteTestUser(user.id);
      }
      await db.delete(creditGrantAudit).where(or(eq(creditGrantAudit.targetUserId, user.id), eq(creditGrantAudit.deletedTargetUserRef, userRef)));
      await db.delete(paymentTransactions).where(or(eq(paymentTransactions.userId, user.id), eq(paymentTransactions.deletedUserRef, userRef)));
      await db.delete(subscriptions).where(or(eq(subscriptions.userId, user.id), eq(subscriptions.deletedUserRef, userRef)));
      await db.delete(creditWallets).where(or(eq(creditWallets.userId, user.id), eq(creditWallets.deletedUserRef, userRef)));
      await db.delete(leads).where(eq(leads.id, user.leadId));
    });
    await db.update(leads).set({ email, contactName: "Deletion Test" }).where(eq(leads.id, user.leadId));
    const [thread] = await db.insert(chatThreads).values({
      userId: user.id,
      title: "Deletion fixture",
      rootFolderId: DefaultFolderId.PRIVATE,
    }).returning();
    const [wallet] = await db.insert(creditWallets).values({ userId: user.id, balance: 200, freeCreditsRemaining: 0 }).onConflictDoUpdate({
      target: creditWallets.userId,
      set: { balance: 200 },
    }).returning();
    const [pack] = await db.insert(creditPacks).values({
      walletId: wallet.id,
      originalAmount: 250,
      remaining: 200,
      type: CreditPackType.PERMANENT,
    }).returning();
    const [use] = await db.insert(creditTransactions).values({
      walletId: wallet.id,
      packId: pack.id,
      amount: -50,
      balanceAfter: 200,
      type: CreditTransactionType.USAGE,
      metadata: {
        cost: 50,
        channel: CreditUsageChannel.WEB,
        publicCapUserId: user.id,
        actorLeadId: user.leadId,
      },
    }).returning();
    const [payment] = await db.insert(paymentTransactions).values({
      userId: user.id,
      amount: "12.00",
      currency: "USD",
      status: PaymentStatus.SUCCEEDED,
      metadata: { userId: user.id, email, type: "credit_pack" },
    }).returning();
    await db.insert(paymentRefunds).values({
      userId: user.id,
      transactionId: payment.id,
      providerRefundId: crypto.randomUUID(),
      amount: "2.00",
      currency: "USD",
      status: RefundStatus.SUCCEEDED,
    });
    await db.insert(subscriptions).values({
      userId: user.id,
      planId: SubscriptionPlan.SUBSCRIPTION,
      status: SubscriptionStatus.CANCELED,
      cancellationReason: CancellationReason.TOO_EXPENSIVE,
      cancellationComment: email,
      canceledAt: new Date("2026-01-02T03:04:05.000Z"),
    });
    await db.insert(creditGrantAudit).values({
      targetUserId: user.id,
      transactionId: use.id,
      packId: pack.id,
      amount: 250,
      grantReason: CreditGrantReason.FEEDBACK,
      surface: CreditGrantSurface.WEB,
      platform: "next-api",
    });
    await db.insert(paymentRiskAssessments).values({
      paymentTransactionId: payment.id,
      score: 0,
      level: PaymentRiskLevel.LOW,
      signals: [],
      action: PaymentRiskAction.NONE,
      rulesVersion: 1,
    });
    await db.insert(paymentRiskAppeals).values({
      paymentTransactionId: payment.id,
      userId: user.id,
      message: email,
    });

    const admin = await resolveTestAdminUser();
    const deleted = byAdmin
      ? await sendTestRequest({ endpoint: adminUser.DELETE, user: admin, urlPathParams: { id: user.id }, toolExecutionContext: undefined })
      : await sendTestRequest({ endpoint: me.DELETE, user, toolExecutionContext: undefined });
    expect(deleted).toMatchObject({ success: true });
    expect(await db.select().from(users).where(eq(users.id, user.id))).toHaveLength(0);
    expect(await db.select().from(chatThreads).where(eq(chatThreads.id, thread.id))).toHaveLength(0);
    expect((await db.select().from(leads).where(eq(leads.id, user.leadId)))[0]).toMatchObject({ email: null, contactName: null });
    expect((await db.select().from(creditWallets).where(eq(creditWallets.id, wallet.id)))[0]).toMatchObject({ userId: null, leadId: null, deletedUserRef: userRef });
    expect((await db.select().from(creditPacks).where(eq(creditPacks.id, pack.id)))[0]).toMatchObject({ remaining: 200 });
    expect((await db.select().from(creditTransactions).where(eq(creditTransactions.id, use.id)))[0]).toMatchObject({
      amount: -50,
      packId: pack.id,
      metadata: { cost: 50, channel: CreditUsageChannel.WEB },
    });
    expect((await db.select().from(paymentTransactions).where(eq(paymentTransactions.id, payment.id)))[0]).toMatchObject({
      userId: null,
      deletedUserRef: userRef,
      metadata: { type: "credit_pack" },
    });
    expect((await db.select().from(paymentRefunds).where(eq(paymentRefunds.transactionId, payment.id)))[0]).toMatchObject({ userId: null, deletedUserRef: userRef });
    expect((await db.select().from(subscriptions).where(eq(subscriptions.deletedUserRef, userRef)))[0]).toMatchObject({
      userId: null,
      cancellationReason: CancellationReason.TOO_EXPENSIVE,
      cancellationComment: null,
      canceledAt: new Date("2026-01-02T03:04:05.000Z"),
    });
    expect((await db.select().from(creditGrantAudit).where(eq(creditGrantAudit.deletedTargetUserRef, userRef)))[0]).toMatchObject({ targetUserId: null, packId: pack.id });
    expect(await db.select().from(paymentRiskAssessments).where(eq(paymentRiskAssessments.paymentTransactionId, payment.id))).toHaveLength(1);
    expect((await db.select().from(paymentRiskAppeals).where(eq(paymentRiskAppeals.paymentTransactionId, payment.id)))[0]).toMatchObject({ userId: null, deletedUserRef: userRef, message: "" });

    const laterRefundId = crypto.randomUUID();
    const laterRefund = await recordProviderRefund({
      payment: { transactionId: payment.id, paymentIntentId: null, providerSessionId: null },
      providerRefundId: laterRefundId,
      amountMinor: 100,
      reversedFraction: 0,
      currency: "USD",
      refundedAt: null,
      reason: null,
      issuerAlert: false,
      source: "webhook",
    }, logger);
    expect(laterRefund).toBe("recorded");
    expect((await db.select().from(paymentRefunds).where(eq(paymentRefunds.providerRefundId, laterRefundId)))[0]).toMatchObject({ userId: null, deletedUserRef: userRef });

    const archive = await sendTestRequest({
      endpoint: history.GET,
      user: admin,
      data: { target: user.id, paginationInfo: { page: 1, limit: 50 } },
      toolExecutionContext: undefined,
    });
    expect(archive).toMatchObject({
      success: true,
      data: {
        resolvedTarget: { deletedUserRef: userRef, email: null },
        transactions: expect.arrayContaining([expect.objectContaining({ id: use.id, channel: CreditUsageChannel.WEB })]),
        archivedBilling: { payments: [expect.objectContaining({ id: payment.id })] },
      },
    });
  });
}
