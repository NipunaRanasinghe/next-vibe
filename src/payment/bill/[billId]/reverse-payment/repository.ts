import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";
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
import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";
import { scopedTranslation as bankTranslation } from "@/finance/bank/i18n";
import { hasMatchedBankJournalEntry } from "@/finance/bank/reversal-guard";
import { getBillPaymentsSubquery } from "@/finance/document-balance";

import { paymentBills } from "../../../db";
import { BillStatus } from "../../../enum";
import {
  billSupplierKey,
  getSupplierAdvanceBalance,
} from "../apply-advance/advances";
import type {
  BillReversePaymentRequest,
  BillReversePaymentResponse,
} from "./definition";
import { scopedTranslation } from "./i18n";

/**
 * Reverses one AP payment of a bill: bank payments, payments with a
 * write-off, over-payment or FX leg, and supplier advances applied to it.
 * The original entry stays; a mirrored entry dated in an open period undoes
 * it and a paid bill opens again.
 */
export class BillReversePaymentRepository {
  static async reversePayment(
    billId: string,
    data: BillReversePaymentRequest,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<BillReversePaymentResponse>> {
    const { t } = scopedTranslation.scopedT(locale);
    const reason = data.reason.trim();
    if (!reason || reason.length > 500) {
      return fail({
        message: t("errors.validation.description"),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }
    try {
      const [observedBill] = await db
        .select({ companyId: paymentBills.companyId })
        .from(paymentBills)
        .where(eq(paymentBills.id, billId));
      const companyId = observedBill?.companyId;
      if (!companyId) {
        return fail({
          message: t("errors.notFound.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      const auth = await CompanyAuthRepository.requireMember(
        userId,
        companyId,
        CompanyMemberRole.ACCOUNTANT,
        logger,
        locale,
      );
      if (!auth.success) {
        return auth;
      }

      return await db.transaction(async (tx) => {
        const ledgerCompany = await lockLedgerCompany(tx, companyId);
        if (!ledgerCompany) {
          return fail({
            message: t("errors.notFound.title"),
            errorType: ErrorResponseTypes.NOT_FOUND,
          });
        }

        const [bill] = await tx
          .select()
          .from(paymentBills)
          .where(
            and(
              eq(paymentBills.id, billId),
              eq(paymentBills.companyId, companyId),
            ),
          )
          .for("update");

        const [original] = await tx
          .select()
          .from(journalEntries)
          .where(
            and(
              eq(journalEntries.id, data.paymentEntryId),
              eq(journalEntries.companyId, companyId),
              eq(journalEntries.sourceId, billId),
              eq(journalEntries.sourceType, JournalSourceType.AP_PAYMENT),
            ),
          )
          .for("update");
        if (!bill || !original || original.reversalOfId) {
          return fail({
            message: t("invalidPayment"),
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
                eq(journalEntries.sourceType, JournalSourceType.AP_PAYMENT),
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
          (bill.status !== BillStatus.APPROVED &&
            bill.status !== BillStatus.PAID)
        ) {
          return fail({
            message: t("invalidPayment"),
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
        // Payments may carry a write-off, an over-payment parked as supplier
        // advance or a realized FX difference next to bank and payable: any
        // balanced entry that debits payables and never credits them.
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
        const subtypeOf = (line: (typeof lines)[number]): string | undefined =>
          subtypes.get(line.accountId);
        if (
          lines.length < 2 ||
          validateJournalLines(
            lines,
            ledgerCompany.currency ?? bill.currency,
          ) ||
          !lines.some(
            (line) =>
              line.type === LineType.DEBIT &&
              subtypeOf(line) === AccountSubtype.ACCOUNTS_PAYABLE,
          ) ||
          lines.some(
            (line) =>
              line.type === LineType.CREDIT &&
              subtypeOf(line) === AccountSubtype.ACCOUNTS_PAYABLE,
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
        // another bill: reversing the payment must not take back more
        // advance than the supplier still holds.
        const advanceByCurrency = new Map<string, number>();
        for (const line of lines) {
          if (subtypeOf(line) === AccountSubtype.SUPPLIER_ADVANCE) {
            advanceByCurrency.set(
              line.currency,
              (advanceByCurrency.get(line.currency) ?? 0) +
                (line.type === LineType.DEBIT ? line.amount : -line.amount),
            );
          }
        }
        const supplierKey = billSupplierKey(bill);
        for (const [currency, parked] of advanceByCurrency) {
          if (parked <= 0 || !supplierKey) {
            continue;
          }
          const held = await getSupplierAdvanceBalance(
            tx,
            companyId,
            supplierKey,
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

        const payments = getBillPaymentsSubquery(tx, companyId, bill.currency);
        const [paidRow] = await tx
          .select({ paid: payments.paid })
          .from(payments)
          .where(sql`${payments.billId} = ${bill.id}`);
        const openCents =
          Math.round(bill.total * 100) -
          Math.round(Number(paidRow?.paid ?? 0) * 100);
        if (bill.status === BillStatus.PAID && openCents > 0) {
          await tx
            .update(paymentBills)
            .set({ status: BillStatus.APPROVED, paidAt: null, updatedAt: now })
            .where(eq(paymentBills.id, bill.id));
        }

        return success({
          reversalId: reversal.id,
          reversalEntryNumber: reversal.entryNumber,
        });
      });
    } catch (error) {
      logger.error("Failed to reverse bill payment", parseError(error));
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
