/**
 * NanoGPT Provider
 * OpenAI-compatible aggregator (https://api.nano-gpt.com/api/v1) serving
 * uncensored / abliterated open-weight models (GLM 5.3, DeepSeek V4.1, …).
 * Native tool calling + streamed usage are supported upstream, so unlike the
 * prompt-engineered providers (Venice, Gab, FreedomGPT) the request passes
 * through untouched.
 *
 * Uses the OpenAI-compatible chat model (not OpenAI's): NanoGPT models are
 * reasoning models that stream a `reasoning` / `reasoning_content` delta
 * before `content`. Only the compatible model surfaces those as
 * reasoning-delta parts (OpenAI's chat model drops them), and it does not run
 * OpenAI's strict-schema normalisation that strips JSON Schema `propertyNames`
 * from tool schemas. No max output tokens is sent (the loop never sets one),
 * so reasoning cannot starve the final content on our side.
 */

import "server-only";

import {
  OpenAICompatibleChatLanguageModel,
  type OpenAICompatibleErrorData,
  type ProviderErrorStructure,
} from "@ai-sdk/openai-compatible";
import { safeParseJSON } from "@ai-sdk/provider-utils";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import type { EndpointLogger, LoggerMetadata } from "next-vibe/logger/types";
import { z } from "zod";

import { agentEnv } from "../../env";
import { ApiProvider } from "../../models/models";
import {
  readNanoGptRequestId,
  recordNanoGptRequest,
} from "../provider-costs/nano-gpt-receipts";
import { parseModelFamilyRestriction } from "./content-refusal-failover";
import { GARBLED_REPLACE_HEADER } from "./openrouter/garbled-guard";
import { applyClientCache, isJsonRecord } from "./openrouter/routing";
import {
  activeProviderAccountHold,
  activeProviderFamilyHold,
  PROVIDER_BALANCE_REPROBE_MS,
  PROVIDER_FAMILY_REPROBE_MS,
  type ProviderAccountHold,
  providerAccountHoldRetryAfterSeconds,
  recordProviderAccountHold,
  recordProviderFamilyHold,
  recordRouteStall,
  ROUTE_STALL_HOLD_MS,
} from "./route-stall-breaker";
import { logProviderRequest } from "./shared/debug-file-logger";
import { fileToolRepetitionPrompt } from "./shared/file-tool-repetition";
import type { ClientPromptCache } from "./shared/prompt-cache";
import { withBufferedToolCalls } from "./shared/tool-call-delta-buffer";
import { nanoGptCostExtractor } from "./shared/upstream-cost";
import {
  summarizeUpstreamError,
  upstreamErrorResponse,
} from "./shared/upstream-error";

const NANO_GPT_BASE_URL = "https://api.nano-gpt.com/api/v1";

function nanoGptRetryDelayMs(headers: Headers): number {
  const retryAfterMs = Number.parseFloat(headers.get("retry-after-ms") ?? "");
  const retryAfter = headers.get("retry-after") ?? "";
  const seconds = Number.parseFloat(retryAfter);
  return Number.isFinite(retryAfterMs)
    ? retryAfterMs
    : Number.isFinite(seconds)
      ? seconds * 1000
      : Date.parse(retryAfter) - Date.now();
}

const nanoGptErrorStructure = {
  errorSchema: z.object({
    error: z.object({
      message: z.string(),
      type: z.string().nullish(),
      param: z.json().nullish(),
      code: z.union([z.string(), z.number()]).nullish(),
    }),
  }),
  errorToMessage: ({ error }): string => error.message,
  isRetryable: (response, error): boolean =>
    nanoGptRetriesStatus(
      response.status,
      response.headers,
      error?.error.type === "upstream_html_error",
      error?.error.code === "upstream_rate_limited",
    ),
} satisfies ProviderErrorStructure<OpenAICompatibleErrorData>;

/**
 * Whether the AI SDK sends this failed request again (the errorStructure
 * above decides it). The fetch wrapper uses the same answer to tell a
 * failed attempt from a failed request.
 */
function nanoGptRetriesStatus(
  status: number,
  headers: Headers,
  htmlEdgeError: boolean,
  upstreamRateLimited = false,
): boolean {
  if (status !== 429 && status !== 502 && status !== 503) {
    return status === 408 || status === 409 || status >= 500;
  }
  // At 60 seconds the SDK switches from Retry-After to its own short backoff.
  // Return the original refusal when NanoGPT requests a longer wait.
  // Retry-After alone does not establish a quota shared by fresh requests.
  if (status === 429 && htmlEdgeError) {
    return true;
  }
  const delayMs = nanoGptRetryDelayMs(headers);
  if (
    status === 429 &&
    upstreamRateLimited &&
    (!Number.isFinite(delayMs) || delayMs < 0)
  ) {
    // The upstream explicitly throttled this model without a retry time.
    // The SDK's short default backoff repeated the same refusal three times.
    return false;
  }
  return !Number.isFinite(delayMs) || delayMs < 60_000;
}

/** The AI SDK's default maxRetries (2) gives each request three attempts; no
 *  NanoGPT caller overrides it. */
