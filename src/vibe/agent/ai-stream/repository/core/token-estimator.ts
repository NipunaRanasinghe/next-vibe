/** Token estimation heuristics for context budgeting. */

import "server-only";

import type { ModelMessage, streamText } from "ai";
import type { CoreTool } from "next-vibe/platforms/ai/tools-loader";
import { z } from "zod";

import type { ChatMessage } from "../../../chat/db";
import { ChatMessageRole } from "../../../chat/enum";

/**
 * Token estimation heuristics - the single home for all char-divisor token
 * estimators in ai-stream. Divisors intentionally differ per entry point:
 * each one was tuned for its call site's content mix, and the exact math is
 * preserved so counts don't shift.
 *
 * - estimateChatMessageTokens:   DB ChatMessage[] (pre-conversion) - 3.5/2.5/4 mix
 * - estimateModelMessageTokens:  AI SDK ModelMessage[] - script-aware (char/4 for
 *                                English) with media overheads
 * - estimateInputTokens:         ModelMessage[] + system + tools - 3.5/2.5 mix
 * - estimateTokensFromContext:   aborted-stream billing - flatten all to text, /3.5
 */

/**
 * Chars per token for Latin text with accents (es, de, fr, pl, sk, pt, it).
 * Provider count, 2026-12-08 01:10: Parasail counted 61,441 input tokens for
 * 151,688 chars of Spanish user text plus 25,859 chars of system text, so the
 * Spanish part ran at ~2.67 chars/token. Prod completions (30 days, finish
 * "stop", non-reasoning models) give a median of 3.42 for accented Latin vs
 * 4.22 for plain Latin. 2.7 follows the measured input, the conservative side.
 */
const ACCENTED_LATIN_CHARS_PER_TOKEN = 2.7;
/** Cyrillic, Greek, Hebrew, Arabic: prod completion medians 1.93-2.84. */
const ALPHABET_SCRIPT_CHARS_PER_TOKEN = 2;
/** CJK, kana, Hangul: prod completion medians 1.06-1.29. */
const CJK_CHARS_PER_TOKEN = 1;
/**
 * Devanagari and other Indic scripts, Thai: no prod sample large enough to
 * measure yet; multilingual tokenizers (GLM, Qwen, Kimi) land at 1.5-3.
 */
const INDIC_CHARS_PER_TOKEN = 1.5;
/** Accented letters per Latin letter above which text is not English. */
const ACCENTED_LATIN_SHARE = 0.005;

/**
 * Script-aware token estimate for one text. `latinCharsPerToken` is the call
 * site's divisor for English-like text (kept so English counts do not shift).
 * Non-English text tokenizes far denser: a flat chars/4 put a Spanish prompt
 * the provider counted at 61,441 tokens at ~39,400 and let it through a
 * 32,768 window (prod 2026-12-08 01:10, XsqfNF).
 */
export function estimateTextTokens(
  text: string,
  latinCharsPerToken: number,
): number {
  let cjk = 0;
  let indic = 0;
  let alphabet = 0;
  let latinLetters = 0;
  let accented = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      const lower = code | 0x20;
      if (lower >= 0x61 && lower <= 0x7a) {
        latinLetters++;
      }
    } else if (code >= 0xc0 && code <= 0x24f) {
      latinLetters++;
      accented++;
    } else if (
      (code >= 0x370 && code <= 0x52f) ||
      (code >= 0x590 && code <= 0x6ff)
    ) {
      alphabet++;
    } else if (
      (code >= 0x900 && code <= 0xdff) ||
      (code >= 0xe00 && code <= 0xe7f)
    ) {
      indic++;
    } else if (
      (code >= 0x3040 && code <= 0x30ff) ||
      (code >= 0x3400 && code <= 0x9fff) ||
      (code >= 0xac00 && code <= 0xd7af) ||
      (code >= 0xf900 && code <= 0xfaff)
    ) {
      cjk++;
    }
  }
  const latinDivisor =
    latinLetters > 0 && accented / latinLetters >= ACCENTED_LATIN_SHARE
      ? Math.min(latinCharsPerToken, ACCENTED_LATIN_CHARS_PER_TOKEN)
      : latinCharsPerToken;
  const rest = text.length - cjk - indic - alphabet;
  return Math.ceil(
    rest / latinDivisor +
      alphabet / ALPHABET_SCRIPT_CHARS_PER_TOKEN +
      indic / INDIC_CHARS_PER_TOKEN +
      cjk / CJK_CHARS_PER_TOKEN,
  );
}

/** System prompt estimate shared by truncation and the pre-call refusal. */
export function estimateSystemPromptTokens(systemPrompt: string): number {
  return estimateTextTokens(systemPrompt, 3.5);
}

/**
 * Calculate total tokens that will be sent in the next request from DB rows.
 * Counts: system prompt + tools + all messages in the chain.
 */
