import "server-only";

import { and, eq, inArray } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import {
  accountNodes,
  journalEntries,
  journalEntryLines,
} from "@/chart-of-accounts/db";
import {
  AccountSubtype,
  JournalEntryStatus,
  JournalSourceType,
  LineType,
} from "@/chart-of-accounts/enum";
import {
  accountingDay,
  validateJournalLines,
} from "@/chart-of-accounts/shared/journal-validation";
import { writeJournalReversal } from "@/chart-of-accounts/shared/ledger-reversal";
import {
  findOpenPeriod,
  haveCompanyAccounts,
  lockLedgerCompany,
} from "@/chart-of-accounts/shared/ledger-write";
import { scopedTranslation as bankTranslation } from "@/finance/bank/i18n";
import { hasMatchedBankJournalEntry } from "@/finance/bank/reversal-guard";
import { getInvoiceOpenBalanceParts } from "@/finance/document-balance";
import { getDocumentAccess } from "@/finance/document-company-scope";

import { paymentInvoices } from "../../../db";
import { InvoiceStatus } from "../../../enum";
import {
  getCustomerAdvanceBalance,
  invoiceCustomerKey,
} from "../apply-advance/advances";
import type {
  InvoiceReversePaymentRequest,
  InvoiceReversePaymentResponse,
} from "./definition";
import { scopedTranslation } from "./i18n";

