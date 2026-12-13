import type {
  LanguageModelV4StreamPart,
  LanguageModelV4StreamResult,
} from "@ai-sdk/provider";
import type { ModelMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeEach, expect, it, spyOn } from "bun:test";
import { rootlessToolExecutionContext } from "next-vibe/core/execution-context";
import { success } from "next-vibe/core/route/response.schema";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import { createEndpointLogger } from "next-vibe/logger/server";

import { scopedTranslation as creditsScopedTranslation } from "@/credits/i18n";
import { CreditRepository } from "@/credits/repository";

import { ApiProvider } from "../../../models/models";
import { ChatModelId, chatModelOptionsPool } from "../../models";
import { createOpenUncensored } from "../../providers/openuncensored";
import { AbortReason, StreamAbortError } from "../core/constants";
import { worstCaseInputCredits } from "../core/input-cost-gate";
import { ToolExecutionContextImpl } from "../core/stream";
import { estimateInputTokens } from "../core/token-estimator";
import { TurnTiming } from "../core/turn-timing";
import { runCompactingLLM } from "./core";
import { compactedSummaryWithMedia } from "./media-recovery";

const successfulWrite: ModelMessage[] = [
  {
    role: "assistant",
    content: [{
      type: "tool-call",
      toolCallId: "chapter",
      toolName: "cortex-write",
      input: { path: "chapter.md", content: "Chapter one" },
    }],
  },
  {
    role: "tool",
    content: [{
      type: "tool-result",
      toolCallId: "chapter",
      toolName: "cortex-write",
      output: {
        type: "json",
        value: { responsePath: "/documents/book/chapter.md", size: 11 },
      },
    }],
  },
];

/** Compaction reserves a pool-wide credit hold; the fixtures' leads have no wallet row. */
const reserveHold = spyOn(CreditRepository, "reserveModelRequest");
const releaseHolds = spyOn(CreditRepository, "releaseCreditHolds");
beforeEach(() => {
  reserveHold.mockImplementation(async (params) =>
    success({
      holdId: "compaction-hold-fixture",
      granted: params.desired,
      available: params.desired,
      spendable: params.desired,
      reserved: 0,
    }),
  );
  releaseHolds.mockResolvedValue(undefined);
});
afterAll(() => {
  reserveHold.mockRestore();
  releaseHolds.mockRestore();
});

