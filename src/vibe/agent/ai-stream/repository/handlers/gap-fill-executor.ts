/**
 * GapFillExecutor
 *
 * Runs modality bridge calls (vision-bridge, STT) on message attachments
 * when the active LLM doesn't natively support the attachment's modality.
 *
 * Flow:
 *   1. Iterate history messages looking for attachments that need bridging
 *   2. For each: emit GAP_FILL_STARTED, call bridge model, emit GAP_FILL_COMPLETED
 *   3. Return updated ModelMessage[] with text variants substituted in-place
 *      so the LLM receives text descriptions instead of raw files
 *
 * All bridge calls run in parallel via Promise.all for maximum throughput.
 */

import "server-only";

import type { FilePart, ImagePart, ModelMessage, TextPart } from "ai";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";

import type { ToolExecutionContext } from "../../../../core/execution-context";
import type { ChatMessage } from "../../../chat/db";
import { ChatMessageRole } from "../../../chat/enum";
import { getEnvAvailability } from "../../../env-availability";
import { IMAGE_GEN_ALIAS } from "../../../image-generation/constants";
import type { Modality } from "../../../models/enum";
import { AUDIO_GEN_TOOL_NAME } from "../../../music-generation/constants";
import { VIDEO_GEN_TOOL_NAME } from "../../../video-generation/constants";
import type { ChatModelOption } from "../../models";
import { isJsonRecord } from "../../providers/openrouter/routing";
import { reserveFixtureOrdinals } from "../../testing/fetch-cache";
import {
  attachmentIdOfPart,
  formatBridgedAttachmentText,
} from "../context/bridged-attachment";
import type { MessageDbWriter } from "../core/message-db-writer";
import type { BridgeContext } from "../core/modality-resolver";
import { ModalityResolver } from "../core/modality-resolver";
import type { AttachmentBridgeCall } from "../core/turn-timing";
import {
  BridgeCall,
  type BridgeCallResult,
  getBridgeFailReason,
  isBridgeFail,
  resolveVideoBridgeModel,
} from "./bridge-call";
import {
  type BridgeProviderTimeMeter,
  measureBridgeProviderTime,
} from "./bridge-provider-time";

/** Times one bridge call for the turn's slow-phase evidence. */
type BridgeTracker = (
  modality: Modality,
  call: () => Promise<BridgeCallResult>,
) => Promise<BridgeCallResult>;

/**
 * Run gap-fill on all messages in the history that have attachments the
 * active model cannot handle natively.
 *
 * Returns a new messages array with variant text substituted for raw files.
 * All bridge calls run in parallel.
 */
