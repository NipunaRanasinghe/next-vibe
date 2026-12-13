import { afterEach, beforeEach, expect, it, mock, spyOn } from "bun:test";
import { coreEnv } from "next-vibe/core/env";
import {
  DefaultFolderId,
  rootlessToolExecutionContext,
} from "next-vibe/core/execution-context";
import {
  ErrorResponseTypes,
  success,
} from "next-vibe/core/route/response.schema";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import { createEndpointLogger } from "next-vibe/logger/server";
import { Platform } from "next-vibe/platforms/platforms";
import sharp from "sharp";

import { scopedTranslation as creditsScopedTranslation } from "@/credits/i18n";

import { deliverStreamCancel } from "../../ai-stream/cancel/cancel-signal";
import {
  AbortReason,
  StreamAbortError,
} from "../../ai-stream/repository/core/constants";
import { LocalStreamRuns } from "../../ai-stream/repository/core/local-stream-runs";
import { scopedTranslation as aiStreamTranslation } from "../../ai-stream/stream/i18n";
import * as providerCostRecorder from "../../ai-stream/provider-costs/recorder";
import * as fetchCache from "../../ai-stream/testing/fetch-cache";
import { agentEnv } from "../../env";
import * as availability from "../../env-availability";
import { UncensoredConsentRepository } from "../../models/uncensored-consent/repository";
import * as mediaGeneration from "../../shared/media-generation";
import { ImageQuality, ImageSize } from "../enum";
import { scopedTranslation } from "../i18n";
import { ImageGenModelId } from "../models";
import { ImageGenerationRepository } from "../repository";
import { generateWithVenice } from "./venice";

let originalKey: typeof agentEnv.VENICE_AI_API_KEY;
beforeEach(() => {
  originalKey = agentEnv.VENICE_AI_API_KEY;
  agentEnv.VENICE_AI_API_KEY = "local-provider-fixture";
});
afterEach(() => {
  mock.restore();
  agentEnv.VENICE_AI_API_KEY = originalKey;
});

it.each([
  ["chroma", "9:16", "1024x1536"],
  ["chroma", undefined, "1024x1536"],
  ["lustify-v8", "9:16", "1024x1792"],
  ["lustify-v8", undefined, "1024x1792"],
])(
  "maps %s portrait preset (%s) before dispatch",
  async (model, aspectRatio, expectedSize) => {
    const handler = async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ): Promise<Response> => {
      expect(String(input)).toBe(
        "https://api.venice.ai/api/v1/images/generations",
      );
      const body: { size: string } = JSON.parse(String(init?.body));
      expect(body.size).toBe(expectedSize);
      if (model === "chroma" && body.size === "1024x1792") {
        return Response.json({ error: "Bad Request" }, { status: 400 });
      }
      return Response.json(
        { data: [{ b64_json: "AAAA" }] },
        { headers: { "cf-ray": "0123456789abcdef-FRA" } },
      );
    };
    const result = await generateWithVenice({
      providerModel: model,
      prompt: "fixture",
      size: ImageSize.PORTRAIT_1792,
      aspectRatio,
      fetchImpl: Object.assign(handler, { preconnect: fetch.preconnect }),
      locale: "en-US",
      logger: createEndpointLogger(false, "en-US"),
    });
    expect(result).toMatchObject({
      success: true,
      data: {
        submittedSize: expectedSize,
        providerEdgeId: "0123456789abcdef-FRA",
      },
    });
  },
);

it("sends an explicitly requested edit ratio and leaves the source ratio automatic otherwise", async () => {
  const source = await sharp({
    create: { width: 128, height: 256, channels: 3, background: "#2b6ec6" },
  })
    .png()
    .toBuffer();
  for (const aspectRatio of ["9:16", undefined]) {
    let sent = false;
    const handler = async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ): Promise<Response> => {
      expect(String(input)).toBe("https://api.venice.ai/api/v1/image/edit");
      const body: { aspect_ratio?: string } = JSON.parse(String(init?.body));
      expect(body.aspect_ratio).toBe(aspectRatio);
      sent = true;
      return new Response(new Uint8Array([1]), {
        headers: {
          "content-type": "image/webp",
          "cf-ray": "0123456789abcdef-FRA",
        },
      });
    };
    const result = await generateWithVenice({
      providerModel: "firered-image-edit",
      prompt: "x".repeat(1501),
      size: "1024x1024",
      inputMediaUrl: `data:image/png;base64,${source.toString("base64")}`,
      aspectRatio,
      fetchImpl: Object.assign(handler, { preconnect: fetch.preconnect }),
      locale: "en-US",
      logger: createEndpointLogger(false, "en-US"),
    });
    expect(sent).toBe(true);
    expect(result).toMatchObject({
      success: true,
      data: {
        providerEdgeId: "0123456789abcdef-FRA",
        veniceResponseEvidence: {
          status: 200,
          contentViolation: null,
          blurred: null,
          editReference: {
            kind: "inline",
            decodedBytes: source.byteLength,
            width: 128,
            height: 256,
            outputBytes: 1,
          },
        },
      },
    });
  }
});

