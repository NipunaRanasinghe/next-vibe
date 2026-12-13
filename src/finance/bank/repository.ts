import "server-only";

import {
  and,
  asc,
  count,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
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
  type LedgerTransaction,
  lockLedgerCompany,
} from "@/chart-of-accounts/shared/ledger-write";
import { companies } from "@/companies/db";
import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";
import { contactPartners } from "@/contacts/db";
import { screenBankFileRows } from "@/finance/bank-connections/privacy/repository";
import {
  getBillPaymentsSubquery,
  getInvoiceOpenBalanceParts,
} from "@/finance/document-balance";
import {
  canManageCompanyDocuments,
  getDocumentAccess,
} from "@/finance/document-company-scope";
import { documentPage } from "@/finance/document-list";
import { paymentBills, paymentInvoices } from "@/payment/db";
import { BillStatus, InvoiceStatus } from "@/payment/enum";

import { postBankAdjustment } from "./adjustment";
import type {
  BankAutoMatchRequest,
  BankAutoMatchResponse,
} from "./auto-match/definition";
import {
  dateDistanceDays,
  getCompanyBankAccountStatuses,
  runBankAutoMatch,
} from "./auto-match-engine";
import type {
  BankCandidatesPath,
  BankCandidatesRequest,
  BankCandidatesResponse,
} from "./candidates/definition";
import {
  bankAccountReconciliationSettings,
  bankStatementLines,
  bankStatementLineSplits,
  bankStatements,
} from "./db";
import { scopedTranslation } from "./i18n";
import type {
  BankImportRequest,
  BankImportResponse,
} from "./import/definition";
import { bookLearnedCounterparties } from "./learned-booking";
import type { BankListRequest, BankListResponse } from "./list/definition";
import type {
  BankMatchPath,
  BankMatchRequest,
  BankMatchResponse,
} from "./match/definition";
import { getBankPaymentBasis } from "./payment-basis";
import { parsePdfStatementBase64 } from "./pdf-statement";
import { bankUnits, planBankMatch } from "./reconciliation-plan";
import { BankSplitRepository } from "./split-repository";
import { parseStatementFile } from "./statement-file";
import {
  type NormalizedBankImport,
  normalizedStatementRowsSchema,
  type PreparedBankImport,
} from "./statement-format";
import { keyStatementRows } from "./statement-identity";
import { BankStatementRepository } from "./statement-repository";

type MatchReason = "amount" | "date" | "counterparty" | "reference";

function comparable(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFKC")
    .toUpperCase()
    .replaceAll(/\s+/gu, " ")
    .trim();
}

/** The evidence behind a proposed match, in the order the owner reads it. */
function matchReasons(input: {
  amount: boolean;
  dayDistance?: number;
  lineTexts: (string | null | undefined)[];
  candidateTexts: (string | null | undefined)[];
  reference?: string | null;
}): MatchReason[] {
  const lineTexts = input.lineTexts
    .map(comparable)
    .filter((v) => v.length >= 3);
  const candidateTexts = input.candidateTexts
    .map(comparable)
    .filter((v) => v.length >= 3);
  const reference = comparable(input.reference);
  const reasons: MatchReason[] = [];
  if (
    reference.length >= 3 &&
    lineTexts.some((text) => text.includes(reference))
  ) {
    reasons.push("reference");
  }
  if (input.amount) {
    reasons.push("amount");
  }
  if (input.dayDistance !== undefined && input.dayDistance <= 3) {
    reasons.push("date");
  }
  if (
    lineTexts.some((text) =>
      candidateTexts.some(
        (candidate) => text.includes(candidate) || candidate.includes(text),
      ),
    )
  ) {
    reasons.push("counterparty");
  }
  return reasons;
}

function reasonScore(
  reasons: readonly MatchReason[],
  invoice: boolean,
  incoming: boolean,
): number {
  const weights: Record<MatchReason, number> = {
    reference: 50,
    amount: 40,
    counterparty: 20,
    date: 10,
  };
  return (
    reasons.reduce((sum, reason) => sum + weights[reason], 0) +
    (invoice === incoming ? 15 : 0)
  );
}

export class BankReconciliationRepository {
  private static readonly pageSize = 25;
  static applySplit(
    ...args: Parameters<typeof BankSplitRepository.applySplit>
  ): ReturnType<typeof BankSplitRepository.applySplit> {
    return BankSplitRepository.applySplit(...args);
  }

