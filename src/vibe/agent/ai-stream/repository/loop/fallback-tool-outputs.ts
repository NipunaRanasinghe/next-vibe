/**
 * In-turn results of discovered tools the loop executes itself.
 *
 * A model may call a tool that is not in the SDK's tool set (found via
 * tool-help, or named in prompt-engineered markup). The SDK answers such a
 * call with "Model tried to call unavailable tool" and starts the next step
 * without waiting for the stream consumer, while onToolError runs the tool
 * through execute-tool (tool-parts.ts). The model then read "unavailable"
 * although the tool ran (prod 2026-12-07: a generate_image refusal with a
 * clear fix never reached Uncensored LM). The consumer settles each call
 * here; the next step waits for those calls and reads their real outcome.
 */

import "server-only";

import type { ToolResultOutput } from "@ai-sdk/provider-utils";
import type { ModelMessage } from "ai";

/** Model output of one fallback call, or null to keep the SDK's own error. */
type FallbackOutcome = ToolResultOutput | null;

export class FallbackToolOutputs {
  private readonly pending = new Map<
    string,
    PromiseWithResolvers<FallbackOutcome>
  >();
  private readonly outputs = new Map<string, ToolResultOutput>();
  private readonly rejectedInputs = new Set<string>();

  private entry(toolCallId: string): PromiseWithResolvers<FallbackOutcome> {
    let entry = this.pending.get(toolCallId);
    if (!entry) {
      entry = Promise.withResolvers<FallbackOutcome>();
      this.pending.set(toolCallId, entry);
    }
    return entry;
  }

  /** Record a call's outcome. The first outcome wins. */
  settle(toolCallId: string, output: FallbackOutcome, rejectedInput = false): void {
    const entry = this.entry(toolCallId);
    if (output && !this.outputs.has(toolCallId)) {
      this.outputs.set(toolCallId, output);
      if (rejectedInput) {
        this.rejectedInputs.add(toolCallId);
      }
    }
    entry.resolve(output);
  }

  rejectedInput(toolCallId: string): boolean {
    return this.rejectedInputs.has(toolCallId);
  }

  /**
   * Wait until the consumer settled these calls. Resolves early when the
   * turn aborts; `close()` releases waiters once the consumer stops.
   */
  async settled(
    toolCallIds: readonly string[],
    signal: AbortSignal,
  ): Promise<void> {
    if (toolCallIds.length === 0 || signal.aborted) {
      return;
    }
    const aborted = Promise.withResolvers<void>();
    const onAbort = (): void => aborted.resolve();
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      await Promise.race([
        Promise.all(toolCallIds.map((id) => this.entry(id).promise)),
        aborted.promise,
      ]);
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  }

  /** The consumer stopped: nothing will settle the remaining calls. */
  close(): void {
    for (const entry of this.pending.values()) {
      entry.resolve(null);
    }
  }

  /** Replace the SDK's error for each settled call with the real outcome. */
  apply(messages: ModelMessage[]): ModelMessage[] {
    if (this.outputs.size === 0) {
      return messages;
    }
    let changed = false;
    const next = messages.map((message) => {
      if (message.role !== "tool") {
        return message;
      }
      let replaced = false;
      const content = message.content.map((part) => {
        const output =
          part.type === "tool-result" && part.output.type === "error-text"
            ? this.outputs.get(part.toolCallId)
            : undefined;
        if (!output || part.type !== "tool-result") {
          return part;
        }
        replaced = true;
        return { ...part, output };
      });
      if (!replaced) {
        return message;
      }
      changed = true;
      return { ...message, content };
    });
    return changed ? next : messages;
  }
}
