/**
 * One resolver per attachment record type: does the record exist in the
 * company, what is its human label (number or name) and is it accounting
 * evidence whose files must be kept.
 */

import "server-only";

import { and, eq, inArray, ne, type SQL, sql } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import type { db } from "next-vibe/database";

import { journalEntries } from "@/chart-of-accounts/db";
import { JournalEntryStatus } from "@/chart-of-accounts/enum";
import { contactPartners } from "@/contacts/db";
import { expenseReports } from "@/expenses/db";
import { RECEIPT_EVIDENCE_STATUSES } from "@/expenses/shared/access";
import { bankStatementLines } from "@/finance/bank/db";
import { paymentBills, paymentEstimates, paymentInvoices } from "@/payment/db";
import { BillStatus, InvoiceStatus } from "@/payment/enum";
import { vendorCreditNotes } from "@/payment/vendor-credit/db";
import { VendorCreditStatus } from "@/payment/vendor-credit/enum";
import { catalogProducts } from "@/products/db";
import { purchaseOrders } from "@/purchasing/db";
import { salesOrders } from "@/sales/db";

import { AttachmentRecordType, type AttachmentRecordTypeDB } from "../enum";

export type AttachmentRecordTypeKey = (typeof AttachmentRecordTypeDB)[number];

type Client = Pick<typeof db, "select">;

export interface RecordSummary {
  /** Number or name shown for the record. */
  label: string;
  /** True when files on this record are retained accounting evidence. */
  evidence: boolean;
}

export interface RecordResolver {
  /** True when the record exists and belongs to the company. */
  exists: (
    client: Client,
    companyId: string,
    recordId: string,
  ) => Promise<boolean>;
  /**
   * Row-lock the record (inside a transaction) so its evidence state cannot
   * change between the check and a write that depends on it.
   */
  lock: (client: Client, companyId: string, recordId: string) => Promise<void>;
  /** Label and evidence flag per record id, for the ids that exist in the company. */
  describe: (
    client: Client,
    companyId: string,
    recordIds: string[],
  ) => Promise<Map<string, RecordSummary>>;
}

function resolver({
  table,
  id,
  companyId,
  label,
  evidence,
}: {
  table: PgTable;
  id: PgColumn;
  companyId: PgColumn;
  label: SQL<string>;
  /** Evidence condition on the record row; `true` = always, `false` = never. */
  evidence: SQL | boolean;
}): RecordResolver {
  const evidenceSql =
    typeof evidence === "boolean"
      ? sql<boolean>`${sql.raw(evidence ? "true" : "false")}`
      : sql<boolean>`coalesce((${evidence}), false)`;
  return {
    exists: async (client, company, recordId) => {
      const [row] = await client
        .select({ found: sql<number>`1` })
        .from(table)
        .where(and(eq(id, recordId), eq(companyId, company)))
        .limit(1);
      return Boolean(row);
    },
    lock: async (client, company, recordId) => {
      await client
        .select({ found: sql<number>`1` })
        .from(table)
        .where(and(eq(id, recordId), eq(companyId, company)))
        .for("update");
    },
    describe: async (client, company, recordIds) => {
      if (!recordIds.length) {
        return new Map();
      }
      const rows = await client
        .select({ id: sql<string>`${id}`, label, evidence: evidenceSql })
        .from(table)
        .where(and(eq(companyId, company), inArray(id, recordIds)));
      return new Map(
        rows.map((row) => [
          row.id,
          { label: row.label ?? "", evidence: row.evidence },
        ]),
      );
    },
  };
}

/** Exhaustive: adding a record type without a resolver fails the type check. */
export const recordResolvers: Record<AttachmentRecordTypeKey, RecordResolver> =
  {
    [AttachmentRecordType.INVOICE]: resolver({
      table: paymentInvoices,
      id: paymentInvoices.id,
      companyId: paymentInvoices.companyId,
      label: sql<string>`coalesce(${paymentInvoices.invoiceNumber}, '')`,
      evidence: ne(paymentInvoices.status, InvoiceStatus.DRAFT),
    }),
    [AttachmentRecordType.ESTIMATE]: resolver({
      table: paymentEstimates,
      id: paymentEstimates.id,
      companyId: paymentEstimates.companyId,
      label: sql<string>`${paymentEstimates.estimateNumber}`,
      evidence: false,
    }),
    [AttachmentRecordType.BILL]: resolver({
      table: paymentBills,
      id: paymentBills.id,
      companyId: paymentBills.companyId,
      label: sql<string>`concat_ws(' ', ${paymentBills.billNumber}, ${paymentBills.supplierName})`,
      evidence: inArray(paymentBills.status, [
        BillStatus.APPROVED,
        BillStatus.PAID,
      ]),
    }),
    [AttachmentRecordType.SALES_ORDER]: resolver({
      table: salesOrders,
      id: salesOrders.id,
      companyId: salesOrders.companyId,
      label: sql<string>`${salesOrders.orderNumber}`,
      evidence: false,
    }),
    [AttachmentRecordType.PURCHASE_ORDER]: resolver({
      table: purchaseOrders,
      id: purchaseOrders.id,
      companyId: purchaseOrders.companyId,
      label: sql<string>`${purchaseOrders.poNumber}`,
      evidence: false,
    }),
    [AttachmentRecordType.JOURNAL_ENTRY]: resolver({
      table: journalEntries,
      id: journalEntries.id,
      companyId: journalEntries.companyId,
      label: sql<string>`${journalEntries.entryNumber}`,
      // A draft entry can still change or be deleted: not evidence yet.
      evidence: ne(journalEntries.status, JournalEntryStatus.DRAFT),
    }),
    [AttachmentRecordType.PRODUCT]: resolver({
      table: catalogProducts,
      id: catalogProducts.id,
      companyId: catalogProducts.companyId,
      label: sql<string>`concat_ws(' ', ${catalogProducts.sku}, ${catalogProducts.name})`,
      evidence: false,
    }),
    [AttachmentRecordType.CONTACT]: resolver({
      table: contactPartners,
      id: contactPartners.id,
      companyId: contactPartners.companyId,
      label: sql<string>`${contactPartners.name}`,
      evidence: false,
    }),
    [AttachmentRecordType.BANK_STATEMENT_LINE]: resolver({
      table: bankStatementLines,
      id: bankStatementLines.id,
      companyId: bankStatementLines.companyId,
      label: sql<string>`concat_ws(' ', ${bankStatementLines.bookedDate}::text, coalesce(${bankStatementLines.counterparty}, ${bankStatementLines.description}))`,
      evidence: true,
    }),
    [AttachmentRecordType.EXPENSE_REPORT]: resolver({
      table: expenseReports,
      id: expenseReports.id,
      companyId: expenseReports.companyId,
      label: sql<string>`concat_ws(' ', ${expenseReports.reportNumber}, ${expenseReports.title})`,
      // Submitted receipts back the approval and the posting: kept from then on.
      evidence: inArray(expenseReports.status, [...RECEIPT_EVIDENCE_STATUSES]),
    }),
    [AttachmentRecordType.VENDOR_CREDIT]: resolver({
      table: vendorCreditNotes,
      id: vendorCreditNotes.id,
      companyId: vendorCreditNotes.companyId,
      label: sql<string>`concat_ws(' ', ${vendorCreditNotes.creditNoteNumber}, ${vendorCreditNotes.supplierName})`,
      // Posted (and later voided) notes reached the ledger: kept.
      evidence: ne(vendorCreditNotes.status, VendorCreditStatus.DRAFT),
    }),
  };
