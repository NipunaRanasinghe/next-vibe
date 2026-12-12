/**
 * E2E: thread list (GET threads) — the customer's own threads, per root folder.
 * Requires a server (Atlas dev by default): `vibe dev`.
 */

import { DefaultFolderId } from "next-vibe/core/execution-context";
import { useE2E } from "next-vibe/tooling/testing/e2e/harness";
import { sendTestRequest } from "next-vibe/tooling/testing/testing-suite/send-test-request";
import type { Page } from "playwright";
import { describe, expect } from "vitest";

import { ChatModelId } from "../../ai-stream/models";
import { chatReady, createE2EUser, deleteE2EUser, seedThread, signInAs, suppressOnboarding } from "../testing/e2e-seed";
import threadEndpoints from "./[threadId]/definition";
import threadsEndpoints from "./definition";

/** The list widget renders rows, not filter inputs — ready once `text` shows. */
function visibleText(page: Page, text: string): Promise<void> {
  return page.getByText(text, { exact: true }).locator("visible=true").first().waitFor({ state: "visible" });
}

describe("E2E: thread list", () => {
  const e2e = useE2E("agent/chat/threads");

  e2e.it("shows API-created and renamed threads in an open sidebar", async ({ page, gotoReady, context, baseUrl, loginAs, uniqueEmail, cleanup }) => {
    const customer = await createE2EUser(uniqueEmail("threads-live-sidebar"));
    cleanup(() => deleteE2EUser(customer));
    const rootFolderId = DefaultFolderId.PRIVATE;
    const existingTitle = `Open sidebar ${Date.now()}`;
    const existing = await seedThread(customer, { rootFolderId, title: existingTitle });
    await signInAs({ context, baseUrl, loginAs }, customer);
    await suppressOnboarding(context);
    await gotoReady(`/threads/${rootFolderId}/${existing}`, chatReady(page));
    await visibleText(page, existingTitle);

    const title = `${existingTitle} new`;
    const created = await sendTestRequest({
      endpoint: threadsEndpoints.POST,
      data: { rootFolderId, model: ChatModelId.GLM_5_3_FLASH_UNCENSORED, title },
      user: customer.user,
      toolExecutionContext: undefined,
    });
    expect(created.success).toBe(true);
    if (!created.success) {
      return;
    }
    await page.getByText(title, { exact: true }).first().waitFor({ state: "visible", timeout: 8_000 });

    const renamed = `${title} renamed`;
    const updated = await sendTestRequest({
      endpoint: threadEndpoints.PATCH,
      data: { rootFolderId, title: renamed },
      urlPathParams: { threadId: created.data.threadId },
      user: customer.user,
      toolExecutionContext: undefined,
    });
    expect(updated.success).toBe(true);
    await page.getByText(renamed, { exact: true }).first().waitFor({ state: "visible", timeout: 8_000 });
  });

  e2e.it("lists the customer's own threads, never another user's", async ({ open, context, baseUrl, loginAs, uniqueEmail, cleanup }) => {
    const customer = await createE2EUser(uniqueEmail("threads-list"));
    cleanup(() => deleteE2EUser(customer));
    const stranger = await createE2EUser(uniqueEmail("threads-list-stranger"));
    cleanup(() => deleteE2EUser(stranger));
    const stamp = Date.now();
    const mine = await seedThread(customer, { rootFolderId: DefaultFolderId.PRIVATE, title: `E2E mine ${stamp}` });
    const foreign = await seedThread(stranger, { rootFolderId: DefaultFolderId.PRIVATE, title: `E2E foreign ${stamp}` });
    await signInAs({ context, baseUrl, loginAs }, customer);

    const form = await open(threadsEndpoints.GET, {
      query: { rootFolderId: DefaultFolderId.PRIVATE },
      ready: (page) => visibleText(page, `E2E mine ${stamp}`),
    });
    const loaded = await form.firstCall();
    expect(loaded.response.success, JSON.stringify(loaded.response)).toBe(true);
    if (!loaded.response.success) return;
    const ids = loaded.response.data.threads.map((t) => t.id);
    expect(ids).toContain(mine);
    expect(ids).not.toContain(foreign);
  });

  e2e.it("defaults to the private folder when none is given", async ({ open, context, baseUrl, loginAs, uniqueEmail, cleanup }) => {
    const customer = await createE2EUser(uniqueEmail("threads-default"));
    cleanup(() => deleteE2EUser(customer));
    const title = `E2E default ${Date.now()}`;
    const mine = await seedThread(customer, { rootFolderId: DefaultFolderId.PRIVATE, title });
    await signInAs({ context, baseUrl, loginAs }, customer);

    const form = await open(threadsEndpoints.GET, { ready: (page) => visibleText(page, title) });
    const loaded = await form.firstCall();
    expect(loaded.response.success, JSON.stringify(loaded.response)).toBe(true);
    if (!loaded.response.success) return;
    expect(loaded.response.data.threads.map((t) => t.id)).toContain(mine);
  });
});
