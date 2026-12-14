import "server-only";

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { agentEnv } from "../../env";
import { pollDelay } from "../../shared/poll-delay";
import { extractHeaderRequestId } from "../../shared/provider-job-id";
import { scopedTranslation } from "../i18n";

/**
 * AI/ML API (aimlapi.com) image generation, OpenAI format:
 * POST /v1/images/generations -> { data: [{ url }], meta.usage.usd_spent }.
 * `meta.usage.usd_spent` is the real charge (matched the balance delta on
 * every trial image) and goes to the repository as the upstream cost.
 *
 * Each model family takes its own request shape (docs-json per model):
 * - Seedream: `size` { width, height }. Their default "2K" is billed $0.042;
 *   every size up to 2,601,123 px is $0.024 (docs.aimlapi.com, 2026-12-06), so
 *   an explicit size under that limit is always sent. A single reference
 *   goes in `image_url` on the same endpoint.
 * - Google Gemini image (Nano Banana): `aspect_ratio` + `resolution` "1K"
 *   (token-billed, 1K is the cheapest output); a reference goes in
 *   `image_urls` on the same endpoint. Without a ratio or reference their
 *   default is 16:9, so a square is sent explicitly.
 * - OpenAI GPT Image: `size` "WxH" (min 655,360 px, multiples of 16) at their
 *   default quality; a reference goes to POST /v1/images/edits as multipart.
 */

const AIMLAPI_IMAGES_URL = "https://api.aimlapi.com/v1/images/generations";
const AIMLAPI_IMAGE_EDITS_URL = "https://api.aimlapi.com/v1/images/edits";
const AIMLAPI_SEEDREAM_55 = "aimlapi/seedream-5.5-uncensored";
const AIMLAPI_5XX_RETRY_DELAY_MS = 1000;

type AimlapiImageFamily = "gemini" | "gptImage" | "sized";

/** Request shape of a providerModel (see the family notes above). */
export function aimlapiImageFamily(providerModel: string): AimlapiImageFamily {
  if (providerModel.startsWith("google/gemini-")) {
    return "gemini";
  }
  if (providerModel.startsWith("openai/gpt-image-")) {
    return "gptImage";
  }
  return "sized";
}

/** Aspect ratios every Gemini image model on AI/ML API accepts. */
export const AIMLAPI_GEMINI_ASPECT_RATIOS = [
  "1:1",
  "16:9",
  "9:16",
  "4:3",
  "3:4",
] as const;

/** GPT Image sizes per ratio: ~1 MP, multiples of 16, >= 655,360 px. */
const GPT_IMAGE_SIZE_BY_ASPECT_RATIO: Readonly<Record<string, string>> = {
  "1:1": "1024x1024",
  "3:2": "1536x1024",
  "2:3": "1024x1536",
  "16:9": "1536x864",
  "9:16": "864x1536",
  "4:3": "1280x960",
  "3:4": "960x1280",
  "21:9": "1792x768",
};

/** Aspect ratios the GPT Image routes offer (keys of the size table). */
export const AIMLAPI_GPT_IMAGE_ASPECT_RATIOS = Object.keys(
  GPT_IMAGE_SIZE_BY_ASPECT_RATIO,
);

/** "WxH" for a GPT Image ratio; unknown ratios fall back to square. */
export function aimlapiGptImageSize(aspectRatio: string | undefined): string {
  return (
    (aspectRatio ? GPT_IMAGE_SIZE_BY_ASPECT_RATIO[aspectRatio] : undefined) ??
    "1024x1024"
  );
}

/** ~2.1 MP per ratio, below the 2,601,123 px price step; multiples of 16. */
const SIZE_BY_ASPECT_RATIO: Readonly<
  Record<string, { width: number; height: number }>
