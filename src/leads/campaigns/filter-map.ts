/**
 * Maps the journey-variant / stage filter enums (with ALL) to stored values.
 * Shared by campaign-stats and campaign-queue so drill-downs match exactly.
 */

import {
  EmailCampaignStage,
  EmailCampaignStageFilter,
  EmailJourneyVariant,
  EmailJourneyVariantFilter,
} from "next-vibe/identity/lead/enum";

const JOURNEY_VARIANT_FROM_FILTER: Record<
  (typeof EmailJourneyVariantFilter)[keyof typeof EmailJourneyVariantFilter],
  (typeof EmailJourneyVariant)[keyof typeof EmailJourneyVariant] | null
> = {
  [EmailJourneyVariantFilter.UNCENSORED_CONVERT]:
    EmailJourneyVariant.UNCENSORED_CONVERT,
  [EmailJourneyVariantFilter.SIDE_HUSTLE]: EmailJourneyVariant.SIDE_HUSTLE,
  [EmailJourneyVariantFilter.QUIET_RECOMMENDATION]:
    EmailJourneyVariant.QUIET_RECOMMENDATION,
  [EmailJourneyVariantFilter.SIGNUP_NURTURE]:
    EmailJourneyVariant.SIGNUP_NURTURE,
  [EmailJourneyVariantFilter.RETENTION]: EmailJourneyVariant.RETENTION,
  [EmailJourneyVariantFilter.WINBACK]: EmailJourneyVariant.WINBACK,
  [EmailJourneyVariantFilter.NEWSLETTER_MAY_2026]:
    EmailJourneyVariant.NEWSLETTER_MAY_2026,
  [EmailJourneyVariantFilter.NEWSLETTER_NOV_2026]:
    EmailJourneyVariant.NEWSLETTER_NOV_2026,
  [EmailJourneyVariantFilter.ALL]: null,
};

export function journeyVariantFromFilter(
  value:
    | (typeof EmailJourneyVariantFilter)[keyof typeof EmailJourneyVariantFilter]
    | undefined,
): (typeof EmailJourneyVariant)[keyof typeof EmailJourneyVariant] | null {
  return value ? JOURNEY_VARIANT_FROM_FILTER[value] : null;
}

const STAGE_FROM_FILTER: Record<
  (typeof EmailCampaignStageFilter)[keyof typeof EmailCampaignStageFilter],
  (typeof EmailCampaignStage)[keyof typeof EmailCampaignStage] | null
> = {
  [EmailCampaignStageFilter.NOT_STARTED]: EmailCampaignStage.NOT_STARTED,
  [EmailCampaignStageFilter.INITIAL]: EmailCampaignStage.INITIAL,
  [EmailCampaignStageFilter.FOLLOWUP_1]: EmailCampaignStage.FOLLOWUP_1,
  [EmailCampaignStageFilter.FOLLOWUP_2]: EmailCampaignStage.FOLLOWUP_2,
  [EmailCampaignStageFilter.FOLLOWUP_3]: EmailCampaignStage.FOLLOWUP_3,
  [EmailCampaignStageFilter.NURTURE]: EmailCampaignStage.NURTURE,
  [EmailCampaignStageFilter.REACTIVATION]: EmailCampaignStage.REACTIVATION,
  [EmailCampaignStageFilter.ALL]: null,
};

export function stageFromFilter(
  value:
    | (typeof EmailCampaignStageFilter)[keyof typeof EmailCampaignStageFilter]
    | undefined,
): (typeof EmailCampaignStage)[keyof typeof EmailCampaignStage] | null {
  return value ? STAGE_FROM_FILTER[value] : null;
}
