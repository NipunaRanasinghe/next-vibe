/**
 * Expense Line Add Repository
 * Validates account, dimension and project against the company, takes the
 * VAT out of the gross amount and recomputes the report totals. A line
 * booked on a project without its own dimension takes the project's active
 * dimension, so the cost shows on the project in the P&L by dimension.
 */

import "server-only";

import { and, eq, sql } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  type ResponseType,
} from "next-vibe/core/route/response.schema";
import type { EndpointLogger } from "next-vibe/logger/types";

import { accountNodes } from "@/chart-of-accounts/db";
import { accountingDimensions } from "@/chart-of-accounts/dimensions/db";
import { AccountType } from "@/chart-of-accounts/enum";
import { projects } from "@/projects/db";

import { expenseLines } from "../../../../db";
import { expensesFail } from "../../../../shared/access";
import {
  requireEditable,
  summaryResult,
  withReportForWrite,
} from "../../../../shared/actions";
import { isoDay } from "../../../../shared/definition-shared";
import {
  fromCents,
  lineTaxCents,
  refreshReportTotals,
} from "../../../../shared/report";
import type {
  ExpenseLineAddRequestOutput,
  ExpenseLineAddResponseOutput,
} from "./definition";

export class ExpenseLineAddRepository {
  static async run(
    reportId: string,
    data: ExpenseLineAddRequestOutput,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<ExpenseLineAddResponseOutput>> {
    return withReportForWrite(
      reportId,
      userId,
      logger,
      locale,
      "add a line to",
      async (tx, access) => {
        const { report } = access;
        const editable = await requireEditable(tx, access, locale);
        if (!editable.success) {
          return editable;
        }
        if (data.accountId) {
          const [account] = await tx
            .select({ id: accountNodes.id })
            .from(accountNodes)
            .where(
              and(
                eq(accountNodes.id, data.accountId),
                eq(accountNodes.companyId, report.companyId),
                eq(accountNodes.type, AccountType.EXPENSE),
                eq(accountNodes.isActive, true),
                eq(accountNodes.isPostable, true),
              ),
            )
            .limit(1);
          if (!account) {
            return expensesFail(
              locale,
              "errors.accountInvalid",
              ErrorResponseTypes.VALIDATION_ERROR,
            );
          }
        }
        if (data.dimensionId) {
          const [dimension] = await tx
            .select({ id: accountingDimensions.id })
            .from(accountingDimensions)
            .where(
              and(
                eq(accountingDimensions.id, data.dimensionId),
                eq(accountingDimensions.companyId, report.companyId),
                eq(accountingDimensions.isActive, true),
              ),
            )
            .limit(1);
          if (!dimension) {
            return expensesFail(
              locale,
              "errors.dimensionInvalid",
              ErrorResponseTypes.VALIDATION_ERROR,
            );
          }
        }

        let projectDimensionId: string | null = null;
        if (data.projectId) {
          const [project] = await tx
            .select({
              id: projects.id,
              dimensionId: accountingDimensions.id,
            })
            .from(projects)
            .leftJoin(
              accountingDimensions,
              and(
                eq(accountingDimensions.id, projects.dimensionId),
                eq(accountingDimensions.companyId, report.companyId),
                eq(accountingDimensions.isActive, true),
              ),
            )
            .where(
              and(
                eq(projects.id, data.projectId),
                eq(projects.companyId, report.companyId),
              ),
            )
            .limit(1);
          if (!project) {
            return expensesFail(
              locale,
              "errors.projectInvalid",
              ErrorResponseTypes.VALIDATION_ERROR,
            );
          }
          projectDimensionId = project.dimensionId;
        }

        const grossCents = Math.round(data.amount * 100);
        const taxCents = lineTaxCents(grossCents, data.taxRate);
        const [last] = await tx
          .select({
            value: sql<number>`coalesce(max(${expenseLines.sortOrder}), -1)`,
          })
          .from(expenseLines)
          .where(eq(expenseLines.reportId, report.id));
        await tx.insert(expenseLines).values({
          reportId: report.id,
          expenseDate: isoDay(data.expenseDate),
          description: data.description,
          merchant: data.merchant?.trim() ? data.merchant.trim() : null,
          accountId: data.accountId ?? null,
          amount: fromCents(grossCents).toFixed(2),
          taxRate: String(data.taxRate),
          taxAmount: fromCents(taxCents).toFixed(2),
          paidBy: data.paidBy,
          dimensionId: data.dimensionId ?? projectDimensionId,
          projectId: data.projectId ?? null,
          sortOrder: (last?.value ?? -1) + 1,
        });
        await refreshReportTotals(tx, report.id);
        logger.info("Expense line added", { reportId: report.id });
        return summaryResult(tx, report.id, locale);
      },
    );
  }
}
