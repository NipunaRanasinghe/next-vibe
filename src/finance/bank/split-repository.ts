import "server-only";

import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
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
import { requireExchangeRate } from "@/chart-of-accounts/exchange-rates/ecb";
import {
  type AutoPostLine,
  postJournalEntry,
} from "@/chart-of-accounts/shared/auto-post";
import { lockLedgerCompany } from "@/chart-of-accounts/shared/ledger-write";
import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";
import {
  getBillPaymentsSubquery,
  getInvoiceOpenBalanceParts,
} from "@/finance/document-balance";
import { getDocumentAccess } from "@/finance/document-company-scope";
import { paymentBills, paymentInvoices } from "@/payment/db";
import { BillStatus, InvoiceStatus } from "@/payment/enum";
import { remainingControlFunctionalUnits } from "@/payment/settlement";

import { bankStatementLines, bankStatementLineSplits } from "./db";
import { scopedTranslation } from "./i18n";
import { resolveBankLineSettlementAccount } from "./private-settlement";
import { bankUnits } from "./reconciliation-plan";
import type { BankSplitRequest, BankSplitResponse } from "./split/definition";

/** Functional amount of a posting line in 4-decimal units. */
function functionalUnits(entry: AutoPostLine): number {
  return Math.round((entry.functionalAmount ?? 0) * 10_000);
}

