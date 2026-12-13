import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { FETCH_URL_ALIAS } from "next-vibe/agent/fetch-url-content/constants";
import { BRAVE_SEARCH_ALIAS } from "next-vibe/agent/web-search/brave/constants";
import { WEB_SEARCH_ALIAS } from "next-vibe/agent/web-search/constants";
import {
  SearchProviderDB,
  type SearchProviderValue,
} from "next-vibe/agent/web-search/enum";
import { KAGI_ALIAS } from "next-vibe/agent/web-search/kagi/constants";
import { MOJEEK_SEARCH_ALIAS } from "next-vibe/agent/web-search/mojeek/constants";
import {
  resolveSearchProvider,
  SEARCH_PROVIDER_REGISTRY,
} from "next-vibe/agent/web-search/provider";
import { YEP_SEARCH_ALIAS } from "next-vibe/agent/web-search/yep/constants";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import {
  CREDIT_VALUE_USD,
  STANDARD_MARKUP_PERCENTAGE,
} from "@/products/constants";
import { FEATURE_COSTS } from "@/products/repository-client";

import { creditTransactions, type UsageUpstreamCost } from "./db";
import {
  TOOL_COST_PROVIDERS,
  type ToolChargeAttribution,
} from "./tool-cost-providers";

const FIXED_TOOL_SERVICES = new Map<string, ToolChargeAttribution>([
  [FETCH_URL_ALIAS, TOOL_COST_PROVIDERS.SCRAPPEY],
  [BRAVE_SEARCH_ALIAS, TOOL_COST_PROVIDERS.BRAVE],
  [MOJEEK_SEARCH_ALIAS, TOOL_COST_PROVIDERS.MOJEEK],
  [YEP_SEARCH_ALIAS, TOOL_COST_PROVIDERS.YEP],
  [KAGI_ALIAS, TOOL_COST_PROVIDERS.KAGI],
]);

export const toolChargeRequestSchema = z.object({
  provider: z.enum(SearchProviderDB).optional(),
});

export function resolveToolChargeAttribution(
  feature: string,
  requestData: z.output<typeof toolChargeRequestSchema> | undefined,
): ToolChargeAttribution | undefined {
  if (feature === WEB_SEARCH_ALIAS) {
    return requestData?.provider
      ? resolveSearchProvider(requestData.provider)?.creditAttribution
      : undefined;
  }
  return FIXED_TOOL_SERVICES.get(feature);
}

export function resolveSearchProviderAttribution(
  provider: SearchProviderValue,
): ToolChargeAttribution | undefined {
  return SEARCH_PROVIDER_REGISTRY[provider]?.creditAttribution;
}

/**
 * Listed provider cost USD behind a billed external tool charge.
 * Every billable tool price in FEATURE_COSTS is raw provider USD x (1 + markup).
 */
export function resolveToolChargeCost(
  attribution: ToolChargeAttribution | undefined,
  billedCredits: number,
): UsageUpstreamCost | undefined {
  if (!attribution || !(billedCredits > 0)) {
    return undefined;
  }
  return {
    upstreamCostUsd: 0,
    fallbackCostUsd:
      (billedCredits / (1 + STANDARD_MARKUP_PERCENTAGE)) * CREDIT_VALUE_USD,
    upstreamProvider: null,
    billingBasis: "token_price",
  };
}

/**
 * Provider USD cost for the pre-charged unified web-search row after knowing
 * which search engine served it. Capped at the pre-charged credits so a pricier
 * engine (Kagi) records its top-up delta separately in settleCharge without
 * double-counting, while a cheaper failover engine (Mojeek/Yep) records its
 * real lower tariff.
 */
export function resolveSearchReattributionCostUsd(
  provider: SearchProviderValue,
): number | undefined {
  const config = SEARCH_PROVIDER_REGISTRY[provider];
  if (!config) {
    return undefined;
  }
  const coveredCredits = Math.min(
    config.creditCost,
    FEATURE_COSTS.BRAVE_SEARCH,
  );
  if (!(coveredCredits > 0)) {
    return undefined;
  }
  return (coveredCredits / (1 + STANDARD_MARKUP_PERCENTAGE)) * CREDIT_VALUE_USD;
}

/**
 * The unified web search charges before it knows which provider answers (AUTO
 * fails over Brave, Mojeek, Yep, Kagi; a saved preference is not in the
 * request). After the handler succeeds, stamp the debit rows with the provider
 * that actually served the result and its listed provider cost (prorated across
 * split packs) so the ledger and finance spend follow it.
 */
export async function reattributeSearchCharge(input: {
  messageId: string;
  usedProvider: SearchProviderValue;
}): Promise<void> {
  const served = resolveSearchProviderAttribution(input.usedProvider);
  if (!served) {
    return;
  }
  const fallbackCostUsd = resolveSearchReattributionCostUsd(input.usedProvider);
  if (fallbackCostUsd === undefined) {
    await db
      .update(creditTransactions)
      .set({
        modelId: served.modelId,
        metadata: sql`${creditTransactions.metadata} || ${JSON.stringify({ apiProvider: served.apiProvider })}::jsonb`,
      })
      .where(
        and(
          eq(creditTransactions.messageId, input.messageId),
          eq(creditTransactions.feature, WEB_SEARCH_ALIAS),
        ),
      );
    return;
  }
  const rows = await db
    .select({
      id: creditTransactions.id,
      amount: creditTransactions.amount,
    })
    .from(creditTransactions)
    .where(
      and(
        eq(creditTransactions.messageId, input.messageId),
        eq(creditTransactions.feature, WEB_SEARCH_ALIAS),
      ),
    );
  const totalCollected = rows.reduce(
    (sum, row) => sum + Math.max(0, -row.amount),
    0,
  );
  if (!(totalCollected > 0)) {
    return;
  }
  const share = sql`(-${creditTransactions.amount} / ${totalCollected}::numeric)`;
  await db
    .update(creditTransactions)
    .set({
      modelId: served.modelId,
      metadata: sql`${creditTransactions.metadata} || jsonb_build_object(
        'apiProvider', ${served.apiProvider}::text,
        'upstreamCostUsd', 0,
        'fallbackCostUsd', ${fallbackCostUsd}::numeric * ${share},
        'upstreamProvider', null,
        'billingBasis', 'token_price'
      )`,
    })
    .where(
      and(
        eq(creditTransactions.messageId, input.messageId),
        eq(creditTransactions.feature, WEB_SEARCH_ALIAS),
      ),
    );
}

const searchServedSchema = z.object({
  usedProvider: z.enum(SearchProviderDB),
});

/** Handler hook: re-stamp a unified web search debit with the serving provider. */
export async function reattributeSearchChargeFromResponse(
  feature: string,
  messageId: string,
  responseData: Parameters<typeof searchServedSchema.safeParse>[0],
  logger: EndpointLogger,
): Promise<void> {
  if (feature !== WEB_SEARCH_ALIAS) {
    return;
  }
  const served = searchServedSchema.safeParse(responseData);
  if (!served.success) {
    return;
  }
  try {
    await reattributeSearchCharge({
      messageId,
      usedProvider: served.data.usedProvider,
    });
  } catch (error) {
    logger.error("Failed to re-attribute web search charge", {
      messageId,
      usedProvider: served.data.usedProvider,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
