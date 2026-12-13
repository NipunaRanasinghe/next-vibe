/**
 * Message context pipeline — budget stage (token estimation, compacting
 * decision/partition, last-resort truncation).
 */

import "server-only";

import type { ModelMessage, streamText } from "ai";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import type { EndpointLogger } from "next-vibe/logger/types";

import type { ToolExecutionContext } from "../../../../core/execution-context";
import type { DefaultFolderId } from "../../../../core/execution-context";
import type { ChatMessage, MessageMetadata } from "../../../chat/db";
import { ChatMessageRole } from "../../../chat/enum";
import type { ChatModelOption } from "../../models";
import {
  COMPACT_TRIGGER,
  COMPACT_TRIGGER_PERCENTAGE,
  getCompactTriggerCap,
} from "../core/constants";
import {
  estimateModelMessageTokens,
  estimateSystemPromptTokens,
} from "../core/token-estimator";
import { toAiSdkMessages } from "./convert";
import { buildCurrentUserChatMessage, fetchBranchMessages } from "./history";

/**
 * Result of compacting check
 */
interface CompactingCheckResult {
  shouldCompact: boolean;
  /** True when totalTokens already exceeds the model's hard context window (emergency). */
  isEmergencyCompact: boolean;
  totalTokens: number;
  /** Model's hard context window (tokens). */
  modelContextWindow: number;
  branchMessages: ChatMessage[]; // All messages from parent up to (including) last compacting
  messagesToCompact: ChatMessage[]; // Messages after last compacting that need compacting
  currentUserMessage: ChatMessage | null;
  lastCompactingMessage: ChatMessage | null;
  /** Set when the most recent compacting message in the branch failed or was interrupted. */
  failedCompactingMessage: ChatMessage | null;
}

export function estimateLatestUserMessageTokens(
  messages: ModelMessage[],
): number {
  const latestUser = messages.findLast((message) => message.role === "user");
  return latestUser ? estimateModelMessageTokens([latestUser]) : 0;
}

/**
 * Output tokens reserved on every call. Providers count the requested output
 * against the window: Parasail rejected 61,441 prompt tokens on a 65,536
 * UncensoredLM window because it adds its default 4,096 output tokens
 * ("a total of at least 65537 tokens", prod 2026-12-08 01:10, kvbl1v).
 */
export const RESERVED_OUTPUT_TOKENS = 4096;

/** Estimated tokens for the system prompt plus the tool schemas. */
export function estimatePromptOverheadTokens(
  systemPrompt: string,
  tools: Parameters<typeof streamText>[0]["tools"],
): number {
  const toolsTokens = tools ? Math.ceil(JSON.stringify(tools).length / 2.5) : 0;
  return estimateSystemPromptTokens(systemPrompt) + toolsTokens;
}

/**
 * Whether `promptTokens` (messages + system prompt + tools) plus the reserved
 * output can fit the model's window. A call that does not fit can only be
 * rejected by the provider, so the stream refuses it before the call.
 */
export function promptFitsContextWindow(
  promptTokens: number,
  modelContextWindow: number,
  reservedOutputTokens = RESERVED_OUTPUT_TOKENS,
): boolean {
  return promptTokens + reservedOutputTokens <= modelContextWindow;
}

// ─── Stage: budget (token estimate, compacting decision/partition, truncate) ───
// Token estimation + compacting decision/partition live in shouldTriggerCompacting
// (orchestrator below). This stage owns the last-resort hard truncation.

/**
 * Hard-truncate a ModelMessage[] to fit within modelContextWindow.
 *
 * Strategy:
 * - System messages (role === "system") are always kept.
 * - The most recent user message is always kept.
 * - Oldest non-system messages are dropped first until the estimated
 *   token count fits inside (modelContextWindow - systemTokens - toolsTokens - reservedOutputTokens).
 *
 * systemPrompt and tools are included in the overhead calculation so the
 * message budget is accurate - without them the truncation underestimates
 * how many tokens will actually be sent to the API.
 *
 * This is a last-resort safety net - compacting should have prevented
 * overflow, but a single enormous conversation turn can still exceed limits.
 */
