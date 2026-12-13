import { expect, it, mock, spyOn } from "bun:test";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import { createEndpointLogger } from "next-vibe/logger/server";

import { recordFetchUrlTurnTiming } from "../../../fetch-url-content/turn-timing-evidence";
import { recordMediaToolTiming } from "../../../shared/media-tool-timing";
import { ChatModelId } from "../../models";
import { TurnTiming } from "./turn-timing";

const logger = createEndpointLogger(false, defaultLocale);

type Completion = {
  outputTokens: number;
  firstOutputMs: number;
  longestOutputGapMs: number;
};

function logProviderStep(
  providerMs: number,
  completion: Completion,
): { warn: ReturnType<typeof mock>; info: ReturnType<typeof mock> } {
  let now = 0;
  const clock = spyOn(performance, "now").mockImplementation(() => now);
  try {
    const timing = new TurnTiming(now);
    timing.startStep(0);
    now = providerMs;
    timing.sdkStepEnded(
      0,
      providerMs,
      providerMs,
      {},
      {
        toolCalls: [],
        content: [],
        providerCompletion: {
          finishReason: "stop",
          reasoningTokens: 0,
          hasText: true,
          ...completion,
        },
      },
    );
    const warn = mock<typeof logger.warn>(() => undefined);
    const info = mock<typeof logger.info>(() => undefined);
    timing.log(
      { ...logger, warn, info },
      ChatModelId.KIMI_K3_1_PRO_UNCENSORED,
      "nano-gpt",
      "run-fixture",
    );
    return { warn, info };
  } finally {
    clock.mockRestore();
  }
}

it("counts a long answer written at a steady model rate instead of warning", () => {
  // Prod 2026-12-06 (w15dH4): Kimi wrote 2,657 tokens in 97 s, first output
  // after 2.6 s, longest gap 2.1 s.
  const { warn, info } = logProviderStep(97_066, {
    outputTokens: 2_657,
    firstOutputMs: 2_611,
    longestOutputGapMs: 2_086,
  });
  expect(warn).not.toHaveBeenCalled();
  expect(info).toHaveBeenCalledWith(
    OperationalOutcome.AI_STEADY_LONG_GENERATION,
    expect.objectContaining({
      runId: "run-fixture",
      steadyGenerations: [
        expect.objectContaining({
          phase: "provider-stream",
          stepIndex: 0,
          outputTokens: 2_657,
          outputTokensPerSecond: 28.1,
        }),
      ],
    }),
  );
});

it.each([
  [
    "a slow first output",
    { outputTokens: 2_657, firstOutputMs: 30_000, longestOutputGapMs: 2_000 },
    "provider-first-output",
    30_000,
  ],
  [
    "a stall inside the stream",
    { outputTokens: 2_657, firstOutputMs: 2_000, longestOutputGapMs: 25_000 },
    "provider-output-gap",
    25_000,
  ],
  [
    "a trickle below the steady rate",
    { outputTokens: 400, firstOutputMs: 2_000, longestOutputGapMs: 3_000 },
    "provider-stream",
    97_066,
  ],
] satisfies [string, Completion, string, number][])(
  "counts %s as an upstream wait and names that part",
  (_case, completion, slowPhase, slowPhaseMs) => {
    const { warn, info } = logProviderStep(97_066, completion);
    // All of it was measured inside the provider call: nothing of ours was slow.
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/^\[AI Stream\] Slow upstream wait: /),
      expect.objectContaining({
        slowPhase,
        upstreamMs: slowPhaseMs,
        slowTurnTiming: expect.objectContaining({ slowPhaseMs }),
      }),
    );
    expect(info).not.toHaveBeenCalledWith(
      OperationalOutcome.AI_STEADY_LONG_GENERATION,
      expect.anything(),
    );
  },
);

