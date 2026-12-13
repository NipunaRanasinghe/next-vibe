import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import {
  DefaultFolderId,
  makeHeadlessContext,
} from "next-vibe/core/execution-context";
import {
  ErrorResponseTypes,
  type ResponseType,
} from "next-vibe/core/route/response.schema";
import { db } from "next-vibe/database";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { sendTestRequest } from "next-vibe/tooling/testing/testing-suite/send-test-request";
import { isQueryRequestValid } from "next-vibe/unified-ui/hooks/query-executor";

import { fetchThreadMessages } from "../../../ai-stream/testing/headless-test-runner";
import { IMAGE_GEN_ALIAS } from "../../../image-generation/constants";
import { SOUND_EFFECT_ALIAS } from "../../../sound-effects/constants";
import { TEXT_TO_SPEECH_ALIAS } from "../../../text-to-speech/constants";
import { chatMessages, chatThreads } from "../../db";
import { ChatMessageRole } from "../../enum";
import {
  createE2EUser,
  deleteE2EUser,
  type E2EAccount,
  seedThread,
} from "../../testing/e2e-seed";
import messages, {
  type MessageListResponseOutput,
} from "../[threadId]/messages/definition";
import type { MessagePageRequest } from "../[threadId]/messages/pagination";
import scopedSearch from "../[threadId]/messages/search/definition";
import globalSearch from "../search-messages/definition";
import definition, { type ThreadMediaResponse } from "./definition";
import { ThreadMediaType } from "./enum";

const imageUrl = "https://example.com/media/amber-lighthouse.png";
const soundUrl = "https://example.com/media/low-waves.mp3";
const videoUrl = "https://example.com/media/sunset.mp4";
const prefix = crypto.randomUUID().slice(0, 8);
const id = {
  user: `${prefix}-0000-4000-8000-000000000001`,
  image: `${prefix}-0000-4000-8000-000000000002`,
  sound: `${prefix}-0000-4000-8000-000000000003`,
  video: `${prefix}-0000-4000-8000-000000000004`,
  failed: `${prefix}-0000-4000-8000-000000000005`,
  tail: `${prefix}-0000-4000-8000-000000000006`,
};
let owner: E2EAccount;
let other: E2EAccount;
let threadId: string;

beforeAll(async () => {
  const suffix = crypto.randomUUID();
  owner = await createE2EUser(`e2e-media-owner-${suffix}@example.test`);
  other = await createE2EUser(`e2e-media-other-${suffix}@example.test`);
  threadId = await seedThread(owner, {
    rootFolderId: DefaultFolderId.PRIVATE,
    title: "Thread media fixture",
  });
  const createdAt = new Date("2026-02-01T10:00:00Z");
  const shared = { threadId, createdAt, authorId: owner.user.id };
  await db.insert(chatMessages).values([
    {
      ...shared,
      id: id.user,
      role: ChatMessageRole.USER,
      content: "Create a lighthouse.",
    },
    {
      ...shared,
      id: id.image,
      role: ChatMessageRole.TOOL,
      metadata: {
        toolCall: {
          toolCallId: "image",
          toolName: IMAGE_GEN_ALIAS,
          args: { model: "z-image-base", prompt: "Amber lighthouse" },
          result: {
            imageUrl,
            creditCost: 0.7,
            caption: `An amber lighthouse. ${"wave ".repeat(1_000)}`,
          },
        },
      },
    },
    {
      ...shared,
      id: id.sound,
      role: ChatMessageRole.TOOL,
      metadata: {
        toolCall: {
          toolCallId: "sound",
          toolName: SOUND_EFFECT_ALIAS,
          args: { prompt: "Low waves" },
          result: { audioUrl: soundUrl },
          creditsUsed: 0.4,
        },
      },
    },
    {
      ...shared,
      id: id.video,
      role: ChatMessageRole.ASSISTANT,
      metadata: {
        generatedMedia: {
          type: "video",
          url: videoUrl,
          prompt: "Sunset at the coast",
          modelId: "seed-video",
          creditCost: 2,
        },
      },
    },
    {
      ...shared,
      id: id.failed,
      role: ChatMessageRole.TOOL,
      metadata: {
        toolCall: {
          toolCallId: "failed",
          toolName: IMAGE_GEN_ALIAS,
          args: {},
          status: "failed",
          result: { imageUrl: "https://example.com/failed.png" },
        },
      },
    },
    {
      ...shared,
      id: id.tail,
      role: ChatMessageRole.ASSISTANT,
      content: "These files are ready.",
    },
  ]);
}, 30_000);

afterAll(async () => {
  if (other) {
    await deleteE2EUser(other);
  }
  if (owner) {
    await deleteE2EUser(owner);
  }
}, 30_000);

