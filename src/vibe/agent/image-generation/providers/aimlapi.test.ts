import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import type { WidgetData } from "next-vibe/core/utils/json";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import { createEndpointLogger } from "next-vibe/logger/server";

import { agentEnv } from "../../env";
import { ApiProvider, calculateCreditCost } from "../../models/models";
import { requiresModelConsent } from "../../models/uncensored-consent/constants";
import { ContentLevel } from "../../skills/enum";
import {
  getImageGenModelById,
  imageGenModelDefinitions,
  ImageGenModelId,
} from "../models";
import {
  AIMLAPI_GEMINI_ASPECT_RATIOS,
  AIMLAPI_GPT_IMAGE_ASPECT_RATIOS,
  aimlapiGptImageSize,
  aimlapiImageSize,
  generateWithAimlapi,
} from "./aimlapi";

/** Above this pixel count AI/ML API bills $0.042 instead of $0.024. */
const PRICE_STEP_PIXELS = 2_601_123;

interface RecordedCall {
  url: string;
  body: string | undefined;
  form: FormData | undefined;
}

function scriptedFetch(responses: Response[]): {
  fetchImpl: typeof globalThis.fetch;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const queue = [...responses];
  const handler = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    calls.push({
      url: String(input),
      body: typeof init?.body === "string" ? init.body : undefined,
      form: init?.body instanceof FormData ? init.body : undefined,
    });
    return queue.shift() ?? new Response("{}", { status: 500 });
  };
  return {
    fetchImpl: Object.assign(handler, { preconnect: fetch.preconnect }),
    calls,
  };
}

