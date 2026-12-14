import { generateText, streamText } from "ai";
import { describe, expect, it, jest, mock, spyOn } from "bun:test";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import { createEndpointLogger } from "next-vibe/logger/server";

import { ApiProvider } from "../../models/models";
import { extractLanguageModelRequestId } from "../../shared/provider-job-id";
import { createNanoGPT } from "./nano-gpt";
import { GARBLED_REPLACE_HEADER } from "./openrouter/garbled-guard";
import {
  activeProviderAccountHold,
  clearRouteStalls,
  isRouteStalled,
  PROVIDER_BALANCE_REPROBE_MS,
} from "./route-stall-breaker";
import { nanoGptCostExtractor } from "./shared/upstream-cost";

const rateLimitBody = JSON.stringify({
  error: {
    message: "The selected model is rate limited.",
    type: "rate_limit_error",
    code: "rate_limit_exceeded",
  },
});

function rateLimited(
  retryAfter: string,
  header: "retry-after" | "retry-after-ms" = "retry-after",
): Response {
  return new Response(rateLimitBody, {
    status: 429,
    headers: {
      "content-type": "application/json",
      [header]: retryAfter,
      "x-request-id": "nano-rate-limit-fixture",
    },
  });
}

function completion(): Response {
  return Response.json({
    choices: [{ message: { content: "Complete" }, finish_reason: "stop" }],
    usage: {
      prompt_tokens: 4,
      completion_tokens: 1,
      total_tokens: 5,
      cost: 0.001,
    },
  });
}

it("keeps an exhausted NanoGPT source chain visible and holds only the affected model route", async () => {
  clearRouteStalls();
  const logger = createEndpointLogger(false, "en-US");
  const message = "The model returned an empty response despite retries across available sources.";
  const send = mock(async () => new Response(
    `data: ${JSON.stringify({error: { message }})}\n\ndata: [DONE]\n\n`,
    { headers: { "content-type": "text/event-stream", "x-request-id": "fixture-empty-route" } },
  ));
  const provider = createNanoGPT(logger, Object.assign(send, { preconnect: fetch.preconnect }));
  const model = "fixture-exhausted-source";
  const response = await provider.chatCompletionRequest(model, JSON.stringify({ model, stream: true }), undefined);
  expect(await response.text()).toContain(message);
  expect(send).toHaveBeenCalledTimes(1);
  expect(isRouteStalled({ apiProvider: ApiProvider.NANO_GPT, providerModel: model })).toBe(true);
  expect(isRouteStalled({ apiProvider: ApiProvider.NANO_GPT, providerModel: "other-model" })).toBe(false);
  clearRouteStalls();
});

it("uses the request header for JSON and the replacement receipt for a streamed retry", async () => {
  const reporter = createEndpointLogger(false, "en-US");
  const error = spyOn(reporter, "error").mockImplementation(() => undefined);
  const providerModel = "receipt-fixture";
  const route = { apiProvider: ApiProvider.NANO_GPT, providerModel };
  const json = Response.json({
    id: "chatcmpl-json",
    choices: [{ message: { content: "JSON" }, finish_reason: "stop" }],
  }, { headers: { "x-request-id": "nano-json-receipt" } });
  const stream = (receiptId: string, chunks: string[]): Response =>
    new Response(chunks.join("\n\n") + "\n\n", {
      headers: { "content-type": "text/event-stream", "x-request-id": receiptId },
    });
  const original = stream("nano-original-receipt", [
    'data: {"id":"chatcmpl-first","choices":[]}',
    'data: {"choices":[{"index":0,"delta":{"reasoning_content":"Preparing a tool call"}}]}',
    'data: {"error":{"message":"Malformed tool call","code":"malformed_tool_call"}}',
    "data: [DONE]",
  ]);
  const replacement = stream("nano-replacement-receipt", [
    'data: {"id":"chatcmpl-second","choices":[{"index":0,"delta":{"content":"streamed"},"finish_reason":"stop"}]}',
    'data: {"choices":[],"usage":{"prompt_tokens":4,"completion_tokens":1,"cost":0.001}}',
    "data: [DONE]",
  ]);
  const request = mock(async () => replacement)
    .mockImplementationOnce(async () => json)
    .mockImplementationOnce(async () => original);
  const model = createNanoGPT(
    reporter,
    Object.assign(request, { preconnect: fetch.preconnect }),
  ).chat(providerModel);

  const generated = await generateText({ model, prompt: "JSON fixture" });
  expect(extractLanguageModelRequestId(generated.response)).toBe("nano-json-receipt");
  expect(isRouteStalled(route)).toBe(false);
  const result = streamText({
    model,
    prompt: "Stream fixture",
    headers: { [GARBLED_REPLACE_HEADER]: "1" },
  });
  expect(await result.text).toBe("streamed");
  expect(isRouteStalled(route)).toBe(true);
  expect(extractLanguageModelRequestId(await result.response, await result.providerMetadata))
    .toBe("nano-replacement-receipt");
  expect((await result.providerMetadata)?.["nano-gpt"]).toMatchObject({ usage: { cost: 0.001 } });
  expect(request).toHaveBeenCalledTimes(3);
  expect(error).toHaveBeenCalledWith(
    "[NanoGPT] Upstream reported a malformed tool call",
    expect.objectContaining({
      providerRequestId: "nano-original-receipt",
      recovered: true,
      streamFailureEvidence: expect.objectContaining({
        answerChars: 0,
        reasoningChars: "Preparing a tool call".length,
        toolInputEvents: 0,
      }),
      replacementReceipt: expect.objectContaining({
        providerRequestId: "nano-replacement-receipt",
        finishBoundary: "stop",
        elapsedMs: expect.any(Number),
        toolInputEvents: 0,
      }),
    }),
  );
});

