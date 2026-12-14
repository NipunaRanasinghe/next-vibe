import { APICallError, generateText, type JSONValue, streamText } from "ai";
import { describe, expect, it, type Mock, mock, spyOn } from "bun:test";
import { createEndpointLogger } from "next-vibe/logger/server";

import {
  ApiProvider,
  calculateCreditCost,
  type ModelOptionBase,
  upstreamCostToCredits,
} from "../../models/models";
import { ChatModelId, getChatModelById } from "../models";
import { providerErrorTranslationKey } from "../repository/errors/provider-error-key";
import { isTransientErrorText } from "../repository/errors/transient";
import {
  readCacheUsage,
  readStepUpstreamCost,
  TokenAccumulator,
  type TokenCounters,
  type UpstreamBilledModel,
} from "../repository/loop/token-accumulator";
import {
  activeProviderAccountHold,
  clearRouteStalls,
} from "./route-stall-breaker";
import {
  CONCURRENCY_RETRY,
  createUncensoredAI,
  nextConcurrencyRetryDelayMs,
} from "./uncensored-ai";

function rejected(code: string, type: string, message: string): Response {
  return Response.json(
    {
      error: {
        type: "invalid_request_error",
        message: `upstream API error: 429 - ${JSON.stringify({ error: { code, type, message } })}`,
      },
    },
    { status: 400, headers: { "retry-after-ms": "1" } },
  );
}

function modelWith(
  firstResponse: Response,
  refusals = 1,
): {
  model: ReturnType<ReturnType<typeof createUncensoredAI>["chat"]>;
  send: Mock<() => Promise<Response>>;
  warn: Mock<() => undefined>;
  info: Mock<() => undefined>;
  error: Mock<() => undefined>;
} {
  let attempts = 0;
  const send = mock(() =>
    Promise.resolve(
      ++attempts <= refusals
        ? firstResponse.clone()
        : Response.json({
            id: "fixture",
            model: "uncensored-lm",
            choices: [
              {
                index: 0,
                message: { role: "assistant", content: "Recovered" },
                finish_reason: "stop",
              },
            ],
          }),
    ),
  );
  const logger = createEndpointLogger(false, "en-US");
  const warn = mock(() => undefined);
  const info = mock(() => undefined);
  const error = mock(() => undefined);
  const provider = createUncensoredAI(
    { ...logger, warn, info, error },
    Object.assign(send, { preconnect: fetch.preconnect }),
  );
  return { model: provider.chat("uncensored-lm"), send, warn, info, error };
}

const concurrencyRefusal = (): Response =>
  rejected(
    "429",
    "rate_limit_exceeded",
    "Concurrent request limit reached. The limit applies per account.",
  );

it("retries a rejected pre-stream concurrency limit and logs the recovery once", async () => {
  const { model, send, warn, info, error } = modelWith(concurrencyRefusal());
  const result = streamText({ model, prompt: "offline fixture" });
  expect(await result.text).toBe("Recovered");
  expect(send).toHaveBeenCalledTimes(2);
  expect(warn).not.toHaveBeenCalled();
  expect(error).not.toHaveBeenCalled();
  expect(info).toHaveBeenCalledWith(
    "[UncensoredAI] Upstream concurrency limit cleared after retry",
    {
      model: "uncensored-lm",
      stream: true,
      upstreamStatus: 429,
      attempts: 2,
      waitedMs: CONCURRENCY_RETRY.minDelayMs,
      retryAfterMs: [1],
      outcome: "recovered",
    },
  );
});

it("stops after the retry budget with one error and no SDK retry round", async () => {
  const { model, send, error } = modelWith(concurrencyRefusal(), 99);
  const result = streamText({
    model,
    prompt: "offline fixture",
    onError: () => undefined,
  });
  let upstream: APICallError | undefined;
  for await (const part of result.fullStream) {
    if (part.type === "error" && APICallError.isInstance(part.error)) {
      upstream = part.error;
    }
  }
  expect(send).toHaveBeenCalledTimes(CONCURRENCY_RETRY.maxAttempts);
  expect(error).toHaveBeenCalledTimes(1);
  expect(error).toHaveBeenCalledWith(
    "[UncensoredAI] Upstream concurrency limit persisted after retries",
    expect.objectContaining({
      attempts: CONCURRENCY_RETRY.maxAttempts,
      outcome: "exhausted",
      proxyStatus: 400,
      hasRetryAfter: true,
    }),
  );
  expect(upstream?.statusCode).toBe(429);
  expect(upstream?.isRetryable).toBe(false);
  const text = [upstream?.message, upstream?.responseBody].join(" ");
  expect(providerErrorTranslationKey(text)).toBe("errors.providerBusy");
});

