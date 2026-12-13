/**
 * Chat History Import Repository
 * Turns a ChatGPT or Claude conversations.json into private threads the
 * caller owns, inside one "Imported from <source>" folder.
 *
 * Free: no credits, no AI calls, no embeddings. Ids are deterministic per
 * user + conversation, so a re-import skips what already exists.
 */

import "server-only";

import { randomUUID } from "node:crypto";

import { and, eq, inArray } from "drizzle-orm";
import { DefaultFolderId } from "next-vibe/core/execution-context";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import { markHttpRefusalReported } from "next-vibe/logger/security-event";
import type { EndpointLogger } from "next-vibe/logger/types";

import { chatFolders, chatMessages, chatThreads } from "../../db";
import {
  ChatMessageRole,
  ThreadStatus,
  ThreadStreamingState,
} from "../../enum";
import { createFolderContentsEmitter } from "../../folder-contents/[rootFolderId]/emitter";
import { CHAT_IMPORT_MAX_CONVERSATIONS } from "./constants";
import type {
  ChatImportPostRequestOutput,
  ChatImportPostResponseOutput,
} from "./definition";
import { ChatImportSource } from "./enum";
import type { ChatImportT } from "./i18n";
import type { ChatImportSourceValue, ParsedConversation } from "./parser";
import { decodeImportInput, parseChatExport, stableImportUuid } from "./parser";

/** One import at a time per user (a big file takes a while). */
const inFlight = new Set<string>();

/** Existing-id lookups are chunked to keep the IN list small. */
const ID_LOOKUP_CHUNK = 500;
/** Message rows per INSERT statement. */
const MESSAGE_INSERT_CHUNK = 500;

/** Display name of the source app (brand names, same in every locale). */
const SOURCE_NAMES: Record<ChatImportSourceValue, string> = {
  [ChatImportSource.CHATGPT]: "ChatGPT",
  [ChatImportSource.CLAUDE]: "Claude",
};

interface ImportFolder {
  id: string;
  created: boolean;
  row: typeof chatFolders.$inferSelect;
}

interface ImportedThreadItem {
  id: string;
  title: string;
  createdAt: Date;
  updatedAt: Date;
}

