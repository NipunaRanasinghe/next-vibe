/**
 * Prompt-engineered tool calling stream (Venice, FreedomGPT, Gab, Uncensored).
 * Prod 2026-11-16: Venice Uncensored looped inside a <tool_calls> block for
 * 5 minutes (~110k hidden tokens, finish=length), the user saw nothing and
 * was billed for all of it. A "<" at a chunk edge also hid the rest of a
 * normal answer for good.
 */

import { streamText, tool } from "ai";
import { describe, expect, it, mock } from "bun:test";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import { createEndpointLogger } from "next-vibe/logger/server";
import { z } from "zod";

import { createGabAI } from "../gab-ai";
import { createPromptEngineeredProvider } from "./openai-compatible-provider";
import {
  indexPromptTools,
  stripEchoedToolResults,
} from "./prompt-tool-call-parser";
import {
  forwardableEnd,
  MAX_TOOL_CALL_MARKUP_CHARS,
  processStreamingResponseWithToolCalls,
  unfinishedToolCall,
  explainUnparsedToolCall,
  maskedMarkupShape,
  unparsedToolCall,
} from "./streaming-tool-call-processor";
import {
  convertToolMessagesToUserMessages,
  generateToolSystemPrompt,
  type OpenAITool,
  parseToolCalls,
} from "./tool-calling-prompt-engineering";

const logger = createEndpointLogger(false, defaultLocale);

interface ParsedChunk {
  choices?: Array<{
    delta?: {
      content?: string;
      tool_calls?: Array<{ function: { name: string; arguments: string } }>;
    };
    finish_reason?: string;
  }>;
}

/** Builds an upstream SSE body from content pieces + a finish reason. */
function upstream(
  pieces: readonly string[],
  finishReason: string,
  pull?: { count: number },
): Response {
  const lines = [
    ...pieces.map(
      (content) =>
        `data: ${JSON.stringify({ id: "x", choices: [{ index: 0, delta: { content } }] })}\n\n`,
    ),
    `data: ${JSON.stringify({ id: "x", choices: [{ index: 0, delta: {}, finish_reason: finishReason }] })}\n\n`,
    `data: ${JSON.stringify({ id: "x", choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`,
    "data: [DONE]\n\n",
  ];
  const encoder = new TextEncoder();
  let index = 0;
  return new Response(
    new ReadableStream({
      pull(controller): void {
        if (pull) {
          pull.count += 1;
        }
        const line = lines[index];
        index += 1;
        if (line === undefined) {
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode(line));
      },
    }),
  );
}

async function run(
  response: Response,
  allowToolCalls = true,
  streamLogger = logger,
  tools?: readonly OpenAITool[],
): Promise<{
  text: string;
  toolCalls: string[];
  finishReason: string | undefined;
}> {
  const out = await processStreamingResponseWithToolCalls(
    response,
    streamLogger,
    "test",
    true,
    undefined,
    allowToolCalls,
    tools,
  );
  const raw = await out.text();
  let text = "";
  const toolCalls: string[] = [];
  let finishReason: string | undefined;
  for (const line of raw.split("\n")) {
    if (!line.startsWith("data: ") || line === "data: [DONE]") {
      continue;
    }
    const chunk = JSON.parse(line.slice(6)) as ParsedChunk;
    const choice = chunk.choices?.[0];
    text += choice?.delta?.content ?? "";
    for (const call of choice?.delta?.tool_calls ?? []) {
      toolCalls.push(call.function.name);
    }
    if (choice?.finish_reason) {
      finishReason = choice.finish_reason;
    }
  }
  return { text, toolCalls, finishReason };
}

const promptFor = (name: string): string =>
  generateToolSystemPrompt([{ type: "function", function: { name } }]);

