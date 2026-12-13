import "server-only";

import { coreEnv } from "next-vibe/core/env";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  type ErrorResponseType,
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { Environment } from "next-vibe/env/env-util";
import { withHttpFailureSource } from "next-vibe/logger/security-event";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { agentEnv } from "../../env";
import type { MediaProviderAttempt } from "../../shared/media-tool-timing";
import { pollDelay } from "../../shared/poll-delay";
import { extractModelsLabJobId } from "../../shared/provider-job-id";
import { prepareInlineFrameImage } from "../../video-generation/providers/inline-frame-image";
import {
  modelsLabImageDimensions,
  parseAspectRatio,
  snapAspectRatio,
} from "../aspect-ratio";
import { scopedTranslation } from "../i18n";
import {
  classifyImageProviderError,
  ImageProviderFailureKind,
} from "../provider-error";

const modelsLabImageResponse = z.object({
  status: z.string(),
  id: z.union([z.number(), z.string()]).nullish(),
  eta: z
    .union([
      z.number(),
      z
        .string()
        .regex(/^\d+(?:\.\d+)?$/)
        .transform(Number),
    ])
    .pipe(z.number().nonnegative())
    .nullish()
    .catch(null),
  output: z
    .union([
      z.array(z.string()),
      z.string().transform((url) => (url ? [url] : [])),
    ])
    .nullish(),
  // The optional proxy field can have a different shape. Keep using the
  // documented output field when the proxy links cannot be read.
  proxy_links: z
    .union([z.array(z.string()), z.string()])
    .nullish()
    .catch(null),
  generationTime: z.number().nullish(),
  message: z.string().nullish().catch(null),
  code: z.string().nullish(),
  meta: z
    .object({
      model_id: z.string().nullish(),
      width: z.union([z.number(), z.string()]).nullish(),
      height: z.union([z.number(), z.string()]).nullish(),
    })
    .nullish()
    .catch(null),
});

type ModelsLabImageResponse = z.infer<typeof modelsLabImageResponse>;

interface ModelsLabImageModel {
  text: string;
  edit?: string;
  size?: "pixels" | "ratio" | "wan-pixels";
  version?: "v6";
  resolution?: "1K";
  editRatios?: readonly string[];
}

const MODELSLAB_IMAGE_API = "https://modelslab.com/api";
// The model catalog's per-model API examples specify each route and payload.
// V6 remains the documented route for the Z Image and Flux 1.1 models.
export const MODELSLAB_IMAGE_MODELS: ReadonlyMap<string, ModelsLabImageModel> =
  new Map([
    ["flux-pro-1.1", { text: "flux-pro-1.1", version: "v6", size: "pixels" }],
    [
      "flux-pro-1.1-ultra",
      // ModelsLab support confirmed v6 uses aspect_ratio for this model.
      { text: "flux-pro-1.1-ultra", version: "v6", size: "ratio" },
    ],
    ["z-image-base", { text: "z-image-base", version: "v6", size: "pixels" }],
    ["z-image-turbo", { text: "z-image-turbo", version: "v6", size: "pixels" }],
    ["flux-2-max", { text: "flux-2-max", edit: "flux-2-max", size: "pixels" }],
    ["flux-2-pro", { text: "flux-2-pro", edit: "flux-2-pro", size: "pixels" }],
    [
      "seedream-4.5",
      {
        text: "seedream-4.5",
        edit: "seedream-4.5-i2i",
        size: "ratio",
        editRatios: ["1:1", "4:3", "16:9", "9:16", "3:2", "2:3", "21:9"],
      },
    ],
    ["gen4_image", { text: "gen4_image", size: "ratio" }],
    ["wan-2.7-t2i", { text: "wan-2.7-t2i", size: "wan-pixels" }],
    [
      "gemini-3.1-t2i",
      {
        text: "gemini-3.1-t2i",
        edit: "gemini-3.1-i2i",
        size: "ratio",
        resolution: "1K",
      },
    ],
    [
      "nano-banana-pro",
      {
        text: "nano-banana-pro",
        edit: "nano-banana-pro",
        size: "ratio",
        resolution: "1K",
      },
    ],
  ]);

