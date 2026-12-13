import "server-only";

import { and, count, desc, eq, gte, inArray, lt, lte, sql } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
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
  accountingDimensions,
  journalLineDimensions,
} from "@/chart-of-accounts/dimensions/db";
import {
  AccountType,
  ledgerEntryStatuses,
  LineType,
} from "@/chart-of-accounts/enum";
import { findLedgerReportCompany } from "@/chart-of-accounts/shared/report-currency";
import {
  excludeAnnualClosingJournals,
  excludeAnnualOpeningBridgeLines,
} from "@/chart-of-accounts/year-end/report-ledger";
import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";
import { excludePeriodClosing } from "@/finance/supplier-evidence/monthly";

import { financeBudgetLines, financeBudgets } from "../db";
import { scopedTranslation } from "../i18n";
import {
  type ActualMonthlyAccountInput,
  buildBudgetDateWindow,
  computeBudgetVariance,
} from "../model";
import type {
  BudgetVarianceRequest,
  BudgetVarianceResponse,
} from "./definition";

export class BudgetVarianceRepository {
  static async getVariance(
    data: BudgetVarianceRequest,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<BudgetVarianceResponse>> {
    const { t } = scopedTranslation.scopedT(locale);

    if (data.companyId) {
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
    }

    try {
      const company = await findLedgerReportCompany(userId, data.companyId);
      if (!company) {
        return fail({
          message: t("widget.selectCompany"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }

      if (!data.companyId) {
        const auth = await CompanyAuthRepository.requireMember(
          userId,
          company.id,
          CompanyMemberRole.VIEWER,
          logger,
          locale,
        );
        if (!auth.success) {
          return auth;
        }
      }

      const fromMonth = data.fromMonth ?? 1;
      const toMonth = data.toMonth ?? 12;
      if (fromMonth > toMonth) {
        return fail({
          message: t("validation.invalidMonthRange"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }

      const txResult = await db.transaction(
        async (tx): Promise<ResponseType<BudgetVarianceResponse>> => {
          const companyBudgets = await tx
            .select({
              id: financeBudgets.id,
              companyId: financeBudgets.companyId,
              name: financeBudgets.name,
              fiscalYear: financeBudgets.fiscalYear,
              currency: financeBudgets.currency,
              status: financeBudgets.status,
              dimensionId: financeBudgets.dimensionId,
              dimensionCode: accountingDimensions.code,
              dimensionName: accountingDimensions.name,
            })
            .from(financeBudgets)
            .leftJoin(
              accountingDimensions,
              eq(financeBudgets.dimensionId, accountingDimensions.id),
            )
            .where(eq(financeBudgets.companyId, company.id))
            .orderBy(
              desc(financeBudgets.fiscalYear),
              desc(financeBudgets.createdAt),
            );

          const availableBudgets = companyBudgets.map((b) => ({
            id: b.id,
            name: b.name,
            fiscalYear: b.fiscalYear,
            currency: b.currency,
            status: b.status,
            dimensionCode: b.dimensionCode,
          }));

          let selectedBudget = data.budgetId
            ? companyBudgets.find((b) => b.id === data.budgetId)
            : (companyBudgets.find((b) => b.status === "ACTIVE") ??
              companyBudgets[0]);

          if (data.budgetId && !selectedBudget) {
            const [foreignCheck] = await tx
              .select({ companyId: financeBudgets.companyId })
              .from(financeBudgets)
              .where(eq(financeBudgets.id, data.budgetId))
              .limit(1);
            if (foreignCheck && foreignCheck.companyId !== company.id) {
              return fail({
                message: t("validation.foreignResource"),
                errorType: ErrorResponseTypes.FORBIDDEN,
              });
            }
            return fail({
              message: t("validation.budgetNotFound"),
              errorType: ErrorResponseTypes.NOT_FOUND,
            });
          }

          if (!selectedBudget) {
            return success({
              reportCompanyId: company.id,
              reportCompanyName: company.name,
              reportCurrency: (company.currency ?? "EUR").toUpperCase(),
              budgetIdOut: null,
              budgetName: null,
              fiscalYear: null,
              budgetStatus: null,
              dimensionId: null,
              dimensionCode: null,
              dimensionName: null,
              fromMonthOut: fromMonth,
              toMonthOut: toMonth,
              fromDate: null,
              toDate: null,
              totalBudgetRevenue: 0,
              totalActualRevenue: 0,
              revenueVariance: 0,
              revenueVariancePercent: null,
              totalBudgetExpenses: 0,
              totalActualExpenses: 0,
              expenseVariance: 0,
              expenseVariancePercent: null,
              budgetNetProfit: 0,
              actualNetProfit: 0,
              netProfitVariance: 0,
              netProfitVariancePercent: null,
              overBudgetCount: 0,
              underTargetCount: 0,
              excludedOtherCurrencyLinesCount: 0,
              lines: [],
              monthlyTotals: [],
              availableBudgets,
            });
          }

          const budget = selectedBudget;
          const { fromDate, toDate } = buildBudgetDateWindow(
            budget.fiscalYear,
            fromMonth,
            toMonth,
          );
          const windowStart = new Date(
            Date.UTC(budget.fiscalYear, fromMonth - 1, 1),
          );
          const windowEndExclusive = new Date(
            Date.UTC(budget.fiscalYear, toMonth, 1),
          );

          const budgetLines = await tx
            .select({
              accountId: financeBudgetLines.accountId,
              code: accountNodes.code,
              name: accountNodes.name,
              accountType: accountNodes.type,
              month: financeBudgetLines.month,
              budgetAmount: financeBudgetLines.budgetAmount,
            })
            .from(financeBudgetLines)
            .innerJoin(
              accountNodes,
              eq(financeBudgetLines.accountId, accountNodes.id),
            )
            .where(
              and(
                eq(financeBudgetLines.companyId, company.id),
                eq(financeBudgetLines.budgetId, budget.id),
                gte(financeBudgetLines.month, fromMonth),
                lte(financeBudgetLines.month, toMonth),
              ),
            );

          const baseGlConditions = [
            eq(journalEntries.companyId, company.id),
            eq(accountNodes.companyId, company.id),
            inArray(journalEntries.status, ledgerEntryStatuses),
            excludePeriodClosing(),
            excludeAnnualClosingJournals(),
            excludeAnnualOpeningBridgeLines(),
            gte(journalEntries.date, windowStart),
            lt(journalEntries.date, windowEndExclusive),
            inArray(accountNodes.type, [
              AccountType.REVENUE,
              AccountType.EXPENSE,
            ]),
          ];

          const currencyMatch = sql`(${journalEntryLines.currency} = ${budget.currency} or (${journalEntryLines.functionalCurrency} = ${budget.currency} and ${journalEntryLines.functionalAmount} is not null))`;
          const currencyMismatch = sql`not (${currencyMatch})`;
          const monthExpr = sql<number>`extract(month from ${journalEntries.date})::int`;

          let actualRows: ActualMonthlyAccountInput[];
          let excludedCount = 0;

          if (budget.dimensionId) {
            const dimId = budget.dimensionId;
            const allocEffectiveAmount = sql`case when ${journalEntryLines.currency} = ${budget.currency} then ${journalLineDimensions.amount} else (${journalEntryLines.functionalAmount} * ${journalLineDimensions.percentage} / 100.0) end`;
            const debitUnitsExpr = sql<string>`(
              sum(case
                when ${journalEntryLines.type} = ${LineType.DEBIT} then ${allocEffectiveAmount}
                when ${journalEntryLines.type} = ${LineType.CREDIT} then -${allocEffectiveAmount}
                else 0 end) * 10000
            )::numeric(30, 0)`;

            const [grouped, excludedRow] = await Promise.all([
              tx
                .select({
                  accountId: accountNodes.id,
                  code: accountNodes.code,
                  name: accountNodes.name,
                  accountType: accountNodes.type,
                  month: monthExpr,
                  debitUnits: debitUnitsExpr,
                })
                .from(journalLineDimensions)
                .innerJoin(
                  journalEntryLines,
                  eq(
                    journalLineDimensions.journalEntryLineId,
                    journalEntryLines.id,
                  ),
                )
                .innerJoin(
                  journalEntries,
                  eq(journalEntryLines.journalEntryId, journalEntries.id),
                )
                .innerJoin(
                  accountNodes,
                  eq(journalEntryLines.accountId, accountNodes.id),
                )
                .where(
                  and(
                    ...baseGlConditions,
                    eq(journalLineDimensions.companyId, company.id),
                    eq(journalLineDimensions.dimensionId, dimId),
                    currencyMatch,
                  ),
                )
                .groupBy(
                  accountNodes.id,
                  accountNodes.code,
                  accountNodes.name,
                  accountNodes.type,
                  monthExpr,
                ),
              tx
                .select({ total: count() })
                .from(journalLineDimensions)
                .innerJoin(
                  journalEntryLines,
                  eq(
                    journalLineDimensions.journalEntryLineId,
                    journalEntryLines.id,
                  ),
                )
                .innerJoin(
                  journalEntries,
                  eq(journalEntryLines.journalEntryId, journalEntries.id),
                )
                .innerJoin(
                  accountNodes,
                  eq(journalEntryLines.accountId, accountNodes.id),
                )
                .where(
                  and(
                    ...baseGlConditions,
                    eq(journalLineDimensions.companyId, company.id),
                    eq(journalLineDimensions.dimensionId, dimId),
                    currencyMismatch,
                  ),
                ),
            ]);

            excludedCount = excludedRow[0]?.total ?? 0;
            actualRows = grouped.map((row) => {
              const debit = BigInt(row.debitUnits);
              const isRevenue = row.accountType === AccountType.REVENUE;
              return {
                accountId: row.accountId,
                code: row.code,
                name: row.name,
                accountType: row.accountType,
                month: row.month,
                pnlUnits: isRevenue ? -debit : debit,
              };
            });
          } else {
            const effectiveAmount = sql`case when ${journalEntryLines.currency} = ${budget.currency} then ${journalEntryLines.amount} else ${journalEntryLines.functionalAmount} end`;
            const debitUnitsExpr = sql<string>`(
              sum(case
                when ${journalEntryLines.type} = ${LineType.DEBIT} then ${effectiveAmount}
                when ${journalEntryLines.type} = ${LineType.CREDIT} then -${effectiveAmount}
                else 0 end) * 10000
            )::numeric(30, 0)`;

            const [grouped, excludedRow] = await Promise.all([
              tx
                .select({
                  accountId: accountNodes.id,
                  code: accountNodes.code,
                  name: accountNodes.name,
                  accountType: accountNodes.type,
                  month: monthExpr,
                  debitUnits: debitUnitsExpr,
                })
                .from(journalEntryLines)
                .innerJoin(
                  journalEntries,
                  eq(journalEntryLines.journalEntryId, journalEntries.id),
                )
                .innerJoin(
                  accountNodes,
                  eq(journalEntryLines.accountId, accountNodes.id),
                )
                .where(and(...baseGlConditions, currencyMatch))
                .groupBy(
                  accountNodes.id,
                  accountNodes.code,
                  accountNodes.name,
                  accountNodes.type,
                  monthExpr,
                ),
              tx
                .select({ total: count() })
                .from(journalEntryLines)
                .innerJoin(
                  journalEntries,
                  eq(journalEntryLines.journalEntryId, journalEntries.id),
                )
                .innerJoin(
                  accountNodes,
                  eq(journalEntryLines.accountId, accountNodes.id),
                )
                .where(and(...baseGlConditions, currencyMismatch)),
            ]);

            excludedCount = excludedRow[0]?.total ?? 0;
            actualRows = grouped.map((row) => {
              const debit = BigInt(row.debitUnits);
              const isRevenue = row.accountType === AccountType.REVENUE;
              return {
                accountId: row.accountId,
                code: row.code,
                name: row.name,
                accountType: row.accountType,
                month: row.month,
                pnlUnits: isRevenue ? -debit : debit,
              };
            });
          }

          const computed = computeBudgetVariance({
            fromMonth,
            toMonth,
            budgetLines,
            actualRows,
          });

          return success({
            reportCompanyId: company.id,
            reportCompanyName: company.name,
            reportCurrency: budget.currency,
            budgetIdOut: budget.id,
            budgetName: budget.name,
            fiscalYear: budget.fiscalYear,
            budgetStatus: budget.status,
            dimensionId: budget.dimensionId,
            dimensionCode: budget.dimensionCode,
            dimensionName: budget.dimensionName,
            fromMonthOut: fromMonth,
            toMonthOut: toMonth,
            fromDate,
            toDate,
            ...computed,
            excludedOtherCurrencyLinesCount: excludedCount,
            availableBudgets,
          });
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );

      return txResult;
    } catch (error) {
      logger.error("Error computing budget variance report", parseError(error));
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