describe("generateToolSystemPrompt", () => {
  it("includes examples only for tools offered to this model", () => {
    const limited = promptFor("execute-tool");
    expect(limited).toContain("execute-tool");
    expect(limited).not.toContain("cortex-write");
    expect(limited).not.toContain("web-search");
    expect(limited).not.toContain("fetch-url-content");
    expect(promptFor("cortex-write")).toContain(
      '{"name":"cortex-write","arguments":',
    );
  });

  it("shows media requests as a dispatcher call when only execute-tool is offered", () => {
    const limited = promptFor("execute-tool");
    expect(limited).toContain(
      '{"name":"execute-tool","arguments":{"toolName":"generate_image","input":{"prompt":',
    );
    expect(limited).toContain(
      "keep `execute-tool` in the outer `name` field",
    );
    expect(limited).not.toContain('"name":"generate_image"');
    expect(promptFor("cortex-write")).not.toContain("generate_image");
  });

  it("shows one reference in the right place for each image tool form", () => {
    const native = promptFor("generate_image");
    const wrapped = promptFor("execute-tool");
    const unrelated = promptFor("cortex-write");

    const guidance = "send at most one reference URL per call in inputMediaUrl";
    expect(native).toContain(guidance);
    expect(wrapped).toContain(guidance);
    expect(unrelated).not.toContain(guidance);
    expect(native).toContain(
      '{"name":"generate_image","arguments":{"prompt":"Restore the faded colors in the photograph.","inputMediaUrl":"https://example.com/photo.jpg"}}',
    );
    expect(wrapped).toContain(
      '{"name":"execute-tool","arguments":{"toolName":"generate_image","input":{"prompt":"Restore the faded colors in the photograph.","inputMediaUrl":"https://example.com/photo.jpg"}}}',
    );
  });
});

/**
 * Prod 2026-11-30 (Uncensored LM): replies opened with the previous
 * rename-thread result, header and JSON, copied from the prompt.
 */
describe("echoed tool results", () => {
  const RESULT =
    '[Tool Result for call_chatcmpl-0ccc_0]\n{"result":{"updatedTitle":"Street Notes","updatedThreadId":"t-1"}}  \n\n';

  it("drops the echo from a complete reply and keeps the answer", () => {
    const { textContent, toolCalls } = parseToolCalls(
      `${RESULT}Your thread title is already up to date.`,
      logger,
    );
    expect(toolCalls).toBeNull();
    expect(textContent).toBe("Your thread title is already up to date.");
  });

  it("never streams any part of an echo split across chunks", async () => {
    const pieces = [
      "[Tool",
      " Result for call_chatcmpl-0ccc_0]\n",
      '{"result":{"updatedTitle":',
      '"Street Notes"}}\n\nDone. ',
      "See [1] for details.",
    ];
    const { text, toolCalls } = await run(upstream(pieces, "stop"));
    expect(text).toBe("Done. See [1] for details.");
    expect(toolCalls).toEqual([]);
  });

  it("keeps ordinary bracketed text and an unfinished header at the end", () => {
    expect(stripEchoedToolResults("See [Tool docs] and [1].", 0, true)).toEqual(
      {
        content: "See [Tool docs] and [1].",
        holdFrom: null,
        stripped: 0,
      },
    );
    expect(stripEchoedToolResults("Done [Tool Res", 0, false).holdFrom).toBe(5);
    expect(stripEchoedToolResults("Done [Tool Res", 0, true).content).toBe(
      "Done [Tool Res",
    );
  });

  it("removes echoes from assistant history but not from tool results", () => {
    const messages = convertToolMessagesToUserMessages([
      { role: "assistant", content: `${RESULT}Title kept.` },
      { role: "tool", tool_call_id: "call_1", content: '{"ok":true}' },
    ]);
    expect(messages[0]).toEqual({ role: "assistant", content: "Title kept." });
    expect(messages[1]).toEqual({
      role: "user",
      content: '[Tool Result for call_1]\n{"ok":true}',
    });
  });
});

