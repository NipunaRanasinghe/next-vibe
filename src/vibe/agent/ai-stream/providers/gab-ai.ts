/**
 * Gab AI Provider (https://gab.ai/v1, OpenAI-compatible, flat-rate Gab Plus
 * plan credits).
 *
 * - Gab AI Arya (`arya`): tool calling emulated via prompt engineering
 *   (shared factory), fixed-cost model (no usage wait).
 * - Every other model (Claude, GPT, Gemini routes, `quotaFirst` in the
 *   catalog): native OpenAI tool calls pass through untouched, like NanoGPT.
 *   Probed 2026-12-09 (scratchpad report freedomgpt-gab-quota-1209): native
 *   tool calls answered on all 7 frontier/open models tried. The OpenAI-
 *   compatible chat model surfaces `reasoning` deltas and keeps tool schemas
 *   as sent.
 *
 * An error status or an upstream stall holds the route for new turns
 * (route-stall-breaker.ts), so they take the model's next route (NanoGPT)
 * instead of Gab until the hold ends.
 */

import "server-only";

import { OpenAICompatibleChatLanguageModel } from "@ai-sdk/openai-compatible";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import type { EndpointLogger } from "next-vibe/logger/types";

import { agentEnv } from "../../env";
import { ApiProvider } from "../../models/models";
import { pollDelay } from "../../shared/poll-delay";
import { recordRouteStall } from "./route-stall-breaker";
import { logProviderRequest } from "./shared/debug-file-logger";
import { createPromptEngineeredProvider } from "./shared/openai-compatible-provider";
import { withBufferedToolCalls } from "./shared/tool-call-delta-buffer";
import {
  summarizeUpstreamError,
  upstreamErrorResponse,
} from "./shared/upstream-error";

const GAB_AI_BASE_URL = "https://gab.ai/v1";
const GAB_RESERVATION_RETRY_DELAY_MS = 2500;
const GAB_RESERVATION_OVERLOAD_HOLD_MS = 60_000;
const GAB_TEMP_AUTH_CONTENTION_PATTERN =
  /other running requests have reserved credits|temporary authorization of \d+ credits/i;

/** Gab's own models: no native tool calls, prompt-engineered instead. */
const PROMPT_ENGINEERED_MODELS: ReadonlySet<string> = new Set(["arya"]);

function gabHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    // eslint-disable-next-line i18next/no-literal-string
    Authorization: `Bearer ${agentEnv.GAB_AI_API_KEY}`,
  };
}

/**
 * Create a Gab AI provider: native tool calls for catalog routes of other
 * vendors' models, prompt-engineered tools for Gab's own Arya.
 */
