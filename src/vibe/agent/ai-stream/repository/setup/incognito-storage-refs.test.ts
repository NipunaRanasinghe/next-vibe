/**
 * 2026-12-11 hardening: client-supplied incognito history must not make the
 * server read storage files the caller does not own.
 */
import { describe, expect, it, spyOn } from "bun:test";
import type { ChatMessage } from "next-vibe/agent/chat/db";
import { ChatMessageRole } from "next-vibe/agent/chat/enum";
import { buildStorageFilePath } from "next-vibe/agent/chat/storage/storage-url";
import { chatMessageTolerantSchema } from "next-vibe/agent/chat/message-schema";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { createEndpointLogger } from "next-vibe/logger/server";
import { applyPartialToCache } from "next-vibe/unified-ui/hooks/cache-merger";

import { restrictIncognitoHistoryStorage } from "./incognito-storage-refs";

const logger = createEndpointLogger(false, defaultLocale);
const user: JwtPayloadType = {
  isPublic: true,
  leadId: crypto.randomUUID(),
  roles: [UserPermissionRole.PUBLIC],
};

const ownThread = crypto.randomUUID();
const foreignThread = crypto.randomUUID();
const ownFile = crypto.randomUUID();
const foreignFile = crypto.randomUUID();
const ownUrl = buildStorageFilePath(ownThread, `${ownFile}.png`);
const foreignUrl = buildStorageFilePath(foreignThread, `${foreignFile}.png`);
const canRead = (ref: {
  threadId: string;
  fileId: string;
}): Promise<"allowed" | "storage-metadata-missing" | "storage-access-denied"> =>
  Promise.resolve(
    ref.fileId === ownFile ? "allowed" : "storage-access-denied",
  );

function message(
  metadata: NonNullable<ChatMessage["metadata"]>,
  role: ChatMessage["role"] = ChatMessageRole.USER,
): ChatMessage {
  // The same tolerant parse the stream endpoint applies to client history.
  return chatMessageTolerantSchema.parse({
    id: crypto.randomUUID(),
    threadId: ownThread,
    role,
    content: "turn",
    isAI: role !== ChatMessageRole.USER,
    metadata,
  });
}

