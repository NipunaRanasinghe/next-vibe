/**
 * Message by ID Repository
 * Business logic for individual message operations
 */

import "server-only";

import { and, eq } from "drizzle-orm";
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
import {
  PAGE_BUILD_HEADER_NAME,
  readPageBuildId,
} from "next-vibe/logger/page-build-header";
import {
  markHttpRefusalReported,
  withHttpFailureSource,
} from "next-vibe/logger/security-event";
import type { EndpointLogger } from "next-vibe/logger/types";

import {
  CHAT_MESSAGE_COLUMNS,
  chatFolders,
  chatMessages,
  chatThreads,
} from "../../../../db";
import {
  canDeleteMessage,
  canReadMessage,
  canWriteMessage,
} from "../../../../permissions/permissions";
import { lookupThreadDeletion, threadGoneFlag } from "../thread-deletion";
import type {
  MessageDeleteResponseOutput,
  MessageDeleteUrlVariablesOutput,
  MessageGetResponseOutput,
  MessageGetUrlVariablesOutput,
  MessagePatchRequestOutput,
  MessagePatchResponseOutput,
  MessagePatchUrlVariablesOutput,
} from "./definition";
import type { MessageByIdT } from "./i18n";

/**
 * Message Repository Implementation
 */
export class MessageRepository {
  /**
   * Get a specific message by ID
   */
  static async getMessage(
    urlPathParams: MessageGetUrlVariablesOutput,
    user: JwtPayloadType,
    t: MessageByIdT,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<MessageGetResponseOutput>> {
    try {
      // Get thread
      const [thread] = await db
        .select()
        .from(chatThreads)
        .where(eq(chatThreads.id, urlPathParams.threadId))
        .limit(1);

      if (!thread) {
        return fail({
          message: t("get.errors.threadNotFound.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      // Reject incognito threads
      if (thread.rootFolderId === DefaultFolderId.INCOGNITO) {
        return fail({
          message: t("get.errors.forbidden.title"),
          errorType: ErrorResponseTypes.FORBIDDEN,
        });
      }

      // Get message
      const [message] = await db
        .select(CHAT_MESSAGE_COLUMNS)
        .from(chatMessages)
        .where(
          and(
            eq(chatMessages.id, urlPathParams.messageId),
            eq(chatMessages.threadId, urlPathParams.threadId),
          ),
        )
        .limit(1);

      if (!message) {
        return fail({
          message: t("get.errors.messageNotFound.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      // Get parent folder for permission check
      let folder = null;
      if (thread.folderId) {
        [folder] = await db
          .select()
          .from(chatFolders)
          .where(eq(chatFolders.id, thread.folderId))
          .limit(1);
      }

      // Check if user can read this message
      if (!(await canReadMessage(user, thread, folder, logger, locale))) {
        return fail({
          message: t("get.errors.forbidden.title"),
          errorType: ErrorResponseTypes.FORBIDDEN,
        });
      }

      return success({
        role: message.role,
        content: message.content,
        parentId: message.parentId,
        authorId: message.authorId,
        isAI: message.isAI,
        model: message.model,
        createdAt: message.createdAt,
        updatedAt: message.updatedAt,
      });
    } catch (error) {
      logger.error("Error getting message:", parseError(error));
      return fail({
        message: t("get.errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Update a message's content
   */
  static async updateMessage(
    data: MessagePatchRequestOutput,
    urlPathParams: MessagePatchUrlVariablesOutput,
    user: JwtPayloadType,
    t: MessageByIdT,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<MessagePatchResponseOutput>> {
    try {
      // Get thread
      const [thread] = await db
        .select()
        .from(chatThreads)
        .where(eq(chatThreads.id, urlPathParams.threadId))
        .limit(1);

      if (!thread) {
        return fail({
          message: t("patch.errors.threadNotFound.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      // Reject incognito threads
      if (thread.rootFolderId === DefaultFolderId.INCOGNITO) {
        return fail({
          message: t("patch.errors.forbidden.title"),
          errorType: ErrorResponseTypes.FORBIDDEN,
        });
      }

      // Verify message exists and belongs to thread
      const [existingMessage] = await db
        .select(CHAT_MESSAGE_COLUMNS)
        .from(chatMessages)
        .where(
          and(
            eq(chatMessages.id, urlPathParams.messageId),
            eq(chatMessages.threadId, urlPathParams.threadId),
          ),
        )
        .limit(1);

      if (!existingMessage) {
        return fail({
          message: t("patch.errors.messageNotFound.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      // Get folder if thread has one
      let folder = null;
      if (thread.folderId) {
        const [folderResult] = await db
          .select()
          .from(chatFolders)
          .where(eq(chatFolders.id, thread.folderId))
          .limit(1);
        folder = folderResult || null;
      }

      // Check if user can edit this message
      // User must be the author or have write permission on the thread
      const userId = user.isPublic ? user.leadId : user.id;
      const isAuthor = existingMessage.authorId === userId;
      const hasWritePermission = await canWriteMessage(
        user,
        thread,
        folder,
        logger,
        locale,
      );

      if (!isAuthor && !hasWritePermission) {
        return fail({
          message: t("patch.errors.forbidden.title"),
          errorType: ErrorResponseTypes.FORBIDDEN,
        });
      }

      // Authorship covers the text only. Relabelling a message (e.g. a user
      // turn as an assistant reply in a shared thread) needs thread write
      // permission.
      if (
        data.role &&
        data.role !== existingMessage.role &&
        !hasWritePermission
      ) {
        logger.info(
          "Message role change refused: author lacks thread write permission",
          {
            threadId: urlPathParams.threadId,
            messageId: urlPathParams.messageId,
            fromRole: existingMessage.role,
            toRole: data.role,
          },
        );
        return fail({
          message: t("patch.errors.forbidden.title"),
          errorType: ErrorResponseTypes.FORBIDDEN,
        });
      }

      // Update message
      const updateData = data.role
        ? {
            content: data.content,
            role: data.role,
            updatedAt: new Date(),
          }
        : {
            content: data.content,
            updatedAt: new Date(),
          };

      const [updatedMessage] = await db
        .update(chatMessages)
        .set(updateData)
        .where(eq(chatMessages.id, urlPathParams.messageId))
        .returning();

      return success({
        updatedContent: updatedMessage.content,
        updatedRole: updatedMessage.role,
        updatedAt: updatedMessage.updatedAt,
      });
    } catch (error) {
      logger.error("Error updating message:", parseError(error));
      return fail({
        message: t("patch.errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Delete a message
   */
  static async deleteMessage(
    urlPathParams: MessageDeleteUrlVariablesOutput,
    user: JwtPayloadType,
    t: MessageByIdT,
    logger: EndpointLogger,
    locale: CountryLanguage,
    request?: Pick<Request, "headers">,
  ): Promise<ResponseType<MessageDeleteResponseOutput>> {
    try {
      const actor = user.isPublic ? "guest" : "authenticated";
      // Get thread
      const [thread] = await db
        .select()
        .from(chatThreads)
        .where(eq(chatThreads.id, urlPathParams.threadId))
        .limit(1);

      if (!thread) {
        // A DELETE names no root folder, so the request cannot show the
        // thread was the requester's own private one: it stays a warning.
        const deletionEvidence = await lookupThreadDeletion(
          urlPathParams.threadId,
        );
        logger.warn("[Chat] Thread missing for message request", {
          operation: "delete-message",
          actor,
          refusalDetail: {
            threadId: urlPathParams.threadId,
            messageId: urlPathParams.messageId,
            ...deletionEvidence,
          },
        });
        return withHttpFailureSource(
          logger,
          fail({
            message: t("delete.errors.threadNotFound.title"),
            errorType: ErrorResponseTypes.NOT_FOUND,
            gone: threadGoneFlag(deletionEvidence),
          }),
          "handler-result",
          "chat-delete-thread-missing",
          { ...deletionEvidence },
        );
      }

      // Reject incognito threads
      if (thread.rootFolderId === DefaultFolderId.INCOGNITO) {
        return fail({
          message: t("delete.errors.forbidden.title"),
          errorType: ErrorResponseTypes.FORBIDDEN,
        });
      }

      // Verify message exists
      const [existingMessage] = await db
        .select(CHAT_MESSAGE_COLUMNS)
        .from(chatMessages)
        .where(
          and(
            eq(chatMessages.id, urlPathParams.messageId),
            eq(chatMessages.threadId, urlPathParams.threadId),
          ),
        )
        .limit(1);

      if (!existingMessage) {
        // Prod 12-07 17:21 (aD8f_F + client Fy3NhD): an empty assistant leaf
        // the client held for 17 s was missing on the server. Whether the id
        // lives in another thread and whether this thread was mid-stream tell
        // a stale client id from a delete that raced the row's insert.
        const [elsewhere] = await db
          .select({ threadId: chatMessages.threadId })
          .from(chatMessages)
          .where(eq(chatMessages.id, urlPathParams.messageId))
          .limit(1);
        const deleteEvidence = {
          messageInOtherThread: elsewhere !== undefined,
          threadStreamingState: thread.streamingState,
          threadHasStreamingRun: thread.streamingRunId !== null,
          threadUpdatedAgeMs: Date.now() - thread.updatedAt.getTime(),
          reportedPageBuildId: readPageBuildId(
            request?.headers.get(PAGE_BUILD_HEADER_NAME) ?? null,
          ),
        };
        if (elsewhere === undefined && thread.streamingRunId !== null) {
          // The reply is still running and its rows land as it writes them
          // (prod 2026-12-11 01:36: a delete 15 s into a run whose messages
          // had not landed yet; the user then got "Message Not Found").
          // Deleting now would race the insert, so the answer says to stop
          // or wait; the delete works once the row exists.
          logger.info(OperationalOutcome.MESSAGE_DELETE_DURING_REPLY, {
            operation: "delete-message",
            actor,
            rootFolder: thread.rootFolderId,
            deleteEvidence,
          });
          const refusal = fail({
            message: t("delete.errors.messageStillStreaming"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
          markHttpRefusalReported(refusal);
          return refusal;
        }
        logger.warn("[Chat] Message missing from thread during delete", {
          operation: "delete-message",
          actor,
          rootFolder: thread.rootFolderId,
          deleteEvidence,
        });
        // This warning carries the evidence: one row per event, not a second
        // generic HTTP refusal row for the same delete.
        const refusal = withHttpFailureSource(
          logger,
          fail({
            message: t("delete.errors.messageNotFound.title"),
            errorType: ErrorResponseTypes.NOT_FOUND,
          }),
          "handler-result",
          "chat-delete-message-missing",
        );
        markHttpRefusalReported(refusal);
        return refusal;
      }

      // Get parent folder for permission check
      let folder = null;
      if (thread.folderId) {
        [folder] = await db
          .select()
          .from(chatFolders)
          .where(eq(chatFolders.id, thread.folderId))
          .limit(1);
      }

      // Check if user can delete this message
      if (
        !(await canDeleteMessage(
          user,
          existingMessage,
          thread,
          folder,
          logger,
          locale,
        ))
      ) {
        return fail({
          message: t("delete.errors.forbidden.title"),
          errorType: ErrorResponseTypes.FORBIDDEN,
        });
      }

      // Re-parent children to the deleted message's parent so they
      // remain reachable in the conversation tree (e.g. when a compacting
      // message is deleted, its child AI response stays visible).
      await db
        .update(chatMessages)
        .set({
          parentId: existingMessage.parentId,
          updatedAt: new Date(),
        })
        .where(eq(chatMessages.parentId, urlPathParams.messageId));

      // Delete message
      const [deletedMessage] = await db
        .delete(chatMessages)
        .where(eq(chatMessages.id, urlPathParams.messageId))
        .returning();

      // A run still streaming in this thread may write a child of this row
      // next; its parent-miss row then names the delete (same messageId).
      if (deletedMessage && thread.streamingRunId !== null) {
        logger.info(OperationalOutcome.CHAT_MESSAGE_DELETED_DURING_RUN, {
          operation: "delete-message",
          actor,
          messageId: urlPathParams.messageId,
          threadId: urlPathParams.threadId,
          role: deletedMessage.role,
          runId: thread.streamingRunId,
        });
      }

      // Drop a deleted queued message from the in-memory queue so a running
      // stream on this node does not wake another step for a vanished row.
      if (deletedMessage?.metadata?.isQueued === true) {
        const { QueueRegistry } =
          await import("../../../../../ai-stream/repository/core/stream");
        QueueRegistry.remove(urlPathParams.threadId, urlPathParams.messageId);
      }

      // Clean up materialized cortex index rows derived from this message so
      // search never surfaces orphaned embeddings. /searches and /gens paths
      // embed the messageId; /uploads paths embed the threadId (attachments may
      // remain on sibling messages, so only prune /searches and /gens here).
      const cleanupUserId = thread.userId;
      void (async (): Promise<void> => {
        if (!cleanupUserId) {
          return; // cortex is user-scoped; lead-owned threads have no nodes
        }
        try {
          const { removeVirtualNodesByEntityId } =
            await import("../../../../../cortex/embeddings/sync-virtual");
          await removeVirtualNodesByEntityId(
            cleanupUserId,
            "/searches",
            urlPathParams.messageId,
          );
          await removeVirtualNodesByEntityId(
            cleanupUserId,
            "/gens",
            urlPathParams.messageId,
          );
        } catch (cleanupError) {
          logger.warn("[message-delete] cortex cleanup failed", {
            messageId: urlPathParams.messageId,
            error:
              cleanupError instanceof Error
                ? cleanupError.message
                : String(cleanupError),
          });
        }
      })();

      return success({
        role: deletedMessage.role,
        content: deletedMessage.content,
        parentId: deletedMessage.parentId,
        authorId: deletedMessage.authorId,
        isAI: deletedMessage.isAI,
        model: deletedMessage.model,
        createdAt: deletedMessage.createdAt,
      });
    } catch (error) {
      logger.error("Error deleting message:", parseError(error));
      return fail({
        message: t("delete.errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
