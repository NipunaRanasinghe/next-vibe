/**
 * Lead Search Repository
 * Handles search operations for leads
 */

import "server-only";

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import {
  LeadSortField,
  LeadStatus,
  LeadStatusFilter,
  SortOrder,
} from "next-vibe/identity/lead/enum";
import type { LeadsT } from "next-vibe/identity/lead/i18n";
import { scopedTranslation as leadsScopedTranslation } from "next-vibe/identity/lead/i18n";
import { LeadsRepository } from "next-vibe/identity/lead/repository";
import type { EndpointLogger } from "next-vibe/logger/types";

import type { LeadSearchGetResponseOutput } from "./definition";
import type { LeadsSearchT } from "./i18n";

/**
 * Search request interface - matches definition with defaults
 */
interface SearchRequestType {
  search?: string;
  status?: string;
  limit: number;
  offset: number;
}

/**
 * Lead Search Repository Implementation
 */
export class LeadSearchRepository {
  /**
   * Search leads using the main leads repository
   */
  static async searchLeads(
    data: SearchRequestType,
    t: LeadsSearchT,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<LeadSearchGetResponseOutput>> {
    logger.debug("Searching leads", {
      searchTerm: data.search,
      status: data.status,
      limit: data.limit,
      offset: data.offset,
    });

    // Calculate pagination parameters
    const offset = data.offset ?? 0;
    const limit = data.limit ?? 10;
    const leadsT: LeadsT = leadsScopedTranslation.scopedT(locale).t;

    // Map LeadStatus value → LeadStatusFilter value (same keys, different i18n paths)
    const leadStatusToFilter: Record<
      string,
      (typeof LeadStatusFilter)[keyof typeof LeadStatusFilter] | undefined
    > = {
      [LeadStatus.NEW]: LeadStatusFilter.NEW,
      [LeadStatus.PENDING]: LeadStatusFilter.PENDING,
      [LeadStatus.CAMPAIGN_RUNNING]: LeadStatusFilter.CAMPAIGN_RUNNING,
      [LeadStatus.WEBSITE_USER]: LeadStatusFilter.WEBSITE_USER,
      [LeadStatus.NEWSLETTER_SUBSCRIBER]:
        LeadStatusFilter.NEWSLETTER_SUBSCRIBER,
      [LeadStatus.IN_CONTACT]: LeadStatusFilter.IN_CONTACT,
      [LeadStatus.SIGNED_UP]: LeadStatusFilter.SIGNED_UP,
      [LeadStatus.SUBSCRIPTION_CONFIRMED]:
        LeadStatusFilter.SUBSCRIPTION_CONFIRMED,
      [LeadStatus.UNSUBSCRIBED]: LeadStatusFilter.UNSUBSCRIBED,
      [LeadStatus.BOUNCED]: LeadStatusFilter.BOUNCED,
      [LeadStatus.INVALID]: LeadStatusFilter.INVALID,
    };
    const mappedFilter = data.status
      ? leadStatusToFilter[data.status]
      : undefined;
    const statusFilterValue:
      | (typeof LeadStatusFilter)[keyof typeof LeadStatusFilter][]
      | undefined = mappedFilter ? [mappedFilter] : undefined;

    // Use the existing listLeads method with search filter
    const searchResult = await LeadsRepository.listLeads(
      {
        statusFilters: {
          search: data.search,
          status: statusFilterValue,
          currentCampaignStage: undefined,
          source: undefined,
        },
        locationFilters: {
          country: undefined,
          language: undefined,
        },
        sortingOptions: {
          sortBy: LeadSortField.CREATED_AT,
          sortOrder: SortOrder.DESC,
        },
        paginationInfo: {
          page: Math.floor(offset / limit) + 1,
          limit: limit,
        },
      },
      logger,
      leadsT,
    );

    if (!searchResult.success || !searchResult.data) {
      logger.error("Failed to search leads");
      return fail({
        message: t("get.errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }

    // Type-safe access to success response data
    const responseData = searchResult.data.response;

    const hasMore =
      offset + responseData.leads.length <
      searchResult.data.paginationInfo.totalCount;

    // Transform leads to match search definition schema
    const transformedLeads = responseData.leads.map((lead) => ({
      id: lead.id,
      email: lead.email || "",
      businessName: lead.businessName,
      phone: lead.phone || undefined,
      website: lead.website || undefined,
      country: lead.country,
      language: lead.language,
      status: lead.status,
      source: lead.source || undefined,
      notes: lead.notes || undefined,
      convertedUserId: lead.convertedUserId,
      convertedAt: lead.convertedAt ?? null,
      signedUpAt: lead.signedUpAt ?? null,
      subscriptionConfirmedAt: lead.subscriptionConfirmedAt ?? null,
      currentCampaignStage: lead.currentCampaignStage,
      emailsSent: lead.emailsSent,
      lastEmailSentAt: lead.lastEmailSentAt ?? null,
      unsubscribedAt: lead.unsubscribedAt ?? null,
      emailsOpened: lead.emailsOpened,
      emailsClicked: lead.emailsClicked,
      lastEngagementAt: lead.lastEngagementAt ?? null,
      metadata: lead.metadata || undefined,
      createdAt: lead.createdAt,
      updatedAt: lead.updatedAt,
    }));

    return success({
      response: {
        leads: transformedLeads,
        total: searchResult.data.paginationInfo.totalCount,
        hasMore,
      },
    });
  }
}
