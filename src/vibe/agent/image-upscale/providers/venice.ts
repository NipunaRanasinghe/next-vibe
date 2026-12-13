/**
 * Venice image upscale: POST /image/upscale with the image as base64; the
 * answer is the PNG itself (errors are JSON).
 * https://docs.venice.ai/api-reference/endpoint/image/upscale
 */

import "server-only";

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
import { extractHeaderRequestId } from "../../shared/provider-job-id";
import { parseRetryAfterMs } from "../../shared/retry-after";
import type { ImageUpscaleT } from "../i18n";
import type { UpscaleFactor } from "../models";

const VENICE_UPSCALE_URL = "https://api.venice.ai/api/v1/image/upscale";
const MAX_TIMER_MS = 2 ** 31 - 1;

const errorBodySchema = z.object({
  error: z.union([z.string(), z.object({ message: z.string() })]).optional(),
  venice_request_id: z.string().regex(/^[a-z0-9._:-]{1,128}$/i).optional().catch(undefined),
});

export type VeniceUpscaleOutcome =
  | { ok: true; image: Buffer; providerJobId: string | undefined }
  | { ok: false; kind: "contentRejected" | "failed"; message: string };

type VeniceUpscaleFailureEvidence = {
  model: string;
  factor: UpscaleFactor;
  status: number;
  message: string;
  inputBytes: number;
  providerJobId: string | null;
  retryAfter: string | null;
  requestLimit: string | null;
  requestRemaining: string | null;
  requestResetAt: string | null;
  failedRequestRemaining: string | null;
  failedRequestResetAt: string | null;
};

function readError(text: string): { message: string; receipt?: string } {
  try {
    const body = errorBodySchema.safeParse(JSON.parse(text)).data;
    const error = body?.error;
    if (typeof error === "string") {
      return { message: error, receipt: body?.venice_request_id };
    }
    if (error) {
      return { message: error.message, receipt: body?.venice_request_id };
    }
  } catch {
    // Non-JSON error body: report its start below.
  }
  return { message: text.slice(0, 200) };
}

function readReceipt(headers: Headers): string | undefined {
  return extractHeaderRequestId(headers, [
    "x-venice-request-id",
    "x-request-id",
    "request-id",
  ]);
}

export async function upscaleWithVenice(params: {
  providerModel: string;
  image: Buffer;
  factor: UpscaleFactor;
  logger: EndpointLogger;
  t: ImageUpscaleT;
  fetchImpl: typeof globalThis.fetch;
  abortSignal?: AbortSignal;
}): Promise<ResponseType<VeniceUpscaleOutcome>> {
  const { providerModel, image, factor, logger, fetchImpl, abortSignal } = params;
  const failureEvidence = async (
    response: Response,
  ): Promise<VeniceUpscaleFailureEvidence> => {
    const { message, receipt: bodyReceipt } = readError(await response.text());
    return {
      model: providerModel,
      factor,
      status: response.status,
      message,
      inputBytes: image.length,
      providerJobId: readReceipt(response.headers) ?? bodyReceipt ?? null,
      retryAfter: response.headers.get("retry-after"),
      requestLimit: response.headers.get("x-ratelimit-limit-requests"),
      requestRemaining: response.headers.get("x-ratelimit-remaining-requests"),
      requestResetAt: response.headers.get("x-ratelimit-reset-requests"),
      failedRequestRemaining: response.headers.get("x-ratelimit-remaining"),
      failedRequestResetAt: response.headers.get("x-ratelimit-resets"),
    };
  };
  let firstFailure: VeniceUpscaleFailureEvidence | undefined;
  let retryDelayMs: number | null = null;
  try {
    const body = JSON.stringify({ image: image.toString("base64"), scale: factor });
    const send = (): Promise<Response> => fetchImpl(VENICE_UPSCALE_URL, {
      method: "POST",
      headers: {
        // eslint-disable-next-line i18next/no-literal-string
        Authorization: `Bearer ${agentEnv.VENICE_AI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body,
      signal: abortSignal,
    });
    const initialResponse = await send();
    let response = initialResponse;
    if (response.status === 429) {
      const now = Date.now();
      const { headers } = response;
      const retryAfter = parseRetryAfterMs(headers, now);
      const requestReset = Number(headers.get("x-ratelimit-reset-requests"));
      const failedReset = headers.get("x-ratelimit-remaining") === "0"
        ? Number(headers.get("x-ratelimit-resets"))
        : 0;
      const resetAt = Math.max(
        Number.isSafeInteger(requestReset) ? requestReset : 0,
        Number.isSafeInteger(failedReset) ? failedReset : 0,
      );
      retryDelayMs = retryAfter === null && resetAt === 0
        ? null
        : Math.max(0, retryAfter ?? 0, resetAt - now);
      if (retryDelayMs !== null && retryDelayMs <= MAX_TIMER_MS && !abortSignal?.aborted) {
        firstFailure = await failureEvidence(response);
        await pollDelay(retryDelayMs, response, abortSignal);
        if (!abortSignal?.aborted) {
          response = await send();
        }
      }
    }
    const providerJobId = readReceipt(response.headers);
    if (firstFailure && response.ok) {
      logger.error("[Upscale] Venice upscale failed", {
        ...firstFailure,
        retryDelayMs,
        recovered: true,
        replacementStatus: response.status,
        replacementProviderJobId: providerJobId ?? null,
      });
    }
    if (!response.ok) {
      const evidence = firstFailure && response === initialResponse
        ? firstFailure
        : await failureEvidence(response);
      if (firstFailure) {
        logger.error("[Upscale] Venice upscale failed", {
          ...firstFailure,
          retryDelayMs,
          recovered: false,
          retryAborted: abortSignal?.aborted ?? false,
          replacementStatus: response === initialResponse ? null : evidence.status,
          replacementProviderJobId: response === initialResponse ? null : evidence.providerJobId,
        });
      }
      if (response.status === 422) {
        logger.info("[Upscale] Venice refused the image", evidence);
        return success({ ok: false, kind: "contentRejected", message: evidence.message });
      }
      if (!firstFailure) {
        logger.error("[Upscale] Venice upscale failed", { ...evidence, retryDelayMs, recovered: false });
      }
      return success({
        ok: false,
        kind: "failed",
        message: `${evidence.message} (HTTP ${String(response.status)})`,
      });
    }
    const output = Buffer.from(await response.arrayBuffer());
    return success({ ok: true, image: output, providerJobId });
  } catch (error) {
    const message = parseError(error).message;
    if (firstFailure) {
      logger.error("[Upscale] Venice upscale failed", {
        ...firstFailure,
        retryDelayMs,
        recovered: false,
        replacementError: message,
      });
    } else {
      logger.error("[Upscale] Venice request failed", {
        model: providerModel,
        error: message,
      });
    }
    return fail({
      message: params.t("post.errors.upscaleFailed", { error: message }),
      errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
    });
  }
}
