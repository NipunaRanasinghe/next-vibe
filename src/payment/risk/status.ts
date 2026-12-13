import "server-only";

import { and, eq, inArray } from "drizzle-orm";
import { db } from "next-vibe/database";

import { paymentTransactions } from "../db";
import { paymentRiskAssessments } from "./db";
import { PaymentRiskLevel } from "./enum";

/** Payment review is account-scoped, even when the processor later refunds the payment. */
export async function hasElevatedPaymentRisk(userId: string): Promise<boolean> {
  const [risk] = await db
    .select({ id: paymentRiskAssessments.paymentTransactionId })
    .from(paymentTransactions)
    .innerJoin(
      paymentRiskAssessments,
      eq(paymentRiskAssessments.paymentTransactionId, paymentTransactions.id),
    )
    .where(
      and(
        eq(paymentTransactions.userId, userId),
        inArray(paymentRiskAssessments.level, [
          PaymentRiskLevel.HIGH_UNCLEAR,
          PaymentRiskLevel.CLEAR,
        ]),
      ),
    )
    .limit(1);
  return risk !== undefined;
}
