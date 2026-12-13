/**
 * Email Renderer Service
 * Handles email template rendering and journey management
 */

import "server-only";

import { coreEnv } from "next-vibe/core/env";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { getLanguageAndCountryFromLocale } from "next-vibe/core/i18n/core/language-utils";
import { parseError } from "next-vibe/core/utils/parse-error";
import {
  EmailCampaignStage,
  EmailJourneyVariant,
  LeadSource,
  LeadStatus,
} from "next-vibe/identity/lead/enum";
import type { LeadWithEmailType } from "next-vibe/identity/lead/types";
import type { EndpointLogger } from "next-vibe/logger/types";

import { createTrackingContext } from "../../../../messenger/providers/email/smtp-client/components/tracking_context.email";
import { scopedTranslation } from "../journeys/i18n";
import { newsletterMay2026JourneyTemplates } from "../journeys/newsletter-may-2026.email";
import { newsletterNov2026JourneyTemplates } from "../journeys/newsletter-nov-2026.email";
import { quietRecommendationJourneyTemplates } from "../journeys/quiet-recommendation.email";
import { retentionJourneyTemplates } from "../journeys/retention.email";
import { sideHustleJourneyTemplates } from "../journeys/side-hustle.email";
import { signupNurtureJourneyTemplates } from "../journeys/signup-nurture.email";
import { uncensoredConvertJourneyTemplates } from "../journeys/uncensored-convert.email";
import { winbackJourneyTemplates } from "../journeys/winback.email";
import type {
  EmailTemplateData,
  EmailTemplateFunction,
  EmailTemplateResult,
  JourneyTemplateMap,
} from "../types";

/**
 * No-op logger for preview contexts where logging is not needed
 */
// eslint-disable-next-line @typescript-eslint/no-empty-function
const createNoOpLogger = (): EndpointLogger => ({
  // No-op functions intentionally empty for preview context
  info: (): void => {
    // No-op
  },
  error: (): void => {
    // No-op
  },
  warn: (): void => {
    // No-op
  },
  debug: (): void => {
    // No-op
  },
  vibe: (): void => {
    // No-op
  },
  isDebugEnabled: false,
});

// Email preview cache to prevent excessive re-rendering
interface PreviewCacheEntry {
  result: EmailTemplateResult;
  timestamp: number;
}

interface PreviewCacheKey {
  journeyVariant: (typeof EmailJourneyVariant)[keyof typeof EmailJourneyVariant];
  stage: (typeof EmailCampaignStage)[keyof typeof EmailCampaignStage];
  locale: CountryLanguage;
}

class EmailPreviewCache {
  private cache = new Map<string, PreviewCacheEntry>();
  private readonly TTL = 5 * 60 * 1000; // 5 minutes

  private getCacheKey(key: PreviewCacheKey): string {
    return `${key.journeyVariant}:${key.stage}:${key.locale}`;
  }

  get(key: PreviewCacheKey): EmailTemplateResult | null {
    const cacheKey = this.getCacheKey(key);
    const entry = this.cache.get(cacheKey);

    if (!entry) {
      return null;
    }

    // Check if entry is expired
    if (Date.now() - entry.timestamp > this.TTL) {
      this.cache.delete(cacheKey);
      return null;
    }

    return entry.result;
  }

  set(key: PreviewCacheKey, result: EmailTemplateResult): void {
    const cacheKey = this.getCacheKey(key);
    this.cache.set(cacheKey, {
      result,
      timestamp: Date.now(),
    });
  }

  clear(): void {
    this.cache.clear();
  }

  // Cleanup expired entries
  cleanup(): void {
    const now = Date.now();
    for (const [key, entry] of this.cache.entries()) {
      if (now - entry.timestamp > this.TTL) {
        this.cache.delete(key);
      }
    }
  }

  // Get cache statistics
  getStats(): { size: number; ttl: number } {
    return {
      size: this.cache.size,
      ttl: this.TTL,
    };
  }
}

// Global preview cache instance
const previewCache = new EmailPreviewCache();

