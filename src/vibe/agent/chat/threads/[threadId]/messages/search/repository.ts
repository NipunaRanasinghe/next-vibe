/**
 * Message Search Repository
 * Business logic for searching messages within a thread
 */

import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { DefaultFolderId } from "next-vibe/core/execution-context";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import { databaseFailureDiagnostics } from "next-vibe/database/error-diagnostics";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";

import { chatMessages, chatThreads } from "../../../../db";
import { messageSearchFields } from "../../../message-search-fields";
import type {
  MessageSearchRequestOutput,
  MessageSearchResponseOutput,
  MessageSearchUrlVariablesOutput,
} from "./definition";
import type { MessageSearchT } from "./i18n";

/**
 * Message Search Repository - Static class pattern
 * All methods return ResponseType for consistent error handling
 */
export class MessageSearchRepository {
  /**
   * Search messages within a specific thread using full-text search
   */
  static async searchMessages(
    data: MessageSearchRequestOutput,
    urlPathParams: MessageSearchUrlVariablesOutput,
    user: JwtPayloadType,
    t: MessageSearchT,
    logger: EndpointLogger,
  ): Promise<ResponseType<MessageSearchResponseOutput>> {
    let stage = "verify-thread";
    try {
      const { threadId } = urlPathParams;
      const { query } = data;
      const page = data.pagination?.page ?? 1;
      const limit = data.pagination?.limit ?? 20;

      logger.debug("Searching messages", {
        page,
        limit,
      });

      // Type guard to ensure user has id
      if (!user.id) {
        return fail({
          message: t("search.get.errors.unauthorized.title"),
          errorType: ErrorResponseTypes.UNAUTHORIZED,
        });
      }

      // Verify thread exists and belongs to user
      const [thread] = await db
        .select({ id: chatThreads.id, rootFolderId: chatThreads.rootFolderId })
        .from(chatThreads)
        .where(
          and(eq(chatThreads.id, threadId), eq(chatThreads.userId, user.id)),
        )
        .limit(1);

      if (!thread) {
        return fail({
          message: t("search.get.errors.notFound.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      // Reject incognito threads
      if (thread.rootFolderId === DefaultFolderId.INCOGNITO) {
        return fail({
          message: t("search.get.errors.forbidden.title"),
          errorType: ErrorResponseTypes.FORBIDDEN,
        });
      }

      // Perform full-text search on messages within the thread
      const offset = (page - 1) * limit;

      const searchQuery = sql`plainto_tsquery('english', ${query})`;
      const { matching, rank, content, headline } = messageSearchFields(
        query,
        searchQuery,
      );
      const conditions = and(eq(chatMessages.threadId, threadId), matching);

      // Search using PostgreSQL full-text search
      stage = "full-text-search";
      const results = await db
        .select({
          id: chatMessages.id,
          content,
          role: chatMessages.role,
          createdAt: chatMessages.createdAt,
          rank,
          headline,
        })
        .from(chatMessages)
        .where(conditions)
        .orderBy(
          sql`${rank} DESC`,
          sql`${chatMessages.createdAt} DESC`,
          chatMessages.id,
        )
        .limit(limit)
        .offset(offset);

      // Get total count
      stage = "count-results";
      const [{ count: totalCount }] = await db
        .select({
          count: sql<number>`count(*)::int`,
        })
        .from(chatMessages)
        .where(conditions);

      logger.debug("Messages search completed", {
        resultsCount: results.length,
        totalCount,
        page,
        limit,
      });

      return success({
        results: results.map((r) => ({
          id: r.id,
          content: r.content,
          role: r.role,
          rank: r.rank,
          headline: r.headline,
          createdAt: r.createdAt,
        })),
        totalCount,
      });
    } catch (error) {
      logger.error("Failed to search messages", {
        ...databaseFailureDiagnostics(
          error instanceof Error ? error : parseError(error),
        ),
        stage,
        page: data.pagination?.page ?? 1,
        limit: data.pagination?.limit ?? 20,
      });
      return fail({
        message: t("search.get.errors.serverError.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
