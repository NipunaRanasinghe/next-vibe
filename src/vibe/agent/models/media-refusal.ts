import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { toIntlLocale } from "next-vibe/core/i18n/core/language-utils";

import {
  CREDIT_VALUE_USD,
  PAID_NET_CASH_PER_CREDIT_USD,
} from "@/products/constants";

import { ApiProvider, getProviderFundingFactor } from "./models";

export const MEDIA_PROVIDER_REFUSAL_REASON =
  "provider refusal, billed by provider";

export interface MediaRefusalQuote {
  provider: string;
  credits: number;
}

/** Providers with evidence of a charge for moderation refusals on these routes. */
export function mediaRefusalProvider(route: {
  apiProvider?: ApiProvider;
  providerModel?: string;
}): string | undefined {
  if (
    route.apiProvider === ApiProvider.OPENROUTER &&
    route.providerModel?.startsWith("x-ai/grok-imagine-video")
  ) {
    return "xAI";
  }
  if (
    route.apiProvider === ApiProvider.VENICE_AI &&
    (route.providerModel === "qwen-edit-uncensored" ||
      route.providerModel === "firered-image-edit")
  ) {
    return "Venice";
  }
  return undefined;
}

/** Recover the funded provider charge in paid credits at the net cash rate. */
export function mediaRefusalCredits(
  upstreamCostUsd: number,
  apiProvider?: ApiProvider,
): number {
  if (!Number.isFinite(upstreamCostUsd) || upstreamCostUsd <= 0) {
    return 0;
  }
  const cost = upstreamCostUsd * getProviderFundingFactor(apiProvider);
  return Math.ceil((cost / PAID_NET_CASH_PER_CREDIT_USD) * 100 - 1e-9) / 100;
}

/** Before submit, use the provider tariff for the chosen or default settings. */
export function mediaRefusalQuote(
  route: Parameters<typeof mediaRefusalProvider>[0] & {
    creditCostPerImage?: number;
    creditCostPerSecond?: number;
    defaultDurationSeconds?: number;
  },
  catalogProviderCredits?: number,
): MediaRefusalQuote | undefined {
  const provider = mediaRefusalProvider(route);
  const providerCredits =
    catalogProviderCredits ??
    route.creditCostPerImage ??
    (route.creditCostPerSecond ?? 0) * (route.defaultDurationSeconds ?? 0);
  const credits = mediaRefusalCredits(
    providerCredits * CREDIT_VALUE_USD,
    route.apiProvider,
  );
  return provider && credits > 0 ? { provider, credits } : undefined;
}

export function formatMediaRefusalCredits(
  credits: number,
  locale: CountryLanguage,
): string {
  return credits.toLocaleString(toIntlLocale(locale), {
    maximumFractionDigits: 2,
  });
}