// Cleanup expired cache entries every 10 minutes
// Allow Node.js to exit even if interval is active by calling unref()
const _cacheCleanupInterval = setInterval(
  () => {
    previewCache.cleanup();
  },
  10 * 60 * 1000,
);
// Node.js Timeout objects have .unref() to prevent keeping the process alive
type NodeTimeout = ReturnType<typeof setInterval> & { unref?: () => void };
(_cacheCleanupInterval as NodeTimeout).unref?.();

/**
 * Journey Template Registry
 * Maps journey variants to their template functions
 */
const JOURNEY_TEMPLATES: Partial<
  Record<
    (typeof EmailJourneyVariant)[keyof typeof EmailJourneyVariant],
    JourneyTemplateMap
  >
> = {
  // Cold lead A/B test variants
  [EmailJourneyVariant.UNCENSORED_CONVERT]: uncensoredConvertJourneyTemplates,
  [EmailJourneyVariant.SIDE_HUSTLE]: sideHustleJourneyTemplates,
  [EmailJourneyVariant.QUIET_RECOMMENDATION]:
    quietRecommendationJourneyTemplates,
  // Post-conversion campaign variants
  [EmailJourneyVariant.SIGNUP_NURTURE]: signupNurtureJourneyTemplates,
  [EmailJourneyVariant.RETENTION]: retentionJourneyTemplates,
  [EmailJourneyVariant.WINBACK]: winbackJourneyTemplates,
  // One-off newsletter blasts
  [EmailJourneyVariant.NEWSLETTER_MAY_2026]: newsletterMay2026JourneyTemplates,
  [EmailJourneyVariant.NEWSLETTER_NOV_2026]: newsletterNov2026JourneyTemplates,
};

/**
 * Email Renderer Service Class
 */
export class EmailRendererService {
  /**
   * Render an email template for a specific journey and stage
   */
  async renderEmail(
    lead: LeadWithEmailType,
    journeyVariant: (typeof EmailJourneyVariant)[keyof typeof EmailJourneyVariant],
    stage: (typeof EmailCampaignStage)[keyof typeof EmailCampaignStage],
    context: {
      locale: CountryLanguage;
      companyName: string;
      companyEmail: string;
      campaignId: string;
      unsubscribeUrl: string;
      trackingUrl: string;
      baseUrl: string;
    },
    logger: EndpointLogger,
  ): Promise<EmailTemplateResult | null> {
    try {
      logger.info("email.render.start", {
        leadId: lead.id,
        journeyVariant,
        stage,
        locale: context.locale,
      });

      // Ensure lead has an email address for email operations
      if (!lead.email) {
        logger.error("email.render.no.email", {
          leadId: lead.id,
          journeyVariant,
          stage,
        });
        return null;
      }

      // Create a lead with guaranteed email for template data
      const leadWithEmail: EmailTemplateData["lead"] = {
        ...lead,
        email: lead.email, // TypeScript now knows this is not null
      };

      // Get the template function for this journey and stage
      const templateFunction = this.getTemplateFunction(journeyVariant, stage);
      if (!templateFunction) {
        logger.error("email.render.template.not.found", {
          journeyVariant,
          stage,
        });
        return null;
      }

      // Prepare template data
      const templateData: EmailTemplateData = {
        lead: leadWithEmail,
        unsubscribeUrl: context.unsubscribeUrl,
        trackingUrl: context.trackingUrl,
        companyName: context.companyName,
        companyEmail: context.companyEmail,
        campaign: {
          id: context.campaignId,
          stage,
          journeyVariant,
        },
      };

      // Create tracking context for this email
      const tracking = createTrackingContext(
        context.locale,
        lead.id,
        lead.convertedUserId || undefined,
        context.campaignId,
        context.baseUrl,
      );

      // Ensure we have a valid tracking context
      if (!tracking) {
        logger.error("email.render.tracking.context.failed", {
          leadId: lead.id,
          locale: context.locale,
        });
        return null;
      }

      // Render the email
      const result = await templateFunction({
        data: templateData,
        locale: context.locale,
        tracking,
      });

      // Email template rendered with built-in tracking components
      // No HTML manipulation needed - tracking is built into React components
      return result;
    } catch (error) {
      logger.error("email.render.error", parseError(error), {
        leadId: lead.id,
        journeyVariant,
        stage,
      });
      return null;
    }
  }

