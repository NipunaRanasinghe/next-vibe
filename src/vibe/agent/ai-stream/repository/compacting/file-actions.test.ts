import type { ModelMessage } from "ai";
import { expect, it } from "bun:test";

import { compactedFileActions } from "./file-actions";

it("uses the paths and outcomes of completed file tools, independent of assistant claims", () => {
  const messages: ModelMessage[] = [
    { role: "assistant", content: [
      { type: "tool-call", toolCallId: "write", toolName: "execute-tool", input: {
        toolName: "cortex-write", input: { path: "chapter.md", content: "Chapter one" },
      } },
      { type: "tool-call", toolCallId: "failed", toolName: "cortex-write", input: {
        path: "/documents/failed.md",
      } },
      { type: "tool-call", toolCallId: "pending", toolName: "cortex-write", input: {
        path: "/documents/pending.md",
      } },
    ] },
    { role: "tool", content: [
      { type: "tool-result", toolCallId: "write", toolName: "execute-tool", output: {
        type: "json", value: { result: { responsePath: "/documents/book/chapter.md", size: 11 } },
      } },
      { type: "tool-result", toolCallId: "failed", toolName: "cortex-write", output: {
        type: "error-text", value: "Validation failed",
      } },
      { type: "tool-result", toolCallId: "pending", toolName: "cortex-write", output: {
        type: "json", value: { status: "pending" },
      } },
    ] },
    { role: "assistant", content: "I did not write /documents/chapter.md." },
  ];

  expect(compactedFileActions(messages, [])).toBe(
    'File changes reported by Cortex tools (in order):\n- Saved "/documents/book/chapter.md"',
  );
});

it("keeps the original write receipt when context conversion clipped the echoed file", () => {
  const messages: ModelMessage[] = [
    { role: "tool", content: [
      { type: "tool-result", toolCallId: "large-write", toolName: "cortex-write", output: {
        type: "text", value: '{"responseContent":"[Tool result truncated',
      } },
    ] },
  ];
  const actions = compactedFileActions(messages, [{
    metadata: {
      toolCall: {
        toolCallId: "large-write",
        toolName: "cortex-write",
        args: { path: "chapter.md" },
        result: {
          responseContent: "long text".repeat(9000),
          responsePath: "/documents/book/chapter.md",
          size: 90000,
        },
      },
    },
  }]);

  expect(actions).toEndWith('- Saved "/documents/book/chapter.md"');
  expect(actions).not.toContain("long text");
});
