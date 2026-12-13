/**
 * Shared utility functions for tool calling via prompt engineering
 * Used by providers that don't support native tool calling (Venice.ai, Uncensored.ai, etc.)
 */

import { z } from "zod";

import { EXECUTE_TOOL_ALIAS } from "../../../../execute-tool/constants";
import { CORTEX_WRITE_ALIAS } from "../../../cortex/constants";
import { FETCH_URL_ALIAS } from "../../../fetch-url-content/constants";
import FETCH_URL_DEFINITION from "../../../fetch-url-content/definition";
import { IMAGE_GEN_ALIAS } from "../../../image-generation/constants";
import { WEB_SEARCH_ALIAS } from "../../../web-search/constants";
import SEARCH_DEFINITION from "../../../web-search/definition";
import { type CacheControl, cacheControlSchema } from "./prompt-cache";
import { stripEchoedToolResults } from "./prompt-tool-call-parser";

/**
 * OpenAI API Types
 */

type JSONValue =
  | string
  | number
  | boolean
  | null
  | JSONValue[]
  | { [key: string]: JSONValue };

export interface OpenAIMessage {
  role: string;
  content:
    | string
    | Array<{
        type: string;
        text?: string;
        cache_control?: CacheControl;
        [key: string]: JSONValue | undefined;
      }>
    | null;
  tool_calls?: OpenAIToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface OpenAIToolCall {
  index?: number;
  id: string;
  type: string;
  function: {
    name: string;
    arguments: string;
  };
}

export interface OpenAITool {
  type: string;
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, JSONValue>;
  };
}

const openAiContentPartSchema = z
  .object({
    type: z.string(),
    text: z.string().optional(),
    cache_control: cacheControlSchema.optional(),
  })
  .catchall(z.json());

const openAiToolCallSchema = z.object({
  index: z.number().optional(),
  id: z.string(),
  type: z.string(),
  function: z.object({
    name: z.string(),
    arguments: z.string(),
  }),
});

const openAiMessageSchema = z
  .object({
    role: z.string(),
    content: z.union([z.string(), z.array(openAiContentPartSchema), z.null()]),
    tool_calls: z.array(openAiToolCallSchema).optional(),
    tool_call_id: z.string().optional(),
    name: z.string().optional(),
  })
  .catchall(z.json());

const openAiToolSchema = z
  .object({
    type: z.string(),
    function: z.object({
      name: z.string(),
      description: z.string().optional(),
      parameters: z.record(z.string(), z.json()).optional(),
    }),
  })
  .catchall(z.json());

export const openAiRequestBodySchema = z
  .object({
    model: z.string(),
    messages: z.array(openAiMessageSchema),
    tools: z.array(openAiToolSchema).optional(),
    tool_choice: z.json().optional(),
    temperature: z.number().optional(),
    max_tokens: z.number().optional(),
    stream: z.boolean().optional(),
  })
  .catchall(z.json());

export {
  normalizePromptToolCalls,
  type ParsedToolCall,
  parseToolCalls,
} from "./prompt-tool-call-parser";

/**
 * Generate system prompt for tool calling instructions
 */
