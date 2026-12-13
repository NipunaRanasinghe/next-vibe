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
import { pollDelay } from "../../shared/poll-delay";
import {
  extractHeaderRequestId,
  normalizeProviderJobId,
} from "../../shared/provider-job-id";
import { scopedTranslation } from "../i18n";

interface FalAiAudioResponse {
  audio?: { url: string; duration?: number };
  error?: { message: string };
}
interface FalAiQueueResponse {
  request_id: string;
  status?: string;
}
interface FalAiStatusResponse {
  status: "PENDING" | "IN_PROGRESS" | "COMPLETED" | "FAILED";
}

const falAiAudioResponseSchema: z.ZodType<FalAiAudioResponse> = z.object({
  audio: z
    .object({ url: z.string(), duration: z.number().optional() })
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

// Real interval ALWAYS (pollDelay collapses replays via the header) — a
// test-only shortcut would time out a RECORDING before the gen finishes.
// 3s × 60 = 3 min budget.
const POLL_INTERVAL_MS = 3000;
const MAX_POLL_ATTEMPTS = 60;

export async function generateMusicWithFalAi(params: {
  providerModel: string;
  prompt: string;
  durationSeconds: number;
  logger: EndpointLogger;
  locale: CountryLanguage;
  signal?: AbortSignal;
  inputMediaUrl?: string;
  onProviderJobId?: (providerJobId: string) => void;
  /** Fixture-aware fetch bound once per generation (see createFixtureFetch). */
  fetchImpl: typeof globalThis.fetch;
}): Promise<ResponseType<{ audioUrl: string; providerJobId?: string }>> {
  const {
    providerModel,
    prompt,
    durationSeconds,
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

  logger.debug("[Fal.ai Music] Submitting generation request", {
    model: providerModel,
    durationSeconds,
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
          duration: durationSeconds,
          ...(inputMediaUrl ? { audio_url: inputMediaUrl } : {}),
        }),
      },
    );

    if (!submitResponse.ok) {
      const errorText = await submitResponse.text();
      logger.error("[Fal.ai Music] Failed to submit request", {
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
    logger.debug("[Fal.ai Music] Request queued, polling", { requestId });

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
        const parsedResult = falAiAudioResponseSchema.safeParse(
          await resultResponse.json(),
        );
        const audioUrl = parsedResult.success
          ? parsedResult.data.audio?.url
          : undefined;
        if (!audioUrl) {
          return fail({
            message: t("post.errors.noAudioUrl"),
            errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
          });
        }
        logger.debug("[Fal.ai Music] Music generated successfully", {
          providerJobId: providerJobId ?? null,
        });
        return success({ audioUrl, providerJobId });
      }

      if (statusData.status === "FAILED") {
        return fail({
          message: t("post.errors.generationFailed"),
          errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
        });
      }
      logger.debug("[Fal.ai Music] Still processing", {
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
    logger.error("[Fal.ai Music] Request failed", { error: errorMessage });
    return fail({
      message: t("post.errors.requestFailed", { message: errorMessage }),
      errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
    });
  }
}