const SDK_ATTEMPTS_PER_REQUEST = 3;
/**
 * The SDK waits at most 60 s before a retry (Retry-After under 60 s, else
 * 2 s / 4 s backoff). A held failure whose retry has not started by then
 * belongs to a caller that does not retry: it is logged, never dropped.
 * Only the log row waits; the request itself is untouched.
 */
const RETRY_ARRIVAL_GRACE_MS = 65_000;

/** One failed NanoGPT attempt: its full log row and the part kept per retry. */
interface FailedAttempt {
  metadata: { [key: string]: LoggerMetadata };
  summary: {
    status: number;
    upstreamErrorCode: string | null;
    retryAfter: string | null;
    providerRequestId: string | null;
  };
}

const nanoGptModelUnavailableSchema = z.object({
  error: z.object({
    type: z.literal("service_unavailable"),
    code: z.enum(["model_temporarily_unavailable", "all_fallbacks_failed"]),
  }),
});

/**
 * NanoGPT's upstream refused the prompt under its content rules
 * ("Your prompt was blocked by safety filters", 400 content_policy_violation).
 */
const nanoGptContentPolicySchema = z.object({
  error: z.object({
    code: z.literal("content_policy_violation"),
  }),
});

const nanoGptInvalidRequestSchema = z.object({
  error: z.object({
    type: z.literal("invalid_request_error"),
    code: z.literal("invalid_request_error"),
    param: z
      .enum(["messages", "model", "tools", "tool_choice", "max_tokens"])
      .nullish()
      .catch(null),
  }),
});

const nanoGptRequestErrorCodeSchema = z.object({
  error: z.object({
    code: z.enum([
      "api_key_usd_limit",
      "rate_limit_exceeded",
      "upstream_rate_limited",
      "model_overloaded",
      "empty_response",
    ]),
  }),
});

/**
 * Our API key's own daily spend cap (429 `api_key_usd_limit`, prod
 * 2026-12-08 18:53 UTC: "$30.08 / $30.00 limit. Resets at midnight UTC").
 * Every model on the key is refused until `resets_at`.
 */
const nanoGptSpendCapSchema = z.object({
  error: z.object({
    code: z.literal("api_key_usd_limit"),
    budget: z
      .object({
        resets_at: z.string().nullish(),
        limit: z.number().nullish(),
        spent: z.number().nullish(),
      })
      .nullish()
      .catch(null),
  }),
  resetAt: z.number().nullish().catch(null),
});

/**
 * Our prepaid account balance cannot cover the request's reservation (402
 * `insufficient_balance`, prod 2026-12-08 17:13: available $2.81, required
 * $2.83 incl. 4000 reserved output tokens). Auto top-up refills it.
 */
const nanoGptInsufficientBalanceSchema = z.object({
  code: z.literal("insufficient_balance"),
  availableBalance: z.number().nullish().catch(null),
  requiredBalance: z.number().nullish().catch(null),
});

/** When the provider said the spend cap resets (ms epoch), else NaN. */
function spendCapResetAt(
  cap: z.infer<typeof nanoGptSpendCapSchema>,
  headers: Headers,
): number {
  const fromBudget = Date.parse(cap.error.budget?.resets_at ?? "");
  if (Number.isFinite(fromBudget)) {
    return fromBudget;
  }
  if (typeof cap.resetAt === "number" && Number.isFinite(cap.resetAt)) {
    return cap.resetAt;
  }
  const delayMs = nanoGptRetryDelayMs(headers);
  return Number.isFinite(delayMs) ? Date.now() + delayMs : NaN;
}

/** The recorded account refusal, answered locally while the hold runs. */
function heldRefusalResponse(
  hold: Pick<ProviderAccountHold, "until" | "heldAt" | "refusal">,
): Response {
  const headers = new Headers({
    "retry-after": String(providerAccountHoldRetryAfterSeconds(hold)),
  });
  if (hold.refusal.contentType) {
    headers.set("content-type", hold.refusal.contentType);
  }
  return new Response(hold.refusal.body, {
    status: hold.refusal.status,
    statusText: hold.refusal.statusText,
    headers,
  });
}

const nanoGptRequestSchema = z.object({
  model: z.string(),
  messages: z.array(
    z.object({
      role: z.string(),
      content: z
        .union([
          z.string(),
          z.array(
            z.object({
              type: z.string(),
              image_url: z
                .object({ url: z.string() })
                .optional()
                .catch(undefined),
              video_url: z
                .object({ url: z.string() })
                .optional()
                .catch(undefined),
            }),
          ),
        ])
        .nullish(),
    }),
  ),
  tools: z.array(z.object({})).optional(),
  max_tokens: z.number().optional(),
  max_completion_tokens: z.number().optional(),
  tool_choice: z.json().optional(),
  reasoning: z.json().optional(),
  reasoning_effort: z.string().optional(),
  temperature: z.number().optional(),
});

/**
 * Which optional features a request carried (no content): tools, images,
 * output cap, reasoning knobs, size. Enough to bisect a bare 400.
 */