test("lists the owner's generated media with stable cursors, filters and costs", async () => {
  const first = await sendTestRequest({
    endpoint: definition.GET,
    user: owner.user,
    data: { threadId, limit: 2 },
    toolExecutionContext: undefined,
  });
  expect(first).toMatchObject({
    success: true,
    data: {
      items: [
        {
          messageId: id.video,
          type: "video",
          url: videoUrl,
          model: "seed-video",
        },
        { messageId: id.sound, type: "sound", url: soundUrl, credits: 0.4 },
      ],
      nextCursor: id.sound,
    },
  });
  const second = await sendTestRequest({
    endpoint: definition.GET,
    user: owner.user,
    data: { threadId, cursor: id.sound, limit: 2 },
    toolExecutionContext: undefined,
  });
  expect(second).toMatchObject({
    success: true,
    data: {
      items: [
        {
          messageId: id.image,
          type: "image",
          url: imageUrl,
          promptSummary: "Amber lighthouse",
          model: "z-image-base",
          credits: 0.7,
        },
      ],
      nextCursor: null,
    },
  });
  const filtered = await sendTestRequest({
    endpoint: definition.GET,
    user: owner.user,
    data: { threadId, type: ThreadMediaType.IMAGE },
    toolExecutionContext: undefined,
  });
  expect(filtered).toMatchObject({
    success: true,
    data: { items: [{ messageId: id.image }], nextCursor: null },
  });
});

test("lists another readable thread by threadId and defaults to the running chat", async () => {
  // The AI runs in `threadId` and asks for an older chat of the same owner.
  const olderId = await seedThread(owner, {
    rootFolderId: DefaultFolderId.PRIVATE,
    title: "Older voice chat",
  });
  const speechUrl = "https://example.com/media/voice-note.mp3";
  await db.insert(chatMessages).values({
    threadId: olderId,
    role: ChatMessageRole.TOOL,
    authorId: owner.user.id,
    metadata: {
      toolCall: {
        toolCallId: "speech",
        toolName: "execute-tool",
        args: {
          toolName: TEXT_TO_SPEECH_ALIAS,
          input: { text: "Good morning", voiceId: "elevenlabs-river" },
        },
        result: { result: { audioUrl: speechUrl, creditCost: 1.4 } },
      },
    },
  });
  const inChat = (
    user: E2EAccount["user"],
    currentThreadId: string,
    target: string | undefined,
  ): Promise<ResponseType<ThreadMediaResponse>> =>
    sendTestRequest({
      endpoint: definition.GET,
      user,
      data: { threadId: target },
      toolExecutionContext: {
        ...makeHeadlessContext(undefined, currentThreadId, "UTC"),
        rootFolderId: DefaultFolderId.PRIVATE,
      },
    });

  const current = await inChat(owner.user, threadId, undefined);
  expect(current.success && current.data.items.map((i) => i.messageId)).toEqual(
    [id.video, id.sound, id.image],
  );
  expect(await inChat(owner.user, threadId, olderId)).toMatchObject({
    success: true,
    data: {
      items: [
        {
          type: "audio",
          url: speechUrl,
          model: "elevenlabs-river",
          promptSummary: "Good morning",
          credits: 1.4,
        },
      ],
      nextCursor: null,
    },
  });
  // Another account's AI never reads the owner's private chat.
  const othersChat = await seedThread(other, {
    rootFolderId: DefaultFolderId.PRIVATE,
    title: "Other chat",
  });
  expect(await inChat(other.user, othersChat, olderId)).toMatchObject({
    success: false,
    errorType: ErrorResponseTypes.FORBIDDEN,
  });
});

test("rejects a foreign private thread and honors shared and lead ownership", async () => {
  const run = (
    user: E2EAccount["user"],
  ): Promise<ResponseType<ThreadMediaResponse>> =>
    sendTestRequest({
      endpoint: definition.GET,
      user,
      data: { threadId },
      toolExecutionContext: undefined,
    });
  expect(await run(other.user)).toMatchObject({
    success: false,
    errorType: ErrorResponseTypes.FORBIDDEN,
  });
  const sharedId = await seedThread(owner, {
    rootFolderId: DefaultFolderId.SHARED,
    title: "Shared generated media",
    rolesView: [UserPermissionRole.CUSTOMER],
  });
  const shared = await sendTestRequest({
    endpoint: definition.GET,
    user: other.user,
    data: { threadId: sharedId },
    toolExecutionContext: undefined,
  });
  expect(shared.success).toBe(true);

  const leadThreadId = crypto.randomUUID();
  await db.insert(chatThreads).values({
    id: leadThreadId,
    leadId: owner.user.leadId,
    rootFolderId: DefaultFolderId.BACKGROUND,
    title: "Lead thread",
    rolesView: [UserPermissionRole.PUBLIC],
  });
  try {
    const asLead = (
      leadId: string,
    ): Promise<ResponseType<ThreadMediaResponse>> =>
      sendTestRequest({
        endpoint: definition.GET,
        user: { isPublic: true, leadId, roles: [UserPermissionRole.PUBLIC] },
        data: { threadId: leadThreadId },
        toolExecutionContext: undefined,
      });
    expect((await asLead(owner.user.leadId)).success).toBe(true);
    expect(await asLead(other.user.leadId)).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.FORBIDDEN,
    });
  } finally {
    await db.delete(chatThreads).where(eq(chatThreads.id, leadThreadId));
  }
  const incognito = await sendTestRequest({
    endpoint: definition.GET,
    user: owner.user,
    data: { threadId, rootFolderId: DefaultFolderId.INCOGNITO },
    toolExecutionContext: undefined,
  });
  expect(incognito).toMatchObject({
    success: false,
    errorType: ErrorResponseTypes.FORBIDDEN,
  });
});