it("counts a steady compaction summary and a stalled one as an upstream wait", () => {
  const run = (
    firstSummaryMs: number,
  ): {
    warn: ReturnType<typeof mock>;
    info: ReturnType<typeof mock>;
  } => {
    let now = 0;
    const clock = spyOn(performance, "now").mockImplementation(() => now);
    try {
      const timing = new TurnTiming(now);
      const stop = timing.phase("compaction");
      // Prod 2026-12-06 (r1VohP): a 3,974-token Sonnet summary in 26 s.
      timing.recordCompactionProvider({
        apiProvider: "openrouter",
        providerModel: "anthropic/claude-sonnet-5.5",
        estimatedInputTokens: 38_926,
        inputMessageCount: 39,
        requestedReasoningEffort: null,
        elapsedMs: 26_717,
        sdkProviderMs: 26_262,
        firstReasoningMs: firstSummaryMs,
        firstSummaryMs,
        outputTokens: 3_974,
        reasoningTokens: 937,
        summaryChars: 7_819,
        finishReason: "stop",
      });
      now = 26_819;
      stop();
      const warn = mock<typeof logger.warn>(() => undefined);
      const info = mock<typeof logger.info>(() => undefined);
      timing.log(
        { ...logger, warn, info },
        ChatModelId.CLAUDE_SONNET_5_5,
        "openrouter",
        undefined,
      );
      return { warn, info };
    } finally {
      clock.mockRestore();
    }
  };
  const steady = run(6_255);
  expect(steady.warn).not.toHaveBeenCalled();
  expect(steady.info).toHaveBeenCalledWith(
    OperationalOutcome.AI_STEADY_LONG_GENERATION,
    expect.objectContaining({
      steadyGenerations: [expect.objectContaining({ phase: "compaction" })],
    }),
  );
  // Prod 2026-12-10 (r1VohP): 182k input tokens, first summary token after
  // 125 s; 0.5 s of the phase was outside the provider call.
  const stalled = run(24_000);
  expect(stalled.warn).toHaveBeenCalledWith(
    // Names the vendor, never the timing object (prod b2faa373).
    "[AI Stream] Slow upstream wait: openrouter",
    expect.objectContaining({
      vendor: "openrouter",
      slowPhase: "compaction",
      upstreamMs: 26_262,
      slowTurnTiming: expect.objectContaining({
        compactionProvider: expect.objectContaining({ firstSummaryMs: 24_000 }),
      }),
    }),
  );
});

it("counts a system prompt build that waited on the embedding API, with its stages", () => {
  // Prod 2026-12-04..12-07 (mtBg6t): the system prompt phase took 35 s and the
  // row named no stage.
  let now = 0;
  const clock = spyOn(performance, "now").mockImplementation(() => now);
  try {
    const timing = new TurnTiming(now);
    // Outside the phase: a mid-loop prompt refresh is not this phase's work.
    timing.recordSystemPromptStage("cortex:vector-search", 90_000);
    const end = timing.phase("systemPrompt");
    timing.recordSystemPromptStage("agent-context", 12);
    timing.recordSystemPromptStage("cortex:message-embed-wait", 33_950);
    timing.recordSystemPromptStage("cortex:vector-search", 34_100);
    timing.recordSystemPromptStage("cortex:memory-context", 40);
    timing.recordSystemPromptStage("fragments", 34_900);
    now = 35_007;
    end();
    const warn = mock<typeof logger.warn>(() => undefined);
    const info = mock<typeof logger.info>(() => undefined);
    timing.log(
      { ...logger, warn, info },
      ChatModelId.GLM_5_3_UNCENSORED,
      "openuncensored",
      "run-fixture",
    );
    // Prod 2026-12-08 (mtBg6t): 24.5 of 24.6 s were the OpenRouter embedding
    // call; our own prompt reads took milliseconds.
    expect(warn).toHaveBeenCalledWith(
      "[AI Stream] Slow upstream wait: openrouter",
      {
        vendor: "openrouter",
        model: ChatModelId.GLM_5_3_UNCENSORED,
        provider: "openuncensored",
        slowPhase: "systemPrompt",
        slowCause: "message-embed-wait",
        upstreamMs: 33_950,
        slowTurnTiming: expect.objectContaining({
          slowPhaseMs: 35_007,
          systemPromptStages: {
            fragments: 34_900,
            "cortex:vector-search": 34_100,
            "cortex:message-embed-wait": 33_950,
            "cortex:memory-context": 40,
            "agent-context": 12,
          },
        }),
      },
    );
    // Longest stage first.
    expect(JSON.stringify(warn.mock.calls.at(-1))).toMatch(
      /"fragments":34900,"cortex:vector-search":34100,"cortex:message-embed-wait":33950/,
    );
  } finally {
    clock.mockRestore();
  }
});