> = {
  "1:1": { width: 1440, height: 1440 },
  "16:9": { width: 1920, height: 1088 },
  "9:16": { width: 1088, height: 1920 },
  "4:3": { width: 1600, height: 1200 },
  "3:4": { width: 1200, height: 1600 },
  "3:2": { width: 1776, height: 1184 },
  "2:3": { width: 1184, height: 1776 },
  "21:9": { width: 2240, height: 960 },
};
const DEFAULT_ASPECT_RATIO = "1:1";

/** Explicit size for a ratio; unknown ratios fall back to square. */
export function aimlapiImageSize(aspectRatio: string | undefined): {
  width: number;
  height: number;
} {
  return (
    (aspectRatio ? SIZE_BY_ASPECT_RATIO[aspectRatio] : undefined) ??
    SIZE_BY_ASPECT_RATIO[DEFAULT_ASPECT_RATIO] ?? { width: 1440, height: 1440 }
  );
}

const moderationDetailsSchema = z
  .object({ moderation_stage: z.string().optional() })
  .nullish()
  .catch(undefined);

interface AimlapiImageResponse {
  data?: Array<{ url?: string | null; b64_json?: string | null }> | null;
  meta?: {
    usage?: { usd_spent?: number | null; credits_used?: number | null } | null;
  } | null;
  error?:
    | {
        name?: string;
        message?: string;
        code?: string;
        moderation_details?: z.infer<typeof moderationDetailsSchema>;
      }
    | string
    | null;
  moderation_details?: z.infer<typeof moderationDetailsSchema>;
  message?: string | string[];
}

const aimlapiImageResponseSchema: z.ZodType<AimlapiImageResponse> = z.object({
  data: z
    .array(
      z.object({
        url: z.string().nullable().optional(),
        b64_json: z.string().nullable().optional(),
      }),
    )
    .nullable()
    .optional(),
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
  error: z
    .union([
      z.object({
        name: z.string().optional().catch(undefined),
        message: z.string().optional().catch(undefined),
        code: z.string().optional().catch(undefined),
        moderation_details: moderationDetailsSchema,
      }),
      z.string(),
    ])
    .nullable()
    .optional(),
  moderation_details: moderationDetailsSchema,
  message: z.union([z.string(), z.array(z.string())]).optional(),
});

function errorTextOf(body: AimlapiImageResponse | null, raw: string): string {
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
  return raw.slice(0, 300);
}

/**
 * HTTP 400 bodies that are the provider's own content decision, not a fault:
 * a prompt the provider will not run, or an output its copyright filter
 * withheld (Seedream, prod 2026-12-07: "The request failed because the output
 * image may be related to copyright restrictions. Request id: <id>"). Both
 * are returned to the user as a refusal and never billed.
 */
