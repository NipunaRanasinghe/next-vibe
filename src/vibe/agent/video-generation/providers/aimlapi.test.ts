import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { ErrorResponseTypes } from "next-vibe/core/route/response.schema";
import { createEndpointLogger } from "next-vibe/logger/server";

import { agentEnv } from "../../env";
import {
  classifyImageProviderError,
  ImageProviderFailureKind,
} from "../../image-generation/provider-error";
import { ApiProvider } from "../../models/models";
import { ContentLevel } from "../../skills/enum";
import {
  VideoGenModelId,
  videoClipCredits,
  videoGenModelDefinitions,
  videoGenModelOptions,
} from "../models";
import {
  aimlapiVideoMediaFields,
  aimlapiVideoResolution,
  generateVideoWithAimlapi,
} from "./aimlapi";

interface RecordedCall {
  url: string;
  method: string;
  body: Record<string, string | number | boolean> | undefined;
}

/** Scripted fetch: each call takes the next response, every call is recorded. */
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
    const body: Record<string, string | number | boolean> | undefined =
      typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ url: String(input), method: init?.method ?? "GET", body });
    return queue.shift() ?? new Response("{}", { status: 500 });
  };
  return {
    fetchImpl: Object.assign(handler, { preconnect: fetch.preconnect }),
    calls,
  };
}

const json = (body: object, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      // Collapse pollDelay to 10ms (same marker a fixture replay carries).
      "x-vibe-fixture-replay": "true",
    },
  });

const logger = createEndpointLogger(false, "en-GLOBAL");

const safetyIdentifier = "a".repeat(64);
const baseParams: {
  providerModel: string;
  prompt: string;
  durationSeconds: number;
  safetyIdentifier: string;
  resolution: string;
  locale: CountryLanguage;
} = {
  providerModel: "aimlapi/seedance-2.5-flash-uncensored",
  prompt: "a red ball bouncing once",
  durationSeconds: 5,
  safetyIdentifier,
  resolution: "480p",
  locale: "en-GLOBAL",
};