it.each([
  { outcome: "compacting-deadline" },
  { outcome: "outer-stream" },
  { outcome: "length-finish" },
  { outcome: "flagship-summary" },
  { outcome: "input-unaffordable" },
  { outcome: "input-context-exceeded" },
  { outcome: "near-parasail-window" },
])(
  "attributes an empty compaction stream with $outcome",
  async ({ outcome }) => {
    const nearParasailWindow = outcome === "near-parasail-window";
    const outer = new AbortController();
    const deadline = new AbortController();
    const originalTimeout = AbortSignal.timeout.bind(AbortSignal);
    const timeout = spyOn(AbortSignal, "timeout").mockImplementation((ms) =>
      ms === 600_000 ? deadline.signal : originalTimeout(ms),
    );
    const locale = "en-US";
    const logger = createEndpointLogger(false, locale);
    const infoSpy = spyOn(logger, "info");
    const warnSpy = spyOn(logger, "warn");
    const ctx = new ToolExecutionContextImpl({
      sequenceId: crypto.randomUUID(),
      initialParentId: null,
      initialAssistantMessageId: crypto.randomUUID(),
      isIncognito: true,
      logger,
      creditsT: creditsScopedTranslation.scopedT(locale).t,
      locale,
      wsEmit: (): ReturnType<ToolExecutionContextImpl["wsEmit"]> => ({
        delivered: false,
        relayed: false,
        dropped: true,
      }),
      emitTitle: (): void => undefined,
      streamRunId: undefined,
      toolExecutionContext: rootlessToolExecutionContext(),
    });
    const turnTiming = new TurnTiming(performance.now());
    const recordCompaction = spyOn(turnTiming, "recordCompactionProvider");
    ctx.turnTiming = turnTiming;
    const emitDone = spyOn(
      ctx.dbWriter,
      "emitCompactingDone",
    ).mockResolvedValue(undefined);
    const providerModel = new MockLanguageModelV4({
      doStream: async (): Promise<LanguageModelV4StreamResult> => ({
        stream: new ReadableStream<LanguageModelV4StreamPart>({
          start(controller): void {
            controller.enqueue({ type: "stream-start", warnings: [] });
            if (
              outcome !== "length-finish" &&
              outcome !== "flagship-summary" &&
              !nearParasailWindow
            ) {
              return;
            }
            controller.enqueue({ type: "reasoning-start", id: "fixture" });
            controller.enqueue({
              type: "reasoning-delta",
              id: "fixture",
              delta: "Fixture reasoning",
            });
            controller.enqueue({ type: "reasoning-end", id: "fixture" });
            if (outcome === "flagship-summary") {
              controller.enqueue({
                type: "response-metadata",
                id: "fixture-compaction-receipt",
              });
              controller.enqueue({ type: "text-start", id: "summary" });
              controller.enqueue({
                type: "text-delta",
                id: "summary",
                delta: "Preserved answer and the next step.",
              });
              controller.enqueue({ type: "text-end", id: "summary" });
            }
            controller.enqueue({
              type: "finish",
              finishReason:
                outcome === "flagship-summary"
                  ? { unified: "stop", raw: "stop" }
                  : { unified: "length", raw: "length" },
              usage: {
                inputTokens: {
                  total: 15,
                  noCache: 15,
                  cacheRead: undefined,
                  cacheWrite: undefined,
                },
                outputTokens: {
                  total: 5,
                  text: undefined,
                  reasoning: undefined,
                },
              },
            });
            controller.close();
          },
          pull(controller): void {
            if (outcome === "compacting-deadline") {
              deadline.abort(
                new DOMException("Fixture deadline", "TimeoutError"),
              );
            } else {
              outer.abort(new StreamAbortError(AbortReason.USER_CANCELLED));
            }
            controller.close();
          },
        }),
      }),
    });

    try {
      const model =
        outcome === "input-context-exceeded" || nearParasailWindow
          ? ChatModelId.UNCENSORED_LM_V1_2
          : outcome === "length-finish"
            ? ChatModelId.GLM_5_3_FLASH_UNCENSORED
            : ChatModelId.GLM_5_3_UNCENSORED;
      const apiProvider =
        outcome === "input-context-exceeded" || nearParasailWindow
          ? ApiProvider.UNCENSORED_AI
          : ApiProvider.OPENUNCENSORED;
      const modelConfig = chatModelOptionsPool.find(
        (option) => option.id === model && option.apiProvider === apiProvider,
      );
      if (!modelConfig) {
        expect.unreachable("The compaction fixture provider route is missing");
      }
      const result = await runCompactingLLM({
        compactingMessages: [
          // Many texts that are each under the per-text cap: cutting the
          // largest ones cannot bring this input under the window.
          ...(outcome === "input-context-exceeded"
            ? Array.from(
                { length: 40 },
                (): ModelMessage => ({
                  role: "user",
                  content: "fixture ".repeat(5_000),
                }),
              )
            : []),
          ...(nearParasailWindow
            ? Array.from(
                { length: 10 },
                (): ModelMessage => ({
                  role: "user",
                  content: "fixture ".repeat(2_450),
                }),
              )
            : []),
          ...(outcome === "flagship-summary" ? successfulWrite : []),
          {
            role: "user",
            content:
              outcome === "input-unaffordable"
                ? "fixture ".repeat(140_000)
                : "Summarize the fixture.",
          },
          {
            role: "assistant",
            content: [
              { type: "reasoning", text: "Omitted internal reasoning." },
            ],
          },
          {
            role: "assistant",
            content: [
              { type: "reasoning", text: "Omitted internal reasoning." },
              { type: "text", text: "Preserved answer." },
            ],
          },
        ],
        providerModel,
        modelConfig,
        remainingCredits: outcome === "input-context-exceeded" ? 1_000 : 15,
        model,
        compactingMessageId: crypto.randomUUID(),
        threadId: crypto.randomUUID(),
        isIncognito: outcome !== "flagship-summary",
        messagesToCompact: [],
        user: {
          isPublic: true,
          leadId: crypto.randomUUID(),
          roles: [UserPermissionRole.PUBLIC],
        },
        abortSignal: outer.signal,
        ctx,
        logger,
      });

      if (outcome === "input-context-exceeded") {
        expect(result).toMatchObject({
          status: "input-context-exceeded",
          inputTokens: expect.any(Number),
        });
        expect(providerModel.doStreamCalls).toHaveLength(0);
        expect(emitDone).not.toHaveBeenCalled();
        expect(recordCompaction).not.toHaveBeenCalled();
        return;
      }

      if (outcome === "input-unaffordable") {
        expect(result).toEqual({ status: "input-unaffordable" });
        expect(providerModel.doStreamCalls).toHaveLength(0);
        expect(emitDone).not.toHaveBeenCalled();
        expect(recordCompaction).not.toHaveBeenCalled();
        expect(infoSpy).toHaveBeenCalledWith(
          OperationalOutcome.COMPACTING_INPUT_UNAFFORDABLE,
          expect.objectContaining({
            model,
            streamFailureEvidence: expect.objectContaining({
              providerDispatched: false,
            }),
          }),
        );
        expect(warnSpy).not.toHaveBeenCalled();
        return;
      }

      if (nearParasailWindow) {
        expect(result).toMatchObject({
          status: "empty",
          finishReason: "length",
        });
        expect(providerModel.doStreamCalls).toHaveLength(1);
        // Roughly 56k estimated input tokens. After the same safety allowance
        // as a chat step, the summary fits only below the route's 4096 floor.
        const requestedOutput = providerModel.doStreamCalls[0]?.maxOutputTokens;
        expect(requestedOutput).toBeGreaterThan(1024);
        expect(requestedOutput).toBeLessThan(4096);
        return;
      }

      if (outcome === "length-finish") {
        expect(result).toMatchObject({
          status: "empty",
          finishReason: "length",
          outputTokens: 5,
          reasoningTokens: null,
          reasoningChars: "Fixture reasoning".length,
        });
        expect(recordCompaction).toHaveBeenCalledWith(
          expect.objectContaining({
            providerModel: modelConfig.providerModel,
            estimatedInputTokens: expect.any(Number),
            inputMessageCount: 2,
            requestedReasoningEffort: "high",
            finishReason: "length",
            firstReasoningMs: expect.any(Number),
            sdkProviderMs: expect.any(Number),
            inputTokens: 15,
            outputTokens: 5,
            summaryChars: 0,
          }),
        );
      } else if (outcome === "flagship-summary") {
        expect(result).toEqual({
          status: "done",
          compactedSummary: expect.stringContaining(
            "thread-media-list → items[].url",
          ),
        });
        expect(emitDone).toHaveBeenCalledWith(
          expect.objectContaining({
            content: expect.stringContaining('- Saved "/documents/book/chapter.md"'),
            providerJob: {
              providerJobId: "fixture-compaction-receipt",
            },
          }),
        );
        expect(recordCompaction).toHaveBeenCalledWith(
          expect.objectContaining({
            providerModel: ChatModelId.GLM_5_3_UNCENSORED,
            requestedReasoningEffort: "high",
            firstSummaryMs: expect.any(Number),
            preparationMs: expect.any(Number),
            settlementMs: expect.any(Number),
            persistenceMs: expect.any(Number),
            releaseHoldMs: expect.any(Number),
            providerRequestId: "fixture-compaction-receipt",
          }),
        );
      } else {
        expect(result).toMatchObject({
          status: "no-finish",
          interruption: outcome,
          compactedSummary: "",
          diagnostics: {
            model: ChatModelId.GLM_5_3_UNCENSORED,
            streamFailureEvidence: {
              timeoutMs: 600_000,
              summaryChars: 0,
              reasoningChars: 0,
            },
          },
        });
        expect(recordCompaction).toHaveBeenCalledWith(
          expect.objectContaining({
            requestedReasoningEffort: "high",
            summaryChars: 0,
          }),
        );
      }
      expect(providerModel.doStreamCalls).toHaveLength(1);
      expect(
        providerModel.doStreamCalls[0]?.providerOptions?.[
          ApiProvider.OPENUNCENSORED
        ],
      ).toEqual({ reasoningEffort: "high" });
      const requestPrompt = JSON.stringify(
        providerModel.doStreamCalls[0]?.prompt,
      );
      expect(requestPrompt).toContain("Preserved answer.");
      expect(requestPrompt).not.toContain("Omitted internal reasoning.");
      if (outcome === "flagship-summary") {
        expect(requestPrompt).toContain("File changes reported by Cortex tools");
      } else {
        expect(emitDone).not.toHaveBeenCalled();
      }
      expect(outer.signal.aborted).toBe(outcome === "outer-stream");
    } finally {
      recordCompaction.mockRestore();
      emitDone.mockRestore();
      timeout.mockRestore();
    }
  },
);