test("both message searches recover tool result names and exact URLs in bounded snippets", async () => {
  const scoped = await sendTestRequest({
    endpoint: scopedSearch.GET,
    user: owner.user,
    data: { query: imageUrl, pagination: { page: 1, limit: 20 } },
    urlPathParams: { threadId },
    toolExecutionContext: undefined,
  });
  expect(scoped.success).toBe(true);
  if (!scoped.success) {
    return;
  }
  expect(scoped.data.results).toHaveLength(1);
  expect(scoped.data.results[0]?.content).toContain(IMAGE_GEN_ALIAS);
  expect(scoped.data.results[0]?.headline).toContain(imageUrl);
  expect(scoped.data.results[0]?.content?.length).toBeLessThanOrEqual(2_000);
  const global = await sendTestRequest({
    endpoint: globalSearch.GET,
    user: owner.user,
    data: {
      query: "amber lighthouse",
      filters: { role: ChatMessageRole.TOOL },
    },
    toolExecutionContext: undefined,
  });
  expect(global).toMatchObject({
    success: true,
    data: {
      results: [
        { messageId: id.image, headline: expect.stringContaining(imageUrl) },
      ],
    },
  });
});

function readMessages(
  page: MessagePageRequest,
): Promise<ResponseType<MessageListResponseOutput>> {
  return sendTestRequest({
    endpoint: messages.GET,
    user: owner.user,
    data: { rootFolderId: DefaultFolderId.PRIVATE, limit: 2, ...page },
    urlPathParams: { threadId },
    toolExecutionContext: undefined,
  });
}

test("messages GET pages to the latest block, before it, and forward again", async () => {
  const latest = await readMessages({});
  expect(latest).toMatchObject({
    success: true,
    data: {
      messages: [{ id: id.failed }, { id: id.tail }],
      nextBefore: id.failed,
    },
  });
  const previous = await readMessages({ before: id.failed });
  expect(previous).toMatchObject({
    success: true,
    data: {
      messages: [{ id: id.sound }, { id: id.video }],
      nextBefore: id.sound,
    },
  });
  expect(await readMessages({ before: id.sound })).toMatchObject({
    success: true,
    data: { messages: [{ id: id.user }, { id: id.image }], nextBefore: null },
  });
  expect(await readMessages({ after: id.user })).toMatchObject({
    success: true,
    data: {
      messages: [{ id: id.image }, { id: id.sound }],
      nextAfter: id.sound,
    },
  });
  expect(
    await readMessages({ after: id.sound, before: id.tail }),
  ).toMatchObject({
    success: true,
    data: { messages: [{ id: id.video }, { id: id.failed }], nextAfter: null },
  });
});

test("messages GET bounds the default page for a large thread", async () => {
  const largeThread = await seedThread(owner, {
    rootFolderId: DefaultFolderId.PRIVATE,
    title: "Long transcript",
  });
  await db.insert(chatMessages).values(
    [...Array<undefined>(60).keys()].map((index) => ({
      threadId: largeThread,
      role: ChatMessageRole.USER,
      content: `Message ${index}`,
      createdAt: new Date(Date.UTC(2026, 1, 1, 10, index)),
    })),
  );
  const result = await sendTestRequest({
    endpoint: messages.GET,
    user: owner.user,
    data: { rootFolderId: DefaultFolderId.PRIVATE },
    urlPathParams: { threadId: largeThread },
    toolExecutionContext: undefined,
  });
  expect(result.success).toBe(true);
  if (!result.success) {
    return;
  }
  expect(result.data.messages).toHaveLength(50);
  expect(result.data.messages[0]?.content).toBe("Message 10");
  expect(result.data.messages.at(-1)?.content).toBe("Message 59");
  expect(result.data.nextBefore).toBe(result.data.messages[0]?.id);
  const fullTranscript = await fetchThreadMessages(largeThread, owner.user);
  expect(fullTranscript).toHaveLength(60);
  expect(fullTranscript[0]?.content).toBe("Message 0");
  expect(fullTranscript.at(-1)?.content).toBe("Message 59");
});

test("holds browser auto-fetch until a threadId is present", () => {
  expect(isQueryRequestValid(definition.GET, {})).toBe(false);
  expect(isQueryRequestValid(definition.GET, { type: ThreadMediaType.IMAGE })).toBe(
    false,
  );
  expect(isQueryRequestValid(definition.GET, { threadId })).toBe(true);
});