const json = (body: WidgetData, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const logger = createEndpointLogger(false, "en-GLOBAL");
const safetyIdentifier = "a".repeat(64);

describe("aimlapiImageSize", () => {
  test("every offered ratio stays under the $0.024 price step", () => {
    const [route] =
      imageGenModelDefinitions[ImageGenModelId.SEEDREAM_5_5_UNCENSORED]
        .providers;
    const ratios =
      route && "supportedAspectRatios" in route
        ? (route.supportedAspectRatios ?? [])
        : [];
    expect(ratios.length).toBeGreaterThan(0);
    for (const ratio of ratios) {
      const { width, height } = aimlapiImageSize(ratio);
      const [w = 1, h = 1] = ratio.split(":").map(Number);
      expect(width * height).toBeLessThanOrEqual(PRICE_STEP_PIXELS);
      expect(width * height).toBeGreaterThan(1_900_000);
      expect(Math.abs(width / height - w / h)).toBeLessThan(0.02);
    }
    expect(aimlapiImageSize(undefined)).toEqual({ width: 1440, height: 1440 });
  });
});

describe("generateWithAimlapi", () => {
  let originalKey: typeof agentEnv.AIMLAPI_API_KEY;
  beforeEach(() => {
    originalKey = agentEnv.AIMLAPI_API_KEY;
    agentEnv.AIMLAPI_API_KEY = "local-provider-fixture";
  });
  afterEach(() => {
    agentEnv.AIMLAPI_API_KEY = originalKey;
  });

  test("sends an explicit size and returns the url with the real cost", async () => {
    const { fetchImpl, calls } = scriptedFetch([
      json({
        data: [{ url: "https://files.aimlapi.com/files/a.png" }],
        meta: { usage: { credits_used: 48000, usd_spent: 0.024 } },
      }),
    ]);
    const result = await generateWithAimlapi({
      providerModel: "aimlapi/seedream-5.5-uncensored",
      prompt: "a red apple",
      aspectRatio: "9:16",
      logger,
      locale: "en-GLOBAL",
      safetyIdentifier,
      fetchImpl,
    });
    expect(result.success && result.data).toEqual({
      imageUrl: "https://files.aimlapi.com/files/a.png",
      upstreamCostUsd: 0.024,
      providerJobId: undefined,
      submittedSize: "1088x1920",
      responseHeadersMs: expect.any(Number),
      firstBodyMs: expect.any(Number),
    });
    expect(calls[0]?.url).toBe("https://api.aimlapi.com/v1/images/generations");
    expect(JSON.parse(calls[0]?.body ?? "{}")).toEqual({
      model: "aimlapi/seedream-5.5-uncensored",
      prompt: "a red apple",
      safety_identifier: safetyIdentifier,
      size: { width: 1088, height: 1920 },
      response_format: "url",
    });
  });

  test("an error reply keeps the provider's words for the refusal classifier", async () => {
    const { fetchImpl } = scriptedFetch([
      json({ error: { name: "ProviderError", message: "Content policy violation" } }, 400),
    ]);
    const result = await generateWithAimlapi({
      providerModel: "aimlapi/seedream-5.5-uncensored",
      prompt: "x",
      logger,
      locale: "en-GLOBAL",
      safetyIdentifier,
      fetchImpl,
    });
    expect(!result.success && result.message).toContain(
      "Content policy violation (HTTP 400)",
    );
  });

  test("returns the typed refusal and counts AI/ML API's confirmed policy rejection", async () => {
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    const message =
      "This request cannot be processed due to provider's usage policy violation.";
    try {
      const { fetchImpl } = scriptedFetch([
        json({ error: { message } }, 400),
        json(
          {
            error: {
              message:
                "The request failed because the output image may be related to copyright restrictions. Request id: q_jmLpClQU9tFPTUaeUxY",
            },
          },
          400,
        ),
        json({ error: { message } }, 500),
        json({ error: { message } }, 500),
      ]);
      const params = {
        providerModel: "aimlapi/seedream-5.5-uncensored",
        prompt: "x",
        logger,
        locale: "en-GLOBAL",
        safetyIdentifier,
        fetchImpl,
        retryDelayMs: 0,
      } satisfies Parameters<typeof generateWithAimlapi>[0];
      const refusal = await generateWithAimlapi(params);
      expect(refusal).toMatchObject({
        success: true,
        data: {
          imageUrl: "",
          refusal: { kind: "contentPolicy", message: expect.any(String) },
        },
      });
      expect(info).toHaveBeenCalledWith(
        OperationalOutcome.AIMLAPI_IMAGE_POLICY_REFUSED,
        expect.objectContaining({ status: 400 }),
      );
      expect(error).not.toHaveBeenCalled();

      expect(await generateWithAimlapi(params)).toMatchObject({
        success: true,
        data: { imageUrl: "", refusal: { kind: "contentPolicy" } },
      });
      expect(info).toHaveBeenLastCalledWith(
        OperationalOutcome.AIMLAPI_IMAGE_POLICY_REFUSED,
        expect.objectContaining({
          refusalKind: "copyrightOutput",
          providerRequestId: "q_jmLpClQU9tFPTUaeUxY",
        }),
      );
      expect(error).not.toHaveBeenCalled();

      expect(await generateWithAimlapi(params)).toMatchObject({
        success: false,
      });
      expect(info.mock.calls.filter(([name]) => name === OperationalOutcome.AIMLAPI_SEEDREAM_SUBMITTED)).toHaveLength(3);
      expect(info.mock.calls.filter(([name]) => name === OperationalOutcome.AIMLAPI_SEEDREAM_COPYRIGHT_REFUSED)).toHaveLength(1);
      expect(info.mock.calls.filter(([name]) => name === OperationalOutcome.AIMLAPI_SEEDREAM_USAGE_POLICY_REFUSED)).toHaveLength(1);
      expect(error).toHaveBeenCalledWith(
        "[AIMLAPI Images] API error",
        expect.objectContaining({ status: 500 }),
      );
    } finally {
      info.mockRestore();
      error.mockRestore();
    }
  });

  test("gives a Flare safety refusal the localized result and retains the vendor error receipt", async () => {
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    try {
      const { fetchImpl } = scriptedFetch([
        json(
          {
            error: {
              message:
                "Your request was rejected by the safety system. If you believe this is an error, contact us at help@aimlapi.com and include the request ID fixture-flare_1.",
            },
          },
          400,
        ),
      ]);
      const result = await generateWithAimlapi({
        providerModel: "openai/gpt-image-2.6-flare",
        prompt: "fixture",
        logger,
        locale: "en-GLOBAL",
        safetyIdentifier,
        fetchImpl,
      });
      expect(result).toMatchObject({
        success: true,
        data: { imageUrl: "", refusal: { kind: "contentPolicy" } },
      });
      expect(error).toHaveBeenCalledWith(
        "[AIMLAPI Images] Provider content refusal",
        expect.objectContaining({
          status: 400,
          model: "openai/gpt-image-2.6-flare",
          refusalKind: "safetySystem",
          providerRequestId: "fixture-flare_1",
        }),
      );
    } finally {
      error.mockRestore();
    }
  });

  test("uses the input moderation code even when the vendor changes its wording", async () => {
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    try {
      const requestId = "fixture-input-refusal";
      const body = {
        error: { code: "moderation_blocked", message: "Input declined." },
        moderation_details: { moderation_stage: "input" },
      };
      const { fetchImpl } = scriptedFetch([
        Response.json(body, { status: 400, headers: { "x-request-id": requestId } }),
        json({ ...body, moderation_details: { moderation_stage: "output" } }, 400),
        json(body, 503),
        json(body, 503),
        json({ ...body, error: { code: "different_code" } }, 400),
      ]);
      const params = {
        providerModel: "openai/gpt-image-2.6-flare",
        prompt: "fixture",
        safetyIdentifier,
        logger,
        locale: "en-GLOBAL",
        fetchImpl,
        retryDelayMs: 0,
      } satisfies Parameters<typeof generateWithAimlapi>[0];
      expect(await generateWithAimlapi(params)).toMatchObject({
        success: true,
        data: { imageUrl: "", refusal: { kind: "contentPolicy", message: expect.any(String) } },
      });
      expect(error).toHaveBeenCalledWith(
        "[AIMLAPI Images] Provider content refusal",
        expect.objectContaining({
          status: 400,
          refusalKind: "inputModeration",
          moderationStage: "input",
          errorCode: "moderation_blocked",
          providerRequestId: requestId,
        }),
      );
      for (let index = 0; index < 3; index++) {
        expect((await generateWithAimlapi(params)).success).toBe(false);
      }
    } finally {
      error.mockRestore();
    }
  });

  test("classifies a successful HTTP response with a policy refusal and no image", async () => {
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    try {
      const { fetchImpl } = scriptedFetch([
        json({ data: [], message: "This request cannot be processed due to Provider's usage policy violation." }),
        json({ data: [] }),
      ]);
      const params = {
        providerModel: "google/gemini-nano-banana-2.1",
        prompt: "fixture",
        safetyIdentifier,
        logger,
        locale: "en-GLOBAL",
        fetchImpl,
      } satisfies Parameters<typeof generateWithAimlapi>[0];
      expect(await generateWithAimlapi(params)).toMatchObject({
        success: true,
        data: { imageUrl: "", refusal: { kind: "contentPolicy" } },
      });
      expect(error).toHaveBeenLastCalledWith(
        "[AIMLAPI Images] Provider content refusal",
        expect.objectContaining({ status: 200, refusalKind: "usagePolicy" }),
      );
      expect((await generateWithAimlapi(params)).success).toBe(false);
      expect(error).toHaveBeenLastCalledWith(
        "[AIMLAPI Images] No image URL in response",
        expect.objectContaining({ status: 200 }),
      );
    } finally {
      error.mockRestore();
    }
  });

  test("Gemini image: 1K at the asked ratio, a square when none, reference in image_urls", async () => {
    const reply = (): Response =>
      json({
        data: [{ url: "https://files.aimlapi.com/files/b.png" }],
        meta: { usage: { credits_used: 1, usd_spent: 0.067203 } },
      });
    const { fetchImpl, calls } = scriptedFetch([reply(), reply(), reply()]);
    const run = (
      aspectRatio: string | undefined,
      inputMediaUrl: string | undefined,
    ): ReturnType<typeof generateWithAimlapi> =>
      generateWithAimlapi({
        providerModel: "google/gemini-3.1-flash-image-preview",
        prompt: "a red apple",
        aspectRatio,
        inputMediaUrl,
        logger,
        locale: "en-GLOBAL",
        safetyIdentifier,
        fetchImpl,
      });
    const first = await run("16:9", undefined);
    expect(first.success && first.data.upstreamCostUsd).toBe(0.067203);
    await run(undefined, undefined);
    await run(undefined, "data:image/png;base64,AAAA");
    expect(calls.map((call) => JSON.parse(call.body ?? "{}"))).toEqual([
      {
        model: "google/gemini-3.1-flash-image-preview",
        prompt: "a red apple",
        safety_identifier: safetyIdentifier,
        resolution: "1K",
        aspect_ratio: "16:9",
      },
      {
        model: "google/gemini-3.1-flash-image-preview",
        prompt: "a red apple",
        safety_identifier: safetyIdentifier,
        resolution: "1K",
        aspect_ratio: "1:1",
      },
      {
        model: "google/gemini-3.1-flash-image-preview",
        prompt: "a red apple",
        safety_identifier: safetyIdentifier,
        resolution: "1K",
        image_urls: ["data:image/png;base64,AAAA"],
      },
    ]);
    expect(
      calls.every(
        (call) => call.url === "https://api.aimlapi.com/v1/images/generations",
      ),
    ).toBe(true);
  });

  test("GPT Image: WxH size on generations, the reference as a multipart edit", async () => {
    const reply = (): Response =>
      json({
        data: [{ url: "https://files.aimlapi.com/files/c.png" }],
        meta: { usage: { credits_used: 1, usd_spent: 0.030492 } },
      });
    const { fetchImpl, calls } = scriptedFetch([
      reply(),
      new Response(new Uint8Array([137, 80, 78, 71]), {
        headers: { "content-type": "image/png" },
      }),
      reply(),
    ]);
    const generated = await generateWithAimlapi({
      providerModel: "openai/gpt-image-2.6-flare",
      prompt: "a red apple",
      aspectRatio: "3:2",
      logger,
      locale: "en-GLOBAL",
      safetyIdentifier,
      fetchImpl,
    });
    expect(generated.success && generated.data.submittedSize).toBe(
      "1536x1024",
    );
    expect(JSON.parse(calls[0]?.body ?? "{}")).toEqual({
      model: "openai/gpt-image-2.6-flare",
      prompt: "a red apple",
      safety_identifier: safetyIdentifier,
      size: "1536x1024",
      response_format: "url",
    });

    const edited = await generateWithAimlapi({
      providerModel: "openai/gpt-image-2.6-flare",
      prompt: "make it green",
      inputMediaUrl: "https://example.com/apple.png",
      logger,
      locale: "en-GLOBAL",
      safetyIdentifier,
      fetchImpl,
    });
    expect(edited.success && edited.data.imageUrl).toBe(
      "https://files.aimlapi.com/files/c.png",
    );
    expect(calls[1]?.url).toBe("https://example.com/apple.png");
    expect(calls[2]?.url).toBe("https://api.aimlapi.com/v1/images/edits");
    const form = calls[2]?.form;
    expect(form?.get("model")).toBe("openai/gpt-image-2.6-flare");
    expect(form?.get("prompt")).toBe("make it green");
    expect(form?.get("safety_identifier")).toBe(safetyIdentifier);
    expect(form?.get("size")).toBe("1024x1024");
    const image = form?.get("image");
    expect(image instanceof File && image.type).toBe("image/png");
  });

  test("names the env key when AIMLAPI_API_KEY is missing", async () => {
    agentEnv.AIMLAPI_API_KEY = undefined;
    const { fetchImpl, calls } = scriptedFetch([]);
    const result = await generateWithAimlapi({
      providerModel: "aimlapi/seedream-5.5-uncensored",
      prompt: "x",
      logger,
      locale: "en-GLOBAL",
      safetyIdentifier,
      fetchImpl,
    });
    expect(!result.success && result.message).toContain("AIMLAPI_API_KEY");
    expect(calls).toHaveLength(0);
  });

  test("retries once on transient HTTP 500 and recovers with the generated image", async () => {
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    try {
      const { fetchImpl, calls } = scriptedFetch([
        Response.json(
          {
            error: {
              message:
                "The provider completed without returning any image output.",
            },
          },
          { status: 500, headers: { "x-request-id": "fixture-job-1" } },
        ),
        Response.json(
          {
            data: [{ url: "https://files.aimlapi.com/files/recovered.png" }],
            meta: { usage: { credits_used: 1, usd_spent: 0.067 } },
          },
          { status: 200, headers: { "x-request-id": "fixture-job-2" } },
        ),
      ]);
      const result = await generateWithAimlapi({
        providerModel: "google/gemini-nano-banana-3",
        prompt: "edit lighting",
        inputMediaUrl: "data:image/png;base64,AAAA",
        logger,
        locale: "en-GLOBAL",
        safetyIdentifier,
        fetchImpl,
        retryDelayMs: 0,
      });
      expect(calls).toHaveLength(2);
      expect(result.success && result.data).toMatchObject({
        imageUrl: "https://files.aimlapi.com/files/recovered.png",
        providerJobId: "fixture-job-2",
        upstreamCostUsd: 0.067,
      });
      expect(error).not.toHaveBeenCalled();
      expect(info).toHaveBeenCalledWith(
        "[AIMLAPI Images] Recovered after upstream HTTP 5xx",
        expect.objectContaining({
          model: "google/gemini-nano-banana-3",
          previousStatus: 500,
          previousProviderJobId: "fixture-job-1",
          providerJobId: "fixture-job-2",
        }),
      );
    } finally {
      info.mockRestore();
      error.mockRestore();
    }
  });

  test("logs both attempts when HTTP 5xx persists on retry", async () => {
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    try {
      const { fetchImpl, calls } = scriptedFetch([
        Response.json(
          { error: { message: "Internal failure 1" } },
          { status: 500, headers: { "x-request-id": "fixture-fail-1" } },
        ),
        Response.json(
          { error: { message: "Internal failure 2" } },
          { status: 502, headers: { "x-request-id": "fixture-fail-2" } },
        ),
      ]);
      const result = await generateWithAimlapi({
        providerModel: "google/gemini-nano-banana-3",
        prompt: "edit lighting",
        logger,
        locale: "en-GLOBAL",
        safetyIdentifier,
        fetchImpl,
        retryDelayMs: 0,
      });
      expect(calls).toHaveLength(2);
      expect(result.success).toBe(false);
      expect(error).toHaveBeenCalledWith(
        "[AIMLAPI Images] API error",
        expect.objectContaining({
          status: 502,
          attempts: 2,
          previousStatus: 500,
          previousProviderJobId: "fixture-fail-1",
          providerJobId: "fixture-fail-2",
        }),
      );
    } finally {
      error.mockRestore();
    }
  });
});

describe("Seedream 5.5 AI/ML API catalogue entry", () => {
  test("keeps the documented price and 18+ consent under the provider-specific name", () => {
    const option = getImageGenModelById(
      ImageGenModelId.SEEDREAM_5_5_UNCENSORED,
    );
    expect(option && "creditCostPerImage" in option && option.creditCostPerImage).toBe(2.4);
    expect(option && calculateCreditCost(option, 0, 0)).toBeGreaterThan(2.4);
    expect(option?.name).toBe("Seedream 5.5 (AI/ML API)");
    expect(
      imageGenModelDefinitions[ImageGenModelId.SEEDREAM_5_5_UNCENSORED].content,
    ).toBe(ContentLevel.OPEN);
    expect(requiresModelConsent(option?.content, option?.utilities)).toBe(true);
  });
});

describe("Google and OpenAI image routes on AI/ML API", () => {
  test("every offered ratio is one the provider accepts", () => {
    const routeRatios = (id: ImageGenModelId): readonly string[] => {
      const option = getImageGenModelById(id);
      return option && "supportedAspectRatios" in option
        ? (option.supportedAspectRatios ?? [])
        : [];
    };
    for (const id of [
      ImageGenModelId.GEMINI_3_1_FLASH_IMAGE_PREVIEW,
      ImageGenModelId.GEMINI_NANO_BANANA_2_1,
    ]) {
      expect(getImageGenModelById(id)?.apiProvider).toBe(ApiProvider.AIMLAPI);
      expect(routeRatios(id)).toEqual([...AIMLAPI_GEMINI_ASPECT_RATIOS]);
    }
    for (const id of [
      ImageGenModelId.GPT_IMAGE_2_6_FLARE,
      ImageGenModelId.GPT_IMAGE_2_6_SUNBURST,
    ]) {
      expect(getImageGenModelById(id)?.apiProvider).toBe(ApiProvider.AIMLAPI);
      expect(routeRatios(id)).toEqual(AIMLAPI_GPT_IMAGE_ASPECT_RATIOS);
    }
    for (const ratio of AIMLAPI_GPT_IMAGE_ASPECT_RATIOS) {
      const [width = 0, height = 0] = aimlapiGptImageSize(ratio)
        .split("x")
        .map(Number);
      expect(width % 16).toBe(0);
      expect(height % 16).toBe(0);
      expect(width * height).toBeGreaterThanOrEqual(655_360);
    }
  });

  test("Google and OpenAI image models resolve to a route OpenRouter does not refuse", () => {
    for (const id of [
      ImageGenModelId.GEMINI_3_1_FLASH_IMAGE_PREVIEW,
      ImageGenModelId.GEMINI_3_PRO_IMAGE_PREVIEW,
      ImageGenModelId.GEMINI_NANO_BANANA_2_1,
      ImageGenModelId.GPT_IMAGE_2_6_FLARE,
      ImageGenModelId.GPT_IMAGE_2_6_SUNBURST,
    ]) {
      expect(getImageGenModelById(id)?.apiProvider).not.toBe(
        ApiProvider.OPENROUTER,
      );
    }
  });
});
