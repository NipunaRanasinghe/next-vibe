import "server-only";

import { createHash } from "node:crypto";

import type { StepResult, ToolSet } from "ai";
import { errorResponseSchema } from "next-vibe/core/route/error-response.schema";
import { WidgetDataSchema } from "next-vibe/core/utils/json";
import { EXECUTE_TOOL_ALIAS } from "next-vibe/execute-tool/constants";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import type { EndpointLogger } from "next-vibe/logger/types";
import { loggedToolName } from "next-vibe/platforms/ai/tool-arguments";
import { z } from "zod";

import {
  FETCH_URL_ALIAS,
  FETCH_URL_SHORT_ALIAS,
} from "../../../fetch-url-content/constants";
import {
  type FetchUrlSupplierReceipt,
  takeFetchUrlTurnTiming,
} from "../../../fetch-url-content/turn-timing-evidence";
import { ApiProvider } from "../../../models/models";
import {
  type MediaProviderAttempt,
  type MediaToolTiming,
  takeMediaToolTiming,
} from "../../../shared/media-tool-timing";
import { ChatModelId } from "../../models";
import type {
  ProviderResponseTiming,
  WireOutputKind,
  WirePreludeKind,
} from "../../providers/shared/stream-transport";
import { AI_RUN_ALIAS } from "../../run/constants";
import { modelDispatchControls } from "../loop/execute-tool-args";
import type { TurnTimingMetadata } from "./turn-timing-schema";

type Phase = keyof TurnTimingMetadata["phases"];
type Step = TurnTimingMetadata["steps"][number];
type Attempt = Step["attempts"][number];
type PreparationPhase = keyof NonNullable<Step["preparationBreakdown"]>;
type StreamOutputChars = {
  text: number;
  reasoning: number;
  toolInput: number;
};
type WireOutputTiming = {
  first: { receivedAtMs: number; kind: WireOutputKind };
  lastOutputAtMs: number;
  lastKind: WireOutputKind;
  events: number;
  toolInputEvents: number;
  longestGap?: {
    startingAtMs: number;
    ms: number;
    previousKind: WireOutputKind;
    nextKind: WireOutputKind;
    bodyReads: number;
    bodyBytes: number;
    comments: number;
    controlFrames: number;
  };
};

const MAX_TIMED_STEPS = 64;
const MAX_TIMED_ATTEMPTS = 8;
const MAX_TIMED_TOOL_CALLS = 32;
const SLOW_PHASE_MS = 20_000;
const SLOW_GENERATION_MS = 60_000;
/**
 * Output rate (tokens per second after the first output) at or above which a
 * long provider call is the model writing a long answer, not a stall. Prod
 * 2026-12-06: every "slow" provider-stream and compaction sample streamed at
 * 27-200 tok/s with sub-3 s first output and sub-3 s gaps (Kimi 2,657 tokens
 * in 97 s, Sonnet 37,106 tokens in 192 s, a 3,974-token summary in 26 s).
 */
const STEADY_OUTPUT_TOKENS_PER_SECOND = 10;
/** Streamed chars per output token, for a dropped stream without usage. */
const CHARS_PER_OUTPUT_TOKEN = 4;

/** Stage name the cortex prompt build reports for the embedding wait. */
const MESSAGE_EMBED_WAIT_STAGE = "cortex:message-embed-wait";

export type AttachmentBridgeCall = {
  /** "attachment" = a user upload, "tool-media" = a generated media result. */
  source: "attachment" | "tool-media";
  modality: string;
  /** Bridge model resolved for the modality (a fallback may have answered). */
  bridgeModel: string | null;
  /** Model that actually succeeded when a fallback replaced `bridgeModel`. */
  servingModel?: string;
  elapsedMs: number;
  /**
   * Time inside the bridge models' requests (every attempt, fallbacks
   * included), measured around each provider call. Undefined when the bridge
   * made no measured model call.
   */
  providerMs?: number;
  providerMsByVendor?: Record<string, number>;
  providerReceipts?: readonly MediaProviderAttempt[];
  outcome: "described" | "failed" | "cancelled" | "unchanged";
  failReason?: string;
};

type SlowCandidate = {
  phase: string;
  ms: number;
  stepIndex: number | undefined;
  attemptIndex: number | undefined;
  thresholdMs: number;
  /** Part of the phase spent waiting on an upstream service. */
  upstreamMs: number | undefined;
  vendor?: string;
};

type SteadyGeneration = {
  phase: "provider-stream" | "compaction" | "step-compaction";
  stepIndex?: number;
  providerMs: number;
  outputTokens: number;
  firstOutputMs: number;
  longestOutputGapMs?: number;
  outputTokensPerSecond: number;
};

/**
 * The provider answered fast, never paused for a slow-phase interval and kept
 * writing at a normal model rate: the duration is the answer's length.
 */
function steadyOutput(sample: {
  providerMs: number | undefined;
  outputTokens: number | undefined;
  firstOutputMs: number | undefined;
  longestOutputGapMs?: number;
  finishReason: string | undefined;
  firstOutputThresholdMs: number;
}): Omit<SteadyGeneration, "phase" | "stepIndex"> | undefined {
  const {
    providerMs,
    outputTokens,
    firstOutputMs,
    longestOutputGapMs,
    finishReason,
  } = sample;
  if (
    providerMs === undefined ||
    outputTokens === undefined ||
    firstOutputMs === undefined ||
    (finishReason !== "stop" &&
      finishReason !== "tool-calls" &&
      finishReason !== "length") ||
    firstOutputMs > sample.firstOutputThresholdMs ||
    (longestOutputGapMs ?? 0) >= SLOW_PHASE_MS
  ) {
    return undefined;
  }
  const writingMs = providerMs - firstOutputMs;
  if (writingMs <= 0) {
    return undefined;
  }
  const outputTokensPerSecond =
    Math.round((outputTokens / writingMs) * 10_000) / 10;
  return outputTokensPerSecond >= STEADY_OUTPUT_TOKENS_PER_SECOND
    ? {
        providerMs,
        outputTokens,
        firstOutputMs,
        longestOutputGapMs,
        outputTokensPerSecond,
      }
    : undefined;
}