export class GapFillExecutor {
  static async runGapFill(params: {
    messages: ModelMessage[];
    /** Raw ChatMessage history (needed for attachment data + variant cache) */
    chatHistory: ChatMessage[];
    /** ID of the current user message - used directly instead of content-based lookup */
    currentUserMessageId?: string | null;
    activeModel: ChatModelOption;
    bridgeContext: BridgeContext;
    dbWriter: MessageDbWriter;
    abortSignal: AbortSignal;
    isIncognito: boolean;
    logger: EndpointLogger;
    user: JwtPayloadType;
    locale: CountryLanguage;
    /** Fixture chain of the owning stream — vision-bridge model calls bind it. */
    toolExecutionContext: ToolExecutionContext;
    /** Receives each bridge call's duration and outcome (turn timing). */
    recordBridgeCall?: (sample: AttachmentBridgeCall) => void;
  }): Promise<ModelMessage[]> {
    const {
      messages,
      chatHistory,
      currentUserMessageId,
      activeModel,
      bridgeContext,
      dbWriter,
      abortSignal,
      logger,
      user,
      locale,
    } = params;

    const availability = await getEnvAvailability();

    // Invariant bridge-call context — shared by every attachment bridge below.
    const bridge = {
      bridgeContext: {
        ...bridgeContext,
        chatModelContent: activeModel.content,
      },
      dbWriter,
      abortSignal,
      logger,
      user,
      locale,
      availability,
      toolExecutionContext: params.toolExecutionContext,
    };

    const recordBridgeCall = params.recordBridgeCall;
    const trackBridge =
      (source: AttachmentBridgeCall["source"]): BridgeTracker =>
      async (modality, call) => {
        if (!recordBridgeCall) {
          return call();
        }
        const startedAt = performance.now();
        const meter: BridgeProviderTimeMeter = {
          ms: 0,
          attempts: 0,
          byProvider: new Map(),
          providerReceipts: [],
        };
        const result = await measureBridgeProviderTime(meter, call);
        const bridgeModel =
          modality === "video"
            ? resolveVideoBridgeModel(bridge.bridgeContext, user, availability)
            : modality === "audio"
              ? ModalityResolver.resolveAudioVisionModel(
                  bridge.bridgeContext,
                  user,
                  availability,
                )
              : ModalityResolver.resolveImageVisionModel(
                  bridge.bridgeContext,
                  user,
                  availability,
                );
        const bridgeModelId: string | null = bridgeModel?.id ?? null;
        const servingReceipt = meter.providerReceipts.findLast(
          (receipt) => receipt.stage === "ok",
        );
        recordBridgeCall({
          source,
          modality,
          bridgeModel: bridgeModelId,
          ...(servingReceipt && servingReceipt.model !== bridgeModelId
            ? { servingModel: servingReceipt.model }
            : {}),
          elapsedMs: Math.round(performance.now() - startedAt),
          providerMs: meter.attempts > 0 ? Math.round(meter.ms) : undefined,
          providerMsByVendor:
            meter.attempts > 0
              ? Object.fromEntries(meter.byProvider)
              : undefined,
          providerReceipts: meter.providerReceipts.length
            ? meter.providerReceipts
            : undefined,
          outcome:
            result === null
              ? "cancelled"
              : isBridgeFail(result)
                ? "failed"
                : result
                  ? "described"
                  : "unchanged",
          ...(result !== null && isBridgeFail(result)
            ? { failReason: getBridgeFailReason(result).slice(0, 160) }
            : {}),
        });
        return result;
      };
    const trackAttachment = trackBridge("attachment");
    const trackToolMedia = trackBridge("tool-media");

    // ── Deterministic fixture ordinals for the parallel fan-out ─────────────
    // Every bridge call below fires inside Promise.all (kept for prod/dev
    // throughput), so the ORDER in which their fetches hit the fixture engine
    // is nondeterministic. We therefore enumerate the bridge jobs in a STABLE
    // order (message index, then part index), reserve one fixture ordinal per
    // job UP FRONT, and hand each racing call its own pinned ordinal via a
    // cloned toolExecutionContext. No-op outside a fixture run (reserve returns []).
    const bridgeKeys = GapFillExecutor.planBridgeKeys(messages, activeModel);
    const reserved =
      bridge.toolExecutionContext?.threadId && bridgeKeys.length > 0
        ? await reserveFixtureOrdinals(
            bridge.toolExecutionContext.threadId,
            bridgeKeys.length,
          )
        : [];
    const ordinalByKey = new Map<string, number>();
    bridgeKeys.forEach((k, i) => {
      const ord = reserved[i];
      if (ord !== undefined) {
        ordinalByKey.set(k, ord);
      }
    });
    // Clone the shared bridge context, pinning the fixture ordinal for one call.
    const pinBridge = (key: string): typeof bridge => {
      const ord = ordinalByKey.get(key);
      if (ord === undefined || !bridge.toolExecutionContext) {
        return bridge;
      }
      return {
        ...bridge,
        toolExecutionContext: {
          ...bridge.toolExecutionContext,
          fixtureOrdinal: ord,
        },
      };
    };

    const userHistory = chatHistory.filter(
      (message) => message.role === ChatMessageRole.USER,
    );
    const messageIdByAttachment = new Map<string, string | null>();
    for (const message of userHistory) {
      for (const attachment of message.metadata?.attachments ?? []) {
        const previous = messageIdByAttachment.get(attachment.id);
        // Ambiguous IDs can occur in restored history. Keep the text fallback.
        messageIdByAttachment.set(
          attachment.id,
          previous === undefined || previous === message.id ? message.id : null,
        );
      }
    }

    // Find index of the last user message in ModelMessage array so we can
    // use currentUserMessageId directly instead of a fallible content-based lookup.
    const lastUserMsgIndex = messages.reduce(
      (acc, msg, i) => (msg.role === "user" ? i : acc),
      -1,
    );

    // Process all messages in parallel
    const updated = await Promise.all(
      messages.map(async (msg, msgIndex): Promise<ModelMessage> => {
        // Only user messages can have attachments
        if (msg.role !== "user" || !Array.isArray(msg.content)) {
          return msg;
        }

        const parts = msg.content;
        const hasImages = parts.some(
          (p) => p.type === "image" && !activeModel.inputs.includes("image"),
        );
        const hasFiles = parts.some((p) => {
          if (p.type !== "file") {
            return false;
          }
          const mime =
            "mediaType" in p && typeof p.mediaType === "string"
              ? p.mediaType
              : "";
          const modality: Modality = mime.startsWith("video/")
            ? "video"
            : "audio";
          return !activeModel.inputs.includes(modality);
        });

        if (!hasImages && !hasFiles) {
          return msg;
        }

        const currentMessageId =
          msgIndex === lastUserMsgIndex ? currentUserMessageId : null;
        const messageIdFor = (part: ImagePart | FilePart): string | null => {
          if (currentMessageId) {
            return currentMessageId;
          }
          const attachmentId = attachmentIdOfPart(part);
          const ownerId = attachmentId
            ? messageIdByAttachment.get(attachmentId)
            : undefined;
          if (ownerId) {
            return ownerId;
          }

          // Older untagged parts can still be attributed by a nonempty caption.
          const text = parts.find((p) => p.type === "text")?.text;
          if (!text) {
            return null;
          }
          return (
            userHistory.find((message) => message.content === text)?.id ??
            userHistory.find(
              (message) => message.content && text.startsWith(message.content),
            )?.id ??
            null
          );
        };

        // Replace each unsupported attachment part with text variant - in
        // parallel. Each bridge call takes its pre-reserved ordinal via a
        // pinned context keyed by its STABLE (msgIndex:partIndex) coordinate.
        const newParts = await Promise.all(
          parts.map(async (part, partIndex) => {
            if (part.type === "image") {
              if (activeModel.inputs.includes("image")) {
                return part;
              }
              return GapFillExecutor.bridgeToTextPart({
                part,
                chatMessageId: messageIdFor(part),
                label: "image",
                descriptor: "vision",
                failDescriptor: "vision bridge",
                bridge: pinBridge(`p1:${msgIndex}:${partIndex}`),
                track: trackAttachment,
              });
            }

            if (part.type === "file") {
              const mime =
                "mediaType" in part && typeof part.mediaType === "string"
                  ? part.mediaType
                  : "";
              const modality: Modality = mime.startsWith("video/")
                ? "video"
                : "audio";
              if (activeModel.inputs.includes(modality)) {
                return part;
              }
              return GapFillExecutor.bridgeToTextPart({
                part,
                chatMessageId: messageIdFor(part),
                label: modality,
                descriptor: modality === "video" ? "vision" : "audio",
                failDescriptor: modality === "video" ? "video vision" : "STT",
                bridge: pinBridge(`p1:${msgIndex}:${partIndex}`),
                track: trackAttachment,
              });
            }

            return part;
          }),
        );

        const filteredParts = newParts.filter(
          (p): p is NonNullable<(typeof newParts)[number]> => p !== null,
        );
        return { ...msg, content: filteredParts };
      }),
    );

    if (abortSignal.aborted) {
      return updated;
    }

    // Pass 2: Tool-result media gap-fill
    // For image_gen / video_gen / audio_gen tool results where:
    //   - active model can't see the produced media modality, AND
    //   - text field is null/empty (shouldn't happen after FilePartHandler fix, but defensive)
    // → call vision bridge to generate a text description and substitute it in
    const MEDIA_TOOL_NAMES: ReadonlySet<string> = new Set([
      IMAGE_GEN_ALIAS,
      VIDEO_GEN_TOOL_NAME,
      AUDIO_GEN_TOOL_NAME,
    ]);

    // Build a lookup from toolCallId → ChatMessage.id for event emission
    const toolCallIdToChatMessageId = new Map<string, string>();
    for (const chatMsg of chatHistory) {
      const tc = chatMsg.metadata?.toolCall;
      if (tc && "toolCallId" in tc && typeof tc.toolCallId === "string") {
        toolCallIdToChatMessageId.set(tc.toolCallId, chatMsg.id);
      }
    }

    // Reserve Pass-2 ordinals in stable order (after all Pass-1 ordinals), same
    // deterministic-parallel-fan-out treatment as Pass 1. Enumerate first so the
    // reservation order matches the calls that actually fire.
    const p2Keys = GapFillExecutor.planToolResultKeys(
      updated,
      activeModel,
      MEDIA_TOOL_NAMES,
    );
    const p2Reserved =
      bridge.toolExecutionContext?.threadId && p2Keys.length > 0
        ? await reserveFixtureOrdinals(
            bridge.toolExecutionContext.threadId,
            p2Keys.length,
          )
        : [];
    p2Keys.forEach((k, i) => {
      const ord = p2Reserved[i];
      if (ord !== undefined) {
        ordinalByKey.set(k, ord);
      }
    });

    const updatedWithToolResults = await Promise.all(
      updated.map(async (msg, msgIndex): Promise<ModelMessage> => {
        if (msg.role !== "tool" || !Array.isArray(msg.content)) {
          return msg;
        }

        const newContent = await Promise.all(
          msg.content.map(async (part, partIndex): Promise<typeof part> => {
            if (part.type !== "tool-result") {
              return part;
            }
            if (!MEDIA_TOOL_NAMES.has(part.toolName)) {
              return part;
            }

            const outputValue =
              part.output.type === "json" || part.output.type === "error-json"
                ? part.output.value
                : undefined;
            if (!isJsonRecord(outputValue)) {
              return part;
            }

            // Normalize: FilePartHandler stores { file }, real tool APIs store { imageUrl/videoUrl/audioUrl }
            const fileUrl =
              typeof outputValue.file === "string"
                ? outputValue.file
                : typeof outputValue.imageUrl === "string"
                  ? outputValue.imageUrl
                  : typeof outputValue.videoUrl === "string"
                    ? outputValue.videoUrl
                    : typeof outputValue.audioUrl === "string"
                      ? outputValue.audioUrl
                      : undefined;
            const existingText =
              typeof outputValue.text === "string" ? outputValue.text : null;

            // If text is already populated, nothing to do
            if (existingText && existingText.trim().length > 0) {
              return part;
            }
            // If no file URL, nothing to bridge
            if (!fileUrl) {
              return part;
            }

            // Check if model can see this modality - if it can, it doesn't need text
            const modality: Modality =
              part.toolName === IMAGE_GEN_ALIAS
                ? "image"
                : part.toolName === VIDEO_GEN_TOOL_NAME
                  ? "video"
                  : "audio";
            if (activeModel.inputs.includes(modality)) {
              return part;
            }

            // Resolve chatMessageId for event emission
            const chatMessageId =
              toolCallIdToChatMessageId.get(part.toolCallId) ?? null;

            logger.debug(
              `[GapFill] Bridging null-text ${modality} tool result via vision`,
              {
                fileUrl: fileUrl.slice(0, 80),
                chatMessageId,
              },
            );

            const description = await trackToolMedia(modality, () =>
              BridgeCall.bridgeMediaUrl({
                mediaUrl: fileUrl,
                modality,
                chatMessageId,
                ...pinBridge(`p2:${msgIndex}:${partIndex}`),
              }),
            );

            if (!description) {
              return part;
            }

            // Never hand the bridge's failure sentinel to the model as if it
            // were the description: say plainly that the media was not seen.
            const text = isBridgeFail(description)
              ? `[${modality} could not be described: ${getBridgeFailReason(description)}. You have not seen this ${modality}; do not guess its content.]`
              : description;

            return {
              ...part,
              output: {
                type: "json" as const,
                value: { ...outputValue, text },
              },
            };
          }),
        );

        return { ...msg, content: newContent };
      }),
    );

    return updatedWithToolResults;
  }