export function estimateChatMessageTokens(
  messages: ChatMessage[],
  systemPrompt: string,
  tools: Parameters<typeof streamText>[0]["tools"],
): number {
  // System prompt tokens - use char/3.5 for structured text (more accurate than char/4)
  const systemTokens = Math.ceil(systemPrompt.length / 3.5);

  // Tools JSON tokens - JSON is dense, use char/2.5 (tools can be VERY large)
  const toolsTokens = tools ? Math.ceil(JSON.stringify(tools).length / 2.5) : 0;

  // Message tokens - different calculation based on content type
  const messageTokens = messages.reduce((sum, msg) => {
    // Text content (may be null for tool messages and some assistant messages)
    const textContent = msg.content ?? "";

    // Tool messages: content is null - actual data is in metadata.toolCall
    // Count both the args and result as JSON (dense, use char/2.5)
    if (msg.role === ChatMessageRole.TOOL) {
      const toolCall = msg.metadata?.toolCall;
      if (toolCall) {
        const toolJson = JSON.stringify({
          args: toolCall.args,
          result: toolCall.result,
        });
        return sum + Math.ceil(toolJson.length / 2.5);
      }
      // Fallback: if content was somehow stored as text
      return sum + Math.ceil(textContent.length / 2.5);
    }

    // Assistant messages may have tool calls in metadata even when content is null
    // (pure tool-call messages with no text)
    if (msg.role === ChatMessageRole.ASSISTANT && msg.metadata?.toolCall) {
      const toolJson = JSON.stringify(msg.metadata.toolCall);
      return (
        sum +
        Math.ceil(textContent.length / 4) +
        Math.ceil(toolJson.length / 2.5)
      );
    }

    // Regular messages (user, assistant text, system, compacting summary)
    return sum + Math.ceil(textContent.length / 4);
  }, 0);

  return systemTokens + toolsTokens + messageTokens;
}

/**
 * Estimate token count for a ModelMessage[] array.
 * Text uses estimateTextTokens with char/4 for English-like text (denser
 * divisors for other scripts); media parts count as fixed overheads.
 * Used for truncation and the pre-call context refusal.
 */
export function estimateModelMessageTokens(msgs: ModelMessage[]): number {
  return msgs.reduce((sum, m) => {
    if (typeof m.content === "string") {
      return sum + estimateTextTokens(m.content, 4);
    }
    if (!Array.isArray(m.content)) {
      return sum;
    }
    const texts: string[] = [];
    let fixedTokens = 0;
    for (const part of m.content) {
      if (typeof part !== "object") {
        texts.push(JSON.stringify(part));
        continue;
      }
      // Binary file parts (audio/video): count as fixed ~300 token overhead,
      // not the raw bytes (Uint8Array JSON.stringify produces massive output)
      if (part.type === "file") {
        fixedTokens += 300;
        continue;
      }
      if (part.type === "text" || part.type === "reasoning") {
        texts.push(part.text);
        continue;
      }
      if (part.type === "image") {
        // Images: fixed ~400 token overhead
        fixedTokens += 400;
        continue;
      }
      // Tool-result parts may contain file-data (base64 images) in their
      // output.value array. JSON.stringify would include the raw base64 string
      // (~1MB+) causing wildly inflated token estimates and aggressive truncation.
      // Count each file-data entry as ~400 tokens (same as images).
      if (part.type === "tool-result") {
        const output = part.output;
        if (output.type === "content") {
          for (const entry of output.value) {
            const entryType: string = entry.type;
            if (
              entryType === "file" ||
              entryType === "file-data" ||
              entryType === "media" ||
              entryType === "image-data"
            ) {
              fixedTokens += 400; // same as image overhead
            } else if (entry.type === "text") {
              texts.push(entry.text);
            } else {
              fixedTokens += 12.5; // small overhead for other parts
            }
          }
          continue;
        }
        // json output: count the serialized value, not the full part wrapper
        texts.push(
          JSON.stringify("value" in output ? (output.value ?? null) : null),
        );
        continue;
      }
      texts.push(JSON.stringify(part));
    }
    return sum + Math.ceil(fixedTokens + estimateTextTokens(texts.join(""), 4));
  }, 0);
}

/**
 * Estimate input token count from a ModelMessage[] array plus system prompt and tools.
 * Used as a fallback when the provider doesn't report real usage in streaming mode
 * (e.g. kimi-k2.6 via Fireworks returns 0 inputTokens in SSE chunks).
 * Uses char/3.5 approximation for text, char/2.5 for dense JSON.
 */