it("records apiProvider and upstreamCost when billing a completed compaction stream", async () => {
  const locale = "en-US";
  const logger = createEndpointLogger(false, locale);
  const ctx = new ToolExecutionContextImpl({
    sequenceId: crypto.randomUUID(),
    initialParentId: null,
    initialAssistantMessageId: crypto.randomUUID(),
    isIncognito: true,
    logger,
    creditsT: creditsScopedTranslation.scopedT(locale).t,
    locale,
    wsEmit: (): ReturnType<ToolExecutionContextImpl["wsEmit"]> => ({
      delivered: false,
      relayed: false,
      dropped: true,
    }),
    emitTitle: (): void => undefined,
    streamRunId: undefined,
    toolExecutionContext: rootlessToolExecutionContext(),
  });
  const deductSpy = spyOn(
    CreditRepository,
    "deductCreditsForModelUsage",
  ).mockResolvedValue(success({ deducted: 1.5 }));
  const modelConfig = chatModelOptionsPool.find(
    (option) =>
      option.id === ChatModelId.KIMI_K3 &&
      option.apiProvider === ApiProvider.OPENROUTER,
  );
  if (!modelConfig) {
    expect.unreachable("OpenRouter Kimi K3 route is required by the fixture");
  }
  const providerModel = new MockLanguageModelV4({
    doStream: async (): Promise<LanguageModelV4StreamResult> => ({
      stream: new ReadableStream<LanguageModelV4StreamPart>({
        start(controller): void {
          controller.enqueue({ type: "stream-start", warnings: [] });
          controller.enqueue({ type: "text-start", id: "t1" });
          controller.enqueue({
            type: "text-delta",
            id: "t1",
            delta: "Compacted thread summary.",
          });
          controller.enqueue({ type: "text-end", id: "t1" });
          controller.enqueue({
            type: "finish",
            finishReason: { unified: "stop", raw: "stop" },
            usage: {
              inputTokens: {
                total: 1000,
                noCache: 1000,
                cacheRead: 0,
                cacheWrite: 0,
              },
              outputTokens: { total: 50, text: 50, reasoning: 0 },
            },
            providerMetadata: {
              openrouter: {
                provider: "Relace",
                usage: { cost: 0.008 },
              },
            },
          });
          controller.close();
        },
      }),
    }),
  });

  try {
    const result = await runCompactingLLM({
      compactingMessages: [{ role: "user", content: "Summarize this thread." }],
      providerModel,
      modelConfig,
      remainingCredits: 100,
      model: modelConfig.id,
      compactingMessageId: crypto.randomUUID(),
      threadId: crypto.randomUUID(),
      isIncognito: true,
      messagesToCompact: [],
      user: {
        isPublic: true,
        leadId: crypto.randomUUID(),
        roles: [UserPermissionRole.PUBLIC],
      },
      abortSignal: new AbortController().signal,
      ctx,
      logger,
    });

    expect(result).toEqual({
      status: "done",
      compactedSummary: "Compacted thread summary.",
    });
    expect(deductSpy).toHaveBeenCalledTimes(1);
    const call = deductSpy.mock.calls[0];
    expect(call?.[2]).toBe(modelConfig.id);
    expect(call?.[6]).toEqual({
      upstreamCostUsd: 0.008,
      fallbackCostUsd: 0,
      upstreamProvider: "Relace",
      billingBasis: "upstream_cost",
    });
    expect(call?.[7]).toBe(ApiProvider.OPENROUTER);
    // The summary's debit deletes its own hold in the same transaction.
    expect(call?.[10]).toEqual(["compaction-hold-fixture"]);
  } finally {
    deductSpy.mockRestore();
  }
});

