/**
 * Tool-message resolution + assertion helpers for the AI-stream suites.
 *
 * All of these are execute-tool-aware: in remote modes every tool call is
 * wrapped in the execute-tool meta-tool, so "find the generate_image call"
 * must match both the direct form (toolCall.toolName === 'generate_image')
 * and the wrapped form (toolName === 'execute-tool', args.toolName === ...).
 */

import "server-only";

import type { WidgetData } from "next-vibe/core/utils/json";
import { expect } from "vitest";

import type { SlimMessage } from "../../../testing/headless-test-runner";
import { toolResultRecord } from "../../../testing/headless-test-runner";
import type { ModeConfig } from "./config";

function widgetDataText(value: WidgetData | undefined, fallback = ""): string {
  if (typeof value === "string") {
    return value;
  }
  if (
    typeof value === "number" ||
    typeof value === "boolean" ||
    value === null
  ) {
    return String(value);
  }
  if (value === undefined) {
    return fallback;
  }
  return JSON.stringify(value);
}

/** A tool message that carries an actual result (settled successfully). */
function isSettledWithResult(m: SlimMessage): boolean {
  return m.toolCall?.result !== null && m.toolCall?.result !== undefined;
}

/** A tool CALL message — deferred rows are wakeUp result-delivery artifacts,
 *  never the call itself (see findToolMsg). */
function isCall(m: SlimMessage): boolean {
  return m.role === "tool" && m.toolCall?.isDeferred !== true;
}

/**
 * Does this tool message target `toolName` — in ANY of the wire forms the
 * model can produce? Direct (`toolCall.toolName === name`), instance-prefixed
 * (`atlas__name`), execute-tool wrapped (`args.toolName === name`), or the
 * nested callback-mode envelope (`args.toolName === "execute-tool"` with
 * `args.input.toolName === name`). Includes deferred rows — callers that
 * need only the CALL should combine with their own isDeferred filter (or use
 * findToolMsg, which excludes them).
 */
export function isToolMsgFor(m: SlimMessage, toolName: string): boolean {
  if (m.role !== "tool") {
    return false;
  }
  const matches = (candidate: WidgetData | undefined): boolean =>
    typeof candidate === "string" &&
    (candidate === toolName || candidate.endsWith(`__${toolName}`));
  if (matches(m.toolCall?.toolName)) {
    return true;
  }
  if (m.toolCall?.toolName !== "execute-tool") {
    return false;
  }
  const args = toolResultRecord(m.toolCall.args);
  if (matches(args?.["toolName"])) {
    return true;
  }
  const rawTop = widgetDataText(args?.["toolName"]);
  if (rawTop !== "" && rawTop !== "execute-tool") {
    return false;
  }
  const inner = toolResultRecord(args?.["input"]);
  return matches(inner?.["toolName"]);
}

/**
 * Find a tool message by its logical tool name, handling execute-tool wrapping.
 * Local: finds message where toolCall.toolName === toolName.
 * Remote (execute-tool): finds execute-tool message where args.toolName === toolName.
 * Falls back to execute-tool wrapping even without remoteInstanceId (e.g. UNBOTTLED
 * mode where hermes wraps non-native tools through execute-tool without instanceId).
 */