export function estimateInputTokens(
  messages: ModelMessage[],
  systemPrompt: string,
  tools: Record<string, CoreTool> | undefined,
): number {
  const systemTokens = Math.ceil(systemPrompt.length / 3.5);
  const toolsTokens = tools ? Math.ceil(JSON.stringify(tools).length / 2.5) : 0;
  const messagesTokens = messages.reduce((sum, msg) => {
    const { content } = msg;
    if (typeof content === "string") {
      return sum + Math.ceil(content.length / 3.5);
    }
    if (Array.isArray(content)) {
      // A structured image is billed as vision input. A base64 string in
      // ordinary JSON or text is still sent as text and must be counted.
      let characters = 0;
      let imageTokens = 0;
      for (const part of content) {
        if (
          part.type === "image" ||
          (part.type === "file" &&
            (part.mediaType === "image" || part.mediaType.startsWith("image/")))
        ) {
          imageTokens += 400;
        } else if (
          part.type === "tool-result" &&
          part.output.type === "content"
        ) {
          characters += part.toolName.length + part.toolCallId.length;
          for (const item of part.output.value) {
            if (
              item.type === "image-data" ||
              (item.type === "file-data" &&
                item.mediaType.startsWith("image/")) ||
              (item.type === "file" &&
                item.mediaType.startsWith("image/") &&
                item.data.type === "data")
            ) {
              imageTokens += 400;
            } else {
              characters += JSON.stringify(item).length;
            }
          }
        } else if (part.type === "text" || part.type === "reasoning") {
          characters += part.text.length;
        } else if (part.type === "tool-call" || part.type === "tool-result") {
          characters += JSON.stringify(part).length;
        }
      }
      return (
        sum +
        imageTokens +
        Math.ceil((characters + Math.max(0, content.length - 1)) / 2.5)
      );
    }
    return sum;
  }, 0);
  return systemTokens + toolsTokens + messagesTokens;
}

/**
 * Flatten a ModelMessage into a plain string the way the model actually sees it.
 * Handles text, tool-call, tool-result, and image content parts.
 * ~3.5 skills per token for English text.
 */
const legacyToolPartSchema = z.looseObject({
  args: z.json().optional(),
  result: z.json().optional(),
});

function flattenMessage(msg: ModelMessage): string {
  const parts: string[] = [];

  // role prefix adds a small overhead
  parts.push(msg.role);

  const { content } = msg;

  if (typeof content === "string") {
    parts.push(content);
  } else if (Array.isArray(content)) {
    for (const part of content) {
      if (part.type === "text") {
        parts.push(part.text);
      } else if (part.type === "tool-call") {
        // tool name + serialized args
        parts.push(part.toolName);
        const legacy = legacyToolPartSchema.safeParse(part);
        if (legacy.success && legacy.data.args !== undefined) {
          parts.push(
            typeof legacy.data.args === "string"
              ? legacy.data.args
              : JSON.stringify(legacy.data.args),
          );
        }
      } else if (part.type === "tool-result") {
        parts.push(part.toolName);
        const legacy = legacyToolPartSchema.safeParse(part);
        if (legacy.success && legacy.data.result !== undefined) {
          parts.push(
            typeof legacy.data.result === "string"
              ? legacy.data.result
              : JSON.stringify(legacy.data.result),
          );
        }
      } else if (
        part.type === "image" ||
        (part.type === "file" &&
          (part.mediaType === "image" || part.mediaType.startsWith("image/")))
      ) {
        // images count as tokens but we can't measure them well - use a fixed overhead
        parts.push("[image]");
      } else if (part.type === "reasoning") {
        parts.push(part.text);
      }
    }
  }

  return parts.join(" ");
}

/**
 * Flatten tool definitions to the text a model sees (name + description).
 * The AI SDK stores parameters as a jsonSchema() wrapper, not a plain object,
 * so we only extract the string fields we can reliably access.
 */
function flattenTools(tools: Record<string, CoreTool>): string {
  const parts: string[] = [];
  for (const [name, tool] of Object.entries(tools)) {
    parts.push(name);
    if (
      "description" in tool &&
      typeof tool.description === "string" &&
      tool.description
    ) {
      parts.push(tool.description);
    }
  }
  return parts.join(" ");
}

/**
 * Estimate token count based on full context.
 * Flattens everything to plain text before measuring, mirroring what the model tokenises.
 * Includes: system prompt + tool definitions (names/descriptions/params) +
 *           full message history (all content parts) + partial AI response so far.
 * Rough approximation: ~3.5 skills per token for English text.
 */
export function estimateTokensFromContext(params: {
  systemPrompt?: string;
  messages?: ModelMessage[];
  tools?: Record<string, CoreTool>;
  aiResponse: string;
}): {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
} {
  const { systemPrompt, messages, tools, aiResponse } = params;

  const systemPromptTokens = systemPrompt
    ? Math.ceil(systemPrompt.length / 3.5)
    : 0;

  const toolsText = tools ? flattenTools(tools) : "";
  const toolsTokens = toolsText ? Math.ceil(toolsText.length / 3.5) : 0;

  const messagesText = messages ? messages.map(flattenMessage).join(" ") : "";
  const messagesTokens = messagesText
    ? Math.ceil(messagesText.length / 3.5)
    : 0;

  const completionTokens = aiResponse ? Math.ceil(aiResponse.length / 3.5) : 0;

  const promptTokens = systemPromptTokens + toolsTokens + messagesTokens;
  const totalTokens = promptTokens + completionTokens;

  return { promptTokens, completionTokens, totalTokens };
}
