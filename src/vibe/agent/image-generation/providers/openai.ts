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
import { extractHeaderRequestId } from "../../shared/provider-job-id";
import { scopedTranslation } from "../i18n";

interface OpenAIImageResponse {
  data?: Array<{ url?: string; b64_json?: string }>;
  error?: { message: string; code?: string };
}

const openAIImageResponseSchema: z.ZodType<OpenAIImageResponse> = z.object({
  data: z
    .array(
      z.object({
        url: z.string().optional(),
        b64_json: z.string().optional(),
      }),
    )
    .optional(),
  error: z
    .object({ message: z.string(), code: z.string().optional() })
    .optional(),
});

function mapSizeToOpenAI(size: string): string {
  if (size === "post.size.landscape1792") {
    return "1792x1024";
  }
  if (size === "post.size.portrait1792") {
    return "1024x1792";
  }
  return "1024x1024";
}

function mapQualityToOpenAI(quality: string): "standard" | "hd" {
  return quality === "post.quality.hd" ? "hd" : "standard";
}

export async function generateWithOpenAI(params: {
  providerModel: string;
  prompt: string;
  size: string;
  quality: string;
  logger: EndpointLogger;
  locale: CountryLanguage;
  inputMediaUrl?: string;
  onProviderJobId?: (providerJobId: string) => void;
  /** Fixture-aware fetch bound once per generation (see createFixtureFetch). */
  fetchImpl: typeof globalThis.fetch;
}): Promise<ResponseType<{ imageUrl: string; providerJobId?: string }>> {
  const {
    providerModel,
    prompt,
    size,
    quality,
    logger,
    locale,
    onProviderJobId,
    fetchImpl,
  } = params;
  const { t } = scopedTranslation.scopedT(locale);

  if (!agentEnv.OPENAI_API_KEY) {
    return fail({
      message: t("post.errors.apiKeyNotConfigured"),
      errorType: ErrorResponseTypes.BAD_REQUEST,
    });
  }

  const apiSize = mapSizeToOpenAI(size);
  const apiQuality = mapQualityToOpenAI(quality);
  logger.debug("[OpenAI Images] Generating image", {
    model: providerModel,
    size: apiSize,
    quality: apiQuality,
    promptLength: prompt.length,
  });

  try {
    const response = await fetchImpl(
      "https://api.openai.com/v1/images/generations",
      {
        method: "POST",
        headers: {
          // eslint-disable-next-line i18next/no-literal-string
          Authorization: `Bearer ${agentEnv.OPENAI_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: providerModel,
          prompt,
          n: 1,
          size: apiSize,
          quality: apiQuality,
          response_format: "url",
        }),
      },
    );

    const parsed = openAIImageResponseSchema.safeParse(await response.json());
    const data: OpenAIImageResponse = parsed.success ? parsed.data : {};
    if (!response.ok || data.error) {
      const errorMsg = data.error?.message ?? `HTTP ${response.status}`;
      logger.error("[OpenAI Images] API error", { error: errorMsg });
      return fail({
        message: t("post.errors.externalServiceError", { message: errorMsg }),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }

    const imageUrl = data.data?.[0]?.url;
    if (!imageUrl) {
      logger.error("[OpenAI Images] No image URL in response");
      return fail({
        message: t("post.errors.noImageUrl"),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }

    const providerJobId = extractHeaderRequestId(response.headers, [
      "x-request-id",
      "request-id",
    ]);
    if (providerJobId) {
      onProviderJobId?.(providerJobId);
    }

    logger.debug("[OpenAI Images] Image generated successfully", {
      providerJobId: providerJobId ?? null,
    });
    return success({ imageUrl, providerJobId });
  } catch (error) {
    const errorMessage = parseError(error).message;
    logger.error("[OpenAI Images] Request failed", { error: errorMessage });
    return fail({
      message: t("post.errors.requestFailed", { message: errorMessage }),
      errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
    });
  }
}
