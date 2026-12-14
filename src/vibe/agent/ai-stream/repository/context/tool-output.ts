/**
 * Message context pipeline — shape-tool-results stage (media-aware
 * buildToolResultOutput).
 */

import "server-only";

import type { JSONValue } from "ai";
import type { WidgetData } from "next-vibe/core/utils/json";
import { EXECUTE_TOOL_ALIAS } from "next-vibe/execute-tool/constants";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { mediaMarkdownLink } from "../../../chat/storage/storage-url";
import { fetchStorageFileAsBase64 } from "../../../chat/storage/url-utils";
import { truncateFetchUrlContent } from "../../../fetch-url-content/content-preview";
import { stripInlineImageData } from "../../../fetch-url-content/inline-image-data";
import { IMAGE_GEN_ALIAS } from "../../../image-generation/constants";
import type { Modality } from "../../../models/enum";
import { ApiProvider } from "../../../models/models";
import { AUDIO_GEN_TOOL_NAME } from "../../../music-generation/constants";
import { VIDEO_GEN_TOOL_NAME } from "../../../video-generation/constants";
import type { ChatModelOption } from "../../models";
import { resolveImageMediaType } from "./image-media-type";

// ─── Stage: shape tool results (media-aware buildToolResultOutput) ───

/**
 * Strip internal `$ref: "#/definitions/…"` keys from arbitrary JSON, and
 * convert Date objects to ISO strings. Tool results (e.g. tool-help returning
 * execute-tool's parameter schema) can embed these refs; some providers (Gemini)
 * reject them. Drizzle timestamp columns return Date objects which fail ai@7's
 * jsonValueSchema (Date is not a valid JSON primitive).
 */
function sanitizeToolResult(value: WidgetData): JSONValue {
  if (value === null || value === undefined) {
    return null;
  }
  // Date objects from Drizzle — convert to ISO string
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === "string") {
    // Stored page text from before fetch-url-content stripped inline images:
    // NanoGPT rejects text-only models when the prompt contains one.
    return value.includes("data:image/") ? stripInlineImageData(value) : value;
  }
  if (typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeToolResult);
  }
  const result: Record<string, JSONValue> = {};
  for (const [k, v] of Object.entries(value)) {
    if (
      v === undefined ||
      (k === "$ref" && typeof v === "string" && v.startsWith("#/definitions/"))
    ) {
      continue;
    }
    result[k] = sanitizeToolResult(v);
  }
  return result;
}

/**
 * Legacy incognito results inlined the media as a data: URI. Never let that
 * string into the model context verbatim — a single image is hundreds of
 * thousands of tokens and blows the context window.
 */
function safeUrl(url: string | undefined): string | undefined {
  return url?.startsWith("data:") ? "[inline media omitted]" : url;
}

/** Fields the media branch rebuilds itself (URL fields, text, type, cost). */
const MEDIA_RESULT_REBUILT_KEYS = new Set([
  "file",
  "imageUrl",
  "videoUrl",
  "audioUrl",
  "text",
  "mediaType",
  "creditCost",
]);

/**
 * Every other field of a media tool result (durationSeconds, dimensions,
 * model, ...), kept so the model reads in later turns what it read live.
 * Rebuilding only URL/text/type/cost made a music result lose its
 * durationSeconds in history, and the model then flagged its own earlier
 * (correct) report as fabricated. Inline data URIs stay out.
 */
function mediaResultExtraFields(
  mediaResult: WidgetData | undefined,
): Record<string, JSONValue> {
  const extras: Record<string, JSONValue> = {};
  if (
    mediaResult === null ||
    mediaResult === undefined ||
    typeof mediaResult !== "object" ||
    Array.isArray(mediaResult) ||
    mediaResult instanceof Date
  ) {
    return extras;
  }
  for (const [key, value] of Object.entries(mediaResult)) {
    if (MEDIA_RESULT_REBUILT_KEYS.has(key) || value === undefined) {
      continue;
    }
    extras[key] =
      typeof value === "string"
        ? (safeUrl(value) ?? value)
        : sanitizeToolResult(value);
  }
  return extras;
}

