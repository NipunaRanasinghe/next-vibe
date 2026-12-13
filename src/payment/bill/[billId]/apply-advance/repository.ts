/**
 * Reads and consumes a supplier's advance against one of their bills.
 * Posting: Dr payable / Cr supplier advances (AP_PAYMENT on the bill), so
 * open balances keep reading through the shared bill payment helpers.
 */

import "server-only";

import { and, eq, sql } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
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
  type AutoPostLine,
  postJournalEntry,
} from "@/chart-of-accounts/shared/auto-post";
import {
  type LedgerTransaction,
  lockLedgerCompany,
} from "@/chart-of-accounts/shared/ledger-write";
import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";
import { getBillPaymentsSubquery } from "@/finance/document-balance";
import { paymentBills } from "@/payment/db";
import { BillStatus } from "@/payment/enum";
import {
  decimalToUnits,
  findAdvanceAccount,
  remainingControlFunctionalUnits,
} from "@/payment/settlement";
import {
  findSettlementRequest,
  saveSettlementRequest,
  settlementRequestIdentity,
  toStoredResponse,
} from "@/payment/settlement-requests";

import { billSupplierKey, getSupplierAdvanceBalance } from "./advances";
import definitions, {
  type BillAdvanceGetResponseOutput,
  type BillAdvanceGetUrlPathParams,
  type BillApplyAdvanceRequestOutput,
  type BillApplyAdvanceResponseOutput,
  type BillApplyAdvanceUrlPathParams,
} from "./definition";
import { scopedTranslation } from "./i18n";

type BillRow = typeof paymentBills.$inferSelect;

/** Open amount of a bill in cents: total minus payments, splits and credits. */
async function readOpenCents(
  client: LedgerTransaction | Pick<typeof db, "select">,
  bill: BillRow,
): Promise<number> {
  const payments = getBillPaymentsSubquery(
    client,
    bill.companyId,
    bill.currency,
  );
  const [paidRow] = await client
    .select({ paid: payments.paid })
    .from(payments)
    .where(sql`${payments.billId} = ${bill.id}`);
  return (
    Math.round(bill.total * 100) - Math.round(Number(paidRow?.paid ?? 0) * 100)
  );
}

