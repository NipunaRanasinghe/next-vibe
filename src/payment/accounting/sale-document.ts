/**
 * Dates and documents of provider sales.
 *
 * - The invoice date of a sale recorded from a provider payment is the
 *   payment day in the company's time zone (country profile); a refund's
 *   credit note is dated on the refund day.
 * - Whop sales get our own invoice (and refunds a credit note) like every
 *   other sale. Their journal entry stays the direct clearing booking
 *   (AR_PAYMENT, source = the evidence); the document points at it.
 */

import "server-only";

import { and, eq, sql } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { users } from "next-vibe/identity/user/db";

import type { LedgerTransaction } from "@/chart-of-accounts/shared/ledger-write";
import { nextCompanyInvoiceSequence } from "@/finance/document-number";
import { evaluateInvoiceIssue } from "@/tax/compliance/invoice-issue";
import { getCountryProfile } from "@/tax/compliance/profiles";
import { calendarDay } from "@/tax/ec-sales/model";
import type { CompanyTaxRegimeValue } from "@/tax/regime/enum";

import { paymentInvoiceLines, paymentInvoices, paymentRefunds } from "../db";
import { InvoiceStatus, type PaymentProviderValue } from "../enum";
import { minorToDecimal } from "../money";
import { paymentAccountingEvidence } from "./db";

/** Calendar day (YYYY-MM-DD) of an instant in the company's time zone */
export function companyDocumentDay(at: Date, country: string | null): string {
  return calendarDay(at, getCountryProfile(country).ecSales.timeZone);
}