async function describeRequestShape(
  body: BodyInit | null | undefined,
): Promise<{
  model: string | undefined;
  requestShape: Record<string, string | number | boolean> | null;
  imageTransportCounts?: {
    remote: number;
    inline: number;
    other: number;
    textDataUris: number;
    textImageUrls: number;
    textMarkdownImages: number;
    textImageRoles: string;
  };
  inlineImageShape?: {
    mediaTypes: string[];
    maxEncodedChars: number;
  };
  inlineVideoShape?: {
    remote: number;
    inline: number;
    other: number;
    mediaTypes: string[];
    maxEncodedChars: number;
  };
}> {
  if (typeof body !== "string") {
    return { model: undefined, requestShape: null };
  }
  const parsed = await safeParseJSON({
    text: body,
    schema: nanoGptRequestSchema,
  });
  if (!parsed.success) {
    return {
      model: undefined,
      requestShape: { chars: body.length, parsed: false },
    };
  }
  const request = parsed.value;
  const multipart = request.messages.flatMap(({ content }) =>
    Array.isArray(content) ? [content] : [],
  );
  // NanoGPT answers "does not support image inputs" for text-only models
  // even when no image part is on the wire (prod 2026-11-27: 0 images, 0
  // multipart messages, 12-13 tool messages). Count image references inside
  // plain text per role so the next rejection names what it reacted to.
  const textImageRefs = { dataUris: 0, imageUrls: 0, markdownImages: 0 };
  const textImageRoles = new Set<string>();
  for (const message of request.messages) {
    if (typeof message.content !== "string") {
      continue;
    }
    const dataUris = (message.content.match(/data:image\//gi) ?? []).length;
    const imageUrls = (
      message.content.match(
        /https?:\/\/[^\s"')\]]+\.(?:png|jpe?g|webp|gif|avif|bmp)(?:\?[^\s"')\]]*)?/gi,
      ) ?? []
    ).length;
    const markdownImages = (message.content.match(/!\[[^\]]*\]\(/g) ?? [])
      .length;
    textImageRefs.dataUris += dataUris;
    textImageRefs.imageUrls += imageUrls;
    textImageRefs.markdownImages += markdownImages;
    if (dataUris + imageUrls + markdownImages > 0) {
      textImageRoles.add(message.role);
    }
  }
  const parts = multipart.flat();
  const images = parts.filter(({ type }) => type === "image_url");
  const imageTransportCounts = { remote: 0, inline: 0, other: 0 };
  const inlineImageTypes = new Set<string>();
  let maxInlineImageChars = 0;
  for (const image of images) {
    const url = image.image_url?.url ?? "";
    if (/^https?:\/\//i.test(url)) {
      imageTransportCounts.remote++;
    } else if (/^data:/i.test(url)) {
      imageTransportCounts.inline++;
      const encodedImage =
        /^data:(image\/(?:png|jpe?g|gif|webp|avif|bmp|heic|heif));base64,/i.exec(
          url,
        );
      inlineImageTypes.add(
        encodedImage?.[1]?.toLowerCase() ?? "other-data-uri",
      );
      if (encodedImage) {
        maxInlineImageChars = Math.max(
          maxInlineImageChars,
          url.length - encodedImage[0].length,
        );
      }
    } else {
      imageTransportCounts.other++;
    }
  }
  const videos = parts.filter(({ type }) => type === "video_url");
  const videoTransportCounts = { remote: 0, inline: 0, other: 0 };
  const inlineVideoTypes = new Set<string>();
  let maxInlineVideoChars = 0;
  for (const video of videos) {
    const url = video.video_url?.url ?? "";
    if (/^https?:\/\//i.test(url)) {
      videoTransportCounts.remote++;
    } else if (/^data:/i.test(url)) {
      videoTransportCounts.inline++;
      const encodedVideo =
        /^data:(video\/(?:mp4|webm|quicktime|x-matroska|ogg|mpeg));base64,/i.exec(
          url,
        );
      inlineVideoTypes.add(
        encodedVideo?.[1]?.toLowerCase() ?? "other-data-uri",
      );
      if (encodedVideo) {
        maxInlineVideoChars = Math.max(
          maxInlineVideoChars,
          url.length - encodedVideo[0].length,
        );
      }
    } else {
      videoTransportCounts.other++;
    }
  }
  return {
    model: request.model,
    // Kept in this key: it stays outside the error fingerprint.
    imageTransportCounts: {
      ...imageTransportCounts,
      textDataUris: textImageRefs.dataUris,
      textImageUrls: textImageRefs.imageUrls,
      textMarkdownImages: textImageRefs.markdownImages,
      textImageRoles: [...textImageRoles].join(","),
    },
    inlineImageShape: {
      mediaTypes: [...inlineImageTypes].toSorted(),
      maxEncodedChars: maxInlineImageChars,
    },
    ...(videos.length > 0 && {
      inlineVideoShape: {
        ...videoTransportCounts,
        mediaTypes: [...inlineVideoTypes].toSorted(),
        maxEncodedChars: maxInlineVideoChars,
      },
    }),
    requestShape: {
      chars: body.length,
      parsed: true,
      messages: request.messages.length,
      tools: request.tools?.length ?? 0,
      toolMessages: request.messages.filter(({ role }) => role === "tool")
        .length,
      multipartMessages: multipart.length,
      textOnlyMultipartMessages: multipart.filter(
        (content) =>
          content.length > 0 && content.every(({ type }) => type === "text"),
      ).length,
      images: images.length,
      audio: parts.filter(({ type }) => type === "input_audio").length,
      video: parts.filter(({ type }) => type === "video_url").length,
      files: parts.filter(({ type }) => type === "file").length,
      maxTokens: request.max_completion_tokens ?? request.max_tokens ?? "none",
      toolChoice: request.tool_choice !== undefined,
      reasoning:
        request.reasoning !== undefined ||
        request.reasoning_effort !== undefined,
      temperature: request.temperature !== undefined,
    },
  };
}

function nanoGptHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    // eslint-disable-next-line i18next/no-literal-string
    Authorization: `Bearer ${agentEnv.NANO_GPT_API_KEY}`,
  };
}

/**
 * Create a NanoGPT provider compatible with the AI SDK.
 */
export function createNanoGPT(
  logger: EndpointLogger,
  // Explicit fetch — the fixture engine binds record/replay per execution
  // chain (createFixtureFetch); plain live fetch otherwise. Never global.
  fetchImpl: typeof globalThis.fetch,
  clientCache?: ClientPromptCache,
  catalogModelId?: string,
): {
  chat: (modelId: string) => OpenAICompatibleChatLanguageModel;
  /**
   * One streamed chat-completions request outside the AI SDK, through the
   * same wrapper as `chat()` (account holds, error logs, tool-call buffer,
   * stall breaker). Used by a mid-stream route failover (route-failover.ts).
   */
  chatCompletionRequest: (
    modelId: string,
    body: string,
    signal: AbortSignal | null | undefined,
  ) => Promise<Response>;
} {
  const createFetch = (
    requestModel: string,
  ): ((input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) => {
    const fetchAttempt = async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ): Promise<Response> => {
      const startedAt = new Date();
      const response = await fetchImpl(input, init);
      const receiptId = readNanoGptRequestId(
        response.headers.get("x-request-id"),
      );
      if (!response.ok || receiptId === undefined) {
        return response;
      }
      recordNanoGptRequest(
        receiptId,
        catalogModelId,
        requestModel,
        response.status,
        startedAt,
        logger,
      );
      // The response body id is a completion id. Use the billing header for
      // the SDK's non-streaming response and for callers that stop mid-stream.
      const headers = new Headers(response.headers);
      headers.set("x-generation-id", receiptId);
      return new Response(response.body, {
        headers,
        status: response.status,
        statusText: response.statusText,
      });
    };
    // Failed attempts the SDK is still retrying. The SDK retries a request by
    // calling this fetch again, so they live out here. A retry that succeeds
    // makes them an outcome; prod 12-07 (ORo-ma 429 at 12:40:41, MWoRZJ 503
    // at 17:15:38): both turns answered seconds later, yet every failed
    // attempt was its own error row (NanoGPT 429s: 209 rows in 7 days).
    let heldFailures: FailedAttempt[] = [];
    let retryArrivalTimer: ReturnType<typeof setTimeout> | undefined;
    const logFailedRequest = (
      attempt: FailedAttempt,
      ending:
        | "retries-exhausted"
        | "not-retried"
        | "request-aborted"
        | "retry-not-started"
        | "retry-without-response",
    ): void => {
      clearTimeout(retryArrivalTimer);
      logger.error("[NanoGPT] API Error", {
        ...attempt.metadata,
        recovered: false,
        retryEvidence: {
          failedAttempts: heldFailures.length + 1,
          ending,
          earlierAttempts: heldFailures.map(({ summary }) => ({ ...summary })),
        },
      });
      heldFailures = [];
    };
    const holdOrLogFailure = (
      attempt: FailedAttempt,
      retried: boolean,
      signal: AbortSignal | null | undefined,
    ): void => {
      if (!retried || signal?.aborted) {
        logFailedRequest(
          attempt,
          signal?.aborted ? "request-aborted" : "not-retried",
        );
        return;
      }
      if (heldFailures.length + 1 >= SDK_ATTEMPTS_PER_REQUEST) {
        logFailedRequest(attempt, "retries-exhausted");
        return;
      }
      heldFailures.push(attempt);
      clearTimeout(retryArrivalTimer);
      const arrivalTimer = setTimeout(() => {
        const last = heldFailures.pop();
        if (last) {
          logFailedRequest(last, "retry-not-started");
        }
      }, RETRY_ARRIVAL_GRACE_MS);
      // Never keep a process alive just to log a held failure.
      unrefTimer(arrivalTimer);
      retryArrivalTimer = arrivalTimer;
      // A stop during the retry wait ends the request without another
      // attempt: the failure stays an error.
      signal?.addEventListener(
        "abort",
        () => {
          const last = heldFailures.pop();
          if (last) {
            logFailedRequest(last, "request-aborted");
          }
        },
        { once: true },
      );
    };
    return async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ): Promise<Response> => {
      let replaceVisibleRequested = false;
      if (clientCache && typeof init?.body === "string") {
        const parsed = await safeParseJSON({
          text: init.body,
          schema: z.json(),
        });
        if (parsed.success && isJsonRecord(parsed.value)) {
          applyClientCache(parsed.value, clientCache);
          init = { ...init, body: JSON.stringify(parsed.value) };
        }
      }
      if (init?.headers) {
        // Internal opt-in header (chat loop): never sent upstream.
        const outgoing = new Headers(init.headers);
        if (outgoing.has(GARBLED_REPLACE_HEADER)) {
          replaceVisibleRequested =
            outgoing.get(GARBLED_REPLACE_HEADER) === "1";
          outgoing.delete(GARBLED_REPLACE_HEADER);
          init = { ...init, headers: outgoing };
        }
      }
      // Our account is refused for every model right now (spend cap until
      // its reset, balance until the re-probe): answer from the recorded
      // refusal instead of sending a request the provider will refuse.
      const accountHold = activeProviderAccountHold(ApiProvider.NANO_GPT);
      if (accountHold) {
        clearTimeout(retryArrivalTimer);
        heldFailures = [];
        logger.info(OperationalOutcome.PROVIDER_ACCOUNT_HOLD_REFUSAL, {
          provider: "NanoGPT",
          source: "provider-request",
          model: requestModel,
          holdReason: accountHold.reason,
          retryAfterSeconds: providerAccountHoldRetryAfterSeconds(accountHold),
        });
        return heldRefusalResponse(accountHold);
      }
      // The provider paused this model's family for our account until a
      // stated time: answer from the recorded refusal (the chat and
      // compaction failover moves the request to the model's next route).
      const familyHold = activeProviderFamilyHold(
        ApiProvider.NANO_GPT,
        requestModel,
      );
      if (familyHold) {
        clearTimeout(retryArrivalTimer);
        heldFailures = [];
        logger.info(OperationalOutcome.PROVIDER_ACCOUNT_HOLD_REFUSAL, {
          provider: "NanoGPT",
          source: "provider-request",
          model: requestModel,
          holdReason: "model-family-restricted",
          family: familyHold.family,
          heldUntil: new Date(familyHold.until).toISOString(),
        });
        return heldRefusalResponse(familyHold);
      }
      if (typeof init?.body === "string") {
        logProviderRequest("nano-gpt", init.body);
      }
      // The SDK's retry of a held failure has started.
      clearTimeout(retryArrivalTimer);
      const attemptStartedAt = performance.now();
      const pending = fetchAttempt(input, init);
      // A transport failure still rejects to the SDK and the loop; the
      // earlier HTTP failure of this request is logged here.
      pending.catch(() => {
        const last = heldFailures.pop();
        if (last) {
          logFailedRequest(last, "retry-without-response");
        }
      });
      const response = await pending;
      if (!response.ok) {
        const attemptElapsedMs = Math.round(
          performance.now() - attemptStartedAt,
        );
        const upstreamError = summarizeUpstreamError(
          "NanoGPT",
          response.status,
          response.headers,
          await response.text(),
        );
        const requestEvidence = await describeRequestShape(init?.body);
        const { inlineImageShape, inlineVideoShape, ...requestShapeEvidence } =
          requestEvidence;
        const modelUnavailable =
          response.status === 503 && !upstreamError.isHtmlPage
            ? await safeParseJSON({
                text: upstreamError.body,
                schema: nanoGptModelUnavailableSchema,
              })
            : undefined;
        if (modelUnavailable?.success) {
          // The supplier can reject several SDK attempts for the same model.
          // Keep the request and retry evidence outside the outage fingerprint.
          holdOrLogFailure(
            {
              summary: {
                status: response.status,
                upstreamErrorCode: modelUnavailable.value.error.code,
                retryAfter: response.headers.get("retry-after"),
                providerRequestId: response.headers.get("x-request-id"),
              },
              metadata: {
                status: response.status,
                upstreamResponseKind: "api",
                upstreamErrorCode: modelUnavailable.value.error.code,
                model: requestEvidence.model,
                providerStepEvidence: {
                  providerRequestId: response.headers.get("x-request-id"),
                  cfRay: upstreamError.cfRay,
                  retryAfter: response.headers.get("retry-after"),
                  retryAfterMs: response.headers.get("retry-after-ms"),
                  attemptElapsedMs,
                  requestShape: requestEvidence.requestShape,
                  imageTransportCounts: requestEvidence.imageTransportCounts,
                  ...(inlineVideoShape && { inlineVideoShape }),
                },
              },
            },
            nanoGptRetriesStatus(
              response.status,
              response.headers,
              upstreamError.isHtmlPage,
            ),
            init?.signal,
          );
          return upstreamErrorResponse(response, upstreamError);
        }
        const spendCap =
          response.status === 429 && !upstreamError.isHtmlPage
            ? await safeParseJSON({
                text: upstreamError.body,
                schema: nanoGptSpendCapSchema,
              })
            : undefined;
        const insufficientBalance =
          response.status === 402 && !upstreamError.isHtmlPage
            ? await safeParseJSON({
                text: upstreamError.body,
                schema: nanoGptInsufficientBalanceSchema,
              })
            : undefined;
        const capResetAt = spendCap?.success
          ? spendCapResetAt(spendCap.value, response.headers)
          : NaN;
        if (
          (spendCap?.success && Number.isFinite(capResetAt)) ||
          insufficientBalance?.success
        ) {
          // Our own account refuses every model on this provider: hold the
          // provider (route-stall-breaker.ts) so new turns and /v1 calls take
          // another route or get a clean unbilled "unavailable", and log the
          // episode once instead of one error per request (prod 2026-12-08:
          // 73 cap 429s in 7 min, each an API Error + proxy + v1 row).
          const { hold, opened } = recordProviderAccountHold(
            ApiProvider.NANO_GPT,
            {
              reason: insufficientBalance?.success
                ? "insufficient-balance"
                : "spend-cap",
              until: insufficientBalance?.success
                ? Date.now() + PROVIDER_BALANCE_REPROBE_MS
                : capResetAt,
              refusal: {
                status: response.status,
                statusText: response.statusText,
                body: upstreamError.body,
                contentType: response.headers.get("content-type"),
              },
            },
          );
          const accountEvidence = {
            provider: "NanoGPT",
            status: response.status,
            holdReason: hold.reason,
            heldUntil: new Date(hold.until).toISOString(),
            model: requestEvidence.model,
            providerRequestId: response.headers.get("x-request-id"),
            earlierFailedAttempts: heldFailures.map(({ summary }) => ({
              ...summary,
            })),
            accountEvidence: spendCap?.success
              ? {
                  capLimitUsd: spendCap.value.error.budget?.limit ?? null,
                  capSpentUsd: spendCap.value.error.budget?.spent ?? null,
                }
              : insufficientBalance?.success
                ? {
                    availableUsd:
                      insufficientBalance.value.availableBalance ?? null,
                    requiredUsd:
                      insufficientBalance.value.requiredBalance ?? null,
                  }
                : null,
            requestShape: requestEvidence.requestShape,
          };
          clearTimeout(retryArrivalTimer);
          heldFailures = [];
          if (opened) {
            logger.warn(
              "[NanoGPT] Our provider account refused requests: provider held",
              accountEvidence,
            );
            // Ops mail (hi@ + thea@, once per provider, reason and UTC day).
            void import("@/analytics/api-reliability/provider-cap-alert/repository")
              .then(({ ProviderCapAlertRepository }) =>
                ProviderCapAlertRepository.notifyExhausted(
                  ApiProvider.NANO_GPT,
                  logger,
                  new Date(),
                  hold.reason,
                ),
              )
              .catch((error: Error) => {
                logger.error("[NanoGPT] Provider hold alert failed", {
                  error: error.message,
                });
              });
          } else {
            logger.info(OperationalOutcome.PROVIDER_ACCOUNT_HOLD_REFUSAL, {
              source: "provider-response",
              ...accountEvidence,
            });
          }
          return upstreamErrorResponse(response, upstreamError);
        }
        const familyRestriction = upstreamError.isHtmlPage
          ? null
          : parseModelFamilyRestriction(response.status, upstreamError.body);
        if (familyRestriction) {
          // One model family (e.g. Claude) is paused for our account until
          // the provider's stated end (prod 2026-12-12 01:58 UTC, 403
          // account_temporarily_restricted); other families keep working.
          // Hold the family so new turns take each model's next route.
          const retryDelayMs = nanoGptRetryDelayMs(response.headers);
          const until = Number.isFinite(familyRestriction.endsAt)
            ? familyRestriction.endsAt
            : Number.isFinite(retryDelayMs) && retryDelayMs > 0
              ? Date.now() + retryDelayMs
              : Date.now() + PROVIDER_FAMILY_REPROBE_MS;
          const { hold, opened } = recordProviderFamilyHold(
            ApiProvider.NANO_GPT,
            requestModel,
            {
              until,
              familyLabel: familyRestriction.familyLabel,
              refusal: {
                status: response.status,
                statusText: response.statusText,
                body: upstreamError.body,
                contentType: response.headers.get("content-type"),
              },
            },
          );
          clearTimeout(retryArrivalTimer);
          heldFailures = [];
          const familyEvidence = {
            provider: "NanoGPT",
            status: response.status,
            upstreamErrorCode: "account_temporarily_restricted",
            family: hold.family,
            providerStepEvidence: {
              familyLabel: hold.familyLabel,
              heldUntil: new Date(hold.until).toISOString(),
              endStatedByProvider: Number.isFinite(familyRestriction.endsAt),
              model: requestEvidence.model ?? requestModel,
              providerRequestId: response.headers.get("x-request-id"),
              requestShape: requestEvidence.requestShape,
            },
          };
          if (opened) {
            // The provider failure itself, once per family episode; every
            // refused request's failover outcome is logged by the caller.
            logger.error(
              "[NanoGPT] Provider paused a model family for our account",
              familyEvidence,
            );
          } else {
            logger.info(OperationalOutcome.PROVIDER_ACCOUNT_HOLD_REFUSAL, {
              source: "provider-response",
              holdReason: "model-family-restricted",
              ...familyEvidence,
            });
          }
          return upstreamErrorResponse(response, upstreamError);
        }
        const contentPolicyRefusal =
          response.status === 400 &&
          !upstreamError.isHtmlPage &&
          heldFailures.length === 0
            ? await safeParseJSON({
                text: upstreamError.body,
                schema: nanoGptContentPolicySchema,
              })
            : undefined;
        if (contentPolicyRefusal?.success) {
          // The 400 is never retried and reaches the caller as the provider's
          // refusal text: the chat turn maps it to the content-filter bubble
          // (UNBILLED_CONTENT_FILTER_REFUSAL before any output, an error once
          // a step was billed), compaction and the bridges log their own
          // failure. Prod 2026-12-08 14:18 (9zjBx4): GPT-6.1 Terra refused an
          // image prompt and this attempt row was a second, generic error.
          logger.info(OperationalOutcome.PROVIDER_CONTENT_POLICY_REFUSAL, {
            provider: "NanoGPT",
            status: response.status,
            model: requestEvidence.model,
            providerRequestId: response.headers.get("x-request-id"),
            requestShape: requestEvidence.requestShape,
            imageTransportCounts: requestEvidence.imageTransportCounts,
          });
          return upstreamErrorResponse(response, upstreamError);
        }
        const rateLimited = response.status === 429;
        const gatewayFailure =
          response.status === 502 || response.status === 503;
        const emptyGateway = gatewayFailure && !upstreamError.body.trim();
        const invalidRequest =
          response.status === 400 && !upstreamError.isHtmlPage
            ? await safeParseJSON({
                text: upstreamError.body,
                schema: nanoGptInvalidRequestSchema,
              })
            : undefined;
        const requestErrorCode =
          (rateLimited || response.status === 502) && !upstreamError.isHtmlPage
            ? await safeParseJSON({
                text: upstreamError.body,
                schema: nanoGptRequestErrorCodeSchema,
              })
            : undefined;
        const upstreamErrorCode = requestErrorCode?.success
          ? requestErrorCode.value.error.code
          : null;
        const retryDelayMs = rateLimited
          ? nanoGptRetryDelayMs(response.headers)
          : NaN;
        const willRetry = nanoGptRetriesStatus(
          response.status,
          response.headers,
          upstreamError.isHtmlPage,
          upstreamErrorCode === "upstream_rate_limited",
        );
        if (
          rateLimited &&
          !willRetry &&
          (upstreamErrorCode === "model_overloaded" ||
            upstreamErrorCode === "upstream_rate_limited")
        ) {
          const holdMs =
            Number.isFinite(retryDelayMs) && retryDelayMs > 0
              ? Math.min(Math.max(retryDelayMs, 60_000), ROUTE_STALL_HOLD_MS)
              : ROUTE_STALL_HOLD_MS;
          const record = recordRouteStall(ApiProvider.NANO_GPT, requestModel, {
            kind: "upstream-overloaded",
            providerRequestId: response.headers.get("x-request-id"),
            attemptElapsedMs,
            holdMs,
          });
          logger.info("[NanoGPT] Upstream overloaded: route held for new turns", {
            model: requestModel,
            upstreamErrorCode,
            retryDelayMs: Number.isFinite(retryDelayMs) ? retryDelayMs : null,
            holdMs: record.holdMs,
            stalls: record.stalls,
          });
        }
        holdOrLogFailure(
          {
            summary: {
              status: response.status,
              upstreamErrorCode,
              retryAfter: response.headers.get("retry-after"),
              providerRequestId: response.headers.get("x-request-id"),
            },
            metadata: {
              status: response.status,
              statusText: response.statusText,
              ...(upstreamErrorCode !== "empty_response"
                ? { body: upstreamError.summary }
                : {}),
              upstreamResponseKind: upstreamError.isHtmlPage
                ? "edge-html"
                : emptyGateway
                  ? "empty-gateway"
                  : "api",
              ...(upstreamErrorCode && { upstreamErrorCode }),
              cfRay: upstreamError.cfRay,
              providerRequestId: response.headers.get("x-request-id"),
              retryAfter: response.headers.get("retry-after"),
              ...(gatewayFailure && {
                gatewayEvidence: {
                  bodyPresent: !emptyGateway,
                  server: response.headers
                    .get("server")
                    ?.match(/^[a-z0-9_./-]{1,80}$/i)?.[0],
                  viaHeaderPresent: response.headers.has("via"),
                  proxyStatusHeaderPresent:
                    response.headers.has("proxy-status"),
                  retryAfterMs: response.headers.get("retry-after-ms"),
                  attemptElapsedMs,
                  ...(inlineVideoShape && { inlineVideoShape }),
                },
              }),
              rateLimitEvidence: rateLimited
                ? {
                    standardLimit: response.headers.has("ratelimit-limit"),
                    vendorLimit: response.headers.has("x-ratelimit-limit"),
                    rateLimitReset: response.headers.has("x-ratelimit-reset"),
                    retryAfterProvided: response.headers.has("retry-after"),
                    retryAfterMsProvided:
                      response.headers.has("retry-after-ms"),
                    retryDelayMs: Number.isFinite(retryDelayMs)
                      ? retryDelayMs
                      : null,
                  }
                : undefined,
              // Some upstreams report unsupported images for multipart requests.
              // Record the actual wire shape and separate media from text arrays.
              ...requestShapeEvidence,
              ...(invalidRequest?.success && {
                providerStepEvidence: {
                  upstreamErrorType: invalidRequest.value.error.type,
                  upstreamErrorCode: invalidRequest.value.error.code,
                  upstreamErrorParam: invalidRequest.value.error.param ?? null,
                  inlineImageShape,
                },
              }),
            },
          },
          willRetry,
          init?.signal,
        );
        return upstreamErrorResponse(response, upstreamError);
      }
      const failures = heldFailures;
      const lastHeld = failures.at(-1);
      clearTimeout(retryArrivalTimer);
      heldFailures = [];
      const logRetriedRequest = (
        recovered: boolean,
        replacementReceipt: Record<string, LoggerMetadata>,
      ): void => {
        if (!lastHeld) {
          return;
        }
        logger.error("[NanoGPT] API Error", {
          ...lastHeld.metadata,
          recovered,
          retryEvidence: {
            failedAttempts: failures.length,
            ending: recovered ? "recovered" : "replacement-incomplete",
            ...(recovered && {
              recoveredBy: "sdk-retry",
              recoveredRoute: `${ApiProvider.NANO_GPT}:${requestModel}`,
            }),
            replacementReceipt,
            earlierAttempts: failures
              .slice(0, -1)
              .map(({ summary }) => ({ ...summary })),
          },
        });
      };
      const streamed =
        response.body &&
        response.headers.get("content-type")?.includes("text/event-stream");
      if (lastHeld && !streamed) {
        logRetriedRequest(true, {
          status: response.status,
          providerRequestId: readNanoGptRequestId(
            response.headers.get("x-request-id"),
          ),
        });
      }
      // Hold tool-call deltas until each call is complete, and re-send once
      // when NanoGPT ends the stream with "the final tool call was malformed"
      // (prod 2026-11-25..27: GLM 5.3 Uncensored, DeepSeek V4.1 Flash, 14
      // turns ended in an error bubble). The chat loop opts in to replacing
      // already-visible text via the replace marker header.
      return withBufferedToolCalls(response, {
        provider: "NanoGPT",
        providerModel: requestModel,
        exposeReceiptId: true,
        onStreamOutcome: lastHeld
          ? (outcome) => {
              logRetriedRequest(outcome.recovered, {
                status: response.status,
                ...outcome,
              });
            }
          : undefined,
        fileToolRepetitionPrompt: replaceVisibleRequested
          ? fileToolRepetitionPrompt(requestModel, init?.body)
          : undefined,
        logger,
        retry: {
          replaceVisible: replaceVisibleRequested,
          signal: init?.signal,
          resend: () => fetchAttempt(input, init),
        },
        // A stalled NanoGPT route passes new turns to the model's next route.
        onUpstreamStall: (evidence) => {
          const record = recordRouteStall(
            ApiProvider.NANO_GPT,
            requestModel,
            evidence,
          );
          logger.info("[NanoGPT] Upstream stall: route held for new turns", {
            model: requestModel,
            ...evidence,
            stallsInHold: record.stalls,
          });
        },
      });
    };
  };

  return {
    chatCompletionRequest: (modelId, body, signal) =>
      createFetch(modelId)(`${NANO_GPT_BASE_URL}/chat/completions`, {
        method: "POST",
        headers: nanoGptHeaders(),
        body,
        signal,
      }),
    chat: (modelId: string): OpenAICompatibleChatLanguageModel =>
      new OpenAICompatibleChatLanguageModel(modelId, {
        provider: ApiProvider.NANO_GPT,
        headers: nanoGptHeaders,
        includeUsage: true,
        errorStructure: nanoGptErrorStructure,
        // Real per-call cost (x_nanogpt_pricing / usage.cost) -> provider
        // metadata, so the call bills real cost x markup.
        metadataExtractor: nanoGptCostExtractor,
        url: ({ path }) => `${NANO_GPT_BASE_URL}${path}`,
        fetch: Object.assign(createFetch(modelId), {
          preconnect: fetchImpl.preconnect,
        }),
      }),
  };
}

/**
 * Node/Bun timers are objects with unref(). Taken as a parameter so the union
 * survives (a typed const narrows to whichever setTimeout overload the active
 * lib picked).
 */
function unrefTimer(handle: number | { unref?: () => void }): void {
  if (typeof handle === "object") {
    handle.unref?.();
  }
}