const POLL_INTERVAL_MS = coreEnv.NODE_ENV === Environment.TEST ? 50 : 3000;
const SLOW_JOB_POLL = 40;
const MAX_FAILED_POLLS = 40;
/** Pause before the single resubmit after a provider-side job failure. */
const RESUBMIT_DELAY_MS = coreEnv.NODE_ENV === Environment.TEST ? 10 : 2000;

/** ModelsLab's JSON error body on a non-2xx submit. */
const modelsLabErrorBody = z.object({
  status: z.string().nullish(),
  code: z.string().nullish(),
  message: z.string().nullish(),
});

function safeJson(text: string): z.core.util.JSONType | null {
  try {
    return z.json().parse(JSON.parse(text));
  } catch {
    return null;
  }
}

/**
 * ModelsLab's own upstream failed this job ("provider_error", e.g.
 * "BlackForestLabs API request failed"; a job that ends "failed" with
 * "Request failed, try new API call"). A fresh submit usually succeeds.
 * Content/validation refusals never match, they are final.
 */
function isProviderSideFailure(body: {
  status?: string | null;
  code?: string | null;
  message?: string | null;
}): boolean {
  // A content refusal arrives as code "provider_error" too; resubmitting
  // the same prompt only repeats it (prod 12-10 gq_8dcvC, wan-2.7-t2i).
  if (
    classifyImageProviderError(body.message ?? "") ===
    ImageProviderFailureKind.CONTENT_POLICY
  ) {
    return false;
  }
  return (
    body.code === "provider_error" ||
    body.status === "failed" ||
    /\btry (?:a )?new API call\b/i.test(body.message ?? "")
  );
}

type ModelsLabAttemptEvidence = {
  stage: "submit" | "poll";
  httpStatus: number;
  status: string | null;
  code: string | null;
  message: string | null;
  jobId: string | null;
  pollAttempt: number | null;
  elapsedMs: number;
};

type ModelsLabImageResult = {
  imageUrl: string;
  providerJobId?: string;
  submittedSize?: string;
  jobTiming: NonNullable<MediaProviderAttempt["jobTiming"]>;
};

type AttemptOutcome =
  | {
      kind: "done";
      result: ResponseType<ModelsLabImageResult>;
    }
  | {
      kind: "retryable";
      result: ResponseType<ModelsLabImageResult>;
      evidence: ModelsLabAttemptEvidence;
    };