it.each([false, true])(
  "keeps the active NanoGPT receipt when a retried tool call finishes together with usage: %s",
  async (hasReplacementId) => {
    const logger = createEndpointLogger(false, "en-US");
    spyOn(logger, "error").mockImplementation(() => undefined);
    const originalId = "nano-original-paid";
    const replacementId = hasReplacementId ? "nano-replacement-paid" : null;
    const originalCost = 0.09;
    const replacementCost = 0.013;
    const sse = (receiptId: string | null, chunks: string[]): Response =>
      new Response(chunks.join("\n\n") + "\n\n", {
        headers: {
          "content-type": "text/event-stream",
          ...(receiptId ? { "x-request-id": receiptId } : {}),
        },
      });
    const usage = (cost: number) => ({
      prompt_tokens: 40,
      completion_tokens: 12,
      cost,
    });
    const original = sse(originalId, [
      `data: ${JSON.stringify({
        choices: [{ index: 0, delta: { content: "Discard this" } }],
        usage: usage(originalCost),
      })}`,
      'data: {"error":{"message":"Malformed tool call","code":"malformed_tool_call"}}',
      "data: [DONE]",
    ]);
    const replacement = sse(replacementId, [
      `data: ${JSON.stringify({
        choices: [{
          index: 0,
          delta: {
            tool_calls: [{
              index: 0,
              id: "call-replacement",
              type: "function",
              function: { name: "lookup", arguments: "{}" },
            }],
          },
          finish_reason: "tool_calls",
        }],
        usage: usage(replacementCost),
      })}`,
      "data: [DONE]",
    ]);
    const request = mock(async () => replacement)
      .mockImplementationOnce(async () => original);
    const model = createNanoGPT(
      logger,
      Object.assign(request, { preconnect: fetch.preconnect }),
    ).chat("receipt-tool-fixture");
    const result = streamText({
      model,
      prompt: "Tool receipt fixture",
      headers: { [GARBLED_REPLACE_HEADER]: "1" },
    });

    expect(await result.finishReason).toBe("tool-calls");
    expect(request).toHaveBeenCalledTimes(2);
    const metadata = await result.providerMetadata;
    expect(metadata?.["nano-gpt"]).toMatchObject({
      requestId: replacementId,
      usage: { cost: replacementCost },
    });
    expect(extractLanguageModelRequestId(await result.response, metadata))
      .toBe(replacementId ?? undefined);
  },
);

it("resets NanoGPT cost evidence without counting the standalone receipt announcement", () => {
  const extractor = nanoGptCostExtractor.createStreamExtractor();
  extractor.processChunk({
    choices: [],
    nano_gpt_receipt_id: "nano-original-paid",
    usage: { cost: 0.013 },
  });
  expect(extractor.buildMetadata()?.[ApiProvider.NANO_GPT]).toEqual({
    requestId: "nano-original-paid",
    usage: { cost: 0.013 },
  });

  extractor.processChunk({ choices: [], nano_gpt_receipt_id: null });
  expect(extractor.buildMetadata()?.[ApiProvider.NANO_GPT]).toMatchObject({
    requestId: null,
    missingCostEvidence: { sawUsage: false, rawUsageCost: null, chunkCount: 0 },
  });

  extractor.processChunk({
    choices: [],
    nano_gpt_receipt_id: null,
    usage: { prompt_tokens: 14, completion_tokens: 2 },
  });
  expect(extractor.buildMetadata()?.[ApiProvider.NANO_GPT]).toMatchObject({
    requestId: null,
    missingCostEvidence: {
      sawUsage: true,
      promptTokens: 14,
      completionTokens: 2,
      chunkCount: 1,
    },
  });
});