it.each([undefined, "eden-ai-tts"])("attributes endLoop speech inside a slow step finalization (%s)", (vendor) => {
  let now = 0;
  const clock = spyOn(performance, "now").mockImplementation(() => now);
  try {
    const timing = new TurnTiming(now);
    timing.startStep(0);
    now = 5_800;
    timing.sdkStepEnded(0, 5_800, 5_800, {}, { toolCalls: [], content: [] });
    const finish = timing.finishStep();
    now += 80;
    const speechDone = timing.finishStepSpeech();
    now += 23_300;
    const attempts = vendor ? [{
      provider: vendor,
      model: "nova",
      elapsedMs: 22_100,
      requestId: "fixture-speech-receipt",
    }] : undefined;
    speechDone(attempts);
    finish();
    const warn = mock<typeof logger.warn>(() => undefined);
    timing.log(
      { ...logger, warn },
      ChatModelId.KIMI_K3_1_PRO_UNCENSORED,
      "nano-gpt",
      "run-fixture",
    );
    expect(warn).toHaveBeenCalledWith(
      vendor ? `[AI Stream] Slow upstream wait: ${vendor}` : "[AI Stream] Slow turn phase",
      expect.objectContaining({
        slowPhase: "step-finalization-speech",
        ...(vendor && {
          upstreamMs: 22_100,
          slowTurnTiming: expect.objectContaining({ speechAttempts: attempts }),
        }),
      }),
    );
    expect(JSON.stringify(timing.snapshot())).not.toContain("fixture-speech-receipt");
  } finally {
    clock.mockRestore();
  }
});

it("counts a step preparation that waited on the embedding API", () => {
  // Prod 2026-12-10 (nVhlry): step preparation took 21.7 s, all of it the
  // cortex refresh waiting on a 24 s OpenRouter embedding call.
  let now = 0;
  const clock = spyOn(performance, "now").mockImplementation(() => now);
  try {
    const timing = new TurnTiming(now);
    timing.startStep(0);
    now = 1_000;
    timing.sdkStepEnded(
      0,
      1_000,
      1_000,
      {},
      { toolCalls: [], content: [] },
    );
    const prepared = timing.stepPreparation(1, "prepareMs");
    const refreshed = timing.stepPreparationPhase(1, "cortexRefresh");
    // Another step's refresh is not this preparation's wait.
    timing.recordStepPreparationStage(0, "cortex:message-embed-wait", 90_000);
    timing.recordStepPreparationStage(1, "cortex:memory-context", 40);
    timing.recordStepPreparationStage(1, "cortex:message-embed-wait", 21_600);
    now = 22_659;
    refreshed?.();
    prepared?.();
    timing.startStep(1);
    const warn = mock<typeof logger.warn>(() => undefined);
    const info = mock<typeof logger.info>(() => undefined);
    timing.log(
      { ...logger, warn, info },
      ChatModelId.GLM_5_3_UNCENSORED,
      "openuncensored",
      "run-fixture",
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/^\[AI Stream\] Slow upstream wait: /),
      expect.objectContaining({
        slowPhase: "step-preparation",
        slowCause: "message-embed-wait",
        upstreamMs: 21_600,
      }),
    );
  } finally {
    clock.mockRestore();
  }
});

it("names the slowest attachment bridge call of a slow bridge phase", () => {
  // Prod 2026-12-10 (kz4O5L): the attachment bridge took 47 s with no call,
  // model or outcome named.
  let now = 0;
  const clock = spyOn(performance, "now").mockImplementation(() => now);
  try {
    const timing = new TurnTiming(now);
    const end = timing.phase("attachmentBridge");
    timing.recordAttachmentBridgeCall({
      source: "attachment",
      modality: "image",
      bridgeModel: "image-model",
      elapsedMs: 3_000,
      outcome: "described",
    });
    timing.recordAttachmentBridgeCall({
      source: "attachment",
      modality: "video",
      bridgeModel: "video-model",
      elapsedMs: 47_000,
      outcome: "failed",
      failReason: "refused",
    });
    now = 47_241;
    end();
    const warn = mock<typeof logger.warn>(() => undefined);
    timing.log(
      { ...logger, warn, info: mock<typeof logger.info>(() => undefined) },
      ChatModelId.GLM_5_3_UNCENSORED,
      "openuncensored",
      "run-fixture",
    );
    expect(warn).toHaveBeenCalledWith(
      "[AI Stream] Slow turn phase",
      expect.objectContaining({
        slowPhase: "attachmentBridge",
        slowCause: "video",
        slowTurnTiming: expect.objectContaining({
          attachmentBridgeCalls: [
            expect.objectContaining({ modality: "video", elapsedMs: 47_000 }),
            expect.objectContaining({ modality: "image", elapsedMs: 3_000 }),
          ],
        }),
      }),
    );
  } finally {
    clock.mockRestore();
  }
});