  /**
   * Get template function for a specific journey and stage
   */
  private getTemplateFunction(
    journeyVariant: (typeof EmailJourneyVariant)[keyof typeof EmailJourneyVariant],
    stage: (typeof EmailCampaignStage)[keyof typeof EmailCampaignStage],
  ): EmailTemplateFunction | null {
    const journeyTemplates = JOURNEY_TEMPLATES[journeyVariant];
    if (!journeyTemplates) {
      return null;
    }

    const templateFunction = journeyTemplates[stage];
    if (!templateFunction) {
      return null;
    }

    return templateFunction;
  }

  /**
   * Get available stages for a journey variant
   */
  getAvailableStages(
    journeyVariant: (typeof EmailJourneyVariant)[keyof typeof EmailJourneyVariant],
  ): Array<(typeof EmailCampaignStage)[keyof typeof EmailCampaignStage]> {
    const journeyTemplates = JOURNEY_TEMPLATES[journeyVariant];
    if (!journeyTemplates) {
      return [];
    }

    return Object.keys(journeyTemplates).flatMap((key) =>
      Object.values(EmailCampaignStage).filter((stage) => stage === key),
    );
  }

  /**
   * Check if a template exists for a journey and stage
   */
  hasTemplate(
    journeyVariant: (typeof EmailJourneyVariant)[keyof typeof EmailJourneyVariant],
    stage: (typeof EmailCampaignStage)[keyof typeof EmailCampaignStage],
  ): boolean {
    return this.getTemplateFunction(journeyVariant, stage) !== null;
  }

  /**
   * Get all available journey variants (hardcoded in JOURNEY_TEMPLATES)
   */
  getAvailableJourneys(): Array<
    (typeof EmailJourneyVariant)[keyof typeof EmailJourneyVariant]
  > {
    return Object.keys(JOURNEY_TEMPLATES).flatMap((key) =>
      Object.values(EmailJourneyVariant).filter((variant) => variant === key),
    );
  }

  /**
   * Get active journey variants, respecting DB-managed activation state.
   *
   * Rules:
   *  - If a variant is registered in DB and active → included
   *  - If a variant is registered in DB and inactive → excluded
   *  - If a variant is not registered in DB (unmanaged) → included (default-on)
   *
   * @param allDbKeys   All variant keys present in email_journey_variants table
   * @param activeDbKeys Subset of allDbKeys where active = true
   */
  getActiveJourneys(
    allDbKeys: string[],
    activeDbKeys: string[],
  ): Array<(typeof EmailJourneyVariant)[keyof typeof EmailJourneyVariant]> {
    const all = this.getAvailableJourneys();
    const allDbSet = new Set(allDbKeys);
    const activeDbSet = new Set(activeDbKeys);
    return all.filter(
      (v) =>
        !allDbSet.has(v) || // unmanaged → include
        activeDbSet.has(v), // managed and active → include
    );
  }

  /**
   * Get journey information
   */
  getJourneyInfo(
    journeyVariant: (typeof EmailJourneyVariant)[keyof typeof EmailJourneyVariant],
    locale: CountryLanguage,
  ): {
    name: string;
    description: string;
    availableStages: Array<
      (typeof EmailCampaignStage)[keyof typeof EmailCampaignStage]
    >;
  } {
    const { t } = scopedTranslation.scopedT(locale);
    const journeyInfo: Partial<
      Record<
        (typeof EmailJourneyVariant)[keyof typeof EmailJourneyVariant],
        { name: string; description: string }
      >
    > = {
      [EmailJourneyVariant.UNCENSORED_CONVERT]: {
        name: t("emailJourneys.components.journeyInfo.uncensoredConvert.name"),
        description: t(
          "emailJourneys.components.journeyInfo.uncensoredConvert.description",
        ),
      },
      [EmailJourneyVariant.SIDE_HUSTLE]: {
        name: t("emailJourneys.components.journeyInfo.sideHustle.name"),
        description: t(
          "emailJourneys.components.journeyInfo.sideHustle.description",
        ),
      },
      [EmailJourneyVariant.QUIET_RECOMMENDATION]: {
        name: t(
          "emailJourneys.components.journeyInfo.quietRecommendation.name",
        ),
        description: t(
          "emailJourneys.components.journeyInfo.quietRecommendation.description",
        ),
      },
      [EmailJourneyVariant.SIGNUP_NURTURE]: {
        name: t("emailJourneys.components.journeyInfo.signupNurture.name"),
        description: t(
          "emailJourneys.components.journeyInfo.signupNurture.description",
        ),
      },
      [EmailJourneyVariant.RETENTION]: {
        name: t("emailJourneys.components.journeyInfo.retention.name"),
        description: t(
          "emailJourneys.components.journeyInfo.retention.description",
        ),
      },
      [EmailJourneyVariant.WINBACK]: {
        name: t("emailJourneys.components.journeyInfo.winback.name"),
        description: t(
          "emailJourneys.components.journeyInfo.winback.description",
        ),
      },
      [EmailJourneyVariant.NEWSLETTER_MAY_2026]: {
        name: t("emailJourneys.components.journeyInfo.newsletterMay2026.name"),
        description: t(
          "emailJourneys.components.journeyInfo.newsletterMay2026.description",
        ),
      },
    };

    const info = journeyInfo[journeyVariant] ?? {
      name: journeyVariant,
      description: "",
    };

    return {
      ...info,
      availableStages: this.getAvailableStages(journeyVariant),
    };
  }

