/**
 * AI provider factory — resolves the correct provider client for a model,
 * binding the fixture record/replay fetch and injecting Anthropic prompt-cache
 * breakpoints on the OpenRouter path.
 * (Client-safe constants stay in ./constants.ts — widgets import them.)
 */

import "server-only";

import type { LanguageModelV4 } from "@ai-sdk/provider";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import type { ToolExecutionContext } from "../../../../core/execution-context";
import { agentEnv } from "../../../env";
import { ApiProvider, type ModelOptionBase } from "../../../models/models";
import { createDbGenerationAttemptRecorder } from "../../provider-costs/recorder";
import { createFreedomGPT } from "../../providers/freedomgpt";
import { createGabAI } from "../../providers/gab-ai";
import { createNanoGPT } from "../../providers/nano-gpt";
import { createNativeAgent } from "../../providers/native-agent/provider";
import type { NativeTurnSession } from "../../providers/native-agent/session";
import { nativeWorkspaceRoot } from "../../providers/native-agent/workspace";
import {
  fetchWithGarbledGuard,
  GARBLED_REPLACE_HEADER,
} from "../../providers/openrouter/garbled-guard";
import { OpenRouterGenerationAttempts } from "../../providers/openrouter/generation-attempts";
import {
  applyClientCache,
  applyPriceRouting,
  isChatCompletionBody,
  isJsonRecord,
  type JsonRecord,
  recordOpenRouterHostStall,
  withIgnoredProvider,
} from "../../providers/openrouter/routing";
import { createOpenUncensored } from "../../providers/openuncensored";
import { logProviderRequest } from "../../providers/shared/debug-file-logger";
import type { ClientPromptCache } from "../../providers/shared/prompt-cache";
import { waitForProviderStream } from "../../providers/shared/stream-transport";
import {
  preserveMalformedOpenRouterToolInput,
  withBufferedToolCalls,
} from "../../providers/shared/tool-call-delta-buffer";
import { createUncensoredAI } from "../../providers/uncensored-ai";
import { createVeniceAI } from "../../providers/venice-ai";
import { createFixtureFetch } from "../../testing/fetch-cache";
import { sortObjectKeysPreservingStrings } from "../loop/helpers";
import type { NativeRunMeterPort } from "./native-run-meter";
import type { TurnTiming } from "./turn-timing";

