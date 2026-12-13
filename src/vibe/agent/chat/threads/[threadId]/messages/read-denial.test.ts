import { expect, it, mock, spyOn } from "bun:test";
import { DefaultFolderId } from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  success,
} from "next-vibe/core/route/response.schema";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { UserRolesRepository } from "next-vibe/identity/roles/repository";
import { PAGE_BUILD_HEADER_NAME } from "next-vibe/logger/page-build-header";
import {
  hasReportedHttpRefusal,
  httpFailureSource,
  setHttpSecurityContext,
} from "next-vibe/logger/security-event";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import { createEndpointLogger } from "next-vibe/logger/server";
import { Platform } from "next-vibe/platforms/platforms";
import { NextRequest } from "next-vibe/ui/lib/request";

import { ChatMessageRole, ThreadModerationStatus } from "../../../enum";
import { scopedTranslation } from "./i18n";

// The creating browser's lead: none on the shared fixture row.
function creatorLead(): string | null {
  return null;
}
const thread = {
  id: crypto.randomUUID(),
  userId: crypto.randomUUID(),
  leadId: creatorLead(),
  rootFolderId: DefaultFolderId.PRIVATE,
  rolesView: null,
  moderationStatus: ThreadModerationStatus.VISIBLE,
  folderId: null,
};
const limit = mock(
  (): Promise<(typeof thread | { deletedAt: Date })[]> =>
    Promise.resolve([thread]),
);
const where = mock((): { limit: typeof limit } => ({ limit }));
const from = mock((): { where: typeof where } => ({ where }));
const select = mock((): { from: typeof from } => ({ from }));
void mock.module("next-vibe/database", () => ({ db: { select } }));

it("records the same owner-only gate for the HTTP and WS reads and keeps it server-side", async () => {
  const { MessagesRepository } = await import("./repository");
  const user: JwtPrivatePayloadType = {
    isPublic: false,
    id: crypto.randomUUID(),
    leadId: crypto.randomUUID(),
    roles: [],
  };
  const logger = createEndpointLogger(false, defaultLocale);
  const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
  const request = new NextRequest("https://example.test/api/en-US/messages");
  setHttpSecurityContext(logger, request.headers, undefined, request);
  const hasRole = spyOn(UserRolesRepository, "hasRole").mockResolvedValue(
    success(false),
  );
  try {
    const params = { threadId: thread.id };
    const result = await MessagesRepository.listMessages(
      params,
      user,
      scopedTranslation.scopedT(defaultLocale).t,
      logger,
      defaultLocale,
    );
    expect(result).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.FORBIDDEN,
    });
    expect(JSON.stringify(result)).not.toContain("owner-only");
    expect(
      await MessagesRepository.resolveSubscriptionChannel({
        user,
        urlPathParams: params,
        logger,
        locale: defaultLocale,
      }),
    ).toEqual({ kind: "deny", denialPolicy: "private-thread-owner" });
    expect(result.success ? null : httpFailureSource(result)).toEqual({
      stage: "handler-result",
      denialCode: "chat-thread-read-access",
      evidence: { rootFolder: DefaultFolderId.PRIVATE, hasOwner: true },
    });
    expect(select).toHaveBeenCalledTimes(2);
    expect(hasRole).toHaveBeenCalledTimes(2);
    for (const operation of ["list-messages", "subscribe-messages"]) {
      expect(warn).toHaveBeenCalledWith("[Chat] Thread message access denied", {
        operation,
        gate: "owner-only",
        rootFolder: "private",
        accountOwner: "different-account",
        actor: "authenticated",
        hasParentFolder: false,
        refusalDetail: {
          leadRelationship: "unassigned",
          moderationStatus: thread.moderationStatus,
          parentFolderFound: false,
        },
      });
    }
    expect(
      await MessagesRepository.resolveSubscriptionChannel({
        user: { ...user, id: thread.userId },
        urlPathParams: params,
        logger,
        locale: defaultLocale,
      }),
    ).toEqual({ kind: "user" });
    expect(warn).toHaveBeenCalledTimes(2);
  } finally {
    hasRole.mockRestore();
    warn.mockRestore();
  }
});

