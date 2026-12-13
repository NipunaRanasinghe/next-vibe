/**
 * No output, no charge (2026-11-30: a reviewer was billed for an empty
 * reply). A provider request that delivered nothing (empty stream,
 * reasoning-only, provider error, cut before the first token) is never billed;
 * partial output bills only what was delivered. Synthetic provider shapes, no
 * network.
 */

import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { streamText } from "ai";
import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { DefaultFolderId, rootlessToolExecutionContext } from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import type { JWTPublicPayloadType } from "next-vibe/identity/auth/types";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { createEndpointLogger } from "next-vibe/logger/server";
import type { EndpointLogger } from "next-vibe/logger/types";
import type { EmitResult } from "next-vibe/realtime/core/structured-events";

import { scopedTranslation as creditsScopedTranslation } from "@/credits/i18n";

import { ThreadStreamingState } from "../../../chat/enum";
import { ApiProvider, calculateCreditCost } from "../../../models/models";
import { ChatModelId, getChatModelById } from "../../models";
import { createNanoGPT } from "../../providers/nano-gpt";
import {
  type GenerationAttemptRecord,
  OpenRouterGenerationAttempts,
} from "../../providers/openrouter/generation-attempts";
import { withBufferedToolCalls } from "../../providers/shared/tool-call-delta-buffer";
import { scopedTranslation } from "../../stream/i18n";
import {
  AbortReason,
  StreamAbortError,
  StreamErrorType,
} from "../core/constants";
import * as stream from "../core/stream";
import { readOpenRouterGenerationId } from "../errors/cut-off-cost";
import { AbortErrorHandler } from "../errors/errors";
import { billCompletedSteps, complete, runAbortHandler } from "./finalize";
import { stepProducedOutput } from "./helpers";
import { StreamLoop } from "./loop";
import type { StreamLoopParams } from "./state";
import { onStepFinish } from "./steps";

afterEach(() => mock.restore());

const EMPTY_STEP = {
  usage: { inputTokens: 500, outputTokens: 200, totalTokens: 700 },
  finishReason: "stop",
  text: "",
  toolCallCount: 0,
  files: [],
  requestedEndLoop: false,
  endLoopOnlyRename: false,
};

function chunkStream(
  ...chunks: ReadonlyArray<{
    content?: string;
    reasoning?: string;
    finishReason?: string;
    usage?: {
      prompt_tokens: number;
      completion_tokens: number;
      total_tokens?: number;
      cost?: number;
    };
  }>
): string {
  return `${chunks
    .map(
      (chunk) =>
        `data: ${JSON.stringify({
          id: "billing-fixture",
          choices: [
            {
              index: 0,
              delta: { content: chunk.content, reasoning: chunk.reasoning },
              finish_reason: chunk.finishReason ?? null,
            },
          ],
          ...(chunk.usage ? { usage: chunk.usage } : {}),
        })}`,
    )
    .join("\n\n")}\n\ndata: [DONE]\n\n`;
}

interface Harness {
  loop: StreamLoop;
  ctx: stream.ToolExecutionContextImpl;
  run: () => ReturnType<typeof streamText>;
  /** Number of model charges attempted. */
  charges: () => number;
  /** Amount of the first model charge, undefined when none. */
  billed: () => number | undefined;
  /** Contents of the error bubbles shown. */
  errorContents: () => string[];
  interruptionTypes: () => string[];
  interruptionId: () => string | undefined;
  warningCalls: () => Parameters<EndpointLogger["warn"]>[];
}

