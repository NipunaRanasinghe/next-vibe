import "server-only";

import { desc, eq } from "drizzle-orm";
import { db } from "next-vibe/database";

import { paymentRefunds, paymentTransactions } from "@/payment/db";
import { subscriptions } from "@/subscription/db";

export async function readArchivedBilling(deletedUserRef: string): Promise<{
  payments: Array<{
    id: string;
    provider: typeof paymentTransactions.$inferSelect.provider;
    status: typeof paymentTransactions.$inferSelect.status;
    amount: string;
    currency: string;
    createdAt: Date;
  }>;
  refunds: Array<{
    id: string;
    transactionId: string;
    status: typeof paymentRefunds.$inferSelect.status;
    amount: string;
    currency: string;
    createdAt: Date;
  }>;
  subscriptions: Array<{
    id: string;
    planId: typeof subscriptions.$inferSelect.planId;
    status: typeof subscriptions.$inferSelect.status;
    canceledAt: Date | null;
    endedAt: Date | null;
    cancellationReason: typeof subscriptions.$inferSelect.cancellationReason;
  }>;
}> {
  const [payments, refunds, plans] = await Promise.all([
    db
      .select({
        id: paymentTransactions.id,
        provider: paymentTransactions.provider,
        status: paymentTransactions.status,
        amount: paymentTransactions.amount,
        currency: paymentTransactions.currency,
        createdAt: paymentTransactions.createdAt,
      })
      .from(paymentTransactions)
      .where(eq(paymentTransactions.deletedUserRef, deletedUserRef))
      .orderBy(desc(paymentTransactions.createdAt))
      .limit(25),
    db
      .select({
        id: paymentRefunds.id,
        transactionId: paymentRefunds.transactionId,
        status: paymentRefunds.status,
        amount: paymentRefunds.amount,
        currency: paymentRefunds.currency,
        createdAt: paymentRefunds.createdAt,
      })
      .from(paymentRefunds)
      .where(eq(paymentRefunds.deletedUserRef, deletedUserRef))
      .orderBy(desc(paymentRefunds.createdAt))
      .limit(25),
    db
      .select({
        id: subscriptions.id,
        planId: subscriptions.planId,
        status: subscriptions.status,
        canceledAt: subscriptions.canceledAt,
        endedAt: subscriptions.endedAt,
        cancellationReason: subscriptions.cancellationReason,
      })
      .from(subscriptions)
      .where(eq(subscriptions.deletedUserRef, deletedUserRef))
      .orderBy(desc(subscriptions.createdAt))
      .limit(20),
  ]);
  return { payments, refunds, subscriptions: plans };
}