function steadyCompaction(
  sample: CompactionProviderTiming | undefined,
  phaseMs: number | undefined,
): Omit<SteadyGeneration, "phase" | "stepIndex"> | undefined {
  if (
    !sample ||
    phaseMs === undefined ||
    sample.sdkProviderMs === undefined ||
    // Time outside the provider call must not hide in the compaction phase.
    phaseMs - sample.sdkProviderMs >= SLOW_PHASE_MS
  ) {
    return undefined;
  }
  const firstOutputs = [sample.firstReasoningMs, sample.firstSummaryMs].filter(
    (ms): ms is number => ms !== undefined,
  );
  return steadyOutput({
    providerMs: sample.sdkProviderMs,
    outputTokens: sample.outputTokens,
    firstOutputMs: firstOutputs.length ? Math.min(...firstOutputs) : undefined,
    finishReason: sample.finishReason,
    firstOutputThresholdMs: SLOW_PHASE_MS,
  });
}
const fetchUrlTiming = z
  .object({
    statusCode: z.literal(200),
    timeElapsed: z.number().nonnegative(),
    content: z.string(),
  })
  .transform(({ timeElapsed, content }) => ({
    successfulAttemptMs: timeElapsed,
    returnedContentChars: content.length,
  }));
const wrappedFetchUrlTiming = z.object({ result: fetchUrlTiming });

// P99 of persisted provider attempts and steps for the 24h ending 2026-12-05
// 04:39 UTC. Keep the existing minimum until the baseline exceeds it.
const OPENUNCENSORED_TIMING_P99 = new Map<
  ChatModelId,
  { firstByteMs: number; generationMs: number }
>([
  [
    ChatModelId.GLM_5_3_UNCENSORED,
    { firstByteMs: 6_955, generationMs: 453_078 },
  ],
  [
    ChatModelId.GLM_5_3_FLASH_UNCENSORED,
    { firstByteMs: 4_098, generationMs: 57_792 },
  ],
  [
    ChatModelId.QWEN_3_8_27B_UNCENSORED,
    { firstByteMs: 34_758, generationMs: 37_271 },
  ],
]);
export type CompactionProviderTiming = {
  /** Vendor that ran the compaction call (names the slow-wait row). */
  apiProvider: string;
  providerModel: string;
  estimatedInputTokens: number;
  inputMessageCount: number;
  requestedReasoningEffort: "high" | null;
  elapsedMs: number;
  preparationMs?: number;
  sdkProviderMs?: number;
  settlementMs?: number;
  persistenceMs?: number;
  releaseHoldMs?: number;
  providerRequestId?: string;
  firstReasoningMs?: number;
  firstSummaryMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  summaryChars: number;
  finishReason?: NonNullable<Step["providerCompletion"]>["finishReason"];
};

/** Delivery decision for one tool validation error, made at turn end. */
export type ToolValidationReport = (
  delivered: boolean,
  evidence: {
    laterProviderRequests: number;
    laterSuccessfulRequests: number;
    laterRequestsCarryingValidation: number;
    /** Later 2xx requests that carried THIS validation error to the model. */
    laterSuccessfulRequestsCarryingReceipt: number;
  },
) => void;

export class TurnTiming {
  private readonly phases: TurnTimingMetadata["phases"] = {};
  private readonly activePhases = new Map<Phase, number>();
  private readonly steps: Step[] = [];
  private readonly providerRequestIds = new WeakMap<Attempt, string>();
  private readonly providerResponseTiming = new WeakMap<
    Attempt,
    ProviderResponseTiming
  >();
  private readonly providerWireOutput = new WeakMap<
    Attempt,
    WireOutputTiming
  >();
  private readonly providerWirePrelude = new WeakMap<
    Attempt,
    {
      comments: number;
      controlFrames: number;
      firstEventAtMs: number;
      lastEventAtMs: number;
    }
  >();
  private readonly attemptValidationReceipts = new WeakMap<
    Attempt,
    readonly string[]
  >();
  private readonly deliveredValidationReceipts = new Set<string>();
  private readonly toolValidationReports: Array<{
    receipt: string;
    report: ToolValidationReport;
    /** Steps up to and including the one whose call was rejected. */
    stepsBefore: number;
  }> = [];
  private readonly stepOutputChars = new WeakMap<Step, StreamOutputChars>();
  private readonly stepToolMessageIds = new Map<
    number,
    Map<string, string | null>
  >();
  private readonly slowestToolCallIds = new Map<number, string>();
  private readonly mediaToolTimings = new Map<number, MediaToolTiming>();
  private readonly stepSpeechAttempts = new Map<
    number,
    readonly MediaProviderAttempt[]
  >();
  private readonly fetchSupplierReceipts = new Map<
    number,
    {
      fetchSupplierReceipt?: FetchUrlSupplierReceipt;
      fetchAlternateSupplierReceipt?: FetchUrlSupplierReceipt;
    }
  >();
  private initialCompactionProvider?: CompactionProviderTiming;
  /** Longest time per stage inside the turn's system prompt build. */
  private readonly systemPromptStages = new Map<string, number>();
  private readonly attachmentBridgeCalls: AttachmentBridgeCall[] = [];
  private readonly stepCompactionProvider = new Map<
    number,
    CompactionProviderTiming
  >();
  private producerStep: Step | undefined;
  private consumerStep = 0;
  private nextStepPreparation: TurnTimingMetadata["unsentStepPreparation"];
  private firstTextEmittedAtMs: number | undefined;
  private firstMeaningfulPartAtMs: number | undefined;
  private firstDeltaQueuedAtMs: number | undefined;
  private firstDeltaPublishedAtMs: number | undefined;
  private reportLatePublication:
    | ((publishedAtMs: number, queueMs: number) => void)
    | undefined;

  constructor(
    private readonly startedAt: number,
    httpReceivedAt?: number,
  ) {
    if (httpReceivedAt !== undefined) {
      this.phases.httpIntake = Math.round(startedAt - httpReceivedAt);
      this.startedAt = httpReceivedAt;
    }
  }

  private offset(): number {
    return Math.round(performance.now() - this.startedAt);
  }

  phase(phase: Phase): () => void {
    const start = performance.now();
    this.activePhases.set(phase, start);
    return (): void => {
      this.activePhases.delete(phase);
      this.phases[phase] =
        (this.phases[phase] ?? 0) + Math.round(performance.now() - start);
    };
  }

  startStep(index: number): void {
    if (index >= MAX_TIMED_STEPS) {
      this.producerStep = undefined;
      return;
    }
    const previous = this.steps.at(-1);
    const startedAtMs = this.offset();
    const preparation =
      this.nextStepPreparation?.index === index
        ? this.nextStepPreparation
        : undefined;
    this.nextStepPreparation = undefined;
    const step: Step = { ...preparation, index, startedAtMs, attempts: [] };
    if (previous?.sdkEndedAtMs !== undefined) {
      step.betweenStepsMs = startedAtMs - previous.sdkEndedAtMs;
      step.betweenStepsUnattributedMs = Math.max(
        0,
        step.betweenStepsMs - (step.prepareMs ?? 0) - (step.creditHoldMs ?? 0),
      );
    }
    this.steps.push(step);
    this.producerStep = step;
  }

