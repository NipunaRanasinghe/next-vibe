import { expect, it, mock } from "bun:test";
import { DefaultFolderId } from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { ErrorResponseTypes } from "next-vibe/core/route/response.schema";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";
import {
  httpFailureSource,
  setHttpSecurityContext,
} from "next-vibe/logger/security-event";
import { createEndpointLogger } from "next-vibe/logger/server";
import { NextRequest } from "next-vibe/ui/lib/request";

import { scopedTranslation } from "./i18n";

it("keeps unavailable vote targets private and distinguishes their causes in logs", async () => {
  const result = {
    message: { id: crypto.randomUUID() },
    thread: { rootFolderId: DefaultFolderId.PRIVATE, folderId: null },
  };
  const limit = mock<() => Promise<(typeof result)[]>>()
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([result]);
  void mock.module("next-vibe/database", () => ({
    db: {
      select: () => ({
        from: () => ({ innerJoin: () => ({ where: () => ({ limit }) }) }),
      }),
    },
  }));
  void mock.module("../../../../../permissions/permissions", () => ({
    canReadMessage: async () => false,
  }));

  const { voteRepository } = await import("./repository");
  const { t } = scopedTranslation.scopedT(defaultLocale);
  const user: JwtPrivatePayloadType = {
    isPublic: false,
    id: crypto.randomUUID(),
    leadId: crypto.randomUUID(),
    roles: [],
  };
  const params = { threadId: crypto.randomUUID(), messageId: result.message.id };
  const request = new NextRequest("https://example.test/api/en-US/vote", {
    method: "POST",
  });
  const logger = createEndpointLogger(false, defaultLocale);
  setHttpSecurityContext(logger, request.headers, undefined, request);
  const vote = () =>
    voteRepository.voteMessage(
      params,
      { rootFolderId: DefaultFolderId.PRIVATE, vote: "up" },
      user,
      t,
      logger,
      defaultLocale,
    );
  const missing = await vote();
  const forbidden = await vote();

  expect(missing).toMatchObject({
    success: false,
    errorType: ErrorResponseTypes.NOT_FOUND,
  });
  expect(forbidden).toEqual(missing);
  expect(missing.success ? null : httpFailureSource(missing)?.denialCode).toBe(
    "chat-vote-message-missing",
  );
  expect(forbidden.success ? null : httpFailureSource(forbidden)?.denialCode).toBe(
    "chat-vote-message-access-denied",
  );
});
