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
    try {
      const [filtered] = await restrictIncognitoHistoryStorage(
        [
          message({
            toolCall: {
              toolCallId: "result-with-missing-output",
              toolName: "generate_image",
              args: {},
              result: { status: "completed", files: [foreignUrl, ownUrl] },
            },
          }, ChatMessageRole.TOOL),
        ],
        user,
        logger,
        async (ref) =>
          ref.fileId === ownFile ? "allowed" : "storage-metadata-missing",
      );
      expect(filtered?.metadata?.toolCall?.result).toEqual({
        status: "completed",
        files: [null, ownUrl],
      });
      expect(warn).toHaveBeenCalledWith(
        "[Setup] Removed references to storage files that no longer exist from incognito history",
        expect.objectContaining({
          refusalDetail: expect.objectContaining({
            missingFiles: 1,
            missingSetTag: expect.stringMatching(/^[a-zA-Z0-9_-]{16}$/u),
            preservedToolResults: 1,
          }),
        }),
      );
      expect(JSON.stringify(warn.mock.calls)).not.toContain(foreignFile);
    } finally {
      warn.mockRestore();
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
