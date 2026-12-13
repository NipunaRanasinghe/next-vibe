/**
 * One-time cleanup (owner decision 2026-12-11): every provider payment has
 * exactly one invoice dated on the payment day, and the numbers of our own
 * range follow those dates.
 *
 * - Whop sales/refunds that were booked without a document get an invoice /
 *   credit note (sale-document.ts), dated on the payment / refund day.
 * - Records of Stripe subscription payments (Stripe issued the invoice)
 *   carry Stripe's number and leave our range.
 * - Our range (INV-/CN-, shared counter) is renumbered 1..n in invoice-date
 *   order; the invoice date and the legal snapshot's issue + supply date
 *   become the payment day in the company's time zone.
 *
 * Refuses (blocked) when any numbered document was delivered, is not a paid
 * provider record, or lies outside the window: those numbers must not move.
 * Journal entries are untouched (they are dated on the payment and do not
 * carry the number). Preview first (runner mode `--redate-invoices`).
 */

import "server-only";

import { and, asc, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { db } from "next-vibe/database";
import { z } from "zod";

import {
  type LedgerTransaction,
  lockLedgerCompany,
} from "@/chart-of-accounts/shared/ledger-write";
import { companies } from "@/companies/db";
import { catalogProducts } from "@/products/db";
import { getCompanyTaxRegime } from "@/tax/regime/policy";

import {
  documentEmailDeliveries,
  paymentInvoices,
  paymentTransactions,
} from "../db";
import { InvoiceStatus, PaymentProvider } from "../enum";
import {
  paymentAccountingEvidence,
  paymentAccountingOffers,
  paymentAccountingPostings,
} from "./db";
import { readProviderIssued } from "./provider-document";
import {
  companyDocumentDay,
  findSaleDocument,
  issueProviderDocument,
  ProviderDocumentIssuer,
} from "./sale-document";

type Reader = Pick<typeof db, "select">;

export interface RedateNewDocument {
  evidenceId: string;
  externalId: string;
  sourceKind: "sale" | "refund";
  merchantId: string;
  originalExternalId: string | null;
  customerUserId: string | null;
  currency: string;
  grossMinor: number;
  netMinor: number;
  taxMinor: number;
  sourceDate: string;
  journalEntryId: string;
  productId: string;
  productName: string;
}

export interface RedateDocument {
  /** Existing invoice id, or `evidence:<id>` for a document still to issue */
  key: string;
  kind: "sale" | "refund" | "providerIssued";
  oldNumber: string | null;
  newNumber: string;
  newSequence: number | null;
  oldDate: string | null;
  newDate: string;
  paidAt: string;
}

export interface RedatePlan {
  companyId: string;
  newDocuments: RedateNewDocument[];
  documents: RedateDocument[];
  blocked: { invoiceId: string; number: string | null; reason: string }[];
}

const evidenceKey = (evidenceId: string): string => `evidence:${evidenceId}`;

const metadataRecord = z.record(z.string(), z.json());

/** Records of a provider payment carry their accounting evidence */
const recordEvidence = z.object({ accountingEvidenceId: z.uuid() });

/** Read-only plan; `from`/`until` bound the Whop postings that need a document */
export async function planInvoiceRedate(
  reader: Reader,
  companyId: string,
  from: Date,
  until: Date,
): Promise<RedatePlan | null> {
  const [company] = await reader
    .select({ country: companies.country })
    .from(companies)
    .where(eq(companies.id, companyId));
  if (!company) {
    return null;
  }
  const day = (at: Date): string => companyDocumentDay(at, company.country);

  const numbered = await reader
    .select({
      id: paymentInvoices.id,
      invoiceNumber: paymentInvoices.invoiceNumber,
      invoiceSequenceNumber: paymentInvoices.invoiceSequenceNumber,
      invoiceDate: paymentInvoices.invoiceDate,
      amount: paymentInvoices.amount,
      status: paymentInvoices.status,
      paidAt: paymentInvoices.paidAt,
      invoicePdf: paymentInvoices.invoicePdf,
      invoiceUrl: paymentInvoices.invoiceUrl,
      metadata: paymentInvoices.metadata,
    })
    .from(paymentInvoices)
    .where(
      and(
        eq(paymentInvoices.companyId, companyId),
        isNotNull(paymentInvoices.invoiceNumber),
      ),
    );
  const delivered = new Set(
    numbered.length === 0
      ? []
      : (
          await reader
            .select({ id: documentEmailDeliveries.documentId })
            .from(documentEmailDeliveries)
            .where(
              inArray(
                documentEmailDeliveries.documentId,
                numbered.map((row) => row.id),
              ),
            )
        ).map((row) => row.id),
  );

  const blocked: RedatePlan["blocked"] = [];
  const documents: RedateDocument[] = [];
  const own: (RedateDocument & { order: string })[] = [];
  for (const row of numbered) {
    const reason = delivered.has(row.id)
      ? "delivered"
      : row.invoicePdf || row.invoiceUrl
        ? "hasDocumentLink"
        : row.status !== InvoiceStatus.PAID || !row.paidAt
          ? "notPaidRecord"
          : !recordEvidence.safeParse(row.metadata).success
            ? "notProviderRecord"
            : row.paidAt < from || row.paidAt >= until
              ? "outsideWindow"
              : null;
    if (reason || !row.paidAt) {
      blocked.push({
        invoiceId: row.id,
        number: row.invoiceNumber,
        reason: reason ?? "notPaidRecord",
      });
      continue;
    }
    const newDate = day(row.paidAt);
    const issued = readProviderIssued(row.metadata);
    if (issued) {
      if (!issued.providerInvoiceNumber) {
        blocked.push({
          invoiceId: row.id,
          number: row.invoiceNumber,
          reason: "providerNumberMissing",
        });
        continue;
      }
      documents.push({
        key: row.id,
        kind: "providerIssued",
        oldNumber: row.invoiceNumber,
        newNumber: issued.providerInvoiceNumber,
        newSequence: null,
        oldDate: row.invoiceDate,
        newDate,
        paidAt: row.paidAt.toISOString(),
      });
      continue;
    }
    const kind = Number(row.amount) < 0 ? "refund" : "sale";
    own.push({
      key: row.id,
      kind,
      oldNumber: row.invoiceNumber,
      newNumber: "",
      newSequence: null,
      oldDate: row.invoiceDate,
      newDate,
      paidAt: row.paidAt.toISOString(),
      order: `${newDate}|${row.paidAt.toISOString()}|${kind === "sale" ? 0 : 1}|${row.id}`,
    });
  }

  // Whop postings of the window without their document
  const whopRows = await reader
    .select({
      evidenceId: paymentAccountingEvidence.id,
      externalId: paymentAccountingPostings.externalId,
      sourceKind: paymentAccountingPostings.sourceKind,
      merchantId: paymentAccountingPostings.merchantId,
      transactionId: paymentAccountingPostings.transactionId,
      customerUserId: paymentTransactions.userId,
      currency: paymentAccountingPostings.currency,
      grossMinor: paymentAccountingPostings.grossMinor,
      netMinor: paymentAccountingPostings.netMinor,
      taxMinor: paymentAccountingPostings.taxMinor,
      sourceDate: paymentAccountingPostings.sourceDate,
      journalEntryId: paymentAccountingPostings.journalEntryId,
      productId: catalogProducts.id,
      productName: catalogProducts.name,
      documentId: paymentInvoices.id,
    })
    .from(paymentAccountingPostings)
    .innerJoin(
      paymentAccountingEvidence,
      and(
        eq(
          paymentAccountingEvidence.provider,
          paymentAccountingPostings.provider,
        ),
        eq(
          paymentAccountingEvidence.merchantId,
          paymentAccountingPostings.merchantId,
        ),
        eq(
          paymentAccountingEvidence.sourceKind,
          paymentAccountingPostings.sourceKind,
        ),
        eq(
          paymentAccountingEvidence.externalId,
          paymentAccountingPostings.externalId,
        ),
      ),
    )
    .innerJoin(
      paymentAccountingOffers,
      eq(paymentAccountingOffers.id, paymentAccountingPostings.mappingId),
    )
    .innerJoin(
      catalogProducts,
      eq(catalogProducts.id, paymentAccountingOffers.productId),
    )
    .leftJoin(
      paymentTransactions,
      eq(paymentTransactions.id, paymentAccountingPostings.transactionId),
    )
    .leftJoin(
      paymentInvoices,
      and(
        eq(paymentInvoices.companyId, companyId),
        sql`${paymentInvoices.providerInvoiceId} = 'accounting:' || ${paymentAccountingEvidence.id}::text`,
      ),
    )
    .where(
      and(
        eq(paymentAccountingPostings.companyId, companyId),
        eq(paymentAccountingPostings.provider, PaymentProvider.WHOP),
        inArray(paymentAccountingPostings.sourceKind, ["sale", "refund"]),
        gte(paymentAccountingPostings.sourceDate, from),
        lt(paymentAccountingPostings.sourceDate, until),
      ),
    )
    .orderBy(
      asc(paymentAccountingPostings.sourceDate),
      asc(paymentAccountingEvidence.id),
    );
  const missing = whopRows.filter((row) => row.documentId === null);
  const refundTransactions = missing.flatMap((row) =>
    row.sourceKind === "refund" && row.transactionId ? [row.transactionId] : [],
  );
  const originals = new Map(
    refundTransactions.length === 0
      ? []
      : (
          await reader
            .select({
              transactionId: paymentAccountingPostings.transactionId,
              externalId: paymentAccountingPostings.externalId,
            })
            .from(paymentAccountingPostings)
            .where(
              and(
                eq(paymentAccountingPostings.companyId, companyId),
                eq(paymentAccountingPostings.sourceKind, "sale"),
                inArray(
                  paymentAccountingPostings.transactionId,
                  refundTransactions,
                ),
              ),
            )
        ).map((row) => [row.transactionId, row.externalId]),
  );
  const newDocuments: RedateNewDocument[] = [];
  for (const row of missing) {
    const sourceKind = row.sourceKind === "sale" ? "sale" : "refund";
    const originalExternalId =
      sourceKind === "refund" && row.transactionId
        ? (originals.get(row.transactionId) ?? null)
        : null;
    newDocuments.push({
      evidenceId: row.evidenceId,
      externalId: row.externalId,
      sourceKind,
      merchantId: row.merchantId,
      originalExternalId,
      customerUserId: row.customerUserId,
      currency: row.currency,
      grossMinor: row.grossMinor,
      netMinor: row.netMinor,
      taxMinor: row.taxMinor,
      sourceDate: row.sourceDate.toISOString(),
      journalEntryId: row.journalEntryId,
      productId: row.productId,
      productName: row.productName,
    });
    const newDate = day(row.sourceDate);
    own.push({
      key: evidenceKey(row.evidenceId),
      kind: sourceKind,
      oldNumber: null,
      newNumber: "",
      newSequence: null,
      oldDate: null,
      newDate,
      paidAt: row.sourceDate.toISOString(),
      order: `${newDate}|${row.sourceDate.toISOString()}|${sourceKind === "sale" ? 0 : 1}|${row.evidenceId}`,
    });
  }

  own.sort((a, b) => a.order.localeCompare(b.order));
  own.forEach((entry, index) => {
    documents.push({
      key: entry.key,
      kind: entry.kind,
      oldNumber: entry.oldNumber,
      oldDate: entry.oldDate,
      newDate: entry.newDate,
      paidAt: entry.paidAt,
      newSequence: index + 1,
      newNumber: `${entry.kind === "refund" ? "CN" : "INV"}-${index + 1}`,
    });
  });
  documents.sort((a, b) =>
    `${a.newDate}|${a.paidAt}|${a.key}`.localeCompare(
      `${b.newDate}|${b.paidAt}|${b.key}`,
    ),
  );
  return { companyId, newDocuments, documents, blocked };
}

/**
 * Apply a reviewed plan inside the caller's transaction. Returns what
 * changed; rolls nothing back itself (the caller compares with the plan).
 */
export async function applyInvoiceRedate(
  tx: LedgerTransaction,
  plan: RedatePlan,
  locale: CountryLanguage,
): Promise<{ issued: number; renumbered: number; redated: number }> {
  const company = await lockLedgerCompany(tx, plan.companyId);
  if (!company || plan.blocked.length > 0) {
    return { issued: 0, renumbered: 0, redated: 0 };
  }
  const ids = new Map<string, string>();
  let issued = 0;
  // Sales first so a refund finds its sale invoice
  const ordered = [...plan.newDocuments].toSorted(
    (a, b) =>
      (a.sourceKind === "sale" ? 0 : 1) - (b.sourceKind === "sale" ? 0 : 1) ||
      a.sourceDate.localeCompare(b.sourceDate),
  );
  for (const doc of ordered) {
    const sourceDate = new Date(doc.sourceDate);
    const regime = await getCompanyTaxRegime(tx, plan.companyId, sourceDate);
    const id = await issueProviderDocument(tx, {
      companyId: plan.companyId,
      country: company.country,
      evidenceId: doc.evidenceId,
      externalId: doc.externalId,
      sourceKind: doc.sourceKind,
      customerUserId: doc.customerUserId,
      currency: doc.currency,
      grossMinor: doc.grossMinor,
      netMinor: doc.netMinor,
      taxMinor: doc.taxMinor,
      sourceDate,
      journalEntryId: doc.journalEntryId,
      product: { id: doc.productId, name: doc.productName },
      regime: regime.code,
      exemptionNotice: regime.exempt && regime.notice ? regime.notice : null,
      originalInvoiceId: doc.originalExternalId
        ? await findSaleDocument(tx, plan.companyId, {
            provider: PaymentProvider.WHOP,
            merchantId: doc.merchantId,
            externalId: doc.originalExternalId,
          })
        : null,
      locale,
      issuedBy: ProviderDocumentIssuer.BACKFILL,
    });
    if (!id) {
      continue;
    }
    ids.set(evidenceKey(doc.evidenceId), id);
    issued++;
  }
  // Free the counter first so no two rows ever share a sequence midway.
  const keys = plan.documents.map((doc) => ids.get(doc.key) ?? doc.key);
  await tx
    .update(paymentInvoices)
    .set({ invoiceSequenceNumber: null })
    .where(
      and(
        eq(paymentInvoices.companyId, plan.companyId),
        inArray(paymentInvoices.id, keys),
      ),
    );
  let renumbered = 0;
  let redated = 0;
  const changedAt = new Date();
  for (const doc of plan.documents) {
    const id = ids.get(doc.key) ?? doc.key;
    const [row] = await tx
      .select({
        invoiceNumber: paymentInvoices.invoiceNumber,
        invoiceDate: paymentInvoices.invoiceDate,
        metadata: paymentInvoices.metadata,
      })
      .from(paymentInvoices)
      .where(
        and(
          eq(paymentInvoices.id, id),
          eq(paymentInvoices.companyId, plan.companyId),
        ),
      )
      .limit(1);
    if (!row) {
      continue;
    }
    const parsed = metadataRecord.safeParse(row.metadata ?? {});
    const metadata = parsed.success ? parsed.data : {};
    const legal = metadataRecord.safeParse(metadata["legal"]);
    const numberChanged =
      doc.oldNumber !== null && row.invoiceNumber !== doc.newNumber;
    await tx
      .update(paymentInvoices)
      .set({
        invoiceNumber: doc.newNumber,
        invoiceSequenceNumber: doc.newSequence,
        invoiceDate: doc.newDate,
        metadata: {
          ...metadata,
          ...(legal.success
            ? {
                legal: {
                  ...legal.data,
                  issueDate: doc.newDate,
                  supplyDate: doc.newDate,
                },
              }
            : {}),
          ...(numberChanged
            ? {
                previousInvoiceNumber: row.invoiceNumber,
                renumberedAt: changedAt.toISOString(),
              }
            : {}),
        },
        updatedAt: changedAt,
      })
      .where(eq(paymentInvoices.id, id));
    if (row.invoiceNumber !== doc.newNumber) {
      renumbered++;
    }
    if (row.invoiceDate !== doc.newDate) {
      redated++;
    }
  }
  return { issued, renumbered, redated };
}