  /**
   * Bridge one unsupported attachment part to a text description and wrap it in
   * an explicitly-framed text part (so the model treats it as the attachment,
   * not the user's own prose). Falls back to a "could not be processed" notice
   * when no bridge model is configured. Shared by the image and file branches.
   */
  private static async bridgeToTextPart(args: {
    part: ImagePart | FilePart;
    chatMessageId: string | null;
    /** Attachment noun shown to the model (e.g. "image", "video", "audio"). */
    label: string;
    /** Kind of description produced (e.g. "vision", "audio"). */
    descriptor: string;
    /** Missing-model wording (e.g. "vision bridge", "video vision", "STT"). */
    failDescriptor: string;
    bridge: Omit<
      Parameters<typeof BridgeCall.bridgeAttachment>[0],
      "part" | "chatMessageId"
    >;
    track: BridgeTracker;
  }): Promise<TextPart> {
    const part = args.part;
    const modality: Modality =
      part.type === "image"
        ? "image"
        : "mediaType" in part &&
            typeof part.mediaType === "string" &&
            part.mediaType.startsWith("video/")
          ? "video"
          : "audio";
    const bridgeResult = await args.track(modality, () =>
      BridgeCall.bridgeAttachment({
        part,
        chatMessageId: args.chatMessageId,
        ...args.bridge,
      }),
    );
    let fallbackText: string;
    if (bridgeResult === null) {
      // Aborted — stream is cancelled, placeholder is never shown to user
      fallbackText = `[${args.label} attachment: processing cancelled]`;
    } else if (isBridgeFail(bridgeResult)) {
      const reason = getBridgeFailReason(bridgeResult);
      fallbackText = `[${args.label} attachment: ${args.failDescriptor} model failed to process this file (${reason}). You have not seen this ${args.label}: tell the user it could not be described and do not guess its content. They can switch the vision model in settings or describe it manually.]`;
    } else {
      return {
        type: "text" as const,
        text: formatBridgedAttachmentText(
          args.label,
          args.descriptor,
          bridgeResult,
        ),
      };
    }
    return {
      type: "text" as const,
      text: fallbackText,
    };
  }