export async function generateImageWithModelsLab(params: {
  providerModel: string;
  prompt: string;
  logger: EndpointLogger;
  locale: CountryLanguage;
  signal?: AbortSignal;
  aspectRatio?: string;
  inputMediaUrl?: string;
  onProviderJobId?: (providerJobId: string) => void;
  /** Fixture-aware fetch bound once per generation (see createFixtureFetch). */
  fetchImpl: typeof globalThis.fetch;
}): Promise<ResponseType<ModelsLabImageResult>> {
  const {
    providerModel,
    prompt,
    logger,
    locale,
    signal,
    aspectRatio,
    inputMediaUrl,
    onProviderJobId,
    fetchImpl,
  } = params;
  const { t } = scopedTranslation.scopedT(locale);

  const key = agentEnv.MODELSLAB_API_KEY;
  if (!key) {
    return fail({
      message: t("post.errors.apiKeyNotConfigured"),
      errorType: ErrorResponseTypes.BAD_REQUEST,
    });
  }

  const spec = MODELSLAB_IMAGE_MODELS.get(providerModel);
  if (!spec) {
    logger.error("[ModelsLab Image] No API route configured", {
      providerModel,
    });
    return fail({
      message: t("post.errors.generationFailed"),
      errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
    });
  }
  const modelId = inputMediaUrl ? spec.edit : spec.text;
  if (!modelId) {
    return fail({
      message: t("post.errors.modelNoReferenceImage", { model: providerModel }),
      errorType: ErrorResponseTypes.BAD_REQUEST,
    });
  }

  const apiBase = `${MODELSLAB_IMAGE_API}/${spec.version ?? "v7"}/images`;
  const endpoint = `${apiBase}/${spec.version === "v6" ? "text2img" : inputMediaUrl ? "image-to-image" : "text-to-image"}`;
  const ratio = inputMediaUrl
    ? snapAspectRatio(aspectRatio ?? "1:1", spec.editRatios)
    : (aspectRatio ?? "1:1");
  const ratioValue = parseAspectRatio(ratio) ?? 1;
  // Keep Wan near its default 1 MP area. Fixing the long side at 1024
  // would drop wide ratios below the upstream minimum of 768 × 768 pixels.
  const dimensions =
    spec.size === "wan-pixels"
      ? {
          width: Math.round(64 * Math.sqrt(ratioValue)) * 16,
          height: Math.round(64 / Math.sqrt(ratioValue)) * 16,
        }
      : (modelsLabImageDimensions(ratio, 512) ?? { width: 1024, height: 1024 });
  const pixelDimensions = spec.size === "pixels" || spec.size === "wan-pixels";
  const submittedSize = pixelDimensions
    ? `${dimensions.width}x${dimensions.height}`
    : spec.size === "ratio"
      ? ratio
      : undefined;
  const startedAt = performance.now();
  let transportStage:
    | "reference-upload"
    | "submit"
    | "poll-delay"
    | "poll"
    | "retry-delay" = "submit";
  let activeJobId: string | null = null;
  let activePollAttempt: number | null = null;
  let lastHttpStatus: number | null = null;
  const jobTiming: ModelsLabImageResult["jobTiming"] = {
    submitMs: 0,
    pollDelayMs: 0,
    pollRequestMs: 0,
    pollCount: 0,
    failedPollCount: 0,
    initialEtaSeconds: null,
    providerGenerationTime: null,
  };

  const aborted = (): ErrorResponseType =>
    withHttpFailureSource(
      logger,
      fail({
        message: t("post.errors.requestAborted"),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      }),
      "handler-result",
      "modelslab-request-aborted",
      {
        provider: "ModelsLab",
        providerModel,
        transportStage,
        providerJobId: activeJobId,
        pollAttempt: activePollAttempt,
        lastHttpStatus,
        callerSignalAborted: signal?.aborted === true,
        elapsedMs: Math.round(performance.now() - startedAt),
      },
    );

  logger.debug("[ModelsLab Image] Submitting generation request", {
    providerModel,
    modelId,
    endpoint,
    promptLength: prompt.length,
  });

  const completed = (
    response: ModelsLabImageResponse,
    submittedJobId?: string,
  ): ResponseType<ModelsLabImageResult> => {
    const reportedModel = response.meta?.model_id;
    if (reportedModel && reportedModel !== modelId) {
      logger.warn("[ModelsLab Image] Provider reported a different model", {
        requestedModel: modelId,
        reportedModel,
      });
      return fail({
        message: t("post.errors.generationFailed"),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }
    const proxy = response.proxy_links;
    const proxyUrl = typeof proxy === "string" ? proxy : proxy?.[0];
    const imageUrl = proxyUrl || response.output?.[0];
    if (!imageUrl) {
      logger.error("[ModelsLab Image] Completed response has no image URL", {
        providerModel,
        streamFailureEvidence: {
          submittedJobId: submittedJobId ?? null,
          reportedJobId: extractModelsLabJobId(response.id) ?? null,
          outputCount: response.output?.length ?? 0,
          proxyCount: Array.isArray(proxy) ? proxy.length : Number(!!proxy),
        },
      });
      return fail({
        message: t("post.errors.noImageUrl"),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }
    const providerJobId = extractModelsLabJobId(response.id) ?? submittedJobId;
    if (providerJobId && providerJobId !== submittedJobId) {
      onProviderJobId?.(providerJobId);
    }
    logger.debug("[ModelsLab Image] Image generated successfully", {
      requestedModel: modelId,
      reportedModel: reportedModel ?? null,
      providerJobId: providerJobId ?? null,
      generationTime: response.generationTime ?? null,
      width: response.meta?.width ?? null,
      height: response.meta?.height ?? null,
      latencyMs: Math.round(performance.now() - startedAt),
    });
    jobTiming.providerGenerationTime = response.generationTime ?? null;
    return success({ imageUrl, providerJobId, submittedSize, jobTiming });
  };

  /**
   * One submit + poll round. A provider-side failure of this job comes back
   * as "retryable" (logged by the caller once, with every attempt); anything
   * else is final and logged here as before.
   */
  const submitAndPoll = async (
    referenceUrl: string | undefined,
  ): Promise<AttemptOutcome> => {
    transportStage = "submit";
    activeJobId = null;
    activePollAttempt = null;
    lastHttpStatus = null;
    const submitStartedAt = performance.now();
    const submitResponse = await fetchImpl(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        key,
        model_id: modelId,
        prompt,
        ...(spec.version === "v6"
          ? { num_inference_steps: 30, samples: 1 }
          : {}),
        ...(pixelDimensions ? dimensions : {}),
        ...(spec.size === "ratio" ? { aspect_ratio: ratio } : {}),
        ...(spec.resolution ? { resolution: spec.resolution } : {}),
        ...(referenceUrl ? { init_image: [referenceUrl] } : {}),
      }),
      signal,
    });
    lastHttpStatus = submitResponse.status;

    if (!submitResponse.ok) {
      const errorText = await submitResponse.text();
      jobTiming.submitMs += Math.round(performance.now() - submitStartedAt);
      const failed = fail({
        message: t("post.errors.externalServiceError", { message: errorText }),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
      const body = modelsLabErrorBody.safeParse(safeJson(errorText));
      if (
        submitResponse.status >= 500 ||
        (body.success && isProviderSideFailure(body.data))
      ) {
        return {
          kind: "retryable",
          result: failed,
          evidence: {
            stage: "submit",
            httpStatus: submitResponse.status,
            status: body.success ? (body.data.status ?? null) : null,
            code: body.success ? (body.data.code ?? null) : null,
            message: body.success
              ? (body.data.message ?? null)
              : errorText.slice(0, 500),
            jobId: null,
            pollAttempt: null,
            elapsedMs: Math.round(performance.now() - startedAt),
          },
        };
      }
      if (
        body.success &&
        classifyImageProviderError(body.data.message ?? "") ===
          ImageProviderFailureKind.CONTENT_POLICY
      ) {
        // The provider refused this prompt; the repository answers with the
        // content-refusal copy (same as the OpenRouter "Request refused").
        logger.info("[ModelsLab Image] Request refused", {
          providerModel,
          status: submitResponse.status,
          code: body.data.code ?? null,
          message: body.data.message ?? null,
        });
        return { kind: "done", result: failed };
      }
      logger.error("[ModelsLab Image] Failed to submit request", {
        providerModel,
        status: submitResponse.status,
        error: errorText,
      });
      return { kind: "done", result: failed };
    }

    const result = modelsLabImageResponse.parse(await submitResponse.json());
    jobTiming.submitMs += Math.round(performance.now() - submitStartedAt);
    const submittedJobId = extractModelsLabJobId(
      result.id,
      undefined,
      submitResponse.headers,
    );
    if (submittedJobId) {
      activeJobId = /^[a-z0-9_.:-]{1,160}$/i.test(submittedJobId)
        ? submittedJobId
        : null;
      onProviderJobId?.(submittedJobId);
    }

    if (result.status === "success") {
      return { kind: "done", result: completed(result, submittedJobId) };
    }

    if (
      result.status === "processing" &&
      (typeof result.id === "number" || result.id)
    ) {
      const fetchUrl = `${apiBase}/fetch/${encodeURIComponent(result.id)}`;
      logger.debug("[ModelsLab Image] Request queued, polling", {
        id: result.id,
      });

      let lastResponse: Response = submitResponse;
      let failedPolls = 0;
      let lastEta = result.eta ?? null;
      jobTiming.initialEtaSeconds ??= lastEta;
      let reportedSlowJob = false;
      for (let attempt = 1; ; attempt++) {
        transportStage = "poll-delay";
        activePollAttempt = attempt;
        const delayStartedAt = performance.now();
        await pollDelay(POLL_INTERVAL_MS, lastResponse, signal);
        jobTiming.pollDelayMs += Math.round(performance.now() - delayStartedAt);
        if (signal?.aborted) {
          return {
            kind: "done",
            result: aborted(),
          };
        }
        transportStage = "poll";
        jobTiming.pollCount++;
        const pollStartedAt = performance.now();
        const pollResponse = await fetchImpl(fetchUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key }),
          signal,
        });
        lastHttpStatus = pollResponse.status;
        lastResponse = pollResponse;

        if (!pollResponse.ok) {
          failedPolls++;
          jobTiming.failedPollCount++;
          jobTiming.pollRequestMs += Math.round(performance.now() - pollStartedAt);
          const { status } = pollResponse;
          if (
            status >= 400 &&
            status < 500 &&
            status !== 408 &&
            status !== 429
          ) {
            logger.error("[ModelsLab Image] Poll request rejected", {
              providerModel,
              modelId,
              submittedJobId: submittedJobId ?? null,
              httpStatus: status,
              attempt,
              elapsedMs: Math.round(performance.now() - startedAt),
            });
            return {
              kind: "done",
              result: fail({
                message: t("post.errors.externalServiceError", {
                  message: `HTTP ${status}`,
                }),
                errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
              }),
            };
          }
          if (failedPolls >= MAX_FAILED_POLLS) {
            logger.error("[ModelsLab Image] Could not confirm the job status", {
              providerModel,
              modelId,
              submittedJobId: submittedJobId ?? null,
              pollAttempts: attempt,
              failedPolls,
              lastPollHttpStatus: status,
              lastEtaSeconds: lastEta,
              elapsedMs: Math.round(performance.now() - startedAt),
            });
            return {
              kind: "done",
              result: fail({
                message: t("post.errors.externalServiceError", {
                  message: `HTTP ${status}`,
                }),
                errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
              }),
            };
          }
          logger.debug("[ModelsLab Image] Poll request failed, retrying", {
            status,
            attempt,
          });
          continue;
        }

        const pollResult = modelsLabImageResponse.parse(
          await pollResponse.json(),
        );
        jobTiming.pollRequestMs += Math.round(performance.now() - pollStartedAt);
        lastEta = pollResult.eta ?? lastEta;

        if (pollResult.status === "success") {
          return {
            kind: "done",
            result: completed(pollResult, submittedJobId),
          };
        }

        if (pollResult.status !== "processing") {
          const failed = fail({
            message: pollResult.message
              ? t("post.errors.externalServiceError", {
                  message: pollResult.message,
                })
              : t("post.errors.generationFailed"),
            errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
          });
          const evidence: ModelsLabAttemptEvidence = {
            stage: "poll",
            httpStatus: pollResponse.status,
            status: pollResult.status,
            code: pollResult.code ?? null,
            message: pollResult.message ?? null,
            jobId:
              extractModelsLabJobId(pollResult.id) ?? submittedJobId ?? null,
            pollAttempt: attempt,
            elapsedMs: Math.round(performance.now() - startedAt),
          };
          if (isProviderSideFailure(pollResult)) {
            return { kind: "retryable", result: failed, evidence };
          }
          logger.warn("[ModelsLab Image] Generation failed while polling", {
            providerModel,
            status: pollResult.status,
            streamFailureEvidence: {
              submittedJobId: submittedJobId ?? null,
              reportedJobId: extractModelsLabJobId(pollResult.id) ?? null,
              httpStatus: pollResponse.status,
              elapsedMs: evidence.elapsedMs,
            },
            code: pollResult.code ?? null,
            message: pollResult.message ?? null,
            attempt,
          });
          return { kind: "done", result: failed };
        }

        // A processing response confirms the same job is still pending.
        // The former cap only marks when to report slowness.
        if (attempt >= SLOW_JOB_POLL && !reportedSlowJob) {
          reportedSlowJob = true;
          logger.warn(
            "[ModelsLab Image] Job still processing after the poll window",
            {
              providerModel,
              modelId,
              submittedJobId: submittedJobId ?? null,
              pollAttempts: attempt,
              failedPolls,
              lastPollHttpStatus: pollResponse.status,
              lastEtaSeconds: lastEta,
              elapsedMs: Math.round(performance.now() - startedAt),
              pollingContinues: true,
            },
          );
        }
      }
    }

    const rejected = fail({
      message: result.message
        ? t("post.errors.externalServiceError", { message: result.message })
        : t("post.errors.generationFailed"),
      errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
    });
    if (isProviderSideFailure(result)) {
      return {
        kind: "retryable",
        result: rejected,
        evidence: {
          stage: "submit",
          httpStatus: submitResponse.status,
          status: result.status,
          code: result.code ?? null,
          message: result.message ?? null,
          jobId: submittedJobId ?? null,
          pollAttempt: null,
          elapsedMs: Math.round(performance.now() - startedAt),
        },
      };
    }
    // Error response
    logger.warn("[ModelsLab Image] Provider rejected the request", {
      providerModel,
      status: result.status,
      code: result.code ?? null,
      message: result.message ?? null,
    });
    return { kind: "done", result: rejected };
  };

  try {
    let referenceUrl = inputMediaUrl;
    if (referenceUrl?.startsWith("data:")) {
      transportStage = "reference-upload";
      // V7 validates each init_image entry as a URL. Stage browser uploads
      // and private attachment bytes with ModelsLab's temporary upload API.
      // Private generated images arrive as inline WebP; the temporary upload
      // API takes PNG/JPEG (the video adapter normalizes the same way).
      const uploadDataUri = await prepareInlineFrameImage(
        referenceUrl,
        logger,
        "[ModelsLab Image] WebP reference conversion failed",
      );
      const uploadResponse = await fetchImpl(
        `${MODELSLAB_IMAGE_API}/v6/base64_to_url`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key, base64_string: uploadDataUri }),
          signal,
        },
      );
      lastHttpStatus = uploadResponse.status;
      const uploadText = await uploadResponse.text();
      let uploaded:
        | ReturnType<typeof modelsLabImageResponse.safeParse>
        | undefined;
      if (uploadResponse.ok) {
        try {
          uploaded = modelsLabImageResponse.safeParse(JSON.parse(uploadText));
        } catch {
          uploaded = undefined;
        }
      }
      const url =
        uploaded?.success && uploaded.data.status === "success"
          ? uploaded.data.output?.[0]
          : undefined;
      if (!url || !/^https?:\/\//.test(url)) {
        // HTTP 200 with a non-success body was the 12-09 16:32 shape; the
        // provider's own status/message names why it refused the image.
        logger.warn("[ModelsLab Image] Reference upload failed", {
          status: uploadResponse.status,
          providerModel,
          providerStatus: uploaded?.success ? uploaded.data.status : null,
          providerCode: uploaded?.success ? (uploaded.data.code ?? null) : null,
          providerMessage: uploaded?.success
            ? (uploaded.data.message ?? null)
            : uploadText.slice(0, 300),
          outputCount: uploaded?.success
            ? (uploaded.data.output?.length ?? 0)
            : null,
          mimeType: referenceUrl.slice(5, referenceUrl.indexOf(";")),
          uploadedMimeType: uploadDataUri.slice(5, uploadDataUri.indexOf(";")),
          base64Chars: referenceUrl.length,
        });
        return fail({
          message: t("post.errors.referenceUnavailable"),
          errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
        });
      }
      referenceUrl = url;
    }

    const first = await submitAndPoll(referenceUrl);
    if (first.kind === "done") {
      return first.result;
    }
    if (signal?.aborted) {
      return aborted();
    }
    // "provider_error" / "Request failed, try new API call" is ModelsLab's
    // upstream (e.g. BlackForestLabs) failing this one job, not our request:
    // a fresh submit usually works (prod 2026-11-29, flux-pro-1.1). Nothing
    // is billed for a failed attempt (the repository bills only a stored
    // image), so the retry costs the user nothing.
    transportStage = "retry-delay";
    await new Promise<void>((resolve) => {
      setTimeout(resolve, RESUBMIT_DELAY_MS);
    });
    if (signal?.aborted) {
      return aborted();
    }
    const second = await submitAndPoll(referenceUrl);
    const attempts = [first.evidence];
    if (second.kind === "done") {
      if (second.result.success) {
        logger.info("[ModelsLab Image] Recovered after resubmitting", {
          providerModel,
          outcome: "recovered-via-retry",
          attempts,
        });
      }
      return second.result;
    }
    attempts.push(second.evidence);
    logger.error("[ModelsLab Image] Generation failed after retry", {
      providerModel,
      outcome: "exhausted",
      // No other provider serves this model on this instance: the model
      // definition's alternative routes are picked by the repository.
      attempts,
      elapsedMs: Math.round(performance.now() - startedAt),
    });
    return second.result;
  } catch (error) {
    if (signal?.aborted) {
      return aborted();
    }
    const errorMessage = parseError(error).message;
    logger.error("[ModelsLab Image] Request failed", { error: errorMessage });
    return fail({
      message: t("post.errors.requestFailed", { message: errorMessage }),
      errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
    });
  }
}