export function generateToolSystemPrompt(tools: OpenAITool[]): string {
  const toolNames = tools.map((t) => `"${t.function.name}"`).join(", ");
  const toolDescriptions = tools
    .map((tool) => {
      const func = tool.function;
      return `- ${func.name}: ${func.description || "No description"}
  Parameters: ${JSON.stringify(func.parameters || {}, null, 2)}`;
    })
    .join("\n\n");

  const offered = new Set(tools.map((tool) => tool.function.name));
  const imageArguments = {
    prompt: "Restore the faded colors in the photograph.",
    inputMediaUrl: "https://example.com/photo.jpg",
  };
  const hasImageTool = offered.has(IMAGE_GEN_ALIAS);
  const hasDispatcher = offered.has(EXECUTE_TOOL_ALIAS);
  const imageEditGuidance =
    hasImageTool || hasDispatcher
      ? "\nFor image edits, send at most one reference URL per call in inputMediaUrl. If the requested edit needs multiple references in one image, explain the limit and ask which reference to use."
      : "";
  const dispatcherGuidance = hasDispatcher
    ? `\nWhen calling a tool from the catalog through \`${EXECUTE_TOOL_ALIAS}\`, keep \`${EXECUTE_TOOL_ALIAS}\` in the outer \`name\` field. Put the catalog tool name in \`arguments.toolName\` and its parameters in \`arguments.input\`.`
    : "";
  const examples = [
    {
      name: WEB_SEARCH_ALIAS,
      arguments: SEARCH_DEFINITION.GET.examples.requests.default,
    },
    {
      name: FETCH_URL_ALIAS,
      arguments: FETCH_URL_DEFINITION.GET.examples.requests.default,
    },
    {
      name: CORTEX_WRITE_ALIAS,
      arguments: {
        path: "/memories/note.md",
        content: "User prefers dark mode.",
        callbackMode: "endLoop",
      },
    },
    // Show the direct call when its schema is offered and the dispatcher
    // envelope when the model discovers the image tool through the catalog.
    hasImageTool
      ? { name: IMAGE_GEN_ALIAS, arguments: imageArguments }
      : {
          name: EXECUTE_TOOL_ALIAS,
          arguments: { toolName: IMAGE_GEN_ALIAS, input: imageArguments },
        },
  ]
    .filter((example) => offered.has(example.name))
    .map(
      (example) =>
        `\nExample: <tool_calls>${JSON.stringify([example])}</tool_calls>`,
    )
    .join("");
  return `You have access to the following tools (use EXACT names: ${toolNames}):

${toolDescriptions}

TOOL CALLING FORMAT (the only format that runs):
<tool_calls>
[{"name": "tool_name", "arguments": {"param": "value"}}]
</tool_calls>

RULES:
1. Inside the tags: only a JSON array of {"name", "arguments"} objects. No prose, no comments, no \`\`\` fences.
2. Never use another format: no "Tool calls:" or "[Tool Calls]" header, no \`\`\`json block, no <tool_call> or <function=...> tags. Those are shown to the user as text and do nothing.
3. Several calls go into the ONE array. Text for the user goes BEFORE the block; write nothing after </tool_calls>.
4. Results arrive later as "[Tool Result for ...]" messages. Only you see them: never describe or invent results before they arrive, and never copy a "[Tool Result for ...]" block or its JSON into your reply. Tell the user what it means in plain words.
5. For a request that needs a media tool, use an available tool or explain that the requested operation is unavailable.
6. No tool needed: answer normally, without the block.

After a result: answer if you have enough, otherwise call again with different arguments (never repeat the exact same call). Use only the listed tool names and their declared parameters. When the selected tool accepts callbackMode, use "endLoop" for a call that needs no follow-up response.${dispatcherGuidance}${imageEditGuidance}${examples}`;
}

/**
 * Short reminder appended to the LAST message: prompt-engineered models drift
 * into training-data formats ("[Tool Calls]", fenced json) late in a turn, and
 * the end of the context is where they attend most.
 */
export const TOOL_FORMAT_REMINDER =
  '[Tool format: to call a tool, write <tool_calls>[{"name": "...", "arguments": {...}}]</tool_calls> and stop. No other format runs.]';

function withReminder(message: OpenAIMessage): OpenAIMessage {
  const content = message.content;
  if (Array.isArray(content)) {
    return {
      ...message,
      content: [
        ...content,
        { type: "text", text: `\n\n${TOOL_FORMAT_REMINDER}` },
      ],
    };
  }
  return {
    ...message,
    content: `${content ?? ""}\n\n${TOOL_FORMAT_REMINDER}`,
  };
}

/** Append the format reminder to the last message when it is a user turn. */
function appendToolFormatReminder(messages: OpenAIMessage[]): OpenAIMessage[] {
  const last = messages.at(-1);
  if (!last || last.role !== "user") {
    return messages;
  }
  return [...messages.slice(0, -1), withReminder(last)];
}

/**
 * Convert "developer" role messages to "system" role for API compatibility
 */
export function convertDeveloperToSystemMessages(
  messages: OpenAIMessage[],
): OpenAIMessage[] {
  return messages.map((msg) => {
    if (msg.role === "developer") {
      return { ...msg, role: "system" };
    }
    return msg;
  });
}

/**
 * Convert "tool" role messages to "user" role for API compatibility
 * Also converts assistant tool_calls from OpenAI format to prompt engineering format
 * Used by APIs that only support user, system, and assistant roles
 */
