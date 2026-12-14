import { describe, expect, spyOn, test } from "bun:test";
import type { generateText } from "ai";
import { APICallError, JSONParseError } from "ai";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import { createEndpointLogger } from "next-vibe/logger/server";

import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";

import { getEnvAvailability } from "../../../env-availability";
import { ContentLevel, ModelSelectionType } from "../../../skills/enum";
import {
  clearRouteStalls,
  recordProviderAccountHold,
  recordRouteStall,
} from "../../providers/route-stall-breaker";
import { VideoVisionModelId, videoVisionModelOptions } from "../../vision-models";
import {
  type BridgeAttemptOutcome,
  type BridgeAttemptRecord,
  describeBridgeResponse,
  resolveVideoBridgeModel,
  retriesSameModel,
  runBridgeChain,
} from "./bridge-call";
import { measureBridgeProviderTime, type BridgeProviderTimeMeter } from "./bridge-provider-time";

test("a deadline falls back to the next model, a request error retries once (prod 7BhWFW)", () => {
  expect(retriesSameModel(0, "provider-or-sdk")).toBe(true);
  expect(retriesSameModel(0, "attempt-deadline")).toBe(false);
  expect(retriesSameModel(1, "provider-or-sdk")).toBe(false);
  expect(retriesSameModel(0, "parent-stream")).toBe(false);
});

test("the bridge falls back on a provider rate limit or non-retryable response", () => {
  expect(
    retriesSameModel(0, "provider-or-sdk", {
      statusCode: 429,
      isRetryable: true,
    }),
  ).toBe(false);
  expect(
    retriesSameModel(0, "provider-or-sdk", {
      statusCode: 429,
      isRetryable: false,
    }),
  ).toBe(false);
  expect(
    retriesSameModel(0, "provider-or-sdk", {
      statusCode: 400,
      isRetryable: false,
    }),
  ).toBe(false);
  expect(
    retriesSameModel(0, "provider-or-sdk", {
      statusCode: 502,
      isRetryable: true,
    }),
  ).toBe(true);
});

test("records a markup response rejected by the JSON decoder without its content", () => {
  const body = "<html>Fixture gateway response</html>";
  const error = new APICallError({
    message: "Invalid JSON response",
    url: "https://example.test/",
    requestBodyValues: {},
    statusCode: 200,
    responseHeaders: { "content-type": "text/html; charset=utf-8" },
    responseBody: body,
    cause: new JSONParseError({ text: body, cause: new SyntaxError() }),
  });
  expect(describeBridgeResponse(error)).toEqual({
    contentType: "html",
    bodyShape: "markup",
    bodyCharacters: body.length,
    decoder: "json",
  });
});

type GenerateResult = Awaited<ReturnType<typeof generateText>>;

function model(id: VideoVisionModelId): (typeof videoVisionModelOptions)[number] {
  const option = videoVisionModelOptions.find((m) => m.id === id);
  if (!option) {
    throw new Error(`fixture model ${id} missing`);
  }
  return option;
}

const gemini = model(VideoVisionModelId.GEMINI_3_5_FLASH_LITE);
const mimo = model(VideoVisionModelId.MIMO_V2_6_FLASH);
const glm = model(VideoVisionModelId.GLM_5_3_FLASH);
const minimax = model(VideoVisionModelId.MINIMAX_M3_1_FLASH);

function okOutcome(): BridgeAttemptOutcome {
  const partial: Pick<GenerateResult, "text" | "finishReason"> = {
    text: "A long description",
    finishReason: "stop",
  };
  return {
    kind: "ok",
    requestStartedAt: Date.now(),
    result: partial as GenerateResult,
    output: "A long description",
  };
}

function loggerSpies(): {
  logger: ReturnType<typeof createEndpointLogger>;
  info: ReturnType<typeof spyOn>;
  warn: ReturnType<typeof spyOn>;
  error: ReturnType<typeof spyOn>;
} {
  const logger = createEndpointLogger(false, "en-US");
  return {
    logger,
    info: spyOn(logger, "info").mockImplementation(() => undefined),
    warn: spyOn(logger, "warn").mockImplementation(() => undefined),
    error: spyOn(logger, "error").mockImplementation(() => undefined),
  };
}

const base = {
  bridgeType: "vision" as const,
  modality: "video" as const,
  inputContext: { mediaType: "video/quicktime" },
  errorLabel: "Video vision",
};