  startAttempt(validationReceipts: readonly string[] = []):
    | {
        headers: (
          status: number,
          requestId?: string,
          responseTiming?: ProviderResponseTiming,
        ) => void;
        wireOutput: (kind: WireOutputKind) => void;
        wirePrelude: (kind: WirePreludeKind) => void;
        observeRead: (
          bytes: number,
          startedAt: number,
          result: NonNullable<Attempt["longestBodyReadResult"]>,
        ) => void;
        end: (reason: NonNullable<Attempt["endReason"]>) => void;
      }
    | undefined {
    const step = this.producerStep;
    if (!step || step.attempts.length >= MAX_TIMED_ATTEMPTS) {
      return undefined;
    }
    const attempt: Attempt = { sentAtMs: this.offset() };
    let readWaitMs = 0;
    let longestReadWaitMs = -1;
    let readsAtOutput = 0;
    let bytesAtOutput = 0;
    let gapComments = 0;
    let gapControlFrames = 0;
    step.attempts.push(attempt);
    if (validationReceipts.length > 0) {
      this.attemptValidationReceipts.set(attempt, validationReceipts);
    }
    return {
      headers: (status, requestId, responseTiming) => {
        attempt.headersAtMs = this.offset();
        attempt.httpStatus = status;
        if (requestId && /^[a-z0-9._:-]{1,160}$/i.test(requestId)) {
          this.providerRequestIds.set(attempt, requestId);
        }
        if (responseTiming) {
          this.providerResponseTiming.set(attempt, responseTiming);
        }
      },
      wireOutput: (kind) => {
        const receivedAtMs = this.offset();
        const reads = attempt.bodyReadCount ?? 0;
        const bytes = attempt.bodyBytes ?? 0;
        const observed = this.providerWireOutput.get(attempt);
        if (!observed) {
          this.providerWireOutput.set(attempt, {
            first: { receivedAtMs, kind },
            lastOutputAtMs: receivedAtMs,
            lastKind: kind,
            events: 1,
            toolInputEvents: kind === "tool-input" ? 1 : 0,
          });
        } else {
          const gapMs = receivedAtMs - observed.lastOutputAtMs;
          if (!observed.longestGap || gapMs > observed.longestGap.ms) {
            observed.longestGap = {
              startingAtMs: observed.lastOutputAtMs,
              ms: gapMs,
              previousKind: observed.lastKind,
              nextKind: kind,
              bodyReads: reads - readsAtOutput,
              bodyBytes: bytes - bytesAtOutput,
              comments: gapComments,
              controlFrames: gapControlFrames,
            };
          }
          observed.lastOutputAtMs = receivedAtMs;
          observed.lastKind = kind;
          observed.events++;
          if (kind === "tool-input") {
            observed.toolInputEvents++;
          }
        }
        readsAtOutput = reads;
        bytesAtOutput = bytes;
        gapComments = 0;
        gapControlFrames = 0;
      },
      wirePrelude: (kind) => {
        if (this.providerWireOutput.has(attempt)) {
          if (kind === "comment") {
            gapComments++;
          } else {
            gapControlFrames++;
          }
          return;
        }
        const eventAtMs = this.offset();
        const observed = this.providerWirePrelude.get(attempt) ?? {
          comments: 0,
          controlFrames: 0,
          firstEventAtMs: eventAtMs,
          lastEventAtMs: eventAtMs,
        };
        if (kind === "comment") {
          observed.comments++;
        } else {
          observed.controlFrames++;
        }
        observed.lastEventAtMs = eventAtMs;
        this.providerWirePrelude.set(attempt, observed);
      },
      observeRead: (bytes, startedAt, result) => {
        if (attempt.endedAtMs !== undefined) {
          return;
        }
        const now = performance.now();
        const waitMs = now - startedAt;
        readWaitMs += waitMs;
        attempt.bodyReadCount = (attempt.bodyReadCount ?? 0) + 1;
        attempt.bodyBytes = (attempt.bodyBytes ?? 0) + bytes;
        attempt.bodyReadWaitMs = Math.round(readWaitMs);
        if (waitMs > longestReadWaitMs) {
          longestReadWaitMs = waitMs;
          attempt.longestBodyReadWaitMs = Math.round(waitMs);
          attempt.longestBodyReadStartedAtMs = Math.round(
            startedAt - this.startedAt,
          );
          attempt.longestBodyReadResult = result;
        }
        if (bytes > 0) {
          const receivedAtMs = Math.round(now - this.startedAt);
          attempt.firstByteAtMs ??= receivedAtMs;
          attempt.lastByteAtMs = receivedAtMs;
        }
      },
      end: (reason) => {
        if (attempt.endedAtMs === undefined) {
          attempt.endedAtMs = this.offset();
          attempt.endReason = reason;
        }
      },
    };
  }

  reportToolValidation(receipt: string, report: ToolValidationReport): void {
    // The consumer reports while it persists its step; the SDK may already
    // have sent the next request, which counts as a later one.
    this.toolValidationReports.push({
      receipt,
      report,
      stepsBefore: this.consumerStep + 1,
    });
  }

