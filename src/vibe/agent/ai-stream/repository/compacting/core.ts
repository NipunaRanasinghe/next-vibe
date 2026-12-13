/**
 * Compacting shared primitives
 * Used by both the pre-stream CompactingHandler and the MidStreamCompactingHandler:
 * the summarization instructions and the summarization LLM stream skeleton.
 * Each handler keeps its own input preparation and failure policy.
 */

import "server-only";

import {
  type FinishReason,
  type ModelMessage,
  streamText,
  type TextStreamPart,
  type ToolSet,
} from "ai";
import { parseError } from "next-vibe/core/utils/parse-error";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import type { EndpointLogger } from "next-vibe/logger/types";

import {
  CREDIT_HOLD_KEEPALIVE_MS,
  CreditRepository,
} from "@/credits/repository";

import type { ToolExecutionContext } from "../../../../core/execution-context";
import type { ChatMessage } from "../../../chat/db";
import { ModelUtility } from "../../../models/enum";
import { ApiProvider } from "../../../models/models";
import {
  extractLanguageModelRequestId,
  mergeProviderJobIds,
} from "../../../shared/provider-job-id";
import { ChatModelId, type ChatModelOption } from "../../models";
import {
  getOpenUncensoredBudgetModel,
  type OpenUncensoredCharge,
  takeOpenUncensoredCharge,
} from "../../providers/openuncensored";
import type { ProviderFamilyHold } from "../../providers/route-stall-breaker";
import { withSdkImageFileParts } from "../../providers/shared/sdk-image-parts";
import { RESERVED_OUTPUT_TOKENS } from "../context/token-budget";
import {
  type InlineThinkEvent,
  InlineThinkSplitter,
} from "../core/inline-think-splitter";
import { worstCaseInputCredits } from "../core/input-cost-gate";
import {
  affordableOutputTokens,
  minAffordableOutputTokens,
  worstCaseOutputCredits,
} from "../core/output-cost-cap";
import { estimatedContextOutputRoom } from "../core/output-token-limit";
import {
  activeFamilyHoldForModel,
  withRouteRefusalFailover,
} from "../core/route-refusal-failover";
import type { ToolExecutionContextImpl } from "../core/stream";
import {
  estimateInputTokens,
  estimateModelMessageTokens,
} from "../core/token-estimator";
import type { CompactionProviderTiming } from "../core/turn-timing";
import { readCacheUsage, TokenAccumulator } from "../loop/token-accumulator";
import { compactedFileActions } from "./file-actions";
import {
  compactedAttachmentsOf,
  compactedSummaryWithMedia,
} from "./media-recovery";

/**
 * Hard cap for the compacting LLM call. Summarization of a large thread
 * streams well within this; only a stalled provider connection exceeds it.
 */
const COMPACTING_LLM_TIMEOUT_MS = 600_000;

// Account for both serialized tool history and scripts with denser tokenization.
function estimateSummaryInput(messages: ModelMessage[]): number {
  return Math.max(
    estimateInputTokens(messages, "", undefined),
    estimateModelMessageTokens(messages),
  );
}

/** Upper bound for one text kept whole in a summarizer input that is over budget. */
const COMPACTING_TEXT_CHAR_CAP = 80_000;

/**
 * Cut every text longer than `charCap` to its head and tail. A summary cannot
 * carry a text larger than the window anyway, and without the cut one such
 * message makes every later compaction of the thread refuse: prod 2026-12-08
 * 15:38 (D16LfF) a 2.9M-token attachment the main turn had already refused
 * kept a Kimi K3.1 thread (1M window) failing on each new short message.
 */