function setup(
  model: ChatModelId,
  body: string,
  providerOverride?: StreamLoopParams["provider"],
): Harness {
  const logger = createEndpointLogger(false, defaultLocale);
  const warning = spyOn(logger, "warn");
  const { t } = scopedTranslation.scopedT(defaultLocale);
  const threadId = crypto.randomUUID();
  const user: JWTPublicPayloadType = {
    isPublic: true,
    leadId: crypto.randomUUID(),
    roles: [UserPermissionRole.PUBLIC],
  };
  const toolExecutionContext = rootlessToolExecutionContext();
  toolExecutionContext.threadId = threadId;
  toolExecutionContext.rootFolderId = DefaultFolderId.INCOGNITO;
  const ctx = new stream.ToolExecutionContextImpl({
    sequenceId: crypto.randomUUID(),
    initialParentId: null,
    initialAssistantMessageId: crypto.randomUUID(),
    isIncognito: true,
    logger,
    creditsT: creditsScopedTranslation.scopedT(defaultLocale).t,
    locale: defaultLocale,
    wsEmit: (): EmitResult => ({
      delivered: false,
      relayed: false,
      dropped: true,
    }),
    emitTitle: (): void => undefined,
    streamRunId: undefined,
    toolExecutionContext,
  });
  spyOn(stream, "clearStreamingState").mockResolvedValue({
    state: ThreadStreamingState.IDLE,
    updatedAt: new Date(),
  });
  const reportedError = spyOn(ctx.dbWriter, "emitErrorMessage").mockResolvedValue(undefined);
  spyOn(ctx.dbWriter, "writeTokenMetadataOnly").mockResolvedValue(undefined);
  spyOn(ctx.dbWriter, "emitContentDone").mockResolvedValue(undefined);
  const deduct = spyOn(ctx.dbWriter, "deductAndEmitCredits").mockResolvedValue(undefined);
  const provider =
    providerOverride ??
    createNanoGPT(
      logger,
      Object.assign(async () => new Response(body), {
        preconnect: fetch.preconnect,
      }),
    );
  const providerModel = provider.chat("fixture");
  const loop = new StreamLoop({
    provider,
    modelConfig: getChatModelById(model),
    messages: [],
    streamAbortController: new AbortController(),
    systemPrompt: "",
    tools: undefined,
    toolsConfig: new Map(),
    activeToolNames: null,
    ctx,
    threadId,
    model,
    skill: "fixture",
    isIncognito: true,
    userId: undefined,
    emittedToolResultIds: undefined,
    ttsHandler: null,
    user,
    locale: defaultLocale,
    logger,
    t,
    toolExecutionContext,
    creditBalance: 100,
    modelCost: 1,
    midStreamCompactingThreshold: 1,
    midStreamCompactingParams: {
      model,
      skill: "fixture",
      threadId,
      isIncognito: true,
      userId: undefined,
      user,
      providerModel,
      t,
    },
  });
  return {
    loop,
    ctx,
    run: () => streamText({ model: providerModel, prompt: "fixture" }),
    charges: () => deduct.mock.calls.length,
    billed: () => deduct.mock.calls[0]?.[0].amount,
    errorContents: () => reportedError.mock.calls.flatMap(([event]) => event.content ?? []),
    interruptionTypes: () => reportedError.mock.calls.map(([event]) => event.errorType),
    interruptionId: () => reportedError.mock.calls[0]?.[0].messageId,
    warningCalls: () => warning.mock.calls,
  };
}

describe("stepProducedOutput", () => {
  it("counts visible text, tool calls and files only", () => {
    const none = { text: "", toolCallCount: 0, fileCount: 0 };
    expect(stepProducedOutput(none)).toBe(false);
    expect(stepProducedOutput({ ...none, text: "  \n" })).toBe(false);
    expect(stepProducedOutput({ ...none, text: "<think>plan</think>" })).toBe(false);
    expect(stepProducedOutput({ ...none, text: "<think>unclosed" })).toBe(false);
    expect(stepProducedOutput({ ...none, text: "Hi" })).toBe(true);
    expect(stepProducedOutput({ ...none, text: "<think>plan</think>Answer" })).toBe(true);
    expect(stepProducedOutput({ ...none, toolCallCount: 1 })).toBe(true);
    expect(stepProducedOutput({ ...none, fileCount: 1 })).toBe(true);
  });
});

