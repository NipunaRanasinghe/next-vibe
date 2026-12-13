import type { JSONValue, ModelMessage } from "ai";
import type { WidgetData } from "next-vibe/core/utils/json";
import { z } from "zod";

import { EXECUTE_TOOL_ALIAS } from "../../../../execute-tool/constants";
import type { ChatMessage } from "../../../chat/db";
import {
  CORTEX_DELETE_ALIAS,
  CORTEX_EDIT_ALIAS,
  CORTEX_MOVE_ALIAS,
  CORTEX_WRITE_ALIAS,
} from "../../../cortex/constants";

const target = z.object({ toolName: z.string() });
const envelope = z.object({
  success: z.boolean().optional(),
  result: z.json(),
});
const path = z.string().startsWith("/").max(1024);
const mutation = z.object({
  responsePath: path,
  size: z.number().nonnegative(),
});
const deletion = z.object({
  responsePath: path,
  nodesDeleted: z.number().positive(),
});
const move = z.object({
  responseFrom: path,
  responseTo: path,
  nodesAffected: z.number().positive(),
});
const MAX_FILE_ACTIONS = 24;

function describeFileAction(
  name: string,
  value: WidgetData | JSONValue,
): string | undefined {
  const wrapped = envelope.safeParse(value).data;
  if (wrapped?.success === false) {
    return undefined;
  }
  const result = wrapped?.result ?? value;
  if (name === CORTEX_WRITE_ALIAS || name === CORTEX_EDIT_ALIAS) {
    const saved = mutation.safeParse(result).data;
    return saved ? `Saved ${JSON.stringify(saved.responsePath)}` : undefined;
  }
  if (name === CORTEX_DELETE_ALIAS) {
    const deleted = deletion.safeParse(result).data;
    return deleted
      ? `Deleted ${JSON.stringify(deleted.responsePath)}`
      : undefined;
  }
  if (name === CORTEX_MOVE_ALIAS) {
    const moved = move.safeParse(result).data;
    return moved
      ? `Moved ${JSON.stringify(moved.responseFrom)} to ${JSON.stringify(moved.responseTo)}`
      : undefined;
  }
  return undefined;
}

/**
 * Use completed tool results as evidence of file changes. Calls alone only
 * describe intent. In saved history a large write's echoed content may have
 * turned its structured result into truncated text, so also read the receipt
 * in the original message before that conversion.
 */
export function compactedFileActions(
  messages: readonly ModelMessage[],
  storedMessages: readonly Pick<ChatMessage, "metadata">[],
): string {
  const storedActions = new Map<string, string>();
  const names = new Map<string, string>();
  const actions: string[] = [];
  for (const { metadata } of storedMessages) {
    const call = metadata?.toolCall;
    if (call && !call.error) {
      const name =
        call.toolName === EXECUTE_TOOL_ALIAS
          ? target.safeParse(call.args).data?.toolName
          : call.toolName;
      const action = name && describeFileAction(name, call.result);
      if (action) {
        storedActions.set(call.toolCallId, action);
      }
    }
  }
  for (const message of messages) {
    if (message.role === "assistant" && Array.isArray(message.content)) {
      for (const part of message.content) {
        if (part.type === "tool-call" && part.toolName === EXECUTE_TOOL_ALIAS) {
          const name = target.safeParse(part.input).data?.toolName;
          if (name) {
            names.set(part.toolCallId, name);
          }
        }
      }
    }
    if (message.role !== "tool") {
      continue;
    }
    for (const part of message.content) {
      if (part.type !== "tool-result") {
        continue;
      }
      const name =
        part.toolName === EXECUTE_TOOL_ALIAS
          ? names.get(part.toolCallId)
          : part.toolName;
      let action: string | undefined;
      if (part.output.type === "json" && name) {
        action = describeFileAction(name, part.output.value);
      } else if (part.output.type === "text") {
        action = storedActions.get(part.toolCallId);
      }
      if (action) {
        actions.push(action);
        storedActions.delete(part.toolCallId);
      }
    }
  }
  if (actions.length === 0) {
    return "";
  }
  return [
    "File changes reported by Cortex tools (in order):",
    ...actions.slice(-MAX_FILE_ACTIONS).map((action) => `- ${action}`),
  ].join("\n");
}