export function truncateToContextWindow(
  messages: ModelMessage[],
  modelContextWindow: number,
  logger: EndpointLogger,
  systemPrompt: string,
  tools: Parameters<typeof streamText>[0]["tools"],
  /** Model id, logged so an over-budget call can be matched to its provider. */
  model: string,
  /** Tokens to reserve for model output (the providers' default request). */
  reservedOutputTokens = RESERVED_OUTPUT_TOKENS,
): ModelMessage[] {
  const systemTokens = estimateSystemPromptTokens(systemPrompt);
  const toolsTokens =
    estimatePromptOverheadTokens(systemPrompt, tools) - systemTokens;
  const overhead = systemTokens + toolsTokens + reservedOutputTokens;
  const limit = Math.max(modelContextWindow - overhead, 0);

  const currentTokens = estimateModelMessageTokens(messages);
  if (currentTokens <= limit) {
    return messages;
  }

  // Which message is the big one (a pasted document / file text in the last
  // user turn cannot be dropped and decides whether the call can fit at all).
  let largestIndex = -1;
  let largestTokens = 0;
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    if (!msg) {
      continue;
    }
    const msgTokens = estimateModelMessageTokens([msg]);
    if (msgTokens > largestTokens) {
      largestTokens = msgTokens;
      largestIndex = i;
    }
  }

  // Partition: system messages + last user message are protected
  const systemIndices = new Set<number>();
  let lastUserIndex = -1;
  for (let i = 0; i < messages.length; i++) {
    if (messages[i]?.role === "system") {
      systemIndices.add(i);
    } else if (messages[i]?.role === "user") {
      lastUserIndex = i;
    }
  }
  if (lastUserIndex >= 0) {
    systemIndices.add(lastUserIndex);
  }

  // Build mutable list of droppable indices (oldest non-system first)
  const droppable: number[] = [];
  for (let i = 0; i < messages.length; i++) {
    if (!systemIndices.has(i)) {
      droppable.push(i);
    }
  }

  const dropped = new Set<number>();
  let tokens = currentTokens;

  for (const idx of droppable) {
    if (tokens <= limit) {
      break;
    }
    const msg = messages[idx];
    if (!msg) {
      continue;
    }
    const msgTokens = estimateModelMessageTokens([msg]);
    dropped.add(idx);
    tokens -= msgTokens;
  }

  const truncated: ModelMessage[] = [];
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    if (!dropped.has(i) && msg) {
      truncated.push(msg);
    }
  }

  // One row per truncation, carrying the input and the outcome. It used to
  // be two warns ("... - truncating" and "Truncation complete"), so a single
  // over-budget turn produced two error-log rows and the outcome sat under a
  // message that read like success (prod 2026-11-27 19:42: a 3.5 MB text
  // attachment, ~743k estimated tokens for a 32k model, 0 droppable).
  const stillOverLimit = tokens > limit;
  const largestContent = messages[largestIndex]?.content;
  const latestUserIsLargest =
    lastUserIndex >= 0 && lastUserIndex === largestIndex;
  const latestUserTextLengths =
    stillOverLimit && latestUserIsLargest
      ? typeof largestContent === "string"
        ? [largestContent.length]
        : largestContent?.flatMap((part) =>
            part.type === "text" ? [part.text.length] : [],
          )
      : undefined;
  // Dropping the oldest messages until the estimate fits is the designed
  // context management and the turn proceeds with a fitting prompt: a counted
  // outcome. Only a prompt that still overflows after every droppable message
  // is gone stays a warning (the provider decides, or the pre-call refusal).
  const log = (
    message: string,
    meta: Parameters<EndpointLogger["info"]>[1],
  ): void => {
    if (stillOverLimit) {
      logger.warn(message, meta);
    } else {
      logger.info(message, meta);
    }
  };
  log(
    stillOverLimit
      ? "[Truncation] Protected messages still exceed the context window"
      : OperationalOutcome.CONTEXT_OLDER_MESSAGES_DROPPED,
    {
      model,
      largestMessageRole: messages[largestIndex]?.role ?? null,
      largestMessageTokens: largestTokens,
      estimatedTokens: currentTokens,
      systemTokens,
      toolsTokens,
      overhead,
      limit,
      modelContextWindow,
      reservedOutputTokens,
      messageCount: messages.length,
      droppedCount: dropped.size,
      remainingCount: truncated.length,
      estimatedTokensAfter: tokens,
      // Only system messages + the last user message left (they are never
      // dropped) and the estimate still exceeds the limit. The stream's
      // pre-call check refuses such a turn (promptFitsContextWindow); the
      // mid-stream path still sends it and the provider decides.
      protectedCount: systemIndices.size,
      stillOverLimit,
      refusalDetail: {
        overBudgetTokens: Math.max(0, tokens - limit),
        largestMessageProtected: systemIndices.has(largestIndex),
        largestContentTypes: Array.isArray(largestContent)
          ? [...new Set(largestContent.map((part) => part.type))]
          : typeof largestContent,
        latestUserIsLargest,
        ...(latestUserTextLengths
          ? {
              latestUserTextChars: latestUserTextLengths.reduce(
                (total, length) => total + length,
                0,
              ),
              latestUserTextPartCount: latestUserTextLengths.length,
            }
          : {}),
      },
    },
  );

  return truncated;
}