describe("runBridgeChain", () => {
  test("a first-call success writes no row", async () => {
    const { logger, warn, error } = loggerSpies();
    const meter: BridgeProviderTimeMeter = {
      ms: 0,
      attempts: 0,
      byProvider: new Map(),
      providerReceipts: [],
    };
    const chain = await measureBridgeProviderTime(meter, () => runBridgeChain({
      ...base,
      logger,
      model: gemini,
      resolveFallback: () => null,
      attempt: async (m, attempts: BridgeAttemptRecord[]) => {
        attempts.push({ modelId: m.id, apiProvider: m.apiProvider, attempt: 1, stage: "ok", durationMs: 5, deadlineMs: 150_000, upstreamRequestId: "fixture-bridge-receipt", upstreamProvider: "FixtureHost" });
        return okOutcome();
      },
    }));
    expect(chain.kind).toBe("ok");
    expect(meter.providerReceipts).toEqual([{
      provider: gemini.apiProvider,
      model: gemini.id,
      elapsedMs: 5,
      requestId: "fixture-bridge-receipt",
      upstreamProvider: "FixtureHost",
      attempt: 1,
      stage: "ok",
    }]);
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  test("recovery after content-refusal-only fallbacks is counted at info without warning", async () => {
    const { logger, info, warn, error } = loggerSpies();
    const fallbacks = [mimo, glm];
    const meter: BridgeProviderTimeMeter = {
      ms: 0,
      attempts: 0,
      byProvider: new Map(),
      providerReceipts: [],
    };
    let calls = 0;
    const chain = await measureBridgeProviderTime(meter, () => runBridgeChain({
      ...base,
      logger,
      model: gemini,
      resolveFallback: () => fallbacks.shift() ?? null,
      attempt: async (m, attempts) => {
        calls++;
        if (calls <= 2) {
          attempts.push({
            modelId: m.id,
            apiProvider: m.apiProvider,
            attempt: 1,
            stage: "refusal-reply",
            durationMs: 900,
            deadlineMs: 150_000,
            upstreamRequestId: `fixture-refused-${calls}`,
            error: "model refused: I cannot",
          });
          return {
            kind: "fail",
            reason: "model refused: I cannot",
            failureClass: "content-refusal",
          };
        }
        attempts.push({
          modelId: m.id,
          apiProvider: m.apiProvider,
          attempt: 1,
          stage: "ok",
          durationMs: 1200,
          deadlineMs: 150_000,
          upstreamRequestId: "fixture-described",
        });
        return okOutcome();
      },
    }));
    expect(chain.kind === "ok" && chain.model.id).toBe(glm.id);
    expect(meter.providerReceipts).toMatchObject([
      { model: gemini.id, requestId: "fixture-refused-1", stage: "refusal-reply" },
      { model: mimo.id, requestId: "fixture-refused-2", stage: "refusal-reply" },
      { model: glm.id, requestId: "fixture-described", stage: "ok" },
    ]);
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledWith(
      OperationalOutcome.GAP_FILL_BRIDGE_REFUSAL_FALLBACK_RECOVERED,
      expect.objectContaining({
        outcome: "recovered",
        modelId: glm.id,
        attemptStages: [
          `${gemini.id}:refusal-reply`,
          `${mimo.id}:refusal-reply`,
          `${glm.id}:ok`,
        ],
      }),
    );
  });

  test("recovery after a provider error records the failed provider at error level", async () => {
    const { logger, info, warn, error } = loggerSpies();
    let calls = 0;
    const chain = await runBridgeChain({
      ...base,
      logger,
      model: gemini,
      resolveFallback: () => mimo,
      attempt: async (m, attempts) => {
        calls++;
        if (calls === 1) {
          attempts.push({
            modelId: m.id,
            apiProvider: m.apiProvider,
            attempt: 1,
            stage: "request-error",
            durationMs: 900,
            deadlineMs: 150_000,
            error: "upstream 502",
          });
          return {
            kind: "fail",
            reason: "upstream 502",
            failureClass: "provider-error",
          };
        }
        attempts.push({
          modelId: m.id,
          apiProvider: m.apiProvider,
          attempt: 1,
          stage: "ok",
          durationMs: 1200,
          deadlineMs: 150_000,
        });
        return okOutcome();
      },
    });
    expect(chain.kind === "ok" && chain.model.id).toBe(mimo.id);
    expect(info).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
    const [message, meta] = error.mock.calls[0] ?? [];
    expect(message).toBe(
      `[GapFill] Video vision bridge recovered after failed attempts at ${gemini.apiProvider}`,
    );
    expect(meta).toMatchObject({
      outcome: "recovered",
      apiProvider: mimo.apiProvider,
      failedProviders: [gemini.apiProvider],
      attemptStages: [`${gemini.id}:request-error`, `${mimo.id}:ok`],
    });
  });

  test("explicit content refusals on every model try four models and count at info without error", async () => {
    const { logger, info, warn, error } = loggerSpies();
    const chain = [mimo, glm, minimax];
    const chainResult = await runBridgeChain({
      ...base,
      logger,
      model: gemini,
      resolveFallback: () => chain.shift() ?? null,
      attempt: async (m, attempts) => {
        attempts.push({
          modelId: m.id,
          apiProvider: m.apiProvider,
          attempt: 1,
          stage: "provider-moderation",
          durationMs: 300,
          deadlineMs: 150_000,
        });
        return {
          kind: "fail",
          reason: "refused by provider moderation",
          failureClass: "content-refusal",
        };
      },
    });
    expect(chainResult.kind).toBe("fail");
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledWith(
      OperationalOutcome.GAP_FILL_BRIDGE_CONTENT_REFUSED,
      expect.objectContaining({
        outcome: "refused",
        modelsTried: 4,
      }),
    );
  });

  test("empty-output or mixed provider-error chains keep logging an error", async () => {
    const emptyRun = loggerSpies();
    const emptyFallbacks = [mimo, glm, minimax];
    const emptyResult = await runBridgeChain({
      ...base,
      logger: emptyRun.logger,
      model: gemini,
      resolveFallback: () => emptyFallbacks.shift() ?? null,
      attempt: async (m, attempts) => {
        attempts.push({
          modelId: m.id,
          apiProvider: m.apiProvider,
          attempt: 1,
          stage: m.id === gemini.id ? "refusal-reply" : "empty-output",
          durationMs: 300,
          deadlineMs: 150_000,
          error: "empty description",
        });
        return {
          kind: "fail",
          reason: "empty description",
          failureClass: "content-refusal",
        };
      },
    });
    expect(emptyResult.kind).toBe("fail");
    expect(emptyRun.info).not.toHaveBeenCalled();
    expect(emptyRun.warn).not.toHaveBeenCalled();
    expect(emptyRun.error).toHaveBeenCalledTimes(1);
    expect(emptyRun.error.mock.calls[0]?.[0]).toBe(
      "[GapFill] Video vision bridge failed",
    );

    const mixedRun = loggerSpies();
    const mixedFallbacks = [mimo, glm];
    let mixedCalls = 0;
    const mixedResult = await runBridgeChain({
      ...base,
      logger: mixedRun.logger,
      model: gemini,
      resolveFallback: () => mixedFallbacks.shift() ?? null,
      attempt: async (m, attempts) => {
        mixedCalls++;
        if (mixedCalls === 1) {
          attempts.push({
            modelId: m.id,
            apiProvider: m.apiProvider,
            attempt: 1,
            stage: "refusal-reply",
            durationMs: 300,
            deadlineMs: 150_000,
            error: "model refused",
          });
          return {
            kind: "fail",
            reason: "model refused",
            failureClass: "content-refusal",
          };
        }
        attempts.push({
          modelId: m.id,
          apiProvider: m.apiProvider,
          attempt: 1,
          stage: "request-error",
          durationMs: 1000,
          deadlineMs: 150_000,
          error: "upstream 502",
        });
        return {
          kind: "fail",
          reason: "upstream 502",
          failureClass: "provider-error",
        };
      },
    });
    expect(mixedResult.kind).toBe("fail");
    expect(mixedRun.info).not.toHaveBeenCalled();
    expect(mixedRun.error).toHaveBeenCalledTimes(1);
    expect(mixedRun.error.mock.calls[0]?.[1]).toMatchObject({
      outcome: "failed",
      modelsTried: 3,
    });
  });

  test("a provider error chain stops after two models", async () => {
    const { logger, error } = loggerSpies();
    let fallbacks = 0;
    await runBridgeChain({
      ...base,
      logger,
      model: gemini,
      resolveFallback: () => {
        fallbacks++;
        return fallbacks === 1 ? mimo : glm;
      },
      attempt: async (m, attempts) => {
        attempts.push({ modelId: m.id, apiProvider: m.apiProvider, attempt: 1, stage: "request-error", durationMs: 10_000, deadlineMs: 150_000, error: "Connect Timeout Error" });
        return { kind: "fail", reason: "Connect Timeout Error", failureClass: "provider-error" };
      },
    });
    expect(fallbacks).toBe(1);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]?.[1]).toMatchObject({ outcome: "failed", modelsTried: 2 });
  });

  test("a clean user-cancelled stream is counted at info without warning", async () => {
    const { logger, info, warn, error } = loggerSpies();
    const chain = await runBridgeChain({
      ...base,
      logger,
      model: gemini,
      resolveFallback: () => mimo,
      attempt: async (m, attempts) => {
        attempts.push({ modelId: m.id, apiProvider: m.apiProvider, attempt: 1, stage: "aborted", durationMs: 40, deadlineMs: 150_000, endedBy: "parent-stream", abortReason: "user_cancelled" });
        return { kind: "aborted" };
      },
    });
    expect(chain.kind).toBe("aborted");
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledWith(
      OperationalOutcome.GAP_FILL_BRIDGE_USER_CANCELLED,
      expect.objectContaining({ abortReason: "user_cancelled" }),
    );
  });

  test("a user stop during the refusal fallback is counted at info (prod 1NBVoQ)", async () => {
    const { logger, info, warn, error } = loggerSpies();
    let calls = 0;
    const chain = await runBridgeChain({
      ...base,
      logger,
      model: gemini,
      resolveFallback: () => mimo,
      attempt: async (m, attempts) => {
        calls++;
        if (calls === 1) {
          attempts.push({ modelId: m.id, apiProvider: m.apiProvider, attempt: 1, stage: "refusal-reply", durationMs: 19_561, deadlineMs: 150_000, error: "model refused: explicit content", finishReason: "stop" });
          return { kind: "fail", reason: "model refused", failureClass: "content-refusal" };
        }
        attempts.push({ modelId: m.id, apiProvider: m.apiProvider, attempt: 1, stage: "aborted", durationMs: 108, deadlineMs: 150_000, endedBy: "parent-stream", abortReason: "user_cancelled" });
        return { kind: "aborted" };
      },
    });
    expect(chain.kind).toBe("aborted");
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith(
      OperationalOutcome.GAP_FILL_BRIDGE_USER_CANCELLED,
      expect.objectContaining({ abortReason: "user_cancelled", modelsTried: 2 }),
    );
  });

  test("non-user aborts and aborts after earlier failures keep their warning", async () => {
    const shutdown = loggerSpies();
    const shutdownChain = await runBridgeChain({
      ...base,
      logger: shutdown.logger,
      model: gemini,
      resolveFallback: () => mimo,
      attempt: async (m, attempts) => {
        attempts.push({ modelId: m.id, apiProvider: m.apiProvider, attempt: 1, stage: "aborted", durationMs: 40, deadlineMs: 150_000, endedBy: "parent-stream", abortReason: "server_shutdown" });
        return { kind: "aborted" };
      },
    });
    expect(shutdownChain.kind).toBe("aborted");
    expect(shutdown.info).not.toHaveBeenCalled();
    expect(shutdown.warn).toHaveBeenCalledTimes(1);
    expect(shutdown.warn.mock.calls[0]?.[1]).toMatchObject({
      abortReason: "server_shutdown",
    });

    const afterFailure = loggerSpies();
    let calls = 0;
    const afterFailureChain = await runBridgeChain({
      ...base,
      logger: afterFailure.logger,
      model: gemini,
      resolveFallback: () => mimo,
      attempt: async (m, attempts) => {
        calls++;
        if (calls === 1) {
          attempts.push({ modelId: m.id, apiProvider: m.apiProvider, attempt: 1, stage: "request-error", durationMs: 250, deadlineMs: 150_000, error: "upstream 502" });
          return { kind: "fail", reason: "upstream 502", failureClass: "provider-error" };
        }
        attempts.push({ modelId: m.id, apiProvider: m.apiProvider, attempt: 1, stage: "aborted", durationMs: 40, deadlineMs: 150_000, endedBy: "parent-stream", abortReason: "user_cancelled" });
        return { kind: "aborted" };
      },
    });
    expect(afterFailureChain.kind).toBe("aborted");
    expect(afterFailure.info).not.toHaveBeenCalled();
    expect(afterFailure.warn).toHaveBeenCalledTimes(1);
    expect(afterFailure.warn.mock.calls[0]?.[1]).toMatchObject({
      abortReason: "user_cancelled",
    });
  });
});

