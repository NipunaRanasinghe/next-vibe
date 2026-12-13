/**
 * CRM Pipeline Repository
 * Pages one company's opportunities in pipeline order. Totals and stage
 * counts cover the whole filter, not only the page. Without a status filter
 * lost deals stay hidden, like Odoo's archived lost opportunities.
 */

import "server-only";

import { and, count, eq, ilike, ne, or, type SQL, sql } from "drizzle-orm";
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

import { CompanyMemberRole } from "@/companies/enum";
import { contactPartners } from "@/contacts/db";

import { crmOpportunities, crmStages } from "../../db";
import { OpportunityStatus } from "../../enum";
import { scopedTranslation } from "../../i18n";
import {
  activeStages,
  canWriteCrm,
  ensureDefaultStages,
  resolveCrmCompany,
  stageDisplayName,
} from "../../shared/access";
import { loadOpportunityRows } from "../../shared/opportunity";
import type {
  CrmPipelineRequestOutput,
  CrmPipelineResponseOutput,
} from "./definition";

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

export class CrmPipelineRepository {
  static async listOpportunities(
    userId: string,
    data: CrmPipelineRequestOutput,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<CrmPipelineResponseOutput>> {
    const { t } = scopedTranslation.scopedT(locale);
    const pageSize = data.pageSize;
    try {
      const access = await resolveCrmCompany(
        userId,
        data.companyId,
        CompanyMemberRole.VIEWER,
        logger,
        locale,
      );
      if (!access.success) {
        return access;
      }
      if (!access.data) {
        return success({
          selectedCompanyId: null,
          canWrite: false,
          total: 0,
          currentPage: 1,
          pageSizeApplied: pageSize,
          revenueTotals: [],
          weightedTotals: [],
          stageCounts: {},
          stages: [],
          opportunities: [],
        });
      }
      const { companyId, role } = access.data;
      await ensureDefaultStages(companyId);

      const conditions: (SQL | undefined)[] = [
        eq(crmOpportunities.companyId, companyId),
        data.status
          ? eq(crmOpportunities.status, data.status)
          : ne(crmOpportunities.status, OpportunityStatus.LOST),
        data.stageId ? eq(crmOpportunities.stageId, data.stageId) : undefined,
        data.mine ? eq(crmOpportunities.ownerUserId, userId) : undefined,
      ];
      const search = data.search?.trim();
      if (search) {
        const pattern = `%${escapeLike(search)}%`;
        conditions.push(
          or(
            ilike(crmOpportunities.title, pattern),
            ilike(crmOpportunities.companyName, pattern),
            ilike(crmOpportunities.contactName, pattern),
            ilike(crmOpportunities.email, pattern),
            sql`exists (select 1 from ${contactPartners} where ${contactPartners.id} = ${crmOpportunities.partnerId} and ${contactPartners.name} ilike ${pattern})`,
          ),
        );
      }
      const where = and(...conditions);

      const [{ value: total }] = await db
        .select({ value: count() })
        .from(crmOpportunities)
        .where(where);
      const sums = await db
        .select({
          currency: crmOpportunities.currency,
          expected: sql<string>`coalesce(sum(${crmOpportunities.expectedRevenue}), 0)::numeric(16,2)::text`,
          weighted: sql<string>`coalesce(sum(round(${crmOpportunities.expectedRevenue} * ${crmOpportunities.probability} / 100.0, 2)), 0)::numeric(16,2)::text`,
        })
        .from(crmOpportunities)
        .where(where)
        .groupBy(crmOpportunities.currency)
        .orderBy(crmOpportunities.currency);
      const perStage = await db
        .select({ stage: crmStages, value: count() })
        .from(crmOpportunities)
        .innerJoin(crmStages, eq(crmStages.id, crmOpportunities.stageId))
        .where(where)
        .groupBy(crmStages.id);
      const stageCounts = new Map<string, number>();
      for (const row of perStage) {
        const name = stageDisplayName(row.stage, t);
        stageCounts.set(name, (stageCounts.get(name) ?? 0) + row.value);
      }

      const lastPage = Math.max(1, Math.ceil(total / pageSize));
      const currentPage = Math.min(data.page, lastPage);
      const rows = await loadOpportunityRows(db, where, t, {
        limit: pageSize,
        offset: (currentPage - 1) * pageSize,
      });
      const stages = await activeStages(db, companyId);

      return success({
        selectedCompanyId: companyId,
        canWrite: canWriteCrm(role),
        total,
        currentPage,
        pageSizeApplied: pageSize,
        revenueTotals: sums.map((row) => ({
          currency: row.currency,
          amount: row.expected,
        })),
        weightedTotals: sums.map((row) => ({
          currency: row.currency,
          amount: row.weighted,
        })),
        stageCounts: Object.fromEntries(stageCounts),
        stages: stages.map((stage) => ({
          id: stage.id,
          name: stageDisplayName(stage, t),
          probability: stage.probability,
          isWonStage: stage.isWonStage,
          isFolded: stage.isFolded,
        })),
        opportunities: rows,
      });
    } catch (error) {
      logger.error("Failed to list CRM opportunities", parseError(error));
      return fail({
        message: t("errors.server.description"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