describe("turn completion (models without tools)", () => {
  it.each([
    ["stop", "errors.noResponse"],
    ["length", "errors.outputLimitBeforeAnswerBilled"],
  ] as const)("settles and explains an OpenUncensored request ending with %s and no answer", async (finishReason, errorKey) => {
    const { loop, run, charges, billed, errorContents } = setup(
      ChatModelId.GLM_5_3_UNCENSORED,
      chunkStream({ finishReason }),
    );
    spyOn(loop, "takeWireCharge").mockResolvedValue({
      credits: 1.3,
      upstreamCost: {
        upstreamCostUsd: 0,
        fallbackCostUsd: 0.01,
        billingBasis: "token_price",
        upstreamProvider: "uncensuredai",
      },
      providerJob: { providerJobId: "req_empty_fixture" },
      tokenUsage: { cachedInputTokens: 0, cacheWriteTokens: 0 },
      requestCount: 1,
    });

    await complete(loop, run());
    await billCompletedSteps(loop);
    expect(charges()).toBe(1);
    expect(billed()).toBe(1.3);
    const { t } = scopedTranslation.scopedT(defaultLocale);
    expect(errorContents()).toEqual([t(errorKey)]);
  });

  it("bills a mid-stream route failover as its own charge row after the turn's own", async () => {
    const { loop, run, ctx } = setup(
      ChatModelId.GLM_5_3_UNCENSORED,
      chunkStream({ content: "Answer", finishReason: "stop" }),
    );
    const deduct = spyOn(ctx.dbWriter, "deductAndEmitCredits").mockResolvedValue(undefined);
    const failoverCost = {
      upstreamCostUsd: 0.0021,
      fallbackCostUsd: 0,
      billingBasis: "upstream_cost" as const,
      upstreamProvider: ApiProvider.NANO_GPT,
      requestType: "chat-turn" as const,
    };
    spyOn(loop, "takeWireCharge").mockResolvedValue({
      credits: 0.2,
      upstreamCost: {
        upstreamCostUsd: 0,
        fallbackCostUsd: 0.001,
        billingBasis: "token_price",
        upstreamProvider: "served-host",
      },
      providerJob: { providerJobId: "ou_dropped_fixture" },
      tokenUsage: { cachedInputTokens: 0, cacheWriteTokens: 0 },
      requestCount: 1,
      failoverCharges: [
        {
          apiProvider: ApiProvider.NANO_GPT,
          providerModel: "z-ai/glm-5.3-uncensored",
          credits: 0.4,
          upstreamCost: failoverCost,
          tokenUsage: { cachedInputTokens: 0, cacheWriteTokens: 0 },
          tokens: { inputTokens: 40, outputTokens: 12 },
          providerJob: { providerJobId: "nano_failover_fixture" },
          requestCount: 1,
        },
      ],
    });

    await complete(loop, run());
    await billCompletedSteps(loop);

    const rows = deduct.mock.calls.map(([params]) => params);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      amount: 0.2,
      settlesTurnHolds: true,
      providerJob: { providerJobId: "ou_dropped_fixture" },
    });
    expect(rows[1]).toMatchObject({
      amount: 0.4,
      apiProvider: ApiProvider.NANO_GPT,
      upstreamCost: failoverCost,
      providerJob: { providerJobId: "nano_failover_fixture" },
    });
    expect(rows[1]?.type === "model" && rows[1].settlesTurnHolds).toBeFalsy();
  });

  it("bills nothing for an empty stream that still reported usage", async () => {
    const { loop, run, billed, errorContents } = setup(
      ChatModelId.GROK_4_7,
      chunkStream({
        finishReason: "stop",
        usage: { prompt_tokens: 900, completion_tokens: 300 },
      }),
    );
    await complete(loop, run());
    expect(billed()).toBe(0);
    const { t } = scopedTranslation.scopedT(defaultLocale);
    expect(errorContents()).toEqual([t("errors.emptyAnswerFree")]);
  });

  it("bills nothing when the provider failed without output", async () => {
    const { loop, ctx, run, billed } = setup(
      ChatModelId.GROK_4_7,
      chunkStream({
        finishReason: "stop",
        usage: { prompt_tokens: 900, completion_tokens: 0 },
      }),
    );
    ctx.lastProviderErrorText = "HTTP 500 upstream exploded";
    await complete(loop, run());
    expect(billed()).toBe(0);
  });

  it("bills nothing for a flat-priced request that returned nothing", async () => {
    const { loop, run, billed } = setup(
      ChatModelId.UNCENSORED_LM_V1_2,
      chunkStream({ finishReason: "stop" }),
    );
    await complete(loop, run());
    expect(billed()).toBe(0);
  });

  it("bills a delivered answer", async () => {
    const { loop, ctx, run, billed } = setup(
      ChatModelId.GROK_4_7,
      chunkStream(
        { content: "Hello there." },
        {
          finishReason: "stop",
          usage: { prompt_tokens: 900, completion_tokens: 300 },
        },
      ),
    );
    // The part pump sets this from the visible text delta.
    ctx.turnHasAnswerText = true;
    await complete(loop, run());
    expect(billed()).toBeGreaterThan(0);
  });
});