  sdkStepEnded(
    index: number,
    durationMs: number,
    providerMs: number,
    tools: Readonly<Record<string, number>>,
    result?: {
      toolCalls: readonly {
        readonly toolCallId: string;
        readonly toolName: string;
        readonly input: Parameters<typeof WidgetDataSchema.safeParse>[0];
      }[];
      content: readonly StepResult<ToolSet>["content"][number][];
      providerCompletion?: Step["providerCompletion"];
    },
  ): void {
    const step = this.steps[index];
    if (step) {
      if (this.producerStep === step) {
        this.producerStep = undefined;
      }
      const attempt = step.attempts.at(-1);
      const finish = result?.providerCompletion?.finishReason;
      if (
        attempt &&
        attempt.httpStatus !== undefined &&
        attempt.httpStatus >= 200 &&
        attempt.httpStatus < 300 &&
        (finish === "stop" || finish === "tool-calls" || finish === "length") &&
        result?.content.some(
          (part) =>
            part.type === "tool-call" ||
            ((part.type === "text" || part.type === "reasoning") &&
              part.text.trim().length > 0),
        )
      ) {
        for (const receipt of this.attemptValidationReceipts.get(attempt) ??
          []) {
          this.deliveredValidationReceipts.add(receipt);
        }
      }
      step.sdkEndedAtMs = this.offset();
      step.sdkStepMs = Math.round(durationMs);
      step.sdkProviderMs = Math.round(providerMs);
      step.providerCompletion = result?.providerCompletion;
      const times = Object.values(tools);
      step.toolCount = times.length;
      step.longestToolMs = Math.round(Math.max(0, ...times));
      step.toolExecutionMs = times
        .slice(0, MAX_TIMED_TOOL_CALLS)
        .map((ms) => Math.round(ms));
      if (step.longestToolMs >= SLOW_PHASE_MS) {
        const slowest = result?.toolCalls.find(
          (call) =>
            Object.hasOwn(tools, call.toolCallId) &&
            Math.round(tools[call.toolCallId] ?? 0) === step.longestToolMs,
        );
        if (slowest) {
          this.slowestToolCallIds.set(index, slowest.toolCallId);
          const wrappedTarget =
            slowest.toolName === EXECUTE_TOOL_ALIAS
              ? modelDispatchControls(
                  slowest.toolName,
                  WidgetDataSchema.safeParse(slowest.input).data,
                ).wrappedToolName
              : undefined;
          step.longestToolName = loggedToolName(slowest.toolName);
          step.longestToolTarget = wrappedTarget
            ? loggedToolName(wrappedTarget)
            : undefined;
          const mediaTiming = takeMediaToolTiming(slowest.toolCallId);
          if (mediaTiming) {
            this.mediaToolTimings.set(index, mediaTiming);
          }
          const outcome = result?.content.find(
            (part) =>
              (part.type === "tool-error" || part.type === "tool-result") &&
              part.toolCallId === slowest.toolCallId,
          );
          if (outcome?.type === "tool-error") {
            step.longestToolOutcome = "sdk-error";
          } else if (outcome?.type === "tool-result") {
            const error = errorResponseSchema.safeParse(outcome.output).data;
            step.longestToolOutcome = error ? "endpoint-error" : "result";
            step.longestToolErrorKey = error?.errorType.errorKey;
            const target = wrappedTarget ?? slowest.toolName;
            if (
              target === FETCH_URL_ALIAS ||
              target === FETCH_URL_SHORT_ALIAS
            ) {
              // The successful scrape attempt reports its own elapsed time.
              // Keep it beside the complete tool time, including in incognito.
              const returned = error
                ? undefined
                : (wrappedFetchUrlTiming.safeParse(outcome.output).data
                    ?.result ?? fetchUrlTiming.safeParse(outcome.output).data);
              // Supplier time (rendering, anti-bot challenge) apart from our
              // own time, recorded by fetch-url for this exact tool call.
              // A site refusal (403, 504 ...) returns no page but its lanes
              // still say whose time it was (prod ppUNMVzo 12-11 16:41).
              const observed = takeFetchUrlTurnTiming(slowest.toolCallId);
              if (observed) {
                const { supplierReceipt, alternateSupplierReceipt, ...lanes } =
                  observed;
                if (supplierReceipt || alternateSupplierReceipt) {
                  this.fetchSupplierReceipts.set(index, {
                    fetchSupplierReceipt: supplierReceipt,
                    fetchAlternateSupplierReceipt: alternateSupplierReceipt,
                  });
                }
                step.longestToolFetchUrl = { ...returned, lanes };
              } else {
                step.longestToolFetchUrl = returned;
              }
            }
          }
        }
      }
    }
  }

  receivedPart(): void {
    this.firstMeaningfulPartAtMs ??= this.offset();
    const step = this.steps[this.consumerStep];
    if (step) {
      step.meaningfulPartAtMs ??= this.offset();
    }
  }

  recordOutputChars(part: keyof StreamOutputChars, chars: number): void {
    const step = this.steps[this.consumerStep];
    if (!step || chars === 0) {
      return;
    }
    const counts = this.stepOutputChars.get(step);
    if (counts) {
      counts[part] += chars;
    } else {
      this.stepOutputChars.set(step, {
        text: 0,
        reasoning: 0,
        toolInput: 0,
        [part]: chars,
      });
    }
  }

  emittedText(): void {
    this.firstTextEmittedAtMs ??= this.offset();
    const step = this.steps[this.consumerStep];
    if (step) {
      step.textEmittedAtMs ??= this.offset();
    }
  }

  observePublish(event: string): (() => void) | undefined {
    if (event !== "content-delta" || this.firstDeltaQueuedAtMs !== undefined) {
      return undefined;
    }
    const queuedAtMs = this.offset();
    this.firstDeltaQueuedAtMs = queuedAtMs;
    return (): void => {
      const publishedAtMs = this.offset();
      this.firstDeltaPublishedAtMs = publishedAtMs;
      this.reportLatePublication?.(publishedAtMs, publishedAtMs - queuedAtMs);
    };
  }

  toolPersistence(): () => void {
    const step = this.steps[this.consumerStep];
    const start = performance.now();
    return (): void => {
      if (step) {
        step.toolPersistenceMs =
          (step.toolPersistenceMs ?? 0) + Math.round(performance.now() - start);
      }
    };
  }

  recordToolMessage(toolCallId: string, messageId: string): void {
    if (this.consumerStep >= MAX_TIMED_STEPS) {
      return;
    }
    let messages = this.stepToolMessageIds.get(this.consumerStep);
    if (!messages) {
      messages = new Map();
      this.stepToolMessageIds.set(this.consumerStep, messages);
    }
    if (messages.has(toolCallId)) {
      // The SDK reports timing by raw ID, which can collapse duplicate calls.
      messages.set(toolCallId, null);
    } else if (messages.size < MAX_TIMED_TOOL_CALLS) {
      messages.set(toolCallId, messageId);
    }
  }

  // The SDK can prepare a new step while the consumer still persists the
  // previous one. Attribute consumer-side work to the consumed step.
  finishStep(): () => void {
    const step = this.steps[this.consumerStep++];
    const start = performance.now();
    return (): void => {
      if (step) {
        step.finishStepMs = Math.round(performance.now() - start);
      }
    };
  }

  /**
   * Speech flushed inside the finishing step's own finalization (an endLoop
   * step stops the turn there). Prod X81Ur0 (12-07): a 23.4 s
   * step-finalization could not say whether speech or persistence took it.
   */
  finishStepSpeech(): (attempts?: readonly MediaProviderAttempt[]) => void {
    const step = this.steps[this.consumerStep - 1];
    const start = performance.now();
    return (attempts): void => {
      if (step) {
        step.finishStepSpeechMs =
          (step.finishStepSpeechMs ?? 0) +
          Math.round(performance.now() - start);
        if (attempts?.length) {
          this.stepSpeechAttempts.set(step.index, attempts);
        }
      }
    };
  }

