/**
 * CRM Opportunity Get Repository
 */

import "server-only";

import { and, asc, eq, sql } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import { users } from "next-vibe/identity/user/db";
import type { EndpointLogger } from "next-vibe/logger/types";

import { CompanyMemberRole } from "@/companies/enum";
import { paymentEstimates } from "@/payment/db";

import { crmActivities, crmOpportunities } from "../../../db";
import { scopedTranslation } from "../../../i18n";
import {
  activeStages,
  authorizeCrmRecord,
  canWriteCrm,
  stageDisplayName,
  todayDay,
} from "../../../shared/access";
import { loadOpportunityRow } from "../../../shared/opportunity";
import type { CrmOpportunityGetResponseOutput } from "./definition";

export class CrmOpportunityGetRepository {
  static async getOpportunity(
    opportunityId: string,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<CrmOpportunityGetResponseOutput>> {
    const { t } = scopedTranslation.scopedT(locale);
    try {
      const access = await authorizeCrmRecord(
        "opportunity",
        opportunityId,
        userId,
        CompanyMemberRole.VIEWER,
        logger,
        locale,
      );
      if (!access.success) {
        return access;
      }
      const { companyId, role } = access.data;
      const row = await loadOpportunityRow(db, companyId, opportunityId, t);
      const [opportunity] = await db
        .select()
        .from(crmOpportunities)
        .where(
          and(
            eq(crmOpportunities.id, opportunityId),
            eq(crmOpportunities.companyId, companyId),
          ),
        );
      if (!row || !opportunity) {
        return fail({
          message: t("errors.notFound.description"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }
      const [estimate] = opportunity.estimateId
        ? await db
            .select({
              id: paymentEstimates.id,
              estimateNumber: paymentEstimates.estimateNumber,
              status: paymentEstimates.status,
              total: paymentEstimates.total,
              currency: paymentEstimates.currency,
            })
            .from(paymentEstimates)
            .where(
              and(
                eq(paymentEstimates.id, opportunity.estimateId),
                eq(paymentEstimates.companyId, companyId),
              ),
            )
        : [];
      const stages = await activeStages(db, companyId);
      const activities = await db
        .select({
          activity: crmActivities,
          assignedName: users.publicName,
        })
        .from(crmActivities)
        .leftJoin(users, eq(users.id, crmActivities.assignedUserId))
        .where(eq(crmActivities.opportunityId, opportunityId))
        .orderBy(
          sql`${crmActivities.doneAt} is not null`,
          sql`${crmActivities.dueDate} asc nulls last`,
          asc(crmActivities.createdAt),
        );
      const today = todayDay();
      return success({
        id: opportunity.id,
        companyId,
        title: opportunity.title,
        status: opportunity.status,
        stageId: opportunity.stageId,
        stageName: row.stageName,
        customer: row.customer,
        partnerId: opportunity.partnerId,
        contactName: opportunity.contactName,
        companyName: opportunity.companyName,
        email: opportunity.email,
        phone: opportunity.phone,
        expectedRevenue: row.expectedRevenue,
        weightedRevenue: row.weightedRevenue,
        currency: opportunity.currency,
        probability: opportunity.probability,
        expectedCloseDate: opportunity.expectedCloseDate,
        ownerUserId: opportunity.ownerUserId,
        ownerName: row.ownerName,
        source: opportunity.source,
        tags: opportunity.tags,
        description: opportunity.description,
        lostReason: opportunity.lostReason,
        wonAt: opportunity.wonAt?.toISOString() ?? null,
        lostAt: opportunity.lostAt?.toISOString() ?? null,
        createdAt: opportunity.createdAt.toISOString(),
        canWrite: canWriteCrm(role),
        estimate: estimate
          ? {
              id: estimate.id,
              estimateNumber: estimate.estimateNumber,
              status: estimate.status,
              total: estimate.total,
              currency: estimate.currency,
            }
          : null,
        stages: stages.map((stage) => ({
          id: stage.id,
          name: stageDisplayName(stage, t),
          probability: stage.probability,
          isWonStage: stage.isWonStage,
        })),
        activities: activities.map(({ activity, assignedName }) => ({
          id: activity.id,
          kind: activity.kind,
          summary: activity.summary,
          note: activity.note,
          dueDate: activity.dueDate,
          assignedName,
          doneAt: activity.doneAt?.toISOString() ?? null,
          overdue:
            activity.doneAt === null &&
            activity.dueDate !== null &&
            activity.dueDate < today,
        })),
      });
    } catch (error) {
      logger.error("Failed to load CRM opportunity", parseError(error));
      return fail({
        message: t("errors.server.description"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