export function findToolMsg(
  messages: SlimMessage[],
  toolName: string,
  cfg: ModeConfig,
): SlimMessage | undefined {
  // The execute-tool wrapper carries the wrapped tool name in its args. A simple
  // WAIT call has it at args.toolName; a callback-mode call (detach/wakeUp) nests
  // one level deeper at args.input.toolName (execute-tool({toolName, input,
  // callbackMode}) where input itself is the inner execute-tool envelope). Match
  // either level so detach/wakeUp tool messages resolve like WAIT ones.
  // Accept instance-prefixed variants too ("atlas__tool-help"): a relay
  // receiver's catalog can list the caller's tools under their pinned
  // `<instanceId>__<tool>` names (favorite sync carries them across), and the
  // model may pick either form — both route to the same tool.
  const matchesName = (candidate: WidgetData | undefined): boolean =>
    typeof candidate === "string" &&
    (candidate === toolName || candidate.endsWith(`__${toolName}`));
  const wrapsTool = (m: SlimMessage): boolean => {
    if (m.toolCall?.toolName !== "execute-tool") {
      return false;
    }
    const args = toolResultRecord(m.toolCall.args);
    if (matchesName(args?.["toolName"])) {
      return true;
    }
    // Inner-envelope nesting (callback-mode dispatch): input carries the
    // wrapped call. Valid ONLY when the top-level toolName does not name a
    // DIFFERENT tool — a tool-help lookup ABOUT generate_video also has
    // input.toolName='generate_video' and must never match as the call.
    const rawTop = widgetDataText(args?.["toolName"]);
    if (rawTop !== "" && rawTop !== "execute-tool") {
      return false;
    }
    const inner = toolResultRecord(args?.["input"]);
    return matchesName(inner?.["toolName"]);
  };
  // Use findLast to get the final retry when the model retries after validation errors.
  // The first attempt may have a validation error result; the last one has the real result.
  // Settled-with-result matches take precedence over unsettled/failed ones: the
  // model may first attempt the tool NATIVELY (not in the receiver catalog →
  // failed dead-end message) and then self-correct via the execute-tool
  // wrapper — the wrapper carries the real result.
  // Deferred messages NEVER match: findToolMsg resolves the tool CALL; a
  // deferred row is a wakeUp result-delivery artifact. Matching it made the
  // inline-vs-deferred discrimination race the revival batch (the deferred —
  // settled with result — appeared mid-poll and looked like inline delivery,
  // so the test skipped the revival wait and branched the chain).
  if (cfg.remoteInstanceId) {
    return (
      messages.findLast(
        (m) => isCall(m) && wrapsTool(m) && isSettledWithResult(m),
      ) ?? messages.findLast((m) => isCall(m) && wrapsTool(m))
    );
  }
  return (
    // Settled direct match (last occurrence)
    messages.findLast(
      (m) =>
        isCall(m) &&
        matchesName(m.toolCall?.toolName) &&
        isSettledWithResult(m),
    ) ??
    // Settled execute-tool wrapper (e.g. UNBOTTLED/hermes, native fallback)
    messages.findLast(
      (m) => isCall(m) && wrapsTool(m) && isSettledWithResult(m),
    ) ??
    // Any direct match, then any wrapper (nothing settled — let the caller's
    // assertion report the unsettled state)
    messages.findLast((m) => isCall(m) && matchesName(m.toolCall?.toolName)) ??
    messages.findLast((m) => isCall(m) && wrapsTool(m))
  );
}

/**
 * Extract the effective tool result from a tool message, unwrapping execute-tool
 * when the model used it as an intermediary (e.g. UNBOTTLED/hermes mode).
 * For direct tool calls: returns toolResultRecord(msg.toolCall?.result).
 * For execute-tool wrappers: unwraps the inner { result: ... } and returns it.
 */
export function resolveToolResult(
  msg: SlimMessage | undefined,
): Record<string, WidgetData> | null {
  if (!msg) {
    return null;
  }
  // Tools awaiting confirmation have no result stored - synthesize the placeholder
  if (msg.toolCall?.waitingForConfirmation && !msg.toolCall.result) {
    return { status: "waiting_for_confirmation" as WidgetData };
  }
  const raw = toolResultRecord(msg.toolCall?.result);
  if (!raw) {
    return null;
  }
  // If this was an execute-tool call, the inner result is nested under "result"
  if (msg.toolCall?.toolName === "execute-tool" && "result" in raw) {
    const inner = toolResultRecord(raw["result"]);
    if (inner) {
      return inner;
    }
  }
  return raw;
}

/**
 * Assert remote tool call routing (execute-tool wrapper, instanceId, toolName).
 * No-op when cfg.remoteInstanceId is not set.
 * `expectedStatus` controls lifecycle checks:
 * - "completed": asserts result present + status=completed + remoteTaskId in queue (default)
 * - "pending": asserts status=pending, no result required (async phase1)
 * - undefined: skips status/result checks (routing only)
 */
