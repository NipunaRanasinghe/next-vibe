import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { rootlessToolExecutionContext } from "next-vibe/core/execution-context";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { createEndpointLogger } from "next-vibe/logger/server";
import { Platform } from "next-vibe/platforms/platforms";

import { scopedTranslation as creditsTranslation } from "@/credits/i18n";

import * as fixtureFetch from "../ai-stream/testing/fetch-cache";
import * as storageIndex from "../chat/storage/index";
import { ApiProvider } from "../models/models";
import * as media from "../shared/media-generation";
import definition from "./definition";
import { scopedTranslation } from "./i18n";
import * as models from "./models";
import * as modelsLabProvider from "./providers/modelslab";
import * as openRouterProvider from "./providers/openrouter";
import { VideoGenerationRepository } from "./repository";

afterEach(() => mock.restore());

describe("VideoGenerationRepository credit hold lifecycle", () => {
  it.each([
    models.VideoGenModelId.VEO_3_1_LITE,
    models.VideoGenModelId.GEMINI_OMNI_1_2_FLASH,
    models.VideoGenModelId.GROK_IMAGINE_VIDEO_1_5_LITE,
  ])("rejects a video reference before reserving credits for %s", async (model) => {
    const { t } = scopedTranslation.scopedT("en-US");
    const logger = createEndpointLogger(false, "en-US");
    const balance = spyOn(media, "checkMediaBalance");
    const request = definition.POST.requestSchema.parse({
      model,
      prompt: "Offline input fixture",
      frameReferences: [{ url: "https://example.test/clip.mp4", role: "reference" }],
    });
    const result = await VideoGenerationRepository.generateVideo(
      request,
      {
        isPublic: false,
        id: crypto.randomUUID(),
        leadId: crypto.randomUUID(),
        roles: [UserPermissionRole.CUSTOMER],
      },
      "en-US",
      logger,
      t,
      rootlessToolExecutionContext(),
      Platform.AI,
    );
    expect(result).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.VALIDATION_ERROR,
      expected: true,
    });
    expect(balance).not.toHaveBeenCalled();
  });

  it("reserves before dispatch, settles the hold once on success, and releases on provider failure", async () => {
    const model = models.videoGenModelOptions.find(
      ({ id, apiProvider }) =>
        id === models.VideoGenModelId.KLING_V2_5_TURBO_T2V &&
        apiProvider === ApiProvider.MODELSLAB,
    );
    if (!model) {
      expect.unreachable("missing ModelsLab Kling T2V route");
    }
    spyOn(models, "getVideoGenModelById").mockReturnValue(model);
    const { t } = scopedTranslation.scopedT("en-US");
    const { t: tCredits } = creditsTranslation.scopedT("en-US");
    const logger = createEndpointLogger(false, "en-US");
    const user = {
      isPublic: false as const,
      id: "22222222-2222-4222-8222-222222222222",
      leadId: "11111111-1111-4111-8111-111111111111",
      roles: [UserPermissionRole.CUSTOMER],
    };
    const releaseCalls: boolean[] = [];
    const balance = spyOn(media, "checkMediaBalance").mockImplementation(async () =>
      success({
        tCredits,
        holdId: "hold-kling-1",
        releaseHold: async (settled = false) => {
          releaseCalls.push(settled);
        },
      }),
    );
    const deduct = spyOn(media, "deductMediaCredits").mockResolvedValue(success(undefined));
    spyOn(fixtureFetch, "createFixtureFetch").mockReturnValue(
      Object.assign(
        mock(async () => new Response(new Uint8Array([0, 0, 0, 8]), { status: 200 })),
        { preconnect: fetch.preconnect },
      ),
    );
    spyOn(storageIndex.getStorageAdapter(), "uploadFile").mockResolvedValue({
      url: "/api/en-US/vibe/agent/chat/threads/files/t/clip.mp4",
      fileId: "clip.mp4",
      metadata: {
        id: "clip.mp4",
        filename: "clip.mp4",
        originalFilename: "clip.mp4",
        mimeType: "video/mp4",
        size: 4,
        uploadedAt: new Date(),
        threadId: "t",
      },
    });
    const provider = spyOn(modelsLabProvider, "generateVideoWithModelsLab")
      .mockResolvedValueOnce(
        success({
          videoUrl: "https://modelslab.example.test/clip.mp4",
          videoBuffer: Buffer.from([0x00, 0x00, 0x00, 0x18]),
          providerJobId: "195872463",
        }),
      )
      .mockResolvedValueOnce(
        fail({
          message: t("post.errors.generationFailedUnknown"),
          errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
        }),
      );

    const request = definition.POST.requestSchema.parse({
      model: model.id,
      prompt: "Ocean waves at dusk",
    });

    const ok = await VideoGenerationRepository.generateVideo(
      request,
      user,
      "en-US",
      logger,
      t,
      rootlessToolExecutionContext(),
      Platform.NEXT_API,
    );
    expect(ok.success).toBe(true);
    expect(balance.mock.calls[0]?.[5]).toEqual({ reserve: true });
    expect(deduct).toHaveBeenCalledTimes(1);
    expect(deduct.mock.calls[0]?.[8]).toEqual(["hold-kling-1"]);
    expect(releaseCalls).toEqual([true]);

    const failed = await VideoGenerationRepository.generateVideo(
      request,
      user,
      "en-US",
      logger,
      t,
      rootlessToolExecutionContext(),
      Platform.NEXT_API,
    );
    expect(failed.success).toBe(false);
    expect(provider).toHaveBeenCalledTimes(2);
    expect(deduct).toHaveBeenCalledTimes(1);
    expect(releaseCalls).toEqual([true, false]);
  });

  it("verifies Studio quotes, bills the catalog quote for a full clip, and refuses a short clip", async () => {
    const model = models.VideoGenModelId.GROK_IMAGINE_VIDEO_1_5_LITE;
    const { t } = scopedTranslation.scopedT("en-US");
    const { t: tCredits } = creditsTranslation.scopedT("en-US");
    const logger = createEndpointLogger(false, "en-US");
    const user = {
      isPublic: false as const,
      id: crypto.randomUUID(),
      leadId: crypto.randomUUID(),
      roles: [UserPermissionRole.CUSTOMER],
    };
    const releaseHold = mock(async (_settled?: boolean) => undefined);
    const balance = spyOn(media, "checkMediaBalance").mockResolvedValue(
      success({ tCredits, holdId: "studio-hold", releaseHold }),
    );
    const deduct = spyOn(media, "deductMediaCredits").mockResolvedValue(success(undefined));
    const provider = spyOn(openRouterProvider, "generateVideoWithOpenRouter").mockResolvedValue(
      success({ videoUrl: "https://example.test/clip.mp4", upstreamCostUsd: 2.11 }),
    );
    let seconds = 15;
    spyOn(fixtureFetch, "createFixtureFetch").mockReturnValue(
      Object.assign(
        mock(async () => {
          const mp4 = Buffer.alloc(36);
          mp4.writeUInt32BE(36, 0);
          mp4.write("moov", 4);
          mp4.writeUInt32BE(28, 8);
          mp4.write("mvhd", 12);
          mp4.writeUInt32BE(1_000, 28);
          mp4.writeUInt32BE(seconds * 1_000, 32);
          return new Response(mp4, { status: 200 });
        }),
        { preconnect: fetch.preconnect },
      ),
    );
    const upload = spyOn(storageIndex.getStorageAdapter(), "uploadFile").mockResolvedValue({
      fileId: "clip.mp4",
      url: "https://example.test/stored.mp4",
      metadata: {
        id: "clip.mp4",
        filename: "clip.mp4",
        originalFilename: "clip.mp4",
        mimeType: "video/mp4",
        size: 36,
        uploadedAt: new Date(),
        threadId: "test",
      },
    });
    const generate = (quotedCredits: number) =>
      VideoGenerationRepository.generateVideo(
        definition.POST.requestSchema.parse({
          model,
          prompt: "A paper boat drifting down a stream",
          duration: 15,
          saveToStudio: true,
          quotedCredits,
        }),
        user,
        "en-US",
        logger,
        t,
        rootlessToolExecutionContext(),
        Platform.NEXT_API,
      );
    expect(await generate(575.6)).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.CONFLICT,
    });
    expect(balance).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();

    expect(await generate(81.9)).toMatchObject({
      success: true,
      data: { creditCost: 81.9, outputResolution: "480p", durationSeconds: 15 },
    });
    expect(provider.mock.calls[0]?.[0]).toMatchObject({ resolution: "480p" });
    expect(deduct.mock.calls[0]?.[1]).toBe(81.9);
    expect(deduct.mock.calls[0]?.[7]).toBe(2.11);

    seconds = 4;
    expect(await generate(81.9)).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
    });
    expect(upload).toHaveBeenCalledTimes(1);
    expect(deduct).toHaveBeenCalledTimes(1);
    expect(releaseHold.mock.calls).toEqual([[true], [false]]);
  });
});
