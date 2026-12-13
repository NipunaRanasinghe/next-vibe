/**
 * OpenRouter video generation price fetcher.
 *
 * Uses the structured /api/v1/videos/models endpoint (requires auth) which returns:
 *   - supported_resolutions, supported_aspect_ratios, supported_durations, supported_sizes
 *   - pricing_skus with real per-second USD pricing
 *
 * pricing_skus formats:
 *   duration_seconds → flat $/s (also creditCostPerSecond base)
 *   duration_seconds_720p / duration_seconds_1080p → per-resolution $/s
 *   duration_seconds_with_audio / _without_audio → with/without audio variants
 *   cents_per_video_output_second_480p/720p → in cents (÷100 = $/s)
 *   video_tokens → per-token pricing, converted to $/s per resolution (24fps, w*h*fps/1024 tokens/s)
 *   text_to_video_duration_seconds_720p etc → use 720p T2V as base
 *
 * Picks the most representative $/s for creditCostPerSecond and emits pricingByResolution
 * where multiple resolutions exist with different prices.
 */

import "server-only";

import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { agentEnv } from "../../../env";
import { videoGenModelDefinitions } from "../../../video-generation/models";
import { ApiProvider } from "../../models";
import type { ProviderPriceResult, SettingsUpdate } from "./base";
import { PriceFetcher } from "./base";

interface ORVideoModel {
  id: string;
  supported_resolutions: string[] | null;
  supported_aspect_ratios: string[] | null;
  supported_durations: number[] | null;
  supported_frame_images: string[] | null;
  supported_sizes: string[] | null;
  generate_audio: boolean | null;
  pricing_skus: Record<string, string> | null;
  allowed_passthrough_parameters: string[] | null;
}

interface ORVideoModelsResponse {
  data: ORVideoModel[];
}

const orVideoModelsResponseSchema: z.ZodType<ORVideoModelsResponse> = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      supported_resolutions: z.array(z.string()).nullable(),
      supported_aspect_ratios: z.array(z.string()).nullable(),
      supported_durations: z.array(z.number()).nullable(),
      supported_frame_images: z.array(z.string()).nullable(),
      supported_sizes: z.array(z.string()).nullable(),
      generate_audio: z.boolean().nullable(),
      pricing_skus: z.record(z.string(), z.string()).nullable(),
      allowed_passthrough_parameters: z.array(z.string()).nullable(),
    }),
  ),
});

/**
 * Extract a representative $/s price and per-resolution pricing map from pricing_skus.
 * Returns { baseUsdPerSecond, byResolution } where byResolution may be empty.
 */
const VIDEO_TOKEN_FPS = 24;
/** Canonical 16:9 pixel counts per resolution label (lowercase). */
const VIDEO_TOKEN_PIXELS: Record<string, number> = {
  "480p": 854 * 480,
  "720p": 1280 * 720,
  "1080p": 1920 * 1080,
  "4k": 3840 * 2160,
};

interface ParsedSkus {
  baseUsdPerSecond: number | null;
  byResolution: Record<string, number>;
}

/**
 * Parse pricing_skus, then align the per-resolution keys with the model's
 * `supported_resolutions` spelling ("4k" SKU → "4K"): billing looks prices up
 * by the requested resolution string, so a key in another case silently
 * falls back to the base rate. Keys for resolutions the model does not offer
 * are dropped; offered resolutions without their own SKU get the base rate.
 *
 * `withAudio`: the route always sends generate_audio=true, so the with-audio
 * SKU is what OpenRouter bills (even when a flat duration_seconds SKU exists).
 */
export function parsePricingSkus(
  skus: Record<string, string>,
  supportedResolutions: string[],
  withAudio: boolean,
): ParsedSkus {
  const raw = parseRawPricingSkus(skus, supportedResolutions, withAudio);
  const entries = Object.entries(raw.byResolution);
  if (entries.length === 0 || supportedResolutions.length === 0) {
    return raw;
  }
  const byResolution: Record<string, number> = {};
  for (const [key, usd] of entries) {
    const canonical = supportedResolutions.find(
      (res) => res.toLowerCase() === key.toLowerCase(),
    );
    if (canonical !== undefined) {
      byResolution[canonical] = usd;
    }
  }
  if (raw.baseUsdPerSecond !== null) {
    for (const res of supportedResolutions) {
      byResolution[res] ??= raw.baseUsdPerSecond;
    }
  }
  return { baseUsdPerSecond: raw.baseUsdPerSecond, byResolution };
}

