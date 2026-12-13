import "server-only";

import { and, desc, eq, exists, inArray, sql } from "drizzle-orm";
import { db } from "next-vibe/database";
import { users } from "next-vibe/identity/user/db";

import { paymentTransactions } from "../db";
import { paymentRiskAssessments } from "./db";
import { PaymentRiskLevel } from "./enum";
import { paymentRiskIdCheckEvents } from "./id-check/db";

export interface PaymentRiskRequirement {
  elevated: boolean;
  manualRequiredAt: Date | null;
}

/** Read both sources in one snapshot before reusing a cached unlock. */
export async function loadPaymentRiskRequirement(
  userId: string,
  reader: Pick<typeof db, "select"> = db,
): Promise<PaymentRiskRequirement> {
  const latestManual = reader
    .select({
      threshold: sql<
        number | null
      >`case when ${paymentRiskIdCheckEvents.required}
      then (extract(epoch from ${paymentRiskIdCheckEvents.createdAt}) * 1000)::float8 end`,
    })
    .from(paymentRiskIdCheckEvents)
    .where(eq(paymentRiskIdCheckEvents.userId, users.id))
    .orderBy(
      desc(paymentRiskIdCheckEvents.createdAt),
      desc(paymentRiskIdCheckEvents.id),
    )
    .limit(1);
  const elevatedPayment = reader
    .select({ id: paymentRiskAssessments.paymentTransactionId })
    .from(paymentTransactions)
    .innerJoin(
      paymentRiskAssessments,
      eq(paymentRiskAssessments.paymentTransactionId, paymentTransactions.id),
    )
    .where(
      and(
        eq(paymentTransactions.userId, users.id),
        inArray(paymentRiskAssessments.level, [
          PaymentRiskLevel.HIGH_UNCLEAR,
          PaymentRiskLevel.CLEAR,
        ]),
      ),
    );
  const [row] = await reader
    .select({
      manualMs: sql<number | null>`(${latestManual})`,
      scored: exists(elevatedPayment),
    })
    .from(users)
    .where(eq(users.id, userId));
  const manualRequiredAt =
    typeof row?.manualMs === "number" ? new Date(row.manualMs) : null;
  return {
    elevated: manualRequiredAt !== null || row?.scored === true,
    manualRequiredAt,
  };
}