describe("resolveVideoBridgeModel", () => {
  const user: JwtPayloadType = {
    isPublic: false,
    id: "00000000-0000-4000-8000-000000000003",
    leadId: "00000000-0000-4000-8000-000000000001",
    roles: [UserPermissionRole.CUSTOMER],
  };

  test("default video bridge starts on GLM across content levels and skips ToS-stalled legacy favorites", async () => {
    clearRouteStalls();
    const availability = { ...(await getEnvAvailability()), openRouter: true };
    const noChoice = { skill: null, favorite: null };
    expect(resolveVideoBridgeModel(noChoice, user, availability)?.id).toBe(
      glm.id,
    );
    expect(
      resolveVideoBridgeModel(
        { ...noChoice, chatModelContent: ContentLevel.MAINSTREAM },
        user,
        availability,
      )?.id,
    ).toBe(glm.id);
    expect(
      resolveVideoBridgeModel(
        { ...noChoice, chatModelContent: ContentLevel.OPEN },
        user,
        availability,
      )?.id,
    ).toBe(glm.id);
    expect(
      resolveVideoBridgeModel(
        { ...noChoice, chatModelContent: ContentLevel.UNCENSORED },
        user,
        availability,
      )?.id,
    ).toBe(glm.id);

    recordRouteStall(gemini.apiProvider, gemini.providerModel, {
      kind: "provider-terms-refused",
    });
    try {
      expect(
        resolveVideoBridgeModel(
          {
            skill: null,
            favorite: {
              skillId: "default",
              voiceModelSelection: null,
              sttModelSelection: null,
              imageVisionModelSelection: null,
              videoVisionModelSelection: {
                selectionType: ModelSelectionType.MANUAL,
                manualModelId: VideoVisionModelId.GEMINI_3_5_FLASH_LITE,
              },
              audioVisionModelSelection: null,
              imageGenModelSelection: null,
              musicGenModelSelection: null,
              videoGenModelSelection: null,
            },
          },
          user,
          availability,
        )?.id,
      ).toBe(glm.id);
    } finally {
      clearRouteStalls();
    }
  });
});