describe("nextConcurrencyRetryDelayMs", () => {
  it("backs off exponentially without a Retry-After", () => {
    expect(nextConcurrencyRetryDelayMs(1, null, 0, 1)).toBe(1500);
    expect(nextConcurrencyRetryDelayMs(2, null, 1500, 1)).toBe(3000);
    expect(nextConcurrencyRetryDelayMs(3, null, 4500, 1)).toBeNull();
  });
  it("respects Retry-After and gives up when it exceeds the budget", () => {
    expect(nextConcurrencyRetryDelayMs(1, 4000, 0, 1)).toBe(4000);
    expect(nextConcurrencyRetryDelayMs(1, 30_000, 0, 1)).toBeNull();
    expect(nextConcurrencyRetryDelayMs(2, 9000, 4000, 1)).toBeNull();
  });
});

it("sends a blank user turn as a string when replaying prompt history", async () => {
  const send = mock((...args: [RequestInfo | URL, RequestInit?]) => {
    expect(JSON.parse(String(args[1]?.body))).toMatchObject({
      messages: [
        { role: "user", content: "" },
        { role: "assistant", content: "Previous answer" },
        { role: "user", content: "Continue" },
      ],
    });
    return Promise.resolve(
      Response.json({
        id: "fixture",
        model: "uncensored-lm",
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: "Recovered" },
            finish_reason: "stop",
          },
        ],
      }),
    );
  });
  const provider = createUncensoredAI(
    createEndpointLogger(false, "en-US"),
    Object.assign(send, { preconnect: fetch.preconnect }),
  );
  const result = await provider.chat("uncensored-lm").doGenerate({
    prompt: [
      { role: "user", content: [] },
      { role: "assistant", content: [{ type: "text", text: "Previous answer" }] },
      { role: "user", content: [{ type: "text", text: "Continue" }] },
    ],
  });
  expect(result.content).toContainEqual({ type: "text", text: "Recovered" });
  expect(send).toHaveBeenCalledTimes(1);
});

it("preserves a validation rejection even when its body mentions concurrency", async () => {
  const { model, send, warn } = modelWith(
    rejected("400", "invalid_parameter", "Concurrent request limit reached"),
  );
  const result = streamText({
    model,
    prompt: "offline fixture",
    onError: () => undefined,
  });
  const errors = [];
  for await (const part of result.fullStream) {
    if (part.type === "error") {
      errors.push(part.type);
    }
  }
  expect(errors).toEqual(["error"]);
  expect(send).toHaveBeenCalledTimes(1);
  expect(warn).not.toHaveBeenCalled();
});

it("surfaces an upstream API credit refusal without retrying the request and holds the provider account", async () => {
  clearRouteStalls();
  try {
    const { model, send, warn } = modelWith(
      Response.json(
        {
          error: {
            type: "invalid_request_error",
            message: "Insufficient API credits. Please purchase more credits.",
          },
        },
        { status: 400 },
      ),
    );
    const result = streamText({
      model,
      prompt: "offline fixture",
      onError: () => undefined,
    });
    let upstream: APICallError | undefined;
    for await (const part of result.fullStream) {
      if (part.type === "error" && APICallError.isInstance(part.error)) {
        upstream = part.error;
      }
    }

    expect(upstream?.statusCode).toBe(400);
    expect(providerErrorTranslationKey(upstream?.responseBody ?? null)).toBe(
      "errors.providerCreditsUnavailable",
    );
    expect(isTransientErrorText(upstream?.responseBody ?? "")).toBe(false);
    expect(providerErrorTranslationKey("Insufficient credits")).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      "[UncensoredAI] Our provider account refused requests: provider held",
      expect.objectContaining({
        provider: "UncensoredAI",
        holdReason: "insufficient-balance",
        status: 400,
      }),
    );
  } finally {
    clearRouteStalls();
  }
});

