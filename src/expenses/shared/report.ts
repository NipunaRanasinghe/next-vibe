/**
 * Expense report data: line tax, totals, numbering and the full record the
 * get endpoint and every action return.
 */

import "server-only";

import { and, asc, count, eq, isNull, sql } from "drizzle-orm";

import { accountNodes, journalEntries } from "@/chart-of-accounts/db";
import { accountingDimensions } from "@/chart-of-accounts/dimensions/db";
import type { LedgerTransaction } from "@/chart-of-accounts/shared/ledger-write";
import { recordAttachments } from "@/documents/db";
import { AttachmentRecordType } from "@/documents/enum";
import { type HrEmployee, hrEmployees } from "@/hr/db";

import {
  type ExpenseLine,
  expenseLines,
  type ExpenseReport,
  expenseReports,
} from "../db";
import { ExpensePaidBy } from "../enum";
import type { ExpensesReader, ReportRights } from "./access";
import { RECEIPT_REQUIRED_ABOVE } from "./definition-shared";

export type ExpensesTransaction = LedgerTransaction;

/** Cents of a decimal amount (numeric column or number). */
export function toCents(value: number | string | null): number {
  return Math.round(Number(value ?? 0) * 100);
}

export function fromCents(cents: number): number {
  return cents / 100;
}

/**
 * VAT contained in a gross receipt amount: gross × rate / (100 + rate),
 * rounded to cents. `ratePercent` is 19 for 19 %.
 */
export function lineTaxCents(grossCents: number, ratePercent: number): number {
  if (ratePercent <= 0) {
    return 0;
  }
  return Math.round((grossCents * ratePercent) / (100 + ratePercent));
}

export interface ReportTotals {
  totalCents: number;
  taxCents: number;
  reimbursableCents: number;
  companyPaidCents: number;
}

export function sumLines(
  lines: readonly Pick<ExpenseLine, "amount" | "taxAmount" | "paidBy">[],
): ReportTotals {
  let totalCents = 0;
  let taxCents = 0;
  let reimbursableCents = 0;
  for (const line of lines) {
    const gross = toCents(line.amount);
    totalCents += gross;
    taxCents += toCents(line.taxAmount);
    if (line.paidBy === ExpensePaidBy.EMPLOYEE) {
      reimbursableCents += gross;
    }
  }
  return {
    totalCents,
    taxCents,
    reimbursableCents,
    companyPaidCents: totalCents - reimbursableCents,
  };
}

/** Recompute and store total, taxAmount and reimbursableTotal of a report. */
export async function refreshReportTotals(
  tx: ExpensesTransaction,
  reportId: string,
): Promise<ReportTotals> {
  const lines = await tx
    .select({
      amount: expenseLines.amount,
      taxAmount: expenseLines.taxAmount,
      paidBy: expenseLines.paidBy,
    })
    .from(expenseLines)
    .where(eq(expenseLines.reportId, reportId));
  const totals = sumLines(lines);
  await tx
    .update(expenseReports)
    .set({
      total: fromCents(totals.totalCents).toFixed(2),
      taxAmount: fromCents(totals.taxCents).toFixed(2),
      reimbursableTotal: fromCents(totals.reimbursableCents).toFixed(2),
      updatedAt: new Date(),
    })
    .where(eq(expenseReports.id, reportId));
  return totals;
}

/**
 * Next `EXP-YYYY-NNNN` number for the company. The caller holds the
 * company row lock until the new report is inserted.
 */
export async function nextReportNumber(
  tx: ExpensesTransaction,
  companyId: string,
  year: number,
): Promise<string> {
  const prefix = `EXP-${year}-`;
  const pattern = `^${prefix}([0-9]+)$`;
  const [next] = await tx
    .select({
      value: sql<string>`(coalesce(max(substring(${expenseReports.reportNumber} from ${pattern})::numeric),0)+1)::text`,
    })
    .from(expenseReports)
    .where(eq(expenseReports.companyId, companyId));
  return `${prefix}${(next?.value ?? "1").padStart(4, "0")}`;
}

/** Live (not deleted) receipt files on a report. */
export async function receiptCount(
  reader: ExpensesReader,
  companyId: string,
  reportId: string,
): Promise<number> {
  const [row] = await reader
    .select({ value: count() })
    .from(recordAttachments)
    .where(
      and(
        eq(recordAttachments.companyId, companyId),
        eq(recordAttachments.recordType, AttachmentRecordType.EXPENSE_REPORT),
        eq(recordAttachments.recordId, reportId),
        isNull(recordAttachments.deletedAt),
      ),
    );
  return row?.value ?? 0;
}

export interface ExpenseLineView {
  id: string;
  expenseDate: string;
  description: string;
  merchant: string | null;
  accountId: string | null;
  accountName: string | null;
  amount: number;
  taxRate: number;
  taxAmount: number;
  netAmount: number;
  paidBy: ExpenseLine["paidBy"];
  dimensionId: string | null;
  dimensionName: string | null;
  projectId: string | null;
}

export interface ExpenseReportView {
  id: string;
  companyId: string;
  reportNumber: string;
  title: string;
  status: ExpenseReport["status"];
  employeeId: string;
  employeeName: string;
  currency: string;
  total: number;
  taxAmount: number;
  netAmount: number;
  reimbursableTotal: number;
  companyPaidTotal: number;
  submittedAt: Date | null;
  approvedAt: Date | null;
  refusedReason: string | null;
  journalEntryId: string | null;
  journalEntryNumber: string | null;
  postedAt: Date | null;
  paymentJournalEntryId: string | null;
  paymentJournalEntryNumber: string | null;
  paidAt: Date | null;
  createdAt: Date;
  receiptCount: number;
  receiptsRequired: boolean;
  canEdit: boolean;
  canSubmit: boolean;
  canDecide: boolean;
  canPost: boolean;
  canReimburse: boolean;
  canCancel: boolean;
  lines: ExpenseLineView[];
}

