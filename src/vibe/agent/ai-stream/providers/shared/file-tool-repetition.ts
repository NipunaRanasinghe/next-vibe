import { z } from "zod";

import { EXECUTE_TOOL_ALIAS } from "../../../../execute-tool/constants";
import { findTrailingRepetitionLoop } from "../../../chat/threads/[threadId]/messages/repetition-loop";
import { CORTEX_WRITE_ALIAS } from "../../../cortex/constants";

export const TOOL_ARGUMENT_REPETITION =
  "Model repeated prose in streamed Cortex write arguments";
export const TOOL_ARGUMENT_REPETITION_CHECK_CHARS = 256;
const MIN_ARGUMENT_CHARS = 2_048;
const toolContentStart = /[{,]\s*"content"\s*:\s*"/u;
const wrappedWrite = /[{,]\s*"toolName"\s*:\s*"cortex-write"/u;
const prompt = z.object({
  messages: z.array(
    z.object({
      role: z.string(),
      content: z
        .union([z.string(), z.array(z.object({ text: z.string().optional() }))])
        .nullish(),
    }),
  ),
});

export function fileToolRepetitionPrompt(
  model: string,
  body: RequestInit["body"],
): string | undefined {
  if (
    !/^(?:z-ai\/)?glm-5\.3(?:-flash)?-uncensored$/u.test(model) ||
    typeof body !== "string"
  ) {
    return undefined;
  }
  try {
    const messages = prompt.safeParse(JSON.parse(body)).data?.messages;
    const content = messages?.findLast(
      (message) => message.role === "user",
    )?.content;
    return Array.isArray(content)
      ? content.map((part) => part.text ?? "").join("\n")
      : (content ?? undefined);
  } catch {
    return undefined;
  }
}

/**
 * Inspect only the prose of a Cortex write. The full JSON may still be open,
 * so decode its content as one JSON string up to its closing quote (if any).
 * A loop is evidence to discard the entire unexecuted call, never to salvage
 * a truncated write.
 */
export function findFileToolArgumentLoop(
  name: string | null,
  args: string,
  userText: string,
): ReturnType<typeof findTrailingRepetitionLoop> {
  if (
    args.length < MIN_ARGUMENT_CHARS ||
    (name !== CORTEX_WRITE_ALIAS &&
      !(name === EXECUTE_TOOL_ALIAS && wrappedWrite.test(args)))
  ) {
    return null;
  }
  const start = toolContentStart.exec(args);
  if (!start) {
    return null;
  }
  const offset = start.index + start[0].length;
  const delimiters = /\\(?:u[\da-fA-F]{4}|["\\/bfnrt])|["\\]/gu;
  delimiters.lastIndex = offset;
  let end = args.length;
  for (
    let match = delimiters.exec(args);
    match;
    match = delimiters.exec(args)
  ) {
    if (match[0].length === 1) {
      end = match.index;
      break;
    }
  }
  try {
    const decoded = z
      .string()
      .parse(JSON.parse(`"${args.slice(offset, end)}"`));
    return findTrailingRepetitionLoop(decoded, userText);
  } catch {
    return null;
  }
}
