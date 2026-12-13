/**
 * Client overview: open work per company for everyone who keeps the books of
 * several companies. Counts come from the same queries as the workspace
 * attention list, run with the user's role in each company.
 */

import "server-only";

import { and, count, desc, eq, ilike, inArray, lt } from "drizzle-orm";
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

import { accountingPeriods } from "@/chart-of-accounts/db";
import { PeriodStatus } from "@/chart-of-accounts/enum";
import type { AttentionItem } from "@/companies/attention/definition";
import { companyCandidates } from "@/companies/attention/repository";
import { companies, companyMembers } from "@/companies/db";

import type {
  ClientOverviewRequest,
  ClientOverviewResponse,
  ClientOverviewRow,
} from "./definition";
import { scopedTranslation } from "./i18n";

/** Most companies one overview reads; a firm with more filters by name. */
const MAX_COMPANIES = 200;
/** Companies read in parallel; each runs about ten small counts. */
const BATCH = 8;

function startOfMonth(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

function amountOf(
  item: AttentionItem | undefined,
): ClientOverviewRow["overdueInvoices"] {
  return {
    count: item?.count ?? 0,
    amount: item?.amount ?? null,
    currency: item?.currency ?? null,
  };
}

export class ClientOverviewRepository {
  static async overview(
    data: ClientOverviewRequest,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<ClientOverviewResponse>> {
    const { t } = scopedTranslation.scopedT(locale);
    try {
      const now = new Date();
      const search = data.search?.trim();
      const memberships = await db
        .select({
          id: companies.id,
          name: companies.name,
          country: companies.country,
          role: companyMembers.role,
        })
        .from(companyMembers)
        .innerJoin(companies, eq(companies.id, companyMembers.companyId))
        .where(
          and(
            eq(companyMembers.userId, userId),
            eq(companyMembers.isActive, true),
            eq(companies.isActive, true),
            search
              ? ilike(
                  companies.name,
                  `%${search.replaceAll(/[%_\\]/gu, (c) => `\\${c}`)}%`,
                )
              : undefined,
          ),
        )
        .orderBy(companies.name)
        .limit(MAX_COMPANIES);
      const ids = memberships.map((row) => row.id);

      const monthStart = startOfMonth(now);
      const [closedNames, toClose] =
        ids.length === 0
          ? [[], []]
          : await Promise.all([
              db
                .selectDistinctOn([accountingPeriods.companyId], {
                  companyId: accountingPeriods.companyId,
                  name: accountingPeriods.name,
                  endDate: accountingPeriods.endDate,
                })
                .from(accountingPeriods)
                .where(
                  and(
                    inArray(accountingPeriods.companyId, ids),
                    inArray(accountingPeriods.status, [
                      PeriodStatus.CLOSED,
                      PeriodStatus.LOCKED,
                    ]),
                  ),
                )
                .orderBy(
                  accountingPeriods.companyId,
                  desc(accountingPeriods.endDate),
                ),
              db
                .select({
                  companyId: accountingPeriods.companyId,
                  open: count(),
                })
                .from(accountingPeriods)
                .where(
                  and(
                    inArray(accountingPeriods.companyId, ids),
                    eq(accountingPeriods.status, PeriodStatus.OPEN),
                    lt(accountingPeriods.endDate, monthStart),
                  ),
                )
                .groupBy(accountingPeriods.companyId),
            ]);

      const rows: ClientOverviewRow[] = [];
      for (let index = 0; index < memberships.length; index += BATCH) {
        const batch = memberships.slice(index, index + BATCH);
        const items = await Promise.all(
          batch.map((company) =>
            companyCandidates({
              companyId: company.id,
              role: company.role,
              userId,
              now,
            }),
          ),
        );
        for (const [position, company] of batch.entries()) {
          const list = items[position] ?? [];
          const get = (key: AttentionItem["key"]): AttentionItem | undefined =>
            list.find((item) => item.key === key);
          const num = (key: AttentionItem["key"]): number =>
            get(key)?.count ?? 0;
          const last = closedNames.find((row) => row.companyId === company.id);
          const periodsToClose =
            toClose.find((row) => row.companyId === company.id)?.open ?? 0;
          const documents = num("documentsToReview") + num("mailBillsToReview");
          const row: ClientOverviewRow = {
            companyId: company.id,
            companyName: company.name,
            country: company.country,
            role: company.role,
            overdueInvoices: amountOf(get("overdueInvoices")),
            billsToApprove: num("billsToApprove"),
            billsToPay: amountOf(get("billsToPay")),
            bankLinesToBook: num("bankLinesToBook"),
            documentsToReview: documents,
            draftJournalEntries: num("draftJournalEntries"),
            expenseReportsToApprove: num("expenseReportsToApprove"),
            taxFilingsDue: num("taxFilingsDue"),
            nextTaxDueDate: get("taxFilingsDue")?.dueDate ?? null,
            lastClosedPeriod: last
              ? {
                  name: last.name,
                  endDate: last.endDate.toISOString().slice(0, 10),
                }
              : null,
            periodsToClose,
            openItems: 0,
          };
          row.openItems =
            row.overdueInvoices.count +
            row.billsToApprove +
            row.billsToPay.count +
            row.bankLinesToBook +
            row.documentsToReview +
            row.draftJournalEntries +
            row.expenseReportsToApprove +
            row.taxFilingsDue +
            row.periodsToClose;
          rows.push(row);
        }
      }

      const visible = data.onlyOpen
        ? rows.filter((row) => row.openItems > 0)
        : rows;
      // Most urgent first: overdue tax filings and open items lead.
      visible.sort(
        (a, b) =>
          b.taxFilingsDue - a.taxFilingsDue ||
          b.openItems - a.openItems ||
          a.companyName.localeCompare(b.companyName),
      );
      return success({
        clients: visible,
        totals: {
          companies: rows.length,
          withOpenItems: rows.filter((row) => row.openItems > 0).length,
          overdueInvoices: rows.reduce(
            (sum, row) => sum + row.overdueInvoices.count,
            0,
          ),
          documentsToBook: rows.reduce(
            (sum, row) => sum + row.documentsToReview + row.bankLinesToBook,
            0,
          ),
          taxFilingsDue: rows.reduce((sum, row) => sum + row.taxFilingsDue, 0),
          periodsToClose: rows.reduce(
            (sum, row) => sum + row.periodsToClose,
            0,
          ),
        },
      });
    } catch (error) {
      logger.error("Client overview failed", parseError(error));
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