it("rates a dropped stream without usage by its streamed chars", () => {
  // Prod 2026-12-11 08:59 (w15dH4): Uncensored LM wrote 10,166 chars in
  // 108 s, then the upstream closed the body (finish "error", no usage). The
  // drop has its own rows; the writing rate was normal, not a slow stream.
  let now = 0;
  const clock = spyOn(performance, "now").mockImplementation(() => now);
  try {
    const timing = new TurnTiming(now);
    timing.startStep(0);
    timing.recordOutputChars("text", 10_166);
    now = 121_059;
    timing.sdkStepEnded(
      0,
      121_059,
      121_059,
      {},
      {
        toolCalls: [],
        content: [],
        providerCompletion: {
          finishReason: "error",
          reasoningTokens: 0,
          hasText: true,
          firstOutputMs: 12_771,
          longestOutputGapMs: 1_206,
        },
      },
    );
    const warn = mock<typeof logger.warn>(() => undefined);
    timing.log(
      { ...logger, warn },
      ChatModelId.KIMI_K3_1_PRO_UNCENSORED,
      "uncensored-ai",
      "run-fixture",
    );
    expect(warn).not.toHaveBeenCalled();
  } finally {
    clock.mockRestore();
  }
});

it("keeps warning when our own share of a system prompt build is slow", () => {
  let now = 0;
  const clock = spyOn(performance, "now").mockImplementation(() => now);
  try {
    const timing = new TurnTiming(now);
    const end = timing.phase("systemPrompt");
    timing.recordSystemPromptStage("cortex:message-embed-wait", 10_000);
    timing.recordSystemPromptStage("fragments", 34_900);
    now = 35_007;
    end();
    const warn = mock<typeof logger.warn>(() => undefined);
    const info = mock<typeof logger.info>(() => undefined);
    timing.log(
      { ...logger, warn, info },
      ChatModelId.GLM_5_3_UNCENSORED,
      "openuncensored",
      "run-fixture",
    );
    // 25 s of the build were ours, not the embedding API's.
    expect(warn).toHaveBeenCalledWith(
      "[AI Stream] Slow turn phase",
      expect.objectContaining({ slowPhase: "systemPrompt", slowCause: undefined }),
    );
    expect(warn).not.toHaveBeenCalledWith(
      expect.stringMatching(/^\[AI Stream\] Slow upstream wait: /),
      expect.anything(),
    );
  } finally {
    clock.mockRestore();
  }
});

it("counts a slow provider first byte, and an own slow phase in the same turn still warns", () => {
  // Prod 2026-12-11 13:44 (K9_Tmd): OpenUncensored GLM 5.3 answered the first
  // byte after 71 s; every phase of ours took under 200 ms.
  const run = (finalizationMs: number): {
    warn: ReturnType<typeof mock>;
    info: ReturnType<typeof mock>;
  } => {
    let now = 0;
    const clock = spyOn(performance, "now").mockImplementation(() => now);
    try {
      const timing = new TurnTiming(now);
      timing.startStep(0);
      now = 520;
      const attempt = timing.startAttempt();
      now = 71_493;
      attempt?.headers(200);
      attempt?.observeRead(64, now, "chunk");
      now = 94_999;
      attempt?.observeRead(0, now, "eof");
      attempt?.end("eof");
      timing.sdkStepEnded(0, 94_485, 94_485, {}, {
        toolCalls: [],
        content: [],
        providerCompletion: {
          finishReason: "stop",
          outputTokens: 1_841,
          reasoningTokens: 1_810,
          hasText: true,
          firstOutputMs: 70_978,
          longestOutputGapMs: 958,
        },
      });
      const finish = timing.finishStep();
      now += finalizationMs;
      finish();
      const warn = mock<typeof logger.warn>(() => undefined);
      const info = mock<typeof logger.info>(() => undefined);
      timing.log(
        { ...logger, warn, info },
        ChatModelId.GLM_5_3_UNCENSORED,
        "openuncensored",
        "run-fixture",
      );
      return { warn, info };
    } finally {
      clock.mockRestore();
    }
  };
  const upstream = run(5);
  expect(upstream.warn).toHaveBeenCalledWith(
    expect.stringMatching(/^\[AI Stream\] Slow upstream wait: /),
    expect.objectContaining({
      provider: "openuncensored",
      slowPhase: "provider-first-byte",
      upstreamMs: 70_973,
      slowTurnTiming: expect.objectContaining({ slowPhaseMs: 70_973 }),
    }),
  );
  const own = run(25_000);
  expect(own.warn).toHaveBeenCalledWith(
    "[AI Stream] Slow turn phase",
    expect.objectContaining({ slowPhase: "step-finalization" }),
  );
  expect(own.warn).toHaveBeenCalledWith(
    "[AI Stream] Slow upstream wait: openuncensored",
    expect.objectContaining({ slowPhase: "provider-first-byte" }),
  );
});

