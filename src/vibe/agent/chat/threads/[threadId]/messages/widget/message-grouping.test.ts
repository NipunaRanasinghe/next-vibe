import { describe, expect, it } from "bun:test";

import type { ChatMessage } from "../../../../db";
import { ChatMessageRole, ThreadStreamingState } from "../../../../enum";
import { groupMessagesBySequence, sumGroupCreditCost } from "./message-grouping";
import { getStreamProgressTarget } from "./stream-progress";

let clock = Date.parse("2026-11-30T21:00:00Z");

function msg(
  id: string,
  role: ChatMessageRole,
  sequenceId: string | null,
  content = "",
): ChatMessage {
  clock += 1000;
  return {
    id,
    threadId: "thread",
    role,
    content,
    parentId: null,
    sequenceId,
    authorId: null,
    authorName: null,
    isAI: role !== ChatMessageRole.USER,
    model: null,
    skill: null,
    errorType: null,
    errorMessage: null,
    errorCode: null,
    metadata: {},
    upvotes: 0,
    downvotes: 0,
    createdAt: new Date(clock),
    updatedAt: new Date(clock),
  };
}

describe("sumGroupCreditCost", () => {
  it("counts a settled multi-step turn once and includes other settled charges", () => {
    expect(
      sumGroupCreditCost([
        { metadata: { stepCreditCost: 6.5 } },
        { metadata: null },
        { metadata: { creditCost: 19.5, stepCreditCost: 6.5 } },
        { metadata: { creditCost: 1.25 } },
      ]),
    ).toBe(20.75);
  });

  it("distinguishes a free turn from a turn with no settled cost", () => {
    expect(
      sumGroupCreditCost([{}, { metadata: { stepCreditCost: 6.5 } }]),
    ).toBeNull();
    expect(sumGroupCreditCost([{ metadata: { creditCost: 0 } }])).toBe(0);
  });
});

describe("groupMessagesBySequence", () => {
  it("keeps an empty streaming continuation in the group that owns its header", () => {
    const user = msg("u1", ChatMessageRole.USER, null);
    const first = msg("a1", ChatMessageRole.ASSISTANT, "seq-1", "Checking");
    const continuation = msg("a2", ChatMessageRole.ASSISTANT, "seq-1");
    const messages = [user, first, continuation];

    expect(groupMessagesBySequence(messages)).toEqual([
      { primary: user, continuations: [], sequenceId: null },
      {
        primary: first,
        continuations: [continuation],
        sequenceId: "seq-1",
      },
    ]);
    expect(
      getStreamProgressTarget(messages, ThreadStreamingState.STREAMING),
    ).toEqual({ location: "message", messageId: continuation.id });
  });

  it("keeps unchanged groups as the same objects when one message changes", () => {
    const user = msg("u1", ChatMessageRole.USER, null);
    const first = msg("a1", ChatMessageRole.ASSISTANT, "seq-1", "done");
    const tool = msg("t1", ChatMessageRole.TOOL, "seq-1");
    const user2 = msg("u2", ChatMessageRole.USER, null);
    const streaming = msg("a2", ChatMessageRole.ASSISTANT, "seq-2", "Hel");

    const before = groupMessagesBySequence([
      user,
      first,
      tool,
      user2,
      streaming,
    ]);
    // A content delta replaces only the streaming message object.
    const delta: ChatMessage = { ...streaming, content: "Hello" };
    const after = groupMessagesBySequence([user, first, tool, user2, delta]);

    expect(after).toHaveLength(4);
    expect(after[0]).toBe(before[0]);
    expect(after[1]).toBe(before[1]);
    expect(after[1]?.continuations).toEqual([tool]);
    expect(after[2]).toBe(before[2]);
    expect(after[3]).not.toBe(before[3]);
    expect(after[3]?.primary.content).toBe("Hello");
  });

  it("rebuilds a group when a continuation is added or replaced", () => {
    const first = msg("a1", ChatMessageRole.ASSISTANT, "seq-1");
    const tool = msg("t1", ChatMessageRole.TOOL, "seq-1");
    const before = groupMessagesBySequence([first]);
    const added = groupMessagesBySequence([first, tool]);
    expect(added[0]).not.toBe(before[0]);
    expect(added[0]?.continuations).toEqual([tool]);

    const updatedTool: ChatMessage = { ...tool, content: "result" };
    const replaced = groupMessagesBySequence([first, updatedTool]);
    expect(replaced[0]).not.toBe(added[0]);
    expect(replaced[0]?.continuations[0]).toBe(updatedTool);
    expect(groupMessagesBySequence([first, updatedTool])[0]).toBe(replaced[0]);
  });
});