it.each(["lustify-v8", "chroma"])(
  "retains %s's wire size and Venice content decision on a successful response",
  async (providerModel) => {
    const handler = mock(
      async (
        input: RequestInfo | URL,
        init?: RequestInit,
      ): Promise<Response> => {
        expect(new URL(String(input)).pathname).toBe(
          "/api/v1/images/generations",
        );
        const body: { size: string; moderation: string } = JSON.parse(
          String(init?.body),
        );
        expect(body.size).toBe("1024x1536");
        expect(body.moderation).toBe("low");
        return Response.json(
          { data: [{ b64_json: "AAAA" }] },
          {
            headers: {
              "x-venice-is-content-violation": "true",
              "x-venice-is-blurred": "false",
            },
          },
        );
      },
    );
    const result = await generateWithVenice({
      providerModel,
      prompt: "fixture",
      size: ImageSize.PORTRAIT_1792,
      aspectRatio: "3:4",
      fetchImpl: Object.assign(handler, { preconnect: fetch.preconnect }),
      locale: "en-US",
      logger: createEndpointLogger(false, "en-US"),
    });
    expect(result).toMatchObject({
      success: true,
      data: {
        submittedSize: "1024x1536",
        veniceResponseEvidence: {
          status: 200,
          contentViolation: true,
          blurred: false,
        },
      },
    });
  },
);

it.each([1500, 1501, 1716])(
  "enforces the Venice generations contract for a %i-character prompt",
  async (promptLength) => {
    const logger = createEndpointLogger(false, "en-US");
    const logged = spyOn(logger, "error").mockImplementation(() => undefined);
    const prompt = "x".repeat(promptLength);
    const handler = async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ): Promise<Response> => {
      expect(String(input)).toBe(
        "https://api.venice.ai/api/v1/images/generations",
      );
      const body: { prompt: string } = JSON.parse(String(init?.body));
      expect(body.prompt).toBe(prompt);
      return Response.json({ data: [{ b64_json: "AAAA" }] });
    };
    const dispatch = spyOn({ handler }, "handler");
    const result = await generateWithVenice({
      providerModel: "lustify-v8",
      prompt,
      size: ImageSize.SQUARE_1024,
      logger,
      locale: "en-US",
      fetchImpl: Object.assign(dispatch, { preconnect: fetch.preconnect }),
    });

    if (promptLength === 1500) {
      expect(result.success).toBe(true);
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(logged).not.toHaveBeenCalled();
    } else {
      expect(dispatch).not.toHaveBeenCalled();
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.errorType?.errorKey).toBe(
          ErrorResponseTypes.VALIDATION_ERROR.errorKey,
        );
        expect(result.message).toContain("Shorten the Venice image prompt");
        expect(result.message).toContain(String(promptLength));
      }
      expect(logged).toHaveBeenCalledWith(
        "[Venice Images] Generation prompt exceeds endpoint limit",
        expect.objectContaining({
          model: "lustify-v8",
          promptLength,
          promptLimit: 1500,
          promptUtf8Bytes: Buffer.byteLength(prompt),
          requestedSize: ImageSize.SQUARE_1024,
          providerDispatched: false,
        }),
      );
    }
  },
);

