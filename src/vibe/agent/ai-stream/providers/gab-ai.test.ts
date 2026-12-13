import { streamText } from "ai";
import { expect, it, mock, spyOn } from "bun:test";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { createEndpointLogger } from "next-vibe/logger/server";

import { createGabAI } from "./gab-ai";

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
