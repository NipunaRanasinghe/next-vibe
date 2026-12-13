/**
 * Leads Repository
 * Core functionality for lead management operations
 */

import type { SQL } from "drizzle-orm";
import { and, count, desc, eq, gte, lte, or, sql } from "drizzle-orm";

import type { BatchUpdateRequestOutput } from "@/leads/batch/definition";
import { BatchOperationScope } from "@/leads/batch/definition";
import type { LeadCreateRequestTypeOutput } from "@/leads/create/definition";
import type {
  LeadExportRequestOutput,
  LeadExportResponseOutput,
} from "@/leads/export/definition";
import { AcquisitionSourceFilter } from "@/leads/growth/acquisition";
import { AcquisitionRepository } from "@/leads/growth/acquisition-repository";
import type { LeadListGetRequestTypeOutput } from "@/leads/list/definition";
import { leadSearchFilter } from "@/leads/search/filter-sql";
import type { LeadEngagementResponseOutput } from "@/leads/tracking/definition";
import { newsletterSubscriptions } from "@/newsletter/db";
import { NewsletterSubscriptionStatus } from "@/newsletter/enum";
import { leadReferrals, referralCodes } from "@/referral/db";

import type { CountryLanguage } from "../../core/i18n/core/config";
import { type Countries, type Languages } from "../../core/i18n/core/config";
import type { ResponseType } from "../../core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "../../core/route/response.schema";
import { parseError } from "../../core/utils/parse-error";
import { sanitizeLeadUrlMetadata } from "../../core/utils/telemetry-url";
import { db, describeAppPoolCheckouts, rawPool } from "../../database";
import {
  databaseFailureDiagnostics,
  leadEmailUniqueViolation,
} from "../../database/error-diagnostics";
import { withTransaction } from "../../database/utils/repository-helpers";
import type { EndpointLogger } from "../../logger/types";
import { users } from "../user/db";
import {
  emailCampaigns,
  type Lead,
  leadEngagements,
  leadLeadLinks,
  leads,
  userLeadLinks,
} from "./db";
import { leadEmailPeerQuery } from "./email-index-evidence";
import type {
  BatchOperationScopeValue,
  LeadSortFieldValue,
  LeadSourceFilterValue,
  SortOrderValue,
} from "./enum";
import {
  convertCountryFilter,
  convertLanguageFilter,
  type CountryFilter,
  type LanguageFilter,
} from "./enum";
import {
  EmailCampaignStage,
  type EmailCampaignStageFilterValue,
  type EmailCampaignStageValue,
  EngagementTypes,
  type EngagementTypesValue,
  ExportFormat,
  getWebsiteUserStatus,
  isStatusTransitionAllowed,
  LeadSortField,
  type LeadSourceValue,
  LeadStatus,
  type LeadStatusFilterValue,
  type LeadStatusValue,
  mapCampaignStageFilter,
  mapSourceFilter,
  mapStatusFilter,
  MimeType,
  SortOrder,
} from "./enum";
import type { LeadsT } from "./i18n";
import { scopedTranslation } from "./i18n";
import { IP_LINK_EXEMPT_METADATA_KEY } from "./ip-key";
import { isServerSideIp } from "./middleware-ops";
import type {
  LeadDetailResponse,
  LeadListResponseType,
  LeadResponseType,
  LeadUpdateType,
  LeadWithEmailType,
} from "./types";

/**
 * Leads Repository - Static class pattern
 */
export class LeadsRepository {
  /**
   * Type guard to check if a lead has an email
   */
  private static leadHasEmail(
    lead: LeadResponseType,
  ): lead is LeadWithEmailType {
    return Boolean(lead.email);
  }

