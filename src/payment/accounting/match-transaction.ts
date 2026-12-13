import "server-only";

import { and, eq, or } from "drizzle-orm";
import type { db } from "next-vibe/database";
import { z } from "zod";

import { paymentTransactions } from "../db";
import { PaymentProvider, PaymentStatus } from "../enum";
import { decimalToMinor } from "../money";
import type { AccountingEvidence } from "./evidence";

const testFlag = z.json().optional();
const testPayment = z.object({
  livemode: testFlag,
  testMode: testFlag,
  test: testFlag,
  seed: testFlag,
});

function matchesBooleanFlag(
  value: z.infer<typeof testFlag>,
  expected: boolean,
): boolean {
  if (typeof value === "boolean") {
    return value === expected;
  }
  if (typeof value === "string") {
    return value.toLowerCase() === (expected ? "true" : "false");
  }
  return false;
}

const whopExtraPayment = z.object({ checkoutSessionId: z.string() });

/**
 * A further payment on a Whop checkout link gets its own row keyed by its
 * payment id (see providers/whop/checkout-payment.ts); the link it paid is in
 * metadata.checkoutSessionId. That row is the sale's row, not a mismatch.
 */
function paidOwnRowOfCheckout(
  row: typeof paymentTransactions.$inferSelect,
  checkoutId: string,
  paymentIntentId: string | null | undefined,
): boolean {
  const metadata = whopExtraPayment.safeParse(row.metadata);
  return (
    !!paymentIntentId &&
    row.providerSessionId === paymentIntentId &&
    metadata.success &&
    metadata.data.checkoutSessionId === checkoutId
  );
}

export async function matchAccountingTransaction(
  reader: Pick<typeof db, "select">,
  evidence: AccountingEvidence,
): Promise<typeof paymentTransactions.$inferSelect | undefined> {
  const { checkoutId, invoiceReference, paymentIntentId, provider } = evidence;
  if (!checkoutId && !invoiceReference && !paymentIntentId) {
    return undefined;
  }
  const whop = provider === PaymentProvider.WHOP;
  if (whop && !paymentIntentId) {
    return undefined;
  }
  const rows = await reader
    .select()
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.provider, provider),
        or(
          !whop && checkoutId
            ? eq(paymentTransactions.providerSessionId, checkoutId)
            : undefined,
          !whop && invoiceReference
            ? eq(paymentTransactions.providerInvoiceId, invoiceReference)
            : undefined,
          paymentIntentId
            ? eq(paymentTransactions.providerPaymentIntentId, paymentIntentId)
            : undefined,
        ),
      ),
    )
    .limit(2);
  const [row] = rows;
  if (
    !row ||
    rows.length !== 1 ||
    (row.status !== PaymentStatus.SUCCEEDED &&
      row.status !== PaymentStatus.REFUNDED)
  ) {
    return undefined;
  }

  if (
    evidence.sourceKind === "sale" &&
    !saleRowMatchesEvidence(row, evidence)
  ) {
    return undefined;
  }
  return row;
}

/** Whether a matched row is really the row of this sale (amount, ids, live). */
export function saleRowMatchesEvidence(
  row: typeof paymentTransactions.$inferSelect,
  evidence: AccountingEvidence,
): boolean {
  const { checkoutId, invoiceReference, paymentIntentId, provider } = evidence;
  const whop = provider === PaymentProvider.WHOP;
  const test = testPayment.safeParse(row.metadata);
  const markedTest =
    row.providerSessionId?.startsWith("cs_test_") ||
    (test.success &&
      (matchesBooleanFlag(test.data.livemode, false) ||
        [test.data.testMode, test.data.test, test.data.seed].some((value) =>
          matchesBooleanFlag(value, true),
        )));
  const production =
    evidence.merchantId.startsWith("production:") ||
    evidence.merchantId.startsWith("live:") ||
    provider === PaymentProvider.NOWPAYMENTS;
  if (
    (production && markedTest) ||
    (checkoutId &&
      row.providerSessionId &&
      row.providerSessionId !== checkoutId &&
      !(whop && paidOwnRowOfCheckout(row, checkoutId, paymentIntentId))) ||
    (invoiceReference &&
      row.providerInvoiceId &&
      row.providerInvoiceId !== invoiceReference) ||
    (paymentIntentId &&
      row.providerPaymentIntentId &&
      row.providerPaymentIntentId !== paymentIntentId) ||
    row.currency !== evidence.currency ||
    decimalToMinor(row.amount) !== evidence.grossMinor
  ) {
    return false;
  }
  return true;
}