it("summarizes a thread whose single attachment text is larger than the summarizer window", async () => {
  const locale = "en-US";
  const logger = createEndpointLogger(false, locale);
  const infoSpy = spyOn(logger, "info");
  const ctx = new ToolExecutionContextImpl({
    sequenceId: crypto.randomUUID(),
    initialParentId: null,
    initialAssistantMessageId: crypto.randomUUID(),
    isIncognito: true,
    logger,
    creditsT: creditsScopedTranslation.scopedT(locale).t,
    locale,
    wsEmit: (): ReturnType<ToolExecutionContextImpl["wsEmit"]> => ({
      delivered: false,
      relayed: false,
      dropped: true,
    }),
    emitTitle: (): void => undefined,
    streamRunId: undefined,
    toolExecutionContext: rootlessToolExecutionContext(),
  });
  const deductSpy = spyOn(
    CreditRepository,
    "deductCreditsForModelUsage",
  ).mockResolvedValue(success({ deducted: 0.5 }));
  const emitDone = spyOn(ctx.dbWriter, "emitCompactingDone").mockResolvedValue(
    undefined,
  );
  const modelConfig = chatModelOptionsPool.find(
    (option) =>
      option.id === ChatModelId.KIMI_K3 &&
      option.apiProvider === ApiProvider.OPENROUTER,
  );
  if (!modelConfig) {
    expect.unreachable("OpenRouter Kimi K3 route is required by the fixture");
  }
  const providerModel = new MockLanguageModelV4({
    doStream: async (): Promise<LanguageModelV4StreamResult> => ({
      stream: new ReadableStream<LanguageModelV4StreamPart>({
        start(controller): void {
          controller.enqueue({ type: "stream-start", warnings: [] });
          controller.enqueue({ type: "text-start", id: "t1" });
          controller.enqueue({
            type: "text-delta",
            id: "t1",
            delta: "The user attached a very large document.",
          });
          controller.enqueue({ type: "text-end", id: "t1" });
          controller.enqueue({
            type: "finish",
            finishReason: { unified: "stop", raw: "stop" },
            usage: {
              inputTokens: {
                total: 40_000,
                noCache: 40_000,
                cacheRead: 0,
                cacheWrite: 0,
              },
              outputTokens: { total: 20, text: 20, reasoning: 0 },
            },
          });
          controller.close();
        },
      }),
    }),
  });
  // Prod 2026-12-08 (D16LfF): the attachment alone was ~3x the 1M window.
  const attachment = `HEAD-MARKER ${"x".repeat(modelConfig.contextWindow * 4)} TAIL-MARKER`;

  try {
    const result = await runCompactingLLM({
      compactingMessages: [
        {
          role: "user",
          content: [
            { type: "text", text: "Analyse this file." },
            { type: "text", text: attachment },
          ],
        },
        { role: "assistant", content: "The request was too large." },
        { role: "user", content: "Summarize this thread." },
      ],
      providerModel,
      modelConfig,
      remainingCredits: 10_000,
      model: modelConfig.id,
      compactingMessageId: crypto.randomUUID(),
      threadId: crypto.randomUUID(),
      isIncognito: true,
      messagesToCompact: [],
      user: {
        isPublic: true,
        leadId: crypto.randomUUID(),
        roles: [UserPermissionRole.PUBLIC],
      },
      abortSignal: new AbortController().signal,
      ctx,
      logger,
    });

    expect(result).toEqual({
      status: "done",
      compactedSummary: "The user attached a very large document.",
    });
    expect(providerModel.doStreamCalls).toHaveLength(1);
    const requestPrompt = JSON.stringify(
      providerModel.doStreamCalls[0]?.prompt,
    );
    expect(requestPrompt).toContain("HEAD-MARKER");
    expect(requestPrompt).toContain("TAIL-MARKER");
    expect(requestPrompt).toContain("Analyse this file.");
    expect(requestPrompt).toContain("too large to summarize in full");
    expect(requestPrompt.length).toBeLessThan(100_000);
    expect(infoSpy).toHaveBeenCalledWith(
      OperationalOutcome.COMPACTING_OVERSIZED_TEXT_CAPPED,
      expect.objectContaining({
        cappedTexts: 1,
        omittedChars: attachment.length - 80_000,
      }),
    );
  } finally {
    emitDone.mockRestore();
    deductSpy.mockRestore();
  }
});

