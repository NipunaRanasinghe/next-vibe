/**
 * Content Processing for TTS
 * Utilities for preparing message content for text-to-speech
 */

import { definitionLoader } from "next-vibe/core/definition/loader";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { WidgetData } from "next-vibe/core/utils/json";
import { parseError } from "next-vibe/core/utils/parse-error";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";
import { Platform } from "next-vibe/platforms/platforms";
import { getTranslatorFromEndpoint } from "next-vibe/unified-ui/_shared/field-helpers";

import type { ChatMessage } from "../chat/db";
import { ChatMessageRole } from "../chat/enum";

/**
 * Strip <think> tags from content
 * Handles both closed tags <think>...</think> and unclosed tags <think>...
 */
export function stripThinkTags(content: string): string {
  // Remove closed think tags: <think>...</think>
  let processed = content.replaceAll(/<think>[\s\S]*?<\/think>/gi, "");

  // Remove unclosed think tags: <think>... (everything after <think>)
  processed = processed.replaceAll(/<think>[\s\S]*$/gi, "");

  // Remove orphaned closing tags left when opening tag was in a prior chunk
  processed = processed.replaceAll("</think>", "");

  // Trim whitespace
  const result = processed.trim();

  return result;
}

/**
 * Strip <Chat> tags from content
 * Used to remove chat-only content (TL;DR, references) for TTS, exports, etc.
 * Handles both closed tags <Chat>...</Chat> and unclosed tags <Chat>...
 */
export function stripChatTags(content: string): string {
  // Remove closed Chat tags: <Chat>...</Chat>
  let processed = content.replaceAll(/<Chat>[\s\S]*?<\/Chat>/gi, "");

  // Remove unclosed Chat tags: <Chat>... (everything after <Chat>)
  processed = processed.replaceAll(/<Chat>[\s\S]*$/gi, "");

  // Trim whitespace
  const result = processed.trim();

  return result;
}

/**
 * Strip both think and chat tags from content
 */
export function stripSpecialTags(content: string): string {
  let processed = stripThinkTags(content);
  processed = stripChatTags(processed);
  return processed;
}

/**
 * Strip markdown formatting from text
 * Removes markdown syntax while keeping the actual content
 */
