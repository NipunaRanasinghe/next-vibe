import {
  chargeForRouteCredits,
  type ModelOptionImageBased,
} from "../models/models";

/**
 * Calculate image generation credit cost with option-aware pricing.
 * Uses pricingBySize/pricingByQuality overrides when available,
 * falls back to base creditCostPerImage.
 */
export function priceImageGeneration(
  model: ModelOptionImageBased,
  size: string,
  quality: string,
  hasReference = false,
): { creditCost: number; catalogProviderCredits: number } {
  const imageCredits =
    model.pricingByQuality?.[quality] ??
    model.pricingBySize?.[size] ??
    model.creditCostPerImage;

  const catalogProviderCredits =
    imageCredits +
    (hasReference ? (model.creditCostPerReferenceImage ?? 0) : 0);
  return {
    creditCost: chargeForRouteCredits(model, catalogProviderCredits),
    catalogProviderCredits,
  };
}