  /**
   * Generate preview of email template
   */
  async generatePreview(
    journeyVariant: (typeof EmailJourneyVariant)[keyof typeof EmailJourneyVariant],
    stage: (typeof EmailCampaignStage)[keyof typeof EmailCampaignStage],
    context: {
      locale: CountryLanguage;
      companyName: string;
      companyEmail: string;
    },
  ): Promise<EmailTemplateResult | null> {
    const { country, language } = getLanguageAndCountryFromLocale(
      context.locale,
    );
    const { t } = scopedTranslation.scopedT(context.locale);

    // Create mock lead data for preview
    const mockLead: LeadWithEmailType = {
      id: t("emailJourneys.components.defaults.previewLeadId"),
      email: t("emailJourneys.components.defaults.previewEmail"),
      businessName: t("emailJourneys.components.defaults.previewBusinessName"),
      contactName: t("emailJourneys.components.defaults.previewContactName"),
      phone: t("emailJourneys.components.defaults.previewPhone"),
      website: coreEnv.NEXT_PUBLIC_APP_URL,
      country: country,
      language: language,
      status: LeadStatus.NEW,
      source: LeadSource.WEBSITE, // Default source for preview
      isBot: false,
      notes: "",
      convertedUserId: null,
      convertedAt: null,
      signedUpAt: null,
      subscriptionConfirmedAt: null,
      currentCampaignStage: EmailCampaignStage.INITIAL,
      emailsSent: 0,
      lastEmailSentAt: null,
      unsubscribedAt: null,
      emailsOpened: 0,
      emailsClicked: 0,
      lastEngagementAt: null,
      metadata: {},
      createdAt: new Date(),
      updatedAt: new Date(),
      linkedLeadsCount: 0,
      hasLinkedUser: false,
      referralCode: null,
    };

    // Check cache first
    const cachedResult = previewCache.get({
      journeyVariant,
      stage,
      locale: context.locale,
    });
    if (cachedResult) {
      return cachedResult;
    }

    const result = await this.renderEmail(
      mockLead,
      journeyVariant,
      stage,
      {
        ...context,
        campaignId: t("emailJourneys.components.defaults.previewCampaignId"),
        unsubscribeUrl: `${coreEnv.NEXT_PUBLIC_APP_URL}/unsubscribe?preview=true`,
        trackingUrl: `${coreEnv.NEXT_PUBLIC_APP_URL}/track?preview=true`,
        baseUrl: coreEnv.NEXT_PUBLIC_APP_URL,
      },
      createNoOpLogger(),
    );

    // Cache the result
    if (result) {
      previewCache.set(
        {
          journeyVariant,
          stage,
          locale: context.locale,
        },
        result,
      );
    }

    return result;
  }

  /**
   * Clear the email preview cache
   * Useful for development or when email templates are updated
   */
  clearPreviewCache(): void {
    previewCache.clear();
  }

  /**
   * Get cache statistics
   */
  getCacheStats(): {
    size: number;
    ttl: number;
  } {
    return previewCache.getStats();
  }
}

/**
 * Default Email Renderer Service Instance
 */
export const emailRendererService = new EmailRendererService();
