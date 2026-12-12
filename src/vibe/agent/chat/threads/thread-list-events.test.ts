import { describe, expect, it, mock } from "bun:test";
import { DefaultFolderId } from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { createEndpointLogger } from "next-vibe/logger/server";
import { buildUserWsChannel } from "next-vibe/realtime/core/channel";
import {
  clearLocalBroadcast,
  registerLocalBroadcast,
} from "next-vibe/realtime/core/local-broadcast";
import { sendTestRequest } from "next-vibe/tooling/testing/testing-suite/send-test-request";

import { ChatModelId } from "../../ai-stream/models";
import folderEndpoints from "../folder-contents/[rootFolderId]/definition";
import { createE2EUser, deleteE2EUser } from "../testing/e2e-seed";
import threadEndpoints from "./[threadId]/definition";
import threadsEndpoints from "./definition";

describe("thread sidebar events", () => {
  it("publishes a new API-created thread, then its rename, to the private folder", async () => {
    const account = await createE2EUser(`thread-list-events-${crypto.randomUUID()}@example.com`);
    const broadcastToAll = mock();
    registerLocalBroadcast({
      broadcastToAll,
      broadcastBatch: mock(),
      isChannelLive: () => true,
      closeConnectorSocket: mock(),
    });
    try {
      const rootFolderId = DefaultFolderId.PRIVATE;
      const channel = buildUserWsChannel(
        folderEndpoints.GET,
        account.user.id,
        { rootFolderId },
        { subFolderId: null, threadIds: null },
        createEndpointLogger(false, defaultLocale),
      );
      const created = await sendTestRequest({
        endpoint: threadsEndpoints.POST,
        data: { rootFolderId, title: "First title", model: ChatModelId.GLM_5_3_FLASH_UNCENSORED },
        user: account.user,
        toolExecutionContext: undefined,
      });
      expect(created.success).toBe(true);
      if (!created.success) {
        return;
      }
      const threadId = created.data.threadId;
      expect(broadcastToAll).toHaveBeenCalledWith(channel, "__event__", expect.objectContaining({
        eventName: "thread-created",
        responseData: { items: [expect.objectContaining({ id: threadId, title: "First title", rootFolderId })] },
      }));

      const updated = await sendTestRequest({
        endpoint: threadEndpoints.PATCH,
        data: { rootFolderId, title: "Second title" },
        urlPathParams: { threadId },
        user: account.user,
        toolExecutionContext: undefined,
      });
      expect(updated.success).toBe(true);
      expect(broadcastToAll).toHaveBeenCalledWith(channel, "__event__", expect.objectContaining({
        eventName: "thread-updated",
        responseData: { items: [expect.objectContaining({ id: threadId, title: "Second title", rootFolderId })] },
      }));
    } finally {
      clearLocalBroadcast();
      await deleteE2EUser(account);
    }
  }, 30_000);
});