describe("runBridgeChain during a provider account hold", () => {
  test("a held provider is skipped to the fallback without an attempt or warning (prod 1wundt 12-08)", async () => {
    clearRouteStalls();
    recordProviderAccountHold(gemini.apiProvider, {
      reason: "spend-cap",
      until: Date.now() + 60_000,
      refusal: { status: 429, statusText: "Too Many Requests", body: "{}", contentType: "application/json" },
    });
    try {
      const { logger, info, warn, error } = loggerSpies();
      const attempted: string[] = [];
      const chain = await runBridgeChain({
        ...base,
        logger,
        model: gemini,
        resolveFallback: ({ tried }) => (tried.some((m) => m.id === mimo.id) ? null : mimo),
        attempt: async (m, attempts) => {
          attempted.push(m.id);
          attempts.push({ modelId: m.id, apiProvider: m.apiProvider, attempt: 1, stage: "ok", durationMs: 5, deadlineMs: 150_000 });
          return okOutcome();
        },
      });
      expect(chain.kind === "ok" && chain.model.id).toBe(mimo.id);
      expect(attempted).toEqual([mimo.id]);
      expect(warn).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
      expect(info).toHaveBeenCalledWith(
        OperationalOutcome.PROVIDER_ACCOUNT_HOLD_REFUSAL,
        expect.objectContaining({ source: "bridge-chain", skippedModelId: gemini.id, fallbackModelId: mimo.id, holdReason: "spend-cap" }),
      );
    } finally {
      clearRouteStalls();
    }
  });

  test("a ToS-stalled route is skipped straight to fallback without another attempt or warning", async () => {
    clearRouteStalls();
    recordRouteStall(gemini.apiProvider, gemini.providerModel, {
      kind: "provider-terms-refused",
    });
    try {
      const { logger, info, warn, error } = loggerSpies();
      const attempted: string[] = [];
      const chain = await runBridgeChain({
        ...base,
        logger,
        model: gemini,
        resolveFallback: ({ tried }) => (tried.some((m) => m.id === glm.id) ? null : glm),
        attempt: async (m, attempts) => {
          attempted.push(m.id);
          attempts.push({ modelId: m.id, apiProvider: m.apiProvider, attempt: 1, stage: "ok", durationMs: 5, deadlineMs: 150_000 });
          return okOutcome();
        },
      });
      expect(chain.kind === "ok" && chain.model.id).toBe(glm.id);
      expect(attempted).toEqual([glm.id]);
      expect(warn).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
      expect(info).toHaveBeenCalledWith(
        "[GapFill] Skipping stalled bridge route",
        expect.objectContaining({ stalledModelId: gemini.id, fallbackModelId: glm.id }),
      );
    } finally {
      clearRouteStalls();
    }
  });
});
