import "server-only";

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { agentEnv } from "../../env";
import type { MediaProviderAttempt } from "../../shared/media-tool-timing";
import { pollDelay } from "../../shared/poll-delay";
import { normalizeProviderJobId } from "../../shared/provider-job-id";
import { scopedTranslation, type VideoGenerationT } from "../i18n";

/**
 * AI/ML API (aimlapi.com) video generation: async submit + status polling.
 *
 * POST /v2/video/generations       -> { id, status: "queued" }
 * GET  /v2/video/generations?generation_id=<id>
 *   -> { status: "queued" | "generating" } while running, then
 *      { status: "completed", video: { url } | [{ url }], meta.usage.usd_spent }
 *      or { status: "error", error: { name, message } }.
 *
 * `meta.usage.usd_spent` is the real charge (it matched the balance delta on
 * every trial job, scratchpad/providers/trials-1206), so it is handed to the
 * repository as the upstream cost. A failed job is not charged.
 *
 * BytePlus filters the OUTPUT of Seedance: "The request failed because the
 * output video may be related to copyright restrictions" is its refusal (not
 * charged, trial 2026-12-06). It is reported as a content policy rejection so
 * the shared classifier answers with the refusal message, never as an outage.
 *
 * Google Veo / Gemini Omni (docs-json per model): `aspect_ratio`, a first
 * frame in `image_url`, a last frame in `last_image_url` (data URIs accepted).
 * Veo spells resolutions "720P"/"1080P"/"4K", Omni "720p"/"4k". Omni also
 * takes guiding references in `image_urls`; Veo animates the first one.
 */

const AIMLAPI_VIDEO_URL = "https://api.aimlapi.com/v2/video/generations";

// Real interval always; pollDelay() collapses to 10ms on REPLAY.
// Trial 2026-12-06: median 155 s, 494 s under load for a 5 s 480p clip.
// 10 s x 90 = 15 min, the same dead-job ceiling as ModelsLab.
const POLL_INTERVAL_MS = 10_000;
const MAX_POLL_ATTEMPTS = 90;

const RUNNING_STATUSES: ReadonlySet<string> = new Set([
  "queued",
  "generating",
  "processing",
  "waiting",
  "active",
]);

const COPYRIGHT_REFUSAL = /copyright restriction/i;

interface AimlapiVideoBody {
  model: string;
  prompt: string;
  safety_identifier: string;
  duration: number;
  resolution?: string;
  generate_audio?: boolean;
  aspect_ratio?: string;
  image_url?: string;
  last_image_url?: string;
  image_urls?: string[];
}

/** A frame the caller attached; role undefined = guiding reference. */
interface AimlapiVideoFrame {
  url: string;
  role?: "first" | "last" | "reference";
}

const isGoogleVeo = (providerModel: string): boolean =>
  providerModel.startsWith("google/veo-");
const isGeminiOmni = (providerModel: string): boolean =>
  providerModel.startsWith("google/gemini-omni-");

/** The resolution spelling each model family expects (see header). */
export function aimlapiVideoResolution(
  providerModel: string,
  resolution: string,
): string {
  if (isGoogleVeo(providerModel)) {
    return resolution.toUpperCase();
  }
  if (isGeminiOmni(providerModel)) {
    return resolution.toLowerCase();
  }
  return resolution;
}

/** Aspect ratio + frame fields for the Google families; {} for the rest. */
export function aimlapiVideoMediaFields(
  providerModel: string,
  aspectRatio: string | undefined,
  frames: readonly AimlapiVideoFrame[] | undefined,
): Pick<
  AimlapiVideoBody,
  "aspect_ratio" | "image_url" | "last_image_url" | "image_urls"