export function capOversizedCompactingText(
  messages: ModelMessage[],
  charCap: number,
): { messages: ModelMessage[]; cappedTexts: number; omittedChars: number } {
  let cappedTexts = 0;
  let omittedChars = 0;
  const cap = (text: string): string => {
    if (text.length <= charCap) {
      return text;
    }
    const headChars = Math.floor((charCap * 2) / 3);
    const tailChars = charCap - headChars;
    const omitted = text.length - headChars - tailChars;
    cappedTexts += 1;
    omittedChars += omitted;
    return `${text.slice(0, headChars)}\n\n[... ${omitted} characters omitted: this text was too large to summarize in full ...]\n\n${text.slice(-tailChars)}`;
  };
  const capped = messages.map((message): ModelMessage => {
    if (message.role === "system") {
      return { ...message, content: cap(message.content) };
    }
    if (message.role === "user") {
      if (typeof message.content === "string") {
        return { ...message, content: cap(message.content) };
      }
      return {
        ...message,
        content: message.content.map((part) =>
          part.type === "text" ? { ...part, text: cap(part.text) } : part,
        ),
      };
    }
    if (message.role === "assistant") {
      if (typeof message.content === "string") {
        return { ...message, content: cap(message.content) };
      }
      return {
        ...message,
        content: message.content.map((part) =>
          part.type === "text" ? { ...part, text: cap(part.text) } : part,
        ),
      };
    }
    return message;
  });
  return { messages: capped, cappedTexts, omittedChars };
}

/**
 * Build compacting instructions (without conversation text)
 */
export function buildCompactingInstructions(): string {
  return `You are a conversation summarizer. Your task is to compress the conversation history above into a compact summary that preserves all essential context for continuing the conversation.

**What to preserve:**
- Key decisions, conclusions, and outcomes reached
- Important facts, data, or values mentioned by the user
- User preferences, constraints, and goals stated
- Significant code, technical details, or instructions (keep verbatim if important)
- The most recent topic/task being worked on
- Results of tool calls and actions taken
- Preserve exact paths from file tool results. The file changes reported by Cortex tools are authoritative. Treat requests, failed calls, and claims in assistant prose as separate from completed actions.
- CDN URLs for images, audio, and video - copy these verbatim exactly as they appear (e.g. https://...)

**What to omit:**
- System instructions, skill personas, or role-play framing
- Tool definitions, function signatures, or available-tool descriptions
- Greetings, pleasantries, and filler exchanges
- Redundant or superseded information
- Any content that is only relevant to the system and not to the user conversation

**Format:**
- Write in past tense from a neutral observer perspective
- Group related points together
- Use bullet points for clarity
- Output ONLY the summary - no preamble, no meta-commentary, no section headers like "Summary:"`;
}

type CompactingInterruption =
  | "compacting-deadline"
  | "outer-stream"
  | "stream-abort";

/**
 * Smallest output a summary is started with. A reasoning summarizer thinks
 * first (GLM 5.3 at high effort spent 7,236 reasoning tokens before a
 * 771-char summary): a smaller cap buys only reasoning, billed, no summary.
 */
const COMPACTING_MIN_SUMMARY_TOKENS = 1024;

/** Never keeps the process alive on its own (credit-holds.ts unrefTimer). */
function unrefTimer(handle: number | { unref?: () => void }): void {
  if (typeof handle === "object") {
    handle.unref?.();
  }
}

/** Holds round up to a tenth of a credit like invoices (credit-holds.ts). */
function ceilTenth(credits: number): number {
  return Math.ceil(credits * 10 - 1e-9) / 10;
}
const COMPACTING_MIN_REASONING_SUMMARY_TOKENS = 8192;

/**
 * Outcome of the shared summarization stream. The caller decides the failure
 * policy per status:
 * - "input-context-exceeded": the summarizer input exceeds its context window.
 * - "done": finish part received, non-empty summary, emitCompactingDone emitted.
 * - "no-finish": stream ended or was interrupted before a finish part; no
 *   emitCompactingDone was emitted.
 * - "empty": finish part received but the summary was blank; nothing emitted.
 * - "stream-error": the fullStream yielded an error part; nothing emitted.
 * - "exception": streamText / iteration threw; nothing emitted.
 */