function parseRawPricingSkus(
  skus: Record<string, string>,
  supportedResolutions: string[],
  withAudio: boolean,
): ParsedSkus {
  const byResolution: Record<string, number> = {};

  // Flat duration_seconds → direct $/s (unless audio is requested and priced separately)
  if (
    skus.duration_seconds &&
    !(withAudio && skus.duration_seconds_with_audio)
  ) {
    const v = parseFloat(skus.duration_seconds);
    if (v > 0) {
      return { baseUsdPerSecond: v, byResolution };
    }
  }

  // duration_seconds_with_audio preferred over _without_audio (audio included)
  if (skus.duration_seconds_with_audio) {
    const v = parseFloat(skus.duration_seconds_with_audio);
    if (v > 0) {
      // Collect per-resolution variants
      for (const [k, val] of Object.entries(skus)) {
        const m = /duration_seconds_with_audio_(\w+)/.exec(k);
        if (m?.[1]) {
          byResolution[m[1]] = parseFloat(val);
        }
      }
      return { baseUsdPerSecond: v, byResolution };
    }
  }

  // duration_seconds_without_audio fallback
  if (skus.duration_seconds_without_audio) {
    const v = parseFloat(skus.duration_seconds_without_audio);
    if (v > 0) {
      for (const [k, val] of Object.entries(skus)) {
        const m = /duration_seconds_without_audio_(\w+)/.exec(k);
        if (m?.[1]) {
          byResolution[m[1]] = parseFloat(val);
        }
      }
      return { baseUsdPerSecond: v, byResolution };
    }
  }

  // duration_seconds_<resolution> — collect all, pick 720p or lowest as base
  const resSku: Record<string, number> = {};
  for (const [k, val] of Object.entries(skus)) {
    const m = /^duration_seconds_(\w+)$/.exec(k);
    if (m?.[1] && m[1] !== "with" && m[1] !== "without") {
      resSku[m[1]] = parseFloat(val);
    }
  }
  if (Object.keys(resSku).length > 0) {
    Object.assign(byResolution, resSku);
    const base =
      resSku["720p"] ??
      Object.values(resSku).toSorted((a, b) => a - b)[0] ??
      null;
    return { baseUsdPerSecond: base ?? null, byResolution };
  }

  // (text|image)_to_video_duration_seconds_<resolution>: one route serves
  // both modes, so bill the higher of the two per resolution (never under-bill
  // an image-to-video request). Base = 720p.
  const t2vSku: Record<string, number> = {};
  for (const [k, val] of Object.entries(skus)) {
    const m = /(?:text|image)_to_video_duration_seconds_(\w+)/.exec(k);
    if (m?.[1]) {
      t2vSku[m[1]] = Math.max(t2vSku[m[1]] ?? 0, parseFloat(val));
    }
  }
  if (Object.keys(t2vSku).length > 0) {
    Object.assign(byResolution, t2vSku);
    const base =
      t2vSku["720p"] ??
      Object.values(t2vSku).toSorted((a, b) => a - b)[0] ??
      null;
    return { baseUsdPerSecond: base ?? null, byResolution };
  }

  // cents_per_video_output_second_<resolution> / cents_per_second_output_<resolution>
  // → ÷100 for $/s (cents_per_second_video_continuation_* is a different mode).
  // Quality-split SKUs (FLUX 3.1 Video: cents_per_second_output_high_720p /
  // _low_720p) fold into their resolution at the higher rate: our requests
  // send no quality, so never bill below what the default may cost.
  const centsSku: Record<string, number> = {};
  for (const [k, val] of Object.entries(skus)) {
    const m =
      /^cents_per_video_output_second_(?:(?:low|high)_)?(\w+)$/.exec(k) ??
      /^cents_per_second_output_(?:(?:low|high)_)?(\w+)$/.exec(k);
    if (m?.[1]) {
      const usd = parseFloat(val) / 100;
      centsSku[m[1]] = Math.max(centsSku[m[1]] ?? 0, usd);
    }
  }
  if (Object.keys(centsSku).length > 0) {
    Object.assign(byResolution, centsSku);
    const base =
      centsSku["720p"] ??
      Object.values(centsSku).toSorted((a, b) => a - b)[0] ??
      null;
    return { baseUsdPerSecond: base ?? null, byResolution };
  }

  // Flat cents_per_second_output (no per-resolution split)
  if (skus.cents_per_second_output) {
    const v = parseFloat(skus.cents_per_second_output) / 100;
    if (v > 0) {
      return { baseUsdPerSecond: v, byResolution };
    }
  }

  // video_tokens pricing (BytePlus Seedance family) — convert $/token to $/s using
  // BytePlus' formula: tokens = width * height * fps(24) * seconds / 1024, at the
  // canonical 16:9 pixel size of each supported resolution. Per-resolution rate
  // key is video_tokens_<res> (lowercase), falling back to the flat video_tokens.
  const flatTokenRate = skus.video_tokens ? parseFloat(skus.video_tokens) : 0;
  if (flatTokenRate > 0 && supportedResolutions.length > 0) {
    const tokenByRes: Record<string, number> = {};
    for (const res of supportedResolutions) {
      const pixels = VIDEO_TOKEN_PIXELS[res.toLowerCase()];
      if (pixels === undefined) {
        continue;
      }
      const rateRaw = skus[`video_tokens_${res.toLowerCase()}`];
      const rate = rateRaw ? parseFloat(rateRaw) : flatTokenRate;
      if (rate > 0) {
        tokenByRes[res] = (pixels * VIDEO_TOKEN_FPS * rate) / 1024;
      }
    }
    if (Object.keys(tokenByRes).length > 0) {
      Object.assign(byResolution, tokenByRes);
      const base =
        tokenByRes["720p"] ??
        Object.values(tokenByRes).toSorted((a, b) => a - b)[0] ??
        null;
      return { baseUsdPerSecond: base, byResolution };
    }
  }

  return { baseUsdPerSecond: null, byResolution };
}

