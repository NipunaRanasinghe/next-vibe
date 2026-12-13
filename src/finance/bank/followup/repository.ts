import "server-only";

import { randomUUID } from "node:crypto";

import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import {
  type CountryLanguage,
  CurrenciesArr,
} from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import {
  accountNodes,
  journalEntries,
  journalEntryLines,
} from "@/chart-of-accounts/db";
import {
  AccountType,
  JournalEntryStatus,
  JournalSourceType,
} from "@/chart-of-accounts/enum";
import { writeJournalReversal } from "@/chart-of-accounts/shared/ledger-reversal";
import {
  findOpenPeriod,
  type LedgerTransaction,
  ledgerTransaction,
  lockLedgerCompany,
} from "@/chart-of-accounts/shared/ledger-write";
import { contactPartners } from "@/contacts/db";
import {
  getBillPaymentsSubquery,
  getInvoiceOpenBalanceParts,
} from "@/finance/document-balance";
import { getDocumentAccess } from "@/finance/document-company-scope";
import { billDueDateFromTerms } from "@/payment/bill/create/dates";
import { paymentBillLines, paymentBills, paymentInvoices } from "@/payment/db";
import { BillStatus, InvoiceStatus } from "@/payment/enum";

import { bankStatementLines, bankStatementLineSplits } from "../db";
import { type BankT, scopedTranslation } from "../i18n";
import { bankUnits } from "../reconciliation-plan";
import { hasSupplierBillCandidate } from "./bill-provenance";
import type { BankFollowupInput, BankFollowupOutput } from "./definition";