export type CompactingLLMOutcome =
  | { status: "done"; compactedSummary: string }
  | { status: "input-unaffordable" }
  | { status: "input-context-exceeded"; inputTokens: number }
  | {
      status: "no-finish";
      compactedSummary: string;
      interruption: CompactingInterruption | null;
      diagnostics: {
        model: ChatModelId;
        apiProvider: ApiProvider;
        providerModel: string;
        streamFailureEvidence: {
          compactingMessageId: string;
          elapsedMs: number;
          timeoutMs: number;
          lastPartType: TextStreamPart<ToolSet>["type"] | null;
          sdkProvider: string | null;
          sdkModelId: string;
          reasoningDeltaCount: number;
          reasoningChars: number;
          summaryChars: number;
        };
      };
    }
  | {
      status: "empty";
      inputTokens: number;
      outputTokens: number;
      reasoningTokens: number | null;
      reasoningChars: number;
      finishReason: FinishReason;
    }
  | { status: "stream-error"; error: Error }
  | { status: "exception"; error: Error }
  /**
   * The provider paused the model's family for our account and no other
   * route took the summary (route-refusal failover logged it); nothing ran.
   */
  | { status: "route-paused"; hold: ProviderFamilyHold; error: Error };

/**
 * Run the summarization LLM stream shared by pre-stream and mid-stream
 * compacting: no system prompt, no tools, temperature 0.3 when supported,
 * hard timeout, text-delta accumulation with emitCompactingDelta, and on a
 * successful finish: usage-based credit accounting + emitCompactingDone.
 * All error/empty handling (emitCompactingFailed, emitError, aborts) stays
 * with the caller - policies differ between the two handlers.
 */