  stepPreparation(
    index: number,
    phase: "prepareMs" | "creditHoldMs",
  ): (() => void) | undefined {
    if (index >= MAX_TIMED_STEPS) {
      return undefined;
    }
    const preparation: NonNullable<
      TurnTimingMetadata["unsentStepPreparation"]
    > =
      this.nextStepPreparation?.index === index
        ? this.nextStepPreparation
        : { index };
    this.nextStepPreparation = preparation;
    const start = performance.now();
    return (): void => {
      preparation[phase] = Math.round(performance.now() - start);
    };
  }

  stepPreparationPhase(
    index: number,
    phase: PreparationPhase,
  ): (() => void) | undefined {
    const preparation = this.nextStepPreparation;
    if (preparation?.index !== index) {
      return undefined;
    }
    const start = performance.now();
    return (): void => {
      preparation.preparationBreakdown ??= {};
      preparation.preparationBreakdown[phase] = Math.round(
        performance.now() - start,
      );
    };
  }

  /**
   * One stage of the turn's system prompt build (agent context, each cortex
   * read, the wait for the user message embedding). Prod 12-04..12-07
   * (mtBg6t, 7 rows): the phase took 35 s with nothing naming the stage.
   * Mid-loop prompt refreshes run outside the phase and are not recorded.
   */
  recordSystemPromptStage(stage: string, elapsedMs: number): void {
    if (!this.activePhases.has("systemPrompt")) {
      return;
    }
    this.systemPromptStages.set(
      stage,
      Math.max(Math.round(elapsedMs), this.systemPromptStages.get(stage) ?? 0),
    );
  }

  /**
   * The message-embedding wait inside a mid-loop cortex refresh. Prod 12-10
   * (nVhlry): step preparation took 21.7 s with only "cortexRefresh" named;
   * the OpenRouter embedding call of that minute took 24 s.
   */
  recordStepPreparationStage(
    index: number,
    stage: string,
    elapsedMs: number,
  ): void {
    const preparation = this.nextStepPreparation;
    if (stage !== MESSAGE_EMBED_WAIT_STAGE || preparation?.index !== index) {
      return;
    }
    preparation.preparationBreakdown ??= {};
    preparation.preparationBreakdown.cortexEmbedWait = Math.max(
      Math.round(elapsedMs),
      preparation.preparationBreakdown.cortexEmbedWait ?? 0,
    );
  }

  /**
   * One attachment bridge call (vision/audio description for a model that
   * cannot read the file). Prod 12-10 (kz4O5L): the attachmentBridge phase
   * took 47 s with nothing naming the call, its model or its outcome.
   */
  recordAttachmentBridgeCall(sample: AttachmentBridgeCall): void {
    if (!this.activePhases.has("attachmentBridge")) {
      return;
    }
    this.attachmentBridgeCalls.push(sample);
  }

  recordCompactionProvider(sample: CompactionProviderTiming): void {
    if (this.activePhases.has("compaction")) {
      this.initialCompactionProvider = sample;
    } else if (this.nextStepPreparation) {
      this.stepCompactionProvider.set(this.nextStepPreparation.index, sample);
    }
  }

  snapshot(): TurnTimingMetadata {
    const phases = { ...this.phases };
    const now = performance.now();
    for (const [phase, startedAt] of this.activePhases) {
      phases[phase] = (phases[phase] ?? 0) + Math.round(now - startedAt);
    }
    return {
      version: 1,
      totalMs: this.offset(),
      firstTextEmittedAtMs: this.firstTextEmittedAtMs,
      firstMeaningfulPartAtMs: this.firstMeaningfulPartAtMs,
      firstDeltaPublishedAtMs: this.firstDeltaPublishedAtMs,
      unsentStepPreparation: structuredClone(this.nextStepPreparation),
      firstDeltaPublishQueueMs:
        this.firstDeltaPublishedAtMs !== undefined &&
        this.firstDeltaQueuedAtMs !== undefined
          ? this.firstDeltaPublishedAtMs - this.firstDeltaQueuedAtMs
          : undefined,
      phases,
      steps: structuredClone(this.steps),
    };
  }

  /**
   * What the slow phase waited on, when the phase alone does not say it: the
   * message-embedding API inside a prompt build, the tool a slow tool step
   * ran, the media kind an attachment bridge described. Groups the warning by
   * cause, so an upstream embedding stall never shares a row with our own
   * slow query (fingerprint-evidence.ts).
   */
  private slowCause(args: {
    slowPhase: string;
    slowPhaseMs: number;
    slowStep: Step | undefined;
    unsent: TurnTimingMetadata["unsentStepPreparation"];
    slowestBridgeCall: AttachmentBridgeCall | undefined;
    vendor: string | undefined;
  }): string | undefined {
    const { slowPhase, slowPhaseMs, slowStep, unsent, vendor } = args;
    const dominant = (ms: number | undefined): boolean =>
      ms !== undefined && ms * 2 >= slowPhaseMs;
    if (slowPhase === "systemPrompt") {
      return vendor ||
        dominant(this.systemPromptStages.get(MESSAGE_EMBED_WAIT_STAGE))
        ? "message-embed-wait"
        : undefined;
    }
    if (slowPhase === "step-preparation") {
      const breakdown =
        slowStep?.preparationBreakdown ?? unsent?.preparationBreakdown;
      return vendor || dominant(breakdown?.cortexEmbedWait)
        ? "message-embed-wait"
        : undefined;
    }
    if (slowPhase === "tool-execution") {
      return slowStep?.longestToolTarget ?? slowStep?.longestToolName;
    }
    if (slowPhase === "attachmentBridge") {
      return args.slowestBridgeCall?.modality;
    }
    return undefined;
  }

