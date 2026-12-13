/**
 * Tool calls cut off at the model's output limit.
 *
 * A model that writes a long document through a tool call (cortex-write)
 * can hit its output limit before the tool arguments close. The provider
 * ends the step with finish reason "length", the SDK finalizes the partial
 * arguments, fails to parse them and answers with its generic "Invalid input
 * for tool" error, which echoes the whole cut payload. The model read that as
 * a typo and sent the same document again, cut at the same point (prod
 * 2026-12-08, GLM 5.3 Uncensored: three steps of exactly 16,384 output tokens
 * in one turn, then two more, 21.7 credits for nothing saved).
 *
 * The next step instead reads what happened and how to split the work, and
 * its prompt drops the cut payload. A second cut call of the same tool in the
 * very next step pauses the turn: the model did not change its approach, and
 * every further attempt costs a full output limit.
 *
 * Root cause of that run: the request carried no max_tokens, so the host
 * applied its 16,384 default. Every request now sends the route's full output
 * limit (core/output-token-limit.ts, 131,072 for GLM 5.3), so this is only the
 * safety net for a single call longer than the model itself can write.
 */

import {
  InvalidToolInputError,
  type ModelMessage,
  type StepResult,
  type ToolSet,
} from "ai";
import { type WidgetData, WidgetDataSchema } from "next-vibe/core/utils/json";
import { EXECUTE_TOOL_ALIAS } from "next-vibe/execute-tool/constants";
import { z } from "zod";

import {
  CORTEX_EDIT_ALIAS,
  CORTEX_WRITE_ALIAS,
} from "../../../cortex/constants";

export interface TruncatedToolCall {
  toolCallId: string;
  /** The tool the model meant (execute-tool's target when wrapped). */
  toolName: string;
}

/** The turn paused after the same tool was cut off in consecutive steps. */
export interface TruncatedToolCallPause {
  toolName: string;
  /** Output tokens of the step that was cut, when the provider reported them. */
  outputTokens: number | null;
}

/** Placeholder for the cut arguments in the next step's prompt. */
const DROPPED_ARGUMENTS = {};

export function toolValidationIssues(error: InvalidToolInputError): string {
  const issues = error.cause instanceof Error ? error.cause.cause : undefined;
  return issues instanceof z.ZodError
    ? issues.issues
        .map((issue) =>
          [issue.path.join("."), issue.message].filter(Boolean).join(": "),
        )
        .join(". ")
    : "Expected a JSON object matching the tool argument schema.";
}

export function toolValidationNote(toolName: string, issues: string): string {
  return `Invalid input for tool ${toolName}: The tool did not run because its arguments failed validation. ${issues} Correct the arguments using the tool schema before trying again.`;
}

const WRAPPED_TOOL_NAME = /"toolName"\s*:\s*"([^"\\]{1,120})"/;

function wrappedToolName(input: WidgetData | undefined): string | null {
  if (typeof input === "string") {
    return WRAPPED_TOOL_NAME.exec(input)?.[1] ?? null;
  }
  if (
    input !== null &&
    typeof input === "object" &&
    !Array.isArray(input) &&
    !(input instanceof Date)
  ) {
    const target = input["toolName"];
    return typeof target === "string" ? target : null;
  }
  return null;
}

/** The tool a (possibly wrapped, possibly unparsable) call targets. */
export function truncatedCallTarget(
  toolName: string,
  input: WidgetData | undefined,
): string {
  return toolName === EXECUTE_TOOL_ALIAS
    ? (wrappedToolName(input) ?? toolName)
    : toolName;
}

/**
 * Calls of this step whose arguments the output limit cut: the step ended
 * with "length" and the SDK could not parse the call's input.
 */
export function lengthTruncatedToolCalls(
  step: Pick<StepResult<ToolSet>, "finishReason" | "toolCalls">,
): TruncatedToolCall[] {
  if (step.finishReason !== "length") {
    return [];
  }
  return step.toolCalls
    .filter((call) => call.invalid === true)
    .map((call) => ({
      toolCallId: call.toolCallId,
      toolName: truncatedCallTarget(
        call.toolName,
        WidgetDataSchema.safeParse(call.input).data,
      ),
    }));
}

/**
 * Model-facing tool result for a call the output limit cut. English like
 * every other model-facing instruction; the user sees the localized pause.
 */