const AIMLAPI_POLICY_REFUSALS = [
  {
    kind: "usagePolicy",
    pattern:
      /^this request cannot be processed due to provider['’]s usage policy violation\.?$/i,
  },
  {
    kind: "copyrightOutput",
    pattern:
      /^the request failed because the output image may be related to copyright restrictions\.(?:\s*request id:\s*[\w-]+\.?)?$/i,
  },
  {
    kind: "safetySystem",
    pattern:
      /^your request was rejected by the safety system\. if you believe this is an error, contact us at help@aimlapi\.com and include the request id ([\w-]{1,128})\.?$/i,
  },
] as const;

/** The reference as a multipart file part (data URI or https URL). */
async function referenceFile(
  inputMediaUrl: string,
  fetchImpl: typeof globalThis.fetch,
): Promise<File | null> {
  const response = await fetchImpl(inputMediaUrl);
  if (!response.ok) {
    return null;
  }
  const type = response.headers.get("content-type")?.split(";")[0] ?? "";
  const extension =
    type === "image/jpeg" ? "jpg" : type === "image/webp" ? "webp" : "png";
  return new File([await response.arrayBuffer()], `reference.${extension}`, {
    type: type || "image/png",
  });
}

/** One request for the model family: JSON generation or multipart edit. */
async function buildAimlapiImageRequest(params: {
  providerModel: string;
  prompt: string;
  safetyIdentifier: string;
  aspectRatio?: string;
  inputMediaUrl?: string;
  fetchImpl: typeof globalThis.fetch;
}): Promise<{
  url: string;
  body: string | FormData;
  submittedSize: string;
} | null> {
  const {
    providerModel,
    prompt,
    safetyIdentifier,
    aspectRatio,
    inputMediaUrl,
    fetchImpl,
  } = params;
  const family = aimlapiImageFamily(providerModel);
  if (family === "gemini") {
    // No ratio and no reference: their default is 16:9, never what was asked.
    const ratio = aspectRatio ?? (inputMediaUrl ? undefined : "1:1");
    return {
      url: AIMLAPI_IMAGES_URL,
      body: JSON.stringify({
        model: providerModel,
        prompt,
        safety_identifier: safetyIdentifier,
        resolution: "1K",
        ...(ratio ? { aspect_ratio: ratio } : {}),
        ...(inputMediaUrl ? { image_urls: [inputMediaUrl] } : {}),
      }),
      submittedSize: `1K ${ratio ?? "reference"}`,
    };
  }
  if (family === "gptImage") {
    const size = aimlapiGptImageSize(aspectRatio);
    if (!inputMediaUrl) {
      return {
        url: AIMLAPI_IMAGES_URL,
        body: JSON.stringify({
          model: providerModel,
          prompt,
          safety_identifier: safetyIdentifier,
          size,
          response_format: "url",
        }),
        submittedSize: size,
      };
    }
    const file = await referenceFile(inputMediaUrl, fetchImpl);
    if (!file) {
      return null;
    }
    const form = new FormData();
    form.append("model", providerModel);
    form.append("prompt", prompt);
    form.append("safety_identifier", safetyIdentifier);
    form.append("size", size);
    form.append("response_format", "url");
    form.append("image", file);
    return { url: AIMLAPI_IMAGE_EDITS_URL, body: form, submittedSize: size };
  }
  const size = aimlapiImageSize(aspectRatio);
  return {
    url: AIMLAPI_IMAGES_URL,
    body: JSON.stringify({
      model: providerModel,
      prompt,
      safety_identifier: safetyIdentifier,
      size,
      response_format: "url",
      ...(providerModel === AIMLAPI_SEEDREAM_55 && inputMediaUrl
        ? { image_url: inputMediaUrl }
        : {}),
    }),
    submittedSize: `${String(size.width)}x${String(size.height)}`,
  };
}

export async function generateWithAimlapi(params: {
  providerModel: string;
  prompt: string;
  safetyIdentifier: string;
  aspectRatio?: string;
  /** Reference image (data URI or URL) for Seedream, Gemini and GPT Image. */
  inputMediaUrl?: string;
  onProviderJobId?: (providerJobId: string) => void;
  logger: EndpointLogger;
  locale: CountryLanguage;
  /** Fixture-aware fetch bound once per generation (see createFixtureFetch). */
  fetchImpl: typeof globalThis.fetch;
  /** Override backoff before the single HTTP 5xx retry (tests). */
  retryDelayMs?: number;
}): Promise<
  ResponseType<{
    imageUrl: string;
    upstreamCostUsd?: number;
    providerJobId?: string;
    submittedSize?: string;
    responseHeadersMs?: number;
    firstBodyMs?: number;
    refusal?: { kind: "contentPolicy"; message: string };
  }>
> {
  const {
    providerModel,
    prompt,
    safetyIdentifier,
    aspectRatio,
    inputMediaUrl,
    onProviderJobId,
    logger,
    locale,
    fetchImpl,
    retryDelayMs = AIMLAPI_5XX_RETRY_DELAY_MS,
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

  try {
    let request = await buildAimlapiImageRequest({
      providerModel,
      prompt,
      safetyIdentifier,
      aspectRatio,
      inputMediaUrl,
      fetchImpl,
    });
    if (!request) {
      logger.warn("[AIMLAPI Images] Reference image could not be read", {
        model: providerModel,
      });
      return fail({
        message: t("post.errors.referenceUnavailable"),
        errorType: ErrorResponseTypes.NOT_FOUND,
      });
    }
    const { submittedSize } = request;
    logger.debug("[AIMLAPI Images] Generating image", {
      model: providerModel,
      size: submittedSize,
      hasReference: Boolean(inputMediaUrl),
      promptLength: prompt.length,
    });
    const headers: Record<string, string> = {
      // eslint-disable-next-line i18next/no-literal-string
      Authorization: `Bearer ${agentEnv.AIMLAPI_API_KEY}`,
    };
    // Multipart (an edit): fetch sets the boundary content type itself.
    if (typeof request.body === "string") {
      headers["Content-Type"] = "application/json";
    }
    const seedream = providerModel === AIMLAPI_SEEDREAM_55;
    if (seedream) {
      logger.info(OperationalOutcome.AIMLAPI_SEEDREAM_SUBMITTED);
    }

    let previousStatus: number | undefined;
    let previousProviderJobId: string | null | undefined;
    let attempt = 0;

    for (; attempt < 2; attempt++) {
      if (attempt > 0 && typeof request.body !== "string") {
        // Multipart FormData may have been consumed by the failed attempt;
        // rebuild it cleanly before the single retry.
        const rebuilt = await buildAimlapiImageRequest({
          providerModel,
          prompt,
          safetyIdentifier,
          aspectRatio,
          inputMediaUrl,
          fetchImpl,
        });
        if (!rebuilt) {
          logger.warn("[AIMLAPI Images] Reference image could not be read", {
            model: providerModel,
          });
          return fail({
            message: t("post.errors.referenceUnavailable"),
            errorType: ErrorResponseTypes.NOT_FOUND,
          });
        }
        request = rebuilt;
      }

      const requestStartedAt = performance.now();
      const response = await fetchImpl(request.url, {
        method: "POST",
        headers,
        body: request.body,
      });
      const responseHeadersMs = Math.round(
        performance.now() - requestStartedAt,
      );
      const text = await response.text();
      const firstBodyMs = Math.round(performance.now() - requestStartedAt);
      let data: AimlapiImageResponse | null = null;
      try {
        const parsed = aimlapiImageResponseSchema.safeParse(JSON.parse(text));
        data = parsed.success ? parsed.data : null;
      } catch {
        data = null;
      }
      const providerJobId = extractHeaderRequestId(response.headers, [
        "x-request-id",
        "request-id",
      ]);
      if (providerJobId) {
        onProviderJobId?.(providerJobId);
      }
      const imageUrl = data?.data?.find((item) => item.url)?.url ?? undefined;
      if (!response.ok || !data || !imageUrl) {
        if (
          !response.ok &&
          response.status >= 500 &&
          response.status < 600 &&
          attempt === 0
        ) {
          previousStatus = response.status;
          previousProviderJobId = providerJobId ?? null;
          logger.info(
            "[AIMLAPI Images] Retrying after transient upstream HTTP 5xx",
            {
              status: response.status,
              model: providerModel,
              size: submittedSize,
              providerJobId: providerJobId ?? null,
              hasReference: Boolean(inputMediaUrl),
            },
          );
          await pollDelay(retryDelayMs, response);
          continue;
        }
        const errorMessage = errorTextOf(data, text);
        const error = data?.error;
        const moderationStage =
          data?.moderation_details?.moderation_stage ??
          (typeof error === "object"
            ? error?.moderation_details?.moderation_stage
            : undefined);
        const inputModeration =
          response.status === 400 &&
          typeof error === "object" &&
          error?.code === "moderation_blocked" &&
          moderationStage === "input";
        const refusalKind = inputModeration
          ? "inputModeration"
          : data && (response.status === 400 || response.ok)
            ? AIMLAPI_POLICY_REFUSALS.find(({ pattern }) =>
                pattern.test(errorMessage.trim()),
              )?.kind
            : undefined;
        if (refusalKind) {
          const providerRequestId =
            providerJobId ??
            /request id(?:\s*:\s*|\s+)([\w-]{1,128})(?:\.|\s|$)/i.exec(
              errorMessage,
            )?.[1] ??
            null;
          const evidence = {
            status: response.status,
            model: providerModel,
            size: submittedSize,
            providerJobId,
            refusalKind,
            ...(inputModeration && {
              moderationStage,
              errorCode: "moderation_blocked",
            }),
            providerRequestId,
            hasReference: Boolean(inputMediaUrl),
          };
          if (
            seedream &&
            (refusalKind === "usagePolicy" ||
              refusalKind === "copyrightOutput")
          ) {
            logger.info(
              refusalKind === "copyrightOutput"
                ? OperationalOutcome.AIMLAPI_SEEDREAM_COPYRIGHT_REFUSED
                : OperationalOutcome.AIMLAPI_SEEDREAM_USAGE_POLICY_REFUSED,
            );
          }
          if (
            inputModeration ||
            refusalKind === "safetySystem" ||
            response.ok
          ) {
            logger.error("[AIMLAPI Images] Provider content refusal", evidence);
          } else {
            logger.info(
              OperationalOutcome.AIMLAPI_IMAGE_POLICY_REFUSED,
              evidence,
            );
          }
          return success({
            imageUrl: "",
            providerJobId: providerRequestId ?? undefined,
            responseHeadersMs,
            firstBodyMs,
            refusal: {
              kind: "contentPolicy",
              message: t("post.errors.providerPromptRejected"),
            },
          });
        }
        if (response.ok && data) {
          logger.error("[AIMLAPI Images] No image URL in response", {
            model: providerModel,
            status: response.status,
            providerJobId: providerJobId ?? null,
            error: errorMessage.slice(0, 300),
          });
          return fail({
            message: t("post.errors.noImageUrl"),
            errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
          });
        }
        const detail = `${errorMessage} (HTTP ${String(response.status)})`;
        // providerJobId is the id AI/ML API support traces a failed job by.
        // Transient HTTP 500s happen on Nano Banana edits while surrounding
        // edits succeed; after the single retry above, log both job IDs.
        logger.error("[AIMLAPI Images] API error", {
          status: response.status,
          error: detail.slice(0, 300),
          model: providerModel,
          size: submittedSize,
          providerJobId: providerJobId ?? null,
          ...(previousStatus !== undefined && {
            attempts: attempt + 1,
            previousStatus,
            previousProviderJobId: previousProviderJobId ?? null,
          }),
          hasReference: Boolean(inputMediaUrl),
          promptLength: prompt.length,
        });
        return fail({
          message: t("post.errors.externalServiceError", { message: detail }),
          errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
        });
      }

      const spent = data.meta?.usage?.usd_spent;
      const upstreamCostUsd =
        typeof spent === "number" && Number.isFinite(spent) && spent >= 0
          ? spent
          : undefined;

      if (previousStatus !== undefined) {
        logger.info("[AIMLAPI Images] Recovered after upstream HTTP 5xx", {
          model: providerModel,
          size: submittedSize,
          previousStatus,
          previousProviderJobId: previousProviderJobId ?? null,
          providerJobId: providerJobId ?? null,
          hasReference: Boolean(inputMediaUrl),
        });
      }
      logger.debug("[AIMLAPI Images] Image generated", {
        providerJobId: providerJobId ?? null,
        upstreamCostUsd: upstreamCostUsd ?? null,
      });
      return success({
        imageUrl,
        upstreamCostUsd,
        providerJobId,
        submittedSize,
        responseHeadersMs,
        firstBodyMs,
      });
    }

    return fail({
      message: t("post.errors.externalServiceError", {
        message: "upstream request did not complete",
      }),
      errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
    });
  } catch (error) {
    const errorMessage = parseError(error).message;
    logger.error("[AIMLAPI Images] Request failed", { error: errorMessage });
    return fail({
      message: t("post.errors.requestFailed", { message: errorMessage }),
      errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
    });
  }
}