it.each([1500, 1501, 1540])(
  "enforces Qwen Edit's model limit before dispatch for a %i-character prompt",
  async (promptLength) => {
    const logger = createEndpointLogger(false, "en-US");
    const logged = spyOn(logger, "error").mockImplementation(() => undefined);
    const dispatch = mock(
      async (input: RequestInfo | URL): Promise<Response> => {
        expect(String(input)).toBe("https://api.venice.ai/api/v1/image/edit");
        return new Response(new Uint8Array([1]));
      },
    );
    const result = await generateWithVenice({
      providerModel: "qwen-edit-uncensored",
      prompt: "x".repeat(promptLength),
      size: ImageSize.SQUARE_1024,
      inputMediaUrl: "data:image/png;base64,AAAA",
      fetchImpl: Object.assign(dispatch, { preconnect: fetch.preconnect }),
      locale: "en-US",
      logger,
    });
    if (promptLength === 1500) {
      expect(result.success).toBe(true);
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(logged).not.toHaveBeenCalled();
    } else {
      expect(result).toMatchObject({
        success: false,
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
      expect(result.success ? null : result.message).toContain(
        "Shorten the Venice image prompt",
      );
      expect(dispatch).not.toHaveBeenCalled();
      expect(logged).toHaveBeenCalledWith(
        "[Venice Images] Edit prompt exceeds model limit",
        expect.objectContaining({
          model: "qwen-edit-uncensored",
          promptLength,
          promptLimit: 1500,
          providerDispatched: false,
        }),
      );
    }
  },
);

it("retries a busy model once before reporting an outage (prod 11-25 chroma 503)", async () => {
  let calls = 0;
  const handler = async (): Promise<Response> => {
    calls += 1;
    if (calls === 1) {
      return Response.json(
        { error: "The model is at capacity. Please try again later." },
        { status: 503, headers: { "retry-after": "0.01" } },
      );
    }
    return Response.json({ data: [{ b64_json: "AAAA" }] });
  };
  const result = await generateWithVenice({
    providerModel: "chroma",
    prompt: "fixture",
    size: "1024x1024",
    fetchImpl: Object.assign(handler, { preconnect: fetch.preconnect }),
    locale: "en-US",
    logger: createEndpointLogger(false, "en-US"),
  });
  expect(calls).toBe(2);
  expect(result.success).toBe(true);
});

it.each([
  [
    "Your prompt violates the content policy of Venice.ai or the model provider: private fixture",
    "contentPolicy",
    "prompt",
    "venice-or-model-provider",
  ],
  ["Unsupported image dimensions", "other", null, null],
])(
  "classifies a Venice 422 from its stated reason",
  async (reason, kind, subject, authority) => {
    for (const edit of [false, true]) {
      const logger = createEndpointLogger(false, "en-US");
      const logged = spyOn(logger, "error").mockImplementation(() => undefined);
      const outcomes = spyOn(logger, "info").mockImplementation(
        () => undefined,
      );
      let calls = 0;
      const handler = async (input: RequestInfo | URL): Promise<Response> => {
        expect(new URL(String(input)).pathname).toBe(
          edit ? "/api/v1/image/edit" : "/api/v1/images/generations",
        );
        calls++;
        return Response.json({ error: reason }, { status: 422 });
      };
      const result = await generateWithVenice({
        providerModel: edit ? "qwen-edit-uncensored" : "mai-image-2-7",
        prompt: "private fixture",
        size: "1024x1024",
        inputMediaUrl: edit ? "data:image/png;base64,AAAA" : null,
        fetchImpl: Object.assign(handler, { preconnect: fetch.preconnect }),
        locale: "en-US",
        logger,
      });
      expect(calls).toBe(1);
      if (kind === "contentPolicy") {
        expect(result).toMatchObject({
          success: true,
          data: {
            imageUrl: "",
            refusal: {
              kind: "contentPolicy",
              message: expect.stringContaining("No credits were charged"),
            },
          },
        });
        // Venice bills a refused edit (prod 2026-12-10 drain alert); a
        // refused creation shows no such charge.
        expect(
          result.success ? result.data.providerChargedRefusal : undefined,
        ).toBe(edit ? true : undefined);
        expect(logged).not.toHaveBeenCalled();
        expect(outcomes).toHaveBeenCalledTimes(1);
        expect(outcomes).toHaveBeenCalledWith(
          OperationalOutcome.VENICE_IMAGE_PROMPT_REFUSED,
          expect.objectContaining({
            operation: edit ? "edit" : "create",
            status: 422,
            failureKind: kind,
            reportedPolicySubject: subject,
            reportedPolicyAuthority: authority,
          }),
        );
        expect(JSON.stringify(outcomes.mock.calls)).not.toContain(
          "private fixture",
        );
        expect(JSON.stringify(result)).not.toContain("private fixture");
        continue;
      }
      expect(result.success).toBe(false);
      expect(outcomes).not.toHaveBeenCalled();
      expect(logged).toHaveBeenCalledWith(
        edit ? "[Venice Images] Edit API error" : "[Venice Images] API error",
        expect.objectContaining({
          status: 422,
          failureKind: kind,
          reportedPolicySubject: subject,
          reportedPolicyAuthority: authority,
          providerStepEvidence: expect.objectContaining(
            edit
              ? { referenceKind: "inline", referenceBase64Chars: 4 }
              : { firstStatus: 422, retryDelayMs: null, responseWasJson: true },
          ),
        }),
      );
      expect(JSON.stringify(logged.mock.calls)).not.toContain(
        "private fixture",
      );
      expect(result.success ? "" : result.message).not.toContain(
        "private fixture",
      );
    }
  },
);

it.each([
  "edit 422",
  "edit web page link",
  "black policy frame",
  "unclassified black frame",
])(
  "classifies a Venice %s response without settling credits",
  async (scenario) => {
    const pageLink = scenario === "edit web page link";
    const edit = scenario === "edit 422" || pageLink;
    const policyFrame = scenario === "black policy frame";
    const locale = "de-DE";
    const { t } = scopedTranslation.scopedT(locale);
    const logger = createEndpointLogger(false, locale);
    const log = spyOn(logger, "info").mockImplementation(() => undefined);
    spyOn(UncensoredConsentRepository, "gate").mockResolvedValue(success());
    spyOn(availability, "getEnvAvailability").mockResolvedValue({
      openRouter: false,
      claudeCode: false,
      voice: false,
      braveSearch: false,
      mojeekSearch: false,
      yepSearch: false,
      kagiSearch: false,
      anySearch: false,
      uncensoredAI: false,
      freedomGPT: false,
      gabAI: false,
      veniceAI: true,
      nanoGPT: false,
      openUncensored: false,
      scrappey: false,
      openAiImages: false,
      openAiStt: false,
      replicate: false,
      falAi: false,
      modelsLab: false,
      edenAiStt: false,
      deepgram: false,
      openAiTts: false,
      edenAiTts: false,
      elevenlabs: false,
      unbottledSystem: false,
      unbottledForce: false,
    });
    const releaseHold = mock(async (): Promise<void> => undefined);
    spyOn(mediaGeneration, "checkMediaBalance").mockResolvedValue(
      success({
        tCredits: creditsScopedTranslation.scopedT(locale).t,
        releaseHold,
      }),
    );
    const settle = spyOn(
      mediaGeneration,
      "deductMediaCredits",
    ).mockResolvedValue(success());
    const absorbed = spyOn(
      providerCostRecorder,
      "recordAbsorbedProviderCharge",
    ).mockResolvedValue(undefined);
    const errors = spyOn(logger, "error").mockImplementation(() => undefined);
    const black = await sharp({
      create: { width: 32, height: 32, channels: 3, background: "#000000" },
    })
      .webp()
      .toBuffer();
    const pageUrl = "https://93.184.215.14/reference";
    const dispatch = mock(
      async (input: RequestInfo | URL): Promise<Response> => {
        const url = new URL(String(input));
        if (pageLink) {
          expect(url.href).toBe(pageUrl);
          return new Response("<html>This page is not the image</html>", {
            headers: { "content-type": "Text/HTML; charset=utf-8" },
          });
        }
        if (edit) {
          expect(url.pathname).toBe("/api/v1/image/edit");
          return Response.json(
            {
              error:
                "Your prompt violates the content policy of Venice.ai or the model provider",
            },
            { status: 422 },
          );
        }
        if (url.protocol === "data:") {
          return new Response(Uint8Array.from(black));
        }
        expect(url.pathname).toBe("/api/v1/images/generations");
        return Response.json(
          { data: [{ b64_json: black.toString("base64") }] },
          {
            headers: {
              "x-venice-is-content-violation": String(policyFrame),
              "x-venice-is-blurred": "true",
            },
          },
        );
      },
    );
    spyOn(fetchCache, "createFixtureFetch").mockReturnValue(
      Object.assign(dispatch, { preconnect: (): void => undefined }),
    );

    const response = await ImageGenerationRepository.submit(
      {
        prompt: "local fixture",
        model: edit ? ImageGenModelId.QWEN_EDIT : ImageGenModelId.CHROMA,
        size: ImageSize.SQUARE_1024,
        quality: ImageQuality.STANDARD,
        ...(edit
          ? { inputMediaUrl: pageLink ? pageUrl : "data:image/png;base64,AAAA" }
          : {}),
      },
      {
        isPublic: true,
        leadId: crypto.randomUUID(),
        roles: [UserPermissionRole.PUBLIC],
      },
      locale,
      logger,
      t,
      rootlessToolExecutionContext(),
      Platform.NEXT_API,
    );

    expect(dispatch).toHaveBeenCalledTimes(edit ? 1 : 2);
    expect(absorbed).not.toHaveBeenCalled();
    if (scenario === "edit 422") {
      expect(settle).toHaveBeenCalledTimes(1);
      expect(settle.mock.calls[0]?.[1]).toBe(4.52);
      expect(settle.mock.calls[0]?.[7]).toBe(0.04);
      expect(settle.mock.calls[0]?.[10]).toBe(true);
    } else {
      expect(settle).not.toHaveBeenCalled();
    }
    expect(releaseHold).toHaveBeenCalledWith(scenario === "edit 422");
    if (pageLink) {
      expect(response).toMatchObject({
        success: false,
        expected: true,
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
        message: t("post.errors.referenceNotImage", {
          host: new URL(pageUrl).host,
        }),
      });
      expect(errors).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledWith(
        OperationalOutcome.VENICE_EDIT_WEB_PAGE_REFERENCE,
        expect.objectContaining({ status: 200 }),
      );
    } else if (edit || policyFrame) {
      expect(response).toMatchObject({
        success: true,
        isErrorResponse: true,
        data: {
          imageUrl: "",
          creditCost: edit ? 4.52 : 0,
          refusal: {
            kind: "contentPolicy",
            message: expect.stringContaining(
              edit ? "4,52 Credits abgebucht" : "keine Credits abgebucht",
            ),
          },
        },
      });
      expect(errors).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledWith(
        edit
          ? OperationalOutcome.VENICE_IMAGE_PROMPT_REFUSED
          : OperationalOutcome.VENICE_BLACK_IMAGE_REFUSED,
        expect.objectContaining(
          edit
            ? { operation: "edit", status: 422 }
            : {
                operation: "create",
                status: 200,
                blurred: true,
                width: 32,
                height: 32,
              },
        ),
      );
    } else {
      expect(response).toMatchObject({
        success: false,
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
        message: t("post.errors.blankImage"),
      });
      expect(log).not.toHaveBeenCalled();
      expect(errors).toHaveBeenCalledWith(
        "[ImageGen] Provider returned an all-black image - not billed",
        expect.objectContaining({
          providerStepEvidence: expect.objectContaining({
            veniceResponse: {
              status: 200,
              contentViolation: false,
              blurred: true,
            },
          }),
        }),
      );
    }
  },
);

it.each(["stop", "replacement", "watchdog"])(
  "returns the correct unbilled result when Venice generation is interrupted by %s",
  async (source) => {
    const locale = "de-DE";
    const { t } = scopedTranslation.scopedT(locale);
    const { t: aiStreamT } = aiStreamTranslation.scopedT(locale);
    const logger = createEndpointLogger(false, locale);
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const errors = spyOn(logger, "error").mockImplementation(() => undefined);
    spyOn(UncensoredConsentRepository, "gate").mockResolvedValue(success());
    spyOn(availability, "getEnvAvailability").mockResolvedValue({
      ...(await availability.getEnvAvailability()),
      veniceAI: true,
    });
    const releaseHold = mock(async (_settled?: boolean) => undefined);
    spyOn(mediaGeneration, "checkMediaBalance").mockResolvedValue(
      success({
        tCredits: creditsScopedTranslation.scopedT(locale).t,
        holdId: "image-hold",
        releaseHold,
      }),
    );
    const settle = spyOn(mediaGeneration, "deductMediaCredits");
    const user = {
      isPublic: true as const,
      leadId: crypto.randomUUID(),
      roles: [UserPermissionRole.PUBLIC],
    };
    const threadId = crypto.randomUUID();
    const controller = new AbortController();
    const deregister = LocalStreamRuns.register({
      threadId,
      runId: null,
      ownerKey: user.leadId,
      rootFolderId: DefaultFolderId.INCOGNITO,
      controller,
    });
    const dispatch = mock(
      (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        expect(new URL(String(input)).pathname).toBe(
          "/api/v1/images/generations",
        );
        expect(init?.signal).toBe(controller.signal);
        if (source === "stop") {
          expect(
            deliverStreamCancel(threadId, user, logger, () => undefined)
              .abortedNow,
          ).toBe(true);
        } else if (source === "replacement") {
          // A new user message replaced the run (setup.ts: SUPERSEDED).
          controller.abort(
            new StreamAbortError(
              AbortReason.SUPERSEDED,
              undefined,
              "replacement",
            ),
          );
        } else {
          controller.abort(
            new StreamAbortError(
              AbortReason.USER_CANCELLED,
              undefined,
              "watchdog",
            ),
          );
        }
        return Promise.reject(controller.signal.reason);
      },
    );
    spyOn(fetchCache, "createFixtureFetch").mockReturnValue(
      Object.assign(dispatch, { preconnect: (): void => undefined }),
    );

    try {
      const response = await ImageGenerationRepository.submit(
        {
          prompt: "local fixture",
          model: ImageGenModelId.CHROMA,
          size: ImageSize.SQUARE_1024,
          quality: ImageQuality.STANDARD,
        },
        user,
        locale,
        logger,
        t,
        {
          ...rootlessToolExecutionContext(),
          abortSignal: controller.signal,
          rootFolderId: DefaultFolderId.INCOGNITO,
          threadId,
        },
        Platform.AI,
      );

      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(settle).not.toHaveBeenCalled();
      expect(releaseHold).toHaveBeenCalledWith(false);
      if (source === "stop" || source === "replacement") {
        expect(response).toMatchObject({
          success: false,
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
          message: aiStreamT("errors.userDeclinedTool"),
        });
        expect(errors).not.toHaveBeenCalled();
        expect(info).toHaveBeenCalledWith(
          OperationalOutcome.VENICE_IMAGE_USER_CANCELLED,
          {
            model: "chroma",
            cancelSource: source === "stop" ? "local-request" : "replacement",
          },
        );
      } else {
        expect(response).toMatchObject({
          success: false,
          errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
        });
        expect(errors).toHaveBeenCalledWith("[Venice Images] Request failed", {
          error: AbortReason.USER_CANCELLED,
          errorName: "AbortError",
          errorCode: null,
          causeName: null,
          causeCode: null,
          callerSignalAborted: true,
          abortReason: `AbortError:${AbortReason.USER_CANCELLED}:watchdog`,
          isCallerAbortReason: true,
        });
        expect(
          info.mock.calls.some(
            ([message]) =>
              message === OperationalOutcome.VENICE_IMAGE_USER_CANCELLED,
          ),
        ).toBe(false);
      }
    } finally {
      deregister();
    }
  },
);

it.each([404, 502])(
  "handles a direct reference HTTP %i before paid edit dispatch",
  async (status) => {
    const logger = createEndpointLogger(false, "en-US");
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    const inputMediaUrl = "https://203.0.113.8/fixture-image.png";
    const dispatch = mock(
      async (input: RequestInfo | URL): Promise<Response> => {
        expect(String(input)).toBe(inputMediaUrl);
        return new Response(null, { status });
      },
    );
    const result = await generateWithVenice({
      providerModel: "qwen-edit-uncensored",
      prompt: "local fixture",
      inputMediaUrl,
      size: ImageSize.SQUARE_1024,
      fetchImpl: Object.assign(dispatch, { preconnect: (): void => undefined }),
      locale: "en-US",
      logger,
    });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.NOT_FOUND,
    });
    if (status === 404 && !result.success) {
      expect(result.expected).toBe(true);
      expect(result.message).toContain(
        "Upload the image or provide a direct link",
      );
      expect(info).toHaveBeenCalledWith(
        OperationalOutcome.REMOTE_IMAGE_MISSING,
        { tool: "venice-edit", status: 404 },
      );
      expect(error).not.toHaveBeenCalled();
    } else {
      expect(info).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledWith(
        "[Venice Images] Reference image fetch failed",
        expect.objectContaining({ status }),
      );
    }
  },
);