it("keeps a short exact media link in an incognito summary", () => {
  const url = "https://example.com/media/amber-lighthouse.png";
  const result = compactedSummaryWithMedia({
    summary: "The image was generated.",
    isIncognito: true,
    storedMessages: [],
    modelMessages: [
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "image",
            toolName: "generate_image",
            output: { type: "json", value: { imageUrl: url } },
          },
        ],
      },
    ],
  });
  expect(result).toContain(`generate_image: ${url}`);
});

it("refuses a summary whose input the pinned OpenUncensored host prices above the wallet", async () => {
  // Prod 2026-12-07 (dHV_OwP9TesU-Fdp): GLM 5.3 listed at $0.39/M input was
  // pinned to a $1/M host; the summary's input alone exceeded the balance.
  const locale = "en-US";
  const logger = createEndpointLogger(false, locale);
  const infoSpy = spyOn(logger, "info");
  const ctx = new ToolExecutionContextImpl({
    sequenceId: crypto.randomUUID(),
    initialParentId: null,
    initialAssistantMessageId: crypto.randomUUID(),
    isIncognito: true,
    logger,
    creditsT: creditsScopedTranslation.scopedT(locale).t,
    locale,
    wsEmit: (): ReturnType<ToolExecutionContextImpl["wsEmit"]> => ({
      delivered: false,
      relayed: false,
      dropped: true,
    }),
    emitTitle: (): void => undefined,
    streamRunId: undefined,
    toolExecutionContext: rootlessToolExecutionContext(),
  });
  const modelConfig = chatModelOptionsPool.find(
    (option) =>
      option.id === ChatModelId.GLM_5_3_UNCENSORED &&
      option.apiProvider === ApiProvider.OPENUNCENSORED,
  );
  if (!modelConfig) {
    expect.unreachable("missing OpenUncensored GLM 5.3 route");
  }
  const chat = Object.assign(
    async (): Promise<Response> => {
      expect.unreachable("an unaffordable summary must not be dispatched");
    },
    { preconnect: fetch.preconnect },
  );
  const catalog = Object.assign(
    async (): Promise<Response> =>
      Response.json({
        id: modelConfig.providerModel,
        providers: [
          {
            name: "pinned-fixture",
            status: "online",
            pricing: {
              input_per_mtok: 10,
              output_per_mtok: 20,
              cache_read_per_mtok: 2.5,
            },
          },
        ],
      }),
    { preconnect: fetch.preconnect },
  );
  const providerModel = createOpenUncensored(
    logger,
    chat,
    undefined,
    modelConfig,
    catalog,
  ).chat(modelConfig.providerModel);
  const compactingMessages: ModelMessage[] = [
    { role: "user", content: "fixture ".repeat(20_000) },
  ];
  const tokens = estimateInputTokens(compactingMessages, "", undefined);
  const remainingCredits = 20;
  // Affordable at the listed route price, not at the pinned host's tariff.
  expect(worstCaseInputCredits(modelConfig, tokens)).toBeLessThan(
    remainingCredits,
  );

  const result = await runCompactingLLM({
    compactingMessages,
    providerModel,
    modelConfig,
    remainingCredits,
    model: ChatModelId.GLM_5_3_UNCENSORED,
    compactingMessageId: crypto.randomUUID(),
    threadId: crypto.randomUUID(),
    isIncognito: true,
    messagesToCompact: [],
    user: {
      isPublic: true,
      leadId: crypto.randomUUID(),
      roles: [UserPermissionRole.PUBLIC],
    },
    abortSignal: new AbortController().signal,
    ctx,
    logger,
  });

  expect(result).toEqual({ status: "input-unaffordable" });
  expect(infoSpy).toHaveBeenCalledWith(
    OperationalOutcome.COMPACTING_INPUT_UNAFFORDABLE,
    expect.objectContaining({ remainingCredits }),
  );
});