export class ChatImportRepository {
  static async importChats(
    data: ChatImportPostRequestOutput,
    user: JwtPayloadType,
    logger: EndpointLogger,
    locale: CountryLanguage,
    t: ChatImportT,
  ): Promise<ResponseType<ChatImportPostResponseOutput>> {
    if (user.isPublic) {
      return fail({
        message: t("post.errors.unauthorized.description"),
        errorType: ErrorResponseTypes.UNAUTHORIZED,
      });
    }
    const userId = user.id;

    const decoded = decodeImportInput(data.conversations);
    if (!decoded.ok) {
      return fail({
        message: t(`post.errors.${decoded.reason}`),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }
    const parsed = parseChatExport(decoded.text, {
      image: t("post.placeholders.image"),
      attachment: (name) =>
        name
          ? t("post.placeholders.attachment", { name })
          : t("post.placeholders.attachmentUnnamed"),
      truncated: t("post.placeholders.truncated"),
    });
    if (!parsed.ok) {
      const refusal = fail({
        message: t(`post.errors.${parsed.reason}`),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
      if (parsed.reason === "unknownFormat") {
        // The form says which file to upload. A file without ChatGPT or
        // Claude conversation keys is the user's wrong pick (prod
        // 28HYiUpA0uZ6: twice in 22 s from settings), counted. A file that
        // has them but did not parse means the export format moved on: that
        // is ours to fix and stays a warning with the key shape.
        if (parsed.shape.looksLikeExport) {
          logger.warn("Chat import could not read a conversation export", {
            shape: parsed.shape,
          });
        } else {
          logger.info(OperationalOutcome.CHAT_IMPORT_NOTHING_FOUND, {
            shape: parsed.shape,
          });
        }
        markHttpRefusalReported(refusal);
      }
      return refusal;
    }

    if (inFlight.has(userId)) {
      return fail({
        message: t("post.errors.conflict.description"),
        errorType: ErrorResponseTypes.CONFLICT,
      });
    }
    inFlight.add(userId);
    try {
      return await ChatImportRepository.persist({
        source: parsed.source,
        conversations: parsed.conversations,
        empty: parsed.empty,
        user,
        userId,
        logger,
        locale,
        t,
      });
    } catch (error) {
      logger.error("Chat import failed", parseError(error));
      return fail({
        message: t("post.errors.server.description"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    } finally {
      inFlight.delete(userId);
    }
  }

  private static async persist(params: {
    source: ChatImportSourceValue;
    conversations: ParsedConversation[];
    empty: number;
    user: JwtPayloadType;
    userId: string;
    logger: EndpointLogger;
    locale: CountryLanguage;
    t: ChatImportT;
  }): Promise<ResponseType<ChatImportPostResponseOutput>> {
    const { source, user, userId, logger, locale, t } = params;
    const sourceName = SOURCE_NAMES[source];

    // Map every conversation to its stable thread id; drop in-file repeats.
    const seen = new Set<string>();
    const candidates: Array<{ id: string; conversation: ParsedConversation }> =
      [];
    let duplicates = 0;
    for (const conversation of params.conversations) {
      const id = stableImportUuid(userId, source, conversation.sourceId);
      if (seen.has(id)) {
        duplicates++;
        continue;
      }
      seen.add(id);
      candidates.push({ id, conversation });
    }

    const existing = await ChatImportRepository.findExistingThreadIds(
      candidates.map((c) => c.id),
    );
    const fresh = candidates.filter((c) => !existing.has(c.id));
    duplicates += candidates.length - fresh.length;
    const batch = fresh.slice(0, CHAT_IMPORT_MAX_CONVERSATIONS);
    const remaining = fresh.length - batch.length;

    // The folder name is user data: written once in the request locale, the
    // user may rename it. The id is stable so re-imports reuse the folder.
    const folder = await ChatImportRepository.ensureFolder({
      userId,
      source,
      name: t("post.folderName", { source: sourceName }),
    });
    if (!folder) {
      logger.error("Chat import: folder missing after insert conflict", {
        source,
      });
      return fail({
        message: t("post.errors.server.description"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }

    let imported = 0;
    let messages = 0;
    let failed = params.empty;
    const createdItems: ImportedThreadItem[] = [];
    for (const { id, conversation } of batch) {
      const result = await ChatImportRepository.insertConversation({
        threadId: id,
        conversation,
        folderId: folder.id,
        userId,
        untitled: t("post.untitled"),
      }).catch((error: Error) => {
        logger.error("Chat import: conversation insert failed", {
          error: parseError(error).message,
          threadId: id,
        });
        return null;
      });
      if (!result) {
        failed++;
        continue;
      }
      if (result.inserted) {
        imported++;
        messages += conversation.messages.length;
        createdItems.push({
          id,
          title: result.title,
          createdAt: conversation.createdAt,
          updatedAt: conversation.updatedAt,
        });
      } else {
        duplicates++;
      }
    }

    ChatImportRepository.emitSidebarUpdates({
      user,
      logger,
      folder,
      items: createdItems,
    });

    logger.info("Chat history imported", {
      source,
      imported,
      duplicates,
      messages,
      failed,
      remaining,
    });

    return success({
      source,
      imported,
      duplicates,
      messages,
      failed,
      remaining,
      folderId: folder.id,
      folderUrl: `/${locale}/threads/${DefaultFolderId.PRIVATE}/${folder.id}`,
    });
  }

  private static async findExistingThreadIds(
    ids: string[],
  ): Promise<Set<string>> {
    const found = new Set<string>();
    for (let i = 0; i < ids.length; i += ID_LOOKUP_CHUNK) {
      const chunk = ids.slice(i, i + ID_LOOKUP_CHUNK);
      const rows = await db
        .select({ id: chatThreads.id })
        .from(chatThreads)
        .where(inArray(chatThreads.id, chunk));
      for (const row of rows) {
        found.add(row.id);
      }
    }
    return found;
  }

  private static async ensureFolder(params: {
    userId: string;
    source: ChatImportSourceValue;
    name: string;
  }): Promise<ImportFolder | null> {
    const id = stableImportUuid(params.userId, params.source, "folder");
    const [inserted] = await db
      .insert(chatFolders)
      .values({
        id,
        userId: params.userId,
        rootFolderId: DefaultFolderId.PRIVATE,
        name: params.name,
        icon: "upload",
        parentId: null,
        expanded: true,
        sortOrder: 0,
      })
      .onConflictDoNothing({ target: chatFolders.id })
      .returning();
    if (inserted) {
      return { id, created: true, row: inserted };
    }
    const [row] = await db
      .select()
      .from(chatFolders)
      .where(and(eq(chatFolders.id, id), eq(chatFolders.userId, params.userId)))
      .limit(1);
    // The user id is part of the hash, so the row is this user's folder.
    return row ? { id, created: false, row } : null;
  }

  /** One thread + its message chain, atomically. */
  private static async insertConversation(params: {
    threadId: string;
    conversation: ParsedConversation;
    folderId: string;
    userId: string;
    untitled: string;
  }): Promise<{ inserted: boolean; title: string }> {
    const { threadId, conversation, userId } = params;
    const title = conversation.title || params.untitled;

    return await db.transaction(async (tx) => {
      const [thread] = await tx
        .insert(chatThreads)
        .values({
          id: threadId,
          userId,
          title,
          rootFolderId: DefaultFolderId.PRIVATE,
          folderId: params.folderId,
          status: ThreadStatus.ACTIVE,
          createdAt: conversation.createdAt,
          updatedAt: conversation.updatedAt,
        })
        .onConflictDoNothing({ target: chatThreads.id })
        .returning({ id: chatThreads.id });
      if (!thread) {
        return { inserted: false, title };
      }

      // Linear parent chain, original timestamps. Assistant rows carry no
      // model id: we did not run these answers.
      let parentId: string | null = null;
      const rows: Array<typeof chatMessages.$inferInsert> = [];
      for (const message of conversation.messages) {
        const id = randomUUID();
        const isAssistant = message.role === "assistant";
        rows.push({
          id,
          threadId,
          role: isAssistant ? ChatMessageRole.ASSISTANT : ChatMessageRole.USER,
          content: message.content,
          parentId,
          authorId: isAssistant ? null : userId,
          isAI: isAssistant,
          model: null,
          createdAt: message.createdAt,
          updatedAt: message.createdAt,
        });
        parentId = id;
      }
      for (let i = 0; i < rows.length; i += MESSAGE_INSERT_CHUNK) {
        await tx
          .insert(chatMessages)
          .values(rows.slice(i, i + MESSAGE_INSERT_CHUNK));
      }
      return { inserted: true, title };
    });
  }

  /** Live sidebar update for open tabs: the folder (when new) and its threads. */
  private static emitSidebarUpdates(params: {
    user: JwtPayloadType;
    logger: EndpointLogger;
    folder: ImportFolder;
    items: ImportedThreadItem[];
  }): void {
    const { user, logger, folder } = params;
    const row = folder.row;
    if (folder.created) {
      createFolderContentsEmitter(logger, user, DefaultFolderId.PRIVATE, {
        subFolderId: null,
      })("folder-created", {
        responseData: {
          items: [
            {
              id: row.id,
              type: "folder" as const,
              name: row.name,
              icon: row.icon,
              color: row.color,
              parentId: row.parentId,
              sortOrder: row.sortOrder,
              rootFolderId: row.rootFolderId,
              createdAt: row.createdAt,
              updatedAt: row.updatedAt,
              expanded: row.expanded,
              // The caller's own private folder: full control.
              canManage: true,
              canCreateThread: true,
              canModerate: true,
              canDelete: true,
              canManagePermissions: true,
              rolesView: row.rolesView ?? [],
              rolesManage: row.rolesManage ?? [],
              rolesCreateThread: row.rolesCreateThread ?? [],
              rolesPost: row.rolesPost ?? [],
              rolesModerate: row.rolesModerate ?? [],
              rolesAdmin: row.rolesAdmin ?? [],
            },
          ],
        },
      });
    }
    if (params.items.length === 0) {
      return;
    }
    createFolderContentsEmitter(logger, user, DefaultFolderId.PRIVATE, {
      subFolderId: folder.id,
    })("thread-created", {
      responseData: {
        items: params.items.map((item) => ({
          id: item.id,
          type: "thread" as const,
          title: item.title,
          rootFolderId: DefaultFolderId.PRIVATE,
          folderId: folder.id,
          status: ThreadStatus.ACTIVE,
          streamingState: ThreadStreamingState.IDLE,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
        })),
      },
    });
  }
}