describe("generateVideoWithAimlapi", () => {
  let originalKey: typeof agentEnv.AIMLAPI_API_KEY;
  beforeEach(() => {
    originalKey = agentEnv.AIMLAPI_API_KEY;
    agentEnv.AIMLAPI_API_KEY = "local-provider-fixture";
  });
  afterEach(() => {
    agentEnv.AIMLAPI_API_KEY = originalKey;
  });

  test("submits audio off, polls queued/generating, returns url + real cost", async () => {
    const { fetchImpl, calls } = scriptedFetch([
      json({ id: "gen-1", status: "queued" }),
      json({ id: "gen-1", status: "queued" }),
      // Busy mid-job: keep polling, the job runs on upstream.
      json({ message: "Service Unavailable" }, 503),
      json({ id: "gen-1", status: "generating" }),
      json({
        id: "gen-1",
        status: "completed",
        video: { url: "https://cdn.aimlapi.com/clip.mp4" },
        meta: { usage: { credits_used: 840001, usd_spent: 0.4200005 } },
      }),
    ]);
    const jobIds: string[] = [];
    const result = await generateVideoWithAimlapi({
      ...baseParams,
      onProviderJobId: (id) => jobIds.push(id),
      logger,
      fetchImpl,
    });
    expect(result.success).toBe(true);
    if (!result.success) {
      return;
    }
    expect(result.data).toEqual({
      videoUrl: "https://cdn.aimlapi.com/clip.mp4",
      upstreamCostUsd: 0.4200005,
      providerJobId: "gen-1",
      jobTiming: {
        submitMs: expect.any(Number),
        pollDelayMs: expect.any(Number),
        pollRequestMs: expect.any(Number),
        pollCount: 4,
        failedPollCount: 1,
        initialEtaSeconds: null,
        providerGenerationTime: null,
      },
    });
    expect(jobIds).toEqual(["gen-1"]);
    expect(calls[0]).toEqual({
      url: "https://api.aimlapi.com/v2/video/generations",
      method: "POST",
      body: {
        model: "aimlapi/seedance-2.5-flash-uncensored",
        prompt: "a red ball bouncing once",
        duration: 5,
        safety_identifier: safetyIdentifier,
        generate_audio: false,
        resolution: "480p",
      },
    });
    expect(calls[1]?.url).toBe(
      "https://api.aimlapi.com/v2/video/generations?generation_id=gen-1",
    );
    expect(calls).toHaveLength(5);
  });

  test("accepts the array form of the video field", async () => {
    const { fetchImpl } = scriptedFetch([
      json({ id: "gen-2", status: "queued" }),
      json({
        id: "gen-2",
        status: "completed",
        video: [{ url: "https://cdn.aimlapi.com/a.mp4" }],
        meta: null,
      }),
    ]);
    const result = await generateVideoWithAimlapi({
      ...baseParams,
      logger,
      fetchImpl,
    });
    expect(result.success && result.data.videoUrl).toBe(
      "https://cdn.aimlapi.com/a.mp4",
    );
    expect(result.success && result.data.upstreamCostUsd).toBeUndefined();
  });

  test("the BytePlus copyright output filter is a refusal, not an outage", async () => {
    // Verbatim from the paid trial (vid_M3, 2026-12-06), not charged.
    const { fetchImpl } = scriptedFetch([
      json({ id: "NzejEel9j18zIk8SupDV9", status: "queued" }),
      json({
        id: "NzejEel9j18zIk8SupDV9",
        status: "error",
        error: {
          name: "ProviderError",
          message:
            "The request failed because the output video may be related to copyright restrictions. Request id: 02179656512588700000000000000000000ffffc0a89bba1c35df",
        },
      }),
    ]);
    const result = await generateVideoWithAimlapi({
      ...baseParams,
      logger,
      fetchImpl,
    });
    expect(result.success).toBe(false);
    if (result.success) {
      return;
    }
    expect(result.errorType?.errorKey).toBe(
      ErrorResponseTypes.BAD_REQUEST.errorKey,
    );
    expect(classifyImageProviderError(result.message)).toBe(
      ImageProviderFailureKind.CONTENT_POLICY,
    );
  });

  test("a rejected submit carries the provider's reason and status", async () => {
    const { fetchImpl, calls } = scriptedFetch([
      json({ message: ["duration must not be greater than 30"] }, 400),
    ]);
    const result = await generateVideoWithAimlapi({
      ...baseParams,
      durationSeconds: 31,
      logger,
      fetchImpl,
    });
    expect(result.success).toBe(false);
    expect(!result.success && result.message).toContain(
      "duration must not be greater than 30 (HTTP 400)",
    );
    expect(calls).toHaveLength(1);
  });

  test("names the env key when AIMLAPI_API_KEY is missing", async () => {
    agentEnv.AIMLAPI_API_KEY = undefined;
    const { fetchImpl, calls } = scriptedFetch([]);
    const result = await generateVideoWithAimlapi({
      ...baseParams,
      logger,
      fetchImpl,
    });
    expect(!result.success && result.message).toContain("AIMLAPI_API_KEY");
    expect(calls).toHaveLength(0);
  });
});

