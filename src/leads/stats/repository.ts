/**
 * Leads Stats Repository Implementation
 * Production-ready implementation following established patterns
 */

import "server-only";

import {
  and,
  count,
  desc,
  DrizzleQueryError,
  eq,
  gte,
  inArray,
  isNotNull,
  lte,
  notInArray,
  type SQL,
  sql,
} from "drizzle-orm";
import {
  ChartType,
  resolveStatsDateRange,
  TimePeriod,
} from "next-vibe/core/core-utils/stats-filtering.schema";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import { databaseFailureDiagnostics } from "next-vibe/database/error-diagnostics";
import { emailCampaigns, leads } from "next-vibe/identity/lead/db";
import {
  convertCountryFilter,
  convertLanguageFilter,
  CountryFilter,
  LanguageFilter,
} from "next-vibe/identity/lead/enum";
import {
  ActivityType,
  EmailCampaignStageFilter,
  LeadSourceFilter,
  LeadStatus,
  LeadStatusFilter,
  mapCampaignStageFilter,
  mapSourceFilter,
  mapStatusFilter,
} from "next-vibe/identity/lead/enum";
import type { EndpointLogger } from "next-vibe/logger/types";

import { AcquisitionRepository } from "../growth/acquisition-repository";
import type {
  LeadsStatsGroupedByCampaignStage,
  LeadsStatsGroupedByConversionFunnel,
  LeadsStatsGroupedByCountry,
  LeadsStatsGroupedByEngagementLevel,
  LeadsStatsGroupedByJourneyVariant,
  LeadsStatsGroupedByLanguage,
  LeadsStatsGroupedBySource,
  LeadsStatsGroupedByStatus,
  LeadsStatsGroupedStats,
  LeadsStatsHistoricalData,
  LeadsStatsRecentActivity,
  LeadsStatsRequestOutput,
  LeadsStatsResponseOutput,
  LeadsStatsTopPerformingCampaigns,
  LeadsStatsTopPerformingSources,
  LeadsTopPerformingSource,
} from "./definition";
import type { LeadsStatsT } from "./i18n";

// Type for historical metric query results
interface HistoricalMetricResult {
  date: string;
  value: number;
}

export class LeadStatsRepository {
  // Map LeadStatus to ActivityType for recent activity
  private static mapLeadStatusToActivityType(
    status: (typeof LeadStatus)[keyof typeof LeadStatus],
  ): (typeof ActivityType)[keyof typeof ActivityType] {
    switch (status) {
      case LeadStatus.NEW:
        return ActivityType.LEAD_CREATED;
      case LeadStatus.CAMPAIGN_RUNNING:
      case LeadStatus.SIGNED_UP:
      case LeadStatus.SUBSCRIPTION_CONFIRMED:
        return ActivityType.LEAD_CONVERTED;
      case LeadStatus.UNSUBSCRIBED:
        return ActivityType.LEAD_UNSUBSCRIBED;
      default:
        return ActivityType.LEAD_UPDATED;
    }
  }

  // Constants for metric types to avoid literal strings
  private static readonly METRIC_TYPES = {
    TOTAL: "total",
    NEW: "new",
    ACTIVE: "active",
    CAMPAIGN_RUNNING: "campaign_running",
    WEBSITE_USER: "website_user",
    NEWSLETTER_SUBSCRIBER: "newsletter_subscriber",
    CONVERTED: "converted",
    SIGNED_UP: "signed_up",
    SUBSCRIPTION_CONFIRMED: "subscription_confirmed",
    UNSUBSCRIBED: "unsubscribed",
    BOUNCED: "bounced",
    INVALID: "invalid",
    EMAILS_SENT: "emails_sent",
    EMAILS_OPENED: "emails_opened",
    EMAILS_CLICKED: "emails_clicked",
  } as const;

  // PostgreSQL date truncation constants
  private static readonly DATE_TRUNC = {
    HOUR: "'hour'",
    DAY: "'day'",
    WEEK: "'week'",
    MONTH: "'month'",
    QUARTER: "'quarter'",
    YEAR: "'year'",
  } as const;