it("counts a bridge phase spent in the bridge model's request", () => {
  // Prod 2026-12-11 07:23 (jU6Xpk): GLM 5.3 Flash described a video in 25.9 s.
  const run = (providerMs: number | undefined): {
    warn: ReturnType<typeof mock>;
    info: ReturnType<typeof mock>;
  } => {
    let now = 0;
    const clock = spyOn(performance, "now").mockImplementation(() => now);
    try {
      const timing = new TurnTiming(now);
      const end = timing.phase("attachmentBridge");
      timing.recordAttachmentBridgeCall({
        source: "attachment",
        modality: "video",
        bridgeModel: "video-model",
        elapsedMs: 25_901,
        providerMs,
        providerMsByVendor: providerMs ? { "nano-gpt": providerMs } : undefined,
        providerReceipts: providerMs ? [{
          provider: "nano-gpt",
          model: "video-model",
          elapsedMs: providerMs,
          requestId: "fixture-attachment-receipt",
        }] : undefined,
        outcome: "described",
      });
      now = 25_911;
      end();
      const warn = mock<typeof logger.warn>(() => undefined);
      const info = mock<typeof logger.info>(() => undefined);
      timing.log(
        { ...logger, warn, info },
        ChatModelId.GLM_5_3_UNCENSORED,
        "openuncensored",
        "run-fixture",
      );
      return { warn, info };
    } finally {
      clock.mockRestore();
    }
  };
  const measured = run(25_640);
  expect(measured.warn).toHaveBeenCalledWith(
    "[AI Stream] Slow upstream wait: nano-gpt",
    expect.objectContaining({
      slowPhase: "attachmentBridge",
      slowCause: "video",
      upstreamMs: 25_640,
      slowTurnTiming: expect.objectContaining({
        attachmentBridgeCalls: [expect.objectContaining({
          providerReceipts: [expect.objectContaining({ requestId: "fixture-attachment-receipt" })],
        })],
      }),
    }),
  );
  // Without a measured model call the phase stays our warning.
  expect(run(undefined).warn).toHaveBeenCalledWith(
    "[AI Stream] Slow turn phase",
    expect.objectContaining({ slowPhase: "attachmentBridge" }),
  );
});