export class InvoiceReversePaymentRepository {
  static async reversePayment(
    invoiceId: string,
    data: InvoiceReversePaymentRequest,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<InvoiceReversePaymentResponse>> {
    const { t } = scopedTranslation.scopedT(locale);
    const reason = data.reason.trim();
    if (!reason || reason.length > 500) {
      return fail({
        message: t("errors.validation.description"),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }
    try {
      const [observedInvoice] = await db
        .select({ companyId: paymentInvoices.companyId })
        .from(paymentInvoices)
        .where(eq(paymentInvoices.id, invoiceId));
      const companyId = observedInvoice?.companyId;
      if (!companyId) {
        return fail({
          message: t("errors.notFound.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      const scope = { companyId };
      if (!(await getDocumentAccess(userId, scope))?.canManage) {
        return fail({
          message: t("errors.forbidden.title"),
          errorType: ErrorResponseTypes.FORBIDDEN,
        });
      }

      return await db.transaction(async (tx) => {
        const ledgerCompany = await lockLedgerCompany(tx, companyId);
        if (!ledgerCompany) {
          return fail({
            message: t("errors.notFound.title"),
            errorType: ErrorResponseTypes.NOT_FOUND,
          });
        }

        const [invoice] = await tx
          .select()
          .from(paymentInvoices)
          .where(
            and(
              eq(paymentInvoices.id, invoiceId),
              eq(paymentInvoices.companyId, companyId),
            ),
          )
          .for("update");
        if (!(await getDocumentAccess(userId, scope, tx))?.canManage) {
          return fail({
            message: t("errors.forbidden.title"),
            errorType: ErrorResponseTypes.FORBIDDEN,
          });
        }

        const [original] = await tx
          .select()
          .from(journalEntries)
          .where(
            and(
              eq(journalEntries.id, data.paymentEntryId),
              eq(journalEntries.companyId, companyId),
              eq(journalEntries.sourceId, invoiceId),
              eq(journalEntries.sourceType, JournalSourceType.AR_PAYMENT),
            ),
          )
          .for("update");
        if (!invoice || !original || original.reversalOfId) {
          return fail({
            message: t("invalidReceipt"),
            errorType: ErrorResponseTypes.NOT_FOUND,
          });
        }

        if (original.reversedById) {
          const [existing] = await tx
            .select({
              id: journalEntries.id,
              entryNumber: journalEntries.entryNumber,
            })
            .from(journalEntries)
            .where(
              and(
                eq(journalEntries.id, original.reversedById),
                eq(journalEntries.reversalOfId, original.id),
                eq(journalEntries.companyId, companyId),
                eq(journalEntries.sourceType, JournalSourceType.AR_PAYMENT),
                eq(journalEntries.status, JournalEntryStatus.POSTED),
              ),
            );
          if (existing) {
            return success({
              reversalId: existing.id,
              reversalEntryNumber: existing.entryNumber,
            });
          }
        }

        if (
          original.status !== JournalEntryStatus.POSTED ||
          original.reversedById ||
          Number(invoice.amount) <= 0 ||
          (invoice.status !== InvoiceStatus.OPEN &&
            invoice.status !== InvoiceStatus.PAID)
        ) {
          return fail({
            message: t("invalidReceipt"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }

        if (await hasMatchedBankJournalEntry(tx, companyId, original.id)) {
          return fail({
            message: bankTranslation.scopedT(locale).t("adjustment.release"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }

        const now = new Date();
        const reversalDate = data.reversalDate ?? now;
        if (
          !Number.isFinite(reversalDate.getTime()) ||
          accountingDay(reversalDate) < accountingDay(original.date) ||
          accountingDay(reversalDate) > accountingDay(now)
        ) {
          return fail({
            message: t("invalidDate"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }
        const period = await findOpenPeriod(tx, companyId, reversalDate);
        if (!period) {
          return fail({
            message: t("noPeriod"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }

        const lines = await tx
          .select()
          .from(journalEntryLines)
          .where(eq(journalEntryLines.journalEntryId, original.id))
          .orderBy(journalEntryLines.sortOrder);
        // Receipts may carry a write-off, an over-payment parked as customer
        // advance or a realized FX difference next to bank and receivable:
        // any balanced entry that credits receivables and never debits them.
        const subtypes = new Map(
          (
            await tx
              .select({ id: accountNodes.id, subtype: accountNodes.subtype })
              .from(accountNodes)
              .where(
                and(
                  eq(accountNodes.companyId, companyId),
                  inArray(
                    accountNodes.id,
                    lines.map((line) => line.accountId),
                  ),
                ),
              )
          ).map((row) => [row.id, row.subtype]),
        );
        const subtypeOf = (
          line: (typeof lines)[number],
        ): string | undefined => subtypes.get(line.accountId);
        if (
          lines.length < 2 ||
          validateJournalLines(
            lines,
            ledgerCompany.currency ?? invoice.currency,
          ) ||
          !lines.some(
            (line) =>
              line.type === LineType.CREDIT &&
              subtypeOf(line) === AccountSubtype.ACCOUNTS_RECEIVABLE,
          ) ||
          lines.some(
            (line) =>
              line.type === LineType.DEBIT &&
              subtypeOf(line) === AccountSubtype.ACCOUNTS_RECEIVABLE,
          ) ||
          !(await haveCompanyAccounts(
            tx,
            companyId,
            lines.map((line) => line.accountId),
            { historical: true },
          ))
        ) {
          return fail({
            message: t("invalidLines"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }

        // An over-payment parked as advance may already be applied to
        // another invoice: reversing the receipt must not take back more
        // advance than the customer still holds.
        const advanceByCurrency = new Map<string, number>();
        for (const line of lines) {
          if (subtypeOf(line) === AccountSubtype.CUSTOMER_ADVANCE) {
            advanceByCurrency.set(
              line.currency,
              (advanceByCurrency.get(line.currency) ?? 0) +
                (line.type === LineType.CREDIT ? line.amount : -line.amount),
            );
          }
        }
        const customerKey = invoiceCustomerKey(invoice);
        for (const [currency, parked] of advanceByCurrency) {
          if (parked <= 0 || !customerKey) {
            continue;
          }
          const held = await getCustomerAdvanceBalance(
            tx,
            companyId,
            customerKey,
            currency,
          );
          if (Math.round(held.amount * 10_000) < Math.round(parked * 10_000)) {
            return fail({
              message: t("advanceUsed"),
              errorType: ErrorResponseTypes.CONFLICT,
            });
          }
        }

        const reversal = await writeJournalReversal(tx, original, lines, {
          periodId: period.id,
          date: reversalDate,
          userId,
          memo: reason,
        });
        if (!reversal) {
          return fail({
            message: t("errors.server.title"),
            errorType: ErrorResponseTypes.INTERNAL_ERROR,
          });
        }

        const { payments, credits, paymentJoin, creditJoin, openAmount } =
          getInvoiceOpenBalanceParts(tx, companyId, invoice.currency);
        const [balance] = await tx
          .select({ openAmount })
          .from(paymentInvoices)
          .leftJoin(payments, paymentJoin)
          .leftJoin(credits, creditJoin)
          .where(eq(paymentInvoices.id, invoice.id));
        if (
          invoice.status === InvoiceStatus.PAID &&
          Number(balance?.openAmount) > 0
        ) {
          await tx
            .update(paymentInvoices)
            .set({ status: InvoiceStatus.OPEN, paidAt: null, updatedAt: now })
            .where(eq(paymentInvoices.id, invoice.id));
        }

        return success({
          reversalId: reversal.id,
          reversalEntryNumber: reversal.entryNumber,
        });
      });
    } catch (error) {
      logger.error("Failed to reverse invoice receipt", parseError(error));
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