  // Constants for default values
  private static readonly DEFAULT_VALUES = {
    UNKNOWN_CAMPAIGN: "unknown_campaign",
    UNKNOWN_SOURCE: "unknown_source",
    UNKNOWN: "unknown",
  } as const;
  /**
   * Get comprehensive leads statistics
   */
  static async getLeadsStats(
    query: LeadsStatsRequestOutput,
    t: LeadsStatsT,
    logger: EndpointLogger,
  ): Promise<ResponseType<LeadsStatsResponseOutput>> {
    // Initialize date variables for error handling scope
    let dateFrom: Date | undefined;
    let dateTo: Date | undefined;

    try {
      logger.debug("Getting leads stats");

      // Explicit dateFrom/dateTo (custom range) win over the preset
      const dateRange = resolveStatsDateRange(
        query.dateRangePreset,
        query.dateFrom,
        query.dateTo,
      );
      dateFrom = dateRange.from;
      dateTo = dateRange.to;

      // Build where conditions
      const whereConditions = LeadStatsRepository.buildWhereConditions(
        query,
        dateFrom,
        dateTo,
      );

      const acquisitionPage = query.acquisitionPage ?? 1;
      const acquisitionCurrency = query.acquisitionCurrency ?? "EUR";

      // Get all metrics in parallel
      const [
        currentMetrics,
        historicalData,
        groupedStats,
        recentActivity,
        topPerformingCampaigns,
        topPerformingSources,
        acquisition,
      ] = await Promise.all([
        LeadStatsRepository.getCurrentPeriodMetrics(whereConditions),
        LeadStatsRepository.generateHistoricalData(
          whereConditions,
          dateFrom,
          dateTo,
          query.timePeriod,
          query,
          logger,
        ),
        LeadStatsRepository.generateGroupedStats(whereConditions),
        LeadStatsRepository.generateRecentActivity(whereConditions),
        LeadStatsRepository.generateTopPerformingCampaigns(whereConditions),
        LeadStatsRepository.generateTopPerformingSources(whereConditions),
        AcquisitionRepository.summary({
          range: dateRange,
          filters: query.acquisitionFilters ?? {},
          currency: acquisitionCurrency,
          page: acquisitionPage,
        }),
      ]);

      const response: LeadsStatsResponseOutput = {
        ...currentMetrics,
        historicalData,
        groupedStats,
        recentActivity,
        topPerformingCampaigns,
        topPerformingSources,
        acquisition: {
          ...acquisition,
          page: acquisitionPage,
          currency: acquisitionCurrency,
        },
        generatedAt: new Date(),
        dataRange: {
          from: dateFrom.toISOString(),
          to: dateTo.toISOString(),
        },
      };

      return success(response);
    } catch (error) {
      const failure = error instanceof Error ? error : parseError(error);
      logger.error("Error getting leads stats", {
        ...databaseFailureDiagnostics(failure),
        error:
          failure instanceof DrizzleQueryError ? undefined : failure.message,
        stack: failure instanceof DrizzleQueryError ? undefined : failure.stack,
        dateRange: {
          from: dateFrom?.toISOString(),
          to: dateTo?.toISOString(),
        },
      });
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Build where conditions for database queries
   */
  private static buildWhereConditions(
    query: LeadsStatsRequestOutput,
    dateFrom: Date,
    dateTo: Date,
  ): SQL | undefined {
    const conditions: SQL[] = [eq(leads.isBot, false)];

    // Date range filter
    conditions.push(gte(leads.createdAt, dateFrom));
    conditions.push(lte(leads.createdAt, dateTo));
    if (query.createdAfter) {
      conditions.push(gte(leads.createdAt, query.createdAfter));
    }
    if (query.createdBefore) {
      conditions.push(lte(leads.createdAt, query.createdBefore));
    }
    if (query.updatedAfter) {
      conditions.push(gte(leads.updatedAt, query.updatedAfter));
    }
    if (query.updatedBefore) {
      conditions.push(lte(leads.updatedAt, query.updatedBefore));
    }

    // Status filter
    if (query.status && query.status !== LeadStatusFilter.ALL) {
      const status = mapStatusFilter(query.status);
      if (status) {
        conditions.push(eq(leads.status, status));
      }
    }

    // Source filter
    if (query.source && query.source !== LeadSourceFilter.ALL) {
      const source = mapSourceFilter(query.source);
      if (source) {
        conditions.push(eq(leads.source, source));
      }
    }

    // Country filter
    if (query.country !== CountryFilter.ALL) {
      // Map filter to actual enum value
      const countryValue = convertCountryFilter(query.country);
      if (countryValue) {
        conditions.push(eq(leads.country, countryValue));
      }
    }

    // Language filter
    if (query.language !== LanguageFilter.ALL) {
      // Map filter to actual enum value
      const languageValue = convertLanguageFilter(query.language);
      if (languageValue) {
        conditions.push(eq(leads.language, languageValue));
      }
    }

    // Campaign stage filter
    if (query.campaignStage !== EmailCampaignStageFilter.ALL) {
      const stage = mapCampaignStageFilter(query.campaignStage);
      if (stage) {
        conditions.push(eq(leads.currentCampaignStage, stage));
      }
    }

    return conditions.length > 0 ? and(...conditions) : undefined;
  }

  /**
   * Get current period metrics with real database queries
   */
  private static async getCurrentPeriodMetrics(
    whereConditions: SQL | undefined,
  ): Promise<
    Omit<
      LeadsStatsResponseOutput,
      | "historicalData"
      | "groupedStats"
      | "generatedAt"
      | "dataRange"
      | "recentActivity"
      | "topPerformingCampaigns"
      | "topPerformingSources"
    >
  > {
    // Get basic counts
    const totalLeadsResult = await db
      .select({ count: count() })
      .from(leads)
      .where(whereConditions);

    const activeLeadsResult = await db
      .select({ count: count() })
      .from(leads)
      .where(
        whereConditions
          ? and(
              whereConditions,
              notInArray(leads.status, [
                LeadStatus.UNSUBSCRIBED,
                LeadStatus.BOUNCED,
                LeadStatus.INVALID,
              ]),
            )
          : notInArray(leads.status, [
              LeadStatus.UNSUBSCRIBED,
              LeadStatus.BOUNCED,
              LeadStatus.INVALID,
            ]),
      );

    const campaignRunningLeadsResult = await db
      .select({ count: count() })
      .from(leads)
      .where(
        whereConditions
          ? and(whereConditions, eq(leads.status, LeadStatus.CAMPAIGN_RUNNING))
          : eq(leads.status, LeadStatus.CAMPAIGN_RUNNING),
      );

    const websiteUserLeadsResult = await db
      .select({ count: count() })
      .from(leads)
      .where(
        whereConditions
          ? and(whereConditions, eq(leads.status, LeadStatus.WEBSITE_USER))
          : eq(leads.status, LeadStatus.WEBSITE_USER),
      );

    const newsletterSubscriberLeadsResult = await db
      .select({ count: count() })
      .from(leads)
      .where(
        whereConditions
          ? and(
              whereConditions,
              eq(leads.status, LeadStatus.NEWSLETTER_SUBSCRIBER),
            )
          : eq(leads.status, LeadStatus.NEWSLETTER_SUBSCRIBER),
      );

    const signedUpLeadsResult = await db
      .select({ count: count() })
      .from(leads)
      .where(
        whereConditions
          ? and(whereConditions, eq(leads.status, LeadStatus.SIGNED_UP))
          : eq(leads.status, LeadStatus.SIGNED_UP),
      );

    const subscriptionConfirmedLeadsResult = await db
      .select({ count: count() })
      .from(leads)
      .where(
        whereConditions
          ? and(
              whereConditions,
              eq(leads.status, LeadStatus.SUBSCRIPTION_CONFIRMED),
            )
          : eq(leads.status, LeadStatus.SUBSCRIPTION_CONFIRMED),
      );

    const unsubscribedLeadsResult = await db
      .select({ count: count() })
      .from(leads)
      .where(
        whereConditions
          ? and(whereConditions, eq(leads.status, LeadStatus.UNSUBSCRIBED))
          : eq(leads.status, LeadStatus.UNSUBSCRIBED),
      );

    const bouncedLeadsResult = await db
      .select({ count: count() })
      .from(leads)
      .where(
        whereConditions
          ? and(whereConditions, eq(leads.status, LeadStatus.BOUNCED))
          : eq(leads.status, LeadStatus.BOUNCED),
      );

    const invalidLeadsResult = await db
      .select({ count: count() })
      .from(leads)
      .where(
        whereConditions
          ? and(whereConditions, eq(leads.status, LeadStatus.INVALID))
          : eq(leads.status, LeadStatus.INVALID),
      );

    // Get email metrics
    const emailMetricsResult = await db
      .select({
        totalEmailsSent: sql<number>`COALESCE(SUM(${leads.emailsSent}), 0)::int`,
        totalEmailsOpened: sql<number>`COALESCE(SUM(${leads.emailsOpened}), 0)::int`,
        totalEmailsClicked: sql<number>`COALESCE(SUM(${leads.emailsClicked}), 0)::int`,
      })
      .from(leads)
      .where(whereConditions);

    const totalLeads = totalLeadsResult[0]?.count || 0;
    const emailMetrics = emailMetricsResult[0] || {
      totalEmailsSent: 0,
      totalEmailsOpened: 0,
      totalEmailsClicked: 0,
    };

    // Calculate rates
    const averageEmailsPerLead =
      totalLeads > 0 ? emailMetrics.totalEmailsSent / totalLeads : 0;
    const averageOpenRate =
      emailMetrics.totalEmailsSent > 0
        ? emailMetrics.totalEmailsOpened / emailMetrics.totalEmailsSent
        : 0;
    const averageClickRate =
      emailMetrics.totalEmailsSent > 0
        ? emailMetrics.totalEmailsClicked / emailMetrics.totalEmailsSent
        : 0;

    const signedUpLeads = signedUpLeadsResult[0]?.count || 0;
    const subscriptionConfirmedLeads =
      subscriptionConfirmedLeadsResult[0]?.count || 0;

    // Fix conversion rate calculation - converted means having convertedAt timestamp
    const actualConvertedLeads = await db
      .select({ count: count() })
      .from(leads)
      .where(
        whereConditions
          ? and(whereConditions, isNotNull(leads.convertedAt))
          : isNotNull(leads.convertedAt),
      );

    const actualConverted = actualConvertedLeads[0]?.count || 0;

    const conversionRate = totalLeads > 0 ? actualConverted / totalLeads : 0;
    const signupRate = totalLeads > 0 ? signedUpLeads / totalLeads : 0;
    const subscriptionConfirmationRate =
      totalLeads > 0 ? subscriptionConfirmedLeads / totalLeads : 0;

    // Calculate additional metrics
    const leadsWithEmailEngagement = await db
      .select({ count: count() })
      .from(leads)
      .where(
        whereConditions
          ? and(
              whereConditions,
              sql`(${leads.emailsOpened} > 0 OR ${leads.emailsClicked} > 0)`,
            )
          : sql`(${leads.emailsOpened} > 0 OR ${leads.emailsClicked} > 0)`,
      );

    const leadsWithoutEmailEngagement =
      totalLeads - (leadsWithEmailEngagement[0]?.count || 0);

    return {
      totalLeads,
      newLeads: totalLeads, // For current period stats, new leads = total leads in the filtered period
      activeLeads: activeLeadsResult[0]?.count || 0,
      conversionRate,
      averageOpenRate:
        Math.round((averageOpenRate + Number.EPSILON) * 100) / 100,
      averageClickRate:
        Math.round((averageClickRate + Number.EPSILON) * 100) / 100,
      campaignRunningLeads: campaignRunningLeadsResult[0]?.count || 0,
      websiteUserLeads: websiteUserLeadsResult[0]?.count || 0,
      newsletterSubscriberLeads: newsletterSubscriberLeadsResult[0]?.count || 0,
      convertedLeads: actualConverted, // Use the corrected converted count
      leadsByCampaignStage:
        await LeadStatsRepository.getLeadsByCampaignStage(whereConditions),
      leadsByJourneyVariant:
        await LeadStatsRepository.getLeadsByJourneyVariant(whereConditions),
      leadsByCountry:
        await LeadStatsRepository.getLeadsByCountry(whereConditions),
      leadsByLanguage:
        await LeadStatsRepository.getLeadsByLanguage(whereConditions),
      leadsBySource:
        await LeadStatsRepository.getLeadsBySource(whereConditions),
      leadsByStatus:
        await LeadStatsRepository.getLeadsByStatus(whereConditions),
      signedUpLeads,
      consultationBookedLeads: 0,
      subscriptionConfirmedLeads,
      unsubscribedLeads: unsubscribedLeadsResult[0]?.count || 0,
      bouncedLeads: bouncedLeadsResult[0]?.count || 0,
      invalidLeads: invalidLeadsResult[0]?.count || 0,
      leadsWithEmailEngagement: leadsWithEmailEngagement[0]?.count || 0,
      leadsWithoutEmailEngagement,
      averageEmailEngagementScore:
        emailMetrics.totalEmailsSent > 0
          ? Math.round(
              ((emailMetrics.totalEmailsOpened +
                emailMetrics.totalEmailsClicked * 2) /
                emailMetrics.totalEmailsSent +
                Number.EPSILON) *
                100,
            ) / 100
          : 0,
      totalEmailEngagements:
        emailMetrics.totalEmailsOpened + emailMetrics.totalEmailsClicked,
      signupRate,
      consultationBookingRate: 0,
      subscriptionConfirmationRate,
      dataCompletenessRate:
        await LeadStatsRepository.calculateDataCompletenessRate(
          whereConditions,
        ),
      leadsWithBusinessName: await LeadStatsRepository.getLeadsWithField(
        whereConditions,
        "businessName",
      ),
      leadsWithContactName: await LeadStatsRepository.getLeadsWithField(
        whereConditions,
        "contactName",
      ),
      leadsWithPhone: await LeadStatsRepository.getLeadsWithField(
        whereConditions,
        "phone",
      ),
      leadsWithWebsite: await LeadStatsRepository.getLeadsWithField(
        whereConditions,
        "website",
      ),
      leadsWithNotes: await LeadStatsRepository.getLeadsWithField(
        whereConditions,
        "notes",
      ),
      leadsInActiveCampaigns:
        await LeadStatsRepository.getLeadsInActiveCampaigns(whereConditions),
      leadsNotInCampaigns:
        await LeadStatsRepository.getLeadsNotInCampaigns(whereConditions),
      averageTimeToConversion:
        await LeadStatsRepository.calculateAverageTimeToConversion(
          whereConditions,
        ),
      averageTimeToSignup:
        await LeadStatsRepository.calculateAverageTimeToSignup(whereConditions),
      averageTimeToConsultation: 0,
      totalEmailsSent: emailMetrics.totalEmailsSent,
      totalEmailsOpened: emailMetrics.totalEmailsOpened,
      totalEmailsClicked: emailMetrics.totalEmailsClicked,
      averageEmailsPerLead:
        Math.round((averageEmailsPerLead + Number.EPSILON) * 100) / 100,
      leadVelocity:
        await LeadStatsRepository.calculateCurrentLeadVelocity(whereConditions),
      leadsCreatedToday: await LeadStatsRepository.getLeadsCreatedInPeriod(
        whereConditions,
        "today",
      ),
      leadsCreatedThisWeek: await LeadStatsRepository.getLeadsCreatedInPeriod(
        whereConditions,
        "week",
      ),
      leadsCreatedThisMonth: await LeadStatsRepository.getLeadsCreatedInPeriod(
        whereConditions,
        "month",
      ),
      leadsUpdatedToday: await LeadStatsRepository.getLeadsUpdatedInPeriod(
        whereConditions,
        "today",
      ),
      leadsUpdatedThisWeek: await LeadStatsRepository.getLeadsUpdatedInPeriod(
        whereConditions,
        "week",
      ),
      leadsUpdatedThisMonth: await LeadStatsRepository.getLeadsUpdatedInPeriod(
        whereConditions,
        "month",
      ),
    };
  }

  /**
   * Generate historical data for all metrics with comprehensive error handling
   * Ensures all metrics are generated safely with proper fallbacks
   */
  private static async generateHistoricalData(
    whereConditions: SQL | undefined,
    dateFrom: Date,
    dateTo: Date,
    timePeriod: TimePeriod,
    filters: LeadsStatsRequestOutput,
    logger: EndpointLogger,
  ): Promise<LeadsStatsHistoricalData> {
    try {
      logger.debug("Generating historical data", {
        dateFrom: dateFrom.toISOString(),
        dateTo: dateTo.toISOString(),
        timePeriod,
      });

      // Generate date intervals based on time period with error handling
      const intervals = LeadStatsRepository.generateDateIntervals(
        dateFrom,
        dateTo,
        timePeriod,
        logger,
      );

      if (intervals.length === 0) {
        logger.error("No intervals generated for historical data", {
          dateFrom: dateFrom.toISOString(),
          dateTo: dateTo.toISOString(),
          timePeriod,
        });
        return LeadStatsRepository.createEmptyHistoricalDataStructure();
      }

      const types = LeadStatsRepository.METRIC_TYPES;
      const metrics = [
        types.TOTAL,
        types.NEW,
        types.ACTIVE,
        types.CAMPAIGN_RUNNING,
        types.WEBSITE_USER,
        types.NEWSLETTER_SUBSCRIBER,
        types.CONVERTED,
        types.SIGNED_UP,
        types.SUBSCRIPTION_CONFIRMED,
        types.UNSUBSCRIBED,
        types.BOUNCED,
        types.INVALID,
        types.EMAILS_SENT,
        types.EMAILS_OPENED,
        types.EMAILS_CLICKED,
      ];
      const emptyIntervalData = intervals.map((interval) => ({
        x: interval.label,
        y: 0,
      }));
      const data: (typeof emptyIntervalData)[] = [];
      const concurrentReads = 2;
      // The report also reads summary, breakdown and acquisition data. Give
      // other requests room in the shared pool while loading historical series.
      for (let offset = 0; offset < metrics.length; offset += concurrentReads) {
        const batch = metrics.slice(offset, offset + concurrentReads);
        const results = await Promise.allSettled(
          batch.map((metric) =>
            metric === types.TOTAL
              ? LeadStatsRepository.getCumulativeTotalLeads(
                  intervals,
                  whereConditions,
                  timePeriod,
                  filters,
                  logger,
                )
              : LeadStatsRepository.getHistoricalMetric(
                  intervals,
                  whereConditions,
                  metric,
                  timePeriod,
                  filters,
                  logger,
                ),
          ),
        );
        for (const [index, result] of results.entries()) {
          if (result.status === "fulfilled") {
            data.push(result.value);
          } else {
            logger.error(`Error getting historical metric: ${batch[index]}`, {
              error: parseError(result.reason).message,
              timePeriod,
              intervalCount: intervals.length,
            });
            data.push(emptyIntervalData);
          }
        }
      }
      const [
        totalLeadsData,
        newLeadsData,
        activeLeadsData,
        campaignRunningLeadsData,
        websiteUserLeadsData,
        newsletterSubscriberLeadsData,
        convertedLeadsData,
        signedUpLeadsData,
        subscriptionConfirmedLeadsData,
        unsubscribedLeadsData,
        bouncedLeadsData,
        invalidLeadsData,
        emailsSentData,
        emailsOpenedData,
        emailsClickedData,
      ] = data;

      // Calculate rates from the raw data
      const openRateData = LeadStatsRepository.calculateRateData(
        emailsOpenedData,
        emailsSentData,
        logger,
      );
      const clickRateData = LeadStatsRepository.calculateRateData(
        emailsClickedData,
        emailsSentData,
        logger,
      );
      const conversionRateData = LeadStatsRepository.calculateRateData(
        convertedLeadsData,
        totalLeadsData,
        logger,
      );
      const signupRateData = LeadStatsRepository.calculateRateData(
        signedUpLeadsData,
        totalLeadsData,
        logger,
      );
      const subscriptionConfirmationRateData =
        LeadStatsRepository.calculateRateData(
          subscriptionConfirmedLeadsData,
          totalLeadsData,
          logger,
        );

      return {
        totalLeads: {
          name: "response.totalLeads",
          type: ChartType.LINE,
          data: totalLeadsData,
          color: "#3b82f6",
        },
        newLeads: {
          name: "response.newLeads",
          type: ChartType.LINE,
          data: newLeadsData,
          color: "#10b981",
        },
        activeLeads: {
          name: "response.activeLeads",
          type: ChartType.LINE,
          data: activeLeadsData,
          color: "#f59e0b",
        },
        campaignRunningLeads: {
          name: "response.campaignRunningLeads",
          type: ChartType.LINE,
          data: campaignRunningLeadsData,
          color: "#10b981",
        },
        websiteUserLeads: {
          name: "response.websiteUserLeads",
          type: ChartType.LINE,
          data: websiteUserLeadsData,
          color: "#8b5cf6",
        },
        newsletterSubscriberLeads: {
          name: "response.newsletterSubscriberLeads",
          type: ChartType.LINE,
          data: newsletterSubscriberLeadsData,
          color: "#06b6d4",
        },
        convertedLeads: {
          name: "response.convertedLeads",
          type: ChartType.LINE,
          data: convertedLeadsData,
          color: "#06b6d4",
        },
        signedUpLeads: {
          name: "response.signedUpLeads",
          type: ChartType.LINE,
          data: signedUpLeadsData,
          color: "#84cc16",
        },
        subscriptionConfirmedLeads: {
          name: "response.subscriptionConfirmedLeads",
          type: ChartType.LINE,
          data: subscriptionConfirmedLeadsData,
          color: "#ef4444",
        },
        unsubscribedLeads: {
          name: "response.unsubscribedLeads",
          type: ChartType.LINE,
          data: unsubscribedLeadsData,
          color: "#6b7280",
        },
        bouncedLeads: {
          name: "response.bouncedLeads",
          type: ChartType.LINE,
          data: bouncedLeadsData,
          color: "#dc2626",
        },
        invalidLeads: {
          name: "response.invalidLeads",
          type: ChartType.LINE,
          data: invalidLeadsData,
          color: "#9ca3af",
        },
        emailsSent: {
          name: "response.totalEmailsSent",
          type: ChartType.LINE,
          data: emailsSentData,
          color: "#3b82f6",
        },
        emailsOpened: {
          name: "response.totalEmailsOpened",
          type: ChartType.LINE,
          data: emailsOpenedData,
          color: "#10b981",
        },
        emailsClicked: {
          name: "response.totalEmailsClicked",
          type: ChartType.LINE,
          data: emailsClickedData,
          color: "#f59e0b",
        },
        openRate: {
          name: "response.averageOpenRate",
          type: ChartType.LINE,
          data: openRateData,
          color: "#8b5cf6",
        },
        clickRate: {
          name: "response.averageClickRate",
          type: ChartType.LINE,
          data: clickRateData,
          color: "#06b6d4",
        },
        conversionRate: {
          name: "response.conversionRate",
          type: ChartType.LINE,
          data: conversionRateData,
          color: "#84cc16",
        },
        signupRate: {
          name: "response.signupRate",
          type: ChartType.LINE,
          data: signupRateData,
          color: "#f97316",
        },
        subscriptionConfirmationRate: {
          name: "response.subscriptionConfirmationRate",
          type: ChartType.LINE,
          data: subscriptionConfirmationRateData,
          color: "#6b7280",
        },
        averageEmailEngagementScore: {
          name: "response.averageEmailEngagementScore",
          type: ChartType.LINE,
          data: await LeadStatsRepository.calculateEngagementScore(
            intervals,
            timePeriod,
            filters,
            logger,
          ),
          color: "#dc2626",
        },
        leadVelocity: {
          name: "response.leadVelocity",
          type: ChartType.LINE,
          data: await LeadStatsRepository.calculateLeadVelocity(
            intervals,
            timePeriod,
            filters,
            logger,
          ),
          color: "#3b82f6",
        },
        dataCompletenessRate: {
          name: "response.dataCompletenessRate",
          type: ChartType.LINE,
          data: await LeadStatsRepository.calculateDataCompleteness(
            intervals,
            timePeriod,
            filters,
            logger,
          ),
          color: "#10b981",
        },
      };
    } catch (error) {
      logger.error("Error generating historical data", {
        error: parseError(error).message,
        dateFrom: dateFrom.toISOString(),
        dateTo: dateTo.toISOString(),
        timePeriod,
      });

      // Return empty historical data structure to prevent UI crashes
      const emptyData = {
        name: "errors.server.title" as const,
        type: ChartType.LINE,
        data: [],
        color: "#ef4444",
      };

      return {
        totalLeads: emptyData,
        newLeads: emptyData,
        activeLeads: emptyData,
        campaignRunningLeads: emptyData,
        websiteUserLeads: emptyData,
        newsletterSubscriberLeads: emptyData,
        convertedLeads: emptyData,
        signedUpLeads: emptyData,
        subscriptionConfirmedLeads: emptyData,
        unsubscribedLeads: emptyData,
        bouncedLeads: emptyData,
        invalidLeads: emptyData,
        emailsSent: emptyData,
        emailsOpened: emptyData,
        emailsClicked: emptyData,
        openRate: emptyData,
        clickRate: emptyData,
        conversionRate: emptyData,
        signupRate: emptyData,
        subscriptionConfirmationRate: emptyData,
        averageEmailEngagementScore: emptyData,
        leadVelocity: emptyData,
        dataCompletenessRate: emptyData,
      };
    }
  }

  /**
   * Generate grouped statistics
   */
  private static async generateGroupedStats(
    whereConditions: SQL | undefined,
  ): Promise<LeadsStatsGroupedStats> {
    return {
      byStatus: await LeadStatsRepository.getGroupedByStatus(whereConditions),
      bySource: await LeadStatsRepository.getGroupedBySource(whereConditions),
      byCountry: await LeadStatsRepository.getGroupedByCountry(whereConditions),
      byLanguage:
        await LeadStatsRepository.getGroupedByLanguage(whereConditions),
      byCampaignStage:
        await LeadStatsRepository.getGroupedByCampaignStage(whereConditions),
      byJourneyVariant:
        await LeadStatsRepository.getGroupedByJourneyVariant(whereConditions),
      byEngagementLevel:
        await LeadStatsRepository.getGroupedByEngagementLevel(whereConditions),
      byConversionFunnel:
        await LeadStatsRepository.getGroupedByConversionFunnel(whereConditions),
    };
  }

  /**
   * Generate recent activity
   */
  private static async generateRecentActivity(
    whereConditions: SQL | undefined,
  ): Promise<LeadsStatsRecentActivity> {
    // Get recent leads activity (last 10 activities)
    const recentLeads = await db
      .select({
        id: leads.id,
        email: leads.email,
        businessName: leads.businessName,
        timestamp: leads.updatedAt,
        status: leads.status,
        source: leads.source,
        country: leads.country,
        emailsSent: leads.emailsSent,
        emailsOpened: leads.emailsOpened,
        emailsClicked: leads.emailsClicked,
        createdAt: leads.createdAt,
        convertedAt: leads.convertedAt,
      })
      .from(leads)
      .where(whereConditions)
      .orderBy(desc(leads.updatedAt))
      .limit(10);

    return recentLeads.map((lead) => ({
      id: lead.id,
      leadEmail: lead.email || "",
      leadBusinessName: lead.businessName || "",
      timestamp: lead.timestamp,
      type: LeadStatsRepository.mapLeadStatusToActivityType(lead.status),
      details: {
        status: lead.status,
        source: lead.source || "unknown",
        country: lead.country || "unknown",
        emailsSent: lead.emailsSent || 0,
        emailsOpened: lead.emailsOpened || 0,
        emailsClicked: lead.emailsClicked || 0,
        daysSinceCreated: Math.floor(
          (lead.timestamp.getTime() - lead.createdAt.getTime()) /
            (1000 * 60 * 60 * 24),
        ),
        isConverted: lead.convertedAt !== null,
      },
    }));
  }

  /**
   * Generate top performing campaigns
   */
  private static async generateTopPerformingCampaigns(
    whereConditions: SQL | undefined,
  ): Promise<LeadsStatsTopPerformingCampaigns> {
    // Get top performing campaigns based on conversion rates
    const campaignStats = await db
      .select({
        stage: leads.currentCampaignStage,
        totalLeads: count(),
        convertedLeads: sql<number>`COUNT(CASE WHEN ${leads.convertedAt} IS NOT NULL THEN 1 END)::int`,
        emailsSent: sql<number>`COALESCE(SUM(${leads.emailsSent}), 0)::int`,
        emailsOpened: sql<number>`COALESCE(SUM(${leads.emailsOpened}), 0)::int`,
        emailsClicked: sql<number>`COALESCE(SUM(${leads.emailsClicked}), 0)::int`,
      })
      .from(leads)
      .where(whereConditions)
      .groupBy(leads.currentCampaignStage)
      .orderBy(
        desc(sql`COUNT(CASE WHEN ${leads.convertedAt} IS NOT NULL THEN 1 END)`),
      )
      .limit(5);

    return campaignStats.map((campaign) => {
      const totalLeads = campaign.totalLeads;
      const convertedLeads = campaign.convertedLeads;
      const emailsSent = campaign.emailsSent;
      const emailsOpened = campaign.emailsOpened;
      const emailsClicked = campaign.emailsClicked;

      return {
        campaignId:
          campaign.stage || LeadStatsRepository.DEFAULT_VALUES.UNKNOWN,
        campaignName:
          campaign.stage || LeadStatsRepository.DEFAULT_VALUES.UNKNOWN_CAMPAIGN,
        leadsGenerated: totalLeads,
        conversionRate: totalLeads > 0 ? convertedLeads / totalLeads : 0,
        openRate: emailsSent > 0 ? emailsOpened / emailsSent : 0,
        clickRate: emailsSent > 0 ? emailsClicked / emailsSent : 0,
      };
    });
  }

  /**
   * Generate top performing sources
   */
  private static async generateTopPerformingSources(
    whereConditions: SQL | undefined,
  ): Promise<LeadsStatsTopPerformingSources> {
    // Get top performing sources based on conversion rates
    const sourceStats = await db
      .select({
        source: leads.source,
        totalLeads: count(),
        convertedLeads: sql<number>`COUNT(CASE WHEN ${leads.convertedAt} IS NOT NULL THEN 1 END)::int`,
        emailsSent: sql<number>`COALESCE(SUM(${leads.emailsSent}), 0)::int`,
        emailsOpened: sql<number>`COALESCE(SUM(${leads.emailsOpened}), 0)::int`,
        emailsClicked: sql<number>`COALESCE(SUM(${leads.emailsClicked}), 0)::int`,
      })
      .from(leads)
      .where(
        whereConditions
          ? and(whereConditions, isNotNull(leads.source))
          : isNotNull(leads.source),
      )
      .groupBy(leads.source)
      .orderBy(
        desc(sql`COUNT(CASE WHEN ${leads.convertedAt} IS NOT NULL THEN 1 END)`),
      )
      .limit(5);

    return sourceStats.map((source) => {
      const totalLeads = source.totalLeads;
      const convertedLeads = source.convertedLeads;

      return {
        source: source.source,
        leadsGenerated: totalLeads,
        conversionRate: totalLeads > 0 ? convertedLeads / totalLeads : 0,
        qualityScore: totalLeads > 0 ? (convertedLeads / totalLeads) * 10 : 0, // Simple quality score based on conversion rate
      } satisfies LeadsTopPerformingSource;
    });
  }

  /**
   * Generate date intervals for historical data with proper calendar alignment
   * Ensures intervals align to natural boundaries (start of hour, day, week, month, etc.)
   */
  private static generateDateIntervals(
    dateFrom: Date,
    dateTo: Date,
    timePeriod: TimePeriod,
    logger: EndpointLogger,
  ): Array<{ start: Date; end: Date; label: string }> {
    try {
      const intervals: Array<{ start: Date; end: Date; label: string }> = [];

      // Align the start date to the appropriate boundary for the time period
      const alignedStart = LeadStatsRepository.alignDateToPeriodStart(
        dateFrom,
        timePeriod,
      );
      let current = new Date(alignedStart);

      while (current < dateTo) {
        const intervalStart = new Date(current);
        let intervalEnd: Date;

        switch (timePeriod) {
          case TimePeriod.HOUR:
            intervalEnd = new Date(current);
            intervalEnd.setHours(intervalEnd.getHours() + 1, 0, 0, 0);
            break;
          case TimePeriod.DAY:
            intervalEnd = new Date(current);
            intervalEnd.setDate(intervalEnd.getDate() + 1);
            intervalEnd.setHours(0, 0, 0, 0);
            break;
          case TimePeriod.WEEK:
            intervalEnd = new Date(current);
            // Add 7 days to get to next week start
            intervalEnd.setDate(intervalEnd.getDate() + 7);
            break;
          case TimePeriod.MONTH:
            intervalEnd = new Date(current);
            intervalEnd.setMonth(intervalEnd.getMonth() + 1, 1);
            intervalEnd.setHours(0, 0, 0, 0);
            break;
          case TimePeriod.QUARTER:
            intervalEnd = new Date(current);
            intervalEnd.setMonth(intervalEnd.getMonth() + 3, 1);
            intervalEnd.setHours(0, 0, 0, 0);
            break;
          case TimePeriod.YEAR:
            intervalEnd = new Date(current);
            intervalEnd.setFullYear(intervalEnd.getFullYear() + 1, 0, 1);
            intervalEnd.setHours(0, 0, 0, 0);
            break;
          default:
            intervalEnd = new Date(current);
            intervalEnd.setDate(intervalEnd.getDate() + 1);
            intervalEnd.setHours(0, 0, 0, 0);
        }

        // Don't exceed the end date
        if (intervalEnd > dateTo) {
          intervalEnd = new Date(dateTo);
        }

        // Only add intervals that have some duration
        if (intervalStart < intervalEnd) {
          intervals.push({
            start: intervalStart,
            end: intervalEnd,
            label: intervalStart.toISOString(),
          });
        }

        // Move to the next interval
        current = new Date(intervalEnd);

        // Safety check to prevent infinite loops
        if (intervals.length > 10000) {
          logger.error("Too many intervals generated, breaking loop", {
            timePeriod,
            dateFrom: dateFrom.toISOString(),
            dateTo: dateTo.toISOString(),
            intervalCount: intervals.length,
          });
          break;
        }
      }

      logger.debug("Generated date intervals", {
        timePeriod,
        dateFrom: dateFrom.toISOString(),
        dateTo: dateTo.toISOString(),
        intervalCount: intervals.length,
        firstInterval: intervals[0]?.label,
        lastInterval: intervals.at(-1)?.label,
      });

      return intervals;
    } catch (error) {
      logger.error("Error generating date intervals", {
        error: parseError(error).message,
        timePeriod,
        dateFrom: dateFrom.toISOString(),
        dateTo: dateTo.toISOString(),
      });

      // Return a single interval covering the entire range as fallback
      return [
        {
          start: dateFrom,
          end: dateTo,
          label: dateFrom.toISOString(),
        },
      ];
    }
  }

  /**
   * Align a date to the start of the specified time period
   */
  private static alignDateToPeriodStart(
    date: Date,
    timePeriod: TimePeriod,
  ): Date {
    const aligned = new Date(date);

    switch (timePeriod) {
      case TimePeriod.HOUR:
        aligned.setMinutes(0, 0, 0);
        break;
      case TimePeriod.DAY:
        aligned.setHours(0, 0, 0, 0);
        break;
      case TimePeriod.WEEK: {
        // Align to Monday (start of week)
        const dayOfWeek = aligned.getDay();
        const daysToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1; // Sunday = 0, Monday = 1
        aligned.setDate(aligned.getDate() - daysToMonday);
        aligned.setHours(0, 0, 0, 0);
        break;
      }
      case TimePeriod.MONTH:
        aligned.setDate(1);
        aligned.setHours(0, 0, 0, 0);
        break;
      case TimePeriod.QUARTER: {
        // Align to start of quarter (Jan, Apr, Jul, Oct)
        const quarterStartMonth = Math.floor(aligned.getMonth() / 3) * 3;
        aligned.setMonth(quarterStartMonth, 1);
        aligned.setHours(0, 0, 0, 0);
        break;
      }
      case TimePeriod.YEAR:
        aligned.setMonth(0, 1);
        aligned.setHours(0, 0, 0, 0);
        break;
      default:
        aligned.setHours(0, 0, 0, 0);
    }

    return aligned;
  }

  /**
   * Get historical metric data for specific intervals using efficient SQL
   */
  private static async getHistoricalMetric(
    intervals: Array<{ start: Date; end: Date; label: string }>,
    whereConditions: SQL | undefined,
    metricType: string,
    timePeriod: TimePeriod,
    filters: LeadsStatsRequestOutput,
    logger: EndpointLogger,
  ): Promise<Array<{ x: string; y: number }>> {
    try {
      if (intervals.length === 0) {
        logger.debug("Empty intervals provided for historical metric", {
          metricType,
        });
        return [];
      }

      const dateFrom = intervals[0].start;
      const dateTo = intervals[intervals.length - 1].end;

      // Use explicit time period for date truncation
      const dateTrunc = LeadStatsRepository.getDateTruncString(timePeriod);

      logger.debug("Getting historical metric", {
        metricType,
        timePeriod,
        dateFrom: dateFrom.toISOString(),
        dateTo: dateTo.toISOString(),
        intervalCount: intervals.length,
      });

      // Build base conditions
      const baseConditions: SQL[] = [
        gte(leads.createdAt, dateFrom),
        lte(leads.createdAt, dateTo),
      ];

      if (whereConditions) {
        baseConditions.push(whereConditions);
      }

      let query: Promise<HistoricalMetricResult[]>;

      // Build efficient query based on metric type
      switch (metricType) {
        case LeadStatsRepository.METRIC_TYPES.TOTAL: {
          // For total leads, we need to calculate cumulative totals properly
          // Get all leads created up to each time period, not just in that period
          query = db
            .select({
              date: sql<string>`DATE_TRUNC(${sql.raw(dateTrunc)}, ${leads.createdAt})::text`,
              value: sql<number>`COUNT(*)::int`,
            })
            .from(leads)
            .where(and(...baseConditions))
            .groupBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${leads.createdAt})`)
            .orderBy(
              sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${leads.createdAt})`,
            );
          break;
        }

        case LeadStatsRepository.METRIC_TYPES.NEW: {
          // For "new" leads, we count leads created in each time period (same as total for historical data)
          query = db
            .select({
              date: sql<string>`DATE_TRUNC(${sql.raw(dateTrunc)}, ${leads.createdAt})::text`,
              value: sql<number>`COUNT(*)::int`,
            })
            .from(leads)
            .where(and(...baseConditions))
            .groupBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${leads.createdAt})`)
            .orderBy(
              sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${leads.createdAt})`,
            );
          break;
        }

        case LeadStatsRepository.METRIC_TYPES.ACTIVE: {
          // For active leads, use lastEngagementAt or updatedAt to better reflect activity
          const activeConditions: SQL[] = [
            notInArray(leads.status, [
              LeadStatus.UNSUBSCRIBED,
              LeadStatus.BOUNCED,
              LeadStatus.INVALID,
            ]),
          ];

          // Use the most recent engagement or update timestamp
          const timestampField = sql`COALESCE(${leads.lastEngagementAt}, ${leads.updatedAt})`;
          activeConditions.push(gte(timestampField, dateFrom));
          activeConditions.push(lte(timestampField, dateTo));

          const nonDateConditions =
            LeadStatsRepository.buildNonDateConditions(filters);
          if (nonDateConditions.length > 0) {
            activeConditions.push(...nonDateConditions);
          }

          query = db
            .select({
              date: sql<string>`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})::text`,
              value: sql<number>`COUNT(*)::int`,
            })
            .from(leads)
            .where(and(...activeConditions))
            .groupBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`)
            .orderBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`);
          break;
        }