function stripMarkdown(text: string): string {
  let result = text;

  // Remove code blocks (```...```)
  result = result.replaceAll(/```[\s\S]*?```/g, "");

  // Remove inline code (`...`)
  result = result.replaceAll(/`([^`]+)`/g, "$1");

  // Remove bold/italic (**text**, __text__, *text*, _text_)
  result = result.replaceAll(/(\*\*|__)(.*?)\1/g, "$2");
  result = result.replaceAll(/(\*|_)(.*?)\1/g, "$2");

  // Remove headings (# ## ### etc)
  result = result.replaceAll(/^#{1,6}\s+/gm, "");

  // Remove blockquotes (>)
  result = result.replaceAll(/^>\s+/gm, "");

  // Remove list markers (-, *, +, 1.)
  result = result.replaceAll(/^[\s]*[-*+]\s+/gm, "");
  result = result.replaceAll(/^[\s]*\d+\.\s+/gm, "");

  // Remove links [text](url) -> text
  result = result.replaceAll(/\[([^\]]+)\]\([^)]+\)/g, "$1");

  // Remove images ![alt](url) -> alt
  result = result.replaceAll(/!\[([^\]]*)\]\([^)]+\)/g, "$1");

  // Remove horizontal rules (---, ***, ___)
  result = result.replaceAll(/^[\s]*[-*_]{3,}[\s]*$/gm, "");

  return result;
}

/**
 * Convert line breaks to natural pauses for TTS
 * Adds punctuation to create pauses in speech
 */
function convertLineBreaksToPauses(text: string): string {
  let result = text;

  // Replace paragraph breaks (double newline) with period + space
  // This creates a longer pause
  result = result.replaceAll(/\n\n+/g, ". ");

  // Replace single newlines with period if the line doesn't end with punctuation
  // This creates a short pause between lines
  result = result.replaceAll(/([^.!?,;:])\n/g, "$1. ");

  // Clean up multiple periods
  result = result.replaceAll(/\.{2,}/g, ".");

  // Clean up period before existing punctuation
  result = result.replaceAll(/\.\s*([.!?,;:])/g, "$1");

  return result;
}

/**
 * Prepare text for TTS by stripping markdown and converting line breaks to pauses
 */
export function prepareTextForTTS(content: string): string {
  // 1. Strip markdown formatting
  let text = stripMarkdown(content);

  // 2. Convert line breaks to pauses
  text = convertLineBreaksToPauses(text);

  // 3. Clean up extra whitespace
  text = text.replaceAll(/\s+/g, " ").trim();

  return text;
}

/**
 * Extract readable text from a tool call for TTS
 * Returns just the tool title/name - same as displayed in the UI
 */
export async function extractToolCallText(
  toolName: string,
  locale: CountryLanguage,
  logger: EndpointLogger,
  user: JwtPayloadType,
): Promise<string> {
  // Load the definition using the same loader as ToolCallRenderer
  // This ensures we get the exact same title that's displayed in the UI
  try {
    const result = await definitionLoader.load({
      identifier: toolName,
      platform: Platform.NEXT_PAGE,
      user,
      logger,
      locale,
    });

    if (result.success && result.data) {
      const { t } = getTranslatorFromEndpoint(result.data)(locale);
      return t(result.data.title);
    }
  } catch (error) {
    logger.warn(
      "[TTS Content] Failed to load tool definition",
      parseError(error),
      {
        toolName,
      },
    );
  }

  // Fallback: use the tool name (last part after the last dot)
  const parts = toolName.split(".");
  const lastPart = parts.at(-1) ?? toolName;

  // Convert camelCase/PascalCase to readable text
  // e.g., "textToSpeech" -> "Text To Speech"
  const fallbackTitle = lastPart
    .replaceAll(/([A-Z])/g, " $1")
    .replace(/^./, (str) => str.toUpperCase())
    .trim();

  return fallbackTitle;
}

/**
 * Process a single message for TTS
 * Strips think tags, markdown, and handles tool calls
 */
export async function processMessageForTTS(
  message: ChatMessage,
  locale: CountryLanguage,
  logger: EndpointLogger,
  user: JwtPayloadType,
): Promise<string> {
  // TOOL message - extract tool title
  if (message.role === ChatMessageRole.TOOL && message.metadata?.toolCall) {
    const toolName = message.metadata.toolCall.toolName;
    return await extractToolCallText(toolName, locale, logger, user);
  }

  // Regular message - strip special tags (think, chat), then prepare for TTS
  if (message.content) {
    const withoutSpecialTags = stripSpecialTags(message.content);
    return prepareTextForTTS(withoutSpecialTags);
  }

  return "";
}

/**
 * Process multiple messages in a group for sequential TTS
 * Combines all messages with proper spacing
 */
export async function processMessageGroupForTTS(
  messages: ChatMessage[],
  locale: CountryLanguage,
  logger: EndpointLogger,
  user: JwtPayloadType,
): Promise<string> {
  // Process all messages in parallel
  const processedMessages = await Promise.all(
    messages.map((msg) => processMessageForTTS(msg, locale, logger, user)),
  );

  // Filter out empty messages
  const nonEmptyMessages = processedMessages.filter(
    (text) => text.trim().length > 0,
  );

  // Join with double newline for clear separation
  return nonEmptyMessages.join("\n\n");
}

/**
 * Format tool call for copying
 * Returns a formatted string representation of a tool call
 */
async function formatToolCallForCopy(
  toolName: string,
  args: WidgetData,
  result: WidgetData | undefined,
  locale: CountryLanguage,
  asMarkdown: boolean,
  logger: EndpointLogger,
  user: JwtPayloadType,
): Promise<string> {
  const toolTitle = await extractToolCallText(toolName, locale, logger, user);
  const parts: string[] = [];

  if (asMarkdown) {
    // Markdown format with code blocks
    parts.push(`## ${toolTitle}`);
    parts.push("");

    if (args && typeof args === "object" && Object.keys(args).length > 0) {
      parts.push("**Arguments:**");
      parts.push("```json");
      parts.push(JSON.stringify(args, null, 2));
      parts.push("```");
      parts.push("");
    }

    if (result) {
      parts.push("**Result:**");
      parts.push("```json");
      parts.push(JSON.stringify(result, null, 2));
      parts.push("```");
    }
  } else {
    // Plain text format
    parts.push(toolTitle);

    if (args && typeof args === "object" && Object.keys(args).length > 0) {
      parts.push("");
      parts.push("Arguments:");
      parts.push(JSON.stringify(args, null, 2));
    }

    if (result) {
      parts.push("");
      parts.push("Result:");
      parts.push(JSON.stringify(result, null, 2));
    }
  }

  return parts.join("\n");
}

/**
 * Process a message group for copying
 * Extracts content including tool calls with both markdown and plain text options
 * ALWAYS strips think tags (both closed and unclosed) for both formats
 */
export async function processMessageGroupForCopy(
  messages: ChatMessage[],
  locale: CountryLanguage,
  asMarkdown: boolean,
  logger: EndpointLogger,
  user: JwtPayloadType,
): Promise<string> {
  const parts: string[] = [];

  for (const message of messages) {
    if (message.role === ChatMessageRole.TOOL && message.metadata?.toolCall) {
      // Format tool call with args and results
      const toolCall = message.metadata.toolCall;
      const formatted = await formatToolCallForCopy(
        toolCall.toolName,
        toolCall.args,
        toolCall.result,
        locale,
        asMarkdown,
        logger,
        user,
      );
      parts.push(formatted);
    } else if (message.content) {
      // ALWAYS strip special tags first (think and chat tags)
      const withoutSpecialTags = stripSpecialTags(message.content);

      if (asMarkdown) {
        // Keep markdown formatting, but special tags are already stripped
        parts.push(withoutSpecialTags);
      } else {
        // Plain text: also strip markdown
        const plainText = stripMarkdown(withoutSpecialTags);
        parts.push(plainText);
      }
    }
  }

  // Join with appropriate separators
  const separator = asMarkdown ? "\n\n---\n\n" : "\n\n";
  return parts.join(separator);
}
