import "server-only";

import { coreEnv } from "next-vibe/core/env";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { Environment } from "next-vibe/env/env-util";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { agentEnv } from "../../env";
import { pollDelay } from "../../shared/poll-delay";
import {
  extractHeaderRequestId,
  normalizeProviderJobId,
} from "../../shared/provider-job-id";
import { scopedTranslation } from "../i18n";

interface FalAiResponse {
  images?: Array<{ url: string; width?: number; height?: number }>;
  error?: { message: string };
}
interface FalAiQueueResponse {
  request_id: string;
  status?: string;
}
interface FalAiStatusResponse {
  status: "PENDING" | "IN_PROGRESS" | "COMPLETED" | "FAILED";
}

const falAiResponseSchema: z.ZodType<FalAiResponse> = z.object({
  images: z
    .array(
      z.object({
        url: z.string(),
        width: z.number().optional(),
        height: z.number().optional(),
      }),
    )
    .optional(),
  error: z.object({ message: z.string() }).optional(),
});

const falAiQueueResponseSchema: z.ZodType<FalAiQueueResponse> = z.object({
  request_id: z.string(),
  status: z.string().optional(),
});

const falAiStatusResponseSchema: z.ZodType<FalAiStatusResponse> = z.object({
  status: z.enum(["PENDING", "IN_PROGRESS", "COMPLETED", "FAILED"]),
});

const POLL_INTERVAL_MS = coreEnv.NODE_ENV === Environment.TEST ? 50 : 2000;
const MAX_POLL_ATTEMPTS = 30;

export async function generateWithFalAi(params: {
  providerModel: string;
  prompt: string;
  size: string;
  logger: EndpointLogger;
  locale: CountryLanguage;
  signal?: AbortSignal;
  inputMediaUrl?: string;
  onProviderJobId?: (providerJobId: string) => void;
  /** Fixture-aware fetch bound once per generation (see createFixtureFetch). */
  fetchImpl: typeof globalThis.fetch;
}): Promise<ResponseType<{ imageUrl: string; providerJobId?: string }>> {
  const {
    providerModel,
    prompt,
    size,
    logger,
    locale,
    signal,
    inputMediaUrl,
    onProviderJobId,
    fetchImpl,
  } = params;
  const { t } = scopedTranslation.scopedT(locale);

  if (!agentEnv.FAL_AI_API_KEY) {
    return fail({
      message: t("post.errors.apiKeyNotConfigured"),
      errorType: ErrorResponseTypes.BAD_REQUEST,
    });
  }

  let imageSize = "square_hd";
  if (size === "post.size.landscape1792") {
    imageSize = "landscape_4_3";
  } else if (size === "post.size.portrait1792") {
    imageSize = "portrait_4_3";
  }

  logger.debug("[Fal.ai] Submitting generation request", {
    model: providerModel,
    imageSize,
    promptLength: prompt.length,
  });

  try {
    const submitResponse = await fetchImpl(
      `https://queue.fal.run/${providerModel}`,
      {
        method: "POST",
        headers: {
          // eslint-disable-next-line i18next/no-literal-string
          Authorization: `Key ${agentEnv.FAL_AI_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          prompt,
          image_size: imageSize,
          num_images: 1,
          ...(inputMediaUrl ? { image_url: inputMediaUrl } : {}),
        }),
      },
    );

    if (!submitResponse.ok) {
      const errorText = await submitResponse.text();
      logger.error("[Fal.ai] Failed to submit request", {
        status: submitResponse.status,
        error: errorText,
      });
      return fail({
        message: t("post.errors.externalServiceError", { message: errorText }),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }

    const queueResult = falAiQueueResponseSchema.parse(
      await submitResponse.json(),
    );
    const requestId = queueResult.request_id;
    const providerJobId =
      normalizeProviderJobId(requestId) ??
      extractHeaderRequestId(submitResponse.headers);
    if (providerJobId) {
      onProviderJobId?.(providerJobId);
    }
    logger.debug("[Fal.ai] Request queued, polling", { requestId });

    let lastResponse: Response = submitResponse;
    for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt++) {
      if (signal?.aborted) {
        return fail({
          message: t("post.errors.requestAborted"),
          errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
        });
      }
      await pollDelay(POLL_INTERVAL_MS, lastResponse);

      const statusResponse = await fetchImpl(
        `https://queue.fal.run/${providerModel}/requests/${requestId}/status`,
        {
          // eslint-disable-next-line i18next/no-literal-string
          headers: { Authorization: `Key ${agentEnv.FAL_AI_API_KEY}` },
        },
      );
      lastResponse = statusResponse;
      if (!statusResponse.ok) {
        continue;
      }

      const parsedStatus = falAiStatusResponseSchema.safeParse(
        await statusResponse.json(),
      );
      if (!parsedStatus.success) {
        continue;
      }
      const statusData = parsedStatus.data;

      if (statusData.status === "COMPLETED") {
        const resultResponse = await fetchImpl(
          `https://queue.fal.run/${providerModel}/requests/${requestId}`,
          {
            // eslint-disable-next-line i18next/no-literal-string
            headers: { Authorization: `Key ${agentEnv.FAL_AI_API_KEY}` },
          },
        );
        if (!resultResponse.ok) {
          return fail({
            message: t("post.errors.requestFailed", {
              message: String(resultResponse.status),
            }),
            errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
          });
        }
        const parsedResult = falAiResponseSchema.safeParse(
          await resultResponse.json(),
        );
        const imageUrl = parsedResult.success
          ? parsedResult.data.images?.[0]?.url
          : undefined;
        if (!imageUrl) {
          return fail({
            message: t("post.errors.noImageUrl"),
            errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
          });
        }
        logger.debug("[Fal.ai] Image generated successfully", {
          providerJobId: providerJobId ?? null,
        });
        return success({ imageUrl, providerJobId });
      }

      if (statusData.status === "FAILED") {
        return fail({
          message: t("post.errors.generationFailed"),
          errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
        });
      }
      logger.debug("[Fal.ai] Still processing", {
        requestId,
        attempt: attempt + 1,
        status: statusData.status,
      });
    }

    return fail({
      message: t("post.errors.requestTimedOut"),
      errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
    });
  } catch (error) {
    const errorMessage = parseError(error).message;
    logger.error("[Fal.ai] Request failed", { error: errorMessage });
    return fail({
      message: t("post.errors.requestFailed", { message: errorMessage }),
      errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
    });
  }
}