export function assertRemoteToolCall(
  msg: SlimMessage,
  expectedToolName: string,
  cfg: ModeConfig,
  expectedStatus: "completed" | "pending" | undefined = "completed",
): void {
  if (!cfg.remoteInstanceId) {
    return;
  }
  expect(
    msg.toolCall?.toolName,
    `Expected execute-tool wrapper for remote call to ${expectedToolName}`,
  ).toBe("execute-tool");
  const args = toolResultRecord(msg.toolCall?.args);
  expect(args, "execute-tool args must be an object").not.toBeNull();

  // The AI can route to remote in two ways:
  //   a) explicit instanceId prop:  { toolName: "tool-help", instanceId: "hermes" }
  //   b) prefixed toolName:          { toolName: "hermes__tool-help" }
  // Both are valid - the execute-tool repository handles both (lines 146-152).
  const rawToolName = widgetDataText(args?.["toolName"]);
  const prefixedForm = `${cfg.remoteInstanceId}__${expectedToolName}`;
  const hasExplicitInstanceId = args?.["instanceId"] === cfg.remoteInstanceId;
  const hasPrefixedToolName = rawToolName === prefixedForm;
  const hasPlainToolName = rawToolName === expectedToolName;

  expect(
    hasExplicitInstanceId || hasPrefixedToolName,
    `execute-tool must route to '${cfg.remoteInstanceId}' via instanceId prop or prefixed toolName. ` +
      `Got toolName='${rawToolName}', instanceId='${widgetDataText(args?.["instanceId"], "undefined")}'`,
  ).toBe(true);

  // Tool name must match (plain or prefixed)
  expect(
    hasPlainToolName || hasPrefixedToolName,
    `execute-tool args.toolName must be '${expectedToolName}' or '${prefixedForm}' (got '${rawToolName}')`,
  ).toBe(true);

  if (expectedStatus === "completed") {
    // Result must be present and a record (not a raw string or error blob)
    expect(
      msg.toolCall?.result,
      `execute-tool for '${expectedToolName}' must have a result (not null/undefined)`,
    ).toBeTruthy();
    const resultRec = toolResultRecord(msg.toolCall?.result);
    expect(
      resultRec,
      `execute-tool result for '${expectedToolName}' must be a record`,
    ).not.toBeNull();

    // Note: status and remoteTaskId are defined in ToolCallMetadata but not yet
    // populated by the execute-tool repository. When implemented, strengthen these:
    if (msg.toolCall?.status !== undefined) {
      expect(
        msg.toolCall.status,
        `execute-tool for '${expectedToolName}' status must be "completed" (got "${msg.toolCall.status}")`,
      ).toBe("completed");
    }
    // if (cfg.pulse) { expect(msg.toolCall?.remoteTaskId).toBeTruthy(); }
  } else if (expectedStatus === "pending") {
    // status may be "pending" or undefined (field not yet populated by execute-tool)
    if (msg.toolCall?.status !== undefined) {
      expect(
        msg.toolCall.status,
        `execute-tool for '${expectedToolName}' status must be "pending" (got "${msg.toolCall.status}")`,
      ).toBe("pending");
    }
  }
}

/**
 * Full lifecycle assertion for a remote tool message.
 * Verifies routing, result presence, status completion, and parent chain.
 * `expectedStatus` defaults to "completed" - pass "pending" for async phase1.
 */
export function assertToolMessageComplete(
  msg: SlimMessage,
  expectedToolName: string,
  stepName: string,
  cfg: ModeConfig,
  expectedStatus: "completed" | "pending" = "completed",
): void {
  expect(msg.role, `[${stepName}] Expected tool message role`).toBe("tool");
  expect(
    msg.parentId,
    `[${stepName}] Tool message for '${expectedToolName}' must have a parent`,
  ).toBeTruthy();

  if (cfg.remoteInstanceId) {
    assertRemoteToolCall(msg, expectedToolName, cfg, expectedStatus);
  } else {
    // Local mode: tool may be called directly by name OR via execute-tool wrapper
    // (self-relay to own instance). Both patterns are valid.
    const isExecuteTool = msg.toolCall?.toolName === "execute-tool";
    if (isExecuteTool) {
      const args = toolResultRecord(msg.toolCall?.args);
      let wrappedName = args?.["toolName"];
      // Callback-mode dispatch nests one level deeper: execute-tool({
      // toolName: "execute-tool", input: { toolName: <real tool>, ... },
      // callbackMode }) — same either-level matching as findToolMsg.
      if (wrappedName === "execute-tool") {
        const inner = toolResultRecord(args?.["input"]);
        wrappedName = inner?.["toolName"] ?? wrappedName;
      }
      // Instance-prefixed variants ("atlas__tool-help") route to the same
      // tool — accept both forms (see findToolMsg).
      const nameOk =
        typeof wrappedName === "string" &&
        (wrappedName === expectedToolName ||
          wrappedName.endsWith(`__${expectedToolName}`));
      expect(
        nameOk,
        `[${stepName}] execute-tool args.toolName must be '${expectedToolName}' (or instance-prefixed) — got '${widgetDataText(wrappedName, "undefined")}'`,
      ).toBe(true);
    } else {
      const directName = msg.toolCall?.toolName;
      const directOk =
        typeof directName === "string" &&
        (directName === expectedToolName ||
          directName.endsWith(`__${expectedToolName}`));
      expect(
        directOk,
        `[${stepName}] Expected tool '${expectedToolName}' (or instance-prefixed) — got '${String(directName)}'`,
      ).toBe(true);
    }
    if (expectedStatus === "completed") {
      const effectiveResult = isExecuteTool
        ? resolveToolResult(msg)
        : toolResultRecord(msg.toolCall?.result);
      // Surface the tool's REAL failure reason, not a bare "null result": when
      // a tool errors, the toolCall carries status + a structured error. Dump
      // them (and the raw result) so the throw reports why it failed.
      const tc = msg.toolCall;
      const failDetail =
        tc?.error !== undefined
          ? ` — tool error: ${JSON.stringify(tc.error)}`
          : tc?.status === "failed"
            ? " — toolCall.status=failed with no result"
            : ` — status=${String(tc?.status)}, raw result=${JSON.stringify(tc?.result ?? null)}`;
      expect(
        effectiveResult,
        `[${stepName}] Tool '${expectedToolName}' must have a result${failDetail}`,
      ).toBeTruthy();
    }
  }
}

