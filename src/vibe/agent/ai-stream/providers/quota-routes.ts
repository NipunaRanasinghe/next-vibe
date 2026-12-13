/**
 * Plan quota of flat-rate providers whose catalog routes are `quotaFirst`.
 *
 * Gab Plus (2026-12): 2,000 credits per calendar month that expire unused
 * (about 98% did in November), plus a small purchased balance that persists.
 * While the month's remaining credits are above the reserve, Gab serves the
 * frontier models it carries first (models.ts getChatModelForUser); the
 * reserve keeps Gab AI Arya, which only Gab serves, answering to the end of
 * the month. Below it the route ranks by price again and stays the failover
 * of the NanoGPT route it is priced as.
 *
 * Turn setup never waits on the provider: it reads the last reading held
 * here and, when that is older than QUOTA_REFRESH_MS, starts a refresh in
 * the background for the turns after it. No reading, or one older than
 * QUOTA_READING_MAX_AGE_MS (failed refreshes), counts as closed: the turn
 * takes the priced route. Process-local like the route stall breaker: each
 * HA node reads the shared plan balance itself.
 */

import "server-only";

import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { agentEnv } from "../../env";
import { ApiProvider } from "../../models/models";

/** Monthly plan credits each provider keeps back from quota-first routing. */
export const QUOTA_ROUTE_RESERVE_CREDITS: Readonly<
  Partial<Record<ApiProvider, number>>
> = {
  // Gab AI Arya costs ~5 credits a turn on Gab; 150 keeps ~30 turns.
  [ApiProvider.GAB_AI]: 150,
};

/** A reading older than this starts a background refresh. */
export const QUOTA_REFRESH_MS = 2 * 60_000;
/** A reading older than this no longer opens the route. */
export const QUOTA_READING_MAX_AGE_MS = 15 * 60_000;

interface QuotaReading {
  /** Plan credits left this period (purchased credits not counted). */
  readonly remaining: number;
  readonly readAt: number;
}

interface QuotaState {
  readonly readings: Map<string, QuotaReading>;
  readonly refreshing: Map<string, number>;
}

declare global {
  // eslint-disable-next-line no-var
  var __vibeQuotaRoutes: QuotaState | undefined;
}

const state: QuotaState = (globalThis.__vibeQuotaRoutes ??= {
  readings: new Map<string, QuotaReading>(),
  refreshing: new Map<string, number>(),
});

/** Store a plan reading (refresh result, tests). */
export function recordQuotaReading(
  apiProvider: ApiProvider,
  remaining: number,
  now: number = Date.now(),
): void {
  state.readings.set(apiProvider, { remaining, readAt: now });
}

/** The last reading of a provider's plan, if any. */
export function quotaReading(
  apiProvider: ApiProvider,
): QuotaReading | undefined {
  return state.readings.get(apiProvider);
}

/**
 * True while the provider's last fresh plan reading is above its reserve.
 * Pure on the stored reading: never fetches.
 */
export function isProviderQuotaOpen(
  apiProvider: ApiProvider,
  now: number = Date.now(),
): boolean {
  const reserve = QUOTA_ROUTE_RESERVE_CREDITS[apiProvider];
  const reading = state.readings.get(apiProvider);
  return (
    reserve !== undefined &&
    reading !== undefined &&
    now - reading.readAt < QUOTA_READING_MAX_AGE_MS &&
    reading.remaining > reserve
  );
}

/**
 * Turn setup's quota check for one route option: the stored answer now, and
 * a background refresh when the reading is stale.
 */
export function isQuotaRouteOpen(
  option: { readonly apiProvider: ApiProvider },
  logger: EndpointLogger,
  now: number = Date.now(),
): boolean {
  const apiProvider = option.apiProvider;
  if (QUOTA_ROUTE_RESERVE_CREDITS[apiProvider] === undefined) {
    return false;
  }
  const reading = state.readings.get(apiProvider);
  const refreshStartedAt = state.refreshing.get(apiProvider);
  if (
    (reading === undefined || now - reading.readAt >= QUOTA_REFRESH_MS) &&
    // A refresh that never answered does not block the next one forever.
    (refreshStartedAt === undefined ||
      now - refreshStartedAt >= QUOTA_REFRESH_MS)
  ) {
    state.refreshing.set(apiProvider, now);
    void refreshQuota(apiProvider, logger).finally(() => {
      if (state.refreshing.get(apiProvider) === now) {
        state.refreshing.delete(apiProvider);
      }
    });
  }
  return isProviderQuotaOpen(apiProvider, now);
}

const gabCreditsSchema = z.object({
  monthly_allotment: z.object({
    total: z.number(),
    used: z.number(),
    remaining: z.number().optional(),
  }),
});

async function refreshQuota(
  apiProvider: ApiProvider,
  logger: EndpointLogger,
): Promise<void> {
  if (apiProvider !== ApiProvider.GAB_AI || !agentEnv.GAB_AI_API_KEY) {
    return;
  }
  try {
    // oxlint-disable-next-line restricted/no-raw-fetch -- external API
    const response = await fetch("https://gab.ai/v1/credits", {
      headers: {
        // eslint-disable-next-line i18next/no-literal-string
        Authorization: `Bearer ${agentEnv.GAB_AI_API_KEY}`,
      },
    });
    const body = await response.text();
    if (!response.ok) {
      logger.warn("[Quota routes] Gab credits request failed", {
        status: response.status,
        body: body.slice(0, 300),
      });
      return;
    }
    const parsed = gabCreditsSchema.safeParse(JSON.parse(body));
    if (!parsed.success) {
      logger.warn("[Quota routes] Gab credits answer has an unexpected shape", {
        body: body.slice(0, 300),
      });
      return;
    }
    const { total, used, remaining } = parsed.data.monthly_allotment;
    recordQuotaReading(apiProvider, remaining ?? Math.max(0, total - used));
  } catch (error) {
    logger.warn("[Quota routes] Gab credits request failed", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/** Test helper: forget every reading. */
export function clearQuotaReadings(): void {
  state.readings.clear();
  state.refreshing.clear();
}
