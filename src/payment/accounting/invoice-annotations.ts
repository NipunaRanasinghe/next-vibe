/**
 * Backfill for sales records the accounting posted before they carried
 * their legal data (INV-1..67 on the first company):
 *
 * - legal snapshot: issue date = supply date (Leistungsdatum) = the payment
 *   day (paid_at; see finance/document-number.ts);
 *   issuer, notes and checks come from the company's country profile;
 * - Stripe subscription payments get the `providerIssued` marker with
 *   Stripe's invoice number (see provider-document.ts): the record keeps its
 *   INV number but is never delivered as a second invoice.
 *
 * Never changes numbers, amounts or dates of a record. Idempotent: a record
 * that already has a field is left alone. Preview first (runner mode
 * `--annotate-invoices`).
 */

import "server-only";

import { and, eq, gte, isNotNull, lt, sql } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { db } from "next-vibe/database";
import { z } from "zod";

import { evaluateInvoiceIssue } from "@/tax/compliance/invoice-issue";
import { readLegalSnapshot } from "@/tax/compliance/legal-snapshot";
import { getCompanyTaxRegime } from "@/tax/regime/policy";

import { paymentInvoiceLines, paymentInvoices } from "../db";
import { InvoiceStatus, PaymentProvider } from "../enum";
import { paymentAccountingEvidence } from "./db";
import {
  type ProviderIssued,
  providerIssuesInvoice,
  readProviderIssued,
  stripeInvoiceNumbers,
} from "./provider-document";

type Reader = Pick<typeof db, "select">;
type Writer = Pick<typeof db, "select" | "update">;

export interface InvoiceAnnotation {
  invoiceId: string;
  invoiceNumber: string | null;
  issueDay: string;
  supplyDay: string;
  addSnapshot: boolean;
  providerIssued: ProviderIssued | null;
}

const recordMetadata = z.record(z.string(), z.json());

const day = (date: Date): string => date.toISOString().slice(0, 10);

/** Read-only: accounting sales records of the window that lack legal data */
export async function planInvoiceAnnotations(
  reader: Reader,
  companyId: string,
  from: Date,
  until: Date,
): Promise<InvoiceAnnotation[]> {
  const rows = await reader
    .select({
      id: paymentInvoices.id,
      invoiceNumber: paymentInvoices.invoiceNumber,
      metadata: paymentInvoices.metadata,
      createdAt: paymentInvoices.createdAt,
      paidAt: paymentInvoices.paidAt,
      provider: paymentAccountingEvidence.provider,
      sourceKind: paymentAccountingEvidence.sourceKind,
      invoiceReference: paymentAccountingEvidence.invoiceReference,
    })
    .from(paymentInvoices)
    .innerJoin(
      paymentAccountingEvidence,
      sql`${paymentAccountingEvidence.id}::text = ${paymentInvoices.metadata} ->> 'accountingEvidenceId'`,
    )
    .where(
      and(
        eq(paymentInvoices.companyId, companyId),
        eq(paymentInvoices.status, InvoiceStatus.PAID),
        isNotNull(paymentInvoices.paidAt),
        gte(paymentInvoices.paidAt, from),
        lt(paymentInvoices.paidAt, until),
      ),
    )
    .orderBy(paymentInvoices.paidAt, paymentInvoices.id);
  const numbers = await stripeInvoiceNumbers(
    reader,
    rows.flatMap((row) =>
      providerIssuesInvoice(row) && row.invoiceReference
        ? [row.invoiceReference]
        : [],
    ),
  );
  const plan: InvoiceAnnotation[] = [];
  for (const row of rows) {
    if (!row.paidAt) {
      continue;
    }
    const addSnapshot = readLegalSnapshot(row.metadata) === null;
    const providerIssued =
      providerIssuesInvoice(row) &&
      row.invoiceReference &&
      !readProviderIssued(row.metadata)
        ? {
            provider: PaymentProvider.STRIPE,
            providerInvoiceId: row.invoiceReference,
            providerInvoiceNumber: numbers.get(row.invoiceReference) ?? null,
          }
        : null;
    if (!addSnapshot && !providerIssued) {
      continue;
    }
    plan.push({
      invoiceId: row.id,
      invoiceNumber: row.invoiceNumber,
      issueDay: day(row.paidAt),
      supplyDay: day(row.paidAt),
      addSnapshot,
      providerIssued,
    });
  }
  return plan;
}

/** Apply a plan; returns how many records changed */
export async function applyInvoiceAnnotations(
  writer: Writer,
  companyId: string,
  plan: readonly InvoiceAnnotation[],
  locale: CountryLanguage,
): Promise<number> {
  let changed = 0;
  for (const entry of plan) {
    const [record] = await writer
      .select({
        metadata: paymentInvoices.metadata,
        createdAt: paymentInvoices.createdAt,
        paidAt: paymentInvoices.paidAt,
      })
      .from(paymentInvoices)
      .where(
        and(
          eq(paymentInvoices.id, entry.invoiceId),
          eq(paymentInvoices.companyId, companyId),
        ),
      )
      .limit(1);
    if (!record?.paidAt) {
      continue;
    }
    const current = recordMetadata.safeParse(record.metadata ?? {});
    const metadata = current.success ? current.data : {};
    const addSnapshot =
      entry.addSnapshot && readLegalSnapshot(record.metadata) === null;
    const addIssued =
      entry.providerIssued !== null && !readProviderIssued(record.metadata);
    if (!addSnapshot && !addIssued) {
      continue;
    }
    let legal = null;
    if (addSnapshot) {
      const lines = await writer
        .select({ taxRate: paymentInvoiceLines.taxRate })
        .from(paymentInvoiceLines)
        .where(eq(paymentInvoiceLines.invoiceId, entry.invoiceId));
      const regime = await getCompanyTaxRegime(
        writer,
        companyId,
        record.paidAt,
      );
      const customerId = z
        .string()
        .optional()
        .catch(undefined)
        .parse(metadata["customerId"]);
      const issued = await evaluateInvoiceIssue(writer, {
        companyId,
        regime: regime.code,
        metadata: { customerId, supplyDate: day(record.paidAt) },
        issueDate: record.paidAt,
        lineRates: lines.map((line) => line.taxRate),
        locale,
      });
      legal = issued.snapshot;
    }
    if (!legal && !addIssued) {
      continue;
    }
    await writer
      .update(paymentInvoices)
      .set({
        metadata: {
          ...metadata,
          ...(legal ? { legal } : {}),
          ...(addIssued && entry.providerIssued
            ? { providerIssued: entry.providerIssued }
            : {}),
        },
      })
      .where(eq(paymentInvoices.id, entry.invoiceId));
    changed++;
  }
  return changed;
}