it("refuses a customer-supplied assistant role before reading the thread", async () => {
  const { MessagesRepository } = await import("./repository");
  const user: JwtPrivatePayloadType = {
    isPublic: false,
    id: crypto.randomUUID(),
    leadId: crypto.randomUUID(),
    roles: [UserPermissionRole.CUSTOMER],
  };
  const logger = createEndpointLogger(false, defaultLocale);
  const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
  const calls = select.mock.calls.length;
  const request = new NextRequest("https://example.test/api/en-US/messages", {
    method: "POST",
  });
  setHttpSecurityContext(logger, request.headers, undefined, request);
  try {
    const denied = await MessagesRepository.createMessage(
      {
        content: "fixture",
        role: ChatMessageRole.ASSISTANT,
        rootFolderId: DefaultFolderId.PRIVATE,
        threadId: thread.id,
      },
      user,
      scopedTranslation.scopedT(defaultLocale).t,
      logger,
      defaultLocale,
    );
    expect(denied).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.FORBIDDEN,
    });
    expect(denied.success ? undefined : httpFailureSource(denied)?.denialCode)
      .toBe("assistant-role-requires-admin");
    expect(warn).toHaveBeenCalledWith(
      "Non-admin attempted to create ASSISTANT message",
      expect.objectContaining({
        refusalDetail: expect.objectContaining({
          requestedRootFolder: DefaultFolderId.PRIVATE,
          hasReportedPageBuild: false,
        }),
      }),
    );
    expect(select.mock.calls).toHaveLength(calls);
  } finally {
    warn.mockRestore();
  }
});

it("answers a tombstoned thread as gone and counts the owner's stale private read as an outcome", async () => {
  // Prod K4LG7X / 7uIh9G / Nd5A0V: a resumed phone tab kept asking for a
  // private thread its owner had deleted 20-40 minutes earlier.
  const { MessagesRepository } = await import("./repository");
  const user: JwtPrivatePayloadType = {
    isPublic: false,
    id: crypto.randomUUID(),
    leadId: crypto.randomUUID(),
    roles: [],
  };
  const logger = createEndpointLogger(false, defaultLocale);
  const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
  const info = spyOn(logger, "info").mockImplementation(() => undefined);
  const { t } = scopedTranslation.scopedT(defaultLocale);
  const params = { threadId: crypto.randomUUID() };
  const request = new NextRequest("https://example.test/api/en-US/messages");
  setHttpSecurityContext(logger, request.headers, undefined, request);
  const tombstone = { deletedAt: new Date(Date.now() - 5_000) };
  // list: thread, tombstone; create: thread, tombstone
  limit
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([tombstone])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([tombstone]);

  try {
    const read = await MessagesRepository.listMessages(
      { ...params, rootFolderId: DefaultFolderId.PRIVATE },
      user,
      t,
      logger,
      defaultLocale,
      { platform: Platform.NEXT_API, request },
    );
    const write = await MessagesRepository.createMessage(
      {
        ...params,
        rootFolderId: DefaultFolderId.PRIVATE,
        role: ChatMessageRole.USER,
        content: "Private fixture text",
      },
      {
        isPublic: true,
        leadId: user.leadId,
        roles: [UserPermissionRole.PUBLIC],
      },
      t,
      logger,
      defaultLocale,
    );
    for (const result of [read, write]) {
      expect(result).toMatchObject({
        success: false,
        errorType: ErrorResponseTypes.NOT_FOUND,
        gone: true,
      });
    }
    expect(read.success ? null : httpFailureSource(read)).toEqual({
      stage: "handler-result",
      denialCode: "chat-list-thread-missing",
      evidence: {
        threadDeletion: "deleted-on-this-instance",
        deletionAgeMs: expect.any(Number),
      },
    });
    // The owner's read is counted and the route skips its generic warn row.
    expect(info.mock.calls).toEqual([
      [
        OperationalOutcome.OWN_DELETED_THREAD_REQUESTED,
        {
          operation: "list-messages",
          refusalDetail: {
            requestedRootFolder: DefaultFolderId.PRIVATE,
            threadId: params.threadId,
            platform: Platform.NEXT_API,
            reportedPageBuildId: null,
            threadDeletion: "deleted-on-this-instance",
            deletionAgeMs: expect.any(Number),
          },
        },
      ],
    ]);
    expect(read.success ? null : hasReportedHttpRefusal(read)).toBe(true);
    // A guest cannot own a private thread: still a warning, still gone.
    expect(warn.mock.calls).toEqual([
      [
        "[Chat] Thread missing for message request",
        {
          operation: "create-message",
          actor: "guest",
          refusalDetail: {
            requestedRootFolder: DefaultFolderId.PRIVATE,
            threadId: params.threadId,
            threadDeletion: "deleted-on-this-instance",
            deletionAgeMs: expect.any(Number),
          },
        },
      ],
    ]);
    expect(write.success ? null : hasReportedHttpRefusal(write)).toBe(false);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(
      "Private fixture text",
    );
    expect(JSON.stringify(info.mock.calls)).not.toContain(
      "Private fixture text",
    );
  } finally {
    warn.mockRestore();
    info.mockRestore();
  }
});