it("refuses a summary whose input fits the wallet but whose minimum output does not", async () => {
  // Prod 2026-12-09 (U72o8f8E): a mid-turn GLM 5.3 summary was admitted on
  // its input alone and cost 3.5 credits with 3.29 left; the turn's own model
  // charge then came up short.
  const locale = "en-US";
  const logger = createEndpointLogger(false, locale);
  const infoSpy = spyOn(logger, "info");
  const ctx = new ToolExecutionContextImpl({
    sequenceId: crypto.randomUUID(),
    initialParentId: null,
    initialAssistantMessageId: crypto.randomUUID(),
    isIncognito: true,
    logger,
    creditsT: creditsScopedTranslation.scopedT(locale).t,
    locale,
    wsEmit: (): ReturnType<ToolExecutionContextImpl["wsEmit"]> => ({
      delivered: false,
      relayed: false,
      dropped: true,
    }),
    emitTitle: (): void => undefined,
    streamRunId: undefined,
    toolExecutionContext: rootlessToolExecutionContext(),
  });
  const modelConfig = chatModelOptionsPool.find(
    (option) =>
      option.id === ChatModelId.GLM_5_3_UNCENSORED &&
      option.apiProvider === ApiProvider.OPENUNCENSORED,
  );
  if (!modelConfig) {
    expect.unreachable("missing OpenUncensored GLM 5.3 route");
  }
  const chat = Object.assign(
    async (): Promise<Response> => {
      expect.unreachable("an unaffordable summary must not be dispatched");
    },
    { preconnect: fetch.preconnect },
  );
  const catalog = Object.assign(
    async (): Promise<Response> =>
      Response.json({
        id: modelConfig.providerModel,
        providers: [
          {
            name: "pinned-fixture",
            status: "online",
            pricing: {
              input_per_mtok: 0.39,
              output_per_mtok: 1.32,
              cache_read_per_mtok: 0.15,
            },
          },
        ],
      }),
    { preconnect: fetch.preconnect },
  );
  const providerModel = createOpenUncensored(
    logger,
    chat,
    undefined,
    modelConfig,
    catalog,
  ).chat(modelConfig.providerModel);
  const compactingMessages: ModelMessage[] = [
    { role: "user", content: "fixture ".repeat(2_000) },
  ];
  const tokens = estimateInputTokens(compactingMessages, "", undefined);
  const inputCredits = worstCaseInputCredits(modelConfig, tokens);
  const remainingCredits = inputCredits + 0.1;

  const result = await runCompactingLLM({
    compactingMessages,
    providerModel,
    modelConfig,
    remainingCredits,
    model: ChatModelId.GLM_5_3_UNCENSORED,
    compactingMessageId: crypto.randomUUID(),
    threadId: crypto.randomUUID(),
    isIncognito: true,
    messagesToCompact: [],
    user: {
      isPublic: true,
      leadId: crypto.randomUUID(),
      roles: [UserPermissionRole.PUBLIC],
    },
    abortSignal: new AbortController().signal,
    ctx,
    logger,
  });

  expect(result).toEqual({ status: "input-unaffordable" });
  expect(infoSpy).toHaveBeenCalledWith(
    OperationalOutcome.COMPACTING_INPUT_UNAFFORDABLE,
    expect.objectContaining({
      remainingCredits,
      minimumSummaryTokens: 8192,
    }),
  );
});

