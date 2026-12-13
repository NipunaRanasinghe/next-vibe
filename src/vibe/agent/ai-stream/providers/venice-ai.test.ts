import { expect, it, mock } from "bun:test";
import { jsonSchema, streamText, tool } from "ai";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { createEndpointLogger } from "next-vibe/logger/server";
import { inlineRecursiveRefs } from "next-vibe/platforms/ai/tool-json-schema";

import { readStepUpstreamCost } from "../repository/loop/token-accumulator";
import { createVeniceAI } from "./venice-ai";

const logger = createEndpointLogger(false, defaultLocale);
const modelName = "glm-5-3-flash-uncensored";

it("streams with inlined tool schemas and preserves the Venice cost receipt", async () => {
  const schema = inlineRecursiveRefs({
    type: "object",
    properties: { values: { $ref: "#/definitions/KeyedValues" } },
    definitions: {
      KeyedValues: {
        type: "object",
        propertyNames: { pattern: "^item-" },
        additionalProperties: { type: "string" },
      },
    },
  });
  let sent = "";
  const fetchFixture = mock((_input: RequestInfo | URL, init?: RequestInit) => {
    sent = typeof init?.body === "string" ? init.body : "";
    const chunk = {
      id: "venice-tool-schema-fixture",
      object: "chat.completion.chunk",
      created: 1,
      model: modelName,
    };
    const events = [
      {
        ...chunk,
        choices: [{ index: 0, delta: { content: "Hello" }, finish_reason: "stop" }],
      },
      {
        ...chunk,
        choices: [],
        usage: { prompt_tokens: 14, completion_tokens: 1, total_tokens: 15 },
        cost: { usd: 0.0001208, diem: 0 },
      },
    ];
    const response = `${events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("")}data: [DONE]\n\n`;
    return Promise.resolve(
      new Response(response, { headers: { "content-type": "text/event-stream" } }),
    );
  });
  const provider = createVeniceAI(
    logger,
    Object.assign(fetchFixture, { preconnect: fetch.preconnect }),
  );
  const result = streamText({
    model: provider.chat(modelName),
    prompt: "Say hi",
    maxRetries: 0,
    tools: { lookup: tool({ inputSchema: jsonSchema(schema) }) },
  });

  expect(await result.text).toBe("Hello");
  expect(fetchFixture).toHaveBeenCalledTimes(1);
  expect(sent).toContain("propertyNames");
  expect(sent).toContain("^item-");
  expect(sent).not.toContain("KeyedValues");
  expect(sent).not.toContain('"tools":');
  expect(readStepUpstreamCost(await result.providerMetadata).costUsd).toBe(
    0.0001208,
  );
});