it.each([true, false])(
  "refuses a video reference before the Venice edit request (inline=%s)",
  async (inline) => {
    const logger = createEndpointLogger(false, "en-US");
    const request = mock(
      async () =>
        new Response("video", {
          headers: { "content-type": "video/mp4" },
        }),
    );
    const result = await generateWithVenice({
      providerModel: "qwen-edit-uncensored",
      prompt: "fixture",
      inputMediaUrl: inline
        ? "data:video/mp4;base64,dmlkZW8="
        : "https://example.com/fixture.mp4",
      size: ImageSize.SQUARE_1024,
      fetchImpl: Object.assign(request, { preconnect: fetch.preconnect }),
      locale: "en-US",
      logger,
    });
    expect(result).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.VALIDATION_ERROR,
      expected: true,
    });
    expect(request).toHaveBeenCalledTimes(inline ? 0 : 1);
  },
);

it.each([
  { body: "<html>private fixture</html>", bodyKind: "non-json" },
  { body: "null", bodyKind: "json-without-message" },
  { body: "", bodyKind: "empty" },
])(
  "retains the response shape of a $bodyKind edit failure",
  async ({ body, bodyKind }) => {
    const logger = createEndpointLogger(false, "en-US");
    const logged = spyOn(logger, "error").mockImplementation(() => undefined);
    const png = Buffer.alloc(24);
    png.set([0x89, 0x50, 0x4e, 0x47]);
    png.writeUInt32BE(4, 16);
    png.writeUInt32BE(3, 20);
    const handler = async (): Promise<Response> =>
      new Response(body, {
        status: 422,
        headers: { "x-venice-request-id": "fixture-edit" },
      });

    const result = await generateWithVenice({
      providerModel: "qwen-edit-uncensored",
      prompt: "fixture",
      size: ImageSize.SQUARE_1024,
      inputMediaUrl: `data:image/png;base64,${png.toString("base64")}`,
      fetchImpl: Object.assign(handler, { preconnect: fetch.preconnect }),
      locale: "en-US",
      logger,
    });

    expect(result.success).toBe(false);
    expect(logged).toHaveBeenCalledWith(
      "[Venice Images] Edit API error",
      expect.objectContaining({
        status: 422,
        providerStepEvidence: expect.objectContaining({
          providerJobId: "fixture-edit",
          responseBodyKind: bodyKind,
          responseBytes: Buffer.byteLength(body),
          referenceDimensions: { width: 4, height: 3 },
        }),
      }),
    );
    expect(JSON.stringify(logged.mock.calls)).not.toContain("private fixture");
  },
);

