import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { DefaultFolderId } from "next-vibe/core/execution-context";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { db } from "next-vibe/database";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";

import { chatFolders, chatThreads } from "../../../chat/db";
import { ThreadStreamingState } from "../../../chat/enum";
import { ChatFoldersRepository } from "../../../chat/folders/[rootFolderId]/repository";
import { emitThreadCreated } from "../../../chat/threads/emitter";
import type { ChatModelId } from "../../models";
import { aiRunNames } from "./db";

const namedSelection = {
  id: chatThreads.id,
  title: chatThreads.title,
  folderId: chatThreads.folderId,
  rootFolderId: chatThreads.rootFolderId,
  defaultModel: chatThreads.defaultModel,
  defaultSkill: chatThreads.defaultSkill,
  createdAt: chatThreads.createdAt,
  updatedAt: chatThreads.updatedAt,
};

type NamedThread = Pick<
  typeof chatThreads.$inferSelect,
  keyof typeof namedSelection
>;

export async function readNamedThread(
  ownerId: string,
  name: string,
): Promise<NamedThread | undefined> {
  const [thread] = await db
    .select(namedSelection)
    .from(aiRunNames)
    .innerJoin(
      chatThreads,
      and(
        eq(aiRunNames.threadId, chatThreads.id),
        eq(chatThreads.userId, ownerId),
      ),
    )
    .where(and(eq(aiRunNames.ownerId, ownerId), eq(aiRunNames.name, name)))
    .limit(1);
  return thread;
}

/** Serializes first use and fresh replacement. Previous conversations remain accessible by UUID. */
export async function openNamedThread(params: {
  user: JwtPrivatePayloadType;
  logger: EndpointLogger;
  locale: CountryLanguage;
  name: string;
  fresh: boolean;
  title: string;
  model: ChatModelId;
  skill: string;
  parentThreadId?: string | undefined;
}): Promise<{
  thread: NamedThread;
  isNew: boolean;
  folder: typeof chatFolders.$inferSelect | null;
}> {
  const { user, name, model, skill, title } = params;
  const result = await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`ai-run:${user.id}:${name}`}, 0))`,
    );
    const match = and(
      eq(aiRunNames.ownerId, user.id),
      eq(aiRunNames.name, name),
    );
    if (!params.fresh) {
      const [existing] = await tx
        .select(namedSelection)
        .from(aiRunNames)
        .innerJoin(
          chatThreads,
          and(
            eq(aiRunNames.threadId, chatThreads.id),
            eq(chatThreads.userId, user.id),
          ),
        )
        .where(match)
        .limit(1)
        .for("update", { of: chatThreads });
      if (existing) {
        if (
          existing.defaultModel !== model ||
          existing.defaultSkill !== skill
        ) {
          const [updated] = await tx
            .update(chatThreads)
            .set({ defaultModel: model, defaultSkill: skill })
            .where(eq(chatThreads.id, existing.id))
            .returning(namedSelection);
          return { thread: updated, isNew: false, folder: null };
        }
        return { thread: existing, isNew: false, folder: null };
      }
    }
    const [folder] = await tx
      .insert(chatFolders)
      .values({
        userId: user.id,
        rootFolderId: DefaultFolderId.BACKGROUND,
        name: title,
        icon: "bot",
        expanded: true,
      })
      .returning();
    const [thread] = await tx
      .insert(chatThreads)
      .values({
        userId: user.id,
        leadId: user.leadId,
        rootFolderId: DefaultFolderId.BACKGROUND,
        folderId: folder.id,
        title,
        defaultModel: model,
        defaultSkill: skill,
        parentThreadId: params.parentThreadId ?? null,
      })
      .returning(namedSelection);
    await tx
      .insert(aiRunNames)
      .values({ ownerId: user.id, name, threadId: thread.id })
      .onConflictDoUpdate({
        target: [aiRunNames.ownerId, aiRunNames.name],
        set: { threadId: thread.id },
      });
    return { thread, isNew: true, folder };
  });
  if (result.folder) {
    await ChatFoldersRepository.emitCreated(
      result.folder,
      user,
      params.logger,
      params.locale,
    );
    emitThreadCreated({
      ...result.thread,
      subFolderId: result.folder.id,
      user,
      logger: params.logger,
      streamingState: ThreadStreamingState.IDLE,
    });
  }
  return result;
}