it("counts a fetch-url call spent at the scraping supplier", () => {
  // Prod 2026-12-11 08:32 (ppUNMV): 20.6 s tool, 19.7 s of it the supplier's
  // browser lane after its request lane failed; 108 ms of our own work.
  const run = (
    ownMs: number,
    directLaneMs?: number,
  ): {
    warn: ReturnType<typeof mock>;
    info: ReturnType<typeof mock>;
  } => {
    const timing = new TurnTiming(performance.now());
    timing.startStep(0);
    recordFetchUrlTurnTiming("slow", {
      winningLane: "browser",
      laneMemory: "none",
      fetchMs: 19_845,
      ownMs,
      waitBeforeWinningLaneMs: 1,
      supplierMs: 17_094,
      supplierTransitMs: 2_642,
      supplierReceipt: { mode: "browser", requestId: "fixture-scrappey-receipt" },
      alternateSupplierReceipt: { mode: "request", sessionId: "fixture-alternate-session" },
      directLaneMs,
      otherLane: { mode: "request", outcome: "failed" },
    });
    timing.sdkStepEnded(0, 23_497, 2_892, { slow: 20_597 }, {
      toolCalls: [
        {
          toolCallId: "slow",
          toolName: "execute-tool",
          input: { toolName: "fetch-url", input: { url: "private URL" } },
        },
      ],
      content: [
        {
          type: "tool-result",
          toolCallId: "slow",
          toolName: "execute-tool",
          input: {},
          output: {
            result: { statusCode: 200, timeElapsed: 17_094, content: "page" },
          },
        },
      ],
    });
    const warn = mock<typeof logger.warn>(() => undefined);
    const info = mock<typeof logger.info>(() => undefined);
    timing.log(
      { ...logger, warn, info },
      ChatModelId.GLM_5_3_UNCENSORED,
      "openuncensored",
      undefined,
    );
    expect(JSON.stringify(timing.snapshot())).not.toContain("fixture-scrappey-receipt");
    expect(JSON.stringify(timing.snapshot())).not.toContain("fixture-alternate-session");
    return { warn, info };
  };
  const supplier = run(108);
  expect(supplier.warn).toHaveBeenCalledWith(
    "[AI Stream] Slow upstream wait: scrappey",
    expect.objectContaining({
      slowPhase: "tool-execution",
      slowCause: "fetch-url",
      upstreamMs: 19_737,
      slowTurnTiming: expect.objectContaining({
        fetchSupplierReceipt: { mode: "browser", requestId: "fixture-scrappey-receipt" },
        fetchAlternateSupplierReceipt: { mode: "request", sessionId: "fixture-alternate-session" },
      }),
    }),
  );
  // Our own HTML conversion taking most of the fetch stays a warning.
  expect(run(19_500).warn).toHaveBeenCalledWith(
    "[AI Stream] Slow turn phase",
    expect.objectContaining({
      slowPhase: "tool-execution",
      slowCause: "fetch-url",
    }),
  );
  expect(run(108, 19_500).warn).not.toHaveBeenCalledWith(
    "[AI Stream] Slow upstream wait: scrappey",
    expect.anything(),
  );
});

it("keeps a slow image tool warning on the supplier's measured generation", () => {
  const timing = new TurnTiming(performance.now());
  timing.startStep(0);
  recordMediaToolTiming("slow-image", {
    tool: "generate_image",
    referenceMs: 200,
    deliveryMs: 1_000,
    attempts: [{
      provider: "openrouter",
      model: "bytedance-seed/seedream-5-5",
      elapsedMs: 18_919,
      requestId: "fixture-seedream-receipt",
    }],
  });
  timing.sdkStepEnded(0, 25_000, 4_633, { "slow-image": 20_367 }, {
    toolCalls: [{ toolCallId: "slow-image", toolName: "generate_image", input: {} }],
    content: [],
  });
  const warn = mock<typeof logger.warn>(() => undefined);
  timing.log({ ...logger, warn }, ChatModelId.GLM_5_3_UNCENSORED, "openuncensored", undefined);
  expect(warn).toHaveBeenCalledWith(
    "[AI Stream] Slow upstream wait: openrouter",
    expect.objectContaining({
      slowPhase: "tool-execution",
      upstreamMs: 18_919,
      slowTurnTiming: expect.objectContaining({
        mediaTool: expect.objectContaining({ tool: "generate_image" }),
      }),
    }),
  );
  expect(warn).not.toHaveBeenCalledWith("[AI Stream] Slow turn phase", expect.anything());
  expect(JSON.stringify(timing.snapshot())).not.toContain("fixture-seedream-receipt");
});

it("leaves a nested AI run's length to its own turn timing", () => {
  // Prod 2026-12-11 16:24 (6132f843): a 154 s ai-run tool reported as this
  // turn's slow tool execution; the inner run logs its own slow phases.
  const run = (toolName: string): ReturnType<typeof mock> => {
    const timing = new TurnTiming(performance.now());
    timing.startStep(0);
    timing.sdkStepEnded(0, 156_000, 1_500, { nested: 154_000 }, {
      toolCalls: [{ toolCallId: "nested", toolName, input: {} }],
      content: [
        {
          type: "tool-result",
          toolCallId: "nested",
          toolName,
          input: {},
          output: { result: { text: "done" } },
        },
      ],
    });
    const warn = mock<typeof logger.warn>(() => undefined);
    timing.log(
      { ...logger, warn, info: mock<typeof logger.info>(() => undefined) },
      ChatModelId.GLM_5_3_UNCENSORED,
      "openuncensored",
      undefined,
    );
    return warn;
  };
  expect(run("ai-run")).not.toHaveBeenCalled();
  // Any other tool that long is still our slow tool execution.
  expect(run("cortex-search")).toHaveBeenCalledWith(
    "[AI Stream] Slow turn phase",
    expect.objectContaining({ slowPhase: "tool-execution" }),
  );
});