export class BankSplitRepository {
  static async applySplit(
    userId: string,
    data: BankSplitRequest,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<BankSplitResponse>> {
    const { t } = scopedTranslation.scopedT(locale);
    if (!data.confirm) {
      return fail({
        message: t("check.confirmation"),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }
    const auth = await CompanyAuthRepository.requireMember(
      userId,
      data.companyId,
      CompanyMemberRole.ACCOUNTANT,
      logger,
      locale,
    );
    if (!auth.success) {
      return auth;
    }

    try {
      return await db.transaction(async (tx) => {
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

        const [line] = await tx
          .select()
          .from(bankStatementLines)
          .where(
            and(
              eq(bankStatementLines.id, data.lineId),
              eq(bankStatementLines.companyId, data.companyId),
            ),
          )
          .limit(1)
          .for("update");
        if (!line) {
          return fail({
            message: t("errors.notFound.title"),
            errorType: ErrorResponseTypes.NOT_FOUND,
          });
        }
        if (line.matchedJournalLineId || line.matchedAt) {
          return fail({
            message: t("ui.alreadyMatched"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }

        const lineUnits = bankUnits(line.amount);
        if (!lineUnits || lineUnits === BigInt(0)) {
          return fail({
            message: t("check.splitTotalMismatch"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        let allocatedUnits = BigInt(0);
        const parsedAllocations: Array<{
          targetType: "journal_line" | "invoice" | "bill" | "account";
          targetId: string;
          units: bigint;
          amount: string;
          description?: string;
        }> = [];

        for (const item of data.allocations) {
          const units = bankUnits(item.amount);
          if (!units || units === BigInt(0)) {
            return fail({
              message: t("check.splitTotalMismatch"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }
          allocatedUnits += units;
          parsedAllocations.push({
            targetType: item.targetType,
            targetId: item.targetId,
            units,
            amount: item.amount,
            description: item.description,
          });
        }

        if (allocatedUnits !== lineUnits) {
          return fail({
            message: t("check.splitTotalMismatch"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        // One allocation per invoice / bill: two rows for the same document
        // would each be checked against the same open balance and together
        // over-settle it.
        const documentTargets = parsedAllocations
          .filter((a) => a.targetType === "invoice" || a.targetType === "bill")
          .map((a) => `${a.targetType}:${a.targetId}`);
        if (new Set(documentTargets).size !== documentTargets.length) {
          return fail({
            message: t("check.splitTargetInvalid"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        const journalAllocations = parsedAllocations.filter(
          (a) => a.targetType === "journal_line",
        );
        const postingAllocations = parsedAllocations.filter(
          (a) => a.targetType !== "journal_line",
        );

        // Validate existing journal line allocations
        if (journalAllocations.length > 0) {
          const jIds = journalAllocations.map((a) => a.targetId);
          if (new Set(jIds).size !== jIds.length) {
            return fail({
              message: t("check.journalTaken"),
              errorType: ErrorResponseTypes.CONFLICT,
            });
          }
          const rows = await tx
            .select({
              id: journalEntryLines.id,
              sign: journalEntryLines.type,
              amount: journalEntryLines.amount,
              matchedMainId: bankStatementLines.id,
              matchedSplitId: bankStatementLineSplits.id,
            })
            .from(journalEntryLines)
            .innerJoin(
              journalEntries,
              eq(journalEntries.id, journalEntryLines.journalEntryId),
            )
            .leftJoin(
              bankStatementLines,
              eq(bankStatementLines.matchedJournalLineId, journalEntryLines.id),
            )
            .leftJoin(
              bankStatementLineSplits,
              eq(bankStatementLineSplits.journalLineId, journalEntryLines.id),
            )
            .where(
              and(
                inArray(journalEntryLines.id, jIds),
                eq(journalEntries.companyId, data.companyId),
                eq(journalEntries.status, JournalEntryStatus.POSTED),
                ne(
                  journalEntries.sourceType,
                  JournalSourceType.BANK_RECONCILIATION,
                ),
                isNull(journalEntries.reversedById),
                eq(journalEntryLines.accountId, line.accountId),
                eq(journalEntryLines.currency, line.currency),
              ),
            );
          if (rows.length !== jIds.length) {
            return fail({
              message: t("check.journalMatch"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }
          for (const alloc of journalAllocations) {
            const matchRow = rows.find((r) => r.id === alloc.targetId);
            if (
              !matchRow ||
              matchRow.matchedMainId ||
              matchRow.matchedSplitId
            ) {
              return fail({
                message: t("check.journalTaken"),
                errorType: ErrorResponseTypes.CONFLICT,
              });
            }
            const signed = `${matchRow.sign === LineType.CREDIT ? "-" : ""}${matchRow.amount.toFixed(4)}`;
            if (bankUnits(signed) !== alloc.units) {
              return fail({
                message: t("check.journalMatch"),
                errorType: ErrorResponseTypes.VALIDATION_ERROR,
              });
            }
          }
        }

        // Build consolidated journal entry for invoice / bill / account allocations
        let createdJournalEntryId: string | null = null;
        let createdBankLegId: string | null = null;
        const settledInvoices: Array<{ id: string; markPaid: boolean }> = [];
        const settledBills: Array<{ id: string; markPaid: boolean }> = [];

        if (postingAllocations.length > 0) {
          let bankPostingUnits = BigInt(0);
          const counterLines: AutoPostLine[] = [];
          // A foreign-currency line moves bank and other accounts at the
          // booking-day rate, but relieves AR/AP at the rate each document
          // was booked at; the difference is realized FX (like a receipt).
          const functionalCurrency = (
            company.currency ?? line.currency
          ).toUpperCase();
          const foreign = line.currency.toUpperCase() !== functionalCurrency;
          let settlementRate = 1;
          if (foreign) {
            const current = await requireExchangeRate(
              tx,
              line.currency,
              functionalCurrency,
              line.bookedDate,
              data.companyId,
            );
            if (!current.rate) {
              return fail({
                message: t("check.splitMissingRate", {
                  from: current.missing.fromCurrency,
                  to: current.missing.toCurrency,
                  date: current.missing.date,
                }),
                errorType: ErrorResponseTypes.VALIDATION_ERROR,
              });
            }
            settlementRate = current.rate.rate;
          }
          const atSettlementRate = (amount: number): Partial<AutoPostLine> =>
            foreign
              ? {
                  functionalAmount:
                    Math.round(amount * settlementRate * 10_000) / 10_000,
                  functionalCurrency,
                  exchangeRate: settlementRate,
                }
              : {};
          /** Control line of a foreign document at its historical rate. */
          const atHistoricalRate = async (doc: {
            side: "AR" | "AP";
            id: string;
            journalEntryId: string | null;
            currency: string;
            totalUnits: number;
            openUnits: number;
            units: number;
          }): Promise<Partial<AutoPostLine> | null> => {
            if (!foreign) {
              return {};
            }
            const [control] = doc.journalEntryId
              ? await tx
                  .select({
                    accountId: journalEntryLines.accountId,
                    amount: journalEntryLines.amount,
                    functionalAmount: journalEntryLines.functionalAmount,
                    exchangeRate: journalEntryLines.exchangeRate,
                  })
                  .from(journalEntryLines)
                  .innerJoin(
                    accountNodes,
                    eq(accountNodes.id, journalEntryLines.accountId),
                  )
                  .where(
                    and(
                      eq(journalEntryLines.journalEntryId, doc.journalEntryId),
                      eq(journalEntryLines.currency, doc.currency),
                      eq(
                        accountNodes.subtype,
                        doc.side === "AR"
                          ? AccountSubtype.ACCOUNTS_RECEIVABLE
                          : AccountSubtype.ACCOUNTS_PAYABLE,
                      ),
                      eq(
                        journalEntryLines.type,
                        doc.side === "AR" ? LineType.DEBIT : LineType.CREDIT,
                      ),
                    ),
                  )
                  .limit(1)
              : [];
            const amount = control?.amount ?? 0;
            const booked =
              control?.functionalAmount === null ||
              control?.functionalAmount === undefined
                ? null
                : control.functionalAmount;
            const rate =
              control?.exchangeRate !== null &&
              control?.exchangeRate !== undefined
                ? control.exchangeRate
                : booked !== null && amount > 0
                  ? booked / amount
                  : null;
            if (!control || rate === null || !(rate > 0)) {
              return null;
            }
            const closing =
              doc.units === doc.openUnits && booked !== null
                ? await remainingControlFunctionalUnits(tx, {
                    side: doc.side,
                    companyId: data.companyId,
                    documentId: doc.id,
                    controlAccountId: control.accountId,
                    currency: doc.currency,
                    bookedUnits: doc.totalUnits,
                    bookedFunctionalUnits: Math.round(booked * 10_000),
                    openUnits: doc.openUnits,
                  })
                : undefined;
            return {
              accountNodeId: control.accountId,
              functionalAmount:
                closing !== undefined
                  ? closing / 10_000
                  : Math.round(doc.units * rate) / 10_000,
              functionalCurrency,
              exchangeRate: rate,
            };
          };

          for (const alloc of postingAllocations) {
            bankPostingUnits += alloc.units;
            const absAmount = Math.abs(Number(alloc.units)) / 10_000;

            if (alloc.targetType === "invoice") {
              const balanceParts = getInvoiceOpenBalanceParts(
                tx,
                data.companyId,
                line.currency,
              );
              const [invRow] = await tx
                .select({
                  invoice: paymentInvoices,
                  openAmount: balanceParts.openAmount,
                })
                .from(paymentInvoices)
                .leftJoin(balanceParts.payments, balanceParts.paymentJoin)
                .leftJoin(balanceParts.credits, balanceParts.creditJoin)
                .where(
                  and(
                    eq(paymentInvoices.id, alloc.targetId),
                    eq(paymentInvoices.companyId, data.companyId),
                    eq(paymentInvoices.status, InvoiceStatus.OPEN),
                  ),
                )
                .limit(1);
              const inv = invRow?.invoice;
              // Invoices settle in whole cents: a sub-cent tail would be
              // credited to AR but vanish from the cent-rounded open balance.
              if (
                !inv ||
                inv.currency !== line.currency ||
                alloc.units <= BigInt(0) ||
                alloc.units % BigInt(100) !== BigInt(0)
              ) {
                return fail({
                  message: t("check.splitTargetInvalid"),
                  errorType: ErrorResponseTypes.VALIDATION_ERROR,
                });
              }
              const openCents = Math.round(Number(invRow.openAmount) * 100);
              const allocCents = Number(alloc.units / BigInt(100));
              if (allocCents > openCents) {
                return fail({
                  message: t("check.splitTargetInvalid"),
                  errorType: ErrorResponseTypes.VALIDATION_ERROR,
                });
              }
              const receivableFx = await atHistoricalRate({
                side: "AR",
                id: inv.id,
                journalEntryId: inv.journalEntryId,
                currency: inv.currency,
                totalUnits: Math.round(Number(inv.amount) * 10_000),
                openUnits: openCents * 100,
                units: allocCents * 100,
              });
              if (!receivableFx) {
                return fail({
                  message: t("check.splitTargetInvalid"),
                  errorType: ErrorResponseTypes.VALIDATION_ERROR,
                });
              }
              counterLines.push({
                subtype: AccountSubtype.ACCOUNTS_RECEIVABLE,
                type: LineType.CREDIT,
                amount: absAmount,
                currency: line.currency,
                description:
                  alloc.description ??
                  `AR receipt ${inv.invoiceNumber ?? inv.providerInvoiceId}`,
                ...receivableFx,
              });
              settledInvoices.push({
                id: inv.id,
                markPaid: allocCents === openCents,
              });
            } else if (alloc.targetType === "bill") {
              const [bill] = await tx
                .select()
                .from(paymentBills)
                .where(
                  and(
                    eq(paymentBills.id, alloc.targetId),
                    eq(paymentBills.companyId, data.companyId),
                    // Only approved bills carry an AP liability to settle.
                    eq(paymentBills.status, BillStatus.APPROVED),
                  ),
                )
                .limit(1)
                .for("update");
              if (
                !bill ||
                bill.currency !== line.currency ||
                alloc.units >= BigInt(0)
              ) {
                return fail({
                  message: t("check.splitTargetInvalid"),
                  errorType: ErrorResponseTypes.VALIDATION_ERROR,
                });
              }
              // Remaining amount: earlier payments and split allocations
              // already reduced the bill, so the cap is not the bill total.
              const billPaid = getBillPaymentsSubquery(
                tx,
                data.companyId,
                line.currency,
              );
              const [paidRow] = await tx
                .select({ paid: billPaid.paid })
                .from(billPaid)
                .where(sql`${billPaid.billId} = ${bill.id}`)
                .limit(1);
              const paidUnits = BigInt(
                Math.round(Number(paidRow?.paid ?? 0) * 10_000),
              );
              const billUnitsVal =
                BigInt(Math.round(bill.total * 10_000)) - paidUnits;
              if (billUnitsVal <= BigInt(0) || -alloc.units > billUnitsVal) {
                return fail({
                  message: t("check.splitTargetInvalid"),
                  errorType: ErrorResponseTypes.VALIDATION_ERROR,
                });
              }
              const payableFx = await atHistoricalRate({
                side: "AP",
                id: bill.id,
                journalEntryId: bill.journalEntryId,
                currency: bill.currency,
                totalUnits: Math.round(bill.total * 10_000),
                openUnits: Number(billUnitsVal),
                units: Number(-alloc.units),
              });
              if (!payableFx) {
                return fail({
                  message: t("check.splitTargetInvalid"),
                  errorType: ErrorResponseTypes.VALIDATION_ERROR,
                });
              }
              counterLines.push({
                subtype: AccountSubtype.ACCOUNTS_PAYABLE,
                type: LineType.DEBIT,
                amount: absAmount,
                currency: line.currency,
                description:
                  alloc.description ?? `AP payment ${bill.billNumber}`,
                ...payableFx,
              });
              settledBills.push({
                id: bill.id,
                markPaid: -alloc.units === billUnitsVal,
              });
            } else if (alloc.targetType === "account") {
              const [acct] = await tx
                .select()
                .from(accountNodes)
                .where(
                  and(
                    eq(accountNodes.id, alloc.targetId),
                    eq(accountNodes.companyId, data.companyId),
                    eq(accountNodes.isActive, true),
                    eq(accountNodes.isPostable, true),
                  ),
                )
                .limit(1);
              if (!acct || acct.id === line.accountId) {
                return fail({
                  message: t("check.splitTargetInvalid"),
                  errorType: ErrorResponseTypes.VALIDATION_ERROR,
                });
              }
              counterLines.push({
                accountNodeId: acct.id,
                subtype: acct.subtype,
                type:
                  alloc.units > BigInt(0) ? LineType.CREDIT : LineType.DEBIT,
                amount: absAmount,
                currency: line.currency,
                description: alloc.description ?? acct.name,
                ...atSettlementRate(absAmount),
              });
            }
          }

          const settlement =
            bankPostingUnits === BigInt(0)
              ? null
              : await resolveBankLineSettlementAccount(
                  tx,
                  data.companyId,
                  line.accountId,
                  bankPostingUnits < BigInt(0),
                );
          if (bankPostingUnits !== BigInt(0) && !settlement) {
            return fail({
              message: t("adjustment.unavailable"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }
          if (
            settlement?.isPrivateAccount &&
            counterLines.some(
              (entry) => entry.accountNodeId === settlement.accountId,
            )
          ) {
            return fail({
              message: t("check.splitTargetInvalid"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }

          // Always post the document legs, even when they net to zero on the
          // bank (e.g. an invoice offset by a bill): the entry carries the
          // settlement and its period check. Only the bank leg is dropped.
          const journalLines: AutoPostLine[] = [
            ...(bankPostingUnits === BigInt(0) || !settlement
              ? []
              : [
                  {
                    accountNodeId: settlement.accountId,
                    subtype: settlement.subtype,
                    type:
                      bankPostingUnits > BigInt(0)
                        ? LineType.DEBIT
                        : LineType.CREDIT,
                    amount: Math.abs(Number(bankPostingUnits)) / 10_000,
                    currency: line.currency,
                    description: `Bank split ${line.transactionId}`,
                    ...atSettlementRate(
                      Math.abs(Number(bankPostingUnits)) / 10_000,
                    ),
                  },
                ]),
            ...counterLines,
          ];
          if (foreign) {
            const imbalance = journalLines.reduce(
              (sum, entry) =>
                sum +
                (entry.type === LineType.DEBIT ? 1 : -1) *
                  functionalUnits(entry),
              0,
            );
            if (imbalance !== 0) {
              const amount = Math.abs(imbalance) / 10_000;
              const pair = `${line.currency.toUpperCase()}/${functionalCurrency}`;
              journalLines.push({
                subtype:
                  imbalance > 0
                    ? AccountSubtype.FINANCIAL_INCOME
                    : AccountSubtype.FINANCIAL_EXPENSE,
                type: imbalance > 0 ? LineType.CREDIT : LineType.DEBIT,
                amount,
                currency: functionalCurrency,
                functionalAmount: amount,
                functionalCurrency,
                exchangeRate: 1,
                description:
                  imbalance > 0
                    ? `Realized FX gain (${pair})`
                    : `Realized FX loss (${pair})`,
              });
            }
          }

          createdJournalEntryId = await postJournalEntry(
            {
              companyId: data.companyId,
              date: new Date(`${line.bookedDate}T00:00:00Z`),
              description: `Bank split reconciliation: ${line.transactionId}`,
              sourceType: JournalSourceType.BANK_RECONCILIATION,
              sourceId: line.id,
              postedByUserId: userId,
              lines: journalLines,
              logger,
            },
            tx,
          );
          if (!createdJournalEntryId) {
            return fail({
              message: t("adjustment.unavailable"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }
          if (bankPostingUnits !== BigInt(0) && settlement) {
            const [bankLeg] = await tx
              .select({ id: journalEntryLines.id })
              .from(journalEntryLines)
              .where(
                and(
                  eq(journalEntryLines.journalEntryId, createdJournalEntryId),
                  eq(journalEntryLines.accountId, settlement.accountId),
                ),
              )
              .limit(1);
            createdBankLegId = bankLeg?.id ?? null;
          }
        }

        // Mark settled invoices and bills paid
        const bookedDateObj = new Date(`${line.bookedDate}T00:00:00Z`);
        for (const inv of settledInvoices) {
          if (inv.markPaid) {
            await tx
              .update(paymentInvoices)
              .set({
                status: InvoiceStatus.PAID,
                paidAt: bookedDateObj,
                updatedAt: new Date(),
              })
              .where(eq(paymentInvoices.id, inv.id));
          }
        }
        for (const bill of settledBills) {
          if (bill.markPaid) {
            await tx
              .update(paymentBills)
              .set({
                status: BillStatus.PAID,
                paidAt: bookedDateObj,
                updatedAt: new Date(),
              })
              .where(eq(paymentBills.id, bill.id));
          }
        }

        // Persist split rows
        await tx.insert(bankStatementLineSplits).values(
          parsedAllocations.map((alloc) => ({
            bankStatementLineId: line.id,
            companyId: data.companyId,
            targetType: alloc.targetType,
            journalLineId:
              alloc.targetType === "journal_line" ? alloc.targetId : null,
            invoiceId: alloc.targetType === "invoice" ? alloc.targetId : null,
            billId: alloc.targetType === "bill" ? alloc.targetId : null,
            accountId: alloc.targetType === "account" ? alloc.targetId : null,
            amount: alloc.amount,
            description: alloc.description ?? null,
            createdJournalEntryId:
              alloc.targetType === "journal_line"
                ? null
                : createdJournalEntryId,
            createdByUserId: userId,
          })),
        );

        const matchedAt = new Date();
        const primaryMatchedLeg =
          journalAllocations.length === 0
            ? createdBankLegId
            : journalAllocations.length === 1 && postingAllocations.length === 0
              ? journalAllocations[0].targetId
              : null;

        await tx
          .update(bankStatementLines)
          .set({
            matchedAt,
            matchedByUserId: userId,
            matchedJournalLineId: primaryMatchedLeg,
            adjustmentJournalEntryId:
              createdJournalEntryId && primaryMatchedLeg === null
                ? createdJournalEntryId
                : null,
            matchKind: "split",
          })
          .where(eq(bankStatementLines.id, line.id));

        return success({
          selectedAccountId: line.accountId,
          splitCount: parsedAllocations.length,
          createdJournalEntryId,
          matchedAt,
        });
      });
    } catch (error) {
      logger.error("Bank split match failed", parseError(error));
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