it("preserves text carried on an upstream delta with a nonstandard role", async () => {
  const chunks = [
    {
      choices: [
        {
          delta: { role: "provider-output", content: "First" },
          finish_reason: null,
        },
      ],
    },
    {
      choices: [
        {
          delta: { role: "provider-output", content: " second" },
          finish_reason: null,
        },
      ],
    },
    {
      choices: [{ delta: {}, finish_reason: "stop" }],
      usage: { prompt_tokens: 12, completion_tokens: 2, total_tokens: 14 },
    },
  ];
  const body = chunks
    .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
    .join("");
  const { model, send } = modelWith(
    new Response(`${body}data: [DONE]\n\n`, {
      headers: { "content-type": "text/event-stream" },
    }),
  );
  const result = streamText({ model, prompt: "offline fixture" });
  expect(await result.text).toBe("First second");
  expect(await result.finishReason).toBe("stop");
  expect(await result.usage).toMatchObject({
    inputTokens: 12,
    outputTokens: 2,
  });
  expect(send).toHaveBeenCalledTimes(1);
});

it("keeps the upstream error when an SSE response ends after partial text", async () => {
  const { model, error } = modelWith(
    sseResponse([
      {
        id: "cut-1",
        choices: [{ index: 0, delta: { content: "Partial reply" } }],
      },
      { error: { message: "Upstream connection timed out" } },
      { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
      {
        choices: [],
        usage: { prompt_tokens: 12, completion_tokens: 2, total_tokens: 14 },
      },
    ]),
  );
  const result = streamText({
    model,
    prompt: "fixture",
    onError: () => undefined,
  });
  const errors = [];
  for await (const part of result.fullStream) {
    if (part.type === "error") {
      errors.push(part.error);
    }
  }
  expect(errors).toHaveLength(1);
  expect(errors[0]).toMatchObject({ message: "Upstream connection timed out" });
  expect(await result.text).toBe("Partial reply");
  expect(await result.finishReason).toBe("error");
  expect(await result.usage).toMatchObject({
    inputTokens: 12,
    outputTokens: 2,
  });
  expect(error).toHaveBeenCalledWith(
    "[UncensoredAI] Upstream stream ended before the completion event",
    expect.objectContaining({
      upstreamFailureKind: "wire-error",
      recovered: false,
      sawDoneMarker: true,
      streamFailureEvidence: expect.objectContaining({
        upstreamErrorReceived: true,
      }),
    }),
  );
});

function sseResponse(
  chunks: readonly Record<string, JSONValue>[],
  includeDone = true,
  headers: Record<string, string> = {},
): Response {
  const body = chunks
    .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
    .join("");
  return new Response(`${body}${includeDone ? "data: [DONE]\n\n" : ""}`, {
    headers: { "content-type": "text/event-stream", ...headers },
  });
}

function freshCounters(): TokenCounters {
  return {
    tokenUncachedInput: 0,
    tokenCachedInput: 0,
    tokenCacheWrite: 0,
    tokenOutput: 0,
    tokenImageOutput: 0,
    tokenLastInput: 0,
    tokensBilled: false,
    tokenStepCount: 0,
    upstreamCostUsd: 0,
    upstreamFallbackCostUsd: 0,
    upstreamCostSteps: 0,
    upstreamCostMissingSteps: 0,
    upstreamProvider: null,
  };
}

describe("Uncensored.ai billing and usage accounting", () => {
  const flatModel = getChatModelById(ChatModelId.UNCENSORED_LM_V1_2);

  it("retains trailing usage-only SSE chunk and bills the verified $0.05 flat tariff as upstream_cost", async () => {
    const logger = createEndpointLogger(false, "en-US");
    // Mirrors the live SSE wire shape captured in 0003-atlas-uncensored-lm-res.json.
    const fetchMock = mock(() =>
      Promise.resolve(
        sseResponse([
          {
            id: "chatcmpl-live-1",
            object: "chat.completion.chunk",
            created: 1794519215,
            model: "uaia18lqf6dn-uncensoredlm",
            choices: [
              {
                index: 0,
                delta: { role: "assistant", content: "" },
                finish_reason: null,
              },
            ],
          },
          {
            id: "chatcmpl-live-1",
            object: "chat.completion.chunk",
            created: 1794519215,
            model: "uaia18lqf6dn-uncensoredlm",
            choices: [
              { index: 0, delta: { content: "blue" }, finish_reason: null },
            ],
          },
          {
            id: "chatcmpl-live-1",
            object: "chat.completion.chunk",
            created: 1794519215,
            model: "uaia18lqf6dn-uncensoredlm",
            choices: [
              { index: 0, delta: { content: "" }, finish_reason: "stop" },
            ],
          },
          {
            id: "chatcmpl-live-1",
            object: "chat.completion.chunk",
            created: 1794519215,
            model: "uaia18lqf6dn-uncensoredlm",
            choices: [],
            usage: {
              prompt_tokens: 11222,
              completion_tokens: 2,
              total_tokens: 11224,
              prompt_tokens_details: {
                cached_tokens: 16,
                created_cache_tokens: 11200,
              },
            },
          },
        ]),
      ),
    );
    const provider = createUncensoredAI(
      logger,
      Object.assign(fetchMock, { preconnect: fetch.preconnect }),
      flatModel,
    );
    const result = streamText({
      model: provider.chat("uncensored-lm"),
      prompt: "Pick a color",
    });

    expect(await result.text).toBe("blue");
    const usage = await result.usage;
    expect(usage).toMatchObject({ inputTokens: 11222, outputTokens: 2 });
    expect(readCacheUsage(usage)).toMatchObject({ cachedInputTokens: 16 });

    const providerMetadata = await result.providerMetadata;
    expect(readStepUpstreamCost(providerMetadata)).toMatchObject({
      costUsd: 0.05,
      provider: ApiProvider.UNCENSORED_AI,
    });

    const charge = TokenAccumulator.chargeSingleCall(
      flatModel,
      {
        inputTokens: usage.inputTokens ?? 0,
        outputTokens: usage.outputTokens ?? 0,
        cachedInputTokens: readCacheUsage(usage).cachedInputTokens,
        cacheWriteTokens: 0,
      },
      providerMetadata,
      logger,
    );
    expect(charge).toEqual({
      credits: upstreamCostToCredits(0.05, ApiProvider.UNCENSORED_AI),
      upstreamCost: {
        upstreamCostUsd: 0.05,
        fallbackCostUsd: 0,
        upstreamProvider: ApiProvider.UNCENSORED_AI,
        billingBasis: "upstream_cost",
      },
    });
  });

  it("prefers provider-reported USD cost over the listed flat tariff (streaming and non-streaming)", async () => {
    const logger = createEndpointLogger(false, "en-US");
    const streamProvider = createUncensoredAI(
      logger,
      Object.assign(
        mock(() =>
          Promise.resolve(
            sseResponse([
              {
                id: "c-cost",
                choices: [
                  { index: 0, delta: { content: "Hi" }, finish_reason: null },
                ],
              },
              {
                id: "c-cost",
                choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
              },
              {
                id: "c-cost",
                choices: [],
                usage: {
                  prompt_tokens: 100,
                  completion_tokens: 20,
                  cost: 0.08,
                },
              },
            ]),
          ),
        ),
        { preconnect: fetch.preconnect },
      ),
      flatModel,
    );
    const streamed = streamText({
      model: streamProvider.chat("uncensored-lm"),
      prompt: "Hi",
    });
    expect(await streamed.text).toBe("Hi");
    const streamedMeta = await streamed.providerMetadata;
    expect(readStepUpstreamCost(streamedMeta).costUsd).toBe(0.08);
    expect(
      TokenAccumulator.chargeSingleCall(
        flatModel,
        {
          inputTokens: 100,
          outputTokens: 20,
          cachedInputTokens: 0,
          cacheWriteTokens: 0,
        },
        streamedMeta,
        logger,
      ),
    ).toEqual({
      credits: upstreamCostToCredits(0.08, ApiProvider.UNCENSORED_AI),
      upstreamCost: {
        upstreamCostUsd: 0.08,
        fallbackCostUsd: 0,
        upstreamProvider: ApiProvider.UNCENSORED_AI,
        billingBasis: "upstream_cost",
      },
    });

    const genProvider = createUncensoredAI(
      logger,
      Object.assign(
        mock(() =>
          Promise.resolve(
            Response.json({
              id: "g-cost",
              object: "chat.completion",
              created: 1,
              model: "uncensored-lm",
              choices: [
                {
                  index: 0,
                  message: { role: "assistant", content: "Done" },
                  finish_reason: "stop",
                },
              ],
              usage: {
                prompt_tokens: 50,
                completion_tokens: 10,
                total_tokens: 60,
              },
              cost: { usd: 0.07 },
            }),
          ),
        ),
        { preconnect: fetch.preconnect },
      ),
      flatModel,
    );
    const generated = await generateText({
      model: genProvider.chat("uncensored-lm"),
      prompt: "Hi",
    });
    expect(generated.text).toBe("Done");
    expect(readStepUpstreamCost(generated.providerMetadata).costUsd).toBe(0.07);
  });

  it.each(["stop", null])(
    "preserves usage and reported cost for legacy JSON with finish reason %s",
    async (finishReason) => {
      const logger = createEndpointLogger(false, "en-US");
      const provider = createUncensoredAI(
        logger,
        Object.assign(
          mock(() =>
            Promise.resolve(
              Response.json({
                id: "json-fallback-1",
                model: "uncensored-lm",
                choices: [
                  {
                    index: 0,
                    message: { role: "assistant", content: "Legacy JSON" },
                    finish_reason: finishReason,
                  },
                ],
                usage: {
                  prompt_tokens: 42,
                  completion_tokens: 7,
                  total_tokens: 49,
                },
                cost: { usd: 0.06 },
              }),
            ),
          ),
          { preconnect: fetch.preconnect },
        ),
        flatModel,
      );
      const result = streamText({
        model: provider.chat("uncensored-lm"),
        prompt: "Legacy",
      });
      expect(await result.text).toBe("Legacy JSON");
      expect(await result.usage).toMatchObject({
        inputTokens: 42,
        outputTokens: 7,
      });
      expect(readStepUpstreamCost(await result.providerMetadata).costUsd).toBe(
        0.06,
      );
    },
  );

  it("bills multi-step turns without double counting", async () => {
    const logger = createEndpointLogger(false, "en-US");
    const provider = createUncensoredAI(
      logger,
      Object.assign(
        mock(() =>
          Promise.resolve(
            sseResponse([
              {
                id: "step-id",
                choices: [
                  { index: 0, delta: { content: "ok" }, finish_reason: null },
                ],
              },
              {
                id: "step-id",
                choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
              },
            ]),
          ),
        ),
        { preconnect: fetch.preconnect },
      ),
      flatModel,
    );
    const ctx = freshCounters();
    for (let i = 0; i < 2; i += 1) {
      const res = streamText({
        model: provider.chat("uncensored-lm"),
        prompt: `step ${i}`,
      });
      await res.text;
      const step = {
        inputTokens: 0,
        outputTokens: 0,
        cachedInputTokens: 0,
        cacheWriteTokens: 0,
      };
      TokenAccumulator.accumulate(ctx, step);
      TokenAccumulator.recordUpstreamCost(
        ctx,
        flatModel,
        step,
        readStepUpstreamCost(await res.providerMetadata),
        logger,
      );
    }
    expect(
      TokenAccumulator.resolveCharge(ctx, flatModel, {
        inputTokens: 0,
        outputTokens: 0,
        cachedInputTokens: 0,
        cacheWriteTokens: 0,
      }),
    ).toEqual({
      credits: upstreamCostToCredits(0.1, ApiProvider.UNCENSORED_AI),
      upstreamCost: {
        upstreamCostUsd: 0.1,
        fallbackCostUsd: 0,
        upstreamProvider: ApiProvider.UNCENSORED_AI,
        billingBasis: "upstream_cost",
      },
    });
  });

  it("records a flat-rate stream closed without finish_reason as fallback estimate", async () => {
    const logger = createEndpointLogger(false, "en-US");
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    try {
      const provider = createUncensoredAI(
        logger,
        Object.assign(
          mock(() =>
            Promise.resolve(
              sseResponse(
                [
                  {
                    id: "cut-1",
                    choices: [
                      {
                        index: 0,
                        delta: { content: "Partial reply" },
                        finish_reason: null,
                      },
                    ],
                  },
                ],
                false,
                {
                  "sb-request-id": "edge-request-1",
                  "cf-ray": "a6234a60295bbb44-VIE",
                },
              ),
            ),
          ),
          { preconnect: fetch.preconnect },
        ),
        flatModel,
      );
      const result = streamText({
        model: provider.chat("uncensored-lm"),
        prompt: "Long story",
        onError: () => undefined,
      });
      const failures = [];
      for await (const part of result.fullStream) {
        if (part.type === "error") {
          failures.push(part.error);
        }
      }
      expect(failures).toEqual([
        expect.objectContaining({
          message: "Upstream connection closed before the completion event",
          code: "upstream_incomplete_stream",
        }),
      ]);
      expect(await result.text).toBe("Partial reply");
      expect(await result.finishReason).toBe("error");
      expect(error).toHaveBeenCalledWith(
        "[UncensoredAI] Upstream stream ended before the completion event",
        expect.objectContaining({
          upstreamFailureKind: "missing-finish",
          recovered: false,
          forwardedChars: "Partial reply".length,
          usageReceived: false,
          sawDoneMarker: false,
          streamFailureEvidence: expect.objectContaining({
            malformedEvents: 0,
            upstreamErrorReceived: false,
            emittedIncompleteError: true,
            httpStatus: 200,
            responseId: "cut-1",
            proxyRequestId: "edge-request-1",
            edgeRayId: "a6234a60295bbb44-VIE",
            receivedChunks: expect.any(Number),
            streamElapsedMs: expect.any(Number),
            firstChunkMs: expect.any(Number),
            lastChunkAgoMs: expect.any(Number),
          }),
        }),
      );
      const meta = await result.providerMetadata;
      expect(readStepUpstreamCost(meta).costUsd).toBeNull();

      const charge = TokenAccumulator.chargeSingleCall(
        flatModel,
        {
          inputTokens: 0,
          outputTokens: 0,
          cachedInputTokens: 0,
          cacheWriteTokens: 0,
        },
        meta,
        logger,
      );
      expect(charge).toEqual({
        credits: upstreamCostToCredits(0.05, ApiProvider.UNCENSORED_AI),
        upstreamCost: {
          upstreamCostUsd: 0,
          fallbackCostUsd: 0.05,
          upstreamProvider: null,
          billingBasis: "token_price",
        },
      });
    } finally {
      error.mockRestore();
    }
  });

  it("preserves reported usage when the provider closes before the finish frame", async () => {
    const error = mock();
    const provider = createUncensoredAI(
      { ...createEndpointLogger(false, "en-US"), error },
      Object.assign(
        mock(() =>
          Promise.resolve(
            sseResponse(
              [
                { choices: [{ index: 0, delta: { content: "Partial" } }] },
                {
                  choices: [],
                  usage: { prompt_tokens: 17, completion_tokens: 3, total_tokens: 20 },
                },
              ],
              false,
            ),
          ),
        ),
        { preconnect: fetch.preconnect },
      ),
      flatModel,
    );
    const result = streamText({
      model: provider.chat("uncensored-lm"),
      prompt: "fixture",
      onError: () => undefined,
    });

    expect(await result.text).toBe("Partial");
    expect(await result.finishReason).toBe("error");
    expect(await result.usage).toMatchObject({
      inputTokens: 17,
      outputTokens: 3,
      totalTokens: 20,
    });
    expect(error).toHaveBeenCalledWith(
      "[UncensoredAI] Upstream stream ended before the completion event",
      expect.objectContaining({
        usageReceived: true,
        streamFailureEvidence: expect.objectContaining({
          emittedIncompleteError: true,
        }),
      }),
    );
  });

  it("prices token-based routes from reported usage (incl. cache reads) and estimates missing usage on error", async () => {
    const logger = createEndpointLogger(false, "en-US");
    const { creditCost: _ignoredCreditCost, ...baseModel } = flatModel;
    void _ignoredCreditCost;
    const tokenRoute: ModelOptionBase = {
      ...baseModel,
      providerModel: "uncensored-lm-token",
      inputTokenCost: 1.0,
      outputTokenCost: 4.0,
      cacheReadTokenCost: 0.2,
    };

    const pricedProvider = createUncensoredAI(
      logger,
      Object.assign(
        mock(() =>
          Promise.resolve(
            sseResponse([
              {
                id: "tok-1",
                choices: [
                  {
                    index: 0,
                    delta: { content: "Hello" },
                    finish_reason: null,
                  },
                ],
              },
              {
                id: "tok-1",
                choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
              },
              {
                id: "tok-1",
                choices: [],
                usage: {
                  prompt_tokens: 10_000,
                  completion_tokens: 1_000,
                  total_tokens: 11_000,
                  prompt_tokens_details: { cached_tokens: 8_000 },
                },
              },
            ]),
          ),
        ),
        { preconnect: fetch.preconnect },
      ),
      tokenRoute,
    );
    const okResult = streamText({
      model: pricedProvider.chat("uncensored-lm-token"),
      prompt: "Token priced",
    });
    expect(await okResult.text).toBe("Hello");
    // Uncached: 2,000 * $1/M = $0.002; cached: 8,000 * $0.2/M = $0.0016; output: 1,000 * $4/M = $0.004 -> $0.0076
    expect(
      readStepUpstreamCost(await okResult.providerMetadata).costUsd,
    ).toBeCloseTo(0.0076, 8);

    const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
    try {
      const stalledProvider = createUncensoredAI(
        logger,
        Object.assign(
          mock(() =>
            Promise.resolve(
              sseResponse(
                [
                  {
                    id: "tok-err",
                    choices: [
                      {
                        index: 0,
                        delta: { content: "x".repeat(350) },
                        finish_reason: null,
                      },
                    ],
                  },
                ],
                false,
              ),
            ),
          ),
          { preconnect: fetch.preconnect },
        ),
        tokenRoute,
      );
      const errResult = streamText({
        model: stalledProvider.chat("uncensored-lm-token"),
        prompt: "p".repeat(350),
        onError: () => undefined,
      });
      expect((await errResult.text).length).toBe(350);
      const errUsage = await errResult.usage;
      expect(errUsage.inputTokens).toBe(100);
      expect(errUsage.outputTokens).toBe(100);
      const errMeta = await errResult.providerMetadata;
      expect(readStepUpstreamCost(errMeta).costUsd).toBeNull();
      const tokenModel: UpstreamBilledModel = {
        ...baseModel,
        providerModel: "uncensored-lm-token",
        inputTokenCost: 1.0,
        outputTokenCost: 4.0,
        cacheReadTokenCost: 0.2,
        creditCost: calculateCreditCost,
      };
      const errCharge = TokenAccumulator.chargeSingleCall(
        tokenModel,
        {
          inputTokens: errUsage.inputTokens ?? 0,
          outputTokens: errUsage.outputTokens ?? 0,
          cachedInputTokens: 0,
          cacheWriteTokens: 0,
        },
        errMeta,
        logger,
      );
      // 100 * $1/M + 100 * $4/M = $0.0005
      expect(errCharge.upstreamCost).toEqual({
        upstreamCostUsd: 0,
        fallbackCostUsd: 0.0005,
        upstreamProvider: null,
        billingBasis: "token_price",
      });
    } finally {
      warn.mockRestore();
    }
  });

  it("isolates reported costs across concurrent calls on the same model", async () => {
    const logger = createEndpointLogger(false, "en-US");
    const fetchMock = mock((...[, init]: [RequestInfo | URL, RequestInit?]) => {
      const body = typeof init?.body === "string" ? init.body : "";
      const cost = body.includes("second") ? 0.09 : 0.04;
      return Promise.resolve(
        Response.json({
          id: "concurrent",
          object: "chat.completion",
          created: 1,
          model: "uncensored-lm",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "ok" },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 2, cost },
        }),
      );
    });
    const provider = createUncensoredAI(
      logger,
      Object.assign(fetchMock, { preconnect: fetch.preconnect }),
      flatModel,
    );
    const model = provider.chat("uncensored-lm");
    const [first, second] = await Promise.all([
      generateText({ model, prompt: "first" }),
      generateText({ model, prompt: "second" }),
    ]);
    expect(readStepUpstreamCost(first.providerMetadata).costUsd).toBe(0.04);
    expect(readStepUpstreamCost(second.providerMetadata).costUsd).toBe(0.09);
  });

  it("carries proxy and edge trace headers into providerMetadata on interrupted streams", async () => {
    const logger = createEndpointLogger(false, "en-US");
    const fetchMock = mock(() =>
      Promise.resolve(
        new Response(
          'data: {"id":"chatcmpl-cut","choices":[{"index":0,"delta":{"content":"Partial reply"}}]}\n\n',
          {
            status: 200,
            headers: {
              "content-type": "text/event-stream",
              "sb-request-id": "fixture-proxy-req-1",
              "cf-ray": "1234567890abcdef-AMS",
            },
          },
        ),
      ),
    );
    const provider = createUncensoredAI(
      logger,
      Object.assign(fetchMock, { preconnect: fetch.preconnect }),
      flatModel,
    );
    const result = streamText({
      model: provider.chat("uncensored-lm"),
      prompt: "Cut stream",
      onError: () => undefined,
    });
    expect(await result.text).toBe("Partial reply");
    const upstream = readStepUpstreamCost(await result.providerMetadata);
    expect(upstream.proxyRequestId).toBe("fixture-proxy-req-1");
    expect(upstream.edgeRayId).toBe("1234567890abcdef-AMS");
  });

  it("retries once with exact remaining output room when default max_tokens overflows Parasail context", async () => {
    const logger = createEndpointLogger(false, "en-US");
    const seenMaxTokens: Array<number | undefined> = [];
    const fetchMock = mock(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const match =
        typeof init?.body === "string"
          ? /"max_tokens"\s*:\s*(\d+)/.exec(init.body)
          : null;
      seenMaxTokens.push(match ? Number(match[1]) : undefined);
      if (seenMaxTokens.length === 1) {
        return Response.json(
          {
            error: {
              message:
                "Parasail API error: 400 - {\"error\":{\"message\":\"This model's maximum context length is 65536 tokens. However, you requested 16384 output tokens and your prompt contains at least 49153 input tokens, for a total of at least 65537 tokens.\"}}",
              type: "invalid_request_error",
              code: "api_error",
            },
          },
          { status: 400 },
        );
      }
      return Response.json({
        id: "chatcmpl-fitted",
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: "Fitted reply" },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 49153, completion_tokens: 12, cost: 0.05 },
      });
    });
    const provider = createUncensoredAI(
      logger,
      Object.assign(fetchMock, { preconnect: fetch.preconnect }),
      flatModel,
    );
    const result = await generateText({
      model: provider.chat("uncensored-lm"),
      prompt: "Long prompt fixture",
      maxOutputTokens: 16384,
    });
    expect(result.text).toBe("Fitted reply");
    expect(seenMaxTokens).toEqual([16384, 16383]);
  });

  it("does not retry when the prompt alone exceeds the model context window", async () => {
    const logger = createEndpointLogger(false, "en-US");
    const fetchMock = mock(async () =>
      Response.json(
        {
          error: {
            message:
              "This model's maximum context length is 65536 tokens. However, you requested 16384 output tokens and your prompt contains at least 66000 input tokens, for a total of at least 82384 tokens.",
          },
        },
        { status: 400 },
      ),
    );
    const provider = createUncensoredAI(
      logger,
      Object.assign(fetchMock, { preconnect: fetch.preconnect }),
      flatModel,
    );
    await expect(
      generateText({
        model: provider.chat("uncensored-lm"),
        prompt: "Oversized prompt fixture",
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("opens a provider account hold on Insufficient API credits and replays held refusals without calling upstream", async () => {
    clearRouteStalls();
    const logger = createEndpointLogger(false, "en-US");
    const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const fetchMock = mock(async () =>
      Response.json(
        {
          error: {
            message: "Insufficient API credits. Please purchase more credits.",
            type: "invalid_request_error",
            code: "api_error",
          },
        },
        { status: 400 },
      ),
    );
    try {
      const provider = createUncensoredAI(
        logger,
        Object.assign(fetchMock, { preconnect: fetch.preconnect }),
        flatModel,
      );
      await expect(
        generateText({
          model: provider.chat("uncensored-lm"),
          prompt: "First turn",
        }),
      ).rejects.toMatchObject({ statusCode: 400 });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(
        activeProviderAccountHold(ApiProvider.UNCENSORED_AI)?.reason,
      ).toBe("insufficient-balance");
      expect(warn).toHaveBeenCalledWith(
        "[UncensoredAI] Our provider account refused requests: provider held",
        expect.objectContaining({
          provider: "UncensoredAI",
          holdReason: "insufficient-balance",
          status: 400,
        }),
      );

      // Second request during hold replays the refusal locally without hitting upstream.
      await expect(
        generateText({
          model: provider.chat("uncensored-lm"),
          prompt: "Second turn during hold",
        }),
      ).rejects.toMatchObject({ statusCode: 400 });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(info).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          provider: "UncensoredAI",
          source: "provider-request",
          holdReason: "insufficient-balance",
        }),
      );
    } finally {
      warn.mockRestore();
      info.mockRestore();
      clearRouteStalls();
    }
  });
});