it("keeps the warning for a tombstoned thread outside the private root folder", async () => {
  const { MessagesRepository } = await import("./repository");
  const logger = createEndpointLogger(false, defaultLocale);
  const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
  const info = spyOn(logger, "info").mockImplementation(() => undefined);
  const request = new NextRequest("https://example.test/api/en-US/messages");
  setHttpSecurityContext(logger, request.headers, undefined, request);
  limit
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ deletedAt: new Date(Date.now() - 5_000) }]);
  try {
    const result = await MessagesRepository.listMessages(
      { threadId: crypto.randomUUID(), rootFolderId: DefaultFolderId.SHARED },
      {
        isPublic: false,
        id: crypto.randomUUID(),
        leadId: crypto.randomUUID(),
        roles: [],
      },
      scopedTranslation.scopedT(defaultLocale).t,
      logger,
      defaultLocale,
      { platform: Platform.NEXT_API, request },
    );
    expect(result).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.NOT_FOUND,
      gone: true,
    });
    expect(info).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(
      "[Chat] Thread missing for message request",
      expect.objectContaining({ operation: "list-messages" }),
    );
    expect(result.success ? null : hasReportedHttpRefusal(result)).toBe(false);
  } finally {
    warn.mockRestore();
    info.mockRestore();
  }
});

it("answers the owner's deleted private thread as gone on the branch path read", async () => {
  const { pathRepository } = await import("./path/repository");
  const { scopedTranslation: pathTranslation } = await import("./path/i18n");
  const logger = createEndpointLogger(false, defaultLocale);
  const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
  const info = spyOn(logger, "info").mockImplementation(() => undefined);
  const threadId = crypto.randomUUID();
  limit
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ deletedAt: new Date(Date.now() - 5_000) }])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([]);
  const user: JwtPrivatePayloadType = {
    isPublic: false,
    id: crypto.randomUUID(),
    leadId: crypto.randomUUID(),
    roles: [],
  };
  const { t } = pathTranslation.scopedT(defaultLocale);
  try {
    const gone = await pathRepository.getPath(
      { threadId },
      { rootFolderId: DefaultFolderId.PRIVATE },
      user,
      t,
      logger,
      defaultLocale,
    );
    const notYetWritten = await pathRepository.getPath(
      { threadId },
      { rootFolderId: DefaultFolderId.PRIVATE },
      user,
      t,
      logger,
      defaultLocale,
    );
    expect(gone).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.NOT_FOUND,
      gone: true,
    });
    expect(gone.success ? null : hasReportedHttpRefusal(gone)).toBe(true);
    expect(info).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledWith(
      OperationalOutcome.OWN_DELETED_THREAD_REQUESTED,
      expect.objectContaining({ operation: "get-path" }),
    );
    expect(notYetWritten).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.NOT_FOUND,
    });
    expect(notYetWritten).not.toHaveProperty("gone");
    expect(
      notYetWritten.success ? null : hasReportedHttpRefusal(notYetWritten),
    ).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  } finally {
    warn.mockRestore();
    info.mockRestore();
  }
});