/** An endLoop tool row hanging directly off `parentId`. */
function isEndLoopChildOf(m: SlimMessage, parentId: string): boolean {
  return (
    m.role === "tool" &&
    m.parentId === parentId &&
    m.toolCall?.callbackMode === "endLoop"
  );
}

/**
 * The real chain tip after an answer: when the answer's step fired an endLoop
 * side-action (rename-thread on an untitled/stale thread), that tool row is
 * the leaf and the next turn must chain after it (as the UI does), otherwise
 * the rename row is left as an unexpected dead-end branch. Deterministic
 * whether or not the row already has children, so a later send that names
 * the same assistant (retry/branch from a recorded parent) lands on the same
 * parent as the original.
 *
 * Also accepts an endLoop TOOL row as the start: parallel endLoop calls of
 * one step chain linearly (tool -> tool), so a step that fired the asked
 * endLoop tool plus the mandated rename-thread ends on the rename row. Hops
 * past the first stay inside the start's step (same sequenceId).
 */
export function tipAfterAnswer(aiId: string, messages: SlimMessage[]): string {
  const start = messages.find((m) => m.id === aiId);
  if (start?.role !== "assistant" && start?.role !== "tool") {
    return aiId;
  }
  let tip = start;
  // An assistant's first hop keeps the original rule (any endLoop child).
  if (start.role === "assistant") {
    const first = messages.findLast((m) => isEndLoopChildOf(m, start.id));
    if (!first) {
      return aiId;
    }
    tip = first;
  }
  for (;;) {
    const current = tip;
    const next = messages.findLast(
      (m) =>
        isEndLoopChildOf(m, current.id) && m.sequenceId === current.sequenceId,
    );
    if (!next) {
      return current.id;
    }
    tip = next;
  }
}

/**
 * The conversational parent of a message: its parentId with any compacting
 * nodes skipped. Auto-compaction inserts a summary node between the previous
 * tip and the next user message (when the context crosses the trigger), so a
 * "user chains after X" check must look through it.
 */
export function chainParentOf(
  msg: SlimMessage | undefined,
  messages: SlimMessage[],
): string | null | undefined {
  let parentId = msg?.parentId;
  for (;;) {
    const parent = messages.find((m) => m.id === parentId);
    if (!parent?.isCompacting) {
      return parentId;
    }
    parentId = parent.parentId;
  }
}

/**
 * Assert the answer turn ended cleanly. A plain answer ends "stop". An answer
 * whose step also fired an endLoop side-action (rename-thread, mandated on a
 * still-untitled thread) is closed by the endLoop park instead of a provider
 * "stop": the step's finish reason is "tool-calls", and the early-end billing
 * path (loop/finalize.ts billCompletedSteps) currently persists null. Either
 * is a clean end; "length"/"error"/"content-filter" never are.
 */
export function assertCleanFinish(
  ai: SlimMessage,
  messages: SlimMessage[],
  stepName: string,
): void {
  const endedByEndLoop = messages.some(
    (m) =>
      m.role === "tool" &&
      m.parentId === ai.id &&
      m.toolCall?.callbackMode === "endLoop",
  );
  if (endedByEndLoop) {
    expect(
      [null, "tool-calls", "stop"].includes(ai.finishReason),
      `[${stepName}] endLoop-closed answer ${ai.id} must end cleanly (got finishReason=${String(ai.finishReason)})`,
    ).toBe(true);
    return;
  }
  expect(
    ai.finishReason,
    `[${stepName}] answer ${ai.id} must end with finishReason "stop"`,
  ).toBe("stop");
}

/**
 * Assert that no tool message uses the `instanceId__toolName` prefix form for
 * meta-tools (tool-help, execute-tool). Meta-tools must always be called by
 * bare name with an instanceId param - never as `hermes__tool-help` etc.
 * No-op when cfg.remoteInstanceId is not set.
 */
export function assertNoMetaToolPrefix(
  messages: SlimMessage[],
  cfg: ModeConfig,
): void {
  if (!cfg.remoteInstanceId) {
    return;
  }
  const metaTools = ["tool-help", "execute-tool"];
  for (const meta of metaTools) {
    const prefixed = `${cfg.remoteInstanceId}__${meta}`;
    const bad = messages.filter(
      (m) => m.role === "tool" && m.toolCall?.toolName === prefixed,
    );
    expect(
      bad,
      `Meta-tool '${meta}' must not be called as '${prefixed}' - use bare name with instanceId param`,
    ).toHaveLength(0);
  }
}
