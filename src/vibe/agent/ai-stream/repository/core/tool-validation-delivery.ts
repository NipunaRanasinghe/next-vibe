import "server-only";

import { createHash } from "node:crypto";

import { errorResponseSchema } from "next-vibe/core/route/error-response.schema";
import { ErrorResponseTypes } from "next-vibe/core/route/response.schema";
import { z } from "zod";

import { TOOL_FORMAT_REMINDER } from "../../providers/shared/tool-calling-prompt-engineering";

// Every chat provider we stream from speaks the OpenAI-compatible wire format
// (role "tool", tool_call_id, string content), or sends tool results as user
// text when it calls tools through prompt markup. Receipts used to be read for
// GLM only, so MiniMax, MiMo and Kimi corrections that did reach the model
// still logged as unexplained invalid arguments.
const wirePrompt = z.object({
  model: z.string(),
  messages: z.array(z.looseObject({})),
});
const wireMessage = z.looseObject({
  role: z.string(),
  tool_call_id: z.string().optional(),
  content: z.union([z.string(), z.array(z.json())]).nullish(),
});
const sdkValidationPrefix =
  /^(?:AI_InvalidToolInputError: )?Invalid input for tool /;

export function isSdkToolValidationMessage(
  message: string,
  toolName?: string,
): boolean {
  const prefix = sdkValidationPrefix.exec(message)?.[0];
  return (
    prefix !== undefined &&
    (toolName === undefined ||
      message.startsWith(`${toolName}:`, prefix.length))
  );
}

export function toolValidationReceipt(
  toolCallId: string,
  kind: "sdk" | "result",
  message: string,
): string {
  return createHash("sha256")
    .update(JSON.stringify([toolCallId, kind, message]))
    .digest("base64url");
}

const promptToolResult = /^\[Tool Result for ([^\]\n]+)\]\n([\s\S]*)$/;
const textPart = z.object({ type: z.literal("text"), text: z.string() });
// @ai-sdk/openai serializes error-text tool results as {"error": "..."}.
const wrappedSdkErrorSchema = z.object({ error: z.string() });

/**
 * One tool result of the wire prompt: a native `tool` message, or the user
 * message prompt-engineered providers send instead
 * (tool-calling-prompt-engineering.ts: "[Tool Result for <id>]\n<result>").
 */
function wireToolResult(
  message: Parameters<typeof wireMessage.safeParse>[0],
): { id: string; content: string } | undefined {
  const parsed = wireMessage.safeParse(message);
  if (!parsed.success) {
    return undefined;
  }
  const { role, tool_call_id: id, content } = parsed.data;
  if (role === "tool") {
    return typeof id === "string" && typeof content === "string"
      ? { id, content }
      : undefined;
  }
  if (role !== "user") {
    return undefined;
  }
  const text =
    typeof content === "string"
      ? content
      : Array.isArray(content) &&
          content.every((part) => textPart.safeParse(part).success)
        ? content
            .map((part) => textPart.safeParse(part).data?.text ?? "")
            .join("")
        : undefined;
  const match = text === undefined ? null : promptToolResult.exec(text);
  if (match?.[1] === undefined || match[2] === undefined) {
    return undefined;
  }
  // The last message of a prompt-engineered request also carries the format
  // reminder (appendToolFormatReminder). It is not part of the result: prod
  // 2026-12-08 15:25 (kfk2vz) UncensoredLM read a generate_image refusal and
  // retried correctly, yet the trailing reminder broke the JSON parse and the
  // correction logged as never delivered.
  const reminder = `\n\n${TOOL_FORMAT_REMINDER}`;
  return {
    id: match[1],
    content: match[2].endsWith(reminder)
      ? match[2].slice(0, -reminder.length)
      : match[2],
  };
}

/** Record only hashes of exact validation responses present in the wire prompt. */
export function wireToolValidationReceipts(
  request: Parameters<typeof wirePrompt.safeParse>[0],
): string[] {
  const prompt = wirePrompt.safeParse(request);
  if (!prompt.success) {
    return [];
  }
  const receipts: string[] = [];
  for (const message of prompt.data.messages) {
    const { id, content } = wireToolResult(message) ?? {};
    if (id === undefined || content === undefined) {
      continue;
    }
    if (isSdkToolValidationMessage(content)) {
      receipts.push(toolValidationReceipt(id, "sdk", content));
      continue;
    }
    if (!content.startsWith("{")) {
      continue;
    }
    try {
      const decoded = z.json().safeParse(JSON.parse(content));
      if (!decoded.success) {
        continue;
      }
      const wrappedSdk = wrappedSdkErrorSchema.safeParse(decoded.data).data;
      if (wrappedSdk && isSdkToolValidationMessage(wrappedSdk.error)) {
        receipts.push(toolValidationReceipt(id, "sdk", wrappedSdk.error));
        continue;
      }
      const error = errorResponseSchema.safeParse(decoded.data).data;
      // Argument refusals: schema validation, or a handler's bad request
      // (e.g. a reference image sent to a text-only image model), and the
      // credits layer's refusal of a paid tool call.
      if (
        error?.errorType.errorKey ===
          ErrorResponseTypes.VALIDATION_ERROR.errorKey ||
        error?.errorType.errorKey === ErrorResponseTypes.BAD_REQUEST.errorKey ||
        error?.errorType.errorKey ===
          ErrorResponseTypes.PAYMENT_REQUIRED.errorKey
      ) {
        receipts.push(toolValidationReceipt(id, "result", error.message));
      }
    } catch {
      // Other tools can return arbitrary text, including incomplete JSON.
    }
  }
  return receipts;
}