export class ProviderFactory {
  static getProviderForModel(
    modelOption: ModelOptionBase,
    logger: EndpointLogger,
    /**
     * Fixture record/replay context of the execution chain (tests only) —
     * bound ONCE here into the provider's fetch. Absent = plain live fetch.
     */
    toolExecutionContext: ToolExecutionContext,
    /** API clients control their own cache boundaries. The SDK omits tool markers. */
    clientCache?: ClientPromptCache,
    mode?: "chat-stream",
    timing?: TurnTiming,
    /**
     * Chat turns: the model's next route, for a mid-stream failover when the
     * first route drops the stream before any answer (route-failover.ts).
     */
    failoverRoute?: ModelOptionBase,
    /** Native agent turn: the loop's usage meter (grant, billing, stop). */
    nativeMeter: NativeRunMeterPort | null = null,
    nativeSession?: NativeTurnSession,
    nativeRepository?: string,
  ):
    | ReturnType<
        | typeof createUncensoredAI
        | typeof createFreedomGPT
        | typeof createGabAI
        | typeof createVeniceAI
        | typeof createNanoGPT
        | typeof createOpenUncensored
        | typeof createNativeAgent
      >
    | {
        chat: (modelId: string) => LanguageModelV4;
        /** Every OpenRouter HTTP attempt of this provider (ids, streamed cost). */
        generationAttempts: OpenRouterGenerationAttempts;
      } {
    const rawFetchImpl = createFixtureFetch(toolExecutionContext, logger);
    const fetchImpl =
      mode === "chat-stream"
        ? waitForProviderStream(rawFetchImpl, timing)
        : rawFetchImpl;
    switch (modelOption.apiProvider) {
      case ApiProvider.CLAUDE_CODE:
      case ApiProvider.NATIVE_AGENT:
        return createNativeAgent(logger, toolExecutionContext, {
          meter: nativeMeter,
          session: nativeSession,
          repository: nativeRepository,
          workspaceRoot: nativeWorkspaceRoot(
            agentEnv.NATIVE_AGENT_WORKSPACE_ROOT,
          ),
        });

      case ApiProvider.UNCENSORED_AI:
        return createUncensoredAI(logger, fetchImpl, modelOption);

      case ApiProvider.FREEDOMGPT:
        return createFreedomGPT(logger, fetchImpl);

      case ApiProvider.GAB_AI:
        return createGabAI(logger, fetchImpl);

      case ApiProvider.VENICE_AI:
        return createVeniceAI(logger, fetchImpl, clientCache);

      case ApiProvider.NANO_GPT:
        return createNanoGPT(logger, fetchImpl, clientCache, modelOption.id);

      case ApiProvider.OPENUNCENSORED:
        return createOpenUncensored(
          logger,
          fetchImpl,
          clientCache,
          modelOption,
          rawFetchImpl,
          failoverRoute,
        );

      default: {
        // Records every chat-completion attempt (resends included) the
        // moment its headers arrive, with its streamed cost.
        const generationAttempts = new OpenRouterGenerationAttempts({
          recorder: createDbGenerationAttemptRecorder(logger),
          modelId: modelOption.id,
          context: (): {
            threadId: string | undefined;
            messageId: string | undefined;
          } => ({
            threadId: toolExecutionContext.threadId,
            messageId: toolExecutionContext.aiMessageId,
          }),
        });
        // Custom fetch wrapper that normalizes request body for stable caching
        const customFetch = async (
          url: string | Request | URL,
          options?: RequestInit,
        ): Promise<Response> => {
          // Numbers this SDK request's HTTP attempts (2+ = resend). Keep
          // waitForProviderStream outside generationAttempts.scope so its
          // wire-observer body flows directly into fetchWithGarbledGuard.
          const scopedFetch = generationAttempts.scope(rawFetchImpl);
          const requestFetch =
            mode === "chat-stream"
              ? waitForProviderStream(scopedFetch, timing)
              : scopedFetch;
          // Sort all object keys in request body for stable caching
          let normalizedBody = options?.body;
          if (options?.body && typeof options.body === "string") {
            const parsed = z.json().safeParse(JSON.parse(options.body)).data;

            if (isJsonRecord(parsed) && !clientCache) {
              // The SDK handles the system marker. Keep one marker on the last
              // tool, with up to two message markers for Anthropic's lookback.
              const cacheControl = { type: "ephemeral", ttl: "1h" };
              const tools = parsed["tools"];
              const lastTool = Array.isArray(tools) ? tools.at(-1) : undefined;
              if (isJsonRecord(lastTool)) {
                lastTool["cache_control"] = cacheControl;
              }

              const messages = parsed["messages"];
              if (Array.isArray(messages)) {
                for (const message of messages) {
                  if (isJsonRecord(message)) {
                    delete message["cache_control"];
                  }
                }
                // A fixed lookback marker for long prompts and a moving marker
                // at the end keep the count within Anthropic's four-marker limit.
                const lookback =
                  messages.length > 30 ? messages[20] : undefined;
                if (isJsonRecord(lookback)) {
                  lookback["cache_control"] = cacheControl;
                }
                const lastMessage = messages.at(-1);
                if (isJsonRecord(lastMessage)) {
                  lastMessage["cache_control"] = cacheControl;
                }
              }
            }

            // 3. Chat completions: route by price + garbled-output guard.
            if (isJsonRecord(parsed) && isChatCompletionBody(parsed)) {
              if (clientCache) {
                applyClientCache(parsed, clientCache);
              }
              applyPriceRouting(parsed);
              logProviderRequest(
                "openrouter",
                JSON.stringify(sortObjectKeysPreservingStrings(parsed)),
              );
              // The chat loop opts in to the replace marker per call via a
              // header; it is stripped here and never reaches OpenRouter.
              const headers = new Headers(options?.headers);
              const replaceAfterRelease =
                headers.get(GARBLED_REPLACE_HEADER) === "1";
              headers.delete(GARBLED_REPLACE_HEADER);
              const guardOptions = {
                fetchImpl: requestFetch,
                logger,
                serialize: (body: JsonRecord): string =>
                  JSON.stringify(sortObjectKeysPreservingStrings(body)),
                replaceAfterRelease,
              };
              const init = { ...options, headers };
              const guarded = await fetchWithGarbledGuard(
                url,
                init,
                parsed,
                guardOptions,
              );
              // Hold tool-call deltas until the call is complete: the SDK
              // finalizes a call on its first parsable prefix. A host that
              // ends the stream with a malformed-tool-call or busy error part
              // ("tool call with mismatched argument tags. Retry the request.",
              // prod 2026-11-30 MiniMax M3.1 Flash on Inferact) gets one
              // re-send, routed past that host when fallbacks are allowed.
              // Without it the turn ended in an error bubble mid-task.
              const providerPreferences = parsed["provider"];
              const allowFallback =
                !isJsonRecord(providerPreferences) ||
                providerPreferences["allow_fallbacks"] !== false;
              return withBufferedToolCalls(guarded, {
                provider: "OpenRouter",
                providerModel:
                  typeof parsed["model"] === "string"
                    ? parsed["model"]
                    : undefined,
                logger,
                retry: {
                  replaceVisible: replaceAfterRelease,
                  signal: options?.signal,
                  routesPastHost: allowFallback,
                  resend: (failedHost) => {
                    if (
                      failedHost !== null &&
                      allowFallback &&
                      typeof parsed["model"] === "string"
                    ) {
                      recordOpenRouterHostStall(parsed["model"], failedHost);
                    }
                    return fetchWithGarbledGuard(
                      url,
                      init,
                      failedHost !== null && allowFallback
                        ? withIgnoredProvider(parsed, failedHost)
                        : parsed,
                      guardOptions,
                    );
                  },
                },
              });
            }

            if (parsed !== undefined) {
              const sorted = sortObjectKeysPreservingStrings(parsed);
              normalizedBody = JSON.stringify(sorted);
            }
          }

          logProviderRequest(
            "openrouter",
            typeof normalizedBody === "string" ? normalizedBody : "null",
          );

          return requestFetch(url, { ...options, body: normalizedBody });
        };

        const provider = createOpenRouter({
          apiKey: agentEnv.OPENROUTER_API_KEY,
          fetch: Object.assign(customFetch, {
            preconnect: fetchImpl.preconnect,
          }),
          headers: {
            "HTTP-Referer": "https://unbottled.ai",
            "X-Title": "Unbottled AI",
            "X-OpenRouter-Categories": "general-chat,roleplay,personal-agent",
          },
        });
        return {
          chat: (modelId) =>
            preserveMalformedOpenRouterToolInput(provider.chat(modelId)),
          generationAttempts,
        };
      }
    }
  }
}
