import { generateText } from "ai";
import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { rootlessToolExecutionContext } from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { createEndpointLogger } from "next-vibe/logger/server";
import { z } from "zod";

import {
  ChatModelId,
  chatModelOptionsPool,
  getChatModelById,
} from "../ai-stream/models";
import { ProviderFactory } from "../ai-stream/repository/core/infra";
import { agentEnv } from "../env";
import { getVideoGenRoutes, VideoGenModelId } from "../video-generation/models";
import { generateVideoWithOpenRouter } from "../video-generation/providers/openrouter";
import { generateVideoWithVenice } from "../video-generation/providers/venice";
import { ApiProvider } from "./models";

const logger = createEndpointLogger(false, defaultLocale);
const modelBody = z.object({ model: z.string() });

const chatRoutes: readonly (readonly [ChatModelId, ApiProvider, string])[] = [
  [ChatModelId.GPT_6_3_ASTRA, ApiProvider.OPENROUTER, "openai/gpt-6.3-astra"],
  [ChatModelId.GPT_6_3_ASTRA, ApiProvider.VENICE_AI, "openai-gpt-63-astra"],
  [
    ChatModelId.QWEN4_DEALIGNAI,
    ApiProvider.NANO_GPT,
    "dealignai/qwen4-35b-a3b-abliterated",
  ],
  [
    ChatModelId.LING_3_2_FLASH_UNCENSORED,
    ApiProvider.NANO_GPT,
    "lyber/ling-3.2-flash-abliterated",
  ],
  [
    ChatModelId.QWEN4_UNCENSORED_TEE,
    ApiProvider.NANO_GPT,
    "TEE/qwen4-35b-a3b-uncensored",
  ],
  [
    ChatModelId.GLM_5_3_FLASH_ROLEPLAY,
    ApiProvider.NANO_GPT,
    "routerhub/glm-5.3-flash-uncensored-roleplay",
  ],
  [
    ChatModelId.GEMMA_4_ROUTERHUB,
    ApiProvider.NANO_GPT,
    "routerhub/gemma-4-26b-uncensored",
  ],
  [
    ChatModelId.QWEN4_ROLEPLAY,
    ApiProvider.NANO_GPT,
    "routerhub/qwen4-uncensored-roleplay",
  ],
  [
    ChatModelId.INKLING_2_SMALL,
    ApiProvider.NANO_GPT,
    "thinkingmachines/inkling-2-small",
  ],
  [ChatModelId.QWEN_FLASH, ApiProvider.NANO_GPT, "alibaba/qwen-flash"],
];

const veniceVideoRoutes: readonly (readonly [
  VideoGenModelId,
  string,
  string | undefined,
])[] = [
  [VideoGenModelId.HAPPYWAN_PRIME, "happywan-prime-text-to-video", undefined],
  [
    VideoGenModelId.HAPPYWAN_PRIME,
    "happywan-prime-image-to-video",
    "https://example.com/seed.png",
  ],
  [
    VideoGenModelId.FLUX_3_1_VIDEO_FAST,
    "flux-3-1-fast-text-to-video",
    undefined,
  ],
  [
    VideoGenModelId.FLUX_3_1_VIDEO_FAST,
    "flux-3-1-fast-image-to-video",
    "https://example.com/seed.png",
  ],
];