describe("NanoGPT upstream errors", () => {
  it.each([null, "0"])("repeats an explicit upstream 429 only with a retry time (%s)", async (retryAfter) => {
    clearRouteStalls();
    const reporter = createEndpointLogger(false, "en-US");
    const error = spyOn(reporter, "error").mockImplementation(() => undefined);
    const request = mock(async () => completion()).mockImplementationOnce(async () =>
      Response.json({
        error: {
          code: "upstream_rate_limited",
          type: "rate_limit_error",
          message: "Rate limit exceeded. Please try again later.",
        },
      }, {
        status: 429,
        headers: {
          "x-request-id": "nano-upstream-limit-fixture",
          ...(retryAfter === null ? {} : { "retry-after": retryAfter }),
        },
      }),
    );
    const model = createNanoGPT(
      reporter,
      Object.assign(request, { preconnect: fetch.preconnect }),
    ).chat("upstream-rate-limit-fixture");
    const result = generateText({ model, prompt: "Offline fixture" });
    if (retryAfter === null) {
      await expect(result).rejects.toMatchObject({ statusCode: 429, isRetryable: false });
    } else {
      await expect(result).resolves.toMatchObject({ text: "Complete" });
    }
    expect(request).toHaveBeenCalledTimes(retryAfter === null ? 1 : 2);
    expect(error).toHaveBeenCalledWith(
      "[NanoGPT] API Error",
      expect.objectContaining({
        status: 429,
        upstreamErrorCode: "upstream_rate_limited",
        retryAfter,
        providerRequestId: "nano-upstream-limit-fixture",
        recovered: retryAfter !== null,
      }),
    );
    expect(
      isRouteStalled({
        apiProvider: ApiProvider.NANO_GPT,
        providerModel: "upstream-rate-limit-fixture",
      }),
    ).toBe(retryAfter === null);
  });

  it("records the model overload code and preserves the vendor's retry window", async () => {
    clearRouteStalls();
    const reporter = createEndpointLogger(false, "en-US");
    const error = spyOn(reporter, "error").mockImplementation(() => undefined);
    const request = mock(async () =>
      Response.json(
        {
          error: {
            code: "model_overloaded",
            type: "rate_limit_exceeded",
            message: "Model is temporarily overloaded.",
          },
        },
        {
          status: 429,
          headers: {
            "retry-after": "60",
            "x-request-id": "nano-overload-fixture",
          },
        },
      ),
    );
    const model = createNanoGPT(
      reporter,
      Object.assign(request, { preconnect: fetch.preconnect }),
    ).chat("deepseek/deepseek-v4.1-flash-uncensored");

    await expect(generateText({ model, prompt: "Offline fixture" })).rejects.toMatchObject({
      statusCode: 429,
      isRetryable: false,
      responseHeaders: { "retry-after": "60" },
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(
      "[NanoGPT] API Error",
      expect.objectContaining({
        status: 429,
        upstreamErrorCode: "model_overloaded",
        providerRequestId: "nano-overload-fixture",
        rateLimitEvidence: expect.objectContaining({ retryDelayMs: 60_000 }),
      }),
    );
    const route = {
      apiProvider: ApiProvider.NANO_GPT,
      providerModel: "deepseek/deepseek-v4.1-flash-uncensored",
    };
    const now = Date.now();
    expect(isRouteStalled(route, now)).toBe(true);
    expect(isRouteStalled(route, now + 60_001)).toBe(false);
  });

  it.each([
    ["deepseek/deepseek-v4.1-flash-uncensored", "20736"],
    ["yetalabs/kimi-k3.1-pro-abliterated", "21854"],
  ])(
    "surfaces the quota window for %s and lets a fresh request proceed",
    async (modelId, retryAfter) => {
      clearRouteStalls();
      const reporter = createEndpointLogger(false, "en-US");
      const error = spyOn(reporter, "error").mockImplementation(
        () => undefined,
      );
      const request = mock(async () => completion()).mockImplementationOnce(
        async () => rateLimited(retryAfter),
      );
      const model = createNanoGPT(
        reporter,
        Object.assign(request, { preconnect: fetch.preconnect }),
      ).chat(modelId);

      await expect(
        generateText({ model, prompt: "Offline fixture" }),
      ).rejects.toMatchObject({
        statusCode: 429,
        isRetryable: false,
        message: "The selected model is rate limited.",
        responseBody: rateLimitBody,
        responseHeaders: {
          "retry-after": retryAfter,
          "x-request-id": "nano-rate-limit-fixture",
        },
      });
      expect(request).toHaveBeenCalledTimes(1);
      expect(error).toHaveBeenCalledTimes(1);
      expect(error).toHaveBeenCalledWith(
        "[NanoGPT] API Error",
        expect.objectContaining({
          upstreamErrorCode: "rate_limit_exceeded",
          model: modelId,
          rateLimitEvidence: expect.objectContaining({
            retryDelayMs: Number(retryAfter) * 1000,
          }),
        }),
      );

      const result = await generateText({ model, prompt: "Fresh fixture" });
      expect(result.text).toBe("Complete");
      expect(result.providerMetadata?.["nano-gpt"]).toMatchObject({
        usage: { cost: 0.001 },
      });
      expect(request).toHaveBeenCalledTimes(2);
    },
  );

  it("preserves a typed quota rejection before any streamed output", async () => {
    const reporter = createEndpointLogger(false, "en-US");
    spyOn(reporter, "error").mockImplementation(() => undefined);
    const request = mock(async () => rateLimited("21854"));
    const model = createNanoGPT(
      reporter,
      Object.assign(request, { preconnect: fetch.preconnect }),
    ).chat("yetalabs/kimi-k3.1-pro-abliterated");

    const result = streamText({
      model,
      prompt: "Offline fixture",
      maxRetries: 1,
      onError: () => undefined,
    });
    const errors = [];
    for await (const part of result.fullStream) {
      if (part.type === "error") {
        errors.push(part.error);
      }
    }
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      name: "AI_APICallError",
      statusCode: 429,
      isRetryable: false,
      responseHeaders: { "retry-after": "21854" },
    });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["retry-after", new Date(Date.now() + 120_000).toUTCString()],
    ["retry-after-ms", "120000"],
  ] satisfies ["retry-after" | "retry-after-ms", string][])(
    "honors a long %s window",
    async (header, value) => {
      const reporter = createEndpointLogger(false, "en-US");
      spyOn(reporter, "error").mockImplementation(() => undefined);
      const request = mock(async () => rateLimited(value, header));
      const model = createNanoGPT(
        reporter,
        Object.assign(request, { preconnect: fetch.preconnect }),
      ).chat("fixture-model");

      await expect(
        generateText({ model, prompt: "Offline fixture" }),
      ).rejects.toMatchObject({ statusCode: 429, isRetryable: false });
      expect(request).toHaveBeenCalledTimes(1);
    },
  );

  it("still retries a short NanoGPT throttle and retains the successful receipt", async () => {
    // Prod 2026-12-07 12:40:41 (ORo-ma): a 1 s model_overloaded 429 whose
    // retry answered the turn was logged as an API error.
    const reporter = createEndpointLogger(false, "en-US");
    const error = spyOn(reporter, "error").mockImplementation(() => undefined);
    const info = spyOn(reporter, "info").mockImplementation(() => undefined);
    const request = mock(async () => completion()).mockImplementationOnce(
      async () => rateLimited("0"),
    );
    const model = createNanoGPT(
      reporter,
      Object.assign(request, { preconnect: fetch.preconnect }),
    ).chat("fixture-model");

    const result = await generateText({ model, prompt: "Offline fixture" });
    expect(result.providerMetadata?.["nano-gpt"]).toMatchObject({
      usage: { cost: 0.001 },
    });
    expect(request).toHaveBeenCalledTimes(2);
    // A failure the retry recovered is still a vendor failure: one error row
    // marked recovered (owner 2026-12-11).
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(
      "[NanoGPT] API Error",
      expect.objectContaining({
        status: 429,
        recovered: true,
        retryEvidence: {
          failedAttempts: 1,
          ending: "recovered",
          recoveredBy: "sdk-retry",
          recoveredRoute: "nano-gpt:fixture-model",
          replacementReceipt: { status: 200, providerRequestId: undefined },
          earlierAttempts: [],
        },
      }),
    );
    expect(info).not.toHaveBeenCalledWith(
      OperationalOutcome.PROVIDER_ATTEMPT_RECOVERED_ON_RETRY,
      expect.anything(),
    );
  });

  it.each([true, false])(
    "classifies a retried HTTP 503 with a 200 SSE body by its terminal outcome (%s)",
    async (recovered) => {
      const reporter = createEndpointLogger(false, "en-US");
      const error = spyOn(reporter, "error").mockImplementation(() => undefined);
      const response = new Response(
        recovered
          ? 'data: {"choices":[{"index":0,"delta":{"content":"complete"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'
          : 'data: {"choices":[{"index":0,"delta":{"content":"partial"}}]}\n\n',
        { headers: { "content-type": "text/event-stream", "x-request-id": "nano-replacement-503" } },
      );
      const request = mock(async () => response).mockImplementationOnce(
        async () => Response.json(
          { error: { message: "Upstream unavailable", code: "all_fallbacks_failed" } },
          { status: 503, headers: { "x-request-id": "nano-failed-503" } },
        ),
      );
      const model = createNanoGPT(
        reporter,
        Object.assign(request, { preconnect: fetch.preconnect }),
      ).chat("receipt-503-fixture");
      const result = streamText({ model, prompt: "Offline fixture" });
      expect(await result.text).toBe(recovered ? "complete" : "partial");
      expect(request).toHaveBeenCalledTimes(2);
      expect(error).toHaveBeenCalledWith("[NanoGPT] API Error", expect.objectContaining({
        status: 503,
        recovered,
        retryEvidence: expect.objectContaining({
          ending: recovered ? "recovered" : "replacement-incomplete",
          replacementReceipt: expect.objectContaining({
            providerRequestId: "nano-replacement-503",
            finishBoundary: recovered ? "stop" : null,
          }),
        }),
      }));
    },
  );

  it("logs a held throttle when the turn stops during the retry wait", async () => {
    const reporter = createEndpointLogger(false, "en-US");
    const error = spyOn(reporter, "error").mockImplementation(() => undefined);
    const stop = new AbortController();
    const request = mock(async () => {
      queueMicrotask(() => stop.abort());
      return rateLimited("5");
    });
    const model = createNanoGPT(
      reporter,
      Object.assign(request, { preconnect: fetch.preconnect }),
    ).chat("fixture-model");

    await expect(
      generateText({
        model,
        prompt: "Offline fixture",
        abortSignal: stop.signal,
      }),
    ).rejects.toBeDefined();
    expect(request).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(
      "[NanoGPT] API Error",
      expect.objectContaining({
        status: 429,
        retryEvidence: {
          failedAttempts: 1,
          ending: "request-aborted",
          earlierAttempts: [],
        },
      }),
    );
  });

  it("logs a held failure whose caller never retries", async () => {
    jest.useFakeTimers();
    try {
      const reporter = createEndpointLogger(false, "en-US");
      const error = spyOn(reporter, "error").mockImplementation(
        () => undefined,
      );
      const request = mock(async () => rateLimited("0"));
      const model = createNanoGPT(
        reporter,
        Object.assign(request, { preconnect: fetch.preconnect }),
      ).chat("fixture-model");

      await expect(
        generateText({ model, prompt: "Offline fixture", maxRetries: 0 }),
      ).rejects.toMatchObject({ statusCode: 429 });
      expect(error).not.toHaveBeenCalled();
      jest.advanceTimersByTime(65_000);
      expect(error).toHaveBeenCalledWith(
        "[NanoGPT] API Error",
        expect.objectContaining({
          retryEvidence: expect.objectContaining({
            failedAttempts: 1,
            ending: "retry-not-started",
          }),
        }),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it.each(["model_temporarily_unavailable", "all_fallbacks_failed"])(
    "preserves the SDK error and retry hint while grouping %s",
    async (code) => {
      const reporter = createEndpointLogger(false, "en-US");
      const error = spyOn(reporter, "error").mockImplementation(
        () => undefined,
      );
      const modelId = "TheDrummer/Artemis-v1.1";
      const body = JSON.stringify({
        error: {
          message: "Model temporarily unavailable. Supplier detail fixture.",
          type: "service_unavailable",
          code,
        },
      });
      const fetchImpl = Object.assign(
        async () =>
          new Response(body, {
            status: 503,
            headers: {
              "content-type": "application/json",
              "retry-after": "30",
              // The SDK prefers this header: retry at once in the fixture.
              "retry-after-ms": "1",
              "x-request-id": "nano-outage-fixture",
            },
          }),
        { preconnect: fetch.preconnect },
      );
      const model = createNanoGPT(reporter, fetchImpl).chat(modelId);

      await expect(
        generateText({ model, prompt: "Offline fixture" }),
      ).rejects.toMatchObject({
        lastError: {
          statusCode: 503,
          isRetryable: true,
          responseBody: body,
          responseHeaders: { "retry-after": "30" },
        },
      });
      // One row per failed request: the three SDK attempts of one outage.
      expect(error).toHaveBeenCalledTimes(1);
      const attempt = {
        status: 503,
        upstreamErrorCode: code,
        retryAfter: "30",
        providerRequestId: "nano-outage-fixture",
      };
      expect(error).toHaveBeenCalledWith("[NanoGPT] API Error", {
        status: 503,
        upstreamResponseKind: "api",
        upstreamErrorCode: code,
        model: modelId,
        providerStepEvidence: expect.objectContaining({
          providerRequestId: "nano-outage-fixture",
          retryAfter: "30",
          requestShape: expect.objectContaining({ parsed: true, messages: 1 }),
        }),
        recovered: false,
        retryEvidence: {
          failedAttempts: 3,
          ending: "retries-exhausted",
          earlierAttempts: [attempt, attempt],
        },
      });
      expect(JSON.stringify(error.mock.calls)).not.toContain(
        "Supplier detail fixture.",
      );
    },
  );

  it.each([502, 503])("honors a long gateway retry hint and labels an empty HTTP %s", async (status) => {
    const reporter = createEndpointLogger(false, "en-US");
    const error = spyOn(reporter, "error").mockImplementation(() => undefined);
    const request = mock(async () => new Response(null, {
      status,
      headers: { "retry-after-ms": "120000", server: "fixture-gateway" },
    }));
    const model = createNanoGPT(reporter, Object.assign(request, {
      preconnect: fetch.preconnect,
    })).chat("gateway-receipt-fixture");
    await expect(generateText({ model, prompt: "Offline fixture" })).rejects.toMatchObject({
      statusCode: status,
      isRetryable: false,
      responseHeaders: { "retry-after-ms": "120000" },
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith("[NanoGPT] API Error", expect.objectContaining({
      status,
      recovered: false,
      upstreamResponseKind: "empty-gateway",
      gatewayEvidence: {
        bodyPresent: false,
        server: "fixture-gateway",
        viaHeaderPresent: false,
        proxyStatusHeaderPresent: false,
        retryAfterMs: "120000",
        attemptElapsedMs: expect.any(Number),
      },
    }));
  });

  it("preserves a 502 empty_response cause and logs the provider's error code", async () => {
    const reporter = createEndpointLogger(false, "en-US");
    const error = spyOn(reporter, "error").mockImplementation(() => undefined);
    const providerDetail =
      "The model returned an empty response despite retries across available sources";
    const body = JSON.stringify({
      error: { message: providerDetail, code: "empty_response" },
    });
    const provider = createNanoGPT(
      reporter,
      Object.assign(
        async () =>
          new Response(body, {
            status: 502,
            headers: {
              "content-type": "application/json",
              "retry-after-ms": "1",
            },
          }),
        { preconnect: fetch.preconnect },
      ),
    );

    await expect(
      generateText({
        model: provider.chat("fixture"),
        prompt: "Offline fixture",
      }),
    ).rejects.toMatchObject({
      lastError: { statusCode: 502, responseBody: body },
    });
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(
      "[NanoGPT] API Error",
      expect.objectContaining({
        status: 502,
        upstreamErrorCode: "empty_response",
        recovered: false,
        retryEvidence: expect.objectContaining({ failedAttempts: 3 }),
      }),
    );
    expect(JSON.stringify(error.mock.calls)).not.toContain(providerDetail);
  });

  it("counts a content-policy refusal and returns it to the caller", async () => {
    const reporter = createEndpointLogger(false, "en-US");
    const error = spyOn(reporter, "error").mockImplementation(() => undefined);
    const info = spyOn(reporter, "info").mockImplementation(() => undefined);
    // Prod 2026-12-08 14:18 (9zjBx4), openai/gpt-6.1-terra.
    const body = JSON.stringify({
      error: {
        message:
          "Your prompt was blocked by safety filters. Please revise and try again.",
        status: 400,
        type: "content_policy_violation",
        param: null,
        code: "content_policy_violation",
      },
    });
    const request = mock(
      async () =>
        new Response(body, {
          status: 400,
          headers: {
            "content-type": "application/json",
            "x-request-id": "nano-content-policy-fixture",
          },
        }),
    );
    const model = createNanoGPT(
      reporter,
      Object.assign(request, { preconnect: fetch.preconnect }),
    ).chat("openai/gpt-6.1-terra");

    await expect(
      generateText({ model, prompt: "Offline fixture" }),
    ).rejects.toMatchObject({ statusCode: 400, responseBody: body });
    expect(request).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith(
      OperationalOutcome.PROVIDER_CONTENT_POLICY_REFUSAL,
      expect.objectContaining({
        provider: "NanoGPT",
        model: "openai/gpt-6.1-terra",
        providerRequestId: "nano-content-policy-fixture",
      }),
    );
    expect(JSON.stringify(info.mock.calls)).not.toContain("Offline fixture");
  });

  it("records the rejected inline image shape without its contents", async () => {
    const reporter = createEndpointLogger(false, "en-US");
    const error = spyOn(reporter, "error").mockImplementation(() => undefined);
    const body = JSON.stringify({
      error: {
        message: "Invalid request parameters. Check your input and try again.",
        type: "invalid_request_error",
        code: "invalid_request_error",
        param: "messages",
      },
    });
    const fetchImpl = Object.assign(
      async () =>
        new Response(body, {
          status: 400,
          headers: { "content-type": "application/json" },
        }),
      { preconnect: fetch.preconnect },
    );
    const model = createNanoGPT(reporter, fetchImpl).chat(
      "deepseek/deepseek-v4.1-flash-uncensored",
    );
    const imageBytes = Uint8Array.of(42, 43, 44);

    await expect(
      model.doGenerate({
        prompt: [
          {
            role: "user",
            content: [
              {
                type: "file",
                mediaType: "image/webp",
                data: { type: "data", data: imageBytes },
              },
            ],
          },
        ],
      }),
    ).rejects.toMatchObject({ statusCode: 400, responseBody: body });
    expect(error).toHaveBeenCalledWith(
      "[NanoGPT] API Error",
      expect.objectContaining({
        providerStepEvidence: {
          upstreamErrorType: "invalid_request_error",
          upstreamErrorCode: "invalid_request_error",
          upstreamErrorParam: "messages",
          inlineImageShape: { mediaTypes: ["image/webp"], maxEncodedChars: 4 },
        },
      }),
    );
    expect(JSON.stringify(error.mock.calls)).not.toContain("Kiss");
  });
});

/**
 * Our own account refuses every model (prod 2026-12-08): the daily spend
 * cap 429 from 18:53 UTC until midnight (73+ requests, each an API Error,
 * /v1 and proxy row) and a 402 insufficient balance at 17:13. The provider
 * is held, logged once, and held requests never reach NanoGPT.
 */
describe("NanoGPT provider account hold", () => {
  const resetsAt = new Date(Date.now() + 5 * 3_600_000).toISOString();
  const spendCapBody = JSON.stringify({
    error: {
      budget: { limit: 30, spent: 30.08, resets_at: resetsAt },
      message: "API key daily spend limit exceeded",
      type: "rate_limit_error",
      code: "api_key_usd_limit",
    },
    retryAfter: 14536,
  });
  const balanceBody = JSON.stringify({
    error: "Insufficient balance",
    code: "insufficient_balance",
    availableBalance: 2.809,
    requiredBalance: 2.826,
    status: 402,
  });

  it("holds every NanoGPT route until the cap resets and logs the episode once", async () => {
    clearRouteStalls();
    const reporter = createEndpointLogger(false, "en-US");
    const error = spyOn(reporter, "error").mockImplementation(() => undefined);
    const warn = spyOn(reporter, "warn").mockImplementation(() => undefined);
    const info = spyOn(reporter, "info").mockImplementation(() => undefined);
    const request = mock(
      async () =>
        new Response(spendCapBody, {
          status: 429,
          headers: { "content-type": "application/json", "retry-after": "14536" },
        }),
    );
    const provider = createNanoGPT(
      reporter,
      Object.assign(request, { preconnect: fetch.preconnect }),
    );

    await expect(
      generateText({
        model: provider.chat("yetalabs/kimi-k3.1-pro-abliterated"),
        prompt: "Offline fixture",
      }),
    ).rejects.toMatchObject({ statusCode: 429, isRetryable: false });
    const hold = activeProviderAccountHold(ApiProvider.NANO_GPT);
    expect(hold?.reason).toBe("spend-cap");
    expect(hold?.until).toBe(Date.parse(resetsAt));
    // Another model on the same key: answered from the hold, no request.
    expect(
      isRouteStalled({
        apiProvider: ApiProvider.NANO_GPT,
        providerModel: "deepseek-v4.1-flash-1017-abliterated-csf",
      }),
    ).toBe(true);
    await expect(
      generateText({
        model: provider.chat("deepseek-v4.1-flash-1017-abliterated-csf"),
        prompt: "Offline fixture",
      }),
    ).rejects.toMatchObject({
      statusCode: 429,
      isRetryable: false,
      responseBody: spendCapBody,
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      "[NanoGPT] Our provider account refused requests: provider held",
      expect.objectContaining({
        holdReason: "spend-cap",
        accountEvidence: { capLimitUsd: 30, capSpentUsd: 30.08 },
      }),
    );
    expect(info).toHaveBeenCalledWith(
      OperationalOutcome.PROVIDER_ACCOUNT_HOLD_REFUSAL,
      expect.objectContaining({ source: "provider-request" }),
    );
    clearRouteStalls();
  });

  it("holds the provider briefly on a balance refusal, then re-probes", async () => {
    clearRouteStalls();
    const reporter = createEndpointLogger(false, "en-US");
    const error = spyOn(reporter, "error").mockImplementation(() => undefined);
    const warn = spyOn(reporter, "warn").mockImplementation(() => undefined);
    const request = mock(async () => completion()).mockImplementationOnce(
      async () =>
        new Response(balanceBody, {
          status: 402,
          statusText: "Payment Required",
          headers: { "content-type": "application/json" },
        }),
    );
    const model = createNanoGPT(
      reporter,
      Object.assign(request, { preconnect: fetch.preconnect }),
    ).chat("anthropic/claude-opus-5.5");

    await expect(
      generateText({ model, prompt: "Offline fixture" }),
    ).rejects.toMatchObject({ statusCode: 402 });
    const hold = activeProviderAccountHold(ApiProvider.NANO_GPT);
    expect(hold?.reason).toBe("insufficient-balance");
    expect(error).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      "[NanoGPT] Our provider account refused requests: provider held",
      expect.objectContaining({
        accountEvidence: { availableUsd: 2.809, requiredUsd: 2.826 },
      }),
    );
    // While held: answered locally.
    await expect(
      generateText({ model, prompt: "Offline fixture" }),
    ).rejects.toMatchObject({ statusCode: 402 });
    expect(request).toHaveBeenCalledTimes(1);
    // After the re-probe window the next request goes upstream again.
    expect(
      activeProviderAccountHold(
        ApiProvider.NANO_GPT,
        Date.now() + PROVIDER_BALANCE_REPROBE_MS + 1,
      ),
    ).toBeUndefined();
    clearRouteStalls();
    const result = await generateText({ model, prompt: "Fresh fixture" });
    expect(result.text).toBe("Complete");
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("records gateway elapsed duration and inline video shape on an empty 502", async () => {
    const reporter = createEndpointLogger(false, "en-US");
    const error = spyOn(reporter, "error").mockImplementation(() => undefined);
    const request = mock(async () =>
      new Response("", {
        status: 502,
        statusText: "Bad Gateway",
        headers: { server: "Caddy" },
      }),
    );
    const provider = createNanoGPT(
      reporter,
      Object.assign(request, { preconnect: fetch.preconnect }),
    );
    const response = await provider.chatCompletionRequest(
      "TEE/qwen4-35b-a3b-uncensored",
      JSON.stringify({
        model: "TEE/qwen4-35b-a3b-uncensored",
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "Describe this clip." },
              {
                type: "video_url",
                video_url: { url: "data:video/mp4;base64,AAAA" },
              },
            ],
          },
        ],
      }),
      undefined,
    );
    expect(response.status).toBe(502);
    // Abort or single non-retried check: call twice more to exhaust retries.
    await provider.chatCompletionRequest(
      "TEE/qwen4-35b-a3b-uncensored",
      JSON.stringify({
        model: "TEE/qwen4-35b-a3b-uncensored",
        messages: [
          {
            role: "user",
            content: [
              {
                type: "video_url",
                video_url: { url: "data:video/mp4;base64,AAAA" },
              },
            ],
          },
        ],
      }),
      AbortSignal.abort(),
    );
    expect(error).toHaveBeenCalledWith(
      "[NanoGPT] API Error",
      expect.objectContaining({
        status: 502,
        upstreamResponseKind: "empty-gateway",
        gatewayEvidence: expect.objectContaining({
          server: "Caddy",
          attemptElapsedMs: expect.any(Number),
          inlineVideoShape: {
            inline: 1,
            remote: 0,
            other: 0,
            mediaTypes: ["video/mp4"],
            maxEncodedChars: 4,
          },
        }),
      }),
    );
  });
});