it("keeps the submitted fields Venice rejected without logging its validation values", async () => {
  const logger = createEndpointLogger(false, "en-US");
  const logged = spyOn(logger, "error").mockImplementation(() => undefined);
  const handler = mock(async (): Promise<Response> =>
    Response.json(
      {
        error: "Invalid request parameters",
        details: {
          _errors: [],
          aspect_ratio: { _errors: ["private validation detail"] },
          prompt: { _errors: [] },
          arbitrary_key: { _errors: ["unrecognized field"] },
        },
      },
      { status: 400 },
    ),
  );

  const result = await generateWithVenice({
    providerModel: "qwen-edit-uncensored",
    prompt: "fixture",
    size: ImageSize.SQUARE_1024,
    inputMediaUrl: "data:image/png;base64,AAAA",
    fetchImpl: Object.assign(handler, { preconnect: fetch.preconnect }),
    locale: "en-US",
    logger,
  });
  expect(result.success ? null : result.message).toContain(
    "Invalid request parameters",
  );
  expect(result.success ? null : result.message).not.toContain(
    "[object Object]",
  );
  expect(logged).toHaveBeenCalledWith(
    "[Venice Images] Edit API error",
    expect.objectContaining({
      status: 400,
      providerStepEvidence: expect.objectContaining({
        responseBodyKind: "json",
        invalidFields: ["aspect_ratio"],
      }),
    }),
  );
  expect(JSON.stringify(logged.mock.calls)).not.toContain(
    "private validation detail",
  );
});