> {
  const veo = isGoogleVeo(providerModel);
  const omni = isGeminiOmni(providerModel);
  if (!veo && !omni) {
    return {};
  }
  const first = frames?.find((frame) => frame.role === "first")?.url;
  const last = frames?.find((frame) => frame.role === "last")?.url;
  const references = (frames ?? [])
    .filter((frame) => frame.role !== "first" && frame.role !== "last")
    .map((frame) => frame.url);
  const fields: Pick<
    AimlapiVideoBody,
    "aspect_ratio" | "image_url" | "last_image_url" | "image_urls"
  > = {};
  if (aspectRatio) {
    fields.aspect_ratio = aspectRatio;
  }
  // Veo has no guiding references on this route: the first one is animated,
  // as on every other single-image route.
  const firstFrame = first ?? (veo ? references[0] : undefined);
  if (firstFrame) {
    fields.image_url = firstFrame;
  }
  if (last) {
    fields.last_image_url = last;
  }
  if (omni && references.length > 0) {
    fields.image_urls = references.slice(0, 6);
  }
  return fields;
}

interface AimlapiVideoFile {
  url?: string | null;
}

interface AimlapiVideoResponse {
  id?: string;
  status?: string;
  video?: AimlapiVideoFile | AimlapiVideoFile[] | null;
  error?: { name?: string; message?: string } | string | null;
  message?: string | string[];
  meta?: {
    usage?: { usd_spent?: number | null; credits_used?: number | null } | null;
  } | null;
}

/** The provider's own error text, in its words (stays English for the classifier). */
function aimlapiErrorText(
  body: AimlapiVideoResponse | null,
  rawText: string,
): string {
  if (body) {
    if (typeof body.error === "string" && body.error) {
      return body.error;
    }
    if (body.error && typeof body.error === "object" && body.error.message) {
      return body.error.message;
    }
    if (Array.isArray(body.message) && body.message.length > 0) {
      return body.message.join("; ");
    }
    if (typeof body.message === "string" && body.message) {
      return body.message;
    }
  }
  return rawText.slice(0, 300);
}

const aimlapiVideoFileSchema: z.ZodType<AimlapiVideoFile> = z.object({
  url: z.string().nullable().optional(),
});