        case "campaign_running": {
          // For campaign running leads, use campaignStartedAt or updatedAt
          const campaignRunningConditions: SQL[] = [
            eq(leads.status, LeadStatus.CAMPAIGN_RUNNING),
          ];

          const timestampField = sql`COALESCE(${leads.campaignStartedAt}, ${leads.updatedAt})`;
          campaignRunningConditions.push(gte(timestampField, dateFrom));
          campaignRunningConditions.push(lte(timestampField, dateTo));

          const nonDateConditions =
            LeadStatsRepository.buildNonDateConditions(filters);
          if (nonDateConditions.length > 0) {
            campaignRunningConditions.push(...nonDateConditions);
          }

          query = db
            .select({
              date: sql<string>`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})::text`,
              value: sql<number>`COUNT(*)::int`,
            })
            .from(leads)
            .where(and(...campaignRunningConditions))
            .groupBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`)
            .orderBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`);
          break;
        }

        case "converted": {
          // For converted leads, use the actual conversion timestamp for accurate historical representation
          // Remove the original date filter and apply it to the conversion timestamp instead
          const convertedConditions: SQL[] = [
            gte(leads.convertedAt, dateFrom),
            lte(leads.convertedAt, dateTo),
            isNotNull(leads.convertedAt),
          ];

          // Apply other filters but not the original date range filters
          const nonDateConditions =
            LeadStatsRepository.buildNonDateConditions(filters);
          if (nonDateConditions.length > 0) {
            convertedConditions.push(...nonDateConditions);
          }

          query = db
            .select({
              date: sql<string>`DATE_TRUNC(${sql.raw(dateTrunc)}, ${leads.convertedAt})::text`,
              value: sql<number>`COUNT(*)::int`,
            })
            .from(leads)
            .where(and(...convertedConditions))
            .groupBy(
              sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${leads.convertedAt})`,
            )
            .orderBy(
              sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${leads.convertedAt})`,
            );
          break;
        }

        case "signed_up": {
          // For signed up leads, use the actual signup timestamp when available
          const signedUpConditions: SQL[] = [
            eq(leads.status, LeadStatus.SIGNED_UP),
          ];

          // Use signedUpAt if available, otherwise fall back to createdAt for date filtering
          const timestampField = sql`COALESCE(${leads.signedUpAt}, ${leads.createdAt})`;
          signedUpConditions.push(gte(timestampField, dateFrom));
          signedUpConditions.push(lte(timestampField, dateTo));

          const nonDateConditions =
            LeadStatsRepository.buildNonDateConditions(filters);
          if (nonDateConditions.length > 0) {
            signedUpConditions.push(...nonDateConditions);
          }

          query = db
            .select({
              date: sql<string>`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})::text`,
              value: sql<number>`COUNT(*)::int`,
            })
            .from(leads)
            .where(and(...signedUpConditions))
            .groupBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`)
            .orderBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`);
          break;
        }

        case "subscription_confirmed": {
          // For subscription confirmed leads, use the actual confirmation timestamp when available
          const subscriptionConditions: SQL[] = [
            eq(leads.status, LeadStatus.SUBSCRIPTION_CONFIRMED),
          ];

          const timestampField = sql`COALESCE(${leads.subscriptionConfirmedAt}, ${leads.createdAt})`;
          subscriptionConditions.push(gte(timestampField, dateFrom));
          subscriptionConditions.push(lte(timestampField, dateTo));

          const nonDateConditions =
            LeadStatsRepository.buildNonDateConditions(filters);
          if (nonDateConditions.length > 0) {
            subscriptionConditions.push(...nonDateConditions);
          }

          query = db
            .select({
              date: sql<string>`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})::text`,
              value: sql<number>`COUNT(*)::int`,
            })
            .from(leads)
            .where(and(...subscriptionConditions))
            .groupBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`)
            .orderBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`);
          break;
        }

        case "unsubscribed": {
          // For unsubscribed leads, use the actual unsubscribe timestamp when available
          const unsubscribedConditions: SQL[] = [
            eq(leads.status, LeadStatus.UNSUBSCRIBED),
          ];

          const timestampField = sql`COALESCE(${leads.unsubscribedAt}, ${leads.createdAt})`;
          unsubscribedConditions.push(gte(timestampField, dateFrom));
          unsubscribedConditions.push(lte(timestampField, dateTo));

          const nonDateConditions =
            LeadStatsRepository.buildNonDateConditions(filters);
          if (nonDateConditions.length > 0) {
            unsubscribedConditions.push(...nonDateConditions);
          }

          query = db
            .select({
              date: sql<string>`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})::text`,
              value: sql<number>`COUNT(*)::int`,
            })
            .from(leads)
            .where(and(...unsubscribedConditions))
            .groupBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`)
            .orderBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`);
          break;
        }

        case "bounced": {
          // For bounced leads, use the actual bounce timestamp when available
          const bouncedConditions: SQL[] = [
            eq(leads.status, LeadStatus.BOUNCED),
          ];

          const timestampField = sql`COALESCE(${leads.bouncedAt}, ${leads.createdAt})`;
          bouncedConditions.push(gte(timestampField, dateFrom));
          bouncedConditions.push(lte(timestampField, dateTo));

          const nonDateConditions =
            LeadStatsRepository.buildNonDateConditions(filters);
          if (nonDateConditions.length > 0) {
            bouncedConditions.push(...nonDateConditions);
          }

          query = db
            .select({
              date: sql<string>`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})::text`,
              value: sql<number>`COUNT(*)::int`,
            })
            .from(leads)
            .where(and(...bouncedConditions))
            .groupBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`)
            .orderBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`);
          break;
        }

        case "invalid": {
          // For invalid leads, use the actual invalid timestamp when available
          const invalidConditions: SQL[] = [
            eq(leads.status, LeadStatus.INVALID),
          ];

          const timestampField = sql`COALESCE(${leads.invalidAt}, ${leads.createdAt})`;
          invalidConditions.push(gte(timestampField, dateFrom));
          invalidConditions.push(lte(timestampField, dateTo));

          const nonDateConditions =
            LeadStatsRepository.buildNonDateConditions(filters);
          if (nonDateConditions.length > 0) {
            invalidConditions.push(...nonDateConditions);
          }

          query = db
            .select({
              date: sql<string>`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})::text`,
              value: sql<number>`COUNT(*)::int`,
            })
            .from(leads)
            .where(and(...invalidConditions))
            .groupBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`)
            .orderBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`);
          break;
        }

        case "emails_sent": {
          // For emails sent, use lastEmailSentAt when available, otherwise fall back to createdAt
          // This provides better historical accuracy for when emails were actually sent
          const emailsSentConditions: SQL[] = [];

          const timestampField = sql`COALESCE(${leads.lastEmailSentAt}, ${leads.createdAt})`;
          emailsSentConditions.push(gte(timestampField, dateFrom));
          emailsSentConditions.push(lte(timestampField, dateTo));
          emailsSentConditions.push(sql`${leads.emailsSent} > 0`); // Only include leads that have sent emails

          const nonDateConditions =
            LeadStatsRepository.buildNonDateConditions(filters);
          if (nonDateConditions.length > 0) {
            emailsSentConditions.push(...nonDateConditions);
          }

          query = db
            .select({
              date: sql<string>`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})::text`,
              value: sql<number>`COALESCE(SUM(${leads.emailsSent}), 0)::int`,
            })
            .from(leads)
            .where(and(...emailsSentConditions))
            .groupBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`)
            .orderBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`);
          break;
        }

        case "emails_opened": {
          // For emails opened, use lastEngagementAt when available, otherwise fall back to createdAt
          // This provides better historical accuracy for when emails were actually opened
          const emailsOpenedConditions: SQL[] = [];

          const timestampField = sql`COALESCE(${leads.lastEngagementAt}, ${leads.createdAt})`;
          emailsOpenedConditions.push(gte(timestampField, dateFrom));
          emailsOpenedConditions.push(lte(timestampField, dateTo));
          emailsOpenedConditions.push(sql`${leads.emailsOpened} > 0`); // Only include leads that have opened emails

          const nonDateConditions =
            LeadStatsRepository.buildNonDateConditions(filters);
          if (nonDateConditions.length > 0) {
            emailsOpenedConditions.push(...nonDateConditions);
          }

          query = db
            .select({
              date: sql<string>`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})::text`,
              value: sql<number>`COALESCE(SUM(${leads.emailsOpened}), 0)::int`,
            })
            .from(leads)
            .where(and(...emailsOpenedConditions))
            .groupBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`)
            .orderBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`);
          break;
        }

        case "emails_clicked": {
          // For emails clicked, use lastEngagementAt when available, otherwise fall back to createdAt
          // This provides better historical accuracy for when emails were actually clicked
          const emailsClickedConditions: SQL[] = [];

          const timestampField = sql`COALESCE(${leads.lastEngagementAt}, ${leads.createdAt})`;
          emailsClickedConditions.push(gte(timestampField, dateFrom));
          emailsClickedConditions.push(lte(timestampField, dateTo));
          emailsClickedConditions.push(sql`${leads.emailsClicked} > 0`); // Only include leads that have clicked emails

          const nonDateConditions =
            LeadStatsRepository.buildNonDateConditions(filters);
          if (nonDateConditions.length > 0) {
            emailsClickedConditions.push(...nonDateConditions);
          }

          query = db
            .select({
              date: sql<string>`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})::text`,
              value: sql<number>`COALESCE(SUM(${leads.emailsClicked}), 0)::int`,
            })
            .from(leads)
            .where(and(...emailsClickedConditions))
            .groupBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`)
            .orderBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`);
          break;
        }

        default:
          return intervals.map((interval) => ({
            x: interval.label,
            y: 0,
          }));
      }

      // Execute the query
      const queryResults = await query;

      // Create a map of results for quick lookup
      const resultMap = new Map<string, number>();

      for (const result of queryResults) {
        const dateKey = new Date(result.date).toISOString();
        resultMap.set(dateKey, result.value);
      }

      // Fill in missing intervals with zero values
      const data = intervals.map((interval) => ({
        x: interval.label,
        y: resultMap.get(interval.label) || 0,
      }));

      return data;
    } catch (error) {
      logger.error("Error getting historical metric", {
        error: parseError(error).message,
        metricType,
        timePeriod,
        intervalCount: intervals.length,
      });

      // Return empty data for the intervals to prevent UI crashes
      return intervals.map((interval) => ({
        x: interval.label,
        y: 0,
      }));
    }
  }

  /**
   * Convert period-specific data to cumulative totals
   * This method takes period-specific counts and converts them to running totals
   */
  private static convertToCumulativeData(
    data: Array<{ x: string; y: number }>,
  ): Array<{ x: string; y: number }> {
    let cumulativeTotal = 0;
    return data.map((item) => {
      cumulativeTotal += item.y;
      return {
        x: item.x,
        y: cumulativeTotal,
      };
    });
  }

  /**
   * Get cumulative total leads data using efficient SQL window functions
   * This provides true cumulative totals by counting all leads created up to each time period
   */
  private static async getCumulativeTotalLeads(
    intervals: Array<{ start: Date; end: Date; label: string }>,
    whereConditions: SQL | undefined,
    timePeriod: TimePeriod,
    filters: LeadsStatsRequestOutput,
    logger: EndpointLogger,
  ): Promise<Array<{ x: string; y: number }>> {
    try {
      if (intervals.length === 0) {
        return [];
      }

      const dateTo = intervals[intervals.length - 1].end;
      const dateTrunc = LeadStatsRepository.getDateTruncString(timePeriod);

      // Build conditions excluding the date range filter for cumulative calculation
      const nonDateConditions: SQL[] = [];

      // Extract non-date conditions from whereConditions
      const extractedConditions =
        LeadStatsRepository.buildNonDateConditions(filters);
      if (extractedConditions.length > 0) {
        nonDateConditions.push(...extractedConditions);
      }

      // Get period-specific counts first, then calculate cumulative totals
      // This approach is more reliable than using window functions with GROUP BY
      const periodQuery = db
        .select({
          date: sql<string>`DATE_TRUNC(${sql.raw(dateTrunc)}, ${leads.createdAt})::text`,
          value: sql<number>`COUNT(*)::int`,
        })
        .from(leads)
        .where(
          nonDateConditions.length > 0
            ? and(lte(leads.createdAt, dateTo), ...nonDateConditions)
            : lte(leads.createdAt, dateTo),
        )
        .groupBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${leads.createdAt})`)
        .orderBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${leads.createdAt})`);

      const queryResults = await periodQuery;

      // Create a map of period-specific results
      const resultMap = new Map<string, number>();
      for (const result of queryResults) {
        const dateKey = new Date(result.date).toISOString();
        resultMap.set(dateKey, result.value);
      }

      // Fill in missing intervals and calculate cumulative totals
      let cumulativeTotal = 0;
      return intervals.map((interval) => {
        const periodValue = resultMap.get(interval.label) || 0;
        cumulativeTotal += periodValue;
        return {
          x: interval.label,
          y: cumulativeTotal,
        };
      });
    } catch (error) {
      logger.error("Error getting cumulative total leads", {
        error: parseError(error).message,
        timePeriod,
        intervalCount: intervals.length,
      });

      // Fall back to the original method
      const periodData = await LeadStatsRepository.getHistoricalMetric(
        intervals,
        whereConditions,
        LeadStatsRepository.METRIC_TYPES.NEW,
        timePeriod,
        filters,
        logger,
      );
      return LeadStatsRepository.convertToCumulativeData(periodData);
    }
  }

  /**
   * Extract non-date conditions from whereConditions
   * This is needed when we use different timestamp fields for filtering
   * We need to rebuild the conditions without the date range filters
   */
  private static buildNonDateConditions(
    filters: LeadsStatsRequestOutput,
  ): SQL[] {
    const conditions: SQL[] = [eq(leads.isBot, false)];

    // Add status filter if specified (single value, not array)
    if (filters.status && filters.status !== LeadStatusFilter.ALL) {
      const mappedStatus = mapStatusFilter(filters.status);
      if (mappedStatus) {
        conditions.push(eq(leads.status, mappedStatus));
      }
    }

    // Add source filter if specified (single value, not array)
    if (filters.source && filters.source !== LeadSourceFilter.ALL) {
      const mappedSource = mapSourceFilter(filters.source);
      if (mappedSource) {
        conditions.push(eq(leads.source, mappedSource));
      }
    }

    // Add country filter if specified (single value, not array)
    if (filters.country && filters.country !== CountryFilter.ALL) {
      conditions.push(eq(leads.country, filters.country));
    }

    // Add business name filter if specified
    if (filters.hasBusinessName === true) {
      conditions.push(isNotNull(leads.businessName));
    } else if (filters.hasBusinessName === false) {
      conditions.push(sql`${leads.businessName} IS NULL`);
    }

    // Add contact name filter if specified
    if (filters.hasContactName === true) {
      conditions.push(isNotNull(leads.contactName));
    } else if (filters.hasContactName === false) {
      conditions.push(sql`${leads.contactName} IS NULL`);
    }

    // Add search filter if specified
    if (filters.search) {
      const searchPattern = `%${filters.search}%`;
      conditions.push(
        sql`(
          ${leads.businessName} ILIKE ${searchPattern} OR
          ${leads.contactName} ILIKE ${searchPattern} OR
          ${leads.email} ILIKE ${searchPattern}
        )`,
      );
    }

    // Add engagement filters
    if (filters.hasEngagement === true) {
      conditions.push(
        sql`${leads.emailsOpened} > 0 OR ${leads.emailsClicked} > 0`,
      );
    } else if (filters.hasEngagement === false) {
      conditions.push(
        sql`${leads.emailsOpened} = 0 AND ${leads.emailsClicked} = 0`,
      );
    }

    // Add conversion filters
    if (filters.isConverted === true) {
      conditions.push(isNotNull(leads.convertedAt));
    } else if (filters.isConverted === false) {
      conditions.push(sql`${leads.convertedAt} IS NULL`);
    }

    return conditions;
  }

  /**
   * Get PostgreSQL date truncation string for time period
   */
  private static getDateTruncString(timePeriod: TimePeriod): string {
    switch (timePeriod) {
      case TimePeriod.HOUR:
        return LeadStatsRepository.DATE_TRUNC.HOUR;
      case TimePeriod.DAY:
        return LeadStatsRepository.DATE_TRUNC.DAY;
      case TimePeriod.WEEK:
        return LeadStatsRepository.DATE_TRUNC.WEEK;
      case TimePeriod.MONTH:
        return LeadStatsRepository.DATE_TRUNC.MONTH;
      case TimePeriod.QUARTER:
        return LeadStatsRepository.DATE_TRUNC.QUARTER;
      case TimePeriod.YEAR:
        return LeadStatsRepository.DATE_TRUNC.YEAR;
      default:
        return LeadStatsRepository.DATE_TRUNC.DAY;
    }
  }

  /**
   * Calculate rate data from two metric arrays with proper handling of zero denominators
   * Ensures rates are calculated correctly for each individual TimePeriod bucket
   */
  private static calculateRateData(
    numeratorData: Array<{ x: string; y: number }>,
    denominatorData: Array<{ x: string; y: number }>,
    logger: EndpointLogger,
  ): Array<{ x: string; y: number }> {
    try {
      // Validate input arrays
      if (!numeratorData || !denominatorData) {
        logger.error("Invalid input arrays for rate calculation", {
          numeratorData: !!numeratorData,
          denominatorData: !!denominatorData,
        });
        return [];
      }

      // Log warning if arrays don't match but continue processing
      if (numeratorData.length !== denominatorData.length) {
        logger.debug("Rate calculation array length mismatch", {
          numeratorLength: numeratorData.length,
          denominatorLength: denominatorData.length,
        });
      }

      // Create a map of denominator data for more efficient lookup
      const denominatorMap = new Map<string, number>();
      for (const item of denominatorData) {
        denominatorMap.set(item.x, item.y);
      }

      return numeratorData.map((item) => {
        const denominator = denominatorMap.get(item.x) || 0;
        const numerator = item.y || 0;

        // Validate numeric values
        if (!Number.isFinite(numerator) || !Number.isFinite(denominator)) {
          logger.debug("Invalid numeric values in rate calculation", {
            date: item.x,
            numerator,
            denominator,
          });
          return {
            x: item.x,
            y: 0,
          };
        }

        // Handle zero denominator case and calculate rate
        const rate = denominator > 0 ? numerator / denominator : 0;

        // Ensure rate is within reasonable bounds (0-1 for most rates)
        const clampedRate = Math.max(0, Math.min(rate, 1));

        // Log warning if rate was clamped
        if (rate !== clampedRate) {
          logger.debug("Rate value clamped to valid range", {
            date: item.x,
            originalRate: rate,
            clampedRate,
            numerator,
            denominator,
          });
        }

        return {
          x: item.x,
          y: Math.round(clampedRate * 10000) / 10000, // Round to 4 decimal places for precision
        };
      });
    } catch (error) {
      logger.error("Error in rate calculation", {
        error: parseError(error).message,
        numeratorLength: numeratorData?.length || 0,
        denominatorLength: denominatorData?.length || 0,
      });

      // Return empty array with same length as numerator data
      return (numeratorData || []).map((item) => ({
        x: item.x,
        y: 0,
      }));
    }
  }

  /**
   * Get historical metric data for a specific status
   */
  private static async getHistoricalMetricForStatus(
    intervals: Array<{ start: Date; end: Date; label: string }>,
    whereConditions: SQL | undefined,
    status: (typeof LeadStatus)[keyof typeof LeadStatus],
    timePeriod: TimePeriod,
  ): Promise<Array<{ x: string; y: number }>> {
    if (intervals.length === 0) {
      return [];
    }

    const dateFrom = intervals[0].start;
    const dateTo = intervals[intervals.length - 1].end;
    const dateTrunc = LeadStatsRepository.getDateTruncString(timePeriod);

    const baseConditions: SQL[] = [
      gte(leads.createdAt, dateFrom),
      lte(leads.createdAt, dateTo),

      eq(leads.status, status),
    ];

    if (whereConditions) {
      baseConditions.push(whereConditions);
    }

    const query = db
      .select({
        date: sql<string>`DATE_TRUNC(${sql.raw(dateTrunc)}, ${leads.createdAt})::text`,
        value: sql<number>`COUNT(*)::int`,
      })
      .from(leads)
      .where(and(...baseConditions))
      .groupBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${leads.createdAt})`)
      .orderBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${leads.createdAt})`);

    const queryResults = await query;

    // Create a map of results for quick lookup
    const resultMap = new Map<string, number>();
    for (const result of queryResults) {
      const dateKey = new Date(result.date).toISOString();
      resultMap.set(dateKey, result.value);
    }

    // Fill in missing intervals with zero values
    return intervals.map((interval) => ({
      x: interval.label,
      y: resultMap.get(interval.label) || 0,
    }));
  }

  /**
   * Get color for lead status
   */
  private static getStatusColor(
    status: (typeof LeadStatus)[keyof typeof LeadStatus],
  ): string {
    switch (status) {
      case LeadStatus.NEW:
        return "#3b82f6";
      case LeadStatus.PENDING:
        return "#f59e0b";
      case LeadStatus.CAMPAIGN_RUNNING:
        return "#10b981";
      case LeadStatus.WEBSITE_USER:
        return "#8b5cf6";
      case LeadStatus.NEWSLETTER_SUBSCRIBER:
        return "#06b6d4";
      case LeadStatus.SIGNED_UP:
        return "#84cc16";
      case LeadStatus.SUBSCRIPTION_CONFIRMED:
        return "#22c55e";
      case LeadStatus.UNSUBSCRIBED:
        return "#ef4444";
      case LeadStatus.BOUNCED:
        return "#dc2626";
      case LeadStatus.INVALID:
        return "#6b7280";
      default:
        return "#3b82f6";
    }
  }

  /**
   * Get grouped statistics by status
   */
  private static async getGroupedByStatus(
    whereConditions: SQL | undefined,
  ): Promise<LeadsStatsGroupedByStatus> {
    // Get total count for percentage calculation
    const totalCountResult = await db
      .select({ count: count() })
      .from(leads)
      .where(whereConditions);

    const totalCount = totalCountResult[0]?.count || 0;

    const statusGroups = await db
      .select({
        status: leads.status,
        count: count(),
      })
      .from(leads)
      .where(whereConditions)
      .groupBy(leads.status);

    // Return array of data points - chart name and type come from UI config
    return statusGroups.map((group) => ({
      category: group.status, // Translation key for the status
      value: group.count,
      color: LeadStatsRepository.getStatusColor(group.status),
      percentage: totalCount > 0 ? group.count / totalCount : 0,
    }));
  }

  /**
   * Get grouped statistics by source
   */
  private static async getGroupedBySource(
    whereConditions: SQL | undefined,
  ): Promise<LeadsStatsGroupedBySource> {
    // Get total count for percentage calculation
    const totalCountResult = await db
      .select({ count: count() })
      .from(leads)
      .where(whereConditions);

    const totalCount = totalCountResult[0]?.count || 0;

    const sourceGroups = await db
      .select({
        source: leads.source,
        count: count(),
      })
      .from(leads)
      .where(whereConditions)
      .groupBy(leads.source);

    // Return array of data points - chart name and type come from UI config
    return sourceGroups
      .filter((group) => group.source !== null)
      .map((group) => ({
        category: group.source,
        value: group.count,
        color: "#10b981",
        percentage: totalCount > 0 ? group.count / totalCount : 0,
      }));
  }

  /**
   * Get grouped statistics by country
   */
  private static async getGroupedByCountry(
    whereConditions: SQL | undefined,
  ): Promise<LeadsStatsGroupedByCountry> {
    // Get total count for percentage calculation
    const totalCountResult = await db
      .select({ count: count() })
      .from(leads)
      .where(whereConditions);

    const totalCount = totalCountResult[0]?.count || 0;

    const countryGroups = await db
      .select({
        country: leads.country,
        count: count(),
      })
      .from(leads)
      .where(whereConditions)
      .groupBy(leads.country);

    // Return array of data points - chart name and type come from UI config
    return countryGroups
      .filter((group) => group.country !== null)
      .map((group) => ({
        category: group.country, // Country code
        value: group.count,
        color: "#f59e0b",
        percentage: totalCount > 0 ? group.count / totalCount : 0,
      }));
  }

  /**
   * Get grouped statistics by language
   */
  private static async getGroupedByLanguage(
    whereConditions: SQL | undefined,
  ): Promise<LeadsStatsGroupedByLanguage> {
    // Get total count for percentage calculation
    const totalCountResult = await db
      .select({ count: count() })
      .from(leads)
      .where(whereConditions);

    const totalCount = totalCountResult[0]?.count || 0;

    const languageGroups = await db
      .select({
        language: leads.language,
        count: count(),
      })
      .from(leads)
      .where(whereConditions)
      .groupBy(leads.language);

    // Return array of data points - chart name and type come from UI config
    return languageGroups
      .filter((group) => group.language !== null)
      .map((group) => ({
        category: group.language, // Language code
        value: group.count,
        color: "#8b5cf6",
        percentage: totalCount > 0 ? group.count / totalCount : 0,
      }));
  }

  /**
   * Get grouped statistics by campaign stage
   */
  private static async getGroupedByCampaignStage(
    whereConditions: SQL | undefined,
  ): Promise<LeadsStatsGroupedByCampaignStage> {
    // Get total count for percentage calculation
    const totalCountResult = await db
      .select({ count: count() })
      .from(leads)
      .where(whereConditions);

    const totalCount = totalCountResult[0]?.count || 0;

    const stageGroups = await db
      .select({
        stage: leads.currentCampaignStage,
        count: count(),
      })
      .from(leads)
      .where(whereConditions)
      .groupBy(leads.currentCampaignStage);

    // Return array of data points - chart name and type come from UI config
    return stageGroups
      .filter((group) => group.stage !== null)
      .map((group) => ({
        category: group.stage!, // Campaign stage (translation key)
        value: group.count,
        color: "#06b6d4",
        percentage: totalCount > 0 ? group.count / totalCount : 0,
      }));
  }

  /**
   * Calculate average email engagement score over time using efficient SQL
   * Uses engagement timestamps for more accurate historical representation
   */
  private static async calculateEngagementScore(
    intervals: Array<{ start: Date; end: Date; label: string }>,
    timePeriod: TimePeriod,
    filters: LeadsStatsRequestOutput,
    logger: EndpointLogger,
  ): Promise<Array<{ x: string; y: number }>> {
    try {
      if (intervals.length === 0) {
        return [];
      }

      const dateFrom = intervals[0].start;
      const dateTo = intervals[intervals.length - 1].end;
      const dateTrunc = LeadStatsRepository.getDateTruncString(timePeriod);

      // Use engagement timestamp for better historical accuracy
      const engagementConditions: SQL[] = [];

      const timestampField = sql`COALESCE(${leads.lastEngagementAt}, ${leads.lastEmailSentAt}, ${leads.createdAt})`;
      engagementConditions.push(gte(timestampField, dateFrom));
      engagementConditions.push(lte(timestampField, dateTo));
      engagementConditions.push(sql`${leads.emailsSent} > 0`); // Only include leads with email activity

      const nonDateConditions =
        LeadStatsRepository.buildNonDateConditions(filters);
      if (nonDateConditions.length > 0) {
        engagementConditions.push(...nonDateConditions);
      }

      const query = db
        .select({
          date: sql<string>`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})::text`,
          totalEmails: sql<number>`COALESCE(SUM(${leads.emailsSent}), 0)::int`,
          totalOpened: sql<number>`COALESCE(SUM(${leads.emailsOpened}), 0)::int`,
          totalClicked: sql<number>`COALESCE(SUM(${leads.emailsClicked}), 0)::int`,
        })
        .from(leads)
        .where(and(...engagementConditions))
        .groupBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`)
        .orderBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${timestampField})`);

      const queryResults = await query;

      // Create a map of results for quick lookup
      const resultMap = new Map<string, number>();
      for (const result of queryResults) {
        const totalEmails = result.totalEmails || 0;
        const totalOpened = result.totalOpened || 0;
        const totalClicked = result.totalClicked || 0;

        // Calculate engagement score: (opens + clicks * 2) / total emails (as decimal)
        // Clicks are weighted more heavily as they indicate higher engagement
        const engagementScore =
          totalEmails > 0 ? (totalOpened + totalClicked * 2) / totalEmails : 0;

        // Ensure score is within reasonable bounds
        const clampedScore = Math.max(0, Math.min(engagementScore, 3)); // Max score of 3 (all emails opened and clicked)

        const dateKey = new Date(result.date).toISOString();
        resultMap.set(dateKey, Math.round(clampedScore * 100) / 100);
      }

      // Fill in missing intervals with zero values
      return intervals.map((interval) => ({
        x: interval.label,
        y: resultMap.get(interval.label) || 0,
      }));
    } catch (error) {
      logger.error("Error calculating engagement score", {
        error: parseError(error).message,
        timePeriod,
        intervalCount: intervals.length,
      });

      // Return empty data for the intervals to prevent UI crashes
      return intervals.map((interval) => ({
        x: interval.label,
        y: 0,
      }));
    }
  }

  /**
   * Calculate lead velocity (leads moving through stages) over time using efficient SQL
   * Tracks leads progressing through advanced stages to measure conversion momentum
   */
  private static async calculateLeadVelocity(
    intervals: Array<{ start: Date; end: Date; label: string }>,
    timePeriod: TimePeriod,
    filters: LeadsStatsRequestOutput,
    logger: EndpointLogger,
  ): Promise<Array<{ x: string; y: number }>> {
    try {
      if (intervals.length === 0) {
        return [];
      }

      const dateFrom = intervals[0].start;
      const dateTo = intervals[intervals.length - 1].end;
      const dateTrunc = LeadStatsRepository.getDateTruncString(timePeriod);

      // Use the most appropriate timestamp for each status
      // This provides better accuracy for when leads actually progressed
      const velocityConditions: SQL[] = [
        sql`(
          (${leads.status} = ${LeadStatus.CAMPAIGN_RUNNING} AND COALESCE(${leads.campaignStartedAt}, ${leads.updatedAt}) BETWEEN ${dateFrom} AND ${dateTo}) OR
          (${leads.status} = ${LeadStatus.SIGNED_UP} AND COALESCE(${leads.signedUpAt}, ${leads.updatedAt}) BETWEEN ${dateFrom} AND ${dateTo}) OR
          (${leads.status} = ${LeadStatus.SUBSCRIPTION_CONFIRMED} AND COALESCE(${leads.subscriptionConfirmedAt}, ${leads.updatedAt}) BETWEEN ${dateFrom} AND ${dateTo})
        )`,
      ];

      const nonDateConditions =
        LeadStatsRepository.buildNonDateConditions(filters);
      if (nonDateConditions.length > 0) {
        velocityConditions.push(...nonDateConditions);
      }

      const query = db
        .select({
          date: sql<string>`DATE_TRUNC(${sql.raw(dateTrunc)},
            CASE
              WHEN ${leads.status} = ${LeadStatus.SIGNED_UP} THEN COALESCE(${leads.signedUpAt}, ${leads.updatedAt})
              WHEN ${leads.status} = ${LeadStatus.SUBSCRIPTION_CONFIRMED} THEN COALESCE(${leads.subscriptionConfirmedAt}, ${leads.updatedAt})
              ELSE ${leads.updatedAt}
            END
          )::text`,
          value: sql<number>`COUNT(*)::int`,
        })
        .from(leads)
        .where(and(...velocityConditions))
        .groupBy(
          sql`DATE_TRUNC(${sql.raw(dateTrunc)},
            CASE
              WHEN ${leads.status} = ${LeadStatus.SIGNED_UP} THEN COALESCE(${leads.signedUpAt}, ${leads.updatedAt})
              WHEN ${leads.status} = ${LeadStatus.SUBSCRIPTION_CONFIRMED} THEN COALESCE(${leads.subscriptionConfirmedAt}, ${leads.updatedAt})
              ELSE ${leads.updatedAt}
            END
          )`,
          leads.status,
          leads.signedUpAt,
          leads.subscriptionConfirmedAt,
          leads.updatedAt,
        ).orderBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)},
          CASE
            WHEN ${leads.status} = ${LeadStatus.SIGNED_UP} THEN COALESCE(${leads.signedUpAt}, ${leads.updatedAt})
            WHEN ${leads.status} = ${LeadStatus.SUBSCRIPTION_CONFIRMED} THEN COALESCE(${leads.subscriptionConfirmedAt}, ${leads.updatedAt})
            ELSE ${leads.updatedAt}
          END
        )`);

      const queryResults = await query;

      // Create a map of results for quick lookup
      const resultMap = new Map<string, number>();
      for (const result of queryResults) {
        const dateKey = new Date(result.date).toISOString();
        resultMap.set(dateKey, result.value);
      }

      // Fill in missing intervals with zero values
      return intervals.map((interval) => ({
        x: interval.label,
        y: resultMap.get(interval.label) || 0,
      }));
    } catch (error) {
      logger.error("Error calculating lead velocity", {
        error: parseError(error).message,
        timePeriod,
        intervalCount: intervals.length,
      });

      // Return empty data for the intervals to prevent UI crashes
      return intervals.map((interval) => ({
        x: interval.label,
        y: 0,
      }));
    }
  }

  /**
   * Calculate data completeness rate over time using efficient SQL
   * Measures how complete lead data is over time (email + at least one contact method)
   */
  private static async calculateDataCompleteness(
    intervals: Array<{ start: Date; end: Date; label: string }>,
    timePeriod: TimePeriod,
    filters: LeadsStatsRequestOutput,
    logger: EndpointLogger,
  ): Promise<Array<{ x: string; y: number }>> {
    try {
      if (intervals.length === 0) {
        return [];
      }

      const dateFrom = intervals[0].start;
      const dateTo = intervals[intervals.length - 1].end;
      const dateTrunc = LeadStatsRepository.getDateTruncString(timePeriod);

      const baseConditions: SQL[] = [
        gte(leads.createdAt, dateFrom),
        lte(leads.createdAt, dateTo),
      ];

      // Add non-date conditions from filters
      const nonDateConditions =
        LeadStatsRepository.buildNonDateConditions(filters);
      if (nonDateConditions.length > 0) {
        baseConditions.push(...nonDateConditions);
      }

      const query = db
        .select({
          date: sql<string>`DATE_TRUNC(${sql.raw(dateTrunc)}, ${leads.createdAt})::text`,
          totalLeads: sql<number>`COUNT(*)::int`,
          completeLeads: sql<number>`COUNT(CASE
            WHEN ${leads.email} IS NOT NULL
            AND (${leads.contactName} IS NOT NULL OR ${leads.phone} IS NOT NULL OR ${leads.website} IS NOT NULL)
            THEN 1
            ELSE NULL
          END)::int`,
          // Additional completeness metrics for better insights
          withBusinessName: sql<number>`COUNT(CASE WHEN ${leads.businessName} IS NOT NULL THEN 1 ELSE NULL END)::int`,
          withContactName: sql<number>`COUNT(CASE WHEN ${leads.contactName} IS NOT NULL THEN 1 ELSE NULL END)::int`,
          withPhone: sql<number>`COUNT(CASE WHEN ${leads.phone} IS NOT NULL THEN 1 ELSE NULL END)::int`,
          withWebsite: sql<number>`COUNT(CASE WHEN ${leads.website} IS NOT NULL THEN 1 ELSE NULL END)::int`,
        })
        .from(leads)
        .where(and(...baseConditions))
        .groupBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${leads.createdAt})`)
        .orderBy(sql`DATE_TRUNC(${sql.raw(dateTrunc)}, ${leads.createdAt})`);

      const queryResults = await query;

      // Create a map of results for quick lookup
      const resultMap = new Map<string, number>();
      for (const result of queryResults) {
        const totalLeads = result.totalLeads || 0;
        const completeLeads = result.completeLeads || 0;

        // Calculate completeness rate as decimal (0-1)
        const completenessRate =
          totalLeads > 0 ? completeLeads / totalLeads : 0;

        // Ensure rate is within valid bounds
        const clampedRate = Math.max(0, Math.min(completenessRate, 1));

        const dateKey = new Date(result.date).toISOString();
        resultMap.set(dateKey, Math.round(clampedRate * 100) / 100);
      }

      // Fill in missing intervals with zero values
      return intervals.map((interval) => ({
        x: interval.label,
        y: resultMap.get(interval.label) || 0,
      }));
    } catch (error) {
      logger.error("Error calculating data completeness", {
        error: parseError(error).message,
        timePeriod,
        intervalCount: intervals.length,
      });

      // Return empty data for the intervals to prevent UI crashes
      return intervals.map((interval) => ({
        x: interval.label,
        y: 0,
      }));
    }
  }

  /**
   * Get count of leads with a specific field populated
   */
  private static async getLeadsWithField(
    whereConditions: SQL | undefined,
    fieldName: keyof typeof leads,
  ): Promise<number> {
    const result = await db
      .select({
        count: count(),
      })
      .from(leads)
      .where(
        whereConditions
          ? and(whereConditions, sql`${leads[fieldName]} IS NOT NULL`)
          : sql`${leads[fieldName]} IS NOT NULL`,
      );

    return result[0]?.count || 0;
  }

  /**
   * Calculate overall data completeness rate
   */
  private static async calculateDataCompletenessRate(
    whereConditions: SQL | undefined,
  ): Promise<number> {
    const result = await db
      .select({
        totalLeads: count(),
        completeLeads: sql<number>`COUNT(CASE WHEN ${leads.contactName} IS NOT NULL AND ${leads.phone} IS NOT NULL AND ${leads.website} IS NOT NULL THEN 1 END)::int`,
      })
      .from(leads)
      .where(whereConditions);

    const data = result[0];
    const totalLeads = data?.totalLeads || 0;
    const completeLeads = data?.completeLeads || 0;

    return totalLeads > 0 ? completeLeads / totalLeads : 0;
  }

  /**
   * Get count of leads created in a specific period
   */
  private static async getLeadsCreatedInPeriod(
    whereConditions: SQL | undefined,
    period: "today" | "week" | "month",
  ): Promise<number> {
    const now = new Date();
    let startDate: Date;

    switch (period) {
      case "today":
        startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        break;
      case "week":
        startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case "month":
        startDate = new Date(now.getFullYear(), now.getMonth(), 1);
        break;
    }

    const result = await db
      .select({
        count: count(),
      })
      .from(leads)
      .where(
        whereConditions
          ? and(whereConditions, gte(leads.createdAt, startDate))
          : gte(leads.createdAt, startDate),
      );

    return result[0]?.count || 0;
  }

  /**
   * Get count of leads updated in a specific period
   */
  private static async getLeadsUpdatedInPeriod(
    whereConditions: SQL | undefined,
    period: "today" | "week" | "month",
  ): Promise<number> {
    const now = new Date();
    let startDate: Date;

    switch (period) {
      case "today":
        startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        break;
      case "week":
        startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case "month":
        startDate = new Date(now.getFullYear(), now.getMonth(), 1);
        break;
    }

    const result = await db
      .select({
        count: count(),
      })
      .from(leads)
      .where(
        whereConditions
          ? and(whereConditions, gte(leads.updatedAt, startDate))
          : gte(leads.updatedAt, startDate),
      );

    return result[0]?.count || 0;
  }

  /**
   * Calculate current lead velocity (leads moving through stages in the last week)
   */
  private static async calculateCurrentLeadVelocity(
    whereConditions: SQL | undefined,
  ): Promise<number> {
    const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const result = await db
      .select({
        count: count(),
      })
      .from(leads)
      .where(
        whereConditions
          ? and(
              whereConditions,
              gte(leads.updatedAt, oneWeekAgo),
              inArray(leads.status, [
                LeadStatus.CAMPAIGN_RUNNING,
                LeadStatus.SIGNED_UP,
                LeadStatus.SUBSCRIPTION_CONFIRMED,
              ]),
            )
          : and(
              gte(leads.updatedAt, oneWeekAgo),
              inArray(leads.status, [
                LeadStatus.CAMPAIGN_RUNNING,
                LeadStatus.SIGNED_UP,
                LeadStatus.SUBSCRIPTION_CONFIRMED,
              ]),
            ),
      );

    return result[0]?.count || 0;
  }

  /**
   * Get count of leads in active campaigns
   */
  private static async getLeadsInActiveCampaigns(
    whereConditions: SQL | undefined,
  ): Promise<number> {
    const result = await db
      .select({
        count: count(),
      })
      .from(leads)
      .where(
        whereConditions
          ? and(whereConditions, sql`${leads.currentCampaignStage} IS NOT NULL`)
          : sql`${leads.currentCampaignStage} IS NOT NULL`,
      );

    return result[0]?.count || 0;
  }

  /**
   * Get count of leads not in campaigns
   */
  private static async getLeadsNotInCampaigns(
    whereConditions: SQL | undefined,
  ): Promise<number> {
    const result = await db
      .select({
        count: count(),
      })
      .from(leads)
      .where(
        whereConditions
          ? and(whereConditions, sql`${leads.currentCampaignStage} IS NULL`)
          : sql`${leads.currentCampaignStage} IS NULL`,
      );

    return result[0]?.count || 0;
  }

  /**
   * Get leads grouped by campaign stage for summary
   */
  private static async getLeadsByCampaignStage(
    whereConditions: SQL | undefined,
  ): Promise<Record<string, number>> {
    const result = await db
      .select({
        stage: leads.currentCampaignStage,
        count: count(),
      })
      .from(leads)
      .where(whereConditions)
      .groupBy(leads.currentCampaignStage);

    const grouped: Record<string, number> = {};
    for (const row of result) {
      if (row.stage) {
        grouped[row.stage] = row.count;
      }
    }
    return grouped;
  }

  /**
   * Get leads grouped by journey variant for summary
   */
  private static async getLeadsByJourneyVariant(
    whereConditions: SQL | undefined,
  ): Promise<Record<string, number>> {
    // Journey variants are stored in email campaigns, so we need to join
    const result = await db
      .select({
        variant: emailCampaigns.journeyVariant,
        count: count(),
      })
      .from(leads)
      .leftJoin(emailCampaigns, eq(emailCampaigns.leadId, leads.id))
      .where(whereConditions)
      .groupBy(emailCampaigns.journeyVariant);

    const grouped: Record<string, number> = {};
    for (const row of result) {
      if (row.variant !== null) {
        grouped[row.variant] = row.count;
      }
    }
    return grouped;
  }

  /**
   * Get leads grouped by country for summary
   */
  private static async getLeadsByCountry(
    whereConditions: SQL | undefined,
  ): Promise<Record<string, number>> {
    const result = await db
      .select({
        country: leads.country,
        count: count(),
      })
      .from(leads)
      .where(whereConditions)
      .groupBy(leads.country);

    const grouped: Record<string, number> = {};
    for (const row of result) {
      grouped[row.country] = row.count;
    }
    return grouped;
  }

  /**
   * Get leads grouped by language for summary
   */
  private static async getLeadsByLanguage(
    whereConditions: SQL | undefined,
  ): Promise<Record<string, number>> {
    const result = await db
      .select({
        language: leads.language,
        count: count(),
      })
      .from(leads)
      .where(whereConditions)
      .groupBy(leads.language);

    const grouped: Record<string, number> = {};
    for (const row of result) {
      grouped[row.language] = row.count;
    }
    return grouped;
  }

  /**
   * Get leads grouped by source for summary
   */
  private static async getLeadsBySource(
    whereConditions: SQL | undefined,
  ): Promise<Record<string, number>> {
    const result = await db
      .select({
        source: leads.source,
        count: count(),
      })
      .from(leads)
      .where(whereConditions)
      .groupBy(leads.source);

    const grouped: Record<string, number> = {};
    for (const row of result) {
      if (row.source) {
        grouped[row.source] = row.count;
      }
    }
    return grouped;
  }

  /**
   * Get leads grouped by status for summary
   */
  private static async getLeadsByStatus(
    whereConditions: SQL | undefined,
  ): Promise<Record<string, number>> {
    const result = await db
      .select({
        status: leads.status,
        count: count(),
      })
      .from(leads)
      .where(whereConditions)
      .groupBy(leads.status);

    const grouped: Record<string, number> = {};
    for (const row of result) {
      grouped[row.status] = row.count;
    }
    return grouped;
  }

  /**
   * Calculate average time to conversion in days
   */
  private static async calculateAverageTimeToConversion(
    whereConditions: SQL | undefined,
  ): Promise<number> {
    const result = await db
      .select({
        avgDays: sql<number>`AVG(EXTRACT(EPOCH FROM (${leads.convertedAt} - ${leads.createdAt})) / 86400)::float`,
      })
      .from(leads)
      .where(
        whereConditions
          ? and(whereConditions, isNotNull(leads.convertedAt))
          : isNotNull(leads.convertedAt),
      );

    return result[0]?.avgDays || 0;
  }

  /**
   * Calculate average time to signup in days
   */
  private static async calculateAverageTimeToSignup(
    whereConditions: SQL | undefined,
  ): Promise<number> {
    const result = await db
      .select({
        avgDays: sql<number>`AVG(EXTRACT(EPOCH FROM (${leads.signedUpAt} - ${leads.createdAt})) / 86400)::float`,
      })
      .from(leads)
      .where(
        whereConditions
          ? and(whereConditions, isNotNull(leads.signedUpAt))
          : isNotNull(leads.signedUpAt),
      );

    return result[0]?.avgDays || 0;
  }

  /**
   * Get grouped statistics by journey variant
   */
  private static async getGroupedByJourneyVariant(
    whereConditions: SQL | undefined,
  ): Promise<LeadsStatsGroupedByJourneyVariant> {
    // Get total count for percentage calculation
    const totalCountResult = await db
      .select({ count: count() })
      .from(leads)
      .where(whereConditions);

    const totalCount = totalCountResult[0]?.count || 0;

    // Journey variants are stored in email campaigns
    const variantGroups = await db
      .select({
        variant: emailCampaigns.journeyVariant,
        count: count(),
      })
      .from(leads)
      .leftJoin(emailCampaigns, eq(emailCampaigns.leadId, leads.id))
      .where(whereConditions)
      .groupBy(emailCampaigns.journeyVariant);

    // Return array of data points - chart name and type come from UI config
    return variantGroups
      .filter((group) => group.variant !== null)
      .map((group) => ({
        category: group.variant!, // Journey variant (translation key)
        value: group.count,
        color: "#f59e0b",
        percentage: totalCount > 0 ? group.count / totalCount : 0,
      }));
  }

  /**
   * Get grouped statistics by engagement level
   */
  private static async getGroupedByEngagementLevel(
    whereConditions: SQL | undefined,
  ): Promise<LeadsStatsGroupedByEngagementLevel> {
    // Get total count for percentage calculation
    const totalCountResult = await db
      .select({ count: count() })
      .from(leads)
      .where(whereConditions);

    const totalCount = totalCountResult[0]?.count || 0;

    // Calculate engagement levels based on email interactions with proper enum values
    const engagementGroups = await db
      .select({
        level: sql<string>`
          CASE
            WHEN ${leads.emailsClicked} > 0 THEN 'high'
            WHEN ${leads.emailsOpened} > 0 THEN 'medium'
            WHEN ${leads.emailsSent} > 0 THEN 'low'
            ELSE 'none'
          END
        `,
        count: count(),
      })
      .from(leads)
      .where(whereConditions).groupBy(sql`
        CASE
          WHEN ${leads.emailsClicked} > 0 THEN 'high'
          WHEN ${leads.emailsOpened} > 0 THEN 'medium'
          WHEN ${leads.emailsSent} > 0 THEN 'low'
          ELSE 'none'
        END
      `);

    // Map engagement levels to translation keys
    const levelToTranslationKey: Record<string, string> = {
      high: "engagementLevel.high",
      medium: "engagementLevel.medium",
      low: "engagementLevel.low",
      none: "engagementLevel.none",
    };

    return engagementGroups.map((group) => ({
      category: levelToTranslationKey[group.level] || group.level,
      value: group.count,
      percentage: totalCount > 0 ? group.count / totalCount : 0,
    }));
  }

  /**
   * Get grouped statistics by conversion funnel
   */
  private static async getGroupedByConversionFunnel(
    whereConditions: SQL | undefined,
  ): Promise<LeadsStatsGroupedByConversionFunnel> {
    // Get total count for percentage calculation
    const totalCountResult = await db
      .select({ count: count() })
      .from(leads)
      .where(whereConditions);

    const totalCount = totalCountResult[0]?.count || 0;

    // Get counts for each individual status (not grouped)
    const statusGroups = await db
      .select({
        status: leads.status,
        count: count(),
      })
      .from(leads)
      .where(whereConditions)
      .groupBy(leads.status);

    // Create a map for quick lookup
    const statusCounts = new Map<
      (typeof LeadStatus)[keyof typeof LeadStatus],
      number
    >();
    for (const group of statusGroups) {
      statusCounts.set(group.status, group.count);
    }

    // Define all lead statuses as funnel stages for proper conversion tracking
    const allStatuses = Object.values(LeadStatus);

    return allStatuses
      .map((status) => {
        const statusCount = statusCounts.get(status) || 0;
        return {
          category: status,
          value: statusCount,
          percentage: totalCount > 0 ? statusCount / totalCount : 0,
        };
      })
      .filter((stage) => stage.value > 0); // Only return stages with actual data
  }

  /**
   * Create an empty historical data structure for error fallback
   */
  private static createEmptyHistoricalDataStructure(): LeadsStatsHistoricalData {
    const emptyData = {
      name: "errors.server.title" as const,
      type: ChartType.LINE,
      data: [],
      color: "#ef4444",
    };

    return {
      totalLeads: emptyData,
      newLeads: emptyData,
      activeLeads: emptyData,
      campaignRunningLeads: emptyData,
      websiteUserLeads: emptyData,
      newsletterSubscriberLeads: emptyData,
      convertedLeads: emptyData,
      signedUpLeads: emptyData,
      subscriptionConfirmedLeads: emptyData,
      unsubscribedLeads: emptyData,
      bouncedLeads: emptyData,
      invalidLeads: emptyData,
      emailsSent: emptyData,
      emailsOpened: emptyData,
      emailsClicked: emptyData,
      openRate: emptyData,
      clickRate: emptyData,
      conversionRate: emptyData,
      signupRate: emptyData,
      subscriptionConfirmationRate: emptyData,
      averageEmailEngagementScore: emptyData,
      leadVelocity: emptyData,
      dataCompletenessRate: emptyData,
    };
  }
}