export class OpenRouterVideoPriceFetcher extends PriceFetcher {
  readonly providerName = "openrouter-video";

  async fetch(logger: EndpointLogger): Promise<ProviderPriceResult> {
    const updates: ProviderPriceResult["updates"] = [];
    const settingsUpdates: SettingsUpdate[] = [];
    const failures: ProviderPriceResult["failures"] = [];

    if (!agentEnv.OPENROUTER_API_KEY) {
      return {
        provider: this.providerName,
        modelsFound: 0,
        modelsUpdated: 0,
        updates,
        settingsUpdates,
        failures,
        error: "OPENROUTER_API_KEY not set — skipping OR video price fetch",
      };
    }

    let apiModels: ORVideoModel[];
    try {
      // oxlint-disable-next-line restricted/no-raw-fetch -- external OR pricing API
      const res = await fetch("https://openrouter.ai/api/v1/videos/models", {
        headers: {
          // eslint-disable-next-line i18next/no-literal-string
          Authorization: `Bearer ${agentEnv.OPENROUTER_API_KEY}`,
        },
      });
      if (!res.ok) {
        return {
          provider: this.providerName,
          modelsFound: 0,
          modelsUpdated: 0,
          updates,
          settingsUpdates,
          failures,
          error: `OR /api/v1/videos/models returned HTTP ${res.status}`,
        };
      }
      const parsed = orVideoModelsResponseSchema.safeParse(await res.json());
      apiModels = parsed.success ? parsed.data.data : [];
    } catch (err) {
      return {
        provider: this.providerName,
        modelsFound: 0,
        modelsUpdated: 0,
        updates,
        settingsUpdates,
        failures,
        error: `Failed to fetch OR video models: ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    // Build lookup map: providerModel → API data
    const apiMap = new Map<string, ORVideoModel>(
      apiModels.map((m) => [m.id, m]),
    );

    let modelsFound = 0;
    const source = "https://openrouter.ai/api/v1/videos/models";

    for (const def of Object.values(videoGenModelDefinitions)) {
      for (const providerConfig of def.providers) {
        if (providerConfig.apiProvider !== ApiProvider.OPENROUTER) {
          continue;
        }
        if (!("creditCostPerSecond" in providerConfig)) {
          continue;
        }

        const apiModel = apiMap.get(providerConfig.providerModel);
        if (!apiModel) {
          failures.push({
            modelId: providerConfig.id,
            provider: ApiProvider.OPENROUTER,
            reason: `providerModel "${providerConfig.providerModel}" not found in OR /api/v1/videos/models`,
          });
          continue;
        }

        modelsFound++;

        // --- Price ---
        if (apiModel.pricing_skus) {
          const { baseUsdPerSecond, byResolution } = parsePricingSkus(
            apiModel.pricing_skus,
            apiModel.supported_resolutions ?? [],
            apiModel.generate_audio === true,
          );

          if (baseUsdPerSecond !== null && baseUsdPerSecond > 0) {
            updates.push({
              modelId: providerConfig.id,
              name: def.name,
              provider: ApiProvider.OPENROUTER,
              field: "creditCostPerSecond",
              value: this.usdToCredits(baseUsdPerSecond),
              source,
              providerModel: providerConfig.providerModel,
            });
          } else {
            // No convertible price — the video-generation pool hides unpriced providers
            // (fail-closed), so this model is not sellable until a price exists
            logger.debug(
              `[OR video] ${providerConfig.providerModel}: no convertible $/s price — provider stays hidden`,
            );
          }

          if (Object.keys(byResolution).length > 1) {
            const creditsByRes: Record<string, number> = {};
            for (const [res, usd] of Object.entries(byResolution)) {
              creditsByRes[res] = this.usdToCredits(usd);
            }
            settingsUpdates.push({
              apiProvider: ApiProvider.OPENROUTER,
              providerModel: providerConfig.providerModel,
              field: "pricingByResolution",
              tsLiteral: JSON.stringify(creditsByRes),
              source,
            });
          }
        } else {
          failures.push({
            modelId: providerConfig.id,
            provider: ApiProvider.OPENROUTER,
            reason: `No pricing_skus for "${providerConfig.providerModel}"`,
          });
        }

        // --- Capabilities ---
        if (apiModel.supported_aspect_ratios?.length) {
          settingsUpdates.push({
            providerModel: providerConfig.providerModel,
            field: "supportedAspectRatios",
            tsLiteral: JSON.stringify(apiModel.supported_aspect_ratios),
            source,
          });
        }
        if (apiModel.supported_resolutions?.length) {
          settingsUpdates.push({
            providerModel: providerConfig.providerModel,
            field: "supportedResolutions",
            tsLiteral: JSON.stringify(apiModel.supported_resolutions),
            source,
          });
        }
        if (apiModel.supported_durations?.length) {
          const sorted = [...apiModel.supported_durations].toSorted(
            (a, b) => a - b,
          );
          settingsUpdates.push({
            providerModel: providerConfig.providerModel,
            field: "supportedDurations",
            tsLiteral: JSON.stringify(sorted.map(String)),
            source,
          });
          settingsUpdates.push({
            providerModel: providerConfig.providerModel,
            field: "minDurationSeconds",
            tsLiteral: String(sorted[0]),
            source,
          });
          settingsUpdates.push({
            providerModel: providerConfig.providerModel,
            field: "maxDurationSeconds",
            tsLiteral: String(sorted[sorted.length - 1]),
            source,
          });
        }
        if (apiModel.supported_frame_images?.length) {
          settingsUpdates.push({
            providerModel: providerConfig.providerModel,
            field: "supportedFrameImages",
            tsLiteral: JSON.stringify(apiModel.supported_frame_images),
            source,
          });
        }
        if (apiModel.generate_audio !== null) {
          settingsUpdates.push({
            providerModel: providerConfig.providerModel,
            field: "generateAudio",
            tsLiteral: String(apiModel.generate_audio),
            source,
          });
        }
        if (apiModel.supported_sizes?.length) {
          settingsUpdates.push({
            providerModel: providerConfig.providerModel,
            field: "supportedSizes",
            tsLiteral: JSON.stringify(apiModel.supported_sizes),
            source,
          });
        }
        if (apiModel.allowed_passthrough_parameters?.length) {
          settingsUpdates.push({
            providerModel: providerConfig.providerModel,
            field: "allowedPassthroughParameters",
            tsLiteral: JSON.stringify(apiModel.allowed_passthrough_parameters),
            source,
          });
        }
      }
    }

    return {
      provider: this.providerName,
      modelsFound,
      modelsUpdated: updates.length,
      updates,
      settingsUpdates,
      failures,
    };
  }
}