describe("December model catalog routes", () => {
  const openRouterKey = agentEnv.OPENROUTER_API_KEY;
  const veniceKey = agentEnv.VENICE_AI_API_KEY;

  afterEach(() => {
    mock.restore();
    agentEnv.OPENROUTER_API_KEY = openRouterKey;
    agentEnv.VENICE_AI_API_KEY = veniceKey;
  });

  it.each([
    ChatModelId.QWEN4_CREEKSIDE,
    ChatModelId.DEEPSEEK_V4_1_FLASH_CORALBRICKS,
  ])("retains historical %s without offering the unpriced route", (modelId) => {
    expect(getChatModelById(modelId).id).toBe(modelId);
    expect(chatModelOptionsPool.some((route) => route.id === modelId)).toBe(false);
  });

  it.each(chatRoutes)(
    "dispatches %s through %s",
    async (modelId, apiProvider, upstreamModel) => {
      agentEnv.OPENROUTER_API_KEY = "local-provider-fixture";
      agentEnv.VENICE_AI_API_KEY = "local-provider-fixture";
      const option = chatModelOptionsPool.find(
        (route) => route.id === modelId && route.apiProvider === apiProvider,
      );
      if (!option) {
        return expect.unreachable("The chat route must be sellable");
      }
      const fixtureFetch = Object.assign(
        async (_input: RequestInfo | URL, init?: RequestInit) => {
          expect(modelBody.parse(JSON.parse(String(init?.body))).model).toBe(
            upstreamModel,
          );
          return Response.json({
            id: "local-completion-fixture",
            object: "chat.completion",
            created: 1,
            model: upstreamModel,
            choices: [
              {
                index: 0,
                message: { role: "assistant", content: "Fixture answer" },
                finish_reason: "stop",
              },
            ],
            usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 },
          });
        },
        { preconnect: fetch.preconnect },
      );
      const request = spyOn(globalThis, "fetch").mockImplementation(
        fixtureFetch,
      );
      const provider = ProviderFactory.getProviderForModel(
        option,
        logger,
        rootlessToolExecutionContext(),
      );
      const result = await generateText({
        model: provider.chat(option.providerModel),
        prompt: "Say hello.",
        maxOutputTokens: 8,
        maxRetries: 0,
      });
      expect(result.text).toBe("Fixture answer");
      expect(request).toHaveBeenCalledTimes(1);
    },
  );

  it.each(veniceVideoRoutes)(
    "queues and retrieves %s via %s",
    async (modelId, upstreamModel, inputImageUrl) => {
      agentEnv.VENICE_AI_API_KEY = "local-provider-fixture";
      const route = getVideoGenRoutes(modelId).find(
        (option) => option.apiProvider === ApiProvider.VENICE_AI,
      );
      if (!route) {
        return expect.unreachable("The Venice video route must be sellable");
      }
      const request = mock(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = new URL(String(input));
          if (url.pathname.endsWith("/queue")) {
            expect(modelBody.parse(JSON.parse(String(init?.body))).model).toBe(
              upstreamModel,
            );
            return Response.json(
              { model: upstreamModel, queue_id: "local-video-fixture" },
              { headers: { "x-vibe-fixture-replay": "true" } },
            );
          }
          expect(url.pathname).toBe("/api/v1/video/retrieve");
          return new Response(
            new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]),
            {
              headers: {
                "content-type": "video/mp4",
                "x-vibe-fixture-replay": "true",
              },
            },
          );
        },
      );
      const result = await generateVideoWithVenice({
        providerModel: route.providerModel,
        prompt: "A paper boat floating on a pond.",
        durationSeconds: route.defaultDurationSeconds,
        resolution: "720p",
        inputImageUrl,
        locale: defaultLocale,
        logger,
        fetchImpl: Object.assign(request, { preconnect: fetch.preconnect }),
      });
      expect(result).toMatchObject({
        success: true,
        data: { mimeType: "video/mp4" },
      });
      expect(request).toHaveBeenCalledTimes(2);
    },
  );

  it("queues and retrieves HappyWan Prime on OpenRouter", async () => {
    agentEnv.OPENROUTER_API_KEY = "local-provider-fixture";
    const route = getVideoGenRoutes(VideoGenModelId.HAPPYWAN_PRIME).find(
      (option) => option.apiProvider === ApiProvider.OPENROUTER,
    );
    if (!route) {
      return expect.unreachable("The OpenRouter video route must be sellable");
    }
    const pollUrl = "https://openrouter.ai/api/v1/videos/local-video-fixture";
    const videoUrl = "https://example.com/fixture.mp4";
    const request = mock(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "POST") {
          expect(modelBody.parse(JSON.parse(String(init.body))).model).toBe(
            "alibaba/happywan-prime",
          );
          return Response.json(
            { id: "local-video-fixture", polling_url: pollUrl },
            { headers: { "x-vibe-fixture-replay": "true" } },
          );
        }
        expect(String(input)).toBe(pollUrl);
        return Response.json({
          status: "completed",
          unsigned_urls: [videoUrl],
        });
      },
    );
    const result = await generateVideoWithOpenRouter({
      providerModel: route.providerModel,
      prompt: "A paper boat floating on a pond.",
      durationSeconds: route.defaultDurationSeconds,
      resolution: "720p",
      locale: defaultLocale,
      logger,
      fetchImpl: Object.assign(request, { preconnect: fetch.preconnect }),
    });
    expect(result).toMatchObject({ success: true, data: { videoUrl } });
    expect(request).toHaveBeenCalledTimes(2);
  });
});