const aimlapiVideoResponseSchema: z.ZodType<AimlapiVideoResponse> = z.object({
  id: z.string().optional(),
  status: z.string().optional(),
  video: z
    .union([aimlapiVideoFileSchema, z.array(aimlapiVideoFileSchema)])
    .nullable()
    .optional(),
  error: z
    .union([
      z.object({
        name: z.string().optional(),
        message: z.string().optional(),
      }),
      z.string(),
    ])
    .nullable()
    .optional(),
  message: z.union([z.string(), z.array(z.string())]).optional(),
  meta: z
    .object({
      usage: z
        .object({
          usd_spent: z.number().nullable().optional(),
          credits_used: z.number().nullable().optional(),
        })
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
});

function parseBody(text: string): AimlapiVideoResponse | null {
  try {
    const parsed = aimlapiVideoResponseSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** A provider-side failure, classified as refusal or provider error. */
function aimlapiFailure(
  detail: string,
  t: VideoGenerationT,
  status?: number,
): ResponseType<never> {
  const withStatus =
    status === undefined ? detail : `${detail} (HTTP ${String(status)})`;
  if (COPYRIGHT_REFUSAL.test(detail)) {
    return fail({
      message: t("post.errors.providerError", {
        // eslint-disable-next-line i18next/no-literal-string
        error: `content policy rejection: ${withStatus}`,
      }),
      errorType: ErrorResponseTypes.BAD_REQUEST,
    });
  }
  return fail({
    message: t("post.errors.providerError", { error: withStatus }),
    errorType:
      status !== undefined && status >= 400 && status < 500 && status !== 429
        ? ErrorResponseTypes.BAD_REQUEST
        : ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
  });
}

function videoUrlOf(body: AimlapiVideoResponse): string | undefined {
  const file = Array.isArray(body.video) ? body.video[0] : body.video;
  const url = file?.url;
  return typeof url === "string" && url.length > 0 ? url : undefined;
}

function usdSpentOf(body: AimlapiVideoResponse): number | undefined {
  const spent = body.meta?.usage?.usd_spent;
  return typeof spent === "number" && Number.isFinite(spent) && spent >= 0
    ? spent
    : undefined;
}

export async function generateVideoWithAimlapi(params: {
  providerModel: string;
  prompt: string;
  safetyIdentifier: string;
  durationSeconds: number;
  resolution?: string;
  generateAudio?: boolean;
  aspectRatio?: string;
  /** Resolved frames (data URIs for own files); Google families only. */
  frameReferences?: readonly AimlapiVideoFrame[];
  onProviderJobId?: (providerJobId: string) => void;
  logger: EndpointLogger;
  locale: CountryLanguage;
  /** Fixture-aware fetch bound once per generation (see createFixtureFetch). */
  fetchImpl: typeof globalThis.fetch;
}): Promise<
  ResponseType<{
    videoUrl: string;
    upstreamCostUsd?: number;
    providerJobId?: string;
    jobTiming: NonNullable<MediaProviderAttempt["jobTiming"]>;
  }>
> {
  const {
    providerModel,
    prompt,
    safetyIdentifier,
    durationSeconds,
    resolution,
    generateAudio,
    aspectRatio,
    frameReferences,
    onProviderJobId,
    logger,
    locale,
    fetchImpl,
  } = params;
  const { t } = scopedTranslation.scopedT(locale);

  if (!agentEnv.AIMLAPI_API_KEY) {
    return fail({
      message: t("post.errors.notConfigured", {
        label: "AI/ML API",
        envKey: "AIMLAPI_API_KEY",
        url: "https://aimlapi.com/app/keys",
      }),
      errorType: ErrorResponseTypes.BAD_REQUEST,
    });
  }

  const headers = {
    // eslint-disable-next-line i18next/no-literal-string
    Authorization: `Bearer ${agentEnv.AIMLAPI_API_KEY}`,
    "Content-Type": "application/json",
  };

  const body: AimlapiVideoBody = {
    model: providerModel,
    prompt,
    safety_identifier: safetyIdentifier,
    duration: durationSeconds,
    ...aimlapiVideoMediaFields(providerModel, aspectRatio, frameReferences),
  };
  // Omni has no audio switch (its audio is always on and not billed apart).
  if (!isGeminiOmni(providerModel)) {
    // Their docs: audio is what most often trips the BytePlus copyright
    // filter, and every Seedance price was measured with audio off.
    body.generate_audio = generateAudio ?? false;
  }
  if (resolution) {
    body.resolution = aimlapiVideoResolution(providerModel, resolution);
  }

  logger.debug("[AIMLAPI Video] Submitting generation job", {
    model: providerModel,
    duration: durationSeconds,
    resolution: body.resolution ?? null,
    aspectRatio: body.aspect_ratio ?? null,
    frameCount: frameReferences?.length ?? 0,
  });

  const jobTiming: NonNullable<MediaProviderAttempt["jobTiming"]> = {
    submitMs: 0,
    pollDelayMs: 0,
    pollRequestMs: 0,
    pollCount: 0,
    failedPollCount: 0,
    initialEtaSeconds: null,
    providerGenerationTime: null,
  };

  try {
    const submitStartedAt = performance.now();
    const submitRes = await fetchImpl(AIMLAPI_VIDEO_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    const submitText = await submitRes.text();
    jobTiming.submitMs = Math.round(performance.now() - submitStartedAt);
    const submitData = parseBody(submitText);
    if (!submitRes.ok) {
      const detail = aimlapiErrorText(submitData, submitText);
      logger.error("[AIMLAPI Video] Submit failed", {
        status: submitRes.status,
        error: detail.slice(0, 300),
        model: providerModel,
        resolution: resolution ?? null,
        duration: durationSeconds,
      });
      return aimlapiFailure(detail, t, submitRes.status);
    }
    if (!submitData) {
      return fail({
        message: t("post.errors.nonJsonResponse", {
          status: String(submitRes.status),
          body: submitText.slice(0, 200),
        }),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }
    const providerJobId = normalizeProviderJobId(submitData.id);
    if (!providerJobId) {
      return fail({
        message: t("post.errors.providerHttpError", {
          status: String(submitRes.status),
          body: submitText.slice(0, 200),
        }),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }
    onProviderJobId?.(providerJobId);

    logger.debug("[AIMLAPI Video] Job queued, polling", { providerJobId });

    let lastResponse: Response = submitRes;
    for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt++) {
      const delayStartedAt = performance.now();
      await pollDelay(POLL_INTERVAL_MS, lastResponse);
      jobTiming.pollDelayMs += Math.round(performance.now() - delayStartedAt);

      jobTiming.pollCount += 1;
      const pollStartedAt = performance.now();
      const pollRes = await fetchImpl(
        `${AIMLAPI_VIDEO_URL}?generation_id=${encodeURIComponent(providerJobId)}`,
        { method: "GET", headers },
      );
      lastResponse = pollRes;
      const pollText = await pollRes.text();
      jobTiming.pollRequestMs += Math.round(performance.now() - pollStartedAt);
      const pollData = parseBody(pollText);

      if (!pollRes.ok) {
        // Capacity or gateway hiccup mid-job: the job keeps running upstream.
        if (pollRes.status === 429 || pollRes.status >= 500) {
          jobTiming.failedPollCount += 1;
          logger.warn("[AIMLAPI Video] Busy while polling, retrying", {
            attempt,
            status: pollRes.status,
            providerJobId,
          });
          continue;
        }
        const detail = aimlapiErrorText(pollData, pollText);
        logger.error("[AIMLAPI Video] Poll failed", {
          status: pollRes.status,
          error: detail.slice(0, 300),
          providerJobId,
        });
        return aimlapiFailure(detail, t, pollRes.status);
      }
      if (!pollData) {
        jobTiming.failedPollCount += 1;
        logger.warn("[AIMLAPI Video] Non-JSON poll response, retrying", {
          attempt,
          providerJobId,
        });
        continue;
      }

      const status = pollData.status ?? "";
      if (status === "completed") {
        const videoUrl = videoUrlOf(pollData);
        if (!videoUrl) {
          logger.error("[AIMLAPI Video] Completed without a video URL", {
            providerJobId,
          });
          return fail({
            message: t("post.errors.noVideoUrl"),
            errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
          });
        }
        const upstreamCostUsd = usdSpentOf(pollData);
        logger.debug("[AIMLAPI Video] Generation complete", {
          providerJobId,
          upstreamCostUsd: upstreamCostUsd ?? null,
        });
        return success({ videoUrl, upstreamCostUsd, providerJobId, jobTiming });
      }
      if (RUNNING_STATUSES.has(status)) {
        continue;
      }
      // "error" / "failed" / anything unknown is final.
      const detail = aimlapiErrorText(pollData, pollText);
      logger.warn("[AIMLAPI Video] Job ended without a video", {
        providerJobId,
        status,
        error: detail.slice(0, 300),
      });
      return aimlapiFailure(detail || status, t);
    }

    logger.error("[AIMLAPI Video] Job still running after the poll ceiling", {
      providerJobId,
      pollAttempts: MAX_POLL_ATTEMPTS,
    });
    return fail({
      message: t("post.errors.requestTimedOut"),
      errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
    });
  } catch (error) {
    const errorMessage = parseError(error).message;
    logger.error("[AIMLAPI Video] Request failed", { error: errorMessage });
    return fail({
      message: t("post.errors.providerError", { error: errorMessage }),
      errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
    });
  }
}