interface ShouldTriggerCompactingParams {
  threadId: string;
  currentUserMessageId: string | null;
  currentUserContent?: string; // Content of the current user message
  currentUserRole?: ChatMessageRole; // Role of the current user message
  currentUserMetadata?: MessageMetadata | null; // Metadata of the current user message
  userId?: string; // User ID for the current message
  parentMessageId: string | null | undefined;
  isIncognito: boolean;
  messageHistory?: ChatMessage[]; // For incognito mode
  systemPrompt: string;
  tools: Parameters<typeof streamText>[0]["tools"];
  modelConfig: ChatModelOption;
  timezone: string;
  rootFolderId: DefaultFolderId;
  locale: CountryLanguage;
  logger: EndpointLogger;
  /** Per-user compact trigger override (cascade resolved in stream-setup). Falls back to COMPACT_TRIGGER. */
  compactTrigger?: number;
  /** Fixture chain of the stream — the estimation pass converts messages
   *  (attachment downloads) and must record/replay like every other call. */
  toolExecutionContext: ToolExecutionContext;
}

/**
 * Check if history compacting should be triggered
 * Fetches ONLY the branch messages (server DB or incognito storage)
 */
export async function shouldTriggerCompacting(
  params: ShouldTriggerCompactingParams,
): Promise<CompactingCheckResult> {
  const {
    threadId,
    currentUserMessageId,
    currentUserContent,
    currentUserRole,
    currentUserMetadata,
    userId,
    parentMessageId,
    isIncognito,
    messageHistory,
    systemPrompt,
    tools,
    modelConfig,
    timezone,
    rootFolderId,
    logger,
    compactTrigger,
    toolExecutionContext,
  } = params;

  // Step 1: Get branch messages (server DB or incognito storage)
  const branchMessages = await fetchBranchMessages({
    threadId,
    parentMessageId,
    isIncognito,
    messageHistory,
    logger,
  });

  logger.debug("[Compacting] Fetched branch messages", {
    branchMessageCount: branchMessages.length,
    isIncognito,
  });

  // Step 2: Find last compacting message in the branch (successful or failed)
  const lastCompactingMessage =
    branchMessages
      .toReversed()
      .find((m) => m.metadata?.isCompacting === true) ?? null;

  // Detect if the most recent compacting message failed (stream error or interruption).
  // A failed compacting has isCompacting=true but compactingFailed=true and no content.
  const failedCompactingMessage =
    lastCompactingMessage?.metadata?.compactingFailed === true
      ? lastCompactingMessage
      : null;

  // Step 3: Get messages to compact (everything after last SUCCESSFUL compacting, excluding current user message).
  // If the last compacting failed, treat it as if it doesn't exist - use the previous successful one.
  const lastSuccessfulCompactingMessage = failedCompactingMessage
    ? (branchMessages
        .toReversed()
        .find(
          (m) =>
            m.metadata?.isCompacting === true && !m.metadata.compactingFailed,
        ) ?? null)
    : lastCompactingMessage;

  let messagesToCompact: ChatMessage[];
  if (lastSuccessfulCompactingMessage) {
    messagesToCompact = branchMessages.filter(
      (m) =>
        m.createdAt > lastSuccessfulCompactingMessage.createdAt &&
        !m.metadata?.isCompacting &&
        m.id !== currentUserMessageId,
    );
  } else {
    messagesToCompact = branchMessages.filter(
      (m) => !m.metadata?.isCompacting && m.id !== currentUserMessageId,
    );
  }

  // Step 4: Create current user message from provided data
  // The user message hasn't been created in DB yet, so we construct it from the data
  const currentUserMessage =
    currentUserMessageId && currentUserContent
      ? buildCurrentUserChatMessage({
          id: currentUserMessageId,
          threadId,
          parentId: parentMessageId || null,
          role: currentUserRole ?? ChatMessageRole.USER,
          content: currentUserContent,
          metadata: currentUserMetadata || null,
          authorId: userId || null,
        })
      : null;

  logger.debug("[Compacting] Created current user message", {
    hasCurrentUserMessage: !!currentUserMessage,
    currentUserMessageId,
    currentUserContentLength: currentUserContent?.length ?? 0,
    currentUserRole,
  });

  // Step 5: Calculate tokens for FULL context that would be sent to API
  // This includes: system prompt + tools + last compacting message + messages to compact + current user message
  const messagesForTokenCount: ChatMessage[] = [];

  // Add last SUCCESSFUL compacting message (if exists) - this is the context baseline
  if (lastSuccessfulCompactingMessage) {
    messagesForTokenCount.push(lastSuccessfulCompactingMessage);
  }

  // Add messages to compact
  messagesForTokenCount.push(...messagesToCompact);

  // Add current user message
  if (currentUserMessage) {
    messagesForTokenCount.push(currentUserMessage);
  }

  // Convert DB ChatMessage[] → ModelMessage[] (same transformation MessageConverter
  // performs before sending to the AI) so token estimation matches actual API usage.
  const aiSdkMessages = await toAiSdkMessages(
    messagesForTokenCount,
    logger,
    timezone,
    rootFolderId,
    modelConfig,
    undefined,
    toolExecutionContext,
  );
  const systemTokens = estimateSystemPromptTokens(systemPrompt);
  const toolsTokens = tools ? Math.ceil(JSON.stringify(tools).length / 2.5) : 0;
  const totalTokens =
    systemTokens + toolsTokens + estimateModelMessageTokens(aiSdkMessages);

  // Calculate dynamic trigger based on model's context window
  const modelContextLimit = getCompactTriggerCap(modelConfig.contextWindow);
  const absoluteTrigger = compactTrigger ?? COMPACT_TRIGGER;
  // MAX_SAFE_INTEGER is the sentinel for "compacting disabled" (revival streams,
  // disableCompacting flag). Skip both the regular trigger and the emergency threshold.
  const compactingDisabled = absoluteTrigger === Number.MAX_SAFE_INTEGER;
  const effectiveTrigger = compactingDisabled
    ? Number.MAX_SAFE_INTEGER
    : Math.min(absoluteTrigger, modelContextLimit);

  // Emergency threshold: if we're already at/above 85% of the hard context window,
  // force compacting regardless of the user's effectiveTrigger setting.
  // This prevents the "238K tokens to a 131K model" class of API errors.
  const emergencyThreshold = Math.floor(modelConfig.contextWindow * 0.85);
  const isEmergencyCompact =
    !compactingDisabled && totalTokens >= emergencyThreshold;

  // Nothing to summarize → never compact. System prompt + tools alone can
  // cross a low trigger on a brand-new thread; compacting then summarized an
  // empty history into a ROOT compacting node above the first user message
  // ("No substantive conversation content...") and billed a pointless call.
  const shouldCompact =
    messagesToCompact.length > 0 &&
    (isEmergencyCompact || totalTokens >= effectiveTrigger);

  logger.debug("[Compacting] Token calculation", {
    totalTokens,
    compactTriggerAbsolute: absoluteTrigger,
    compactTriggerPercentage: COMPACT_TRIGGER_PERCENTAGE,
    modelContextWindow: modelConfig.contextWindow,
    modelContextLimit,
    effectiveTrigger,
    emergencyThreshold,
    isEmergencyCompact,
    shouldCompact,
    messagesToCompactCount: messagesToCompact.length,
    lastCompactingMessageId: lastCompactingMessage?.id ?? null,
    lastCompactingTokens: lastCompactingMessage?.content?.length
      ? Math.ceil(lastCompactingMessage.content.length / 4)
      : 0,
    currentUserMessageTokens: currentUserMessage?.content?.length
      ? Math.ceil(currentUserMessage.content.length / 4)
      : 0,
    systemPromptTokens: Math.ceil(systemPrompt.length / 4),
    toolsTokens: tools ? Math.ceil(JSON.stringify(tools).length / 4) : 0,
  });

  return {
    shouldCompact,
    isEmergencyCompact,
    totalTokens,
    modelContextWindow: modelConfig.contextWindow,
    branchMessages,
    messagesToCompact,
    currentUserMessage,
    lastCompactingMessage: lastSuccessfulCompactingMessage,
    failedCompactingMessage,
  };
}
