import "server-only";

import {
  and,
  eq,
  exists,
  isNull,
  notExists,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "next-vibe/database";

import {
  paymentAccountingEvidence,
  paymentAccountingPostings,
} from "../../accounting/db";
import { paymentInvoices, paymentRefunds, paymentTransactions } from "../../db";
import { type PaymentProviderValue, RefundStatus } from "../../enum";
import { protectiveRefundMemberships, protectiveRefundPayments } from "./db";

/** A predicate for the invoice UPDATE that claims the customer notice. */
export function canClaimProviderDocumentNotice(
  evidenceId: string,
  provider: typeof PaymentProviderValue,
): SQL {
  const evidence = paymentAccountingEvidence;
  const posting = paymentAccountingPostings;
  const refund = alias(posting, "refund_notice_posting");
  const blockedCase = db
    .select({ id: protectiveRefundPayments.paymentId })
    .from(protectiveRefundPayments)
    .where(eq(protectiveRefundPayments.paymentId, paymentTransactions.id));
  const moneyReturned = db
    .select({ id: paymentRefunds.id })
    .from(paymentRefunds)
    .where(
      and(
        eq(paymentRefunds.transactionId, paymentTransactions.id),
        eq(paymentRefunds.status, RefundStatus.SUCCEEDED),
      ),
    );
  const postedRefund = db
    .select({ id: refund.id })
    .from(refund)
    .where(
      and(
        eq(refund.transactionId, paymentTransactions.id),
        eq(refund.provider, posting.provider),
        eq(refund.merchantId, posting.merchantId),
        eq(refund.sourceKind, "refund"),
      ),
    );
  return exists(
    db
      .select({ id: posting.id })
      .from(evidence)
      .innerJoin(
        posting,
        and(
          eq(posting.provider, evidence.provider),
          eq(posting.merchantId, evidence.merchantId),
          eq(posting.sourceKind, evidence.sourceKind),
          eq(posting.externalId, evidence.externalId),
        ),
      )
      .innerJoin(
        paymentTransactions,
        and(
          eq(paymentTransactions.id, posting.transactionId),
          eq(paymentTransactions.provider, evidence.provider),
        ),
      )
      .where(
        and(
          eq(evidence.id, evidenceId),
          eq(evidence.provider, provider),
          eq(posting.companyId, paymentInvoices.companyId),
          eq(paymentTransactions.userId, paymentInvoices.userId),
          or(
            isNull(posting.invoiceId),
            eq(posting.invoiceId, paymentInvoices.id),
          ),
          notExists(blockedCase),
          or(
            eq(posting.sourceKind, "refund"),
            and(
              eq(posting.sourceKind, "sale"),
              notExists(moneyReturned),
              notExists(postedRefund),
            ),
          ),
        ),
      ),
  );
}

export async function suppressProtectiveMembershipNotice(subscription: {
  id: string;
  userId: string;
  provider: typeof PaymentProviderValue;
  providerSubscriptionId: string | null;
  currentPeriodStart: Date | null;
}): Promise<boolean> {
  const key = subscription.providerSubscriptionId
    ? eq(
        protectiveRefundMemberships.providerSubscriptionId,
        subscription.providerSubscriptionId,
      )
    : subscription.currentPeriodStart
      ? and(
          isNull(protectiveRefundMemberships.providerSubscriptionId),
          eq(protectiveRefundMemberships.localSubscriptionId, subscription.id),
          eq(
            protectiveRefundMemberships.currentPeriodStart,
            subscription.currentPeriodStart,
          ),
        )
      : sql`false`;
  const [marker] = await db
    .select({ id: protectiveRefundMemberships.id })
    .from(protectiveRefundMemberships)
    .where(
      and(
        eq(protectiveRefundMemberships.userId, subscription.userId),
        eq(protectiveRefundMemberships.provider, subscription.provider),
        key,
      ),
    )
    .limit(1);
  return marker !== undefined;
}
