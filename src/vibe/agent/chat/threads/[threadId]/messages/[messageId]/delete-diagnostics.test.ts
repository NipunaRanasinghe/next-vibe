import { expect, it, mock } from "bun:test";
import { DefaultFolderId } from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { ErrorResponseTypes } from "next-vibe/core/route/response.schema";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";
import {
  httpFailureSource,
  setHttpSecurityContext,
} from "next-vibe/logger/security-event";
import { NextRequest } from "next-vibe/ui/lib/request";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import { createEndpointLogger } from "next-vibe/logger/server";
import type { EndpointLogger } from "next-vibe/logger/types";

import { ThreadStreamingState } from "../../../../enum";
import { scopedTranslation } from "./i18n";

const thread = {
  rootFolderId: DefaultFolderId.PRIVATE,
  streamingState: ThreadStreamingState.STREAMING,
  streamingRunId: "run-fixture",
  updatedAt: new Date(Date.now() - 2_000),
};
const idleThread = {
  ...thread,
  streamingState: ThreadStreamingState.IDLE,
  streamingRunId: null,
};
const limit =
  mock<
    () => Promise<(typeof thread | typeof idleThread | { deletedAt: Date })[]>
  >();
const where = (): { limit: typeof limit } => ({ limit });
const from = (): { where: typeof where } => ({ where });
const select = (): { from: typeof from } => ({ from });
void mock.module("next-vibe/database", () => ({ db: { select } }));
const checkPermission = mock(() => Promise.resolve(false));
void mock.module("../../../../permissions/permissions", () => ({
  canDeleteMessage: checkPermission,
  canReadMessage: checkPermission,
  canWriteMessage: checkPermission,
}));

it("distinguishes a missing thread from a missing message during delete", async () => {
  const { MessageRepository } = await import("./repository");
  const user: JwtPrivatePayloadType = {
    isPublic: false,
    id: crypto.randomUUID(),
    leadId: crypto.randomUUID(),
    roles: [],
  };
  const params = {
    threadId: crypto.randomUUID(),
    messageId: crypto.randomUUID(),
  };
  const warn = mock<EndpointLogger["warn"]>();
  const logger = { ...createEndpointLogger(false, defaultLocale), warn };
  const request = new NextRequest(
    "https://example.test/api/en-US/chat-delete",
    {
      method: "DELETE",
    },
  );
  setHttpSecurityContext(logger, request.headers, undefined, request);
  const { t } = scopedTranslation.scopedT(defaultLocale);
  const info = mock<EndpointLogger["info"]>();
  logger.info = info;
  // Thread, then its tombstone (deleted on this instance), then the thread.
  limit
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ deletedAt: new Date(Date.now() - 5_000) }])
    .mockResolvedValueOnce([idleThread]);
  // Message lookup in the thread, then the id across all threads.
  limit.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

  const missingThread = await MessageRepository.deleteMessage(
    params,
    user,
    t,
    logger,
    defaultLocale,
  );
  const missingMessage = await MessageRepository.deleteMessage(
    params,
    user,
    t,
    logger,
    defaultLocale,
  );

  expect(missingThread).toMatchObject({
    success: false,
    errorType: ErrorResponseTypes.NOT_FOUND,
    message: t("delete.errors.threadNotFound.title"),
    gone: true,
  });
  expect(missingMessage).not.toHaveProperty("gone");
  expect(missingMessage).toMatchObject({
    success: false,
    errorType: ErrorResponseTypes.NOT_FOUND,
    message: t("delete.errors.messageNotFound.title"),
  });
  expect(
    missingThread.success ? null : httpFailureSource(missingThread),
  ).toEqual({
    stage: "handler-result",
    denialCode: "chat-delete-thread-missing",
    evidence: {
      threadDeletion: "deleted-on-this-instance",
      deletionAgeMs: expect.any(Number),
    },
  });
  expect(
    missingMessage.success ? null : httpFailureSource(missingMessage),
  ).toEqual({
    stage: "handler-result",
    denialCode: "chat-delete-message-missing",
  });
  // Mid-reply the row has not landed yet: say so instead of "not found".
  limit
    .mockResolvedValueOnce([thread])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([]);
  const duringReply = await MessageRepository.deleteMessage(
    params,
    user,
    t,
    logger,
    defaultLocale,
  );
  expect(duringReply).toMatchObject({
    success: false,
    errorType: ErrorResponseTypes.CONFLICT,
    message: t("delete.errors.messageStillStreaming"),
  });
  expect(info).toHaveBeenCalledWith(
    OperationalOutcome.MESSAGE_DELETE_DURING_REPLY,
    expect.objectContaining({
      operation: "delete-message",
      deleteEvidence: expect.objectContaining({ threadHasStreamingRun: true }),
    }),
  );
  expect(checkPermission).not.toHaveBeenCalled();
  expect(warn.mock.calls).toEqual([
    [
      "[Chat] Thread missing for message request",
      {
        operation: "delete-message",
        actor: "authenticated",
        refusalDetail: {
          ...params,
          threadDeletion: "deleted-on-this-instance",
          deletionAgeMs: expect.any(Number),
        },
      },
    ],
    [
      "[Chat] Message missing from thread during delete",
      {
        operation: "delete-message",
        actor: "authenticated",
        rootFolder: DefaultFolderId.PRIVATE,
        deleteEvidence: {
          messageInOtherThread: false,
          threadStreamingState: ThreadStreamingState.IDLE,
          threadHasStreamingRun: false,
          threadUpdatedAgeMs: expect.any(Number),
          reportedPageBuildId: null,
        },
      },
    ],
  ]);
});