function holdTestContext(): {
  ctx: ToolExecutionContextImpl;
  logger: ReturnType<typeof createEndpointLogger>;
} {
  const locale = "en-US";
  const logger = createEndpointLogger(false, locale);
  const ctx = new ToolExecutionContextImpl({
    sequenceId: crypto.randomUUID(),
    initialParentId: null,
    initialAssistantMessageId: crypto.randomUUID(),
    isIncognito: true,
    logger,
    creditsT: creditsScopedTranslation.scopedT(locale).t,
    locale,
    wsEmit: (): ReturnType<ToolExecutionContextImpl["wsEmit"]> => ({
      delivered: false,
      relayed: false,
      dropped: true,
    }),
    emitTitle: (): void => undefined,
    streamRunId: undefined,
    toolExecutionContext: rootlessToolExecutionContext(),
  });
  return { ctx, logger };
}

function kimiRoute(): (typeof chatModelOptionsPool)[number] {
  const modelConfig = chatModelOptionsPool.find(
    (option) =>
      option.id === ChatModelId.KIMI_K3 &&
      option.apiProvider === ApiProvider.OPENROUTER,
  );
  if (!modelConfig) {
    return expect.unreachable("OpenRouter Kimi K3 route is required");
  }
  return modelConfig;
}

it("refuses a summary when other requests of the pool hold the credits it needs", async () => {
  // U72o8f8E: compaction held nothing, so a parallel request of the same
  // pool could spend the credits the summary was admitted on.
  const { ctx, logger } = holdTestContext();
  const infoSpy = spyOn(logger, "info");
  reserveHold.mockImplementation(async () =>
    success({
      holdId: null,
      granted: 0,
      available: 0.2,
      spendable: 50,
      reserved: 49.8,
      activeHolderCount: 2,
    }),
  );
  const modelConfig = kimiRoute();
  const providerModel = new MockLanguageModelV4({
    doStream: async (): Promise<LanguageModelV4StreamResult> =>
      expect.unreachable("a refused summary must not be dispatched"),
  });

  const result = await runCompactingLLM({
    compactingMessages: [{ role: "user", content: "Summarize this thread." }],
    providerModel,
    modelConfig,
    remainingCredits: 50,
    model: modelConfig.id,
    compactingMessageId: crypto.randomUUID(),
    threadId: crypto.randomUUID(),
    isIncognito: true,
    messagesToCompact: [],
    user: {
      isPublic: true,
      leadId: crypto.randomUUID(),
      roles: [UserPermissionRole.PUBLIC],
    },
    abortSignal: new AbortController().signal,
    ctx,
    logger,
  });

  expect(result).toEqual({ status: "input-unaffordable" });
  expect(providerModel.doStreamCalls).toHaveLength(0);
  expect(infoSpy).toHaveBeenCalledWith(
    OperationalOutcome.COMPACTING_INPUT_UNAFFORDABLE,
    expect.objectContaining({
      poolRefusal: expect.objectContaining({
        poolAvailableCredits: 0.2,
        poolReservedCredits: 49.8,
      }),
    }),
  );
});

