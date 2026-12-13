/**
 * Chart of Accounts — Journal List Repository
 */

import "server-only";

import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lte,
  or,
  sql,
} from "drizzle-orm";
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

import { companies, companyMembers } from "@/companies/db";
import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";

import { journalEntries, journalEntryLines } from "../../db";
import { LineType } from "../../enum";
import { scopedTranslation } from "../../i18n";
import type {
  CoaJournalListRequestOutput,
  CoaJournalListResponseOutput,
} from "./definition";

export class CoaJournalListRepository {
  static async listEntries(
    data: CoaJournalListRequestOutput,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<CoaJournalListResponseOutput>> {
    try {
      let companyIds: string[];

      if (data.companyId) {
        // Verify VIEWER+ company membership for the specific company
        const authResult = await CompanyAuthRepository.requireMember(
          userId,
          data.companyId,
          CompanyMemberRole.VIEWER,
          logger,
          locale,
        );
        if (!authResult.success) {
          return authResult;
        }
        companyIds = [data.companyId];
      } else {
        // No companyId — return data across all companies user is member of
        const memberRows = await db
          .select({ companyId: companyMembers.companyId })
          .from(companyMembers)
          .innerJoin(companies, eq(companies.id, companyMembers.companyId))
          .where(
            and(
              eq(companyMembers.userId, userId),
              eq(companyMembers.isActive, true),
              // Deactivated companies stay out of "all my companies" lists.
              eq(companies.isActive, true),
            ),
          );
        companyIds = memberRows.map((r) => r.companyId);
        if (companyIds.length === 0) {
          return success({
            entries: [],
            selectedCompanyId: null,
            totalCount: 0,
          });
        }
      }

      const conditions =
        companyIds.length === 1
          ? [eq(journalEntries.companyId, companyIds[0])]
          : [inArray(journalEntries.companyId, companyIds)];

      if (data.periodId) {
        conditions.push(eq(journalEntries.periodId, data.periodId));
      }
      if (data.status) {
        conditions.push(eq(journalEntries.status, data.status));
      }
      if (data.sourceType) {
        conditions.push(eq(journalEntries.sourceType, data.sourceType));
      }
      if (data.dateFrom) {
        conditions.push(gte(journalEntries.date, new Date(data.dateFrom)));
      }
      if (data.dateTo) {
        conditions.push(lte(journalEntries.date, new Date(data.dateTo)));
      }
      const searchTerm = data.search?.trim();
      if (searchTerm) {
        const pattern = `%${searchTerm.replace(/[\\%_]/g, "\\$&")}%`;
        const searchCondition = or(
          ilike(journalEntries.entryNumber, pattern),
          ilike(journalEntries.description, pattern),
          ilike(journalEntries.memo, pattern),
          sql`${journalEntries.sourceId}::text ilike ${pattern}`,
        );
        if (searchCondition) {
          conditions.push(searchCondition);
        }
      }

      const where = and(...conditions);

      const [{ value: totalCount }] = await db
        .select({ value: count() })
        .from(journalEntries)
        .where(where);

      const page = data.page ?? 1;
      const pageSize = data.pageSize ?? 20;
      const offset = (page - 1) * pageSize;

      const rows = await db
        .select({
          entry: journalEntries,
          companyName: companies.name,
          companyCurrency: companies.currency,
        })
        .from(journalEntries)
        .leftJoin(companies, eq(companies.id, journalEntries.companyId))
        .where(where)
        .orderBy(
          desc(journalEntries.date),
          desc(journalEntries.entryNumber),
          desc(journalEntries.id),
        )
        .limit(pageSize)
        .offset(offset);

      const amounts =
        rows.length > 0
          ? await db
              .select({
                entryId: journalEntryLines.journalEntryId,
                currency: journalEntryLines.currency,
                amount: sql<number>`sum(${journalEntryLines.amount})::float8`,
              })
              .from(journalEntryLines)
              .where(
                and(
                  inArray(
                    journalEntryLines.journalEntryId,
                    rows.map(({ entry }) => entry.id),
                  ),
                  eq(journalEntryLines.type, LineType.DEBIT),
                ),
              )
              .groupBy(
                journalEntryLines.journalEntryId,
                journalEntryLines.currency,
              )
              .orderBy(asc(journalEntryLines.currency))
          : [];
      const totalsByEntry = new Map<
        string,
        { currency: string; amount: number }[]
      >();
      for (const { entryId, currency, amount } of amounts) {
        const totals = totalsByEntry.get(entryId) ?? [];
        totals.push({ currency, amount });
        totalsByEntry.set(entryId, totals);
      }

      return success({
        selectedCompanyId: data.companyId ?? null,
        entries: rows.map(({ entry: r, companyName, companyCurrency }) => {
          const debitTotals = totalsByEntry.get(r.id) ?? [];
          // One amount per row for the list: the entry's largest currency
          // total (entries are almost always single-currency).
          const main = debitTotals.reduce<{
            currency: string;
            amount: number;
          } | null>(
            (best, total) =>
              !best || total.amount > best.amount ? total : best,
            null,
          );
          return {
            id: r.id,
            entryNumber: r.entryNumber,
            date: r.date,
            description: r.description,
            status: r.status,
            sourceType: r.sourceType,
            postedAt: r.postedAt ?? null,
            companyId: r.companyId,
            companyName: companyName ?? null,
            amount: main?.amount ?? 0,
            currency: main?.currency ?? companyCurrency ?? "EUR",
            debitTotals,
          };
        }),
        totalCount: totalCount ?? 0,
      });
    } catch (error) {
      logger.error("Error listing journal entries", parseError(error));
      const { t } = scopedTranslation.scopedT(locale);
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
