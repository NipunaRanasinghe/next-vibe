import { afterEach, beforeAll, describe, expect, it } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { DefaultFolderId } from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { getLanguageAndCountryFromLocale } from "next-vibe/core/i18n/core/language-utils";
import { db } from "next-vibe/database";
import { pgliteReady } from "next-vibe/database/client";
import { leads } from "next-vibe/identity/lead/db";
import { LeadSource } from "next-vibe/identity/lead/enum";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { users } from "next-vibe/identity/user/db";
import { createEndpointLogger } from "next-vibe/logger/server";

import { chatFolders, chatThreads } from "../../chat/db";
import { ThreadsRepository } from "../../chat/threads/repository";

const logger = createEndpointLogger(false, defaultLocale);
const cleanup: Array<() => Promise<void>> = [];
beforeAll(async () => {
  expect(await pgliteReady).toBeUndefined();
});
afterEach(async () => {
  for (const remove of cleanup.splice(0).reverse()) {
    await remove();
  }
});

describe("headless child persistence", () => {
  it("creates one owner-scoped background folder under concurrent delivery and keeps its private parent and routing", async () => {
    const id = crypto.randomUUID();
    const leadId = crypto.randomUUID();
    const threadId = crypto.randomUUID();
    const parentThreadId = crypto.randomUUID();
    const folderIds = [crypto.randomUUID(), crypto.randomUUID()];
    cleanup.push(async () => {
      await db.delete(users).where(eq(users.id, id));
      await db.delete(leads).where(eq(leads.id, leadId));
    });
    const { country, language } = getLanguageAndCountryFromLocale(defaultLocale);
    await db
      .insert(leads)
      .values({ id: leadId, country, language, businessName: "", source: LeadSource.WEBSITE });
    await db
      .insert(users)
      .values({
        id,
        email: `child-${id}@example.invalid`,
        privateName: "Child fixture",
        publicName: "Child fixture",
        password: "unused",
        locale: defaultLocale,
      });
    await db
      .insert(chatThreads)
      .values({
        id: parentThreadId,
        userId: id,
        title: "Private parent",
        rootFolderId: DefaultFolderId.PRIVATE,
      });
    const results = await Promise.all(
      folderIds.map((folderId) =>
        ThreadsRepository.ensureThread({
          threadId,
          rootFolderId: DefaultFolderId.BACKGROUND,
          subFolderId: folderId,
          childFolder: { id: folderId, name: "Child fixture" },
          parentThreadId,
          userId: id,
          leadId,
          isIncognito: false,
          logger,
          locale: defaultLocale,
          user: { isPublic: false, id, leadId, roles: [UserPermissionRole.CUSTOMER] },
        }),
      ),
    );
    expect(results.map((result) => result.success && result.data.isNew).sort()).toEqual([
      false,
      true,
    ]);
    expect(results.every((result) => result.success)).toBe(true);
    const folders = await db.select().from(chatFolders).where(inArray(chatFolders.id, folderIds));
    expect(folders).toHaveLength(1);
    expect(folders[0]).toMatchObject({
      userId: id,
      leadId: null,
      rootFolderId: DefaultFolderId.BACKGROUND,
      parentId: null,
    });
    const [thread] = await db.select().from(chatThreads).where(eq(chatThreads.id, threadId));
    expect(thread).toMatchObject({
      userId: id,
      folderId: folders[0]?.id,
      parentThreadId,
      loopInstanceId: null,
      originInstanceId: null,
    });
  });
  it("requires a real owner lead when persisting a guest child", async () => {
    const folderId = crypto.randomUUID();
    const result = await ThreadsRepository.ensureThread({
      threadId: crypto.randomUUID(),
      rootFolderId: DefaultFolderId.BACKGROUND,
      subFolderId: folderId,
      childFolder: { id: folderId, name: "Unowned child" },
      isIncognito: false,
      logger,
      locale: defaultLocale,
      allowGuestBackgroundCreation: true,
      user: { isPublic: true, leadId: crypto.randomUUID(), roles: [UserPermissionRole.PUBLIC] },
    });
    expect(result.success).toBe(false);
    expect(
      await db.select({ id: chatFolders.id }).from(chatFolders).where(eq(chatFolders.id, folderId)),
    ).toEqual([]);
  });
});