describe("AI/ML API uncensored video catalogue", () => {
  const route = (id: VideoGenModelId): (typeof videoGenModelOptions)[number] => {
    const found = videoGenModelOptions.find(
      (option) => option.id === id && option.apiProvider === ApiProvider.AIMLAPI,
    );
    if (!found) {
      expect.unreachable(`missing AI/ML API route for ${id}`);
    }
    return found;
  };

  test("hand-kept per-second prices match the trial's real charges (2026-12-06)", () => {
    const full = route(VideoGenModelId.SEEDANCE_2_5_UNCENSORED);
    // 5 s clip: $0.5695 at 480p, $1.225 at 720p; Flash 480p $0.42.
    expect(full.pricingByResolution).toEqual({ "480p": 11.39, "720p": 24.5 });
    expect(full.creditCostPerSecond).toBe(11.39);
    const flash = route(VideoGenModelId.SEEDANCE_2_5_FLASH_UNCENSORED);
    expect(flash.pricingByResolution).toEqual({ "480p": 8.4 });
    expect(flash.supportedResolutions).toEqual(["480p"]);
    // Listed charge = real charge x markup, same as the reported-cost path.
    expect(videoClipCredits(full, 5, "480p")).toBeGreaterThan(56.95);
    expect(videoClipCredits(flash, 5, undefined)).toBeGreaterThan(42);
  });

  test("both models sit behind the 18+ uncensored consent", () => {
    for (const id of [
      VideoGenModelId.SEEDANCE_2_5_UNCENSORED,
      VideoGenModelId.SEEDANCE_2_5_FLASH_UNCENSORED,
    ]) {
      expect(videoGenModelDefinitions[id].content).toBe(ContentLevel.UNCENSORED);
      expect(route(id).generateAudio).toBe(false);
    }
  });
});

describe("Google video on AI/ML API", () => {
  test("Veo and Omni resolve to AI/ML API first, at Google's list rate", () => {
    const primary = (id: VideoGenModelId): (typeof videoGenModelOptions)[number] | undefined =>
      videoGenModelOptions.find((option) => option.id === id);
    const expected: ReadonlyArray<readonly [VideoGenModelId, string, number]> = [
      [VideoGenModelId.VEO_3_1, "google/veo-3.1-t2v", 40],
      [VideoGenModelId.VEO_3_1_FAST, "google/veo-3.1-t2v-fast", 10],
      [VideoGenModelId.VEO_3_1_LITE, "google/veo-3.1-lite-generate-001", 5],
      [VideoGenModelId.GEMINI_OMNI_1_2_FLASH, "google/gemini-omni-1.2-flash", 7.0831],
    ];
    for (const [id, providerModel, perSecond] of expected) {
      const route = primary(id);
      expect(route?.apiProvider).toBe(ApiProvider.AIMLAPI);
      expect(route?.providerModel).toBe(providerModel);
      expect(route?.creditCostPerSecond).toBe(perSecond);
      // The default this route sends (supportedResolutions[0]) is its 720p price.
      expect(route?.supportedResolutions?.[0]).toBe("720p");
      expect(route?.pricingByResolution?.["720p"]).toBe(perSecond);
    }
  });

  test("Veo: uppercase resolution, first/last frames, a reference animates as the first frame", () => {
    expect(aimlapiVideoResolution("google/veo-3.1-t2v", "720p")).toBe("720P");
    expect(aimlapiVideoResolution("google/gemini-omni-1.2-flash", "4K")).toBe("4k");
    expect(aimlapiVideoResolution("aimlapi/seedance-2.5-uncensored", "480p")).toBe("480p");
    expect(
      aimlapiVideoMediaFields("google/veo-3.1-t2v-fast", "9:16", [
        { role: "first", url: "data:image/png;base64,AA" },
        { role: "last", url: "https://example.test/end.png" },
      ]),
    ).toEqual({
      aspect_ratio: "9:16",
      image_url: "data:image/png;base64,AA",
      last_image_url: "https://example.test/end.png",
    });
    expect(
      aimlapiVideoMediaFields("google/veo-3.1-t2v", undefined, [
        { url: "https://example.test/ref.png" },
      ]),
    ).toEqual({ image_url: "https://example.test/ref.png" });
    expect(
      aimlapiVideoMediaFields("google/gemini-omni-1.2-flash", "16:9", [
        { role: "reference", url: "https://example.test/ref.png" },
      ]),
    ).toEqual({ aspect_ratio: "16:9", image_urls: ["https://example.test/ref.png"] });
    expect(aimlapiVideoMediaFields("aimlapi/seedance-2.5-uncensored", "16:9", undefined)).toEqual({});
  });
});