describe("step-tracked turns (models with tools)", () => {
  it("settles a completed OpenRouter tool step once and leaves the empty step unbilled", async () => {
    const paidId = "gen-paid-tool";
    const emptyId = "gen-absorbed-empty";
    const responses = [
      {
        id: paidId,
        body: chunkStream({
          finishReason: "tool_calls",
          usage: {
            prompt_tokens: 1000,
            completion_tokens: 200,
            total_tokens: 1200,
          },
        }),
      },
      {
        id: emptyId,
        body: chunkStream(
          { reasoning: "Still thinking" },
          {
            finishReason: "stop",
            usage: {
              prompt_tokens: 1200,
              completion_tokens: 100,
              total_tokens: 1300,
              cost: 0.02,
            },
          },
        ),
      },
    ].values();
    const attempts = new OpenRouterGenerationAttempts({
      modelId: ChatModelId.GROK_4_7,
      recorder: {
        started: () => Promise.resolve(),
        ended: () => Promise.resolve(),
      },
      now: () => 1,
    });
    const upstream = Object.assign(
      (): Promise<Response> => {
        const next = responses.next();
        return Promise.resolve(
          next.done
            ? new Response(null, { status: 500 })
            : new Response(next.value.body, {
                headers: {
                  "content-type": "text/event-stream",
                  "x-generation-id": next.value.id,
                },
              }),
        );
      },
      { preconnect: fetch.preconnect },
    );
    const sdk = createOpenRouter({
      apiKey: "fixture",
      fetch: Object.assign(
        (input: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
          attempts.scope(upstream)(input, init),
        { preconnect: upstream.preconnect },
      ),
    });
    const { loop, ctx, run } = setup(ChatModelId.GROK_4_7, "", {
      chat: sdk.chat,
      generationAttempts: attempts,
    });
    const deduct = spyOn(ctx.dbWriter, "deductAndEmitCredits").mockResolvedValue(
      undefined,
    );
    const finishedTool = run();
    onStepFinish(loop, {
      ...EMPTY_STEP,
      toolCallCount: 1,
      finishReason: "tool-calls",
      usage: await finishedTool.usage,
      response: await finishedTool.response,
      providerMetadata: await finishedTool.providerMetadata,
    });
    const empty = run();
    onStepFinish(loop, {
      ...EMPTY_STEP,
      text: await empty.text,
      usage: await empty.usage,
      response: await empty.response,
      providerMetadata: await empty.providerMetadata,
    });
    expect(await empty.reasoningText).toBe("Still thinking");
    await complete(loop, empty);
    expect(await billCompletedSteps(loop)).toBeNull();

    expect(ctx.tokenStepCount).toBe(1);
    expect(ctx.emptyModelSteps).toBe(1);
    expect(ctx.providerJobIds).toEqual([paidId]);
    expect(deduct.mock.calls).toHaveLength(1);
    expect(deduct.mock.calls[0]?.[0]).toMatchObject({
      providerJob: { providerJobId: paidId },
      turnBudget: { totalInputTokens: 1000, totalOutputTokens: 200 },
      upstreamCost: { billingBasis: "token_price", upstreamCostUsd: 0 },
    });
    expect(deduct.mock.calls[0]?.[0].amount).toBeGreaterThan(0);
    expect(attempts.latestGenerationIdSince(1)).toBeNull();
  });

  it("keeps the unanswered step's request id out of the paid tool turn", async () => {
    const { loop, ctx, run } = setup(
      ChatModelId.GROK_4_7,
      chunkStream({ finishReason: "stop" }),
    );
    const deduct = spyOn(ctx.dbWriter, "deductAndEmitCredits").mockResolvedValue(undefined);
    onStepFinish(loop, {
      ...EMPTY_STEP,
      toolCallCount: 1,
      response: { id: "gen-paid-tool" },
    });
    onStepFinish(loop, {
      ...EMPTY_STEP,
      finishReason: "error",
      response: { id: "gen-absorbed-empty" },
    });
    await complete(loop, run());

    expect(deduct.mock.calls[0]?.[0]).toMatchObject({
      providerJob: { providerJobId: "gen-paid-tool" },
    });
    expect(ctx.providerJobIds).toEqual(["gen-paid-tool"]);
  });

  it("bills only the request that delivered output (flat price per request)", async () => {
    const model = ChatModelId.UNCENSORED_LM_V1_2;
    const { loop, ctx, run, billed } = setup(
      model,
      chunkStream({ content: "Answer", finishReason: "stop" }),
    );
    // An attempt that errored upstream, then the answer.
    onStepFinish(loop, {
      ...EMPTY_STEP,
      usage: {},
      finishReason: "error",
    });
    onStepFinish(loop, { ...EMPTY_STEP, usage: {}, text: "Answer" });
    expect(ctx.tokenStepCount).toBe(1);
    expect(ctx.emptyModelSteps).toBe(1);
    ctx.turnHasAnswerText = true;
    await complete(loop, run());
    expect(billed()).toBe(calculateCreditCost(getChatModelById(model), 0, 0));
  });

  it("bills a tool step but not the empty request after it", async () => {
    const { loop, ctx } = setup(ChatModelId.GROK_4_7, chunkStream({}));
    onStepFinish(loop, {
      ...EMPTY_STEP,
      usage: { inputTokens: 1_000, outputTokens: 50, totalTokens: 1_050 },
      toolCallCount: 1,
    });
    onStepFinish(loop, {
      ...EMPTY_STEP,
      usage: { inputTokens: 1_200, outputTokens: 400, totalTokens: 1_600 },
      text: "<think>long reasoning, no answer</think>",
    });
    expect(ctx.tokenStepCount).toBe(1);
    expect(ctx.tokenOutput).toBe(50);
    expect(ctx.tokenUncachedInput).toBe(1_000);
  });

  it("never falls back to the SDK aggregate when every step was empty", async () => {
    const { loop, ctx, run, billed } = setup(
      ChatModelId.GROK_4_7,
      chunkStream({
        finishReason: "stop",
        usage: { prompt_tokens: 500, completion_tokens: 200 },
      }),
    );
    onStepFinish(loop, EMPTY_STEP);
    expect(ctx.tokenStepCount).toBe(0);
    await complete(loop, run());
    expect(billed()).toBe(0);
  });

  it("an early-ended turn with only empty steps bills nothing", async () => {
    const { loop, charges } = setup(ChatModelId.GROK_4_7, chunkStream({}));
    onStepFinish(loop, EMPTY_STEP);
    expect(await billCompletedSteps(loop)).toBeNull();
    expect(charges()).toBe(0);
  });
});

async function abortWith(
  reason: AbortReason,
  content: string,
  answerText: boolean,
): Promise<Harness> {
  const harness = setup(ChatModelId.GROK_4_7, chunkStream({}));
  const { loop, ctx } = harness;
  ctx.currentAssistantMessageId = crypto.randomUUID();
  ctx.currentAssistantContent = content;
  ctx.stepHasAnswerText = answerText;
  await AbortErrorHandler.handleAbortError({
    error: new StreamAbortError(reason),
    ctx,
    completedCharge: null,
    logger: loop.p.logger,
    threadId: loop.p.threadId,
    isIncognito: true,
    userId: undefined,
    model: loop.p.model,
    modelConfig: loop.p.modelConfig,
    messages: [],
    user: loop.p.user,
    t: loop.p.t,
  });
  return harness;
}

describe("cut-off step on abort", () => {
  it("drops the cached original ID when an ID-less OpenRouter retry aborts", async () => {
    const originalId = "gen-rejected-after-release";
    const visible = "This text reached the user before the provider failed.";
    const firstChunk = {
      id: originalId,
      provider: "Fixture",
      choices: [{ index: 0, delta: { content: visible } }],
    };
    const failure = {
      id: originalId,
      provider: "Fixture",
      choices: [],
      error: { code: "malformed_tool_call", message: "Malformed tool call" },
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, cost: 0.02 },
    };
    const ended: GenerationAttemptRecord[] = [];
    const replacementEnded = Promise.withResolvers<void>();
    const attempts = new OpenRouterGenerationAttempts({
      modelId: ChatModelId.GROK_4_7,
      now: () => 1,
      recorder: {
        started: () => Promise.resolve(),
        ended: (record): Promise<void> => {
          ended.push({ ...record });
          if (record.attempt === 2) {
            replacementEnded.resolve();
          }
          return Promise.resolve();
        },
      },
    });
    const sdk = createOpenRouter({ apiKey: "fixture" });
    const { loop, ctx, charges, billed } = setup(ChatModelId.GROK_4_7, "", {
      chat: sdk.chat,
      generationAttempts: attempts,
    });
    const deduct = spyOn(ctx.dbWriter, "deductAndEmitCredits").mockResolvedValue(
      undefined,
    );
    const headers = { "content-type": "text/event-stream" };
    const signal = loop.p.streamAbortController.signal;
    const replies = [
      new Response(
        `data: ${JSON.stringify(firstChunk)}\n\ndata: ${JSON.stringify(failure)}\n\n`,
        { headers: { ...headers, "x-generation-id": originalId } },
      ),
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller): void {
            signal.addEventListener("abort", () => controller.error(signal.reason), {
              once: true,
            });
          },
        }),
        { headers },
      ),
    ].values();
    const fetchImpl = attempts.scope(Object.assign(
      (): Promise<Response> =>
        Promise.resolve(replies.next().value ?? new Response(null, { status: 500 })),
      { preconnect: fetch.preconnect },
    ));
    const url = "https://openrouter.ai/api/v1/chat/completions";
    const init = { method: "POST", signal };
    const guarded = withBufferedToolCalls(await fetchImpl(url, init), {
      provider: "OpenRouter",
      logger: loop.p.logger,
      retry: {
        replaceVisible: true,
        signal: init.signal,
        resend: () => fetchImpl(url, init),
      },
    });
    const reader = guarded.body?.getReader();
    const decoder = new TextDecoder();
    expect(decoder.decode((await reader?.read())?.value)).toContain(visible);
    ctx.stepPricingStartedAt = 1;
    ctx.activeProviderRequestId = readOpenRouterGenerationId({
      type: "raw",
      rawValue: firstChunk,
    });
    expect(ctx.activeProviderRequestId).toBe(originalId);
    expect(decoder.decode((await reader?.read())?.value)).toContain(
      "malformed-tool-call",
    );
    // The replace marker rolls back the dropped answer. Any earlier content
    // in the same assistant message is kept by the existing abort path.
    ctx.currentAssistantMessageId = crypto.randomUUID();
    ctx.currentAssistantContent = "Earlier content kept in the assistant message.";
    ctx.stepHasAnswerText = true;
    const error = new StreamAbortError(AbortReason.USER_CANCELLED);
    loop.p.streamAbortController.abort(error);
    await reader?.cancel();
    await replacementEnded.promise;
    await attempts.flush();
    expect(ended).toEqual(expect.arrayContaining([
      expect.objectContaining({ generationId: originalId, reportedCostUsd: 0.02 }),
      expect.objectContaining({ attempt: 2, generationId: null, endedBy: "cancelled" }),
    ]));
    expect(attempts.latestGenerationIdSince(1)).toBeNull();

    await runAbortHandler(loop, error);

    expect(charges()).toBe(1);
    expect(billed()).toBeGreaterThan(0);
    const debit = deduct.mock.calls[0]?.[0];
    expect(debit?.type).toBe("model");
    expect(debit).not.toHaveProperty("providerJob");
    expect(ctx.activeProviderRequestId).toBeNull();
  });

  it.each([false, true])(
    "keeps the cached abort ID when the current request is untracked (OpenRouter: %s)",
    async (openRouter) => {
      const sdk = createOpenRouter({ apiKey: "fixture" });
      const { loop, ctx, charges } = setup(
        openRouter ? ChatModelId.GROK_4_7 : ChatModelId.GLM_5_3_UNCENSORED,
        "",
        openRouter
          ? {
              chat: sdk.chat,
              generationAttempts: new OpenRouterGenerationAttempts({
                modelId: ChatModelId.GROK_4_7,
                recorder: {
                  started: () => Promise.resolve(),
                  ended: () => Promise.resolve(),
                },
              }),
            }
          : undefined,
      );
      const deduct = spyOn(ctx.dbWriter, "deductAndEmitCredits").mockResolvedValue(
        undefined,
      );
      const cachedId = openRouter ? "gen-untracked-current" : "req-current";
      ctx.activeProviderRequestId = cachedId;
      ctx.currentAssistantMessageId = crypto.randomUUID();
      ctx.currentAssistantContent = "Partial answer kept after a user stop.";
      ctx.stepHasAnswerText = true;
      const error = new StreamAbortError(AbortReason.USER_CANCELLED);
      loop.p.streamAbortController.abort(error);
      await runAbortHandler(loop, error);

      expect(charges()).toBe(1);
      expect(ctx.activeProviderRequestId).toBe(cachedId);
      expect(deduct.mock.calls[0]?.[0]).toMatchObject({
        type: "model",
        providerJob: { providerJobId: cachedId },
      });
    },
  );

  it("a provider stall during reasoning bills nothing", async () => {
    const { charges } = await abortWith(
      AbortReason.PROVIDER_STALL_TIMEOUT,
      "<think>still thinking",
      false,
    );
    expect(charges()).toBe(0);
  });

  it("a provider stall after partial answer text bills the partial output", async () => {
    const { billed, interruptionTypes, interruptionId, warningCalls } = await abortWith(
      AbortReason.PROVIDER_STALL_TIMEOUT,
      "Partial answer",
      true,
    );
    expect(billed()).toBeGreaterThan(0);
    expect(interruptionTypes()).toEqual([StreamErrorType.TIMEOUT_ERROR]);
    expect(interruptionId()).toBeString();
    expect(warningCalls()).toContainEqual([
      "[AI Stream] Provider timeout ended turn",
      expect.objectContaining({
        streamFailureEvidence: expect.objectContaining({
          errorMessageId: interruptionId(),
        }),
      }),
    ]);
  });

  it("joins an unexpected interruption to the bubble the user sees", async () => {
    const { interruptionTypes, interruptionId, warningCalls } = await abortWith(
      AbortReason.CONTEXT_WINDOW_GUARD,
      "Partial answer",
      true,
    );
    expect(interruptionTypes()).toEqual([StreamErrorType.STREAM_ERROR]);
    expect(interruptionId()).toBeString();
    expect(warningCalls()).toContainEqual([
      "[AI Stream] Interruption shown to chat",
      expect.objectContaining({
        abortReason: AbortReason.CONTEXT_WINDOW_GUARD,
        streamFailureEvidence: expect.objectContaining({
          errorMessageId: interruptionId(),
        }),
      }),
    ]);
  });

  it("a user stop bills what streamed and ends the turn without an error message", async () => {
    const { billed, errorContents, interruptionTypes } = await abortWith(
      AbortReason.USER_CANCELLED,
      "<think>still thinking",
      false,
    );
    expect(billed()).toBeGreaterThan(0);
    expect(interruptionTypes()).toEqual([]);
    expect(errorContents()).toEqual([]);
  });

  it("an abort before the first token bills nothing", async () => {
    const { charges } = await abortWith(AbortReason.USER_CANCELLED, "", false);
    expect(charges()).toBe(0);
  });
});