export class BillApplyAdvanceRepository {
  static async getAdvance(
    userId: string,
    urlPathParams: BillAdvanceGetUrlPathParams,
    logger: EndpointLogger,
    locale: CountryLanguage = defaultLocale,
  ): Promise<ResponseType<BillAdvanceGetResponseOutput>> {
    const { t } = scopedTranslation.scopedT(locale);
    try {
      const [bill] = await db
        .select()
        .from(paymentBills)
        .where(eq(paymentBills.id, urlPathParams.billId))
        .limit(1);
      if (!bill) {
        return fail({
          message: t("errors.notFound.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }
      const auth = await CompanyAuthRepository.requireMember(
        userId,
        bill.companyId,
        CompanyMemberRole.ACCOUNTANT,
        logger,
        locale,
      );
      if (!auth.success) {
        return auth;
      }

      const supplierKey = billSupplierKey(bill);
      const openCents = await readOpenCents(db, bill);
      const available = supplierKey
        ? await getSupplierAdvanceBalance(
            db,
            bill.companyId,
            supplierKey,
            bill.currency,
          )
        : undefined;
      return success({
        currency: bill.currency,
        openAmount: Math.max(0, openCents) / 100,
        availableAdvance: Math.max(0, available?.amount ?? 0),
        hasSupplier: supplierKey !== null,
        status: bill.status,
      });
    } catch (error) {
      logger.error("Failed to read supplier advance", parseError(error));
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  static async applyAdvance(
    userId: string,
    urlPathParams: BillApplyAdvanceUrlPathParams,
    data: BillApplyAdvanceRequestOutput,
    logger: EndpointLogger,
    locale: CountryLanguage = defaultLocale,
  ): Promise<ResponseType<BillApplyAdvanceResponseOutput>> {
    const { t } = scopedTranslation.scopedT(locale);
    try {
      const requestedCents =
        data.amount === undefined ? undefined : Math.round(data.amount * 100);
      if (
        requestedCents !== undefined &&
        (!Number.isSafeInteger(requestedCents) ||
          requestedCents <= 0 ||
          requestedCents / 100 !== data.amount)
      ) {
        return fail({
          message: t("errors.amountPrecision"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }
      const appliedAt = data.appliedAt ? new Date(data.appliedAt) : new Date();
      if (!Number.isFinite(appliedAt.getTime())) {
        return fail({
          message: t("errors.validation.title"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }

      const [observed] = await db
        .select({ companyId: paymentBills.companyId })
        .from(paymentBills)
        .where(eq(paymentBills.id, urlPathParams.billId))
        .limit(1);
      if (!observed) {
        return fail({
          message: t("errors.notFound.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }
      const auth = await CompanyAuthRepository.requireMember(
        userId,
        observed.companyId,
        CompanyMemberRole.ACCOUNTANT,
        logger,
        locale,
      );
      if (!auth.success) {
        return auth;
      }
      const companyId = observed.companyId;

      return await db.transaction(async (tx) => {
        const companyRow = await lockLedgerCompany(tx, companyId);
        const [bill] = await tx
          .select()
          .from(paymentBills)
          .where(
            and(
              eq(paymentBills.id, urlPathParams.billId),
              eq(paymentBills.companyId, companyId),
            ),
          )
          .limit(1)
          .for("update");
        if (!bill) {
          return fail({
            message: t("errors.notFound.title"),
            errorType: ErrorResponseTypes.NOT_FOUND,
          });
        }

        // A retry with the same key returns the first answer.
        const requestIdentity = data.requestKey
          ? settlementRequestIdentity({
              companyId,
              documentId: bill.id,
              requestKey: data.requestKey,
              operation: "bill.applyAdvance",
              parts: [
                data.amount ?? null,
                data.appliedAt ? new Date(data.appliedAt).toISOString() : null,
              ],
            })
          : undefined;
        if (requestIdentity) {
          const prior = await findSettlementRequest(
            tx,
            requestIdentity,
            definitions.POST.responseSchema,
          );
          if (prior.kind === "conflict") {
            return fail({
              message: t("errors.requestKeyConflict"),
              errorType: ErrorResponseTypes.CONFLICT,
            });
          }
          if (prior.kind === "replay") {
            return success(prior.response);
          }
        }
        if (bill.status !== BillStatus.APPROVED) {
          return fail({
            message: t("errors.notOpen"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }
        const supplierKey = billSupplierKey(bill);
        if (!supplierKey) {
          return fail({
            message: t("errors.noSupplier"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        const openCents = await readOpenCents(tx, bill);
        if (openCents <= 0) {
          return fail({
            message: t("errors.notOpen"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }
        const balance = await getSupplierAdvanceBalance(
          tx,
          companyId,
          supplierKey,
          bill.currency,
        );
        const availableCents = Math.max(
          0,
          Math.floor(Math.round(balance.amount * 10_000) / 100),
        );
        if (availableCents <= 0) {
          return fail({
            message: t("errors.noAdvance"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }
        const appliedCents =
          requestedCents ?? Math.min(openCents, availableCents);
        if (appliedCents > openCents) {
          return fail({
            message: t("errors.moreThanOpen"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }
        if (appliedCents > availableCents) {
          return fail({
            message: t("errors.moreThanAdvance"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        const payable = await findPayableLine(tx, bill);
        const advanceAccountId = await findAdvanceAccount(
          tx,
          companyId,
          AccountSubtype.SUPPLIER_ADVANCE,
        );
        if (!payable || !advanceAccountId) {
          return fail({
            message: t(
              payable ? "errors.advanceAccount" : "errors.approvalPosting",
            ),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }

        const amount = appliedCents / 100;
        const functionalCurrency = (
          companyRow?.currency ?? "EUR"
        ).toUpperCase();
        // Closing a foreign bill clears exactly what is still booked.
        const payableFunctionalUnits =
          appliedCents === openCents &&
          bill.currency.toUpperCase() !== functionalCurrency &&
          payable.functionalAmount !== null
            ? await remainingControlFunctionalUnits(tx, {
                side: "AP",
                companyId,
                documentId: bill.id,
                controlAccountId: payable.accountId,
                currency: bill.currency,
                bookedUnits: decimalToUnits(payable.amount),
                bookedFunctionalUnits: decimalToUnits(payable.functionalAmount),
                openUnits: openCents * 100,
              })
            : undefined;
        const lines = buildApplyLines({
          amount,
          currency: bill.currency,
          functionalCurrency,
          advanceAccountId,
          payableAccountId: payable.accountId,
          payableFunctionalUnits,
          historicalRate:
            payable.exchangeRate ??
            (payable.functionalAmount && payable.amount > 0
              ? payable.functionalAmount / payable.amount
              : undefined),
          advanceRate:
            balance.amount > 0
              ? balance.functionalAmount / balance.amount
              : undefined,
        });
        const journalEntryId = await postJournalEntry(
          {
            logger,
            companyId,
            date: appliedAt,
            description: `Supplier advance applied: ${bill.billNumber ?? bill.supplierName}`,
            sourceType: JournalSourceType.AP_PAYMENT,
            sourceId: bill.id,
            postedByUserId: userId,
            lines,
          },
          tx,
        );
        if (!journalEntryId) {
          return fail({
            message: t("errors.posting"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        const remainingCents = openCents - appliedCents;
        const settled = remainingCents === 0;
        await tx
          .update(paymentBills)
          .set(
            settled
              ? {
                  status: BillStatus.PAID,
                  paidAt: appliedAt,
                  updatedAt: new Date(),
                }
              : { updatedAt: new Date() },
          )
          .where(eq(paymentBills.id, bill.id));

        logger.info("Supplier advance applied", {
          billId: bill.id,
          journalEntryId,
          amount,
          settled,
        });

        const response = {
          appliedAmount: amount,
          openAmount: remainingCents / 100,
          availableAdvance: (availableCents - appliedCents) / 100,
          status: settled ? BillStatus.PAID : BillStatus.APPROVED,
        };
        if (requestIdentity) {
          await saveSettlementRequest(
            tx,
            requestIdentity,
            journalEntryId,
            toStoredResponse(response),
          );
        }
        return success(response);
      });
    } catch (error) {
      logger.error("Failed to apply supplier advance", parseError(error));
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}

async function findPayableLine(
  tx: LedgerTransaction,
  bill: BillRow,
): Promise<
  | {
      accountId: string;
      amount: number;
      exchangeRate: number | null;
      functionalAmount: number | null;
    }
  | undefined
> {
  if (!bill.journalEntryId) {
    return undefined;
  }
  const rows = await tx
    .select({
      accountId: journalEntryLines.accountId,
      amount: journalEntryLines.amount,
      exchangeRate: journalEntryLines.exchangeRate,
      functionalAmount: journalEntryLines.functionalAmount,
    })
    .from(journalEntryLines)
    .innerJoin(
      journalEntries,
      eq(journalEntries.id, journalEntryLines.journalEntryId),
    )
    .innerJoin(accountNodes, eq(accountNodes.id, journalEntryLines.accountId))
    .where(
      and(
        eq(journalEntries.id, bill.journalEntryId),
        eq(journalEntries.companyId, bill.companyId),
        eq(journalEntries.sourceType, JournalSourceType.AP_BILL),
        eq(journalEntries.sourceId, bill.id),
        eq(journalEntries.status, JournalEntryStatus.POSTED),
        eq(journalEntryLines.type, LineType.CREDIT),
        eq(journalEntryLines.currency, bill.currency),
        eq(accountNodes.companyId, bill.companyId),
        eq(accountNodes.subtype, AccountSubtype.ACCOUNTS_PAYABLE),
      ),
    );
  return rows.length === 1 ? rows[0] : undefined;
}

/**
 * Dr payable / Cr advance. Foreign documents relieve the payable at its
 * booking rate and the advance at its average carrying rate; the
 * difference is realized FX.
 */
function buildApplyLines(input: {
  amount: number;
  currency: string;
  functionalCurrency: string;
  advanceAccountId: string;
  payableAccountId: string;
  /** Exact functional amount to clear when this closes the bill. */
  payableFunctionalUnits?: number;
  historicalRate: number | undefined;
  advanceRate: number | undefined;
}): AutoPostLine[] {
  const debit: AutoPostLine = {
    subtype: AccountSubtype.ACCOUNTS_PAYABLE,
    accountNodeId: input.payableAccountId,
    type: LineType.DEBIT,
    amount: input.amount,
    currency: input.currency,
  };
  const credit: AutoPostLine = {
    subtype: AccountSubtype.SUPPLIER_ADVANCE,
    accountNodeId: input.advanceAccountId,
    type: LineType.CREDIT,
    amount: input.amount,
    currency: input.currency,
  };
  if (
    input.currency.toUpperCase() === input.functionalCurrency ||
    input.historicalRate === undefined ||
    input.advanceRate === undefined
  ) {
    return [debit, credit];
  }

  const payableUnits =
    input.payableFunctionalUnits ??
    Math.round(input.amount * input.historicalRate * 10_000);
  const advanceUnits = Math.round(input.amount * input.advanceRate * 10_000);
  const lines: AutoPostLine[] = [
    {
      ...debit,
      functionalAmount: payableUnits / 10_000,
      functionalCurrency: input.functionalCurrency,
      exchangeRate: input.historicalRate,
    },
    {
      ...credit,
      functionalAmount: advanceUnits / 10_000,
      functionalCurrency: input.functionalCurrency,
      exchangeRate: input.advanceRate,
    },
  ];
  // Debits above credits: the advance carried less than the payable needs
  // relieved, a gain. Credits above debits: a loss.
  const imbalance = payableUnits - advanceUnits;
  if (imbalance !== 0) {
    const amount = Math.abs(imbalance) / 10_000;
    const pair = `${input.currency.toUpperCase()}/${input.functionalCurrency}`;
    lines.push({
      subtype:
        imbalance > 0
          ? AccountSubtype.FINANCIAL_INCOME
          : AccountSubtype.FINANCIAL_EXPENSE,
      type: imbalance > 0 ? LineType.CREDIT : LineType.DEBIT,
      amount,
      currency: input.functionalCurrency,
      functionalAmount: amount,
      functionalCurrency: input.functionalCurrency,
      exchangeRate: 1,
      description:
        imbalance > 0
          ? `Realized FX gain (${pair})`
          : `Realized FX loss (${pair})`,
    });
  }
  return lines;
}