it("caps a summary's output at a partial hold and frees the hold when it fails", async () => {
  const { ctx, logger } = holdTestContext();
  const modelConfig = kimiRoute();
  let desired = 0;
  let minimum = 0;
  reserveHold.mockImplementation(async (params) => {
    desired = params.desired;
    minimum = params.minimum;
    return success({
      holdId: "partial-hold",
      granted: params.minimum,
      available: params.minimum,
      spendable: 50,
      reserved: 50 - params.minimum,
    });
  });
  const providerModel = new MockLanguageModelV4({
    doStream: async (): Promise<LanguageModelV4StreamResult> => ({
      stream: new ReadableStream<LanguageModelV4StreamPart>({
        start(controller): void {
          controller.enqueue({ type: "stream-start", warnings: [] });
          controller.enqueue({ type: "error", error: new Error("upstream") });
          controller.close();
        },
      }),
    }),
  });

  const result = await runCompactingLLM({
    compactingMessages: [{ role: "user", content: "Summarize this thread." }],
    providerModel,
    modelConfig,
    remainingCredits: 50,
    model: modelConfig.id,
    compactingMessageId: crypto.randomUUID(),
    threadId: crypto.randomUUID(),
    isIncognito: true,
    messagesToCompact: [],
    user: {
      isPublic: true,
      leadId: crypto.randomUUID(),
      roles: [UserPermissionRole.PUBLIC],
    },
    abortSignal: new AbortController().signal,
    ctx,
    logger,
  });

  expect(result.status).toBe("stream-error");
  expect(minimum).toBeLessThan(desired);
  const maxOutputTokens = providerModel.doStreamCalls[0]?.maxOutputTokens;
  expect(maxOutputTokens).toBeDefined();
  // Kimi K3 is a reasoning summarizer: the minimum grant buys ~8192 tokens.
  expect(maxOutputTokens).toBeLessThan(8192 * 1.01);
  expect(maxOutputTokens).toBeGreaterThanOrEqual(8192);
  expect(releaseHolds).toHaveBeenCalledWith(["partial-hold"], logger);
});