describe("restrictIncognitoHistoryStorage", () => {
  it("drops attachments that point at another user's storage file", async () => {
    const attachment = (id: string, url: string) => ({
      id,
      url,
      filename: "x.png",
      mimeType: "image/png",
      size: 1,
    });
    const [result] = await restrictIncognitoHistoryStorage(
      [
        message({
          attachments: [
            attachment("own", ownUrl),
            attachment("foreign", foreignUrl),
            attachment("external", "https://example.com/x.png"),
          ],
        }),
      ],
      user,
      logger,
      canRead,
    );
    expect(result?.metadata?.attachments?.map((a) => a.id)).toEqual([
      "own",
      "external",
    ]);
  });

  it("drops foreign generated media and clears tool results that carry it", async () => {
    const result = await restrictIncognitoHistoryStorage(
      [
        message(
          {
            generatedMedia: {
              type: "image",
              url: foreignUrl,
              prompt: "p",
              modelId: "m",
              creditCost: 0,
            },
          },
          ChatMessageRole.ASSISTANT,
        ),
        message(
          {
            toolCall: {
              toolCallId: "t1",
              toolName: "generate_image",
              args: {},
              result: { nested: [{ imageUrl: foreignUrl }] },
            },
          },
          ChatMessageRole.TOOL,
        ),
        message(
          {
            toolCall: {
              toolCallId: "t2",
              toolName: "generate_image",
              args: {},
              result: { imageUrl: ownUrl },
            },
          },
          ChatMessageRole.TOOL,
        ),
      ],
      user,
      logger,
      canRead,
    );
    expect(result[0]?.metadata?.generatedMedia).toBeUndefined();
    expect(result[1]?.metadata?.toolCall?.result).toBeUndefined();
    expect(result[2]?.metadata?.toolCall?.result).toEqual({ imageUrl: ownUrl });
  });

  it("names a purged file apart from a foreign one", async () => {
    const warn = spyOn(logger, "warn");
    try {
      const history = [
        message(
          {
            generatedMedia: {
              type: "image",
              url: foreignUrl,
              prompt: "p",
              modelId: "m",
              creditCost: 0,
            },
          },
          ChatMessageRole.ASSISTANT,
        ),
      ];
      await restrictIncognitoHistoryStorage(history, user, logger, () =>
        Promise.resolve("storage-metadata-missing"),
      );
      expect(warn.mock.calls.at(-1)?.[0]).toBe(
        "[Setup] Removed references to storage files that no longer exist from incognito history",
      );
      expect(warn.mock.calls.at(-1)?.[1]).toMatchObject({
        refusalDetail: {
          removed: 1,
          deniedFiles: 0,
          missingFiles: 1,
          sources: ["generatedMedia"],
          callerIsPublic: true,
        },
      });
      await restrictIncognitoHistoryStorage(history, user, logger, canRead);
      expect(warn.mock.calls.at(-1)?.[0]).toBe(
        "[Setup] Removed storage references the caller may not read from incognito history",
      );
    } finally {
      warn.mockRestore();
    }
  });

  it("keeps owned files and other result data when one output is missing", async () => {
    const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
    const synced: Array<{
      threadId: string;
      patches: ReadonlyArray<{
        id: string;
        toolCall: NonNullable<NonNullable<ChatMessage["metadata"]>["toolCall"]>;
      }>;
    }> = [];
    const createdAt = new Date(Date.now() - 3 * 3_600_000);
    const toolMsg = {
      ...message(
        {
          toolCall: {
            toolCallId: "result-with-missing-output",
            toolName: "generate_image",
            args: {},
            result: { status: "completed", files: [foreignUrl, ownUrl] },
          },
        },
        ChatMessageRole.TOOL,
      ),
      createdAt,
    };
    try {
      const [filtered] = await restrictIncognitoHistoryStorage(
        [toolMsg],
        user,
        logger,
        async (ref) =>
          ref.fileId === ownFile ? "allowed" : "storage-metadata-missing",
        (threadId, patches) => {
          synced.push({ threadId, patches });
        },
      );
      expect(filtered?.metadata?.toolCall?.result).toEqual({
        status: "completed",
        files: [null, ownUrl],
      });
      expect(synced).toEqual([
        {
          threadId: ownThread,
          patches: [
            {
              id: toolMsg.id,
              toolCall: {
                toolCallId: "result-with-missing-output",
                toolName: "generate_image",
                args: {},
                result: { status: "completed", files: [null, ownUrl] },
              },
            },
          ],
        },
      ]);
      expect(warn).toHaveBeenCalledWith(
        "[Setup] Removed references to storage files that no longer exist from incognito history",
        expect.objectContaining({
          refusalDetail: expect.objectContaining({
            missingFiles: 1,
            missingSetTag: expect.stringMatching(/^[a-zA-Z0-9_-]{16}$/u),
            preservedToolResults: 1,
            syncedClientToolResults: 1,
            toolNames: ["generate_image"],
            oldestMissingMessageAgeHours: 3,
          }),
        }),
      );
      expect(JSON.stringify(warn.mock.calls)).not.toContain(foreignFile);

      // Applying the emitted tool-result-updated patch through the client
      // cache merger removes the missing URL so the next turn sends zero stale refs.
      const merged = applyPartialToCache(
        { messages: [toolMsg] },
        {
          messages: synced[0].patches.map(({ id, toolCall }) => ({
            id,
            metadata: { toolCall },
          })),
        },
      );
      const nextHistory = chatMessageTolerantSchema.parse(
        merged &&
          typeof merged === "object" &&
          !Array.isArray(merged) &&
          !(merged instanceof Date) &&
          Array.isArray(merged.messages)
          ? merged.messages[0]
          : undefined,
      );
      warn.mockClear();
      const secondSync: string[] = [];
      await restrictIncognitoHistoryStorage(
        [nextHistory],
        user,
        logger,
        async (ref) =>
          ref.fileId === ownFile ? "allowed" : "storage-metadata-missing",
        (threadId) => {
          secondSync.push(threadId);
        },
      );
      expect(warn).not.toHaveBeenCalled();
      expect(secondSync).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });

  it("ignores synthetic example storage URLs in tool-help results while still blocking forged media payloads", async () => {
    const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
    const checks: Array<{ threadId: string; fileId: string }> = [];
    const docUrl =
      "/api/en-GLOBAL/vibe/agent/chat/threads/files/7d3c1e6a-1b2f-4c55-9a0e-2f4b8c1d9e70/a.png";
    const helpMessage = message(
      {
        toolCall: {
          toolCallId: "help-1",
          toolName: "execute-tool",
          args: { toolName: "tool-help", input: { query: "image" } },
          result: {
            tools: [
              {
                name: "image_concat",
                examples: { requests: { default: { images: [docUrl] } } },
              },
            ],
          },
        },
      },
      ChatMessageRole.TOOL,
    );
    const forgedHelpMedia = message(
      {
        toolCall: {
          toolCallId: "help-forged",
          toolName: "execute-tool",
          args: { toolName: "tool-help" },
          result: { result: { imageUrl: foreignUrl } },
        },
      },
      ChatMessageRole.TOOL,
    );
    const wrappedMedia = message(
      {
        toolCall: {
          toolCallId: "wrapped-missing",
          toolName: "execute-tool",
          args: { toolName: "generate_image" },
          result: { result: { imageUrl: foreignUrl } },
        },
      },
      ChatMessageRole.TOOL,
    );
    try {
      const [keptHelp] = await restrictIncognitoHistoryStorage(
        [helpMessage],
        user,
        logger,
        (ref) => {
          checks.push(ref);
          return Promise.resolve("storage-metadata-missing");
        },
      );
      expect(checks).toHaveLength(0);
      expect(warn).not.toHaveBeenCalled();
      expect(keptHelp?.metadata?.toolCall?.result).toEqual(
        helpMessage.metadata?.toolCall?.result,
      );

      const [blockedForged] = await restrictIncognitoHistoryStorage(
        [forgedHelpMedia],
        user,
        logger,
        canRead,
      );
      expect(blockedForged?.metadata?.toolCall?.result).toBeUndefined();

      await restrictIncognitoHistoryStorage(
        [wrappedMedia],
        user,
        logger,
        () => Promise.resolve("storage-metadata-missing"),
        () => undefined,
      );
      expect(warn).toHaveBeenCalledWith(
        "[Setup] Removed references to storage files that no longer exist from incognito history",
        expect.objectContaining({
          refusalDetail: expect.objectContaining({
            toolNames: ["execute-tool:generate_image"],
          }),
        }),
      );
    } finally {
      warn.mockRestore();
    }
  });

  it("does not sync client tool results when a file is denied or storage is unavailable", async () => {
    const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    const synced: string[] = [];
    const toolMsg = message(
      {
        toolCall: {
          toolCallId: "denied-or-unavailable",
          toolName: "generate_image",
          args: {},
          result: { imageUrl: foreignUrl },
        },
      },
      ChatMessageRole.TOOL,
    );
    try {
      await restrictIncognitoHistoryStorage(
        [toolMsg],
        user,
        logger,
        canRead,
        (threadId) => {
          synced.push(threadId);
        },
      );
      await restrictIncognitoHistoryStorage(
        [toolMsg],
        user,
        logger,
        () => Promise.reject(new Error("storage offline")),
        (threadId) => {
          synced.push(threadId);
        },
      );
      expect(synced).toEqual([]);
    } finally {
      warn.mockRestore();
      error.mockRestore();
    }
  });

  it("distinguishes a metadata read failure from a missing file", async () => {
    const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    try {
      const history = [
        message({
          attachments: [
            {
              id: "attachment",
              url: ownUrl,
              filename: "x.png",
              mimeType: "image/png",
              size: 1,
            },
          ],
        }),
      ];
      const [result] = await restrictIncognitoHistoryStorage(
        history,
        user,
        logger,
        () => Promise.reject(new Error("metadata read failed")),
      );
      expect(result?.metadata?.attachments).toEqual([]);
      expect(warn).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledTimes(1);
      expect(error).toHaveBeenCalledWith(
        "[Setup] Could not verify storage references in incognito history",
        {
          refusalDetail: {
            removed: 1,
            historyLength: 1,
            deniedFiles: 0,
            missingFiles: 0,
            unavailableFiles: 1,
            sources: ["attachment"],
            callerIsPublic: true,
          },
        },
      );
    } finally {
      warn.mockRestore();
      error.mockRestore();
    }
  });

  it("keeps a history with only owned files unchanged", async () => {
    const history = [
      message({
        attachments: [
          {
            id: "own",
            url: ownUrl,
            filename: "x.png",
            mimeType: "image/png",
            size: 1,
          },
        ],
      }),
    ];
    const result = await restrictIncognitoHistoryStorage(
      history,
      user,
      logger,
      canRead,
    );
    expect(result[0]).toBe(history[0]);
  });
});