export function convertToolMessagesToUserMessages(
  messages: OpenAIMessage[],
): OpenAIMessage[] {
  return messages.map((original) => {
    // A reply that echoed a tool result (stored before the stream filter
    // existed) would teach the model to echo again: show it without the echo.
    const msg =
      original.role === "assistant"
        ? withoutEchoedToolResults(original)
        : original;
    if (
      msg.role === "assistant" &&
      msg.tool_calls &&
      msg.tool_calls.length > 0
    ) {
      // Convert OpenAI tool_calls format back to our <tool_calls> prompt format
      const toolCallsArray = msg.tool_calls.map((tc) => {
        const parsedArgs = z
          .json()
          .safeParse(JSON.parse(tc.function.arguments));
        return {
          id: tc.id,
          name: tc.function.name,
          arguments: parsedArgs.success ? parsedArgs.data : {},
        };
      });

      const toolCallsJson = JSON.stringify(toolCallsArray, null, 2);
      const content = msg.content || "";

      return {
        role: "assistant",
        content: Array.isArray(content)
          ? [
              ...content,
              {
                type: "text",
                text: `\n<tool_calls>\n${toolCallsJson}\n</tool_calls>`,
              },
            ]
          : `${content}\n<tool_calls>\n${toolCallsJson}\n</tool_calls>`,
      };
    }

    if (msg.role === "tool") {
      const toolCallId = msg.tool_call_id || "unknown";
      const result = msg.content || "Tool execution completed";

      return {
        role: "user",
        content: Array.isArray(result)
          ? [
              { type: "text", text: `[Tool Result for ${toolCallId}]\n` },
              ...result,
            ]
          : `[Tool Result for ${toolCallId}]\n${result}`,
      };
    }

    return msg;
  });
}

function withoutEchoedToolResults(message: OpenAIMessage): OpenAIMessage {
  const content = message.content;
  if (typeof content === "string") {
    const echo = stripEchoedToolResults(content, 0, true);
    return echo.stripped > 0 ? { ...message, content: echo.content } : message;
  }
  if (!Array.isArray(content)) {
    return message;
  }
  let changed = false;
  const parts = content.map((part) => {
    if (part.type !== "text" || typeof part.text !== "string") {
      return part;
    }
    const echo = stripEchoedToolResults(part.text, 0, true);
    if (echo.stripped === 0) {
      return part;
    }
    changed = true;
    return { ...part, text: echo.content };
  });
  return changed ? { ...message, content: parts } : message;
}

/**
 * Inject tool calling instructions into the first system message
 */
export function injectToolInstructions(
  messages: OpenAIMessage[],
  tools: OpenAITool[],
  cacheTools?: ReadonlyMap<string, CacheControl>,
): OpenAIMessage[] {
  const toolSystemPrompt = generateToolSystemPrompt(tools);
  // These models receive tool definitions as text. Preserve a client breakpoint
  // on the last marked definition inside that synthetic system message.
  const marked = tools.filter((tool) => cacheTools?.has(tool.function.name));
  const toolParts: Exclude<OpenAIMessage["content"], string | null> = [];
  let cursor = 0;
  for (const tool of marked) {
    const start = toolSystemPrompt.indexOf(`- ${tool.function.name}: `, cursor);
    if (start < 0) {
      continue;
    }
    const params = JSON.stringify(tool.function.parameters || {}, null, 2);
    const paramStart = toolSystemPrompt.indexOf(`Parameters: ${params}`, start);
    if (paramStart < 0) {
      continue;
    }
    const end = paramStart + "Parameters: ".length + params.length;
    toolParts.push({
      type: "text",
      text: toolSystemPrompt.slice(cursor, end),
      cache_control: cacheTools?.get(tool.function.name),
    });
    cursor = end;
  }
  toolParts.push({ type: "text", text: toolSystemPrompt.slice(cursor) });
  const firstSystemIdx = messages.findIndex((msg) => msg.role === "system");

  if (firstSystemIdx !== -1) {
    // Append to existing system message
    const existingContent = messages[firstSystemIdx].content;
    const contentStr =
      typeof existingContent === "string" ? existingContent : "";
    const updatedMessages = [...messages];
    updatedMessages[firstSystemIdx] = {
      ...messages[firstSystemIdx],
      content:
        Array.isArray(existingContent) || marked.length
          ? [
              ...(Array.isArray(existingContent)
                ? existingContent
                : [{ type: "text", text: contentStr }]),
              { type: "text", text: "\n\n" },
              ...toolParts,
            ]
          : `${contentStr}\n\n${toolSystemPrompt}`,
    };
    return appendToolFormatReminder(updatedMessages);
  }

  // No system message found, add one at the beginning
  return appendToolFormatReminder([
    {
      role: "system",
      content: marked.length ? toolParts : toolSystemPrompt,
    },
    ...messages,
  ]);
}