export function createGabAI(
  logger: EndpointLogger,
  // Explicit fetch — the fixture engine binds record/replay per execution
  // chain (createFixtureFetch); plain live fetch otherwise. Never global.
  fetchImpl: typeof globalThis.fetch,
  options?: { readonly reservationRetryDelayMs?: number },
): {
  chat: (modelId: string) => LanguageModelV4;
  /**
   * One streamed chat-completions request outside the AI SDK, through the
   * same wrapper as the native `chat()` (error log, stall breaker, tool-call
   * buffer). A mid-stream route failover sends a request here
   * (route-failover.ts).
   */
  chatCompletionRequest: (
    modelId: string,
    body: string,
    signal: AbortSignal | null | undefined,
  ) => Promise<Response>;
} {
  const promptFetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
      withBufferedToolCalls(await fetchImpl(input, init), {
        provider: "GabAI",
        providerModel: "arya",
        logger,
      }),
    { preconnect: fetchImpl.preconnect },
  );
  const promptEngineered = createPromptEngineeredProvider(logger, promptFetch, {
    label: "GabAI",
    provider: ApiProvider.GAB_AI,
    apiKey: agentEnv.GAB_AI_API_KEY,
    logTag: "gab-ai",
    url: ({ path }) => `${GAB_AI_BASE_URL}${path}`,
    waitForUsage: false, // fixed-cost model
  });

  const reservationRetryDelayMs =
    options?.reservationRetryDelayMs ?? GAB_RESERVATION_RETRY_DELAY_MS;

  const createFetch =
    (
      requestModel: string,
    ): ((input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) =>
    async (input, init) => {
      if (typeof init?.body === "string") {
        logProviderRequest("gab-ai", init.body);
      }
      let response = await fetchImpl(input, init);
      let previousContentionStatus: number | undefined;
      if (!response.ok) {
        let rawBody = await response.text();
        let isReservationContention =
          GAB_TEMP_AUTH_CONTENTION_PATTERN.test(rawBody);
        if (isReservationContention && !init?.signal?.aborted) {
          previousContentionStatus = response.status;
          logger.info(
            "[GabAI] Retrying after concurrent credit reservation contention",
            {
              model: requestModel,
              status: response.status,
              providerRequestId: response.headers.get("x-request-id"),
            },
          );
          await pollDelay(
            reservationRetryDelayMs,
            response,
            init?.signal ?? undefined,
          );
          if (!init?.signal?.aborted) {
            response = await fetchImpl(input, init);
            if (response.ok) {
              logger.info(
                "[GabAI] Recovered after concurrent credit reservation contention",
                {
                  model: requestModel,
                  previousStatus: previousContentionStatus,
                  providerRequestId: response.headers.get("x-request-id"),
                },
              );
              return withBufferedToolCalls(response, {
                provider: "GabAI",
                providerModel: requestModel,
                logger,
                onUpstreamStall: (evidence) => {
                  const record = recordRouteStall(
                    ApiProvider.GAB_AI,
                    requestModel,
                    evidence,
                  );
                  logger.info(
                    "[GabAI] Upstream stall: route held for new turns",
                    {
                      model: requestModel,
                      ...evidence,
                      stallsInHold: record.stalls,
                    },
                  );
                },
              });
            }
            rawBody = await response.text();
            isReservationContention =
              GAB_TEMP_AUTH_CONTENTION_PATTERN.test(rawBody);
          }
        }
        const upstreamError = summarizeUpstreamError(
          "GabAI",
          response.status,
          response.headers,
          rawBody,
        );
        // Transient in-flight credit reservation contention holds briefly
        // (escalating to the full hold if it repeats); real plan exhaustion,
        // daily limits, or outages hold for the full stall window. A 400
        // refuses this request only.
        if (isReservationContention) {
          recordRouteStall(ApiProvider.GAB_AI, requestModel, {
            kind: "upstream-overloaded",
            providerRequestId: response.headers.get("x-request-id"),
            holdMs: GAB_RESERVATION_OVERLOAD_HOLD_MS,
          });
        } else if (response.status !== 400) {
          recordRouteStall(ApiProvider.GAB_AI, requestModel, {
            kind: "plan-route-refused",
            providerRequestId: response.headers.get("x-request-id"),
          });
        }
        logger.error("[GabAI] API Error", {
          status: response.status,
          statusText: response.statusText,
          body: upstreamError.summary,
          upstreamResponseKind: upstreamError.isHtmlPage ? "edge-html" : "api",
          cfRay: upstreamError.cfRay,
          providerRequestId: response.headers.get("x-request-id"),
          retryAfter: response.headers.get("retry-after"),
          model: requestModel,
          ...(previousContentionStatus !== undefined && {
            attempts: 2,
            previousStatus: previousContentionStatus,
          }),
        });
        return upstreamErrorResponse(response, upstreamError);
      }
      return withBufferedToolCalls(response, {
        provider: "GabAI",
        providerModel: requestModel,
        logger,
        // A stalled Gab route passes new turns to the model's next route.
        onUpstreamStall: (evidence) => {
          const record = recordRouteStall(
            ApiProvider.GAB_AI,
            requestModel,
            evidence,
          );
          logger.info("[GabAI] Upstream stall: route held for new turns", {
            model: requestModel,
            ...evidence,
            stallsInHold: record.stalls,
          });
        },
      });
    };

  return {
    chatCompletionRequest: (modelId, body, signal) =>
      createFetch(modelId)(`${GAB_AI_BASE_URL}/chat/completions`, {
        method: "POST",
        headers: gabHeaders(),
        body,
        signal,
      }),
    chat: (modelId: string): LanguageModelV4 =>
      PROMPT_ENGINEERED_MODELS.has(modelId)
        ? // Arya sees tool schemas in its prompt. Preserve keys that OpenAI's
          // native structured output adapter would remove before prompt injection.
          promptEngineered.compatibleChat(modelId)
        : new OpenAICompatibleChatLanguageModel(modelId, {
            provider: ApiProvider.GAB_AI,
            headers: gabHeaders,
            includeUsage: true,
            url: ({ path }) => `${GAB_AI_BASE_URL}${path}`,
            fetch: Object.assign(createFetch(modelId), {
              preconnect: fetchImpl.preconnect,
            }),
          }),
  };
}