it.each([
  {
    state: "no-local-tombstone",
    mockTombstone: () => limit.mockResolvedValueOnce([]),
  },
  {
    state: "lookup-failed",
    mockTombstone: () =>
      limit.mockRejectedValueOnce(new Error("Fixture lookup failure")),
  },
])("keeps the message-list 404 when deletion evidence is $state", async ({
  state,
  mockTombstone,
}) => {
  const { MessagesRepository } = await import("./repository");
  const user: JwtPrivatePayloadType = {
    isPublic: false,
    id: crypto.randomUUID(),
    leadId: crypto.randomUUID(),
    roles: [],
  };
  const logger = createEndpointLogger(false, defaultLocale);
  const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
  const info = spyOn(logger, "info").mockImplementation(() => undefined);
  const { t } = scopedTranslation.scopedT(defaultLocale);
  const request = new NextRequest("https://example.test/api/en-US/messages");
  setHttpSecurityContext(logger, request.headers, undefined, request);
  limit.mockResolvedValueOnce([]);
  mockTombstone();
  try {
    const result = await MessagesRepository.listMessages(
      { threadId: crypto.randomUUID(), rootFolderId: DefaultFolderId.PRIVATE },
      user,
      t,
      logger,
      defaultLocale,
      { platform: Platform.NEXT_API, request },
    );
    expect(result).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.NOT_FOUND,
      message: t("get.errors.notFound.title"),
    });
    const deletionEvidence = {
      threadDeletion: state,
      deletionAgeMs: null,
    };
    expect(result.success ? null : httpFailureSource(result)).toEqual({
      stage: "handler-result",
      denialCode: "chat-list-thread-missing",
      evidence: deletionEvidence,
    });
    expect(warn).toHaveBeenCalledWith(
      "[Chat] Thread missing for message request",
      expect.objectContaining({
        operation: "list-messages",
        refusalDetail: expect.objectContaining(deletionEvidence),
      }),
    );
    // Not persisted yet (or unknown): the client keeps waiting for it.
    expect(result).not.toHaveProperty("gone");
    expect(info).not.toHaveBeenCalled();
    expect(result.success ? null : hasReportedHttpRefusal(result)).toBe(false);
  } finally {
    warn.mockRestore();
    info.mockRestore();
  }
});

it("reports an incognito list received on the server before reading the database", async () => {
  const { MessagesRepository } = await import("./repository");
  select.mockClear();
  const logger = createEndpointLogger(false, defaultLocale);
  const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
  const pageBuild = "c07ca1e49638cb708eb5b41a9087819500eff44f";
  try {
    const result = await MessagesRepository.listMessages(
      { threadId: thread.id, rootFolderId: DefaultFolderId.INCOGNITO },
      {
        isPublic: true,
        leadId: crypto.randomUUID(),
        roles: [UserPermissionRole.PUBLIC],
      },
      scopedTranslation.scopedT(defaultLocale).t,
      logger,
      defaultLocale,
      {
        platform: Platform.NEXT_API,
        request: {
          headers: new Headers({
            [PAGE_BUILD_HEADER_NAME]: pageBuild,
            "user-agent": "Firefox/140.0 private-user-agent-fixture",
            cookie: "session=private-cookie-fixture",
          }),
        },
      },
    );
    expect(result).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.FORBIDDEN,
    });
    expect(select).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(
      "[Chat] Incognito message list reached the server route",
      {
        operation: "list-messages",
        actor: "guest",
        refusalDetail: {
          platform: Platform.NEXT_API,
          hasHttpRequest: true,
          reportedPageBuildId: pageBuild,
          userAgentFamily: "firefox",
        },
      },
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain("private-");
  } finally {
    warn.mockRestore();
  }
});

it("counts a model's read of an incognito thread as an outcome, not a warning", async () => {
  // Prod 12-08 02:01: a guest model called thread-messages for its incognito
  // thread through execute-tool; the refusal went back as its tool result.
  const { MessagesRepository } = await import("./repository");
  select.mockClear();
  const logger = createEndpointLogger(false, defaultLocale);
  const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
  const info = spyOn(logger, "info").mockImplementation(() => undefined);
  try {
    const result = await MessagesRepository.listMessages(
      { threadId: thread.id, rootFolderId: DefaultFolderId.INCOGNITO },
      {
        isPublic: true,
        leadId: crypto.randomUUID(),
        roles: [UserPermissionRole.PUBLIC],
      },
      scopedTranslation.scopedT(defaultLocale).t,
      logger,
      defaultLocale,
      { platform: Platform.AI },
    );
    expect(result).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.FORBIDDEN,
    });
    expect(select).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith(
      OperationalOutcome.MODEL_THREAD_READ_REFUSED,
      expect.objectContaining({
        reason: "[Chat] Incognito message list reached the server route",
        actor: "guest",
      }),
    );
  } finally {
    warn.mockRestore();
    info.mockRestore();
  }
});