async function entryNumber(
  reader: ExpensesReader,
  entryId: string | null,
): Promise<string | null> {
  if (!entryId) {
    return null;
  }
  const [row] = await reader
    .select({ entryNumber: journalEntries.entryNumber })
    .from(journalEntries)
    .where(eq(journalEntries.id, entryId))
    .limit(1);
  return row?.entryNumber ?? null;
}

/** The full report as the get endpoint shows it. */
export async function readReportView(
  reader: ExpensesReader,
  reportId: string,
  employee: Pick<HrEmployee, "name">,
  rights: ReportRights,
): Promise<ExpenseReportView | null> {
  const [report] = await reader
    .select()
    .from(expenseReports)
    .where(eq(expenseReports.id, reportId))
    .limit(1);
  if (!report) {
    return null;
  }
  const lines = await reader
    .select({
      line: expenseLines,
      accountCode: accountNodes.code,
      accountName: accountNodes.name,
      dimensionCode: accountingDimensions.code,
      dimensionName: accountingDimensions.name,
    })
    .from(expenseLines)
    .leftJoin(accountNodes, eq(accountNodes.id, expenseLines.accountId))
    .leftJoin(
      accountingDimensions,
      eq(accountingDimensions.id, expenseLines.dimensionId),
    )
    .where(eq(expenseLines.reportId, reportId))
    .orderBy(
      asc(expenseLines.sortOrder),
      asc(expenseLines.expenseDate),
      asc(expenseLines.id),
    );
  const totals = sumLines(lines.map(({ line }) => line));
  return {
    id: report.id,
    companyId: report.companyId,
    reportNumber: report.reportNumber,
    title: report.title,
    status: report.status,
    employeeId: report.employeeId,
    employeeName: employee.name,
    currency: report.currency,
    total: fromCents(totals.totalCents),
    taxAmount: fromCents(totals.taxCents),
    netAmount: fromCents(totals.totalCents - totals.taxCents),
    reimbursableTotal: fromCents(totals.reimbursableCents),
    companyPaidTotal: fromCents(totals.companyPaidCents),
    submittedAt: report.submittedAt,
    approvedAt: report.approvedAt,
    refusedReason: report.refusedReason,
    journalEntryId: report.journalEntryId,
    journalEntryNumber: await entryNumber(reader, report.journalEntryId),
    postedAt: report.postedAt,
    paymentJournalEntryId: report.paymentJournalEntryId,
    paymentJournalEntryNumber: await entryNumber(
      reader,
      report.paymentJournalEntryId,
    ),
    paidAt: report.paidAt,
    createdAt: report.createdAt,
    receiptCount: await receiptCount(reader, report.companyId, report.id),
    receiptsRequired: lines.some(
      ({ line }) => toCents(line.amount) > RECEIPT_REQUIRED_ABOVE * 100,
    ),
    canEdit: rights.canEdit,
    canSubmit: rights.canSubmit,
    canDecide: rights.canDecide,
    canPost: rights.canPost,
    canReimburse: rights.canReimburse,
    canCancel: rights.canCancel,
    lines: lines.map(
      ({ line, accountCode, accountName, dimensionCode, dimensionName }) => {
        const gross = toCents(line.amount);
        const tax = toCents(line.taxAmount);
        return {
          id: line.id,
          expenseDate: line.expenseDate,
          description: line.description,
          merchant: line.merchant,
          accountId: line.accountId,
          accountName: accountName
            ? [accountCode, accountName].filter(Boolean).join(" ")
            : null,
          amount: fromCents(gross),
          taxRate: Number(line.taxRate),
          taxAmount: fromCents(tax),
          netAmount: fromCents(gross - tax),
          paidBy: line.paidBy,
          dimensionId: line.dimensionId,
          dimensionName: dimensionName
            ? [dimensionCode, dimensionName].filter(Boolean).join(" ")
            : null,
          projectId: line.projectId,
        };
      },
    ),
  };
}

export interface ExpenseReportSummary {
  id: string;
  companyId: string;
  reportNumber: string;
  title: string;
  employeeName: string;
  status: ExpenseReport["status"];
  currency: string;
  total: number;
  reimbursableTotal: number;
  journalEntryId: string | null;
  paymentJournalEntryId: string | null;
}

/** The short form every action returns. */
export async function readReportSummary(
  reader: ExpensesReader,
  reportId: string,
): Promise<ExpenseReportSummary | null> {
  const [row] = await reader
    .select({ report: expenseReports, employeeName: hrEmployees.name })
    .from(expenseReports)
    .innerJoin(hrEmployees, eq(hrEmployees.id, expenseReports.employeeId))
    .where(eq(expenseReports.id, reportId))
    .limit(1);
  if (!row) {
    return null;
  }
  const { report } = row;
  return {
    id: report.id,
    companyId: report.companyId,
    reportNumber: report.reportNumber,
    title: report.title,
    employeeName: row.employeeName,
    status: report.status,
    currency: report.currency,
    total: fromCents(toCents(report.total)),
    reimbursableTotal: fromCents(toCents(report.reimbursableTotal)),
    journalEntryId: report.journalEntryId,
    paymentJournalEntryId: report.paymentJournalEntryId,
  };
}