/**
 * Can this model actually SEE an image placed inside a tool result?
 *
 * Needs both: a model that takes the modality, and a provider transport that
 * maps tool-result media parts to real media. Only the OpenRouter provider
 * does (`mapToolResultContentParts`). The OpenAI-compatible chat converter
 * behind the prompt-engineered providers (Venice, NanoGPT, Uncensored.ai,
 * FreedomGPT, Gab) and the Claude Code bridge JSON.stringify a `content`
 * tool output, so every image-data part became base64 TEXT in the prompt:
 * two generated PNGs in history sent Venice a 14.6M-character prompt
 * (context_length_exceeded). Those providers get the URL + text instead.
 */
export function toolResultCarriesMedia(
  modelConfig: ChatModelOption | undefined,
  modality: Modality,
): boolean {
  return (
    modelConfig?.apiProvider === ApiProvider.OPENROUTER &&
    (modelConfig.inputs?.includes(modality) ?? false)
  );
}

type ShapedToolResultContentPart =
  | { type: "text"; text: string }
  | {
      type: "file";
      data: { type: "data"; data: string };
      mediaType: string;
    };

function toToolResultImagePart(
  data: string,
  mediaType: string,
): ShapedToolResultContentPart {
  return {
    type: "file",
    data: { type: "data", data },
    mediaType,
  };
}

type ShapedToolResultOutput =
  | {
      type: "json";
      value: JSONValue;
    }
  | {
      type: "content";
      value: ShapedToolResultContentPart[];
    };

const toolJson = z.json();
const storedContentPartSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({
    type: z.literal("file"),
    data: z.object({ type: z.literal("data"), data: z.string() }),
    mediaType: z.string(),
  }),
  z.object({
    type: z.literal("image-data"),
    data: z.string(),
    mediaType: z.string(),
  }),
]);
const liveMediaParts = z.array(storedContentPartSchema);

function isResultRecord(
  value: WidgetData,
): value is Record<string, WidgetData> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    !(value instanceof Date)
  );
}

/** Older fetch-url query misses stored the full page in the tool history. */
function limitStoredFetchUrlResult(value: WidgetData): WidgetData {
  if (!isResultRecord(value)) {
    return value;
  }
  const wrapped = isResultRecord(value.result);
  const payload = wrapped ? value.result : value;
  if (
    !isResultRecord(payload) ||
    payload.success !== true ||
    typeof payload.fetchedUrl !== "string" ||
    typeof payload.statusCode !== "number" ||
    typeof payload.truncated !== "boolean" ||
    typeof payload.content !== "string"
  ) {
    return value;
  }
  const preview = truncateFetchUrlContent(payload.content);
  if (!preview.truncated) {
    return value;
  }
  const bounded = { ...payload, ...preview };
  return wrapped ? { ...value, result: bounded } : bounded;
}

/**
 * The executor can nest an already-shaped screenshot in its result envelope.
 * Without toModelOutput, the SDK wraps that envelope in JSON and sends every
 * byte as text. Apply the history media rules to inline live results only.
 */
export async function liveExecuteToolOutput(
  result: WidgetData,
  model: ChatModelOption,
  logger: EndpointLogger,
): Promise<ShapedToolResultOutput | { type: "text"; value: string }> {
  if (typeof result === "string") {
    return { type: "text", value: result };
  }
  if (isResultRecord(result)) {
    const inner = isResultRecord(result.result) ? result.result : result;
    const file = inner.file ?? inner.imageUrl;
    const content =
      inner.type === "content" && liveMediaParts.safeParse(inner.value);
    if (
      (content &&
        content.success &&
        content.data.some(
          (part) => part.type === "file" || part.type === "image-data",
        )) ||
      (typeof file === "string" && file.startsWith("data:image/"))
    ) {
      // Pass only the selected payload. External URLs never need downloading
      // to normalize an inline result.
      const shaped = await buildToolResultOutput(
        logger,
        inner,
        undefined,
        model,
      );
      if (inner !== result) {
        const envelope = Object.fromEntries(
          Object.entries(result).filter(([key]) => key !== "result"),
        );
        if (Object.keys(envelope).length > 0) {
          if (shaped.type === "content") {
            return {
              type: "content",
              value: [
                ...shaped.value,
                { type: "text", text: JSON.stringify(envelope) },
              ],
            };
          }
          return {
            type: "json",
            value: toolJson.parse(
              JSON.parse(JSON.stringify({ ...envelope, result: shaped.value })),
            ),
          };
        }
      }
      return shaped;
    }
  }
  // Match the SDK's ordinary JSON result, including Date and undefined.
  return {
    type: "json",
    value: toolJson.parse(
      JSON.parse(JSON.stringify(limitStoredFetchUrlResult(result) ?? null)),
    ),
  };
}