it("attributes slow audio description to the provider that actually described it", () => {
  const timing = new TurnTiming(performance.now());
  timing.startStep(0);
  const attempts = [
    { provider: "venice-ai", model: "fixture-primary", elapsedMs: 4_000 },
    {
      provider: "nano-gpt",
      model: "fixture-fallback",
      elapsedMs: 38_000,
      requestId: "fixture-audio-receipt",
    },
  ];
  recordMediaToolTiming("audio-call", {
    tool: "describe_audio",
    resolveMs: 1_000,
    downloadMs: 500,
    attempts,
  });
  timing.sdkStepEnded(0, 47_000, 2_000, { "audio-call": 45_000 }, {
    toolCalls: [{ toolCallId: "audio-call", toolName: "describe_audio", input: {} }],
    content: [],
  });
  const warn = mock<typeof logger.warn>(() => undefined);
  timing.log(
    { ...logger, warn, info: mock<typeof logger.info>(() => undefined) },
    ChatModelId.GLM_5_3_UNCENSORED,
    "openuncensored",
    undefined,
  );
  expect(warn).toHaveBeenCalledWith(
    "[AI Stream] Slow upstream wait: nano-gpt",
    expect.objectContaining({
      slowPhase: "tool-execution",
      slowCause: "describe_audio",
      upstreamMs: 38_000,
      slowTurnTiming: expect.objectContaining({
        mediaTool: expect.objectContaining({ attempts }),
      }),
    }),
  );
  expect(warn).not.toHaveBeenCalledWith(
    "[AI Stream] Slow turn phase",
    expect.anything(),
  );
  expect(JSON.stringify(timing.snapshot())).not.toContain("fixture-audio-receipt");
});

it("attributes slow video generation to the video provider with job timing", () => {
  const timing = new TurnTiming(performance.now());
  timing.startStep(0);
  const attempts = [
    {
      provider: "aimlapi",
      model: "google/veo-3.1-t2v-fast",
      elapsedMs: 52_000,
      requestId: "fixture-video-receipt",
      jobTiming: {
        submitMs: 420,
        pollDelayMs: 50_000,
        pollRequestMs: 1_580,
        pollCount: 5,
        failedPollCount: 0,
        initialEtaSeconds: null,
        providerGenerationTime: null,
      },
    },
  ];
  recordMediaToolTiming("video-call", {
    tool: "generate_video",
    referenceMs: 100,
    deliveryMs: 2_400,
    downloadMs: 1_800,
    storageMs: 600,
    attempts,
  });
  timing.sdkStepEnded(
    0,
    60_000,
    5_500,
    { "video-call": 54_500 },
    {
      toolCalls: [
        {
          toolCallId: "video-call",
          toolName: "execute-tool",
          input: { toolName: "generate_video", input: { prompt: "fixture" } },
        },
      ],
      content: [],
    },
  );
  const warn = mock<typeof logger.warn>(() => undefined);
  timing.log(
    { ...logger, warn, info: mock<typeof logger.info>(() => undefined) },
    ChatModelId.GLM_5_3_UNCENSORED,
    "nano-gpt",
    undefined,
  );
  expect(warn).toHaveBeenCalledWith(
    "[AI Stream] Slow upstream wait: aimlapi",
    expect.objectContaining({
      slowPhase: "tool-execution",
      slowCause: "generate_video",
      upstreamMs: 52_000,
      slowTurnTiming: expect.objectContaining({
        mediaTool: expect.objectContaining({
          tool: "generate_video",
          downloadMs: 1_800,
          storageMs: 600,
          attempts,
        }),
      }),
    }),
  );
  expect(warn).not.toHaveBeenCalledWith(
    "[AI Stream] Slow turn phase",
    expect.anything(),
  );
  expect(JSON.stringify(timing.snapshot())).not.toContain("fixture-video-receipt");
});
