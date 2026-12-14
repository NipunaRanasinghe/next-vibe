import { streamText } from "ai";
import { expect, it, mock, spyOn } from "bun:test";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { createEndpointLogger } from "next-vibe/logger/server";

import { ApiProvider } from "../../models/models";
import { createGabAI } from "./gab-ai";
import { clearRouteStalls, isRouteStalled } from "./route-stall-breaker";

const denied =
  "The selected model provider denied access. Automatic retries cannot resolve this. Please contact Gab AI support.";

it.each(["arya", "example/native"])(
  "preserves the answer and real usage when Gab filters %s mid-stream",
  async (modelId) => {
    const logger = createEndpointLogger(false, defaultLocale);
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    const send = mock(async () => new Response([
      'data: {"id":"fixture-gab-id","choices":[{"index":0,"delta":{"content":"Partial answer"}}]}',
      `data: ${JSON.stringify({error: { message: denied }})}`,
      'data: {"choices":[],"usage":{"prompt_tokens":8,"completion_tokens":2,"total_tokens":10,"cost":0.002}}',
      "data: [DONE]",
    ].join("\n\n") + "\n\n", {
      headers: { "content-type": "text/event-stream", "sb-request-id": "fixture-gab-receipt" },
    }));
    const provider = createGabAI(logger, Object.assign(send, { preconnect: fetch.preconnect }));
    const result = streamText({ model: provider.chat(modelId), prompt: "Fixture" });
    expect(await result.text).toBe("Partial answer");
    expect(await result.finishReason).toBe("content-filter");
    expect((await result.usage).raw).toMatchObject({ cost: 0.002 });
    expect(error).toHaveBeenCalledWith(
      "[GabAI] Provider content filter ended the stream",
      expect.objectContaining({ providerRequestId: "fixture-gab-receipt", recovered: false }),
    );
    expect(send).toHaveBeenCalledTimes(1);
  },
);

const reservationContention =
  "This request needs a temporary authorization of 267 credits. Your balance is 796 credits, but other running requests have reserved credits. Wait for those requests to finish, then retry. Only actual usage is billed.";

it("retries once on Gab concurrent credit reservation contention and recovers without holding the route", async () => {
  clearRouteStalls();
  const logger = createEndpointLogger(false, defaultLocale);
  const error = spyOn(logger, "error").mockImplementation(() => undefined);
  const info = spyOn(logger, "info").mockImplementation(() => undefined);
  let calls = 0;
  const send = mock(async () => {
    calls++;
    if (calls === 1) {
      return Response.json(
        { error: { message: reservationContention } },
        { status: 402 },
      );
    }
    return new Response(
      [
        'data: {"id":"fixture-gab-ok","choices":[{"index":0,"delta":{"content":"Recovered reply"},"finish_reason":"stop"}]}',
        'data: {"choices":[],"usage":{"prompt_tokens":5,"completion_tokens":2,"total_tokens":7}}',
        "data: [DONE]",
      ].join("\n\n") + "\n\n",
      { headers: { "content-type": "text/event-stream" } },
    );
  });
  try {
    const provider = createGabAI(
      logger,
      Object.assign(send, { preconnect: fetch.preconnect }),
      { reservationRetryDelayMs: 0 },
    );
    const result = streamText({
      model: provider.chat("claude-sonnet-5-5"),
      prompt: "Fixture",
    });
    expect(await result.text).toBe("Recovered reply");
    expect(send).toHaveBeenCalledTimes(2);
    expect(error).not.toHaveBeenCalled();
    expect(
      isRouteStalled({
        apiProvider: ApiProvider.GAB_AI,
        providerModel: "claude-sonnet-5-5",
      }),
    ).toBe(false);
    expect(info).toHaveBeenCalledWith(
      "[GabAI] Recovered after concurrent credit reservation contention",
      expect.objectContaining({
        model: "claude-sonnet-5-5",
        previousStatus: 402,
      }),
    );
  } finally {
    error.mockRestore();
    info.mockRestore();
    clearRouteStalls();
  }
});

it("logs the error and records a short overload hold when Gab reservation contention persists", async () => {
  clearRouteStalls();
  const logger = createEndpointLogger(false, defaultLocale);
  const error = spyOn(logger, "error").mockImplementation(() => undefined);
  const send = mock(async () =>
    Response.json(
      { error: { message: reservationContention } },
      { status: 402 },
    ),
  );
  try {
    const provider = createGabAI(
      logger,
      Object.assign(send, { preconnect: fetch.preconnect }),
      { reservationRetryDelayMs: 0 },
    );
    const result = streamText({
      model: provider.chat("claude-sonnet-5-5"),
      prompt: "Fixture",
      onError: () => undefined,
    });
    for await (const _part of result.fullStream) {
      // drain
    }
    expect(send).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalledWith(
      "[GabAI] API Error",
      expect.objectContaining({
        status: 402,
        attempts: 2,
        previousStatus: 402,
        model: "claude-sonnet-5-5",
      }),
    );
    const route = {
      apiProvider: ApiProvider.GAB_AI,
      providerModel: "claude-sonnet-5-5",
    };
    const now = Date.now();
    expect(isRouteStalled(route, now)).toBe(true);
    expect(isRouteStalled(route, now + 60_001)).toBe(false);
  } finally {
    error.mockRestore();
    clearRouteStalls();
  }
});