describe("forwardableEnd", () => {
  it("holds back a partial tag that may still grow", () => {
    expect(forwardableEnd("Hello <to", 0)).toEqual({
      end: 6,
      confirmed: false,
    });
  });

  it("forwards a < that can no longer become the tag", () => {
    expect(forwardableEnd("a < b", 0)).toEqual({ end: 5, confirmed: false });
  });

  it("confirms a full tag", () => {
    expect(forwardableEnd('Hi <tool_calls>[{"name"', 0)).toEqual({
      end: 3,
      confirmed: true,
    });
  });
});

describe("processStreamingResponseWithToolCalls", () => {
  it("preserves dictionary key constraints in the Arya tool prompt", async () => {
    const send = mock((_input: RequestInfo | URL, _init?: RequestInit) =>
      Promise.resolve(upstream(["Fixture answer"], "stop")),
    );
    const provider = createGabAI(
      logger,
      Object.assign(send, { preconnect: fetch.preconnect }),
    );
    const result = streamText({
      model: provider.chat("arya"),
      prompt: "Offline fixture",
      tools: {
        lookup: tool({
          inputSchema: z.object({
            values: z.record(z.string().regex(/^item-/), z.string()),
          }),
        }),
      },
    });

    expect(await result.text).toBe("Fixture answer");
    const sentBody = String(send.mock.lastCall?.[1]?.body);
    expect(sentBody).toContain("propertyNames");
    expect(sentBody).toContain("^item-");
    expect(sentBody).not.toContain('"tools":');
    expect(await result.warnings).toEqual([]);
  });

  it("preserves a provider refusal with no choice index or finish reason", async () => {
    const refusal = "I cannot help with that request.";
    const send = mock(() =>
      Promise.resolve(
        new Response(
          `data: ${JSON.stringify({ choices: [{ delta: { content: refusal } }] })}\n\ndata: [DONE]\n\n`,
          { headers: { "Content-Type": "text/event-stream" } },
        ),
      ),
    );
    const error = mock(() => undefined);
    const info = mock(() => undefined);
    const provider = createPromptEngineeredProvider(
      { ...logger, error, info },
      Object.assign(send, { preconnect: fetch.preconnect }),
      {
        label: "FreedomGPT",
        provider: "freedomgpt",
        apiKey: "fixture",
        logTag: "fixture",
        url: () => "https://provider.invalid/chat/completions",
        waitForUsage: false,
      },
    );
    const result = streamText({
      model: provider.chat("liberty"),
      prompt: "offline fixture",
    });

    expect(await result.text).toBe(refusal);
    expect(await result.finishReason).toBe("stop");
    expect(send).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(
      "[FreedomGPT] Upstream stream ended before the completion event",
      expect.objectContaining({
        upstreamFailureKind: "missing-finish",
        model: "liberty",
        recovered: true,
      }),
    );
    expect(info).toHaveBeenCalledWith(
      OperationalOutcome.AI_TEXT_REPLY_ENDED_BY_DONE,
      expect.objectContaining({
        providerName: "FreedomGPT",
        streamFailureEvidence: expect.objectContaining({
          missingChoiceIndexEvents: 1,
          providerModelReported: false,
          requestedModel: "liberty",
          recoveredTextOnly: true,
        }),
      }),
    );
  });

  it("does not turn an unmarked disconnect into a normal finish", async () => {
    const error = mock(() => undefined);
    const result = await run(
      new Response('data: {"choices":[{"delta":{"content":"Partial"}}]}\n\n'),
      true,
      { ...logger, error },
    );
    expect(result.text).toBe("Partial");
    expect(result.finishReason).toBeUndefined();
    expect(error).toHaveBeenCalledWith(
      "[test] Upstream stream ended before the completion event",
      expect.objectContaining({
        upstreamFailureKind: "missing-finish",
        recovered: false,
        sawDoneMarker: false,
      }),
    );
  });

  it("keeps the upstream access refusal and receipt on an unfinished stream", async () => {
    const error = mock(() => undefined);
    const result = await run(
      new Response(
        'data: {"error":{"message":"The selected model provider denied access.","code":"access_denied"}}\n\n',
        { headers: { "sb-request-id": "fixture-proxy-receipt" } },
      ),
      true,
      { ...logger, error },
    );
    expect(result.finishReason).toBeUndefined();
    expect(error).toHaveBeenCalledWith(
      "[test] Upstream stream ended before the completion event",
      expect.objectContaining({
        upstreamFailureKind: "wire-error",
        upstreamReason: "errors.modelUnavailable",
        upstreamErrorCode: "access_denied",
        recovered: false,
        streamFailureEvidence: expect.objectContaining({
          proxyRequestId: "fixture-proxy-receipt",
        }),
      }),
    );
  });

  it("does not execute held tool markup when DONE omits the finish reason", async () => {
    const content =
      '<tool_calls>[{"name":"lookup","arguments":{}}]</tool_calls>';
    const result = await run(
      new Response(
        `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`,
      ),
    );
    expect(result.text).toBe("");
    expect(result.toolCalls).toEqual([]);
    expect(result.finishReason).toBeUndefined();
  });

  it("keeps the finish reason when the final event lacks a line break", async () => {
    const result = await run(
      new Response(
        'data: {"id":"x","choices":[{"index":0,"delta":{"content":"Answer"}}]}\r\n\r\n' +
          'data:{"id":"x","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}',
      ),
    );
    expect(result.text).toBe("Answer");
    expect(result.finishReason).toBe("stop");
  });

  it("reports invalid events without copying the response into the log", async () => {
    const error = mock<typeof logger.error>(() => undefined);
    const result = await run(
      new Response(
        'data: {"choices":"private fixture text"}\n\n' +
          'data: {"token":"private fixture text"\n\n' +
          'data: {"choices":[{"index":0,"delta":{"content":"Answer"},"finish_reason":null}],"usage":null}\n\n' +
          'data: {"choices":[{"index":0,"delta":null,"finish_reason":"stop"}]}\n\n' +
          "data: [DONE]\n\n",
      ),
      true,
      { ...logger, error },
    );

    expect(result.text).toBe("Answer");
    expect(result.finishReason).toBe("stop");
    expect(error).toHaveBeenCalledTimes(2);
    for (const failureKind of ["invalid-shape", "invalid-json"]) {
      expect(error).toHaveBeenCalledWith(
        "[test] Failed to parse SSE chunk",
        expect.objectContaining({ failureKind, lineChars: expect.any(Number) }),
      );
    }
    expect(JSON.stringify(error.mock.calls)).not.toContain("private fixture text");
  });

  it("reports a partial SSE data line at EOF and preserves the earlier answer", async () => {
    const error = mock<typeof logger.error>(() => undefined);
    const truncated = 'data: {"choices":[{"index":0';
    const result = await run(
      new Response(
        'data: {"id":"fixture-upstream-id","choices":[{"index":0,"delta":{"content":"Answer"}}]}\n\n' +
          truncated,
      ),
      true,
      { ...logger, error },
    );

    expect(result.text).toBe("Answer");
    expect(result.finishReason).toBeUndefined();
    expect(error).toHaveBeenCalledWith(
      "[test] Failed to parse SSE chunk",
      expect.objectContaining({
        failureKind: "invalid-json",
        endedWithoutLineBreak: true,
        lineChars: truncated.length,
        responseId: "fixture-upstream-id",
        sawDoneMarker: false,
      }),
    );
    expect(JSON.stringify(error.mock.calls)).not.toContain(truncated);
  });

  it("releases text after a < split across chunks", async () => {
    const result = await run(upstream(["x <", " 5 and done."], "stop"));
    expect(result.text).toBe("x < 5 and done.");
    expect(result.finishReason).toBe("stop");
  });

  it("releases a trailing partial tag at the end", async () => {
    const result = await run(upstream(["Answer <"], "stop"));
    expect(result.text).toBe("Answer <");
  });

  it("parses a tool call and hides its markup", async () => {
    const result = await run(
      upstream(
        [
          "On it. <tool",
          '_calls>[{"name": "generate_image", "arguments": {"prompt": "cactus"}}]',
          "</tool_calls>",
        ],
        "stop",
      ),
    );
    expect(result.text).toBe("On it. ");
    expect(result.toolCalls).toEqual(["generate_image"]);
    expect(result.finishReason).toBe("tool_calls");
  });

  it("joins adjacent tool-call arrays in the same block", async () => {
    const first = [{ name: "lookup", arguments: { text: 'Keep "] [" here' } }];
    const second = [{ name: "summarize", arguments: { text: "second call" } }];
    const markup = `<tool_calls>${JSON.stringify(first)}\n${JSON.stringify(second)}</tool_calls>`;
    const result = await run(upstream([markup], "stop"));

    expect(result.text).toBe("");
    expect(result.toolCalls).toEqual(["lookup", "summarize"]);
    expect(result.finishReason).toBe("tool_calls");
    expect(parseToolCalls(markup, logger).toolCalls).toEqual([
      ...first,
      ...second,
    ]);
  });

  it("rejects adjacent arrays when a call has malformed arguments", () => {
    const error = mock(() => undefined);
    const markup =
      '<tool_calls>[{"name":"lookup","arguments":{}}]\n[{"name":"summarize","arguments":"missing object"}]</tool_calls>';

    expect(parseToolCalls(markup, { ...logger, error }).toolCalls).toBeNull();
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(
      "Failed to parse tool calls JSON",
      expect.objectContaining({
        parserRepairEvidence: expect.objectContaining({
          openContainers: 0,
          unmatchedClosingDelimiters: 0,
          unclosedString: false,
          danglingEscape: false,
          adjacentArraySeparator: true,
          expectedDelimiter: null,
          unrecognizedToken: false,
        }),
      }),
    );
  });

  it("reports the shape of rejected markup without its arguments", async () => {
    const warn = mock(() => undefined);
    const response = await processStreamingResponseWithToolCalls(
      upstream(
        ['<tool_calls>{"arguments":{"value":"private fixture"}}</tool_calls>'],
        "stop",
      ),
      { ...logger, warn },
      "test",
      true,
    );
    await response.text();
    // A bare call object now parses; one without a tool name still cannot run.
    expect(warn).toHaveBeenCalledWith(
      "[test] Tool-call markup did not parse",
      expect.objectContaining({
        markupBoundary: {
          endsWithArray: false,
          endsWithObject: true,
          endsWithCodeFence: false,
        },
        markupBodyKind: "object",
        hasJsonNameField: false,
        hasJsonArgumentsField: true,
        notReturnedBecause: "no-name",
        markupBodyShape: '{"a":{"a":"a a"}}',
      }),
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain("private fixture");
  });

  it("logs a block that failed to parse and could not go back once, with the parser evidence", async () => {
    const warn = mock(() => undefined);
    const error = mock(() => undefined);
    const response = await processStreamingResponseWithToolCalls(
      upstream(
        ['<tool_calls>[{"arguments": {"q": "fixture"}, "dangling" }]</tool_calls>'],
        "stop",
      ),
      { ...logger, warn, error },
      "test",
      true,
    );
    await response.text();
    expect(error).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      "[test] Tool-call markup did not parse",
      expect.objectContaining({
        notReturnedBecause: "no-name",
        parserEvidence: expect.objectContaining({
          parserStage: "structural-repair",
        }),
      }),
    );
  });

  it("reports dispatcher availability when malformed markup names an unoffered tool", async () => {
    const warn = mock(() => undefined);
    const result = await run(
      upstream(
        [
          "I'll describe the next step. ",
          '<tool_calls>[{"name":"generate_image","arguments":{"prompt":"fixture"}]]</tool_calls>',
        ],
        "stop",
      ),
      true,
      { ...logger, warn },
      [{ type: "function", function: { name: "execute-tool" } }],
    );
    expect(result.toolCalls).toEqual([]);
    expect(result.text).toBe("I'll describe the next step. ");
    expect(warn).toHaveBeenCalledWith(
      "[test] Tool-call markup did not parse",
      expect.objectContaining({
        notReturnedBecause: "tool-not-offered",
        unofferedToolName: "generate_image",
        executeToolOffered: true,
        offeredToolCount: 1,
        parserEvidence: expect.objectContaining({
          parserStage: "structural-repair",
        }),
      }),
    );
  });

  it("masks every word and number of a markup body shape", () => {
    // Prod 2026-12-11 (IgLNNzBK): a body that was neither JSON nor a tag.
    expect(maskedMarkupShape('web_search(query="Zürich 2026 news")\n')).toBe(
      'a_a(a="a 9 a") ',
    );
  });

  it("returns a call the model stopped writing as invalid tool input", async () => {
    // Prod 2026-12-07 (WbATvn): Uncensored LM ended with finish "stop" inside
    // the arguments. The call now reaches the SDK, which rejects it and the
    // model reads why instead of the turn ending without the tool.
    const info = mock(() => undefined);
    const warn = mock(() => undefined);
    const partial =
      '{"prompt": "A lighthouse at dusk, wide shot, the beam crossing';
    const out = await processStreamingResponseWithToolCalls(
      upstream(
        [
          "Here is the plan.\n",
          `<tool_calls>[{"name": "generate_image", "arguments": ${partial}`,
        ],
        "stop",
      ),
      { ...logger, info, warn },
      "test",
      true,
    );
    const calls = (await out.text())
      .split("\n")
      .filter((line) => line.startsWith("data: {"))
      .flatMap(
        (line) =>
          (JSON.parse(line.slice(6)) as ParsedChunk).choices?.flatMap(
            (choice) => choice.delta?.tool_calls ?? [],
          ) ?? [],
      );
    expect(calls.map((call) => call.function)).toEqual([
      { name: "generate_image", arguments: partial },
    ]);
    expect(warn).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith(
      "[test] Returned an unfinished tool call to the model",
      expect.objectContaining({ parseStage: "incomplete-block" }),
    );
    expect(JSON.stringify(info.mock.calls)).not.toContain("lighthouse");
  });

  it("returns a closed block that did not parse as invalid tool input", async () => {
    // Prod 2026-12-08 (9asM3d/Tx3XQ4): Uncensored LM closed the block but the
    // JSON had an unexpected token. The call was dropped and the parser logged
    // an error; now the model gets the invalid-input error and resends it.
    const info = mock(() => undefined);
    const warn = mock(() => undefined);
    const error = mock(() => undefined);
    const broken = '{"prompt": "fixture" "size": 2}}';
    const out = await processStreamingResponseWithToolCalls(
      upstream(
        [
          "Making it now.\n",
          `<tool_calls>[{"name": "generate_image", "arguments": ${broken}]</tool_calls>`,
        ],
        "stop",
      ),
      { ...logger, info, warn, error },
      "test",
      true,
    );
    const calls = (await out.text())
      .split("\n")
      .filter((line) => line.startsWith("data: {"))
      .flatMap(
        (line) =>
          (JSON.parse(line.slice(6)) as ParsedChunk).choices?.flatMap(
            (choice) => choice.delta?.tool_calls ?? [],
          ) ?? [],
      );
    expect(calls.map((call) => call.function)).toEqual([
      { name: "generate_image", arguments: `${broken}]` },
    ]);
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith(
      "[test] Returned an unparsed tool call to the model",
      expect.objectContaining({
        parserEvidence: expect.objectContaining({
          parserStage: "structural-repair",
        }),
      }),
    );
    expect(JSON.stringify(info.mock.calls)).not.toContain("fixture");
  });

  it("names only offered tools when returning an unparsed block", () => {
    const tools = indexPromptTools([{ function: { name: "lookup" } }]);
    expect(
      unparsedToolCall('[{"name": "lookup", "arguments": {"q": 1 2}]', tools),
    ).toEqual({ name: "lookup", arguments: {}, rawArguments: '{"q": 1 2}]' });
    expect(
      unparsedToolCall('[{"name": "other", "arguments": {"q": 1 2}]', tools),
    ).toBeNull();
    expect(unparsedToolCall('[{"arguments": {"q": 1}]', tools)).toBeNull();
  });

  it("sends a complete block naming an unoffered tool through execute-tool", () => {
    // Prod KrP-SsRX (12-06..12-09): Uncensored LM named a tool its prompt did
    // not list; the block was dropped and the turn ended empty.
    const tools = indexPromptTools([
      { function: { name: "execute-tool" } },
      { function: { name: "lookup" } },
    ]);
    expect(
      unparsedToolCall(
        '[{"name": "web-search", "arguments": {"query": "fixture"}}]',
        tools,
      ),
    ).toEqual({
      name: "execute-tool",
      arguments: { toolName: "web-search", input: { query: "fixture" } },
    });
    expect(
      unparsedToolCall(
        '{"name": "web-search", "arguments": "{\\"query\\": \\"fixture\\"}"}',
        tools,
      ),
    ).toEqual({
      name: "execute-tool",
      arguments: { toolName: "web-search", input: { query: "fixture" } },
    });
    // Unparsable or non-object arguments stay out of the call list.
    expect(
      unparsedToolCall('[{"name": "web-search", "arguments": {"q": 1 2}]', tools),
    ).toBeNull();
    expect(
      unparsedToolCall('[{"name": "web-search", "arguments": 5}]', tools),
    ).toBeNull();
  });

  it("names the structural reason a closed block was not returned", () => {
    const tools = indexPromptTools([{ function: { name: "lookup" } }]);
    const reason = (body: string): string | null =>
      explainUnparsedToolCall(body, tools).reason;
    expect(reason('[{"name": "lookup", "arguments": {"q": 1 2}]')).toBeNull();
    expect(reason('[{"arguments": {"q": 1}]')).toBe("no-name");
    expect(reason('[{"name": "lookup"}]')).toBe("no-arguments");
    expect(reason('[{"arguments": {}, "name": "lookup"}]')).toBe(
      "arguments-before-name",
    );
    expect(reason('[{"name": "other", "arguments": {"q": 1 2}]')).toBe(
      "tool-not-offered",
    );
    expect(reason('[{"name": "lookup", "arguments":   ')).toBe(
      "empty-arguments",
    );
  });

  it("keeps complete or nameless unfinished markup out of the call list", () => {
    expect(
      unfinishedToolCall('<tool_calls>[{"name": "lookup", "arguments": {}}'),
    ).toBeNull();
    expect(
      unfinishedToolCall('<tool_calls>[{"arguments": {"q": "fixture'),
    ).toBeNull();
    expect(unfinishedToolCall('<tool_calls>[{"name": "lookup"')).toBeNull();
  });

  it("cuts a runaway tool-call block and stops reading upstream", async () => {
    const filler = "a".repeat(10_000);
    const pieces = [
      '<tool_calls>[{"name": "generate_image", "arguments": {"prompt": "',
      ...Array.from(
        { length: Math.ceil(MAX_TOOL_CALL_MARKUP_CHARS / 10_000) + 20 },
        () => filler,
      ),
    ];
    const pull = { count: 0 };
    const result = await run(upstream(pieces, "length", pull));
    expect(result.text).toBe("");
    expect(result.toolCalls).toEqual([]);
    expect(result.finishReason).toBe("length");
    // Stopped shortly after the cap, not after all pieces + finish + usage.
    expect(pull.count).toBeLessThan(pieces.length);
  });
});