it("groups an invalid app upload reference without retaining its path", async () => {
  const originalAppUrl = coreEnv.NEXT_PUBLIC_APP_URL;
  const logger = createEndpointLogger(false, "en-US");
  const logged = spyOn(logger, "error").mockImplementation(() => undefined);
  const origin = "https://93.184.215.14";
  const reference = `${origin}/files/uploads/2000/01/01/fixture/private-image.png`;
  const handler = async (input: RequestInfo | URL): Promise<Response> => {
    expect(String(input)).toBe(reference);
    return new Response(null, { status: 404 });
  };
  const dispatch = spyOn({ handler }, "handler");
  try {
    coreEnv.NEXT_PUBLIC_APP_URL = origin;
    const result = await generateWithVenice({
      providerModel: "qwen-edit-uncensored",
      prompt: "fixture",
      size: ImageSize.SQUARE_1024,
      inputMediaUrl: reference,
      fetchImpl: Object.assign(dispatch, { preconnect: fetch.preconnect }),
      locale: "en-US",
      logger,
    });
    expect(result).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.NOT_FOUND,
    });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledWith(
      "[Venice Images] Reference image fetch failed",
      expect.objectContaining({
        status: 404,
        ownPathKind: "files-uploads",
        ownPathDepth: 7,
      }),
    );
    expect(JSON.stringify(logged.mock.calls)).not.toContain("private-image");
  } finally {
    coreEnv.NEXT_PUBLIC_APP_URL = originalAppUrl;
  }
});