/** Midnight UTC of a calendar day, the form the legal snapshot reads */
export function documentDayDate(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

/** Our document for a posted evidence row: `accounting:<evidence id>` */
export function accountingDocumentId(evidenceId: string): string {
  return `accounting:${evidenceId}`;
}

/** The sale invoice of an earlier evidence row (refund -> original) */
export async function findSaleDocument(
  tx: LedgerTransaction,
  companyId: string,
  sale: {
    provider: typeof PaymentProviderValue;
    merchantId: string;
    externalId: string;
  },
): Promise<string | null> {
  const [row] = await tx
    .select({ id: paymentInvoices.id })
    .from(paymentInvoices)
    .innerJoin(
      paymentAccountingEvidence,
      sql`${paymentInvoices.providerInvoiceId} = 'accounting:' || ${paymentAccountingEvidence.id}::text`,
    )
    .where(
      and(
        eq(paymentInvoices.companyId, companyId),
        eq(paymentAccountingEvidence.provider, sale.provider),
        eq(paymentAccountingEvidence.merchantId, sale.merchantId),
        eq(paymentAccountingEvidence.sourceKind, "sale"),
        eq(paymentAccountingEvidence.externalId, sale.externalId),
      ),
    )
    .limit(1);
  return row?.id ?? null;
}

export interface ProviderDocumentInput {
  companyId: string;
  country: string | null;
  evidenceId: string;
  /** Provider id of the payment or refund (refunds: payment_refunds key) */
  externalId: string;
  sourceKind: "sale" | "refund";
  /** Platform account that paid (also the document owner) */
  customerUserId: string | null;
  currency: string;
  grossMinor: number;
  netMinor: number;
  taxMinor: number;
  sourceDate: Date;
  journalEntryId: string;
  product: { id: string; name: string };
  regime: typeof CompanyTaxRegimeValue;
  exemptionNotice: string | null;
  /** Refunds: the sale invoice they credit */
  originalInvoiceId: string | null;
  /** True when the buyer is the sole-proprietor company owner (non-revenue self-purchase). */
  internalTestPurchase?: boolean;
  locale: CountryLanguage;
  /**
   * Who issued it: the live payment/refund path, or a backfill (the
   * --redate-invoices runner). Backfilled documents never send the customer
   * receipt / refund mail (stored as metadata.issuedBy).
   */
  issuedBy: ProviderDocumentIssuer;
}

export const ProviderDocumentIssuer = {
  LIVE: "live",
  BACKFILL: "backfill",
} as const;
export type ProviderDocumentIssuer =
  (typeof ProviderDocumentIssuer)[keyof typeof ProviderDocumentIssuer];

/**
 * Issue the invoice (sale) or credit note (refund) of an already booked
 * provider payment, dated on the payment day. The caller holds the company
 * row lock. Idempotent per evidence row; returns the document id, null when
 * the currency is not a document currency.
 */
export async function issueProviderDocument(
  tx: LedgerTransaction,
  input: ProviderDocumentInput,
): Promise<string | null> {
  const providerInvoiceId = accountingDocumentId(input.evidenceId);
  const [existing] = await tx
    .select({ id: paymentInvoices.id })
    .from(paymentInvoices)
    .where(
      and(
        eq(paymentInvoices.companyId, input.companyId),
        eq(paymentInvoices.providerInvoiceId, providerInvoiceId),
      ),
    )
    .limit(1);
  if (existing) {
    return existing.id;
  }
  const currency = paymentInvoices.currency.enumValues.find(
    (value) => value === input.currency,
  );
  if (!currency) {
    return null;
  }
  const sale = input.sourceKind === "sale";
  // The refund itself lives in payment_refunds; the credit note links it.
  const [refund] = sale
    ? []
    : await tx
        .select({ id: paymentRefunds.id })
        .from(paymentRefunds)
        .where(eq(paymentRefunds.providerRefundId, input.externalId))
        .limit(1);
  const [customer] = input.customerUserId
    ? await tx
        .select({
          privateName: users.privateName,
          publicName: users.publicName,
        })
        .from(users)
        .where(eq(users.id, input.customerUserId))
    : [];
  const customerName =
    customer?.privateName?.trim() || customer?.publicName?.trim();
  const day = companyDocumentDay(input.sourceDate, input.country);
  const legal = await evaluateInvoiceIssue(tx, {
    companyId: input.companyId,
    regime: input.regime,
    metadata: {
      customerId: input.customerUserId ?? undefined,
      supplyDate: day,
    },
    issueDate: documentDayDate(day),
    lineRates: [input.netMinor > 0 ? input.taxMinor / input.netMinor : 0],
    locale: input.locale,
  });
  const sequence = await nextCompanyInvoiceSequence(tx, input.companyId);
  const direction = sale ? 1 : -1;
  const [issued] = await tx
    .insert(paymentInvoices)
    .values({
      companyId: input.companyId,
      userId: input.customerUserId,
      providerInvoiceId,
      invoiceNumber: `${sale ? "INV" : "CN"}-${sequence}`,
      invoiceSequenceNumber: sequence,
      invoiceDate: day,
      currency,
      amount: minorToDecimal(input.grossMinor * direction),
      status: InvoiceStatus.PAID,
      paidAt: input.sourceDate,
      journalEntryId: input.journalEntryId,
      metadata: {
        customerId: input.customerUserId,
        customerName,
        accountingEvidenceId: input.evidenceId,
        sourceDate: input.sourceDate.toISOString(),
        issuedBy: input.issuedBy,
        ...(input.internalTestPurchase ? { internalTestPurchase: true } : {}),
        ...(legal.snapshot ? { legal: legal.snapshot } : {}),
        ...(sale && input.exemptionNotice
          ? { taxExemptionNotice: input.exemptionNotice }
          : {}),
        ...(sale
          ? {}
          : {
              originalInvoiceId: input.originalInvoiceId,
              paymentRefundId: refund?.id ?? null,
            }),
      },
    })
    .returning({ id: paymentInvoices.id });
  if (!issued) {
    return null;
  }
  await tx.insert(paymentInvoiceLines).values({
    invoiceId: issued.id,
    productId: input.product.id,
    description: input.product.name,
    quantity: 1,
    unitPrice: (input.netMinor * direction) / 100,
    taxRate: input.netMinor > 0 ? input.taxMinor / input.netMinor : 0,
    taxAmount: (input.taxMinor * direction) / 100,
    lineTotal: (input.grossMinor * direction) / 100,
  });
  return issued.id;
}