it("counts a denied thread read from curl and keeps the warning for our clients", async () => {
  // Prod cKXCCa1vB09Ruz9t: curl with a cookie jar walking thread-messages,
  // thread-export and rename-thread for another account's private thread.
  const { MessagesRepository } = await import("./repository");
  const user: JwtPrivatePayloadType = {
    isPublic: false,
    id: crypto.randomUUID(),
    leadId: crypto.randomUUID(),
    roles: [],
  };
  const hasRole = spyOn(UserRolesRepository, "hasRole").mockResolvedValue(
    success(false),
  );
  const read = async (
    headers: Record<string, string>,
  ): Promise<{
    warn: ReturnType<typeof spyOn>;
    info: ReturnType<typeof spyOn>;
  }> => {
    const logger = createEndpointLogger(false, defaultLocale);
    const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const request = new NextRequest(
      `https://example.test/api/en-US/agent/chat/threads/${thread.id}/messages`,
      { headers },
    );
    setHttpSecurityContext(logger, request.headers, undefined, request);
    const result = await MessagesRepository.listMessages(
      { threadId: thread.id },
      user,
      scopedTranslation.scopedT(defaultLocale).t,
      logger,
      defaultLocale,
    );
    expect(result).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.FORBIDDEN,
    });
    return { warn, info };
  };
  try {
    const curl = await read({
      "user-agent": "curl/8.22.0",
      cookie: "lead_id=fixture",
    });
    expect(curl.warn).not.toHaveBeenCalledWith(
      "[Chat] Thread message access denied",
      expect.anything(),
    );
    expect(curl.info).toHaveBeenCalledWith(
      "API request from an HTTP tool like curl rejected",
      expect.objectContaining({
        operation: "list-messages",
        gate: "owner-only",
      }),
    );

    const ourPage = await read({
      "user-agent": "curl/8.22.0",
      [PAGE_BUILD_HEADER_NAME]: "1515ede70bf1a672784e5ccf531de25ac3122740",
    });
    expect(ourPage.warn).toHaveBeenCalledWith(
      "[Chat] Thread message access denied",
      expect.objectContaining({ operation: "list-messages" }),
    );
  } finally {
    hasRole.mockRestore();
  }
});

it("counts another account's read of a private thread created in another browser", async () => {
  const { MessagesRepository } = await import("./repository");
  const user: JwtPrivatePayloadType = {
    isPublic: false,
    id: crypto.randomUUID(),
    leadId: crypto.randomUUID(),
    roles: [],
  };
  const logger = createEndpointLogger(false, defaultLocale);
  const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
  const info = spyOn(logger, "info").mockImplementation(() => undefined);
  const hasRole = spyOn(UserRolesRepository, "hasRole").mockResolvedValue(
    success(false),
  );
  limit.mockResolvedValueOnce([{ ...thread, leadId: crypto.randomUUID() }]);
  try {
    const result = await MessagesRepository.listMessages(
      { threadId: thread.id },
      user,
      scopedTranslation.scopedT(defaultLocale).t,
      logger,
      defaultLocale,
    );
    expect(result).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.FORBIDDEN,
    });
    expect(info).toHaveBeenCalledWith(
      OperationalOutcome.PRIVATE_THREAD_OTHER_ACCOUNT_REFUSED,
      expect.objectContaining({
        gate: "owner-only",
        refusalDetail: expect.objectContaining({
          leadRelationship: "different-lead",
        }),
      }),
    );
    expect(warn).not.toHaveBeenCalledWith(
      "[Chat] Thread message access denied",
      expect.anything(),
    );
  } finally {
    hasRole.mockRestore();
    warn.mockRestore();
    info.mockRestore();
  }
});

it("tells a guest page holding an account's private thread to sign in, counted", async () => {
  const { MessagesRepository } = await import("./repository");
  const { SIGN_IN_REQUIRED_CHANNEL } =
    await import("next-vibe/core/route/handler-realtime");
  const logger = createEndpointLogger(false, defaultLocale);
  const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
  const info = spyOn(logger, "info").mockImplementation(() => undefined);
  try {
    expect(
      await MessagesRepository.resolveSubscriptionChannel({
        user: {
          isPublic: true,
          leadId: crypto.randomUUID(),
          roles: [UserPermissionRole.PUBLIC],
        },
        urlPathParams: { threadId: thread.id },
        logger,
        locale: defaultLocale,
      }),
    ).toEqual(SIGN_IN_REQUIRED_CHANNEL);
    expect(info).toHaveBeenCalledWith(
      OperationalOutcome.PRIVATE_THREAD_OTHER_ACCOUNT_REFUSED,
      expect.objectContaining({
        operation: "subscribe-messages",
        actor: "guest",
      }),
    );
    expect(warn).not.toHaveBeenCalled();
  } finally {
    warn.mockRestore();
    info.mockRestore();
  }
});