it("names an unloadable reference link instead of a provider error", async () => {
  const reference = "https://93.184.215.14/missing.png";
  const logger = createEndpointLogger(false, "en-US");
  const logged = spyOn(logger, "error").mockImplementation(() => undefined);
  const counted = spyOn(logger, "info").mockImplementation(() => undefined);
  const handler = async (input: RequestInfo | URL): Promise<Response> => {
    expect(String(input)).toBe(reference);
    return new Response("missing", { status: 404 });
  };
  const result = await generateWithVenice({
    providerModel: "firered-image-edit",
    prompt: "fixture",
    size: "1024x1024",
    inputMediaUrl: reference,
    fetchImpl: Object.assign(handler, { preconnect: fetch.preconnect }),
    locale: "en-US",
    logger,
  });
  expect(result.success).toBe(false);
  expect(result.success ? "" : result.message).toContain(
    "Upload the image or provide a direct link",
  );
  expect(result.success ? null : result.errorType?.errorKey).toBe(
    "errorTypes.not_found",
  );
  expect(counted).toHaveBeenCalledWith(
    OperationalOutcome.REMOTE_IMAGE_MISSING,
    { tool: "venice-edit", status: 404 },
  );
  expect(logged).not.toHaveBeenCalled();
});

it("reports a reference redirect refused by the guard without fetching its target", async () => {
  const logger = createEndpointLogger(false, "en-US");
  const logged = spyOn(logger, "error").mockImplementation(() => undefined);
  const reference = "https://93.184.215.14/reference.png";
  const handler = async (input: RequestInfo | URL): Promise<Response> => {
    expect(String(input)).toBe(reference);
    return new Response(null, {
      status: 302,
      headers: { location: "mailto:private-reference-fixture@example.test" },
    });
  };
  const dispatch = spyOn({ handler }, "handler");
  const result = await generateWithVenice({
    providerModel: "qwen-edit-uncensored",
    prompt: "fixture",
    size: ImageSize.SQUARE_1024,
    inputMediaUrl: reference,
    fetchImpl: Object.assign(dispatch, { preconnect: fetch.preconnect }),
    locale: "en-US",
    logger,
  });

  expect(result.success).toBe(false);
  expect(dispatch).toHaveBeenCalledTimes(1);
  expect(logged).toHaveBeenCalledWith(
    "[Venice Images] Reference image fetch failed",
    expect.objectContaining({
      status: null,
      providerStepEvidence: {
        redirectHops: 1,
        guardRefusal: "URL must use http or https",
      },
    }),
  );
  expect(JSON.stringify(logged.mock.calls)).not.toContain("example.test");
});

it("does not deadlock when a 404 reference image body was teed with an unconsumed sibling branch", async () => {
  // Mirrors Next.js createDedupeFetch cloning a GET 404 response via tee() and
  // retaining the second branch: awaiting refRes.body.cancel() hangs forever.
  const upstream = new ReadableStream<Uint8Array>({
    start(controller): void {
      controller.enqueue(new TextEncoder().encode("NoSuchKey"));
      controller.close();
    },
  });
  const [branch1, branch2] = upstream.tee();
  const logger = createEndpointLogger(false, "en-US");
  spyOn(logger, "error").mockImplementation(() => undefined);
  const reference = "https://93.184.215.14/missing-teed.png";
  let seenSignal: AbortSignal | null | undefined;
  const handler = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    expect(String(input)).toBe(reference);
    seenSignal = init?.signal;
    return new Response(branch1, { status: 404 });
  };
  try {
    const result = await generateWithVenice({
      providerModel: "qwen-edit-uncensored",
      prompt: "fixture",
      size: ImageSize.SQUARE_1024,
      inputMediaUrl: reference,
      fetchImpl: Object.assign(handler, { preconnect: fetch.preconnect }),
      locale: "en-US",
      logger,
    });
    expect(result).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.NOT_FOUND,
    });
    expect(seenSignal).toBeInstanceOf(AbortSignal);
  } finally {
    await branch2.cancel().catch(() => undefined);
  }
});