  log(
    logger: EndpointLogger,
    model: ChatModelId,
    provider: string,
    runId: string | undefined,
  ): void {
    // The stream consumer and SDK step callbacks can observe the two halves
    // in either order. Decide once the provider and persistence work ends.
    for (const { receipt, report, stepsBefore } of this.toolValidationReports) {
      // Requests sent after the rejection: none means the turn ended before
      // the model could read it; some without the receipt means it was lost.
      const later = this.steps
        .slice(stepsBefore)
        .flatMap((step) => step.attempts);
      report(this.deliveredValidationReceipts.has(receipt), {
        laterProviderRequests: later.length,
        laterSuccessfulRequests: later.filter(
          (attempt) =>
            attempt.httpStatus !== undefined &&
            attempt.httpStatus >= 200 &&
            attempt.httpStatus < 300,
        ).length,
        laterRequestsCarryingValidation: later.filter((attempt) =>
          this.attemptValidationReceipts.has(attempt),
        ).length,
        laterSuccessfulRequestsCarryingReceipt: later.filter(
          (attempt) =>
            attempt.httpStatus !== undefined &&
            attempt.httpStatus >= 200 &&
            attempt.httpStatus < 300 &&
            (this.attemptValidationReceipts.get(attempt) ?? []).includes(
              receipt,
            ),
        ).length,
      });
    }
    this.toolValidationReports.length = 0;
    this.deliveredValidationReceipts.clear();
    const timing = this.snapshot();
    logger.info("[AI Stream] Turn timing", { model, provider, runId, timing });
    if (
      this.firstDeltaQueuedAtMs !== undefined &&
      this.firstDeltaPublishedAtMs === undefined
    ) {
      this.reportLatePublication = (
        firstDeltaPublishedAtMs,
        firstDeltaPublishQueueMs,
      ): void => {
        const evidence = {
          runId,
          firstDeltaPublishedAtMs,
          firstDeltaPublishQueueMs,
        };
        logger.info("[AI Stream] First delta published", {
          model,
          provider,
          ...evidence,
        });
        if (firstDeltaPublishQueueMs >= SLOW_PHASE_MS) {
          logger.warn("[AI Stream] Slow turn phase", {
            model,
            provider,
            slowPhase: "ws-publish",
            slowTurnTiming: evidence,
          });
        }
      };
    }
    // A slow phase is either our own time (prompt build, DB, step
    // preparation, publishing, our tool code) or a wait on an upstream
    // service measured around its request: the model provider, the embedding
    // API, the scraping supplier, a bridge model. Our own slow phase always
    // warns. A slow phase whose time outside the upstream wait stays under
    // SLOW_PHASE_MS is a provider/supplier latency. Keep the longest warning
    // for each vendor even when another phase of the same turn is slow.
    let ownSlow: SlowCandidate | undefined;
    const upstreamSlow = new Map<string, SlowCandidate>();
    const consider = (
      phase: string,
      ms: number | undefined,
      stepIndex?: number,
      attemptIndex?: number,
      minimumMs = SLOW_PHASE_MS,
      upstreamMs?: number,
      vendor = phase.startsWith("provider-") ? provider : undefined,
      reportOwn = true,
    ): void => {
      if (ms === undefined || ms < minimumMs) {
        return;
      }
      const measuredWait = Math.max(0, Math.min(ms, upstreamMs ?? 0));
      const ownMs = ms - measuredWait;
      const candidate: SlowCandidate = {
        phase,
        ms,
        stepIndex,
        attemptIndex,
        thresholdMs: minimumMs,
        upstreamMs: upstreamMs === undefined ? undefined : measuredWait,
      };
      if (
        vendor &&
        measuredWait > 0 &&
        (measuredWait >= minimumMs || ownMs < SLOW_PHASE_MS)
      ) {
        const best = upstreamSlow.get(vendor);
        if (measuredWait >= (best?.upstreamMs ?? 0)) {
          upstreamSlow.set(vendor, { ...candidate, vendor });
        }
      }
      const ownWarningMs = vendor ? ownMs : ms;
      const ownThreshold = measuredWait > 0 ? SLOW_PHASE_MS : minimumMs;
      if (
        reportOwn &&
        ownWarningMs >= ownThreshold &&
        ownWarningMs >= (ownSlow?.ms ?? 0)
      ) {
        ownSlow = { ...candidate, ms: ownWarningMs, thresholdMs: ownThreshold };
      }
    };
    const considerSequentialMedia = (
      phase: string,
      elapsed: number,
      stepIndex: number,
      attempts: readonly MediaProviderAttempt[],
    ): void => {
      const byVendor = new Map<string, number>();
      let providerMs = 0;
      for (const attempt of attempts) {
        if (attempt.requestCount !== 0) {
          byVendor.set(
            attempt.provider,
            (byVendor.get(attempt.provider) ?? 0) + attempt.elapsedMs,
          );
          providerMs += attempt.elapsedMs;
        }
      }
      consider(phase, elapsed - providerMs, stepIndex);
      for (const [vendor, elapsedMs] of byVendor) {
        consider(
          phase,
          elapsed,
          stepIndex,
          undefined,
          SLOW_PHASE_MS,
          elapsedMs,
          vendor,
          false,
        );
      }
    };
    const bridgeCalls = this.attachmentBridgeCalls.toSorted(
      (a, b) => b.elapsedMs - a.elapsedMs,
    );
    const steadyGenerations: SteadyGeneration[] = [];
    for (const [phase, ms] of Object.entries(timing.phases)) {
      const steady =
        phase === "compaction" && ms !== undefined && ms >= SLOW_PHASE_MS
          ? steadyCompaction(this.initialCompactionProvider, ms)
          : undefined;
      if (steady) {
        steadyGenerations.push({ phase: "compaction", ...steady });
        continue;
      }
      if (phase === "attachmentBridge") {
        // Bridge calls run in parallel. Use the critical call's total wait
        // for the local overhead and the separate measurements per vendor.
        const criticalCall = bridgeCalls[0];
        const bridgeOwnMs =
          ms === undefined ? undefined : ms - (criticalCall?.providerMs ?? 0);
        consider(phase, bridgeOwnMs);
        for (const call of bridgeCalls) {
          for (const [vendor, providerMs] of Object.entries(
            call.providerMsByVendor ?? {},
          )) {
            consider(
              phase,
              call.elapsedMs,
              undefined,
              undefined,
              SLOW_PHASE_MS,
              providerMs,
              vendor,
              false,
            );
          }
        }
        continue;
      }
      const compaction = this.initialCompactionProvider;
      consider(
        phase,
        ms,
        undefined,
        undefined,
        SLOW_PHASE_MS,
        phase === "compaction"
          ? compaction?.sdkProviderMs
          : phase === "systemPrompt"
            ? this.systemPromptStages.get(MESSAGE_EMBED_WAIT_STAGE)
            : undefined,
        phase === "compaction"
          ? compaction?.apiProvider
          : phase === "systemPrompt"
            ? ApiProvider.OPENROUTER
            : undefined,
      );
    }
    consider("ws-publish", timing.firstDeltaPublishQueueMs);
    const unsent = timing.unsentStepPreparation;
    if (unsent) {
      const compactionMs = unsent.preparationBreakdown?.compaction ?? 0;
      consider(
        "step-compaction",
        compactionMs,
        unsent.index,
        undefined,
        SLOW_PHASE_MS,
        this.stepCompactionProvider.get(unsent.index)?.sdkProviderMs,
        this.stepCompactionProvider.get(unsent.index)?.apiProvider,
      );
      consider(
        "step-preparation",
        (unsent.prepareMs ?? 0) - compactionMs,
        unsent.index,
        undefined,
        SLOW_PHASE_MS,
        unsent.preparationBreakdown?.cortexEmbedWait,
        ApiProvider.OPENROUTER,
      );
    }
    consider("step-credit-hold", unsent?.creditHoldMs, unsent?.index);
    const upstreamP99 =
      provider === "openuncensored"
        ? OPENUNCENSORED_TIMING_P99.get(model)
        : undefined;
    const generationThreshold = Math.max(
      SLOW_GENERATION_MS,
      upstreamP99?.generationMs ?? 0,
    );
    const firstByteThreshold = Math.max(
      SLOW_PHASE_MS,
      upstreamP99?.firstByteMs ?? 0,
    );
    for (const step of timing.steps) {
      consider("between-steps", step.betweenStepsUnattributedMs, step.index);
      const fetchLanes = step.longestToolFetchUrl?.lanes;
      // A nested AI run is a whole sub-turn: its own TurnTiming reports any
      // slow phase inside it. Its total length is the work the model asked
      // for, not our tool overhead (prod 6132f843: a 154 s ai-run reported
      // as this turn's slow tool execution).
      const nestedAiRun =
        (step.longestToolTarget ?? step.longestToolName) === AI_RUN_ALIAS;
      const media = this.mediaToolTimings.get(step.index);
      if (media && "attempts" in media && step.longestToolMs !== undefined) {
        considerSequentialMedia(
          "tool-execution",
          step.longestToolMs,
          step.index,
          media.attempts,
        );
      } else {
        consider(
          "tool-execution",
          nestedAiRun ? undefined : step.longestToolMs,
          step.index,
          undefined,
          SLOW_PHASE_MS,
          // Scraping supplier time apart from our cache lookup, HTML conversion,
          // and any direct fetch of the target.
          fetchLanes
            ? fetchLanes.fetchMs -
                fetchLanes.ownMs -
                (fetchLanes.directLaneMs ?? 0)
            : undefined,
          fetchLanes ? "scrappey" : undefined,
        );
      }
      const compactionMs = step.preparationBreakdown?.compaction ?? 0;
      const steadyStepCompaction =
        compactionMs >= SLOW_PHASE_MS
          ? steadyCompaction(
              this.stepCompactionProvider.get(step.index),
              compactionMs,
            )
          : undefined;
      if (steadyStepCompaction) {
        steadyGenerations.push({
          phase: "step-compaction",
          stepIndex: step.index,
          ...steadyStepCompaction,
        });
      } else {
        consider(
          "step-compaction",
          compactionMs,
          step.index,
          undefined,
          SLOW_PHASE_MS,
          this.stepCompactionProvider.get(step.index)?.sdkProviderMs,
          this.stepCompactionProvider.get(step.index)?.apiProvider,
        );
      }
      consider(
        "step-preparation",
        (step.prepareMs ?? 0) - compactionMs,
        step.index,
        undefined,
        SLOW_PHASE_MS,
        step.preparationBreakdown?.cortexEmbedWait,
        ApiProvider.OPENROUTER,
      );
      consider("step-credit-hold", step.creditHoldMs, step.index);
      consider(
        "step-finalization",
        step.finishStepMs === undefined
          ? undefined
          : step.finishStepMs - (step.finishStepSpeechMs ?? 0),
        step.index,
      );
      if (step.finishStepSpeechMs !== undefined) {
        considerSequentialMedia(
          "step-finalization-speech",
          step.finishStepSpeechMs,
          step.index,
          this.stepSpeechAttempts.get(step.index) ?? [],
        );
      }
      consider("tool-persistence", step.toolPersistenceMs, step.index);
      let hasSlowProviderWait = false;
      for (const [attemptIndex, attempt] of step.attempts.entries()) {
        const firstResponse =
          attempt.firstByteAtMs ?? attempt.headersAtMs ?? attempt.endedAtMs;
        if (firstResponse !== undefined) {
          const elapsedMs = firstResponse - attempt.sentAtMs;
          const minimumMs =
            attempt.firstByteAtMs !== undefined
              ? firstByteThreshold
              : SLOW_PHASE_MS;
          hasSlowProviderWait ||= elapsedMs >= minimumMs;
          const answered =
            attempt.firstByteAtMs !== undefined ||
            attempt.headersAtMs !== undefined;
          consider(
            attempt.firstByteAtMs !== undefined
              ? "provider-first-byte"
              : attempt.headersAtMs !== undefined
                ? "provider-response-headers"
                : "provider-request-failed",
            elapsedMs,
            step.index,
            attemptIndex,
            minimumMs,
            // Request sent to first answer, all of it the provider's time. A
            // request that ended with no answer at all stays our warning.
            answered ? elapsedMs : undefined,
          );
        }
        const bodyWaitMs = attempt.longestBodyReadWaitMs ?? 0;
        if ((attempt.bodyReadCount ?? 0) > 1 && bodyWaitMs >= SLOW_PHASE_MS) {
          hasSlowProviderWait = true;
          consider(
            "provider-body-read",
            bodyWaitMs,
            step.index,
            attemptIndex,
            SLOW_PHASE_MS,
            bodyWaitMs,
          );
        }
      }
      const steadyStream =
        !hasSlowProviderWait &&
        step.sdkProviderMs !== undefined &&
        step.sdkProviderMs >= generationThreshold
          ? steadyOutput({
              providerMs: step.sdkProviderMs,
              outputTokens: step.providerCompletion?.outputTokens,
              firstOutputMs: step.providerCompletion?.firstOutputMs,
              longestOutputGapMs: step.providerCompletion?.longestOutputGapMs,
              finishReason: step.providerCompletion?.finishReason,
              firstOutputThresholdMs: firstByteThreshold,
            })
          : undefined;
      if (steadyStream) {
        steadyGenerations.push({
          phase: "provider-stream",
          stepIndex: step.index,
          ...steadyStream,
        });
      } else if (
        !hasSlowProviderWait &&
        step.sdkProviderMs !== undefined &&
        step.sdkProviderMs >= generationThreshold
      ) {
        // Name the part of a long call that was slow. Prod 12-10 (w15dH4,
        // 357 rows): a Kimi answer that took 26 s to its first token and then
        // wrote 13,808 tokens at 27 tok/s was reported as a 537 s slow stream.
        // The wait before the first output and a stall inside the stream are
        // separate upstream behaviours from a slow writing rate.
        const completion = step.providerCompletion;
        // A stream the upstream dropped reports no usage. Prod 12-11 08:59
        // (w15dH4): Uncensored LM wrote 10,166 chars in 108 s (~23 tok/s),
        // then closed the body; the drop has its own rows, the writing rate
        // was normal. Its streamed chars (~4 per token) give the rate.
        const timedStep = this.steps.find(
          (candidate) => candidate.index === step.index,
        );
        const streamedChars = timedStep
          ? this.stepOutputChars.get(timedStep)
          : undefined;
        const droppedStreamTokens =
          completion?.finishReason === "error" &&
          completion.outputTokens === undefined &&
          streamedChars
            ? Math.floor(
                (streamedChars.text +
                  streamedChars.reasoning +
                  streamedChars.toolInput) /
                  CHARS_PER_OUTPUT_TOKEN,
              )
            : undefined;
        const steadyWriting =
          steadyOutput({
            providerMs: step.sdkProviderMs,
            outputTokens: completion?.outputTokens ?? droppedStreamTokens,
            firstOutputMs: completion?.firstOutputMs,
            finishReason:
              droppedStreamTokens === undefined
                ? completion?.finishReason
                : "stop",
            firstOutputThresholdMs: Number.POSITIVE_INFINITY,
          }) !== undefined;
        if (!steadyWriting) {
          consider(
            "provider-stream",
            step.sdkProviderMs,
            step.index,
            undefined,
            generationThreshold,
            step.sdkProviderMs,
          );
        }
        consider(
          "provider-first-output",
          completion?.firstOutputMs,
          step.index,
          undefined,
          firstByteThreshold,
          completion?.firstOutputMs,
        );
        consider(
          "provider-output-gap",
          completion?.longestOutputGapMs,
          step.index,
          undefined,
          SLOW_PHASE_MS,
          completion?.longestOutputGapMs,
        );
      }
    }
    if (!ownSlow && upstreamSlow.size === 0 && steadyGenerations.length > 0) {
      logger.info(OperationalOutcome.AI_STEADY_LONG_GENERATION, {
        model,
        provider,
        runId,
        steadyGenerations,
      });
    }
    for (const slow of [
      ...(ownSlow ? [ownSlow] : []),
      ...upstreamSlow.values(),
    ]) {
      const {
        phase: slowPhase,
        ms: slowPhaseMs,
        stepIndex: slowStepIndex,
        attemptIndex: slowAttemptIndex,
        thresholdMs: slowPhaseThresholdMs,
        vendor,
      } = slow;
      const slowestToolCallId =
        slowPhase === "tool-execution" && slowStepIndex !== undefined
          ? this.slowestToolCallIds.get(slowStepIndex)
          : undefined;
      const toolMessageId =
        slowestToolCallId !== undefined && slowStepIndex !== undefined
          ? this.stepToolMessageIds.get(slowStepIndex)?.get(slowestToolCallId)
          : undefined;
      const providerStep =
        slowPhase.startsWith("provider-") && slowStepIndex !== undefined
          ? this.steps[slowStepIndex]
          : undefined;
      const providerAttempts = providerStep?.attempts.flatMap(
        (attempt, index) => {
          const requestId = this.providerRequestIds.get(attempt);
          const responseTiming = this.providerResponseTiming.get(attempt);
          const wireOutput = this.providerWireOutput.get(attempt);
          const wirePrelude = this.providerWirePrelude.get(attempt);
          const failedStatus =
            attempt.httpStatus !== undefined && attempt.httpStatus >= 400
              ? attempt.httpStatus
              : undefined;
          return requestId ||
            responseTiming ||
            wireOutput ||
            wirePrelude ||
            index === slowAttemptIndex
            ? [
                {
                  index,
                  requestId,
                  ...(failedStatus !== undefined && {
                    httpStatus: failedStatus,
                  }),
                  ...(responseTiming && { responseTiming }),
                  ...(wireOutput && { wireOutput }),
                  ...(wirePrelude && { wirePrelude }),
                },
              ]
            : [];
        },
      );
      const slowBridgeCalls =
        slowPhase === "attachmentBridge" ? bridgeCalls.slice(0, 8) : undefined;
      const slowCause = this.slowCause({
        slowPhase,
        slowPhaseMs,
        slowStep: timing.steps.find((step) => step.index === slowStepIndex),
        unsent: unsent?.index === slowStepIndex ? unsent : undefined,
        slowestBridgeCall: vendor
          ? slowBridgeCalls?.find(
              (call) => call.providerMsByVendor?.[vendor] === slow.upstreamMs,
            )
          : slowBridgeCalls?.[0],
        vendor,
      });
      const slowTurnTiming = {
        runId,
        slowPhaseMs,
        slowPhaseThresholdMs,
        slowStepIndex,
        slowAttemptIndex,
        providerAttempts: providerAttempts?.length
          ? providerAttempts
          : undefined,
        providerOutputChars: providerStep
          ? this.stepOutputChars.get(providerStep)
          : undefined,
        toolMessageTag: toolMessageId
          ? createHash("sha256")
              .update(toolMessageId)
              .digest("base64url")
              .slice(0, 12)
          : undefined,
        mediaTool:
          slowPhase === "tool-execution" && slowStepIndex !== undefined
            ? this.mediaToolTimings.get(slowStepIndex)
            : undefined,
        ...(slowPhase === "tool-execution" && slowStepIndex !== undefined
          ? this.fetchSupplierReceipts.get(slowStepIndex)
          : undefined),
        speechAttempts:
          slowPhase === "step-finalization-speech" &&
          slowStepIndex !== undefined
            ? this.stepSpeechAttempts.get(slowStepIndex)
            : undefined,
        compactionProvider:
          slowPhase === "compaction"
            ? this.initialCompactionProvider
            : slowPhase === "step-compaction" && slowStepIndex !== undefined
              ? this.stepCompactionProvider.get(slowStepIndex)
              : undefined,
        systemPromptStages:
          slowPhase === "systemPrompt" && this.systemPromptStages.size > 0
            ? Object.fromEntries(
                [...this.systemPromptStages]
                  .toSorted(([, a], [, b]) => b - a)
                  .slice(0, 8),
              )
            : undefined,
        attachmentBridgeCalls: slowBridgeCalls?.length
          ? slowBridgeCalls
          : undefined,
        timing,
      };
      if (vendor === undefined) {
        logger.warn("[AI Stream] Slow turn phase", {
          model,
          provider,
          slowPhase,
          slowCause,
          slowTurnTiming,
        });
      } else {
        logger.warn(`[AI Stream] Slow upstream wait: ${vendor}`, {
          model,
          provider,
          vendor,
          slowPhase,
          slowCause,
          upstreamMs: slow.upstreamMs,
          slowTurnTiming,
        });
      }
    }
  }
}