export function truncatedToolCallNote(
  toolName: string,
  outputTokens: number | null,
): string {
  const limit =
    outputTokens !== null && outputTokens > 0
      ? `the output limit of ${outputTokens.toLocaleString("en-US")} tokens`
      : "the output limit";
  const partSize =
    outputTokens !== null && outputTokens > 0
      ? ` (at most about ${Math.floor(outputTokens / 3).toLocaleString("en-US")} tokens each)`
      : "";
  const howTo =
    toolName === CORTEX_WRITE_ALIAS || toolName === CORTEX_EDIT_ALIAS
      ? ` For a long document: create the file with ${CORTEX_WRITE_ALIAS} holding only the first part, then add each further part with ${CORTEX_EDIT_ALIAS} (find = the file's current last line, replace = that line followed by the next part). Or save the parts as separate files (name-part-1.md, name-part-2.md, ...).`
      : "";
  return `Your "${toolName}" call was cut off: you reached ${limit} before its arguments were complete, so the tool did not run and nothing was saved. Your reasoning counts toward that limit too. Do not send the same call again: it will be cut off at the same point, and a second cut call pauses the turn. Split the work into several smaller calls${partSize}, one per step.${howTo}`;
}

/** Cut calls of this turn: model-facing note per call id. */
export class TruncatedToolCalls {
  private readonly notes = new Map<
    string,
    { note: string; omitInput: boolean }
  >();
  /** Tools cut in the most recent step; null after a step without a cut. */
  private lastStepTools: ReadonlySet<string> | null = null;

  /**
   * Record the newest finished step. Returns the pause when it cut a tool
   * that the step before it also cut.
   */
  recordStep(
    step: Pick<StepResult<ToolSet>, "finishReason" | "toolCalls" | "usage">,
  ): {
    truncated: TruncatedToolCall[];
    pause: TruncatedToolCallPause | null;
  } {
    const truncated = lengthTruncatedToolCalls(step);
    for (const call of step.toolCalls) {
      if (InvalidToolInputError.isInstance(call.error)) {
        this.notes.set(call.toolCallId, {
          note: toolValidationNote(
            call.toolName,
            toolValidationIssues(call.error),
          ),
          omitInput:
            typeof call.input === "string" ||
            (JSON.stringify(call.input)?.length ?? 0) > 4096,
        });
      }
    }
    if (truncated.length === 0) {
      this.lastStepTools = null;
      return { truncated, pause: null };
    }
    const outputTokens = step.usage.outputTokens ?? null;
    const repeated = truncated.find(
      (call) => this.lastStepTools?.has(call.toolName) === true,
    );
    this.lastStepTools = new Set(truncated.map((call) => call.toolName));
    for (const call of truncated) {
      this.notes.set(call.toolCallId, {
        note: truncatedToolCallNote(call.toolName, outputTokens),
        omitInput: true,
      });
    }
    return {
      truncated,
      pause: repeated ? { toolName: repeated.toolName, outputTokens } : null,
    };
  }

  /** A queued user message starts a new turn: earlier cuts do not count. */
  resetTurn(): void {
    this.lastStepTools = null;
  }

  /**
   * Preserve the call/result pair, give the model the validation details,
   * and omit malformed text, very large invalid input and cut arguments.
   */
  apply(messages: ModelMessage[]): ModelMessage[] {
    if (this.notes.size === 0) {
      return messages;
    }
    let changed = false;
    const next = messages.map((message): ModelMessage => {
      if (message.role === "assistant" && typeof message.content !== "string") {
        let replaced = false;
        const content = message.content.map((part) => {
          if (
            part.type !== "tool-call" ||
            !this.notes.get(part.toolCallId)?.omitInput
          ) {
            return part;
          }
          replaced = true;
          return { ...part, input: DROPPED_ARGUMENTS };
        });
        if (!replaced) {
          return message;
        }
        changed = true;
        return { ...message, content };
      }
      if (message.role === "tool") {
        let replaced = false;
        const content = message.content.map((part) => {
          const note =
            part.type === "tool-result" && part.output.type === "error-text"
              ? this.notes.get(part.toolCallId)
              : undefined;
          if (note === undefined || part.type !== "tool-result") {
            return part;
          }
          replaced = true;
          return {
            ...part,
            output: { type: "error-text" as const, value: note.note },
          };
        });
        if (!replaced) {
          return message;
        }
        changed = true;
        return { ...message, content };
      }
      return message;
    });
    return changed ? next : messages;
  }
}