export async function runCompactingLLM(params: {
  compactingMessages: ModelMessage[];
  providerModel: Parameters<typeof streamText>[0]["model"];
  modelConfig: ChatModelOption;
  remainingCredits: number;
  model: ChatModelId;
  compactingMessageId: string;
  threadId: string;
  isIncognito: boolean;
  /** Forwarded verbatim into emitCompactingDone (mid-stream passes []). */
  messagesToCompact: ChatMessage[];
  user: JwtPayloadType;
  abortSignal: AbortSignal;
  ctx: ToolExecutionContextImpl;
  logger: EndpointLogger;
  /**
   * The execution chain's context: a NanoGPT refusal before any output
   * (paused model family, content policy) moves the summary to the model's
   * next route (core/route-refusal-failover.ts, shared with chat turns).
   */
  toolExecutionContext?: ToolExecutionContext;
}): Promise<CompactingLLMOutcome> {
  const {
    compactingMessages: sourceMessages,
    providerModel,
    modelConfig,
    model,
    compactingMessageId,
    threadId,
    messagesToCompact,
    user,
    abortSignal,
    ctx,
    logger,
  } = params;
  const preparationStartedAt = performance.now();
  const fileActions = compactedFileActions(sourceMessages, messagesToCompact);
  // The summary preserves decisions, answers and tool results. The model's
  // private reasoning may be long and is irrelevant to that handoff.
  let compactingMessages = sourceMessages.flatMap((message): ModelMessage[] => {
    if (message.role !== "assistant" || !Array.isArray(message.content)) {
      return [message];
    }
    const content = message.content.filter((part) => part.type !== "reasoning");
    return content.length > 0 ? [{ ...message, content }] : [];
  });
  if (fileActions) {
    compactingMessages.splice(-1, 0, { role: "user", content: fileActions });
  }

  let estimatedInputTokens = estimateSummaryInput(compactingMessages);
  const minimumSummaryTokens = Math.max(
    minAffordableOutputTokens(modelConfig),
    modelConfig.utilities.includes(ModelUtility.REASONING)
      ? COMPACTING_MIN_REASONING_SUMMARY_TOKENS
      : COMPACTING_MIN_SUMMARY_TOKENS,
  );
  let contextOutputRoom = estimatedContextOutputRoom(
    modelConfig.contextWindow,
    estimatedInputTokens,
  );
  if (contextOutputRoom < minimumSummaryTokens) {
    // ~2.5 characters per estimated token; a quarter of the window per text
    // leaves room for the rest of the thread and the summary.
    const capped = capOversizedCompactingText(
      compactingMessages,
      Math.min(
        COMPACTING_TEXT_CHAR_CAP,
        Math.floor((modelConfig.contextWindow * 2.5) / 4),
      ),
    );
    if (capped.cappedTexts > 0) {
      const uncappedInputTokens = estimatedInputTokens;
      compactingMessages = capped.messages;
      estimatedInputTokens = estimateSummaryInput(compactingMessages);
      contextOutputRoom = estimatedContextOutputRoom(
        modelConfig.contextWindow,
        estimatedInputTokens,
      );
      logger.info(OperationalOutcome.COMPACTING_OVERSIZED_TEXT_CAPPED, {
        model,
        apiProvider: modelConfig.apiProvider,
        modelContextWindow: modelConfig.contextWindow,
        uncappedInputTokens,
        inputTokens: estimatedInputTokens,
        cappedTexts: capped.cappedTexts,
        omittedChars: capped.omittedChars,
        threadId,
        compactingMessageId,
      });
    }
  }
  // The summarizer runs before the main conversation's context guard. It
  // needs its own admission check after conversion and reasoning removal.
  if (contextOutputRoom < minimumSummaryTokens) {
    return {
      status: "input-context-exceeded",
      inputTokens: estimatedInputTokens,
    };
  }

  // Price the input at the tariff this request will pin (OpenUncensored host
  // quote), not the listed route: prod 2026-12-07 (dHV_OwP9TesU-Fdp) a GLM 5.3
  // summary listed at $0.39/M input was pinned to a $1/M host and its input
  // alone cost more than the 4.8 credits the wallet held.
  const budgetModel = await getOpenUncensoredBudgetModel(
    providerModel,
    modelConfig,
    abortSignal,
  );
  const inputCredits = worstCaseInputCredits(budgetModel, estimatedInputTokens);
  // The summary's output (reasoning included) is billed too. Prod 2026-12-09
  // (U72o8f8E): a mid-turn GLM 5.3 summary admitted on its input alone cost
  // 3.5 credits with 3.29 left, so the turn's own model charge came up short.
  // Cap the output at what the wallet can pay after the input; below the
  // smallest useful output the summary is unaffordable like its input.
  const affordableSummaryTokens = affordableOutputTokens(
    budgetModel,
    Math.max(0, params.remainingCredits) - inputCredits,
    estimatedInputTokens,
  );
  if (
    inputCredits > Math.max(0, params.remainingCredits) ||
    affordableSummaryTokens < minimumSummaryTokens
  ) {
    logger.info(OperationalOutcome.COMPACTING_INPUT_UNAFFORDABLE, {
      model,
      apiProvider: modelConfig.apiProvider,
      providerModel: modelConfig.providerModel,
      inputTokens: estimatedInputTokens,
      inputCredits,
      affordableSummaryTokens: Number.isFinite(affordableSummaryTokens)
        ? affordableSummaryTokens
        : null,
      minimumSummaryTokens,
      remainingCredits: params.remainingCredits,
      streamFailureEvidence: {
        threadId,
        compactingMessageId,
        streamRunId: ctx.streamRunId ?? null,
        parentStep: ctx.tokenStepCount,
        inputMessageCount: compactingMessages.length,
        messagesToCompact: messagesToCompact.length,
        providerDispatched: false,
      },
    });
    return { status: "input-unaffordable" };
  }

  const routeOutputLimit = modelConfig.maxOutputTokens;
  const knownRouteLimit =
    routeOutputLimit !== undefined && routeOutputLimit > 0;
  // Near the window, send the available output explicitly so the provider's
  // default (Parasail: 4096) cannot push a fitting prompt over the limit.
  let compactingOutputLimit =
    knownRouteLimit ||
    contextOutputRoom < RESERVED_OUTPUT_TOKENS ||
    affordableSummaryTokens < modelConfig.contextWindow
      ? Math.min(
          knownRouteLimit ? routeOutputLimit : contextOutputRoom,
          contextOutputRoom,
          affordableSummaryTokens,
        )
      : undefined;

  // Reserve the summary's worst case pool-wide before it is sent, like every
  // request of a turn (loop/credit-holds.ts). The balance check above sees
  // only this turn: a parallel turn, sub-agent or second tab of the same pool
  // could spend the same credits while the summary streams (U72o8f8E).
  const desiredHold = ceilTenth(
    inputCredits +
      worstCaseOutputCredits(
        budgetModel,
        compactingOutputLimit ?? contextOutputRoom,
        estimatedInputTokens,
      ),
  );
  const minimumHold = ceilTenth(
    inputCredits +
      worstCaseOutputCredits(
        budgetModel,
        minimumSummaryTokens,
        estimatedInputTokens,
      ),
  );
  let summaryHoldId: string | null = null;
  if (desiredHold > 0) {
    const reserved = await CreditRepository.reserveModelRequest(
      {
        user,
        model,
        desired: desiredHold,
        minimum: minimumHold,
        keepAlive: [...ctx.dbWriter.creditHoldIds],
      },
      logger,
      ctx.dbWriter.deps.creditsT,
      ctx.dbWriter.deps.locale,
    );
    if (!reserved.success) {
      // Fail closed: an unheld summary could spend credits another request holds.
      return {
        status: "exception",
        error: new Error(
          `Compaction credit hold unavailable: ${reserved.message}`,
        ),
      };
    }
    const {
      holdId,
      granted,
      available,
      spendable,
      reserved: held,
    } = reserved.data;
    if (holdId === null) {
      logger.info(OperationalOutcome.COMPACTING_INPUT_UNAFFORDABLE, {
        model,
        apiProvider: modelConfig.apiProvider,
        providerModel: modelConfig.providerModel,
        inputTokens: estimatedInputTokens,
        inputCredits,
        minimumSummaryTokens,
        remainingCredits: params.remainingCredits,
        poolRefusal: {
          requiredCredits: minimumHold,
          poolAvailableCredits: available,
          poolSpendableCredits: spendable,
          poolReservedCredits: held,
          activeHolderCount: reserved.data.activeHolderCount ?? null,
        },
        streamFailureEvidence: {
          threadId,
          compactingMessageId,
          streamRunId: ctx.streamRunId ?? null,
          parentStep: ctx.tokenStepCount,
          inputMessageCount: compactingMessages.length,
          messagesToCompact: messagesToCompact.length,
          providerDispatched: false,
        },
      });
      return { status: "input-unaffordable" };
    }
    summaryHoldId = holdId;
    if (granted + 1e-9 < desiredHold) {
      // Other requests hold the rest: the summary runs inside its own grant.
      // The grant covers the minimum summary, so the floor only absorbs rounding.
      compactingOutputLimit = Math.max(
        minimumSummaryTokens,
        Math.min(
          compactingOutputLimit ?? contextOutputRoom,
          affordableOutputTokens(
            budgetModel,
            granted - inputCredits,
            estimatedInputTokens,
          ),
        ),
      );
    }
  }
  const summaryHolds: readonly string[] = summaryHoldId ? [summaryHoldId] : [];
  // A summary may stream longer than a hold's TTL; keep it alive meanwhile.
  const holdKeepAlive = summaryHoldId
    ? setInterval(() => {
        void CreditRepository.extendCreditHolds(summaryHolds, logger);
      }, CREDIT_HOLD_KEEPALIVE_MS)
    : null;
  if (holdKeepAlive) {
    unrefTimer(holdKeepAlive);
  }

  const temperatureParam =
    modelConfig?.features.supportsTemperature !== false
      ? { temperature: 0.3 }
      : {};

  let compactedSummary = "";
  const completedSummary = (): string => {
    const summary = compactedSummaryWithMedia({
      summary: compactedSummary,
      isIncognito: params.isIncognito,
      storedMessages: messagesToCompact,
      modelMessages: sourceMessages,
    });
    return fileActions && summary.trim()
      ? `${summary.trimEnd()}\n\n${fileActions}`
      : summary;
  };
  let finishHandled = false;
  let lastPartType: TextStreamPart<ToolSet>["type"] | null = null;
  let reasoningDeltaCount = 0;
  let reasoningChars = 0;
  const requestStartedAt = Date.now();
  const monotonicStartedAt = performance.now();
  const openUncensoredHighReasoningModels: ReadonlySet<string> = new Set([
    ChatModelId.GLM_5_3_FLASH_UNCENSORED,
    ChatModelId.GLM_5_3_UNCENSORED,
  ]);
  const requestedReasoningEffort =
    modelConfig.apiProvider === ApiProvider.OPENUNCENSORED &&
    openUncensoredHighReasoningModels.has(modelConfig.providerModel)
      ? "high"
      : null;
  const providerTiming: CompactionProviderTiming = {
    apiProvider: modelConfig.apiProvider,
    providerModel: modelConfig.providerModel,
    estimatedInputTokens,
    inputMessageCount: compactingMessages.length,
    requestedReasoningEffort,
    elapsedMs: 0,
    preparationMs: Math.round(monotonicStartedAt - preparationStartedAt),
    summaryChars: 0,
  };
  const elapsedMs = (): number =>
    Math.round(performance.now() - monotonicStartedAt);
  const timeoutSignal = AbortSignal.timeout(COMPACTING_LLM_TIMEOUT_MS);
  const compactingSignal = AbortSignal.any([abortSignal, timeoutSignal]);
  let wireSettlement: Promise<OpenUncensoredCharge | null> | undefined;
  const settleWireCharge = (): Promise<OpenUncensoredCharge | null> => {
    wireSettlement ??= (async (): Promise<OpenUncensoredCharge | null> => {
      const settlementStartedAt = performance.now();
      const charge = await takeOpenUncensoredCharge(
        providerModel,
        "compacting",
      );
      if (charge && charge.credits > 0) {
        await ctx.dbWriter.deductAndEmitCredits({
          user,
          amount: charge.credits,
          feature: `compacting-${model}`,
          type: "model",
          model,
          apiProvider: ApiProvider.OPENUNCENSORED,
          upstreamCost: charge.upstreamCost,
          tokenUsage: charge.tokenUsage,
          providerJob: charge.providerJob,
          settlesHoldIds: summaryHolds,
        });
      }
      providerTiming.settlementMs = Math.round(
        performance.now() - settlementStartedAt,
      );
      return charge;
    })();
    return wireSettlement;
  };

  const withoutFinish = (): CompactingLLMOutcome => {
    let interruption: CompactingInterruption | null = null;
    if (compactingSignal.aborted) {
      interruption =
        timeoutSignal.aborted &&
        compactingSignal.reason === timeoutSignal.reason
          ? "compacting-deadline"
          : "outer-stream";
    } else if (lastPartType === "abort") {
      interruption = "stream-abort";
    }
    return {
      status: "no-finish",
      compactedSummary:
        interruption === null ? completedSummary() : compactedSummary,
      interruption,
      diagnostics: {
        model,
        apiProvider: modelConfig.apiProvider,
        providerModel: modelConfig.providerModel,
        streamFailureEvidence: {
          compactingMessageId,
          elapsedMs: elapsedMs(),
          timeoutMs: COMPACTING_LLM_TIMEOUT_MS,
          lastPartType,
          sdkProvider:
            typeof providerModel === "string" ? null : providerModel.provider,
          sdkModelId:
            typeof providerModel === "string"
              ? providerModel
              : providerModel.modelId,
          reasoningDeltaCount,
          reasoningChars,
          summaryChars: compactedSummary.length,
        },
      },
    };
  };

  // The route that serves the summary: the setup route, or the model's next
  // route after a refusal before any output. Billing follows it.
  let servingConfig = modelConfig;
  const summarizerModel =
    params.toolExecutionContext &&
    typeof providerModel !== "string" &&
    providerModel.specificationVersion === "v4"
      ? withRouteRefusalFailover(
          providerModel,
          modelConfig,
          {
            user,
            logger,
            toolExecutionContext: params.toolExecutionContext,
            threadId,
            source: "compaction",
          },
          (next) => {
            servingConfig = next;
            providerTiming.apiProvider = next.apiProvider;
            providerTiming.providerModel = next.providerModel;
          },
        )
      : providerModel;
  /**
   * A summary that failed before any text while the provider paused this
   * model's family (no other route took it, or the next route failed too).
   */
  const routePaused = (error: Error): CompactingLLMOutcome | null => {
    const hold =
      compactedSummary === "" ? activeFamilyHoldForModel(model) : undefined;
    return hold ? { status: "route-paused", hold, error } : null;
  };

  try {
    const streamResult = streamText({
      model: summarizerModel,
      // Do NOT pass system prompt or tools - compacting is a pure summarization
      // task that should not be influenced by skill personas, tool definitions,
      // or other system-level instructions that would bloat the context.
      messages: withSdkImageFileParts(compactingMessages),
      allowSystemInMessages: true,
      ...temperatureParam,
      // The route's own output limit, never the host default (output-token-limit.ts).
      ...(compactingOutputLimit !== undefined
        ? { maxOutputTokens: compactingOutputLimit }
        : {}),
      // OpenUncensored GLM 5.3 uses max reasoning unless requested. The
      // flagship spent 7,236 reasoning tokens before returning a 771-char summary.
      providerOptions: requestedReasoningEffort
        ? {
            [ApiProvider.OPENUNCENSORED]: {
              reasoningEffort: requestedReasoningEffort,
            },
          }
        : undefined,
      // Hard cap: a stalled provider must fail the compacting call quickly
      // (the caller aborts the stream cleanly) instead of holding the
      // thread until a network-level timeout minutes later.
      abortSignal: compactingSignal,
      onStepEnd: (step): void => {
        providerTiming.sdkProviderMs = Math.round(
          step.performance.responseTimeMs,
        );
        providerTiming.finishReason = step.finishReason;
        providerTiming.inputTokens = step.usage.inputTokens;
        providerTiming.outputTokens = step.usage.outputTokens;
        providerTiming.reasoningTokens =
          step.usage.outputTokenDetails.reasoningTokens;
      },
    });

    // Inline <think>…</think> reasoning never belongs in the summary.
    const inlineThink = new InlineThinkSplitter();
    const appendSummary = (events: InlineThinkEvent[]): void => {
      for (const event of events) {
        if (event.type === "text") {
          if (event.text.trim() !== "") {
            providerTiming.firstSummaryMs ??= elapsedMs();
          }
          compactedSummary += event.text;
          ctx.dbWriter.emitCompactingDelta(compactingMessageId, event.text);
        } else if (event.type === "reasoning-delta") {
          providerTiming.firstReasoningMs ??= elapsedMs();
          reasoningChars += event.text.length;
        }
      }
    };
    for await (const part of streamResult.fullStream) {
      lastPartType = part.type;
      if (part.type === "abort") {
        break;
      }
      if (part.type === "reasoning-delta") {
        providerTiming.firstReasoningMs ??= elapsedMs();
        reasoningDeltaCount++;
        reasoningChars += part.text.length;
      }
      if (part.type === "text-delta") {
        appendSummary(inlineThink.push(part.text));
      } else if (part.type !== "text-start") {
        appendSummary(inlineThink.flush());
      }

      if (part.type === "finish") {
        finishHandled = true;
        const [usageData, metadata, responseMeta] = await Promise.all([
          streamResult.usage,
          streamResult.providerMetadata,
          streamResult.response,
        ]);
        const inputTokens = usageData.inputTokens ?? 0;
        const outputTokens = usageData.outputTokens ?? 0;
        const totalTokens = usageData.totalTokens ?? 0;
        providerTiming.providerRequestId = extractLanguageModelRequestId(
          responseMeta,
          metadata,
        );
        const providerJob = mergeProviderJobIds([
          providerTiming.providerRequestId,
        ]);
        const { cachedInputTokens, cacheWriteTokens, hourWriteTokens } =
          readCacheUsage(
            usageData,
            metadata,
            servingConfig.providerModel.startsWith("anthropic/"),
          );
        const uncachedInputTokens = inputTokens - cachedInputTokens;

        // Empty summary is worse than no compacting — it would erase context.
        // The caller decides whether that fails the stream or is skipped.
        if (compactedSummary.trim() === "") {
          return {
            status: "empty",
            inputTokens,
            outputTokens,
            reasoningTokens:
              usageData.outputTokenDetails?.reasoningTokens ?? null,
            reasoningChars,
            finishReason: part.finishReason,
          };
        }

        // Full input + cached split: passing only the uncached count left
        // every cache-hit token of the compacting call unbilled.
        // Actual-cost models (OpenRouter) bill the call's real upstream cost.
        const wireCharge = await settleWireCharge();
        const { credits: creditCost, upstreamCost } =
          wireCharge ??
          TokenAccumulator.chargeSingleCall(
            servingConfig,
            {
              inputTokens,
              outputTokens,
              cachedInputTokens,
              cacheWriteTokens,
              hourWriteTokens,
              requestStartedAt,
              promptCountKnown: inputTokens > 0,
            },
            metadata,
            params.logger,
          );

        // DB update + TOKENS_UPDATED + CREDITS_DEDUCTED + COMPACTING_DONE
        const persistenceStartedAt = performance.now();
        await ctx.dbWriter.emitCompactingDone({
          messageId: compactingMessageId,
          threadId,
          content: completedSummary(),
          inputTokens,
          outputTokens,
          totalTokens,
          uncachedInputTokens,
          tokenUsage: { cachedInputTokens, cacheWriteTokens },
          model,
          apiProvider: servingConfig.apiProvider,
          messagesToCompact,
          user,
          creditCost,
          upstreamCost,
          providerJob,
          creditsAlreadyDeducted: wireCharge !== null,
          settlesHoldIds: summaryHolds,
          compactedAttachments: compactedAttachmentsOf(messagesToCompact),
        });
        providerTiming.persistenceMs = Math.round(
          performance.now() - persistenceStartedAt,
        );
      }

      if (part.type === "error") {
        if (!finishHandled && compactingSignal.aborted) {
          return withoutFinish();
        }
        const errorObj =
          part.error instanceof Error ? part.error : parseError(part.error);
        return (
          routePaused(errorObj) ?? { status: "stream-error", error: errorObj }
        );
      }
    }
  } catch (error) {
    if (!finishHandled && compactingSignal.aborted) {
      return withoutFinish();
    }
    const errorObj = error instanceof Error ? error : new Error(String(error));
    return routePaused(errorObj) ?? { status: "exception", error: errorObj };
  } finally {
    providerTiming.elapsedMs = elapsedMs();
    providerTiming.summaryChars = compactedSummary.length;
    try {
      await settleWireCharge();
    } finally {
      if (holdKeepAlive) {
        clearInterval(holdKeepAlive);
      }
      // The summary's debit deleted its hold. A summary that never billed
      // frees the hold here. Deleting a settled hold is a no-op.
      const releaseStartedAt = performance.now();
      await CreditRepository.releaseCreditHolds(summaryHolds, logger);
      providerTiming.releaseHoldMs = Math.round(
        performance.now() - releaseStartedAt,
      );
      ctx.turnTiming?.recordCompactionProvider(providerTiming);
    }
  }

  if (!finishHandled) {
    return withoutFinish();
  }
  return { status: "done", compactedSummary: completedSummary() };
}