describe("parseToolCalls entry validation", () => {
  // Prod 2026-11-27: Uncensored LM sent rename-thread arguments without a
  // name; the nameless call made the AI SDK throw "Expected 'function.name'
  // to be a string." and the turn ended in an error bubble.
  it("drops an entry without a tool name and keeps the valid ones", () => {
    const { toolCalls, textContent } = parseToolCalls(
      'Answer.<tool_calls>[{"arguments": {"title": "Chapter one"}}, {"name": "web-search", "arguments": {"query": "x"}}]</tool_calls>',
      logger,
    );
    expect(textContent).toBe("Answer.");
    expect(toolCalls).toEqual([
      { name: "web-search", arguments: { query: "x" } },
    ]);
  });

  it("accepts OpenAI-style entries with string arguments", () => {
    const { toolCalls } = parseToolCalls(
      '<tool_calls>[{"function": {"name": "rename-thread", "arguments": "{\\"title\\": \\"Trip\\"}"}}, {"name": "fetch-url", "parameters": {"url": "https://a.b"}}]</tool_calls>',
      logger,
    );
    expect(toolCalls).toEqual([
      { name: "rename-thread", arguments: { title: "Trip" } },
      { name: "fetch-url", arguments: { url: "https://a.b" } },
    ]);
  });

  it("treats a block of only nameless entries as no tool call", () => {
    const { toolCalls } = parseToolCalls(
      '<tool_calls>[{"title": "Chapter one"}]</tool_calls>',
      logger,
    );
    expect(toolCalls).toBeNull();
  });

  it("parses an array missing its closing bracket and a bare call object", () => {
    const unclosed = parseToolCalls(
      'Ok.<tool_calls>[{"name": "web-search", "arguments": {"query": "x"}}</tool_calls>',
      logger,
    );
    expect(unclosed.toolCalls).toEqual([
      { name: "web-search", arguments: { query: "x" } },
    ]);
    const bare = parseToolCalls(
      '<tool_calls>{"name": "rename-thread", "arguments": {"title": "Trip"}}</tool_calls>',
      logger,
    );
    expect(bare.toolCalls).toEqual([
      { name: "rename-thread", arguments: { title: "Trip" } },
    ]);
  });

  it("drops tool-call markup and emits stop when allowToolCalls is false (toolChoice=none)", async () => {
    const result = await run(
      upstream(
        [
          "Here is the answer.",
          '<tool_calls>[{"name": "contact-form", "arguments": {"email": "a@b.c"}}]</tool_calls>',
        ],
        "stop",
      ),
      false,
    );
    expect(result.text).toBe("Here is the answer.");
    expect(result.toolCalls).toEqual([]);
    expect(result.finishReason).toBe("stop");
  });

  it("preserves safe proxy and edge trace headers on the wrapped SSE response", async () => {
    const raw = new Response(
      'data: {"id":"chatcmpl-1","choices":[{"index":0,"delta":{"content":"Hi"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
      {
        status: 200,
        headers: {
          "content-type": "text/event-stream",
          "sb-request-id": "fixture-proxy-req-1",
          "cf-ray": "1234567890abcdef-AMS",
          "x-unrelated-secret": "do-not-copy",
        },
      },
    );
    const wrapped = await processStreamingResponseWithToolCalls(
      raw,
      logger,
      "UncensoredAI",
      true,
    );
    expect(wrapped.headers.get("sb-request-id")).toBe("fixture-proxy-req-1");
    expect(wrapped.headers.get("cf-ray")).toBe("1234567890abcdef-AMS");
    expect(wrapped.headers.get("x-unrelated-secret")).toBeNull();
    await wrapped.text();
  });
});