  static async importStatement(
    userId: string,
    data: BankImportRequest,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<BankImportResponse>> {
    const { t } = scopedTranslation.scopedT(locale);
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
      const account = await BankReconciliationRepository.getBankAccount(
        db,
        data.companyId,
        data.accountId,
        false,
      );
      if (!account) {
        return fail({
          message: t("errors.notFound.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }
      const format = data.format ?? (data.pdfBase64 ? "pdf" : "normalized");
      let parsed: ReturnType<typeof parseStatementFile>;
      if (format === "pdf") {
        if (!data.pdfBase64?.trim()) {
          return fail({
            message: t("check.pdfFormat"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }
        parsed = await parsePdfStatementBase64(
          data.pdfBase64,
          account.currency ?? "EUR",
        );
      } else {
        if (typeof data.csv !== "string") {
          return fail({
            message: t("check.empty"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }
        parsed = parseStatementFile(
          data.csv,
          format,
          data.fileOptions,
          account.currency ?? "EUR",
        );
      }
      if (!parsed.success) {
        return fail({
          message: t(`check.${parsed.error}`, { row: parsed.row ?? 0 }),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }
      if (
        parsed.rows.length > 0 &&
        !normalizedStatementRowsSchema.safeParse(parsed.rows).success
      ) {
        return fail({
          message: t("check.row", { row: 0 }),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }
      if (
        parsed.statements?.some(
          ({ currency }) => currency !== (account.currency ?? "EUR"),
        ) ||
        parsed.rows.some(
          ({ currency }) => currency !== (account.currency ?? "EUR"),
        )
      ) {
        return fail({
          message: t("check.currency"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }
      const screened = await screenBankFileRows(
        {
          companyId: data.companyId,
          accountId: data.accountId,
          actorId: userId,
          rows: parsed.rows,
          dryRun: data.dryRun ?? false,
        },
        logger,
        locale,
      );
      if (!screened.success) {
        return screened;
      }
      // Feed privacy can withhold movements or expose a personal running balance.
      const statements =
        screened.data.feedIdentifier === null ? parsed.statements : undefined;
      if (screened.data.rows.length === 0 && !statements?.length) {
        return success({
          imported: 0,
          autoMatched: data.autoMatch ? 0 : undefined,
          skipped: parsed.skippedDuplicateRows ?? 0,
          screenedOut: screened.data.rejectedOrUnknownCount ?? 0,
          preview: data.dryRun ?? false,
          selectedCompanyId: data.companyId,
          selectedAccountId: data.accountId,
          pdfMetadata: parsed.pdfMetadata,
        });
      }
      return BankReconciliationRepository.persistStatement(
        userId,
        {
          companyId: data.companyId,
          accountId: data.accountId,
          format,
          feedIdentifier: screened.data.feedIdentifier,
          rows: screened.data.rows,
          statements,
          pdfMetadata: parsed.pdfMetadata,
          screenedOut: screened.data.rejectedOrUnknownCount,
          skipped: parsed.skippedDuplicateRows ?? 0,
          dryRun: data.dryRun ?? false,
          autoMatch: data.autoMatch,
        },
        logger,
        locale,
      );
    } catch {
      logger.error("Bank statement preparation failed");
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  static async importNormalizedStatement(
    userId: string,
    data: NormalizedBankImport,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<BankImportResponse>> {
    return BankReconciliationRepository.persistStatement(
      userId,
      { ...data, format: "api", skipped: 0 },
      logger,
      locale,
    );
  }

  private static async persistStatement(
    userId: string,
    data: PreparedBankImport,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<BankImportResponse>> {
    const { t } = scopedTranslation.scopedT(locale);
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
      const persisted = await db.transaction(async (tx) => {
        const company = await lockLedgerCompany(tx, data.companyId);
        const access = await getDocumentAccess(
          userId,
          { companyId: data.companyId },
          tx,
        );
        if (!access?.canManage) {
          return fail({
            message: t("errors.forbidden.title"),
            errorType: ErrorResponseTypes.FORBIDDEN,
          });
        }
        const account = await BankReconciliationRepository.getBankAccount(
          tx,
          data.companyId,
          data.accountId,
          true,
        );
        if (!company || !account) {
          return fail({
            message: t("errors.notFound.title"),
            errorType: ErrorResponseTypes.NOT_FOUND,
          });
        }
        const { format, feedIdentifier } = data;
        const normalized = normalizedStatementRowsSchema.safeParse(data.rows);
        const structuredFormat =
          format === "camt053" || format === "mt940" || format === "pdf"
            ? format
            : undefined;
        if (
          (!normalized.success &&
            !(data.statements?.length && data.rows.length === 0)) ||
          (data.statements?.length && !structuredFormat) ||
          (feedIdentifier && !/^[A-Za-z0-9._:-]{1,128}$/u.test(feedIdentifier))
        ) {
          return fail({
            message: t("check.row", { row: 0 }),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }
        const rows = normalized.success ? normalized.data : [];
        const keyed = keyStatementRows(rows);
        if (!keyed.success) {
          return fail({
            message: t("check.duplicate", { row: keyed.index + 1 }),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }
        if (
          data.statements?.some(
            ({ currency }) => currency !== (account.currency ?? "EUR"),
          ) ||
          rows.some(({ currency }) => currency !== (account.currency ?? "EUR"))
        ) {
          return fail({
            message: t("check.currency"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }
        if (data.statements?.length && keyed.skipped > 0) {
          return fail({
            message: t("check.duplicateStatementLines"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }
        const statementPlan = data.statements?.length
          ? await BankStatementRepository.prepare(
              tx,
              data.companyId,
              data.accountId,
              data.statements,
              keyed.rows,
            )
          : undefined;
        if (statementPlan && "error" in statementPlan) {
          return fail({
            message: t(`check.${statementPlan.error}`),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }

        const storedRows =
          keyed.rows.length > 0
            ? await tx
                .select({
                  transactionId: bankStatementLines.transactionId,
                  bookedDate: bankStatementLines.bookedDate,
                  amount: bankStatementLines.amount,
                  nativeAmount: bankStatementLines.nativeAmount,
                  nativeCurrency: bankStatementLines.nativeCurrency,
                  feeAmount: bankStatementLines.feeAmount,
                  feeCurrency: bankStatementLines.feeCurrency,
                  sourceFeed: bankStatementLines.sourceFeed,
                  sourceFormat: bankStatementLines.sourceFormat,
                  sourceReference: bankStatementLines.sourceReference,
                  currency: bankStatementLines.currency,
                  statementId: bankStatementLines.statementId,
                })
                .from(bankStatementLines)
                .where(
                  and(
                    eq(bankStatementLines.companyId, data.companyId),
                    eq(bankStatementLines.accountId, data.accountId),
                    or(
                      inArray(
                        bankStatementLines.transactionId,
                        keyed.rows.map(({ transactionId }) => transactionId),
                      ),
                      and(
                        inArray(bankStatementLines.bookedDate, [
                          ...new Set(
                            keyed.rows.map(({ bookedDate }) => bookedDate),
                          ),
                        ]),
                        inArray(bankStatementLines.amount, [
                          ...new Set(keyed.rows.map(({ amount }) => amount)),
                        ]),
                      ),
                    ),
                  ),
                )
            : [];
        const storedByTransaction = new Map(
          storedRows.map((row) => [row.transactionId, row]),
        );
        const newRows: typeof keyed.rows = [];
        for (const row of keyed.rows) {
          const stored = storedByTransaction.get(row.transactionId);
          if (!stored) {
            const feed = data.feedIdentifier;
            const overlap = storedRows.some(
              (candidate) =>
                candidate.bookedDate === row.bookedDate &&
                candidate.amount === row.amount &&
                candidate.currency === row.currency &&
                (!candidate.sourceReference ||
                  !row.sourceReference ||
                  candidate.sourceFeed !== feed ||
                  (candidate.sourceFormat ?? "normalized") !== format),
            );
            if (overlap) {
              return fail({
                message: t("statement.overlap"),
                errorType: ErrorResponseTypes.CONFLICT,
              });
            }
            newRows.push(row);
            continue;
          }
          if (
            (statementPlan &&
              stored.statementId &&
              stored.statementId !==
                statementPlan.lineStatementIds.get(row.transactionId)) ||
            stored.bookedDate !== row.bookedDate ||
            stored.amount !== row.amount ||
            stored.currency !== row.currency ||
            (stored.nativeAmount !== null &&
              row.nativeAmount &&
              stored.nativeAmount !== row.nativeAmount) ||
            (stored.nativeCurrency !== null &&
              row.nativeCurrency &&
              stored.nativeCurrency !== row.nativeCurrency) ||
            (stored.feeAmount !== null &&
              row.feeAmount &&
              stored.feeAmount !== row.feeAmount) ||
            (stored.feeCurrency !== null &&
              row.feeCurrency &&
              stored.feeCurrency !== row.feeCurrency)
          ) {
            return fail({
              message: t("check.storedDuplicate"),
              errorType: ErrorResponseTypes.CONFLICT,
            });
          }
        }
        if (!data.dryRun && statementPlan && structuredFormat) {
          for (const { id, isNew, ...balance } of statementPlan.periods) {
            if (!isNew) {
              continue;
            }
            if (structuredFormat === "pdf") {
              await tx.execute(
                sql`insert into ${bankStatements} (id, company_id, account_id, start_date, end_date, currency, opening_balance, closing_balance, source_format)
                  values (${id}, ${data.companyId}, ${data.accountId}, ${balance.startDate}, ${balance.endDate}, ${balance.currency}, ${balance.openingBalance}, ${balance.closingBalance}, ${structuredFormat})`,
              );
            } else {
              await tx.insert(bankStatements).values({
                ...balance,
                id,
                companyId: data.companyId,
                accountId: data.accountId,
                sourceFormat: structuredFormat,
              });
            }
            const existing = storedRows.filter(
              (row) =>
                row.statementId === null &&
                statementPlan.lineStatementIds.get(row.transactionId) === id,
            );
            if (existing.length > 0) {
              await tx
                .update(bankStatementLines)
                .set({ statementId: id })
                .where(
                  and(
                    eq(bankStatementLines.companyId, data.companyId),
                    eq(bankStatementLines.accountId, data.accountId),
                    inArray(
                      bankStatementLines.transactionId,
                      existing.map(({ transactionId }) => transactionId),
                    ),
                  ),
                );
            }
          }
        }
        if (!data.dryRun && newRows.length > 0) {
          await tx.insert(bankStatementLines).values(
            newRows.map((row) => ({
              ...row,
              sourceFormat: format,
              sourceFeed: feedIdentifier,
              companyId: data.companyId,
              accountId: data.accountId,
              statementId: statementPlan?.lineStatementIds.get(
                row.transactionId,
              ),
              importedByUserId: userId,
            })),
          );
        }

        const supplierMatched =
          data.autoMatch && !data.dryRun && keyed.rows.length > 0
            ? await BankReconciliationRepository.matchSupplierPayments(tx, {
                companyId: data.companyId,
                accountId: data.accountId,
                userId,
                transactionIds: keyed.rows.map(
                  ({ transactionId }) => transactionId,
                ),
                supplierByTransaction: data.supplierByTransaction,
              })
            : 0;
        const engineSummary =
          data.autoMatch && !data.dryRun && keyed.rows.length > 0
            ? await runBankAutoMatch(tx, {
                companyId: data.companyId,
                accountId: data.accountId,
                userId,
                transactionIds: keyed.rows.map(
                  ({ transactionId }) => transactionId,
                ),
                dryRun: false,
                adjustmentDescription: (reference) =>
                  t("adjustment.description", { reference }),
                logger,
              })
            : null;
        const learnedBooked =
          data.autoMatch && !data.dryRun && keyed.rows.length > 0
            ? await bookLearnedCounterparties(tx, {
                companyId: data.companyId,
                accountId: data.accountId,
                userId,
                transactionIds: keyed.rows.map(
                  ({ transactionId }) => transactionId,
                ),
                logger,
              })
            : 0;
        const autoMatched = data.autoMatch
          ? supplierMatched + (engineSummary?.matchedCount ?? 0) + learnedBooked
          : undefined;

        return success({
          imported: newRows.length,
          autoMatched,
          skipped:
            keyed.rows.length - newRows.length + keyed.skipped + data.skipped,
          preview: data.dryRun,
          screenedOut: data.screenedOut,
          selectedCompanyId: data.companyId,
          selectedAccountId: data.accountId,
          pdfMetadata: data.pdfMetadata,
          previewRows: data.dryRun
            ? keyed.rows.slice(0, 50).map((row) => ({
                bookedDate: row.bookedDate,
                valueDate: row.valueDate,
                amount: row.amount,
                currency: row.currency,
                description: row.description,
                counterparty: row.counterparty,
                counterpartyIban: row.counterpartyIban,
                transactionId: row.sourceReference ?? undefined,
              }))
            : undefined,
          statementBalances: statementPlan?.periods.map(
            ({ id, isNew, ...balance }) => ({
              ...balance,
              id: data.dryRun ? undefined : id,
              isNew,
            }),
          ),
        });
      });
      if (!persisted.success) {
        return persisted;
      }
      const latestPeriod = persisted.data.statementBalances?.at(-1);
      if (!latestPeriod) {
        return persisted;
      }
      const comparison = await BankStatementRepository.ledgerComparison({
        id: latestPeriod.id ?? crypto.randomUUID(),
        companyId: data.companyId,
        accountId: data.accountId,
        startDate: latestPeriod.startDate,
        endDate: latestPeriod.endDate,
        currency: latestPeriod.currency,
        openingBalance: latestPeriod.openingBalance,
        closingBalance: latestPeriod.closingBalance,
        sourceFormat: data.format === "camt053" ? "camt053" : "mt940",
      });
      return success({
        ...persisted.data,
        statementComparison: {
          id: latestPeriod.id,
          startDate: latestPeriod.startDate,
          endDate: latestPeriod.endDate,
          currency: latestPeriod.currency,
          openingBalance: latestPeriod.openingBalance,
          closingBalance: latestPeriod.closingBalance,
          ...comparison,
        },
      });
    } catch {
      logger.error("Bank statement import failed");
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  static async autoMatchAccount(
    userId: string,
    data: BankAutoMatchRequest,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<BankAutoMatchResponse>> {
    const { t } = scopedTranslation.scopedT(locale);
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
        const account = await BankReconciliationRepository.getBankAccount(
          tx,
          data.companyId,
          data.accountId,
          true,
        );
        if (!account) {
          return fail({
            message: t("errors.notFound.title"),
            errorType: ErrorResponseTypes.NOT_FOUND,
          });
        }
        const summary = await runBankAutoMatch(tx, {
          companyId: data.companyId,
          accountId: data.accountId,
          userId,
          dryRun: data.dryRun,
          adjustmentDescription: (reference) =>
            t("adjustment.description", { reference }),
          logger,
        });
        return success({
          preview: data.dryRun,
          matchedCount: summary.matchedCount,
          invoiceMatches: summary.invoiceMatches,
          billMatches: summary.billMatches,
          journalMatches: summary.journalMatches,
          skippedAmbiguous: summary.skippedAmbiguous,
          items: summary.items,
          selectedAccountId: data.accountId,
        });
      });
    } catch (error) {
      logger.error("Bank auto-match failed", parseError(error));
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  static async listOpen(
    userId: string,
    data: BankListRequest,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<BankListResponse>> {
    const { t } = scopedTranslation.scopedT(locale);
    const { companyId, bookedFrom, bookedThrough } = data;
    const bookingRange =
      bookedFrom || bookedThrough
        ? { from: bookedFrom, through: bookedThrough }
        : undefined;
    const empty = {
      lines: [],
      total: 0,
      currentPage: 1,
      pageCount: 1,
      selectedCompanyId: companyId ?? null,
      selectedAccountId: null,
      selectedAccountName: null,
      selectedCompanyName: null,
      accountStatuses: [],
    };
    if (
      bookingRange &&
      (!companyId ||
        (bookedFrom && bookedThrough && bookedFrom > bookedThrough) ||
        (!data.accountId && data.statementId && data.statementId !== "all"))
    ) {
      return fail({
        message: t("errors.validation.description"),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }
    if (!companyId) {
      return success(empty);
    }
    const auth = await CompanyAuthRepository.requireMember(
      userId,
      companyId,
      CompanyMemberRole.VIEWER,
      logger,
      locale,
    );
    if (!auth.success) {
      return auth;
    }

    try {
      const dateCondition = and(
        bookedFrom ? gte(bankStatementLines.bookedDate, bookedFrom) : undefined,
        bookedThrough
          ? lte(bankStatementLines.bookedDate, bookedThrough)
          : undefined,
      );
      const statusFilter = data.status ?? "open";
      const matched = or(
        isNotNull(bankStatementLines.matchedJournalLineId),
        isNotNull(bankStatementLines.matchedAt),
      );
      const statusCondition =
        statusFilter === "matched"
          ? matched
          : statusFilter === "all"
            ? undefined
            : and(
                isNull(bankStatementLines.matchedJournalLineId),
                isNull(bankStatementLines.matchedAt),
              );
      const companyScope = eq(bankStatementLines.companyId, companyId);
      if (bookingRange && !data.accountId) {
        const [company] = await db
          .select({ name: companies.name })
          .from(companies)
          .where(eq(companies.id, companyId));
        return success({
          ...empty,
          ...(await BankReconciliationRepository.listLines(
            and(companyScope, dateCondition, statusCondition),
            data.page,
          )),
          bookingRange,
          selectedCompanyName: company?.name ?? null,
          canManage: false,
        });
      }

      const accountStatuses = await getCompanyBankAccountStatuses(
        db,
        companyId,
      );
      const canManage = canManageCompanyDocuments(auth.data.role);
      let accountId = data.accountId;
      if (!accountId) {
        if (accountStatuses.length !== 1) {
          const [company] = await db
            .select({ name: companies.name })
            .from(companies)
            .where(eq(companies.id, companyId));
          return success({
            ...empty,
            selectedCompanyId: companyId,
            selectedCompanyName: company?.name ?? null,
            canManage,
            accountStatuses,
          });
        }
        accountId = accountStatuses[0].accountId;
      }
      const account = await BankReconciliationRepository.getBankAccount(
        db,
        companyId,
        accountId,
        false,
      );
      if (!account) {
        return fail({
          message: t("errors.notFound.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }
      const periods = await BankStatementRepository.list(
        db,
        companyId,
        accountId,
      );
      const statement =
        data.statementId && data.statementId !== "all"
          ? periods.find(({ id }) => id === data.statementId)
          : data.statementId === "all" || bookingRange
            ? undefined
            : periods[0];
      if (data.statementId && data.statementId !== "all" && !statement) {
        return fail({
          message: t("errors.notFound.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }
      const accountScope = and(
        companyScope,
        eq(bankStatementLines.accountId, accountId),
        statement
          ? eq(bankStatementLines.statementId, statement.id)
          : undefined,
      );
      const page = await BankReconciliationRepository.listLines(
        and(accountScope, dateCondition, statusCondition),
        data.page,
      );
      const [settings] = canManage
        ? await db
            .select({
              bookedCurrency: bankAccountReconciliationSettings.bookedCurrency,
              foreignCurrency:
                bankAccountReconciliationSettings.foreignCurrency,
              maxFxDifference:
                bankAccountReconciliationSettings.maxFxDifference,
              maxFxBps: bankAccountReconciliationSettings.maxFxBps,
              maxDateDistanceDays:
                bankAccountReconciliationSettings.maxDateDistanceDays,
              gainAccountId: bankAccountReconciliationSettings.gainAccountId,
              lossAccountId: bankAccountReconciliationSettings.lossAccountId,
              feeAccountId: bankAccountReconciliationSettings.feeAccountId,
            })
            .from(bankAccountReconciliationSettings)
            .where(
              and(
                eq(bankAccountReconciliationSettings.companyId, companyId),
                eq(bankAccountReconciliationSettings.accountId, accountId),
              ),
            )
        : [];
      const reconciliationStatus = accountStatuses.find(
        (s) => s.accountId === accountId,
      );
      const [statementCounts] = statement
        ? await db
            .select({
              total: count(),
              matched: sql<number>`count(*) filter (where ${bankStatementLines.matchedAt} is not null or ${bankStatementLines.matchedJournalLineId} is not null)::int`,
            })
            .from(bankStatementLines)
            .where(and(accountScope, dateCondition))
        : [];
      const statementComparison = statement
        ? {
            id: statement.id,
            startDate: statement.startDate,
            endDate: statement.endDate,
            currency: statement.currency,
            openingBalance: statement.openingBalance,
            closingBalance: statement.closingBalance,
            ...(await BankStatementRepository.ledgerComparison(statement)),
          }
        : undefined;
      return success({
        ...page,
        bookingRange,
        selectedCompanyId: companyId,
        selectedAccountId: accountId,
        selectedAccountName: account.name,
        selectedCurrency: account.currency ?? "EUR",
        selectedCompanyName: account.companyName,
        canManage,
        settings,
        reconciliationStatus,
        accountStatuses,
        statementPeriods: periods.map(
          ({
            id,
            startDate,
            endDate,
            currency,
            openingBalance,
            closingBalance,
          }) => ({
            id,
            startDate,
            endDate,
            currency,
            openingBalance,
            closingBalance,
          }),
        ),
        statementComparison,
        statementCounts,
      });
    } catch (error) {
      logger.error("Bank line listing failed", parseError(error));
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  private static async listLines(
    where: SQL | undefined,
    page: number,
  ): Promise<
    Pick<BankListResponse, "lines" | "total" | "currentPage" | "pageCount">
  > {
    // Bank evidence remains in the close collection after its account is archived.
    const accountOwnership = and(
      eq(accountNodes.id, bankStatementLines.accountId),
      eq(accountNodes.companyId, bankStatementLines.companyId),
    );
    const [{ total }] = await db
      .select({ total: count() })
      .from(bankStatementLines)
      .innerJoin(accountNodes, accountOwnership)
      .where(where);
    const pageSize = BankReconciliationRepository.pageSize;
    const { currentPage, pageCount } = documentPage(total, page, pageSize);
    const rows = await db
      .select({
        id: bankStatementLines.id,
        transactionId: bankStatementLines.transactionId,
        bookedDate: bankStatementLines.bookedDate,
        accountName: accountNodes.name,
        amount: bankStatementLines.amount,
        currency: bankStatementLines.currency,
        statementId: bankStatementLines.statementId,
        counterparty: bankStatementLines.counterparty,
        description: bankStatementLines.description,
        matchKind: bankStatementLines.matchKind,
        matchedAt: bankStatementLines.matchedAt,
        isMatched: sql<boolean>`(${bankStatementLines.matchedJournalLineId} is not null or ${bankStatementLines.matchedAt} is not null)`,
      })
      .from(bankStatementLines)
      .innerJoin(accountNodes, accountOwnership)
      .where(where)
      .orderBy(asc(bankStatementLines.bookedDate), asc(bankStatementLines.id))
      .limit(pageSize)
      .offset((currentPage - 1) * pageSize);
    return {
      lines: rows.map((row) => ({
        ...row,
        matchedAt: row.matchedAt?.toISOString() ?? null,
      })),
      total,
      currentPage,
      pageCount,
    };
  }

  static async findCandidates(
    userId: string,
    data: BankCandidatesRequest,
    path: BankCandidatesPath,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<BankCandidatesResponse>> {
    const { t } = scopedTranslation.scopedT(locale);
    const auth = await CompanyAuthRepository.requireMember(
      userId,
      data.companyId,
      CompanyMemberRole.VIEWER,
      logger,
      locale,
    );
    if (!auth.success) {
      return auth;
    }

    try {
      const [line] = await db
        .select()
        .from(bankStatementLines)
        .where(
          and(
            eq(bankStatementLines.id, path.lineId),
            eq(bankStatementLines.companyId, data.companyId),
          ),
        )
        .limit(1);
      if (
        !line ||
        !(await BankReconciliationRepository.getBankAccount(
          db,
          data.companyId,
          line.accountId,
          false,
        ))
      ) {
        return fail({
          message: t("errors.notFound.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }
      const [settings] = await db
        .select()
        .from(bankAccountReconciliationSettings)
        .where(
          and(
            eq(bankAccountReconciliationSettings.accountId, line.accountId),
            eq(bankAccountReconciliationSettings.companyId, line.companyId),
          ),
        );
      const [company] = await db
        .select({ currency: companies.currency })
        .from(companies)
        .where(eq(companies.id, line.companyId));
      const withAdjustments =
        settings &&
        company?.currency === line.currency &&
        (settings.foreignCurrency || (settings.feeAccountId && line.feeAmount));
      const interval = (settings?.maxDateDistanceDays ?? 0) * 86_400_000;
      const booked = new Date(line.bookedDate).getTime();
      const candidates = line.matchedJournalLineId
        ? []
        : await db
            .select({
              id: journalEntryLines.id,
              entryNumber: journalEntries.entryNumber,
              description: sql<string>`coalesce(${journalEntryLines.description}, ${journalEntries.description})`,
              journalDate: journalEntries.date,
              sign: journalEntryLines.type,
              amount: journalEntryLines.amount,
              sourceId: journalEntries.sourceId,
              sourceType: journalEntries.sourceType,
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
            .where(
              and(
                BankReconciliationRepository.matchingCriteria(line, false),
                isNull(bankStatementLines.id),
                or(
                  BankReconciliationRepository.matchingCriteria(line),
                  withAdjustments
                    ? and(
                        inArray(journalEntries.sourceType, [
                          JournalSourceType.AR_PAYMENT,
                          JournalSourceType.AP_PAYMENT,
                        ]),
                        gte(journalEntries.date, new Date(booked - interval)),
                        lt(
                          journalEntries.date,
                          new Date(booked + interval + 86_400_000),
                        ),
                      )
                    : undefined,
                ),
              ),
            )
            .orderBy(
              sql`abs((case when ${journalEntryLines.type} = ${LineType.DEBIT} then ${journalEntryLines.amount} else -${journalEntryLines.amount} end) - ${line.amount}::numeric)`,
              sql`abs(${journalEntries.date}::date - ${line.bookedDate}::date)`,
              asc(journalEntries.date),
              asc(journalEntryLines.id),
            )
            .limit(50);
      const matched = await Promise.all(
        candidates.map(async (candidate) => {
          const carrying = `${candidate.sign === LineType.CREDIT ? "-" : ""}${candidate.amount.toFixed(4)}`;
          const document =
            carrying !== line.amount && withAdjustments
              ? await getBankPaymentBasis(db, line.companyId, candidate)
              : undefined;
          const plan = planBankMatch({
            ...line,
            carrying,
            booked: line.amount,
            carryingDate: candidate.journalDate,
            settings,
            document,
          });
          const dayDistance = Math.round(
            dateDistanceDays(line.bookedDate, candidate.journalDate),
          );
          return plan
            ? {
                id: candidate.id,
                entryNumber: candidate.entryNumber,
                description: candidate.description,
                journalDate: candidate.journalDate,
                kind: plan.kind,
                fee: Number(plan.fee) / 10_000,
                fx: Number(plan.fx) / 10_000,
                dayDistance,
                reasons: matchReasons({
                  amount: carrying === line.amount,
                  dayDistance,
                  lineTexts: [line.counterparty, line.description],
                  candidateTexts: [candidate.description],
                }),
              }
            : null;
        }),
      );
      const matches = matched.filter((row) => row !== null);

      const splitsRows = await db
        .select()
        .from(bankStatementLineSplits)
        .where(eq(bankStatementLineSplits.bankStatementLineId, line.id))
        .orderBy(asc(bankStatementLineSplits.createdAt));
      const splits = splitsRows.map((row) => ({
        id: row.id,
        targetType: row.targetType,
        targetId:
          row.journalLineId ??
          row.invoiceId ??
          row.billId ??
          row.accountId ??
          row.id,
        amount: row.amount,
        description: row.description,
        createdJournalEntryId: row.createdJournalEntryId,
      }));

      const documentCandidates: Array<{
        id: string;
        documentType: "invoice" | "bill";
        documentNumber: string;
        counterpartyName: string;
        openAmount: string;
        currency: string;
        dueDate: string | null;
        reasons: MatchReason[];
      }> = [];
      if (!line.matchedJournalLineId && !line.matchedAt) {
        const balanceParts = getInvoiceOpenBalanceParts(
          db,
          line.companyId,
          line.currency,
        );
        const openInvoices = await db
          .select({
            id: paymentInvoices.id,
            invoiceNumber: paymentInvoices.invoiceNumber,
            providerInvoiceId: paymentInvoices.providerInvoiceId,
            currency: paymentInvoices.currency,
            dueDate: paymentInvoices.dueDate,
            metadata: paymentInvoices.metadata,
            openAmount: balanceParts.openAmount,
          })
          .from(paymentInvoices)
          .leftJoin(balanceParts.payments, balanceParts.paymentJoin)
          .leftJoin(balanceParts.credits, balanceParts.creditJoin)
          .where(
            and(
              eq(paymentInvoices.companyId, line.companyId),
              eq(paymentInvoices.status, InvoiceStatus.OPEN),
              sql`${paymentInvoices.currency} = ${line.currency}`,
            ),
          )
          .limit(30);
        for (const inv of openInvoices) {
          const openCents = Math.round(Number(inv.openAmount) * 100);
          if (openCents <= 0) {
            continue;
          }
          const customerName =
            typeof inv.metadata === "object" &&
            inv.metadata !== null &&
            "customerName" in inv.metadata &&
            typeof inv.metadata.customerName === "string"
              ? inv.metadata.customerName
              : "";
          const documentNumber = inv.invoiceNumber ?? inv.providerInvoiceId;
          documentCandidates.push({
            id: inv.id,
            documentType: "invoice",
            documentNumber,
            counterpartyName: customerName,
            openAmount: (openCents / 100).toFixed(4),
            currency: inv.currency,
            dueDate: inv.dueDate?.toISOString().slice(0, 10) ?? null,
            reasons: matchReasons({
              amount: openCents === Math.round(Number(line.amount) * 100),
              dayDistance: inv.dueDate
                ? dateDistanceDays(line.bookedDate, inv.dueDate)
                : undefined,
              lineTexts: [line.counterparty, line.description],
              candidateTexts: [customerName],
              reference: documentNumber,
            }),
          });
        }

        // Approved bills only (they carry the AP liability), offered at what
        // partial payments, splits and credit notes left open.
        const billPayments = getBillPaymentsSubquery(
          db,
          line.companyId,
          line.currency,
        );
        const openBills = await db
          .select({
            id: paymentBills.id,
            billNumber: paymentBills.billNumber,
            supplierName: paymentBills.supplierName,
            total: paymentBills.total,
            paid: sql<string>`coalesce(${billPayments.paid}, 0)`,
            currency: paymentBills.currency,
            dueDate: paymentBills.dueDate,
          })
          .from(paymentBills)
          .leftJoin(
            billPayments,
            sql`${billPayments.billId} = ${paymentBills.id}`,
          )
          .where(
            and(
              eq(paymentBills.companyId, line.companyId),
              eq(paymentBills.status, BillStatus.APPROVED),
              sql`${paymentBills.currency} = ${line.currency}`,
            ),
          )
          .limit(30);
        for (const row of openBills) {
          const open =
            Math.round(row.total * 10_000) -
            Math.round(Number(row.paid) * 10_000);
          if (open <= 0) {
            continue;
          }
          const bill = { ...row, total: open / 10_000 };
          documentCandidates.push({
            id: bill.id,
            documentType: "bill",
            documentNumber: bill.billNumber ?? bill.id,
            counterpartyName: bill.supplierName ?? "",
            openAmount: bill.total.toFixed(4),
            currency: bill.currency,
            dueDate: bill.dueDate?.toISOString().slice(0, 10) ?? null,
            reasons: matchReasons({
              amount:
                Math.round(bill.total * 100) ===
                Math.round(-Number(line.amount) * 100),
              dayDistance: bill.dueDate
                ? dateDistanceDays(line.bookedDate, bill.dueDate)
                : undefined,
              lineTexts: [line.counterparty, line.description],
              candidateTexts: [bill.supplierName],
              reference: bill.billNumber,
            }),
          });
        }
        // Strongest evidence first: the row the reconciliation screen preselects.
        const incoming = Number(line.amount) > 0;
        documentCandidates.sort(
          (left, right) =>
            reasonScore(
              right.reasons,
              right.documentType === "invoice",
              incoming,
            ) -
            reasonScore(
              left.reasons,
              left.documentType === "invoice",
              incoming,
            ),
        );
      }

      const canMatch = canManageCompanyDocuments(auth.data.role);
      const accounts =
        data.includeAccounts &&
        canMatch &&
        !line.matchedAt &&
        !line.matchedJournalLineId
          ? await db
              .select({
                id: accountNodes.id,
                code: accountNodes.code,
                name: accountNodes.name,
              })
              .from(accountNodes)
              .where(
                and(
                  eq(accountNodes.companyId, line.companyId),
                  eq(accountNodes.isActive, true),
                  eq(accountNodes.isPostable, true),
                  ne(accountNodes.id, line.accountId),
                ),
              )
              .orderBy(asc(accountNodes.code))
          : undefined;
      return success({
        statementLine: {
          id: line.id,
          accountId: line.accountId,
          transactionId: line.transactionId,
          bookedDate: line.bookedDate,
          amount: line.amount,
          currency: line.currency,
          statementId: line.statementId,
          valueDate: line.valueDate,
          nativeAmount: line.nativeAmount,
          nativeCurrency: line.nativeCurrency,
          feeAmount: line.feeAmount,
          feeCurrency: line.feeCurrency,
          description: line.description,
          counterparty: line.counterparty,
          supplierBillId: line.supplierBillId,
          adjustmentJournalEntryId: line.adjustmentJournalEntryId,
          matchKind: line.matchKind,
          matchedAt: line.matchedAt?.toISOString() ?? null,
        },
        matches,
        documentCandidates,
        accounts,
        splits,
        selectedCompanyId: line.companyId,
        matchedJournalLineId: line.matchedJournalLineId,
        matchedAt: line.matchedAt?.toISOString() ?? null,
        canMatch,
      });
    } catch (error) {
      logger.error("Bank match candidates failed", parseError(error));
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  static async match(
    userId: string,
    data: BankMatchRequest,
    path: BankMatchPath,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<BankMatchResponse>> {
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
        if (!access?.canManage) {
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
              eq(bankStatementLines.id, path.lineId),
              eq(bankStatementLines.companyId, data.companyId),
            ),
          )
          .limit(1)
          .for("update");
        if (
          !company ||
          !line ||
          !(await BankReconciliationRepository.getBankAccount(
            tx,
            data.companyId,
            line.accountId,
            true,
          ))
        ) {
          return fail({
            message: t("errors.notFound.title"),
            errorType: ErrorResponseTypes.NOT_FOUND,
          });
        }
        if (
          line.matchedJournalLineId === data.journalLineId &&
          line.matchedAt
        ) {
          return success({
            matchedJournalLineId: line.matchedJournalLineId,
            adjustmentJournalEntryId: line.adjustmentJournalEntryId,
            matchKind: line.matchKind ?? "exact",
            selectedAccountId: line.accountId,
            matchedAt: line.matchedAt,
          });
        }
        if (line.matchedJournalLineId) {
          return fail({
            message: t("ui.alreadyMatched"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }

        const [settings] = await tx
          .select()
          .from(bankAccountReconciliationSettings)
          .where(
            and(
              eq(bankAccountReconciliationSettings.accountId, line.accountId),
              eq(bankAccountReconciliationSettings.companyId, line.companyId),
            ),
          )
          .for("share");
        const [candidate] = await tx
          .select({
            id: journalEntryLines.id,
            sign: journalEntryLines.type,
            amount: journalEntryLines.amount,
            date: journalEntries.date,
            sourceId: journalEntries.sourceId,
            sourceType: journalEntries.sourceType,
          })
          .from(journalEntryLines)
          .innerJoin(
            journalEntries,
            eq(journalEntries.id, journalEntryLines.journalEntryId),
          )
          .where(
            and(
              eq(journalEntryLines.id, data.journalLineId),
              BankReconciliationRepository.matchingCriteria(line, false),
            ),
          )
          .limit(1)
          .for("share");

        const carrying = candidate
          ? `${candidate.sign === LineType.CREDIT ? "-" : ""}${candidate.amount.toFixed(4)}`
          : "";
        const document =
          candidate &&
          carrying !== line.amount &&
          company.currency === line.currency
            ? await getBankPaymentBasis(tx, line.companyId, candidate)
            : undefined;
        const plan = candidate
          ? planBankMatch({
              ...line,
              booked: line.amount,
              carrying,
              carryingDate: candidate.date,
              settings,
              document,
            })
          : null;
        if (!candidate || !plan) {
          return fail({
            message: t("check.journalMatch"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        const [alreadyMatched] = await tx
          .select({ id: bankStatementLines.id })
          .from(bankStatementLines)
          .where(
            eq(bankStatementLines.matchedJournalLineId, data.journalLineId),
          )
          .limit(1);
        if (alreadyMatched) {
          return fail({
            message: t("check.journalTaken"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }
        const adjustmentJournalEntryId =
          plan.kind !== "exact" && settings
            ? await postBankAdjustment(
                tx,
                line,
                settings,
                plan,
                userId,
                t("adjustment.description", { reference: line.transactionId }),
                logger,
              )
            : null;
        if (plan.kind !== "exact" && !adjustmentJournalEntryId) {
          return fail({
            message: t("adjustment.unavailable"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }
        const matchedAt = new Date();
        await tx
          .update(bankStatementLines)
          .set({
            matchedAt,
            matchedByUserId: userId,
            matchedJournalLineId: candidate.id,
            adjustmentJournalEntryId,
            matchKind: plan.kind,
          })
          .where(eq(bankStatementLines.id, line.id));
        return success({
          matchedJournalLineId: candidate.id,
          adjustmentJournalEntryId,
          matchKind: plan.kind,
          selectedAccountId: line.accountId,
          matchedAt,
        });
      });
    } catch (error) {
      logger.error("Bank match confirmation failed", parseError(error));
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  private static async matchSupplierPayments(
    tx: LedgerTransaction,
    scope: {
      companyId: string;
      accountId: string;
      userId: string;
      transactionIds: string[];
      supplierByTransaction?: ReadonlyMap<string, string>;
    },
  ): Promise<number> {
    const lines = await tx
      .select()
      .from(bankStatementLines)
      .where(
        and(
          eq(bankStatementLines.companyId, scope.companyId),
          eq(bankStatementLines.accountId, scope.accountId),
          inArray(bankStatementLines.transactionId, scope.transactionIds),
          isNull(bankStatementLines.matchedJournalLineId),
          lt(bankStatementLines.amount, "0"),
        ),
      )
      .orderBy(bankStatementLines.id)
      .for("update");
    let confirmed = 0;
    for (const line of lines) {
      const name = line.counterparty?.trim().toLowerCase();
      // A rule the owner saved for this descriptor (e.g. "UAI") names the supplier directly.
      const assigned = scope.supplierByTransaction?.get(line.transactionId);
      const booked = bankUnits(line.amount);
      const native = line.nativeAmount && bankUnits(line.nativeAmount);
      if (
        (!name && !assigned) ||
        !booked ||
        line.feeAmount !== null ||
        (line.nativeAmount && (!native || !line.nativeCurrency))
      ) {
        continue;
      }
      const [otherStatement] = await tx
        .select({ id: bankStatementLines.id })
        .from(bankStatementLines)
        .where(
          and(
            ne(bankStatementLines.id, line.id),
            eq(bankStatementLines.companyId, scope.companyId),
            eq(bankStatementLines.accountId, scope.accountId),
            eq(bankStatementLines.bookedDate, line.bookedDate),
            eq(bankStatementLines.amount, line.amount),
            eq(bankStatementLines.currency, line.currency),
            isNull(bankStatementLines.matchedJournalLineId),
            name
              ? sql`lower(btrim(${bankStatementLines.counterparty})) = ${name}`
              : isNull(bankStatementLines.counterparty),
          ),
        )
        .limit(1);
      if (otherStatement) {
        continue;
      }
      const [vendor, ambiguous] = await tx
        .select({ id: contactPartners.id })
        .from(contactPartners)
        .where(
          and(
            eq(contactPartners.companyId, scope.companyId),
            eq(contactPartners.isVendor, true),
            eq(contactPartners.isActive, true),
            assigned
              ? eq(contactPartners.id, assigned)
              : sql`lower(btrim(${contactPartners.name})) = ${name}`,
          ),
        )
        .limit(2);
      if (!vendor || ambiguous) {
        continue;
      }

      const documentedCurrency = line.nativeCurrency ?? line.currency;
      const documentedAmount = Math.abs(Number(native || booked)) / 10_000;
      const [candidate, multiple] = await tx
        .select({ id: journalEntryLines.id })
        .from(journalEntryLines)
        .innerJoin(
          journalEntries,
          eq(journalEntries.id, journalEntryLines.journalEntryId),
        )
        .innerJoin(
          paymentBills,
          and(
            eq(journalEntries.sourceType, JournalSourceType.AP_PAYMENT),
            eq(paymentBills.id, journalEntries.sourceId),
            eq(paymentBills.companyId, scope.companyId),
            eq(paymentBills.status, BillStatus.PAID),
          ),
        )
        .leftJoin(
          bankStatementLines,
          eq(bankStatementLines.matchedJournalLineId, journalEntryLines.id),
        )
        .where(
          and(
            BankReconciliationRepository.matchingCriteria(line),
            isNull(bankStatementLines.id),
            sql`${paymentBills.currency} = ${documentedCurrency}`,
            eq(paymentBills.total, documentedAmount),
            sql`${paymentBills.metadata}->>'vendorId' = ${vendor.id}`,
            sql`${journalEntries.date}::date = ${line.bookedDate}::date`,
          ),
        )
        .limit(2);

      if (candidate && !multiple) {
        await tx
          .update(bankStatementLines)
          .set({
            matchedJournalLineId: candidate.id,
            matchedByUserId: scope.userId,
            matchedAt: new Date(),
            matchKind: "exact",
          })
          .where(eq(bankStatementLines.id, line.id));
        confirmed++;
      }
    }
    return confirmed;
  }

  private static async getBankAccount(
    client: Pick<typeof db, "select">,
    companyId: string,
    accountId: string,
    lock: boolean,
  ): Promise<
    { name: string; companyName: string; currency: string | null } | undefined
  > {
    const query = client
      .select({
        name: accountNodes.name,
        companyName: companies.name,
        currency: sql<
          string | null
        >`coalesce(${bankAccountReconciliationSettings.bookedCurrency}, ${companies.currency})`,
      })
      .from(accountNodes)
      .innerJoin(companies, eq(companies.id, accountNodes.companyId))
      .leftJoin(
        bankAccountReconciliationSettings,
        and(
          eq(bankAccountReconciliationSettings.accountId, accountNodes.id),
          eq(bankAccountReconciliationSettings.companyId, companyId),
        ),
      )
      .where(
        and(
          eq(companies.isActive, true),
          eq(accountNodes.companyId, companyId),
          eq(accountNodes.id, accountId),
          eq(accountNodes.subtype, AccountSubtype.BANK),
          eq(accountNodes.isActive, true),
          eq(accountNodes.isPostable, true),
        ),
      )
      .limit(1);
    const [account] = lock
      ? await query.for("share", { of: accountNodes })
      : await query;
    return account;
  }

  private static matchingCriteria(
    bankLine: Pick<
      typeof bankStatementLines.$inferSelect,
      "companyId" | "accountId" | "amount" | "currency"
    >,
    exact = true,
  ): SQL | undefined {
    return and(
      eq(journalEntries.companyId, bankLine.companyId),
      eq(journalEntries.status, JournalEntryStatus.POSTED),
      ne(journalEntries.sourceType, JournalSourceType.BANK_RECONCILIATION),
      isNull(journalEntries.reversedById),
      eq(journalEntryLines.accountId, bankLine.accountId),
      eq(journalEntryLines.currency, bankLine.currency),
      inArray(journalEntryLines.type, [LineType.DEBIT, LineType.CREDIT]),
      gt(journalEntryLines.amount, 0),
      exact
        ? sql`(case when ${journalEntryLines.type} = ${LineType.DEBIT} then ${journalEntryLines.amount} else -${journalEntryLines.amount} end) = ${bankLine.amount}::numeric`
        : undefined,
    );
  }
}