it("forwards abortSignal to both the reference image fetch and the Venice edit request", async () => {
  const logger = createEndpointLogger(false, "en-US");
  const abortController = new AbortController();
  const reference = "https://93.184.215.14/ref.png";
  const receivedSignals: Array<{
    url: string;
    signal: AbortSignal | null | undefined;
  }> = [];
  const handler = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = String(input);
    receivedSignals.push({ url, signal: init?.signal });
    if (url === reference) {
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: { "content-type": "image/png" },
      });
    }
    return new Response(new Uint8Array([5, 6, 7, 8]), {
      status: 200,
      headers: { "content-type": "image/webp" },
    });
  };

  const result = await generateWithVenice({
    providerModel: "qwen-edit-uncensored",
    prompt: "fixture",
    size: ImageSize.SQUARE_1024,
    inputMediaUrl: reference,
    fetchImpl: Object.assign(handler, { preconnect: fetch.preconnect }),
    abortSignal: abortController.signal,
    locale: "en-US",
    logger,
  });

  expect(result.success).toBe(true);
  expect(receivedSignals).toEqual([
    { url: reference, signal: abortController.signal },
    {
      url: "https://api.venice.ai/api/v1/image/edit",
      signal: abortController.signal,
    },
  ]);
});

it("ends a user Stop during a Venice edit as a cancellation, not a provider error", async () => {
  const logger = createEndpointLogger(false, "en-US");
  const info = spyOn(logger, "info").mockImplementation(() => undefined);
  const errors = spyOn(logger, "error").mockImplementation(() => undefined);
  const controller = new AbortController();
  const dispatch = mock(
    (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      expect(String(input)).toBe("https://api.venice.ai/api/v1/image/edit");
      expect(init?.signal).toBe(controller.signal);
      controller.abort(
        new StreamAbortError(
          AbortReason.USER_CANCELLED,
          undefined,
          "cancel-request",
        ),
      );
      return Promise.reject(controller.signal.reason);
    },
  );
  const result = await generateWithVenice({
    providerModel: "qwen-edit-uncensored",
    prompt: "fixture",
    size: ImageSize.SQUARE_1024,
    inputMediaUrl: `data:image/png;base64,${Buffer.from([1, 2, 3, 4]).toString("base64")}`,
    fetchImpl: Object.assign(dispatch, { preconnect: fetch.preconnect }),
    abortSignal: controller.signal,
    locale: "en-US",
    logger,
  });
  expect(result).toMatchObject({
    success: false,
    errorType: ErrorResponseTypes.VALIDATION_ERROR,
  });
  expect(errors).not.toHaveBeenCalled();
  expect(info).toHaveBeenCalledWith(
    OperationalOutcome.VENICE_IMAGE_USER_CANCELLED,
    { model: "qwen-edit-uncensored", cancelSource: "cancel-request" },
  );
});

it("names the abort behind an edit failure whose message is empty", async () => {
  const logger = createEndpointLogger(false, "en-US");
  const errors = spyOn(logger, "error").mockImplementation(() => undefined);
  const dispatch = mock((): Promise<Response> =>
    Promise.reject(new DOMException("", "AbortError")),
  );
  const result = await generateWithVenice({
    providerModel: "qwen-edit-uncensored",
    prompt: "fixture",
    size: ImageSize.SQUARE_1024,
    inputMediaUrl: `data:image/png;base64,${Buffer.from([1, 2, 3, 4]).toString("base64")}`,
    fetchImpl: Object.assign(dispatch, { preconnect: fetch.preconnect }),
    locale: "en-US",
    logger,
  });
  expect(result).toMatchObject({
    success: false,
    errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
  });
  expect(errors).toHaveBeenCalledWith("[Venice Images] Edit request failed", {
    model: "qwen-edit-uncensored",
    phase: "edit-headers",
    elapsedMs: expect.any(Number),
    status: null,
    providerJobId: null,
    providerEdgeId: null,
    error: "",
    errorName: "AbortError",
    errorCode: null,
    causeName: null,
    causeCode: null,
    callerSignalAborted: false,
    abortReason: null,
    isCallerAbortReason: false,
  });
});

it("keeps the Venice receipt and transport cause when the edit body read fails", async () => {
  const logger = createEndpointLogger(false, "en-US");
  const errors = spyOn(logger, "error").mockImplementation(() => undefined);
  const dispatch = mock(async (): Promise<Response> => {
    const body = new ReadableStream({
      start(controller) {
        const cause = Object.assign(new Error("connection reset"), {
          code: "ECONNRESET",
        });
        controller.error(new TypeError("fetch failed", { cause }));
      },
    });
    return new Response(body, {
      headers: {
        "x-venice-request-id": "venice-fixture-1",
        "cf-ray": "1234567890abcdef-FRA",
      },
    });
  });
  const result = await generateWithVenice({
    providerModel: "qwen-edit-uncensored",
    prompt: "fixture",
    size: ImageSize.SQUARE_1024,
    inputMediaUrl: "data:image/png;base64,AQIDBA==",
    fetchImpl: Object.assign(dispatch, { preconnect: fetch.preconnect }),
    locale: "en-US",
    logger,
  });
  expect(result).toMatchObject({
    success: false,
    errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
  });
  expect(dispatch).toHaveBeenCalledTimes(1);
  expect(errors).toHaveBeenCalledWith(
    "[Venice Images] Edit request failed",
    expect.objectContaining({
      model: "qwen-edit-uncensored",
      phase: "edit-body",
      status: 200,
      providerJobId: "venice-fixture-1",
      providerEdgeId: "1234567890abcdef-FRA",
      causeCode: "ECONNRESET",
    }),
  );
});