export class BankFollowupRepository {
  static async run(
    data: BankFollowupInput,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<BankFollowupOutput>> {
    const { t } = scopedTranslation.scopedT(locale);
    if (!data.confirm) {
      return fail({
        message: t("check.confirmation"),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }
    try {
      // A failure after a reversal was written rolls the whole release back.
      return await ledgerTransaction(async (tx) => {
        const company = await lockLedgerCompany(tx, data.companyId);
        const access = await getDocumentAccess(
          userId,
          { companyId: data.companyId },
          tx,
        );
        if (!company || !access?.canManage) {
          return fail({
            message: t("errors.forbidden.title"),
            errorType: ErrorResponseTypes.FORBIDDEN,
          });
        }
        const [statement] = await tx
          .select()
          .from(bankStatementLines)
          .where(
            and(
              eq(bankStatementLines.id, data.lineId),
              eq(bankStatementLines.companyId, data.companyId),
            ),
          )
          .for("update");
        if (!statement) {
          return fail({
            message: t("errors.notFound.title"),
            errorType: ErrorResponseTypes.NOT_FOUND,
          });
        }
        return data.action === "release"
          ? BankFollowupRepository.release(tx, statement, data, userId, t)
          : BankFollowupRepository.createDraft(tx, statement, data, t);
      });
    } catch (error) {
      logger.error("Bank follow-up failed", parseError(error));
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  private static async release(
    tx: LedgerTransaction,
    statement: typeof bankStatementLines.$inferSelect,
    data: BankFollowupInput,
    userId: string,
    t: BankT,
  ): Promise<ResponseType<BankFollowupOutput>> {
    if (!statement.matchedJournalLineId && !statement.matchedAt) {
      return success({
        released: true,
        billId: null,
        reversalId: statement.adjustmentReversalEntryId,
      });
    }
    if (
      (statement.matchedJournalLineId &&
        data.expectedJournalLineId !== statement.matchedJournalLineId) ||
      !statement.matchedAt ||
      data.expectedMatchedAt !== statement.matchedAt.toISOString() ||
      !data.reason
    ) {
      return fail({
        message: t("errors.conflict.title"),
        errorType: ErrorResponseTypes.CONFLICT,
      });
    }

    // Entries this match created: the adjustment entry and the consolidated
    // bank-split entry (stored on the split rows; a pure split keeps no
    // adjustment id because its bank leg is the matched leg). Both are
    // reversed, so the documents they settled are open again in the ledger
    // exactly as they are in the subledger once the split rows go.
    const splitRows = await tx
      .select({
        createdJournalEntryId: bankStatementLineSplits.createdJournalEntryId,
        invoiceId: bankStatementLineSplits.invoiceId,
        billId: bankStatementLineSplits.billId,
      })
      .from(bankStatementLineSplits)
      .where(eq(bankStatementLineSplits.bankStatementLineId, statement.id));
    const createdEntryIds = [
      ...new Set(
        [
          statement.adjustmentJournalEntryId,
          ...splitRows.map((row) => row.createdJournalEntryId),
        ].filter((entryId): entryId is string => entryId !== null),
      ),
    ];

    let reversalId = statement.adjustmentReversalEntryId;
    for (const entryId of createdEntryIds) {
      const reversalDate = data.reverseDate ? new Date(data.reverseDate) : null;
      const [entry] = await tx
        .select()
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.id, entryId),
            eq(journalEntries.companyId, statement.companyId),
            eq(journalEntries.sourceId, statement.id),
            eq(
              journalEntries.sourceType,
              JournalSourceType.BANK_RECONCILIATION,
            ),
          ),
        )
        .for("update");
      if (
        entry &&
        (entry.status !== JournalEntryStatus.POSTED || entry.reversedById)
      ) {
        // Already reversed: nothing left to undo for this entry.
        continue;
      }
      const period =
        reversalDate &&
        (await findOpenPeriod(tx, statement.companyId, reversalDate));
      if (!entry || !period || !reversalDate || reversalDate < entry.date) {
        return fail({
          message: t("adjustment.unavailable"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }

      const lines = await tx
        .select()
        .from(journalEntryLines)
        .where(eq(journalEntryLines.journalEntryId, entry.id))
        .orderBy(journalEntryLines.sortOrder, journalEntryLines.id);
      if (lines.length < 2) {
        return fail({
          message: t("adjustment.unavailable"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }
      const reversal = await writeJournalReversal(tx, entry, lines, {
        periodId: period.id,
        date: reversalDate,
        userId,
        memo: data.reason,
      });
      if (!reversal) {
        return fail({
          message: t("errors.server.title"),
          errorType: ErrorResponseTypes.INTERNAL_ERROR,
        });
      }
      reversalId = reversal.id;
    }

    await tx
      .delete(bankStatementLineSplits)
      .where(eq(bankStatementLineSplits.bankStatementLineId, statement.id));
    await tx
      .update(bankStatementLines)
      .set({
        matchedJournalLineId: null,
        matchedAt: null,
        matchedByUserId: null,
        matchKind: null,
        adjustmentJournalEntryId: null,
        adjustmentReversalEntryId: reversalId,
      })
      .where(eq(bankStatementLines.id, statement.id));
    await BankFollowupRepository.reopenSettledDocuments(
      tx,
      statement.companyId,
      statement.currency,
      splitRows,
    );
    return success({ released: true, billId: null, reversalId });
  }

  /**
   * Documents the released split marked paid go back to open / approved when
   * money is still owed without the split rows. Partly settled documents
   * were never marked paid and need no change.
   */
  private static async reopenSettledDocuments(
    tx: LedgerTransaction,
    companyId: string,
    currency: string,
    splitRows: Array<{ invoiceId: string | null; billId: string | null }>,
  ): Promise<void> {
    const invoiceIds = splitRows
      .map((row) => row.invoiceId)
      .filter((id): id is string => id !== null);
    if (invoiceIds.length > 0) {
      const parts = getInvoiceOpenBalanceParts(tx, companyId, currency);
      const rows = await tx
        .select({ id: paymentInvoices.id, open: parts.openAmount })
        .from(paymentInvoices)
        .leftJoin(parts.payments, parts.paymentJoin)
        .leftJoin(parts.credits, parts.creditJoin)
        .where(
          and(
            eq(paymentInvoices.companyId, companyId),
            inArray(paymentInvoices.id, invoiceIds),
            eq(paymentInvoices.status, InvoiceStatus.PAID),
          ),
        );
      const reopen = rows
        .filter((row) => Number(row.open) > 0)
        .map((row) => row.id);
      if (reopen.length > 0) {
        await tx
          .update(paymentInvoices)
          .set({
            status: InvoiceStatus.OPEN,
            paidAt: null,
            updatedAt: new Date(),
          })
          .where(inArray(paymentInvoices.id, reopen));
      }
    }

    const billIds = splitRows
      .map((row) => row.billId)
      .filter((id): id is string => id !== null);
    if (billIds.length > 0) {
      const paid = getBillPaymentsSubquery(tx, companyId, currency);
      const rows = await tx
        .select({
          id: paymentBills.id,
          total: paymentBills.total,
          paid: sql<string>`coalesce(${paid.paid}, 0)`,
        })
        .from(paymentBills)
        .leftJoin(paid, sql`${paid.billId} = ${paymentBills.id}`)
        .where(
          and(
            eq(paymentBills.companyId, companyId),
            inArray(paymentBills.id, billIds),
            eq(paymentBills.status, BillStatus.PAID),
            isNotNull(paymentBills.paidAt),
          ),
        );
      const reopen = rows
        .filter(
          (row) =>
            Math.round(Number(row.paid) * 10_000) <
            Math.round(row.total * 10_000),
        )
        .map((row) => row.id);
      if (reopen.length > 0) {
        await tx
          .update(paymentBills)
          .set({
            status: BillStatus.APPROVED,
            paidAt: null,
            updatedAt: new Date(),
          })
          .where(inArray(paymentBills.id, reopen));
      }
    }
  }

  private static async createDraft(
    tx: LedgerTransaction,
    statement: typeof bankStatementLines.$inferSelect,
    data: BankFollowupInput,
    t: BankT,
  ): Promise<ResponseType<BankFollowupOutput>> {
    const { vendorId, expenseAccountId } = data;
    const units = bankUnits(statement.nativeAmount ?? statement.amount);
    const currency = z
      .enum(CurrenciesArr)
      .safeParse(statement.nativeCurrency ?? statement.currency);
    if (
      !vendorId ||
      !expenseAccountId ||
      units === null ||
      units >= BigInt(0) ||
      !currency.success
    ) {
      return fail({
        message: t("check.row", { row: 0 }),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }

    if (statement.supplierBillId) {
      const [prior] = await tx
        .select({ metadata: paymentBills.metadata })
        .from(paymentBills)
        .where(
          and(
            eq(paymentBills.id, statement.supplierBillId),
            eq(paymentBills.companyId, statement.companyId),
          ),
        );
      const provenance = z
        .object({ vendorId: z.uuid(), expenseAccountId: z.uuid() })
        .safeParse(prior?.metadata);
      return provenance.success &&
        provenance.data.vendorId === vendorId &&
        provenance.data.expenseAccountId === expenseAccountId
        ? success({
            released: false,
            billId: statement.supplierBillId,
            reversalId: null,
          })
        : fail({
            message: t("errors.conflict.title"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
    }
    if (statement.matchedJournalLineId) {
      return fail({
        message: t("ui.alreadyMatched"),
        errorType: ErrorResponseTypes.CONFLICT,
      });
    }

    const [vendor] = await tx
      .select()
      .from(contactPartners)
      .where(
        and(
          eq(contactPartners.id, vendorId),
          eq(contactPartners.companyId, statement.companyId),
          eq(contactPartners.isVendor, true),
          eq(contactPartners.isActive, true),
        ),
      )
      .for("share");
    const [expense] = await tx
      .select({ id: accountNodes.id })
      .from(accountNodes)
      .where(
        and(
          eq(accountNodes.id, expenseAccountId),
          eq(accountNodes.companyId, statement.companyId),
          eq(accountNodes.type, AccountType.EXPENSE),
          eq(accountNodes.isActive, true),
          eq(accountNodes.isPostable, true),
        ),
      )
      .for("share");
    if (!vendor || !expense) {
      return fail({
        message: t("adjustment.invalidSettings"),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }

    const gross = Number(-units) / 10_000;
    if (gross >= 100_000_000) {
      return fail({
        message: t("check.row", { row: 0 }),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }
    const billDate = new Date(statement.bookedDate);
    const facts = {
      companyId: statement.companyId,
      vendorId,
      supplierName: vendor.name,
      currency: currency.data,
      total: gross,
      date: billDate,
    };
    if (
      (await hasSupplierBillCandidate(
        tx,
        { ...facts, maxDateDistance: 0 },
        "numbered-document",
      )) ||
      (await hasSupplierBillCandidate(
        tx,
        { ...facts, maxDateDistance: 7 },
        "mailbox-tax-pending",
      ))
    ) {
      return fail({
        message: t("statement.overlap"),
        errorType: ErrorResponseTypes.CONFLICT,
      });
    }

    const billId = randomUUID();
    const note = t("adjustment.sourceMemo", {
      reference: statement.transactionId,
    });
    await tx.insert(paymentBills).values({
      id: billId,
      companyId: statement.companyId,
      vendorId,
      supplierName: vendor.name,
      supplierVatNumber: vendor.vatNumber,
      billNumber: null,
      billDate,
      dueDate:
        billDueDateFromTerms(billDate, vendor.vendorPaymentTermsDays) ?? null,
      currency: currency.data,
      subtotal: gross,
      taxAmount: 0,
      total: gross,
      notes: note,
      metadata: {
        vendorId,
        expenseAccountId,
        bankStatementLineId: statement.id,
        bankSourceReference: statement.transactionId,
        originalSupplierInvoicePending: true,
      },
    });
    await tx.insert(paymentBillLines).values({
      billId,
      description: statement.description || note,
      quantity: 1,
      unitPrice: gross,
      lineTotal: gross,
      taxAmount: 0,
      taxRate: 0,
      expenseAccountId,
    });
    await tx
      .update(bankStatementLines)
      .set({ supplierBillId: billId })
      .where(eq(bankStatementLines.id, statement.id));
    return success({ released: false, billId, reversalId: null });
  }
}