/**
 * Build tool result output, detecting ContentResponse to pass images to the AI model
 * When the result contains a ContentResponse (with isContentResponse marker),
 * we use the AI SDK's `type: 'content'` format with `media` parts so the
 * model can actually "see" images (e.g. screenshots from browser tools).
 *
 * For media tool results (image_gen / video_gen / audio_gen) applies modality-aware logic:
 * - Model supports the media modality → pass file URL (model can see it natively)
 * - Model does not support it → pass only text description (gap-fill ensures text is populated)
 */
const contentBlockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({
    type: z.literal("image"),
    data: z.string(),
    mimeType: z.string(),
  }),
  z.object({
    type: z.literal("image_url"),
    url: z.string(),
    mimeType: z.string().optional(),
  }),
]);

const MEDIA_TOOL_NAMES: ReadonlySet<string> = new Set([
  IMAGE_GEN_ALIAS,
  VIDEO_GEN_TOOL_NAME,
  AUDIO_GEN_TOOL_NAME,
]);

export async function buildToolResultOutput(
  logger: EndpointLogger,
  result: WidgetData | undefined,
  toolName?: string,
  modelConfig?: ChatModelOption,
  isCurrentTurn?: boolean,
  /** Fixture-aware fetch for media downloads; defaults to live fetch. */
  // oxlint-disable-next-line restricted/restricted-syntax -- live-fetch default for callers without a fixture chain
  fetchImpl: typeof globalThis.fetch = fetch,
): Promise<ShapedToolResultOutput> {
  // Check if result is a ContentResponse (stored as JSON with marker fields)
  if (
    result &&
    typeof result === "object" &&
    !Array.isArray(result) &&
    "isContentResponse" in result &&
    "content" in result &&
    Array.isArray(result.content)
  ) {
    const blocks = result.content.flatMap((raw) => {
      const parsed = contentBlockSchema.safeParse(raw);
      return parsed.success ? [parsed.data] : [];
    });
    const modelSupportsImages = toolResultCarriesMedia(modelConfig, "image");
    const contentParts: ShapedToolResultContentPart[] = [];

    for (const block of blocks) {
      if (block.type === "text") {
        contentParts.push({ type: "text", text: block.text });
      } else if (block.type === "image" && modelSupportsImages) {
        contentParts.push(
          toToolResultImagePart(
            block.data,
            resolveImageMediaType(block.data, block.mimeType),
          ),
        );
      } else if (block.type === "image_url") {
        if (isCurrentTurn && modelSupportsImages) {
          // Current turn: fetch base64 on-demand so the model can see the image
          const base64 = await fetchStorageFileAsBase64(
            block.url,
            undefined,
            fetchImpl,
          );
          if (base64) {
            contentParts.push(
              toToolResultImagePart(
                base64,
                resolveImageMediaType(base64, block.mimeType),
              ),
            );
          } else {
            logger.error("[MessageConverter] Failed to fetch image_url block", {
              url: block.url,
            });
            contentParts.push({
              type: "text",
              text: `[image: ${block.url}]`,
            });
          }
        } else if (modelSupportsImages) {
          // History turn: stub with URL + hint — model can re-examine via view_image
          contentParts.push({
            type: "text",
            text: `[image: ${block.url}] — use view_image tool to re-examine`,
          });
        } else {
          contentParts.push({ type: "text", text: `[image: ${block.url}]` });
        }
      }
    }

    if (contentParts.length > 0) {
      return { type: "content", value: contentParts };
    }
    // Only image blocks but model can't see images — minimal placeholder.
    return {
      type: "json",
      value: { status: "screenshot_taken" },
    };
  }

  // Detect a stored ToolResultOutput `{ type: "content", value: [...] }` written
  // by executor.ts when running on the AI platform. Pass it through directly so
  // file/image parts remain as structured content instead of being re-wrapped as JSON text.
  // Upgrade legacy stored `image-data` parts to AI SDK v6 `file` parts so old
  // thread history does not emit AISDK_DEP_TOOL_RESULT_IMAGE_DATA.
  if (
    result &&
    typeof result === "object" &&
    !Array.isArray(result) &&
    "type" in result &&
    result.type === "content" &&
    "value" in result &&
    Array.isArray(result.value)
  ) {
    const modelSupportsImages = toolResultCarriesMedia(modelConfig, "image");
    const parts: ShapedToolResultContentPart[] = [];
    for (const raw of result.value) {
      const parsed = storedContentPartSchema.safeParse(raw);
      if (!parsed.success) {
        continue;
      }
      if (parsed.data.type === "text") {
        parts.push(parsed.data);
      } else if (modelSupportsImages) {
        parts.push(
          parsed.data.type === "image-data"
            ? toToolResultImagePart(parsed.data.data, parsed.data.mediaType)
            : parsed.data,
        );
      }
    }
    if (parts.length > 0) {
      return {
        type: "content",
        value: parts,
      };
    }
    return { type: "json", value: { status: "screenshot_taken" } };
  }

  // Media tool result modality-aware handling:
  // image_gen / video_gen / audio_gen results carry { file, text, mediaType, creditCost }
  // The model should see the file only if it natively supports that modality;
  // otherwise it sees only the text description (gap-fill guarantees text is populated).
  //
  // Results may arrive in two shapes:
  // 1. Direct call: toolName = "generate_image", result = { imageUrl, creditCost }
  // 2. Via execute-tool: toolName = "execute-tool", result = { result: { imageUrl, creditCost } }
  // We detect both by checking shape after optional unwrapping of the execute-tool `result` key.
  // Unwrap execute-tool wrapper: { result: { imageUrl, ... } } → { imageUrl, ... }
  let effectiveResult = result;
  if (
    toolName === EXECUTE_TOOL_ALIAS &&
    result &&
    typeof result === "object" &&
    !Array.isArray(result) &&
    "result" in result &&
    typeof result.result === "object" &&
    result.result !== null &&
    !Array.isArray(result.result)
  ) {
    effectiveResult = result.result;
  }

  // Detect media result by shape (imageUrl/videoUrl/audioUrl/file) or by tool name
  const isMediaByName =
    toolName !== undefined && MEDIA_TOOL_NAMES.has(toolName);
  const isMediaByShape =
    effectiveResult !== null &&
    effectiveResult !== undefined &&
    typeof effectiveResult === "object" &&
    !Array.isArray(effectiveResult) &&
    ("imageUrl" in effectiveResult ||
      "videoUrl" in effectiveResult ||
      "audioUrl" in effectiveResult ||
      "file" in effectiveResult);

  if (
    (isMediaByName || isMediaByShape) &&
    effectiveResult &&
    typeof effectiveResult === "object" &&
    !Array.isArray(effectiveResult) &&
    !(effectiveResult instanceof Date)
  ) {
    const mediaResult = {
      file:
        typeof effectiveResult.file === "string"
          ? effectiveResult.file
          : undefined,
      imageUrl:
        typeof effectiveResult.imageUrl === "string"
          ? effectiveResult.imageUrl
          : undefined,
      videoUrl:
        typeof effectiveResult.videoUrl === "string"
          ? effectiveResult.videoUrl
          : undefined,
      audioUrl:
        typeof effectiveResult.audioUrl === "string"
          ? effectiveResult.audioUrl
          : undefined,
      text:
        typeof effectiveResult.text === "string" ||
        effectiveResult.text === null
          ? effectiveResult.text
          : undefined,
      mediaType:
        typeof effectiveResult.mediaType === "string"
          ? effectiveResult.mediaType
          : undefined,
      creditCost:
        typeof effectiveResult.creditCost === "number"
          ? effectiveResult.creditCost
          : undefined,
    };

    // Normalize: generate_image/video/music return { imageUrl / videoUrl / audioUrl }
    // while FilePartHandler (native Gemini gen) stores { file }.
    // Resolve the canonical file URL from whichever field is present.
    const fileUrl =
      mediaResult.file ??
      mediaResult.imageUrl ??
      mediaResult.videoUrl ??
      mediaResult.audioUrl;

    const isInlineData = fileUrl?.startsWith("data:") ?? false;

    // If neither format has a media URL, fall through to generic JSON passthrough.
    if (!fileUrl && !mediaResult.text) {
      return { type: "json", value: sanitizeToolResult(result ?? null) };
    }

    // Determine which modality this tool produces — detect by tool name first,
    // then fall back to field presence (handles execute-tool wrapped results).
    const modality: Modality =
      toolName === IMAGE_GEN_ALIAS ||
      mediaResult.imageUrl !== undefined ||
      mediaResult.file !== undefined
        ? "image"
        : toolName === VIDEO_GEN_TOOL_NAME || mediaResult.videoUrl !== undefined
          ? "video"
          : "audio";

    const modelCanSee = toolResultCarriesMedia(modelConfig, modality);

    // Ready-to-paste link for own storage files (models that rebuild it from
    // the bare URL drop the /files segment). Undefined for anything else.
    const markdownLink =
      fileUrl === undefined || isInlineData
        ? null
        : mediaMarkdownLink(fileUrl, modality);
    const markdownLinkField = markdownLink ? { markdownLink } : {};

    if (modelCanSee && fileUrl) {
      // Model supports this modality - fetch + base64 encode the file so the model
      // can actually see the generated media (passing a URL string as JSON doesn't
      // let the model see the image). Same pattern as user attachments and assistant
      // generatedMedia handling.
      if (modality === "image") {
        const base64Data = isInlineData
          ? (fileUrl?.split(",")[1] ?? null)
          : await fetchStorageFileAsBase64(fileUrl, undefined, fetchImpl);
        if (base64Data) {
          // generate_image results carry no mediaType: never assume PNG, the
          // provider 400s when the declared type does not match the bytes.
          const inlineMediaType = isInlineData
            ? /^data:([^;,]+)/.exec(fileUrl ?? "")?.[1]
            : undefined;
          const mimeType = resolveImageMediaType(
            base64Data,
            mediaResult.mediaType ?? inlineMediaType,
          );
          const contentParts: ShapedToolResultContentPart[] = [
            toToolResultImagePart(base64Data, mimeType),
          ];
          // Also surface the canonical URL as text. A vision model sees the
          // pixels but, asked to report the imageUrl, would otherwise have no
          // URL string to cite and tends to hallucinate one (e.g. a sandbox:
          // path). The real URL must be in the result it reads.
          const citeUrl = safeUrl(mediaResult.imageUrl ?? mediaResult.file);
          if (citeUrl) {
            contentParts.push({ type: "text", text: `imageUrl: ${citeUrl}` });
            if (markdownLink) {
              contentParts.push({
                type: "text",
                text: `markdownLink: ${markdownLink}`,
              });
            }
          }
          if (mediaResult.text) {
            contentParts.push({ type: "text", text: mediaResult.text });
          }
          return { type: "content" as const, value: contentParts };
        }
        logger.error(
          "[MessageConverter] Failed to fetch generated image for tool result",
          { url: fileUrl },
        );
      }

      // Fallback for non-image modalities or failed fetch: pass URL as JSON
      return {
        type: "json" as const,
        value: {
          ...mediaResultExtraFields(effectiveResult),
          file: safeUrl(fileUrl) ?? null,
          ...markdownLinkField,
          text: mediaResult.text ?? null,
          mediaType: mediaResult.mediaType ?? null,
          creditCost: mediaResult.creditCost ?? null,
        } satisfies JSONValue,
      };
    }

    // Model cannot see the file - pass URL + text so the AI can reference it by URL
    // and also has a text description if gap-fill produced one.
    // Always include the media URL (imageUrl/videoUrl/audioUrl) so the AI can cite it.
    return {
      type: "json" as const,
      value: {
        ...mediaResultExtraFields(effectiveResult),
        ...(mediaResult.imageUrl !== undefined && {
          imageUrl: safeUrl(mediaResult.imageUrl),
        }),
        ...(mediaResult.videoUrl !== undefined && {
          videoUrl: safeUrl(mediaResult.videoUrl),
        }),
        ...(mediaResult.audioUrl !== undefined && {
          audioUrl: safeUrl(mediaResult.audioUrl),
        }),
        ...(fileUrl &&
          !mediaResult.imageUrl &&
          !mediaResult.videoUrl &&
          !mediaResult.audioUrl && { file: safeUrl(fileUrl) }),
        ...markdownLinkField,
        text: mediaResult.text ?? null,
        mediaType: mediaResult.mediaType ?? null,
        creditCost: mediaResult.creditCost ?? null,
      } satisfies JSONValue,
    };
  }

  return {
    type: "json",
    value: sanitizeToolResult(limitStoredFetchUrlResult(result)),
  };
}