  /**
   * Enumerate the Pass-1 attachment bridge jobs in STABLE order (message index,
   * then part index), producing one `p1:<msgIndex>:<partIndex>` key per job.
   * MUST mirror the exact conditions of the Pass-1 parallel map so the reserved
   * fixture ordinals line up with the calls that actually fire.
   */
  private static planBridgeKeys(
    messages: ModelMessage[],
    activeModel: ChatModelOption,
  ): string[] {
    const keys: string[] = [];
    messages.forEach((msg, msgIndex) => {
      if (msg.role !== "user" || !Array.isArray(msg.content)) {
        return;
      }
      msg.content.forEach((part, partIndex) => {
        if (part.type === "image") {
          if (!activeModel.inputs.includes("image")) {
            keys.push(`p1:${msgIndex}:${partIndex}`);
          }
          return;
        }
        if (part.type === "file") {
          const mime =
            "mediaType" in part && typeof part.mediaType === "string"
              ? part.mediaType
              : "";
          const modality: Modality = mime.startsWith("video/")
            ? "video"
            : "audio";
          if (!activeModel.inputs.includes(modality)) {
            keys.push(`p1:${msgIndex}:${partIndex}`);
          }
        }
      });
    });
    return keys;
  }

  /**
   * Enumerate the Pass-2 tool-result media bridge jobs in STABLE order. MUST
   * mirror the exact firing conditions of the Pass-2 map (media tool, no
   * existing text, a resolvable file URL, and a modality the active model
   * cannot see) so the reserved ordinals line up with the calls that fire.
   */
  private static planToolResultKeys(
    messages: ModelMessage[],
    activeModel: ChatModelOption,
    mediaToolNames: ReadonlySet<string>,
  ): string[] {
    const keys: string[] = [];
    messages.forEach((msg, msgIndex) => {
      if (msg.role !== "tool" || !Array.isArray(msg.content)) {
        return;
      }
      msg.content.forEach((part, partIndex) => {
        if (part.type !== "tool-result" || !mediaToolNames.has(part.toolName)) {
          return;
        }
        const v =
          part.output.type === "json" || part.output.type === "error-json"
            ? part.output.value
            : undefined;
        if (!isJsonRecord(v)) {
          return;
        }
        const fileUrl =
          typeof v.file === "string"
            ? v.file
            : typeof v.imageUrl === "string"
              ? v.imageUrl
              : typeof v.videoUrl === "string"
                ? v.videoUrl
                : typeof v.audioUrl === "string"
                  ? v.audioUrl
                  : undefined;
        const existingText = typeof v.text === "string" ? v.text : null;
        if (existingText && existingText.trim().length > 0) {
          return;
        }
        if (!fileUrl) {
          return;
        }
        const modality: Modality =
          part.toolName === IMAGE_GEN_ALIAS
            ? "image"
            : part.toolName === VIDEO_GEN_TOOL_NAME
              ? "video"
              : "audio";
        if (activeModel.inputs.includes(modality)) {
          return;
        }
        keys.push(`p2:${msgIndex}:${partIndex}`);
      });
    });
    return keys;
  }
}
