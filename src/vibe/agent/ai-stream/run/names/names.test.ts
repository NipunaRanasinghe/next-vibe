import { afterEach, beforeAll, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { db } from "next-vibe/database";
import { pgliteReady } from "next-vibe/database/client";
import { leads, userLeadLinks } from "next-vibe/identity/lead/db";
import { users, userRoles } from "next-vibe/identity/user/db";
import { createEndpointLogger } from "next-vibe/logger/server";

import { chatThreads } from "../../../chat/db";
import { createE2EUser } from "../../../chat/testing/e2e-seed";
import { ChatModelId } from "../../models";
import { openNamedThread, readNamedThread } from "./repository";

const logger = createEndpointLogger(false, defaultLocale);
const actors: Array<{ id: string; leadId: string }> = [];
beforeAll(async () => {
  expect(await pgliteReady).toBeUndefined();
});
afterEach(async () => {
  for (const actor of actors.splice(0)) {
    await db.delete(userRoles).where(eq(userRoles.userId, actor.id));
    await db.delete(userLeadLinks).where(eq(userLeadLinks.userId, actor.id));
    await db.delete(users).where(eq(users.id, actor.id));
    await db.delete(leads).where(eq(leads.id, actor.leadId));
  }
});

it("resumes a single named thread under concurrent first use, scopes names by owner and preserves history across fresh", async () => {
  const { user } = await createE2EUser(`named-${crypto.randomUUID()}@example.invalid`);
  actors.push(user);
  const { user: second } = await createE2EUser(`named-${crypto.randomUUID()}@example.invalid`);
  actors.push(second);
  const opts = {
    user,
    name: "test-session",
    title: "Named work",
    fresh: false,
    locale: defaultLocale,
    logger,
    model: ChatModelId.NATIVE_CODEX_SOL,
    skill: "default",
  };
  const [first, repeated] = await Promise.all([openNamedThread(opts), openNamedThread(opts)]);
  expect(first.thread.id).toBe(repeated.thread.id);
  expect([first.isNew, repeated.isNew].sort()).toEqual([false, true]);
  const switched = await openNamedThread({
    ...opts,
    model: ChatModelId.NATIVE_CLAUDE_HAIKU,
    skill: "writer",
  });
  expect(switched).toMatchObject({
    isNew: false,
    folder: null,
    thread: {
      id: first.thread.id,
      folderId: first.thread.folderId,
      defaultModel: ChatModelId.NATIVE_CLAUDE_HAIKU,
      defaultSkill: "writer",
    },
  });
  expect(await readNamedThread(user.id, opts.name)).toEqual(switched.thread);
  expect(await readNamedThread(second.id, opts.name)).toBeUndefined();
  const foreign = await openNamedThread({ ...opts, user: second });
  expect(foreign.thread.id).not.toBe(first.thread.id);
  const fresh = await openNamedThread({
    ...opts,
    fresh: true,
    title: "New task",
    model: ChatModelId.NATIVE_CLAUDE_HAIKU,
  });
  expect(fresh.thread.id).not.toBe(first.thread.id);
  expect(fresh.thread.folderId).not.toBe(first.thread.folderId);
  expect(await readNamedThread(user.id, opts.name)).toMatchObject({
    id: fresh.thread.id,
    title: "New task",
    defaultModel: ChatModelId.NATIVE_CLAUDE_HAIKU,
  });
  expect(
    await db
      .select({ id: chatThreads.id })
      .from(chatThreads)
      .where(eq(chatThreads.id, first.thread.id)),
  ).toHaveLength(1);
  await db.delete(chatThreads).where(eq(chatThreads.id, fresh.thread.id));
  expect(await readNamedThread(user.id, opts.name)).toBeUndefined();
  expect(await readNamedThread(second.id, opts.name)).toMatchObject({ id: foreign.thread.id });
});