  /**
   * Create a new lead with business logic
   */
  static async createLead(
    data: LeadCreateRequestTypeOutput,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<
    ResponseType<{
      lead: {
        summary: {
          id: string;
          businessName: string;
          email: string | null;
          status: typeof LeadStatusValue;
        };
        contactDetails: {
          phone: string | null;
          website: string | null;
          country: string;
          language: string;
        };
        trackingInfo: {
          source: typeof LeadSourceValue | null;
          emailsSent: number;
          currentCampaignStage: string | null;
        };
        metadata: {
          notes: string | null;
          createdAt: Date;
          updatedAt: Date;
        };
      };
    }>
  > {
    const { t } = scopedTranslation.scopedT(locale);
    try {
      logger.debug("Creating new lead", {
        email: data.contactInfo?.email,
        businessName: data.contactInfo?.businessName,
      });

      if (data.contactInfo?.email) {
        // Check if lead already exists
        const existingLead = await db
          .select()
          .from(leads)
          .where(eq(leads.email, data.contactInfo.email.toLowerCase().trim()))
          .limit(1);

        if (existingLead.length > 0) {
          return fail({
            message: t("leadsErrors.leads.post.error.duplicate.title"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }
      }

      // Filter out null values from metadata (if exists in leadDetails)
      const metadata: Record<string, string | number | boolean | null> = {};
      // Note: metadata is not in the current definition, keeping empty for now

      // Create lead directly in insert statement to avoid type inference issues
      const country = data.locationPreferences?.country ?? "GLOBAL";
      const language = data.locationPreferences?.language ?? "en";
      const email = data.contactInfo?.email ?? null;
      const businessName = data.contactInfo?.businessName ?? "";
      const phone = data.contactInfo?.phone ?? null;
      const website = data.contactInfo?.website ?? null;
      const source = data.leadDetails?.source;
      const notes = data.leadDetails?.notes ?? null;

      const [createdLead] = await db
        .insert(leads)
        .values({
          email,
          businessName,
          phone,
          website,
          country,
          language,
          source,
          notes,
          status: LeadStatus.PENDING, // Default status for general lead creation
          currentCampaignStage: EmailCampaignStage.INITIAL,
          metadata,
        })
        .returning();

      logger.debug("Lead created successfully", {
        leadId: createdLead.id,
        trackingId: createdLead.id,
        status: createdLead.status,
        note: "Lead marked as NOT_STARTED - campaign starter cron will process it",
      });

      return success({
        lead: {
          summary: {
            id: createdLead.id,
            businessName: createdLead.businessName,
            email: createdLead.email,
            status: createdLead.status,
          },
          contactDetails: {
            phone: createdLead.phone,
            website: createdLead.website,
            country: createdLead.country,
            language: createdLead.language,
          },
          trackingInfo: {
            source: createdLead.source,
            emailsSent: createdLead.emailsSent,
            currentCampaignStage: createdLead.currentCampaignStage,
          },
          metadata: {
            notes: createdLead.notes,
            createdAt: createdLead.createdAt,
            updatedAt: createdLead.updatedAt,
          },
        },
      });
    } catch (error) {
      logger.error("Error creating lead", parseError(error));
      return fail({
        message: t("leadsErrors.leads.post.error.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Get lead by ID with business logic (public API with auth)
   */
  static async getLeadById(
    id: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<LeadDetailResponse>> {
    const { t } = scopedTranslation.scopedT(locale);
    logger.debug("Getting lead by ID", { id });
    return await LeadsRepository.getLeadByIdInternal(id, logger, t);
  }

  /**
   * Update lead with business logic (public API with auth)
   * Includes status transition validation
   */
  static async updateLead(
    id: string,
    data: Partial<LeadUpdateType>,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<LeadDetailResponse>> {
    const { t } = scopedTranslation.scopedT(locale);
    try {
      logger.debug("Updating lead", {
        id,
        updates: Object.keys(data),
      });

      const flattenedData: Partial<LeadUpdateType> = data;

      // If status is being updated, validate the transition
      if (flattenedData.status) {
        // Get current lead to check current status
        const currentLeadResult = await LeadsRepository.getLeadByIdInternal(
          id,
          logger,
          t,
        );
        if (!currentLeadResult.success) {
          return fail({
            message: t("leadsErrors.leads.patch.error.not_found.title"),
            errorType: ErrorResponseTypes.NOT_FOUND,
            cause: currentLeadResult,
          });
        }

        const currentStatus = currentLeadResult.data.lead.basicInfo.status;
        const newStatus = flattenedData.status;

        // Validate status transition
        if (!isStatusTransitionAllowed(currentStatus, newStatus)) {
          logger.error("Invalid lead status transition", {
            id,
            currentStatus,
            newStatus,
          });
          return fail({
            message: t(
              "leadsErrors.leads.patch.error.invalidStatusTransition",
              {
                current: t(currentStatus),
                next: t(newStatus),
              },
            ),
            errorType: ErrorResponseTypes.BAD_REQUEST,
          });
        }

        logger.debug("Lead status transition validated", {
          id,
          from: currentStatus,
          to: newStatus,
        });
      }

      // Delegate to internal method
      const result = await LeadsRepository.updateLeadInternal(
        id,
        flattenedData,
        logger,
        t,
      );

      // After a successful status change, trigger campaign lifecycle transitions
      if (result.success && flattenedData.status) {
        const { campaignSchedulerService } =
          await import("@/leads/campaigns/emails");
        await campaignSchedulerService.haltCampaignsForStatusChange(
          id,
          flattenedData.status,
          logger,
        );
      }

      return result;
    } catch (error) {
      logger.error("Error updating lead", parseError(error));
      return fail({
        message: t("leadsErrors.leads.patch.error.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * List leads with filtering and pagination with business logic
   */
  static async listLeads(
    query: LeadListGetRequestTypeOutput,
    logger: EndpointLogger,
    t: LeadsT,
  ): Promise<ResponseType<LeadListResponseType>> {
    try {
      // Extract values from nested structure with type safety
      const page = query.paginationInfo?.page ?? 1;
      const limit = query.paginationInfo?.limit ?? 20;
      const search = query.statusFilters?.search;
      const statusFilters = query.statusFilters?.status;
      const campaignStageFilters = query.statusFilters?.currentCampaignStage;
      const sourceFilters = query.statusFilters?.source;
      const countryFilters = query.locationFilters?.country;
      const languageFilters = query.locationFilters?.language;
      const sortByField =
        query.sortingOptions?.sortBy ?? LeadSortField.CREATED_AT;
      const sortDirection = query.sortingOptions?.sortOrder ?? SortOrder.DESC;

      const offset = (page - 1) * limit;

      // Build where conditions
      const conditions: SQL[] = [];
      if (query.includeBots !== true) {
        conditions.push(eq(leads.isBot, false));
      }

      // Handle status filters (array of filters)
      if (statusFilters && statusFilters.length > 0) {
        const mappedStatuses = statusFilters
          .map((filter) => mapStatusFilter(filter))
          .filter(
            (status): status is typeof LeadStatusValue => status !== null,
          );
        if (mappedStatuses.length > 0) {
          conditions.push(
            or(...mappedStatuses.map((status) => eq(leads.status, status)))!,
          );
        }
      }

      // Handle campaign stage filters (array of filters)
      if (campaignStageFilters && campaignStageFilters.length > 0) {
        const mappedStages = campaignStageFilters
          .map((filter) => mapCampaignStageFilter(filter))
          .filter(
            (stage): stage is typeof EmailCampaignStageValue => stage !== null,
          );
        if (mappedStages.length > 0) {
          conditions.push(
            or(
              ...mappedStages.map((stage) =>
                eq(leads.currentCampaignStage, stage),
              ),
            )!,
          );
        }
      }

      // Handle source filters (array of filters)
      if (sourceFilters && sourceFilters.length > 0) {
        const mappedSources = sourceFilters
          .map((filter) => mapSourceFilter(filter))
          .filter(
            (source): source is typeof LeadSourceValue => source !== null,
          );
        if (mappedSources.length > 0) {
          conditions.push(
            or(...mappedSources.map((source) => eq(leads.source, source)))!,
          );
        }
      }

      // Handle country filters (array of countries)
      if (countryFilters && countryFilters.length > 0) {
        const convertedCountries = countryFilters
          .map((filter) => convertCountryFilter(filter))
          .filter((country): country is Countries => country !== null);
        conditions.push(
          or(
            ...convertedCountries.map((country) => eq(leads.country, country)),
          )!,
        );
      }

      // Handle language filters (array of languages)
      if (languageFilters && languageFilters.length > 0) {
        const convertedLanguages = languageFilters
          .map((filter) => convertLanguageFilter(filter))
          .filter((language): language is Languages => language !== null);
        conditions.push(
          or(
            ...convertedLanguages.map((language) =>
              eq(leads.language, language),
            ),
          )!,
        );
      }

      // Handle search filter
      const searchCondition = leadSearchFilter(search);
      if (searchCondition) {
        conditions.push(searchCondition);
      }

      const { sourceType, ...sourceFields } = query.acquisitionFilters ?? {};
      const acquisitionCondition =
        (sourceType && sourceType !== AcquisitionSourceFilter.ALL) ||
        Object.values(sourceFields).some((value) => value?.trim())
          ? sql`${leads.id} IN (${AcquisitionRepository.matchingLeadIds({ sourceType, ...sourceFields })})`
          : undefined;
      if (acquisitionCondition) {
        conditions.push(acquisitionCondition);
      }
      const whereClause =
        conditions.length > 0 ? and(...conditions) : undefined;

      // Build base conditions without status filter - used for per-status counts
      // so all tabs show accurate counts simultaneously regardless of active status filter
      const baseConditions: SQL[] = [
        ...(query.includeBots !== true ? [eq(leads.isBot, false)] : []),
        ...(acquisitionCondition ? [acquisitionCondition] : []),
      ];
      if (campaignStageFilters && campaignStageFilters.length > 0) {
        const mappedStages = campaignStageFilters
          .map((filter) => mapCampaignStageFilter(filter))
          .filter(
            (stage): stage is typeof EmailCampaignStageValue => stage !== null,
          );
        if (mappedStages.length > 0) {
          baseConditions.push(
            or(
              ...mappedStages.map((stage) =>
                eq(leads.currentCampaignStage, stage),
              ),
            )!,
          );
        }
      }
      if (sourceFilters && sourceFilters.length > 0) {
        const mappedSources = sourceFilters
          .map((filter) => mapSourceFilter(filter))
          .filter(
            (source): source is typeof LeadSourceValue => source !== null,
          );
        if (mappedSources.length > 0) {
          baseConditions.push(
            or(...mappedSources.map((source) => eq(leads.source, source)))!,
          );
        }
      }
      if (countryFilters && countryFilters.length > 0) {
        const convertedCountries = countryFilters
          .map((filter) => convertCountryFilter(filter))
          .filter((country): country is Countries => country !== null);
        baseConditions.push(
          or(
            ...convertedCountries.map((country) => eq(leads.country, country)),
          )!,
        );
      }
      if (languageFilters && languageFilters.length > 0) {
        const convertedLanguages = languageFilters
          .map((filter) => convertLanguageFilter(filter))
          .filter((language): language is Languages => language !== null);
        baseConditions.push(
          or(
            ...convertedLanguages.map((language) =>
              eq(leads.language, language),
            ),
          )!,
        );
      }
      if (searchCondition) {
        baseConditions.push(searchCondition);
      }
      const baseWhereClause =
        baseConditions.length > 0 ? and(...baseConditions) : undefined;

      // Get total count
      const [{ total }] = await db
        .select({ total: count() })
        .from(leads)
        .where(whereClause);

      // One grouped query keeps the tab counts in sync with all non-status filters.
      const statusCounts = await db
        .select({ status: leads.status, value: count() })
        .from(leads)
        .where(baseWhereClause)
        .groupBy(leads.status);
      const byStatus = new Map(
        statusCounts.map(({ status, value }) => [status, value]),
      );
      const countsByStatus = {
        new: byStatus.get(LeadStatus.NEW) ?? 0,
        pending: byStatus.get(LeadStatus.PENDING) ?? 0,
        campaignRunning: byStatus.get(LeadStatus.CAMPAIGN_RUNNING) ?? 0,
        websiteUser: byStatus.get(LeadStatus.WEBSITE_USER) ?? 0,
        newsletterSubscriber:
          byStatus.get(LeadStatus.NEWSLETTER_SUBSCRIBER) ?? 0,
        inContact: byStatus.get(LeadStatus.IN_CONTACT) ?? 0,
        signedUp: byStatus.get(LeadStatus.SIGNED_UP) ?? 0,
        subscriptionConfirmed:
          byStatus.get(LeadStatus.SUBSCRIPTION_CONFIRMED) ?? 0,
        unsubscribed: byStatus.get(LeadStatus.UNSUBSCRIBED) ?? 0,
        bounced: byStatus.get(LeadStatus.BOUNCED) ?? 0,
        invalid: byStatus.get(LeadStatus.INVALID) ?? 0,
      };

      // Get leads with sorting
      let orderClause;
      switch (sortByField) {
        case LeadSortField.EMAIL:
          orderClause =
            sortDirection === SortOrder.ASC ? leads.email : desc(leads.email);
          break;
        case LeadSortField.BUSINESS_NAME:
          orderClause =
            sortDirection === SortOrder.ASC
              ? leads.businessName
              : desc(leads.businessName);
          break;
        case LeadSortField.UPDATED_AT:
          orderClause =
            sortDirection === SortOrder.ASC
              ? leads.updatedAt
              : desc(leads.updatedAt);
          break;
        case LeadSortField.LAST_ENGAGEMENT_AT:
          orderClause =
            sortDirection === SortOrder.ASC
              ? leads.lastEngagementAt
              : desc(leads.lastEngagementAt);
          break;
        default:
          orderClause =
            sortDirection === SortOrder.ASC
              ? leads.createdAt
              : desc(leads.createdAt);
      }

      const leadsList = await db
        .select({
          // All lead columns
          id: leads.id,
          email: leads.email,
          businessName: leads.businessName,
          contactName: leads.contactName,
          phone: leads.phone,
          website: leads.website,
          country: leads.country,
          language: leads.language,
          status: leads.status,
          source: leads.source,
          notes: leads.notes,
          convertedUserId: leads.convertedUserId,
          convertedAt: leads.convertedAt,
          signedUpAt: leads.signedUpAt,
          subscriptionConfirmedAt: leads.subscriptionConfirmedAt,
          currentCampaignStage: leads.currentCampaignStage,
          emailsSent: leads.emailsSent,
          lastEmailSentAt: leads.lastEmailSentAt,
          unsubscribedAt: leads.unsubscribedAt,
          emailsOpened: leads.emailsOpened,
          emailsClicked: leads.emailsClicked,
          lastEngagementAt: leads.lastEngagementAt,
          metadata: leads.metadata,
          createdAt: leads.createdAt,
          updatedAt: leads.updatedAt,
          // Middleware-created leads keep IP / UA only in metadata.
          ipAddress: sql<
            string | null
          >`coalesce(nullif(${leads.ipAddress}, ''), nullif(${leads.metadata}->>'ipAddress', ''))`,
          geoCountry: leads.geoCountry,
          acceptLanguage: leads.acceptLanguage,
          acceptLanguages: leads.acceptLanguages,
          userAgent: sql<
            string | null
          >`coalesce(nullif(${leads.userAgent}, ''), nullif(${leads.metadata}->>'userAgent', ''))`,
          deviceType: leads.deviceType,
          browser: leads.browser,
          os: leads.os,
          isBot: leads.isBot,
          referralCode: leads.referralCode,
          skillId: leads.skillId,
          emailJourneyVariant: leads.emailJourneyVariant,
          bouncedAt: leads.bouncedAt,
          invalidAt: leads.invalidAt,
          campaignStartedAt: leads.campaignStartedAt,
          uncensoredConsentAt: leads.uncensoredConsentAt,
          uncensoredConsentVersion: leads.uncensoredConsentVersion,
          uncensoredUnderageAt: leads.uncensoredUnderageAt,
          // Subqueries for link counts
          linkedLeadsCount: sql<number>`(
            SELECT COUNT(*)::int FROM lead_lead_links lll
            JOIN leads other_l
              ON other_l.id = CASE
                WHEN lll.lead_id_1 = "leads"."id" THEN lll.lead_id_2
                ELSE lll.lead_id_1
              END
            WHERE (lll.lead_id_1 = "leads"."id" OR lll.lead_id_2 = "leads"."id")
              AND other_l.is_bot = false
          )`,
          hasLinkedUser: sql<boolean>`EXISTS (
            SELECT 1 FROM user_lead_links WHERE lead_id = "leads"."id"
          )`,
        })
        .from(leads)
        .where(whereClause)
        .orderBy(orderClause)
        .limit(limit)
        .offset(offset);

      const totalPages = Math.ceil(total / limit);

      logger.debug("Leads listed successfully", {
        total,
        page,
        limit,
        totalPages,
        resultsCount: leadsList.length,
      });

      const acquisitionByLead = await AcquisitionRepository.leadDetails(
        leadsList.map((lead) => lead.id),
        query.acquisitionCurrency ?? "EUR",
      );
      return success<LeadListResponseType>({
        response: {
          leads: leadsList.map((lead) => ({
            ...LeadsRepository.formatLeadResponse(lead),
            acquisition: acquisitionByLead.get(lead.id),
          })),
        },
        paginationInfo: {
          totalCount: total,
          pageCount: totalPages,
        },
        countsByStatus,
      });
    } catch (error) {
      logger.error("Error listing leads", parseError(error));
      return fail({
        message: t("leadsErrors.leads.get.error.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Convert lead - handles both anonymous lead conversion and user-lead relationship establishment (public API with auth)
   */
  static async convertLead(
    leadId: string,
    options: {
      userId: string;
      email: string;
      completeSignup?: boolean;
      additionalData?: {
        businessName?: string;
        contactName?: string;
        phone?: string;
        website?: string;
      };
    },
    logger: EndpointLogger,
    t: LeadsT,
  ): Promise<ResponseType<LeadResponseType>> {
    return await LeadsRepository.convertLeadInternal(
      leadId,
      options,
      logger,
      t,
    );
  }

  /**
   * Private helper methods
   */
  private static formatLeadResponse(
    lead: Lead & { linkedLeadsCount?: number; hasLinkedUser?: boolean },
  ): LeadResponseType {
    return {
      id: lead.id,
      email: lead.email,
      businessName: lead.businessName,
      contactName: lead.contactName,
      phone: lead.phone,
      website: lead.website,
      country: lead.country,
      language: lead.language,
      status: lead.status,
      source: lead.source,
      notes: lead.notes,
      convertedUserId: lead.convertedUserId,
      convertedAt: lead.convertedAt,
      signedUpAt: lead.signedUpAt,
      subscriptionConfirmedAt: lead.subscriptionConfirmedAt,
      currentCampaignStage: lead.currentCampaignStage,
      emailsSent: lead.emailsSent,
      lastEmailSentAt: lead.lastEmailSentAt,
      unsubscribedAt: lead.unsubscribedAt,
      emailsOpened: lead.emailsOpened,
      emailsClicked: lead.emailsClicked,
      lastEngagementAt: lead.lastEngagementAt,
      metadata: lead.metadata || {},
      createdAt: lead.createdAt,
      updatedAt: lead.updatedAt,
      linkedLeadsCount: lead.linkedLeadsCount ?? 0,
      hasLinkedUser: lead.hasLinkedUser ?? false,
      isBot: lead.isBot ?? false,
      referralCode: lead.referralCode ?? null,
    };
  }

  /**
   * Get referral codes used by a lead (pre-signup history from lead_referrals table)
   */
  private static async getLeadReferralHistory(
    leadId: string,
    logger: EndpointLogger,
  ): Promise<LeadDetailResponse["lead"]["referralHistory"]> {
    try {
      const rows = await db
        .select({
          code: referralCodes.code,
          ownerUserId: referralCodes.ownerUserId,
          clickedAt: leadReferrals.createdAt,
        })
        .from(leadReferrals)
        .leftJoin(
          referralCodes,
          eq(leadReferrals.referralCodeId, referralCodes.id),
        )
        .where(eq(leadReferrals.leadId, leadId))
        .orderBy(desc(leadReferrals.createdAt));

      return rows
        .filter(
          (r): r is { code: string; ownerUserId: string; clickedAt: Date } =>
            r.code !== null && r.ownerUserId !== null,
        )
        .map((r) => ({
          code: r.code,
          ownerUserId: r.ownerUserId,
          clickedAt: r.clickedAt,
        }));
    } catch (error) {
      logger.error("Error fetching lead referral history", {
        leadId,
        error: parseError(error).message,
      });
      return [];
    }
  }

  private static formatLeadDetailResponse(
    lead: Lead,
    linkedLeads: LeadDetailResponse["lead"]["linkedLeads"] = [],
    linkedUsers: LeadDetailResponse["lead"]["linkedUsers"] = [],
    referralHistory: LeadDetailResponse["lead"]["referralHistory"] = [],
  ): LeadDetailResponse {
    return {
      lead: {
        basicInfo: {
          id: lead.id,
          email: lead.email,
          businessName: lead.businessName,
          contactName: lead.contactName,
          status: lead.status,
        },
        contactDetails: {
          phone: lead.phone,
          website: lead.website,
          country: lead.country,
          language: lead.language,
        },
        campaignTracking: {
          source: lead.source,
          currentCampaignStage: lead.currentCampaignStage,
          emailJourneyVariant: lead.emailJourneyVariant,
          emailsSent: lead.emailsSent,
          lastEmailSentAt: lead.lastEmailSentAt,
        },
        engagement: {
          emailsOpened: lead.emailsOpened,
          emailsClicked: lead.emailsClicked,
          lastEngagementAt: lead.lastEngagementAt,
          unsubscribedAt: lead.unsubscribedAt,
        },
        conversion: {
          convertedUserId: lead.convertedUserId,
          convertedAt: lead.convertedAt,
          signedUpAt: lead.signedUpAt,
          subscriptionConfirmedAt: lead.subscriptionConfirmedAt,
        },
        metadata: {
          notes: lead.notes,
          metadata: lead.metadata || {},
          createdAt: lead.createdAt,
          updatedAt: lead.updatedAt,
        },
        identity: {
          ipAddress: lead.ipAddress,
          userAgent: lead.userAgent,
          deviceType: lead.deviceType,
          browser: lead.browser,
          os: lead.os,
          referralCode: lead.referralCode,
        },
        lifecycle: {
          bouncedAt: lead.bouncedAt,
          invalidAt: lead.invalidAt,
          campaignStartedAt: lead.campaignStartedAt,
        },
        linkedLeads,
        linkedUsers,
        referralHistory,
      },
    };
  }

  /**
   * Internal method to unsubscribe from newsletter
   * Handles newsletter opt-out as part of lead unsubscribe process
   */
  private static async unsubscribeFromNewsletterInternal(
    email: string,
    logger: EndpointLogger,
  ): Promise<void> {
    try {
      logger.debug("Unsubscribing from newsletter (internal)", { email });

      // Check if newsletter subscription exists
      const [subscription] = await db
        .select()
        .from(newsletterSubscriptions)
        .where(eq(newsletterSubscriptions.email, email))
        .limit(1);

      if (!subscription) {
        // Create an opt-out record for users who haven't subscribed yet
        // This prevents future unwanted subscriptions and ensures compliance
        logger.debug("Creating newsletter opt-out record for non-subscriber", {
          email,
        });

        await db.insert(newsletterSubscriptions).values({
          email,
          status: NewsletterSubscriptionStatus.UNSUBSCRIBED,
          marketingConsent: false,
          subscriptionDate: new Date(), // Required field
          unsubscribedDate: new Date(),
          source: "lead-unsubscribe",
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      } else if (
        subscription.status !== NewsletterSubscriptionStatus.UNSUBSCRIBED
      ) {
        // Update existing subscription status
        await db
          .update(newsletterSubscriptions)
          .set({
            status: NewsletterSubscriptionStatus.UNSUBSCRIBED,
            marketingConsent: false,
            unsubscribedDate: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(newsletterSubscriptions.email, email));
      }

      logger.debug("Newsletter opt-out completed", { email });
    } catch (error) {
      logger.error(
        "Error unsubscribing from newsletter (internal)",
        parseError(error),
      );
      // Don't re-throw - we want lead opt-out to succeed even if newsletter fails
    }
  }

  /**
   * Update lead status to unsubscribed when unsubscribing from newsletter
   * This method is called from newsletter unsubscribe to ensure lead status is updated
   */
  static async updateLeadStatusOnNewsletterUnsubscribe(
    email: string,
    logger: EndpointLogger,
    t: LeadsT,
  ): Promise<ResponseType<{ success: boolean; leadFound: boolean }>> {
    try {
      logger.debug("Updating lead status on newsletter unsubscribe", { email });

      // Check if lead exists with this email
      const [existingLead] = await db
        .select({ id: leads.id, status: leads.status })
        .from(leads)
        .where(eq(leads.email, email))
        .limit(1);

      if (!existingLead) {
        logger.debug("No lead found for email during newsletter unsubscribe", {
          email,
        });
        return success({
          success: true,
          leadFound: false,
        });
      }

      // Only update if lead is not already unsubscribed
      if (existingLead.status === LeadStatus.UNSUBSCRIBED) {
        logger.debug("Lead already unsubscribed", {
          email,
          leadId: existingLead.id,
        });
      } else {
        await db
          .update(leads)
          .set({
            status: LeadStatus.UNSUBSCRIBED,
            unsubscribedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(leads.email, email));

        logger.debug("Lead status updated to unsubscribed", {
          email,
          leadId: existingLead.id,
        });
      }

      return success({
        success: true,
        leadFound: true,
      });
    } catch (error) {
      logger.error(
        "Error updating lead status on newsletter unsubscribe",
        parseError(error).message,
      );
      return fail({
        message: t("leadsErrors.leads.get.error.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Internal: Get lead by ID (no auth required)
   * Used by internal services like tracking
   */
  static async getLeadByIdInternal(
    id: string,
    logger: EndpointLogger,
    t: LeadsT,
  ): Promise<ResponseType<LeadDetailResponse>> {
    try {
      logger.debug("Fetching lead by ID (internal)", { id });

      const [lead] = await db
        .select()
        .from(leads)
        .where(eq(leads.id, id))
        .limit(1);

      if (!lead) {
        return fail({
          message: t("leadsErrors.leads.get.error.not_found.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      const [linkedLeads, linkedUsers, referralHistory] = await Promise.all([
        LeadsRepository.getLinkedLeads(id, logger),
        LeadsRepository.getLinkedUsers(id, logger),
        LeadsRepository.getLeadReferralHistory(id, logger),
      ]);

      return success(
        LeadsRepository.formatLeadDetailResponse(
          lead,
          linkedLeads,
          linkedUsers,
          referralHistory,
        ),
      );
    } catch (error) {
      logger.error(
        "Error fetching lead by ID (internal)",
        error instanceof Error
          ? databaseFailureDiagnostics(error)
          : { errorType: typeof error },
      );
      return fail({
        message: t("leadsErrors.leads.get.error.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Internal: Update lead (no auth required, no status transition validation)
   * Used by internal services like tracking
   */
  static async updateLeadInternal(
    id: string,
    data: Partial<LeadUpdateType>,
    logger: EndpointLogger,
    t: LeadsT,
  ): Promise<ResponseType<LeadDetailResponse>> {
    let stage = "write-lead";
    const startedAt = performance.now();
    try {
      logger.debug("Updating lead (internal)", {
        id,
        updates: Object.keys(data),
      });

      // Filter out null values and prepare update data
      const updateData: Record<
        string,
        | string
        | number
        | boolean
        | Date
        | null
        | Record<string, string | number | boolean | null>
      > = {
        updatedAt: new Date(),
      };

      // Only include non-null values in the update
      Object.entries(data).forEach(([key, value]) => {
        if (key !== "metadata" && value !== null && value !== undefined) {
          updateData[key] = value;
        }
      });
      if (data.metadata) {
        updateData["metadata"] = sanitizeLeadUrlMetadata(data.metadata);
      }

      const [updatedLead] = await db
        .update(leads)
        .set(updateData)
        .where(eq(leads.id, id))
        .returning();

      if (!updatedLead) {
        return fail({
          message: t("leadsErrors.leads.patch.error.not_found.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      logger.debug("Lead updated successfully (internal)", { id });

      stage = "format-lead-response";
      return success(LeadsRepository.formatLeadDetailResponse(updatedLead));
    } catch (error) {
      const parsed = parseError(error);
      logger.error("Error updating lead (internal)", parsed, {
        ...databaseFailureDiagnostics(error instanceof Error ? error : parsed),
        stage,
        fields: Object.keys(data).toSorted().join(","),
        elapsedMs: Math.round(performance.now() - startedAt),
        poolTotal: rawPool.totalCount,
        poolIdle: rawPool.idleCount,
        poolWaiting: rawPool.waitingCount,
        poolCheckouts: describeAppPoolCheckouts(),
      });
      return fail({
        message: t("leadsErrors.leads.patch.error.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Internal: Set skill attribution on a lead.
   * @param overwrite - if false (default), only sets if skill_id is currently NULL (first-touch)
   *                    if true, always overwrites (e.g. user explicitly interacted with a skill)
   */
  static async updateLeadSkillId(
    leadId: string,
    skillId: string,
    overwrite: boolean,
    logger: EndpointLogger,
  ): Promise<boolean> {
    try {
      const [updated] = await db
        .update(leads)
        .set({ skillId, updatedAt: new Date() })
        .where(
          and(
            eq(leads.id, leadId),
            overwrite ? undefined : sql`${leads.skillId} IS NULL`,
          ),
        )
        .returning({ id: leads.id });
      if (!updated) {
        return false;
      }
      logger.debug("Lead skillId updated", { leadId, skillId, overwrite });
      return true;
    } catch (error) {
      logger.error("Failed to update lead skillId", {
        leadId,
        skillId,
        error: parseError(error).message,
      });
      return false;
    }
  }

  /**
   * Internal: Convert lead (no auth required)
   * Used by internal services like tracking
   */
  static async convertLeadInternal(
    leadId: string,
    options: {
      userId: string;
      email: string;
      completeSignup?: boolean;
      additionalData?: {
        businessName?: string;
        contactName?: string;
        phone?: string;
        website?: string;
      };
    },
    logger: EndpointLogger,
    t: LeadsT,
  ): Promise<ResponseType<LeadResponseType>> {
    try {
      logger.debug("Converting lead (internal)", {
        leadId,
        userId: options.userId,
        email: options.email,
        hasAdditionalData: !!options.additionalData,
      });

      // Use transaction to ensure data consistency
      const result = await withTransaction<ResponseType<LeadResponseType>>(
        logger,
        async (tx) => {
          if (options.userId) {
            const [user] = await tx
              .select({ id: users.id })
              .from(users)
              .where(eq(users.id, options.userId))
              .limit(1)
              .for("key share");
            if (!user) {
              logger.warn("Cannot convert lead for a missing user", {
                leadId,
                userId: options.userId,
              });
              return fail({
                message: t("leadsErrors.leads.patch.error.not_found.title"),
                errorType: ErrorResponseTypes.NOT_FOUND,
              });
            }
          }

          // Find the lead
          const [existingLead] = await tx
            .select()
            .from(leads)
            .where(eq(leads.id, leadId))
            .limit(1)
            .for("update");

          if (!existingLead) {
            return fail({
              message: t("leadsErrors.leads.patch.error.not_found.title"),
              errorType: ErrorResponseTypes.NOT_FOUND,
            });
          }

          // Check if lead is already converted to a user
          if (
            existingLead.convertedUserId &&
            options.userId &&
            !(
              options.completeSignup &&
              existingLead.convertedUserId === options.userId
            )
          ) {
            logger.debug("Lead already converted to user (internal)", {
              leadId,
              existingUserId: existingLead.convertedUserId,
              newUserId: options.userId,
            });
            return success(LeadsRepository.formatLeadResponse(existingLead));
          }

          // Prepare update data
          const updateData: Partial<Lead> = {
            updatedAt: new Date(),
          };

          // Handle anonymous lead conversion (email update)
          if (options.email && existingLead.metadata?.anonymous) {
            logger.debug(
              "Converting anonymous lead with real email (internal)",
              {
                leadId,
                oldEmail: existingLead.email,
                newEmail: options.email,
              },
            );

            // Check for duplicate email
            const [duplicateLead] = await tx
              .select()
              .from(leads)
              .where(eq(leads.email, options.email.toLowerCase().trim()))
              .limit(1);

            if (duplicateLead && duplicateLead.id !== existingLead.id) {
              // The email already belongs to another lead (newsletter,
              // campaign import, earlier visit). Failing here used to leave the
              // visitor's lead unlinked from the new account ("Lead conversion
              // failed"). Convert the visitor's lead below WITHOUT taking the
              // email. The email-owning lead is deliberately NOT linked to the
              // user: a user-lead link pools that lead's credit wallet (and
              // lead-owned data) into the account, and signup does not prove
              // ownership of the email - linking here would let anyone sign up
              // with someone else's newsletter email and inherit their guest
              // credits. Merge it only after the email is verified.
              logger.info(
                "Email already owned by another lead - converting visitor lead without it (email lead not linked)",
                {
                  leadId,
                  emailLeadId: duplicateLead.id,
                  userId: options.userId,
                },
              );
            } else {
              updateData.email = options.email.toLowerCase().trim();
              updateData.status = getWebsiteUserStatus(existingLead.status);
              updateData.metadata = {
                ...sanitizeLeadUrlMetadata(existingLead.metadata),
                anonymous: false,
                convertedAt: new Date().toISOString(),
                originalEmail: existingLead.email,
              };
            }
          }

          // Handle additional data updates
          if (options.additionalData) {
            if (options.additionalData.businessName) {
              updateData.businessName = options.additionalData.businessName;
            }
            if (options.additionalData.contactName) {
              updateData.contactName = options.additionalData.contactName;
            }
            if (options.additionalData.phone) {
              updateData.phone = options.additionalData.phone;
            }
            if (options.additionalData.website) {
              updateData.website = options.additionalData.website;
            }
          }

          // Handle user-lead relationship establishment
          if (options.userId) {
            updateData.status = LeadStatus.SIGNED_UP;
            updateData.convertedUserId = options.userId;
            updateData.convertedAt = existingLead.convertedAt ?? new Date();
            updateData.signedUpAt = existingLead.signedUpAt ?? new Date();

            // Check if user-lead relationship already exists
            const [existingRelationship] = await tx
              .select()
              .from(userLeadLinks)
              .where(
                and(
                  eq(userLeadLinks.userId, options.userId),
                  eq(userLeadLinks.leadId, existingLead.id),
                ),
              )
              .limit(1);

            if (existingRelationship) {
              logger.debug("User-lead relationship already exists (internal)", {
                userId: options.userId,
                leadId: existingLead.id,
                relationshipId: existingRelationship.id,
              });
            } else {
              await tx
                .insert(userLeadLinks)
                .values({
                  userId: options.userId,
                  leadId: existingLead.id,
                  linkReason: "manual",
                })
                .onConflictDoNothing();

              logger.debug("User-lead relationship created (internal)", {
                userId: options.userId,
                leadId: existingLead.id,
              });
            }
          }

          // Apply updates
          const [updatedLead] = await tx
            .update(leads)
            .set(updateData)
            .where(eq(leads.id, existingLead.id))
            .returning();

          return success(LeadsRepository.formatLeadResponse(updatedLead));
        },
      );

      if (result?.success) {
        logger.debug("Lead converted successfully (internal)", {
          leadId,
          userId: options.userId,
          email: options.email,
        });
        // Halt COLD and NEWSLETTER_NURTURE campaigns on signup
        const { campaignSchedulerService } =
          await import("@/leads/campaigns/emails");
        await campaignSchedulerService.haltCampaignsForStatusChange(
          leadId,
          LeadStatus.SIGNED_UP,
          logger,
        );
      }

      return result;
    } catch (error) {
      logger.error("Error converting lead (internal)", parseError(error));
      return fail({
        message: t("leadsErrors.leads.patch.error.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Internal: Record engagement event for a lead (no auth required)
   * Used by internal services like tracking
   */
  static async recordEngagementInternal(
    data: {
      leadId: string;
      engagementType: typeof EngagementTypesValue;
      campaignId?: string;
      metadata?: Record<string, string | number | boolean>;
      ipAddress?: string;
      userAgent?: string;
    },
    logger: EndpointLogger,
    t: LeadsT,
  ): Promise<ResponseType<LeadEngagementResponseOutput>> {
    try {
      logger.debug("Recording lead engagement", {
        leadId: data.leadId,
        engagementType: data.engagementType,
        campaignId: data.campaignId,
      });

      return await withTransaction<ResponseType<LeadEngagementResponseOutput>>(
        logger,
        async (tx) => {
          // Lock the lead through the insert and counter updates.
          const [lead] = await tx
            .select({ id: leads.id })
            .from(leads)
            .where(eq(leads.id, data.leadId))
            .limit(1)
            .for("update");

          if (!lead) {
            logger.warn(
              "[LeadEngagement] Lead not found - engagement dropped",
              {
                leadId: data.leadId,
                engagementType: data.engagementType,
              },
            );
            return fail({
              message: t(
                "leadsErrors.leadsEngagement.post.error.validation.title",
              ),
              errorType: ErrorResponseTypes.NOT_FOUND,
            });
          }

          // Create the engagement record
          const [engagement] = await tx
            .insert(leadEngagements)
            .values({
              leadId: data.leadId,
              campaignId: data.campaignId || null,
              engagementType: data.engagementType,
              metadata: sanitizeLeadUrlMetadata(data.metadata ?? {}),
              ipAddress: data.ipAddress || null,
              userAgent: data.userAgent || null,
            })
            .returning();

          if (!engagement) {
            logger.error(
              "[LeadEngagement] Insert returned no row - engagement not recorded",
              {
                leadId: data.leadId,
                engagementType: data.engagementType,
                campaignId: data.campaignId,
              },
            );
            return fail({
              message: t("leadsErrors.leadsEngagement.post.error.server.title"),
              errorType: ErrorResponseTypes.DATABASE_ERROR,
            });
          }

          // Update lead engagement counters
          const updateData: Record<string, Date | ReturnType<typeof sql>> = {
            lastEngagementAt: new Date(),
            updatedAt: new Date(),
          };

          if (data.engagementType === EngagementTypes.EMAIL_OPEN) {
            updateData.emailsOpened = sql`${leads.emailsOpened} + 1`;
          } else if (data.engagementType === EngagementTypes.EMAIL_CLICK) {
            updateData.emailsClicked = sql`${leads.emailsClicked} + 1`;
          }

          await tx
            .update(leads)
            .set(updateData)
            .where(eq(leads.id, data.leadId));

          // Update campaign if provided
          if (data.campaignId) {
            const campaignUpdateData: Record<string, Date> = {
              updatedAt: new Date(),
            };

            if (data.engagementType === EngagementTypes.EMAIL_OPEN) {
              // Only update timestamp, keep status as SENT
              campaignUpdateData.openedAt = new Date();
            } else if (data.engagementType === EngagementTypes.EMAIL_CLICK) {
              // Only update timestamp, keep status as SENT
              campaignUpdateData.clickedAt = new Date();
              // Also mark as opened if not already opened
              const [campaign] = await tx
                .select({ openedAt: emailCampaigns.openedAt })
                .from(emailCampaigns)
                .where(eq(emailCampaigns.id, data.campaignId))
                .limit(1);

              if (campaign && !campaign.openedAt) {
                campaignUpdateData.openedAt = new Date();
              }
            }

            await tx
              .update(emailCampaigns)
              .set(campaignUpdateData)
              .where(eq(emailCampaigns.id, data.campaignId));
          }

          logger.debug("Engagement recorded successfully", {
            engagementId: engagement.id,
            leadId: lead.id,
            engagementType: data.engagementType,
          });

          return success<LeadEngagementResponseOutput>({
            id: engagement.id,
            responseEngagementType: engagement.engagementType,
            responseCampaignId: engagement.campaignId || undefined,
            responseMetadata: engagement.metadata || {},
            timestamp: engagement.timestamp,
            ipAddress: engagement.ipAddress || undefined,
            userAgent: engagement.userAgent || undefined,
            createdAt: engagement.timestamp,
            responseLeadId: engagement.leadId,
          });
        },
      );
    } catch (error) {
      const leadEmailConflict =
        error instanceof Error ? leadEmailUniqueViolation(error) : undefined;
      if (leadEmailConflict) {
        const peerEvidence = await db
          .execute<{ hasPeer: boolean }>(leadEmailPeerQuery(data.leadId))
          .then(
            ({ rows }) => (rows[0]?.hasPeer ? "confirmed" : "no-peer"),
            () => "lookup-failed",
          );
        logger.error(
          "Error recording engagement: lead email index rejected the transaction",
          {
            ...leadEmailConflict,
            peerEvidence,
            engagementType: data.engagementType,
            transactionCommitted: false,
          },
        );
        return fail({
          message: t("leadsErrors.leadsEngagement.post.error.server.title"),
          errorType: ErrorResponseTypes.DATABASE_ERROR,
        });
      }
      logger.error("Error recording engagement", parseError(error));
      return fail({
        message: t("leadsErrors.leadsEngagement.post.error.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Export leads to CSV or Excel
   */
  static async exportLeads(
    query: LeadExportRequestOutput,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<LeadExportResponseOutput>> {
    const { t } = scopedTranslation.scopedT(locale);
    try {
      logger.debug("Exporting leads", {
        format: query.format,
      });

      // Build where conditions (similar to listLeads)
      const conditions: SQL[] = [eq(leads.isBot, false)];

      if (query.status) {
        conditions.push(eq(leads.status, query.status));
      }

      if (query.country) {
        conditions.push(eq(leads.country, query.country));
      }

      if (query.language) {
        conditions.push(eq(leads.language, query.language));
      }

      if (query.source) {
        conditions.push(eq(leads.source, query.source));
      }

      const searchCondition = leadSearchFilter(query.search);
      if (searchCondition) {
        conditions.push(searchCondition);
      }

      if (query.dateFrom) {
        conditions.push(gte(leads.createdAt, new Date(query.dateFrom)));
      }

      if (query.dateTo) {
        conditions.push(lte(leads.createdAt, new Date(query.dateTo)));
      }

      const whereClause =
        conditions.length > 0 ? and(...conditions) : undefined;

      // Get leads data
      const leadsData = await db
        .select()
        .from(leads)
        .where(whereClause)
        .orderBy(desc(leads.createdAt));

      const rows = LeadsRepository.exportRows(
        leadsData,
        query.includeMetadata,
        query.includeEngagementData,
        t,
      );

      const dateString = new Date().toISOString().split("T")[0];
      const isCsv = query.format === ExportFormat.CSV;
      const fileName = `leads_export_${dateString}.${isCsv ? "csv" : "xlsx"}`;
      let fileContent: string;
      if (isCsv) {
        const csv = rows
          .map((row) =>
            row
              .map((value) => {
                const safe = /^[\s]*[=+@-]/u.test(value) ? `'${value}` : value;
                return /[",\n\r]/u.test(safe)
                  ? `"${safe.replaceAll('"', '""')}"`
                  : safe;
              })
              .join(","),
          )
          .join("\r\n");
        fileContent = Buffer.from(csv, "utf8").toString("base64");
      } else {
        const { utils, write } = await import("xlsx");
        const workbook = utils.book_new();
        utils.book_append_sheet(workbook, utils.aoa_to_sheet(rows));
        fileContent = Buffer.from(
          write(workbook, { bookType: "xlsx", type: "buffer" }),
        ).toString("base64");
      }

      logger.debug("Leads exported successfully", {
        totalRecords: leadsData.length,
        format: query.format,
        fileName,
      });

      return success({
        fileName,
        fileContent,
        mimeType:
          query.format === ExportFormat.CSV ? MimeType.CSV : MimeType.XLSX,
        totalRecords: leadsData.length,
        exportedAt: new Date(),
      });
    } catch (error) {
      logger.error("Error exporting leads", parseError(error));
      return fail({
        message: t("leadsErrors.leadsExport.get.error.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Use the same header and column order in both spreadsheet formats.
   */
  private static exportRows(
    leadsData: Lead[],
    includeMetadata: boolean,
    includeEngagementData: boolean,
    t: LeadsT,
  ): string[][] {
    const headers = [
      t("export.headers.email"),
      t("export.headers.businessName"),
      t("export.headers.contactName"),
      t("export.headers.phone"),
      t("export.headers.website"),
      t("export.headers.country"),
      t("export.headers.language"),
      t("export.headers.status"),
      t("export.headers.source"),
      t("export.headers.notes"),
    ];

    if (includeMetadata) {
      headers.push(
        t("export.headers.createdAt"),
        t("export.headers.updatedAt"),
        t("export.headers.ipAddress"),
        t("export.headers.userAgent"),
        t("export.headers.deviceType"),
        t("export.headers.browser"),
        t("export.headers.os"),
        t("export.headers.referralCode"),
      );
    }

    if (includeEngagementData) {
      headers.push(
        t("export.headers.emailsSent"),
        t("export.headers.emailsOpened"),
        t("export.headers.emailsClicked"),
        t("export.headers.lastEmailSent"),
        t("export.headers.lastEngagement"),
        t("export.headers.unsubscribedAt"),
      );
    }

    if (includeMetadata) {
      headers.push(t("export.headers.metadata"));
    }

    const rows = leadsData.map((lead) => {
      const row = [
        lead.email,
        lead.businessName,
        lead.contactName,
        lead.phone || "",
        lead.website || "",
        lead.country,
        lead.language,
        lead.status,
        lead.source || "",
        lead.notes || "",
      ];

      if (includeMetadata) {
        row.push(
          lead.createdAt.toISOString(),
          lead.updatedAt.toISOString(),
          lead.ipAddress || "",
          lead.userAgent || "",
          lead.deviceType || "",
          lead.browser || "",
          lead.os || "",
          lead.referralCode || "",
        );
      }

      if (includeEngagementData) {
        row.push(
          lead.emailsSent.toString(),
          lead.emailsOpened.toString(),
          lead.emailsClicked.toString(),
          lead.lastEmailSentAt?.toISOString() || "",
          lead.lastEngagementAt?.toISOString() || "",
          lead.unsubscribedAt?.toISOString() || "",
        );
      }

      if (includeMetadata) {
        row.push(JSON.stringify(lead.metadata || {}));
      }

      return row;
    });

    return [headers, ...rows.map((row) => row.map((value) => value ?? ""))];
  }

  /**
   * Batch update leads based on filter criteria
   */
  static async batchUpdateLeads(
    data: BatchUpdateRequestOutput,
    logger: EndpointLogger,
    t: LeadsT,
  ): Promise<
    ResponseType<{
      success: boolean;
      totalMatched: number;
      totalProcessed: number;
      totalUpdated: number;
      errors: Array<{ leadId: string; error: string }>;
      preview: Array<{
        id: string;
        email: string | null;
        businessName: string;
        currentStatus: typeof LeadStatusValue;
        currentCampaignStage: typeof EmailCampaignStageValue | null;
      }> | null;
    }>
  > {
    try {
      const {
        search,
        status,
        currentCampaignStage,
        source,
        updates,
        dryRun,
        maxRecords,
      } = data;

      logger.debug("Starting batch update", {
        filters: {
          search,
          status,
          currentCampaignStage,
          source,
        },
        updates: Object.keys(updates),
        dryRun,
        maxRecords,
      });

      // Build where conditions (same logic as listLeads)
      const conditions: SQL[] = [eq(leads.isBot, false)];

      // Handle status filters (can be array)
      if (status && Array.isArray(status) && status.length > 0) {
        const mappedStatuses = status
          .map((filter: typeof LeadStatusFilterValue) =>
            mapStatusFilter(filter),
          )
          .filter(
            (s): s is NonNullable<ReturnType<typeof mapStatusFilter>> =>
              s !== null,
          );
        if (mappedStatuses.length > 0) {
          conditions.push(
            or(...mappedStatuses.map((s) => eq(leads.status, s)))!,
          );
        }
      } else if (status && !Array.isArray(status)) {
        const dbStatus = mapStatusFilter(status);
        if (dbStatus !== null) {
          conditions.push(eq(leads.status, dbStatus));
        }
      }

      // Handle campaign stage filters (can be array)
      if (
        currentCampaignStage &&
        Array.isArray(currentCampaignStage) &&
        currentCampaignStage.length > 0
      ) {
        const mappedStages = currentCampaignStage
          .map((filter: typeof EmailCampaignStageFilterValue) =>
            mapCampaignStageFilter(filter),
          )
          .filter(
            (s): s is NonNullable<ReturnType<typeof mapCampaignStageFilter>> =>
              s !== null,
          );
        if (mappedStages.length > 0) {
          conditions.push(
            or(...mappedStages.map((s) => eq(leads.currentCampaignStage, s)))!,
          );
        }
      } else if (currentCampaignStage && !Array.isArray(currentCampaignStage)) {
        const dbStage = mapCampaignStageFilter(currentCampaignStage);
        if (dbStage !== null) {
          conditions.push(eq(leads.currentCampaignStage, dbStage));
        }
      }

      // Handle source filters (can be array)
      if (source && Array.isArray(source) && source.length > 0) {
        const mappedSources = source
          .map((filter: typeof LeadSourceFilterValue) =>
            mapSourceFilter(filter),
          )
          .filter(
            (s): s is NonNullable<ReturnType<typeof mapSourceFilter>> =>
              s !== null,
          );
        if (mappedSources.length > 0) {
          conditions.push(
            or(...mappedSources.map((s) => eq(leads.source, s)))!,
          );
        }
      } else if (source && !Array.isArray(source)) {
        const dbSource = mapSourceFilter(source);
        if (dbSource !== null) {
          conditions.push(eq(leads.source, dbSource));
        }
      }

      const searchCondition = leadSearchFilter(search);
      if (searchCondition) {
        conditions.push(searchCondition);
      }

      // Build the query - Drizzle maintains type through method chaining
      const baseQuery = db.select().from(leads);
      const queryWithConditions =
        conditions.length > 0 ? baseQuery.where(and(...conditions)) : baseQuery;

      // Apply default ordering by createdAt DESC for batch operations
      const queryWithOrdering = queryWithConditions.orderBy(
        desc(leads.createdAt),
      );

      // Apply scope-based limit - batch always processes all matching records up to maxRecords
      const finalQuery = queryWithOrdering.limit(maxRecords);

      // Get matching leads
      const matchingLeads = await finalQuery;

      logger.debug("Found matching leads", { count: matchingLeads.length });

      // If dry run, return preview
      if (dryRun) {
        const preview = matchingLeads.map((lead) => ({
          id: lead.id,
          email: lead.email,
          businessName: lead.businessName,
          currentStatus: lead.status,
          currentCampaignStage: lead.currentCampaignStage,
        }));

        return success({
          success: true,
          totalMatched: matchingLeads.length,
          totalProcessed: 0,
          totalUpdated: 0,
          errors: [],
          preview,
        });
      }

      // Perform actual updates
      const errors: Array<{ leadId: string; error: string }> = [];
      let totalUpdated = 0;

      // Prepare update data with proper type safety
      const updateData: Record<
        string,
        | string
        | number
        | boolean
        | Date
        | null
        | Record<string, string | number | boolean | null>
      > = {
        updatedAt: new Date(),
      };

      // Only include non-null values in the update
      if (updates.status !== null && updates.status !== undefined) {
        updateData.status = updates.status;
      }
      if (
        updates.currentCampaignStage !== null &&
        updates.currentCampaignStage !== undefined
      ) {
        updateData.currentCampaignStage = updates.currentCampaignStage;
      }
      if (updates.source !== null && updates.source !== undefined) {
        updateData.source = updates.source;
      }
      if (updates.notes !== null && updates.notes !== undefined) {
        updateData.notes = updates.notes;
      }

      // Use transaction for batch update
      await withTransaction(logger, async (tx) => {
        for (const lead of matchingLeads) {
          try {
            // If status is being updated, validate the transition
            if (
              updates.status &&
              updates.status !== lead.status &&
              !isStatusTransitionAllowed(lead.status, updates.status)
            ) {
              errors.push({
                leadId: lead.id,
                error: t("leadsErrors.batch.update.error.default"),
              });
              continue;
            }

            await tx.update(leads).set(updateData).where(eq(leads.id, lead.id));
            totalUpdated++;

            // Trigger campaign lifecycle transitions for status changes (fire-and-forget, outside tx)
            if (updates.status && updates.status !== lead.status) {
              const { campaignSchedulerService } =
                await import("@/leads/campaigns/emails");
              await campaignSchedulerService.haltCampaignsForStatusChange(
                lead.id,
                updates.status,
                logger,
              );
            }
          } catch (error) {
            logger.error(
              "Error updating lead in batch",
              parseError(error).message,
            );
            errors.push({
              leadId: lead.id,
              error: parseError(error).toString(),
            });
          }
        }
      });

      logger.debug("Batch update completed", {
        totalMatched: matchingLeads.length,
        totalUpdated,
        errors: errors.length,
      });

      return success({
        success: true,
        totalMatched: matchingLeads.length,
        totalProcessed: matchingLeads.length,
        totalUpdated,
        errors,
        preview: null,
      });
    } catch (error) {
      logger.error("Error in batch update", parseError(error));
      return fail({
        message: t("leadsErrors.batch.update.error.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Batch delete leads based on filter criteria
   */
  static async batchDeleteLeads(
    data: {
      search?: string;
      status?: typeof LeadStatusFilterValue | (typeof LeadStatusFilterValue)[];
      currentCampaignStage?:
        | typeof EmailCampaignStageFilterValue
        | (typeof EmailCampaignStageFilterValue)[];
      country?: CountryFilter;
      language?: LanguageFilter;
      source?: typeof LeadSourceFilterValue | (typeof LeadSourceFilterValue)[];
      sortBy?: (typeof LeadSortFieldValue)[];
      sortOrder?: (typeof SortOrderValue)[];
      scope?: typeof BatchOperationScopeValue;
      page?: number;
      pageSize?: number;
      confirmDelete: boolean;
      dryRun?: boolean;
      maxRecords?: number;
    },
    logger: EndpointLogger,
    t: LeadsT,
  ): Promise<
    ResponseType<{
      success: boolean;
      totalMatched: number;
      totalProcessed: number;
      totalDeleted: number;
      errors: Array<{ leadId: string; error: string }>;
      preview: Array<{
        id: string;
        email: string | null;
        businessName: string;
        currentStatus: typeof LeadStatusValue;
        currentCampaignStage: typeof EmailCampaignStageValue | null;
      }> | null;
    }>
  > {
    try {
      const {
        search,
        status,
        currentCampaignStage,
        country,
        language,
        source,
        sortBy = [LeadSortField.CREATED_AT],
        sortOrder = [SortOrder.DESC],
        scope = BatchOperationScope.ALL_PAGES,
        page = 1,
        pageSize = 20,
        confirmDelete,
        dryRun = false,
        maxRecords = 1000,
      } = data;

      logger.debug("Starting batch delete", {
        filters: {
          search,
          status,
          currentCampaignStage,
          country,
          language,
          source,
        },
        scope,
        page,
        pageSize,
        confirmDelete,
        dryRun,
        maxRecords,
      });

      // Validation: confirmDelete must be true for actual deletion
      if (!dryRun && !confirmDelete) {
        return fail({
          message: t("leadsErrors.batch.update.error.validation.title"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }

      // Build the query using the same logic as list endpoint and batchUpdateLeads
      const conditions: SQL[] = [eq(leads.isBot, false)];

      const searchCondition = leadSearchFilter(search);
      if (searchCondition) {
        conditions.push(searchCondition);
      }

      // Handle status filters (can be array)
      if (status && Array.isArray(status) && status.length > 0) {
        const mappedStatuses = status
          .map((filter: typeof LeadStatusFilterValue) =>
            mapStatusFilter(filter),
          )
          .filter(
            (s): s is NonNullable<ReturnType<typeof mapStatusFilter>> =>
              s !== null,
          );
        if (mappedStatuses.length > 0) {
          conditions.push(
            or(...mappedStatuses.map((s) => eq(leads.status, s)))!,
          );
        }
      } else if (status && !Array.isArray(status)) {
        const dbStatus = mapStatusFilter(status);
        if (dbStatus !== null) {
          conditions.push(eq(leads.status, dbStatus));
        }
      }

      // Handle campaign stage filters (can be array)
      if (
        currentCampaignStage &&
        Array.isArray(currentCampaignStage) &&
        currentCampaignStage.length > 0
      ) {
        const mappedStages = currentCampaignStage
          .map((filter: typeof EmailCampaignStageFilterValue) =>
            mapCampaignStageFilter(filter),
          )
          .filter(
            (s): s is NonNullable<ReturnType<typeof mapCampaignStageFilter>> =>
              s !== null,
          );
        if (mappedStages.length > 0) {
          conditions.push(
            or(...mappedStages.map((s) => eq(leads.currentCampaignStage, s)))!,
          );
        }
      } else if (currentCampaignStage && !Array.isArray(currentCampaignStage)) {
        const dbStage = mapCampaignStageFilter(currentCampaignStage);
        if (dbStage !== null) {
          conditions.push(eq(leads.currentCampaignStage, dbStage));
        }
      }

      // Handle source filters (can be array)
      if (source && Array.isArray(source) && source.length > 0) {
        const mappedSources = source
          .map((filter: typeof LeadSourceFilterValue) =>
            mapSourceFilter(filter),
          )
          .filter(
            (s): s is NonNullable<ReturnType<typeof mapSourceFilter>> =>
              s !== null,
          );
        if (mappedSources.length > 0) {
          conditions.push(
            or(...mappedSources.map((s) => eq(leads.source, s)))!,
          );
        }
      } else if (source && !Array.isArray(source)) {
        const dbSource = mapSourceFilter(source);
        if (dbSource !== null) {
          conditions.push(eq(leads.source, dbSource));
        }
      }

      // Handle country filters (can be array)
      if (country && Array.isArray(country) && country.length > 0) {
        const mappedCountries = country
          .map((filter: CountryFilter) => convertCountryFilter(filter))
          .filter((c): c is NonNullable<Countries> => c !== null);
        if (mappedCountries.length > 0) {
          conditions.push(
            or(...mappedCountries.map((c) => eq(leads.country, c)))!,
          );
        }
      } else if (country && !Array.isArray(country)) {
        const dbCountry = convertCountryFilter(country);
        if (dbCountry !== null) {
          conditions.push(eq(leads.country, dbCountry));
        }
      }

      // Handle language filters (can be array)
      if (language && Array.isArray(language) && language.length > 0) {
        const mappedLanguages = language
          .map((filter: LanguageFilter) => convertLanguageFilter(filter))
          .filter((l): l is NonNullable<Languages> => l !== null);
        if (mappedLanguages.length > 0) {
          conditions.push(
            or(...mappedLanguages.map((l) => eq(leads.language, l)))!,
          );
        }
      } else if (language && !Array.isArray(language)) {
        const dbLanguage = convertLanguageFilter(language);
        if (dbLanguage !== null) {
          conditions.push(eq(leads.language, dbLanguage));
        }
      }

      const whereClause =
        conditions.length > 0 ? and(...conditions) : undefined;

      logger.debug("Applied filter conditions", {
        totalConditions: conditions.length,
        hasWhereClause: !!whereClause,
      });

      // Apply sorting
      const sortByField = Array.isArray(sortBy)
        ? sortBy[0]
        : (sortBy ?? LeadSortField.CREATED_AT);
      const sortDirection = Array.isArray(sortOrder)
        ? sortOrder[0]
        : (sortOrder ?? SortOrder.DESC);

      let orderClause;
      switch (sortByField) {
        case LeadSortField.EMAIL:
          orderClause =
            sortDirection === SortOrder.ASC ? leads.email : desc(leads.email);
          break;
        case LeadSortField.BUSINESS_NAME:
          orderClause =
            sortDirection === SortOrder.ASC
              ? leads.businessName
              : desc(leads.businessName);
          break;
        case LeadSortField.UPDATED_AT:
          orderClause =
            sortDirection === SortOrder.ASC
              ? leads.updatedAt
              : desc(leads.updatedAt);
          break;
        case LeadSortField.LAST_ENGAGEMENT_AT:
          orderClause =
            sortDirection === SortOrder.ASC
              ? leads.lastEngagementAt
              : desc(leads.lastEngagementAt);
          break;
        default:
          orderClause =
            sortDirection === SortOrder.ASC
              ? leads.createdAt
              : desc(leads.createdAt);
      }

      // Build query with Drizzle's type-safe chaining
      const baseQuery = db
        .select()
        .from(leads)
        .where(whereClause)
        .orderBy(orderClause);

      // Apply scope-based pagination or limit - Drizzle maintains type through method chaining
      const finalQuery =
        scope === BatchOperationScope.CURRENT_PAGE
          ? baseQuery.limit(pageSize).offset((page - 1) * pageSize)
          : baseQuery.limit(maxRecords);

      const matchingLeads = await finalQuery;

      logger.debug("Found matching leads for deletion", {
        count: matchingLeads.length,
        scope,
        page,
        pageSize,
        maxRecords,
        appliedLimit:
          scope === BatchOperationScope.CURRENT_PAGE ? pageSize : maxRecords,
      });

      // If dry run, return preview
      if (dryRun) {
        const preview = matchingLeads.map((lead) => ({
          id: lead.id,
          email: lead.email,
          businessName: lead.businessName,
          currentStatus: lead.status,
          currentCampaignStage: lead.currentCampaignStage,
        }));

        return success({
          success: true,
          totalMatched: matchingLeads.length,
          totalProcessed: 0,
          totalDeleted: 0,
          errors: [],
          preview,
        });
      }

      // Perform actual deletion
      let totalDeleted = 0;
      const errors: Array<{ leadId: string; error: string }> = [];

      logger.debug("Starting actual deletion", {
        leadsToDelete: matchingLeads.length,
        scope,
        dryRun: false,
      });

      // Use transaction for batch delete
      await withTransaction(logger, async (tx) => {
        for (const lead of matchingLeads) {
          try {
            logger.debug("Deleting individual lead", {
              leadId: lead.id,
              email: lead.email,
              businessName: lead.businessName,
            });
            await tx.delete(leads).where(eq(leads.id, lead.id));
            totalDeleted++;
          } catch (error) {
            logger.error(
              "Error deleting lead in batch",
              parseError(error).message,
            );
            errors.push({
              leadId: lead.id,
              error: parseError(error).toString(),
            });
          }
        }
      });

      logger.debug("Batch delete completed", {
        totalMatched: matchingLeads.length,
        totalDeleted,
        errors: errors.length,
        scope,
        expectedDeletions:
          scope === BatchOperationScope.CURRENT_PAGE
            ? Math.min(pageSize, matchingLeads.length)
            : matchingLeads.length,
        actualDeletions: totalDeleted,
        deletionMatch: totalDeleted === matchingLeads.length,
      });

      return success({
        success: true,
        totalMatched: matchingLeads.length,
        totalProcessed: matchingLeads.length,
        totalDeleted,
        errors,
        preview: null,
      });
    } catch (error) {
      logger.error("Error in batch delete", parseError(error));
      return fail({
        message: t("leadsErrors.batch.update.error.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Link two leads together (for credit pool sharing)
   * Creates a bidirectional link in the lead_lead_links table
   */
  static async linkLeadToLead(
    leadId1: string,
    leadId2: string,
    linkReason: "track_page" | "referral" | "manual" | "test" | "ip_match",
    logger: EndpointLogger,
    t: LeadsT,
  ): Promise<ResponseType<void>> {
    try {
      // Ensure leads are different
      if (leadId1 === leadId2) {
        return fail({
          message: t("errors.cannotLinkLeadToItself"),
          errorType: ErrorResponseTypes.BAD_REQUEST,
        });
      }

      // Normalize order (always store smaller UUID first for consistency)
      const [normalizedLead1, normalizedLead2] =
        leadId1 < leadId2 ? [leadId1, leadId2] : [leadId2, leadId1];

      await withTransaction(logger, async (tx) => {
        await tx
          .insert(leadLeadLinks)
          .values({
            leadId1: normalizedLead1,
            leadId2: normalizedLead2,
            linkReason,
          })
          .onConflictDoNothing();
      });

      logger.info("Linked leads together", {
        leadId1: normalizedLead1,
        leadId2: normalizedLead2,
        linkReason,
      });

      return success();
    } catch (error) {
      logger.error("Failed to link leads", parseError(error));
      return fail({
        message: t("errors.linkFailed"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Get all leads linked to a given lead (via lead_lead_links)
   * Returns the linked lead summaries for display in lead detail view
   */
  private static async getLinkedLeads(
    leadId: string,
    logger: EndpointLogger,
  ): Promise<
    Array<{
      linkedLeadId: string;
      linkReason: string;
      linkedAt: Date;
      email: string | null;
      businessName: string;
      status: typeof LeadStatusValue;
      ipAddress: string | null;
      userAgent: string | null;
      createdAt: Date;
    }>
  > {
    try {
      const links = await db
        .select({
          linkedLeadId: sql<string>`CASE WHEN ${leadLeadLinks.leadId1} = ${leadId} THEN ${leadLeadLinks.leadId2} ELSE ${leadLeadLinks.leadId1} END`,
          linkReason: leadLeadLinks.linkReason,
          linkedAt: leadLeadLinks.linkedAt,
          email: leads.email,
          businessName: leads.businessName,
          status: sql<typeof LeadStatusValue>`${leads.status}`,
          ipAddress: leads.ipAddress,
          userAgent: leads.userAgent,
          createdAt: leads.createdAt,
        })
        .from(leadLeadLinks)
        .innerJoin(
          leads,
          sql`${leads.id} = CASE WHEN ${leadLeadLinks.leadId1} = ${leadId} THEN ${leadLeadLinks.leadId2} ELSE ${leadLeadLinks.leadId1} END`,
        )
        .where(
          or(
            eq(leadLeadLinks.leadId1, leadId),
            eq(leadLeadLinks.leadId2, leadId),
          ),
        );

      return links;
    } catch (error) {
      logger.error("Error fetching linked leads", parseError(error));
      return [];
    }
  }

  /**
   * Get all users linked to a given lead (via user_lead_links)
   * Returns user summaries for display in lead detail view
   */
  private static async getLinkedUsers(
    leadId: string,
    logger: EndpointLogger,
  ): Promise<
    Array<{
      userId: string;
      linkReason: string;
      linkedAt: Date;
      email: string;
      publicName: string;
    }>
  > {
    try {
      const links = await db
        .select({
          userId: userLeadLinks.userId,
          linkReason: userLeadLinks.linkReason,
          linkedAt: userLeadLinks.linkedAt,
          email: users.email,
          publicName: users.publicName,
        })
        .from(userLeadLinks)
        .innerJoin(users, eq(users.id, userLeadLinks.userId))
        .where(eq(userLeadLinks.leadId, leadId));

      return links;
    } catch (error) {
      logger.error("Error fetching linked users", parseError(error));
      return [];
    }
  }

  /**
   * Find anonymous leads with the same IP for IP-match linking
   * Used by the nightly IP-match cron task
   * Returns pairs of lead IDs that share an IP and should be linked
   */
  static async findLeadPairsByIp(
    windowDays: number,
    logger: EndpointLogger,
  ): Promise<Array<{ leadId1: string; leadId2: string; ipAddress: string }>> {
    try {
      const windowStart = new Date(
        Date.now() - windowDays * 24 * 60 * 60 * 1000,
      );

      // Generate each pair in UUID order so the batch can stop at the limit
      // without sorting or deduplicating the full same-IP join.
      const pairs = await db.execute<{
        lead_id1: string;
        lead_id2: string;
        ip_address: string;
      }>(
        sql`
          SELECT
            l1.id AS lead_id1,
            l2.id AS lead_id2,
            l1.ip_address
          FROM leads l1
          JOIN leads l2 ON l1.ip_address = l2.ip_address AND l1.id < l2.id
          WHERE l1.ip_address IS NOT NULL
            AND l1.status = ${LeadStatus.WEBSITE_USER}
            AND l2.status = ${LeadStatus.WEBSITE_USER}
            AND l1.created_at > ${windowStart}
            AND l2.created_at > ${windowStart}
            AND COALESCE(l1.metadata->>${IP_LINK_EXEMPT_METADATA_KEY}, 'false') <> 'true'
            AND COALESCE(l2.metadata->>${IP_LINK_EXEMPT_METADATA_KEY}, 'false') <> 'true'
            -- Exclude already linked pairs
            AND NOT EXISTS (
              SELECT 1 FROM lead_lead_links lll
              WHERE lll.lead_id_1 = l1.id
                AND lll.lead_id_2 = l2.id
            )
          LIMIT 1000
        `,
      );

      return pairs.rows
        .filter((row) => !isServerSideIp(row.ip_address))
        .map((row) => ({
          leadId1: row.lead_id1,
          leadId2: row.lead_id2,
          ipAddress: row.ip_address,
        }));
    } catch (error) {
      logger.error("Error finding IP-match lead pairs", parseError(error));
      return [];
    }
  }

  /**
   * Delete a single lead by ID
   */
  static async deleteLead(
    id: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<never>> {
    const { t } = scopedTranslation.scopedT(locale);
    try {
      const result = await db
        .delete(leads)
        .where(eq(leads.id, id))
        .returning({ id: leads.id });
      if (result.length === 0) {
        return fail({
          message: t("leadsErrors.leads.patch.error.not_found.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }
      logger.info("Lead deleted", { id });
      return success();
    } catch (error) {
      logger.error("Error deleting lead", parseError(error));
      return fail({
        message: t("leadsErrors.leads.get.error.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
