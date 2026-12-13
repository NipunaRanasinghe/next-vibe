/**
 * Thread Search Repository
 * Handles full-text search operations for threads
 */

import { and, count, desc, eq, sql } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import { databaseFailureDiagnostics } from "next-vibe/database/error-diagnostics";
import type { EndpointLogger } from "next-vibe/logger/types";

import { chatThreads, threadSearchVector } from "../../db";
import { ThreadStatus } from "../../enum";
import { scopedTranslation } from "../i18n";
import type {
  ThreadSearchGetRequestOutput,
  ThreadSearchGetResponseOutput,
} from "./definition";

export class SearchThreadsRepository {
  /**
   * Search threads using PostgreSQL full-text search
   */
  static async searchThreads(
    userId: string,
    params: ThreadSearchGetRequestOutput,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<ThreadSearchGetResponseOutput>> {
    let stage = "full-text-search";
    try {
      const { query, pagination, sortBy, includeArchived } = params;

      const { page, limit } = pagination ?? { page: 1, limit: 20 };
      const offset = (page - 1) * limit;

      // Build the search query using websearch_to_tsquery for natural language search
      const searchVector = threadSearchVector(chatThreads);
      const searchQuery = sql`websearch_to_tsquery('english', ${query})`;

      // Build WHERE conditions
      const conditions = [
        eq(chatThreads.userId, userId),
        sql`${searchVector} @@ ${searchQuery}`,
      ];

      // Exclude archived threads unless explicitly requested
      if (!includeArchived) {
        conditions.push(sql`${chatThreads.status} != ${ThreadStatus.ARCHIVED}`);
      }

      // Calculate relevance rank
      const rankExpression = sql<number>`ts_rank(${searchVector}, ${searchQuery})`;

      // Generate headline (snippet with highlighted matches)
      const headlineExpression = sql<string>`ts_headline(
    'english',
    COALESCE(${chatThreads.title}, '') || ' ' || COALESCE(${chatThreads.description}, ''),
    ${searchQuery},
    'MaxWords=50, MinWords=25, ShortWord=3, HighlightAll=false, MaxFragments=3'
  )`;

      // Build ORDER BY clause
      const orderBy =
        sortBy === "relevance"
          ? [desc(rankExpression), desc(chatThreads.updatedAt)]
          : [desc(chatThreads.updatedAt), desc(rankExpression)];

      // Execute search query
      const results = await db
        .select({
          id: chatThreads.id,
          title: chatThreads.title,
          description: chatThreads.description,
          rank: rankExpression,
          headline: headlineExpression,
          status: chatThreads.status,
          createdAt: chatThreads.createdAt,
          updatedAt: chatThreads.updatedAt,
        })
        .from(chatThreads)
        .where(and(...conditions))
        .orderBy(...orderBy)
        .limit(limit)
        .offset(offset);

      // Get total count for pagination
      stage = "count-results";
      const [countResult] = await db
        .select({ count: count() })
        .from(chatThreads)
        .where(and(...conditions));

      const totalResults = countResult?.count ?? 0;

      // Format results
      stage = "format-results";
      const formattedResults = results.map((result) => ({
        id: result.id,
        threadTitle: result.title,
        description: result.description,
        rank: result.rank,
        headline: result.headline,
        status: result.status,
        createdAt: result.createdAt.toISOString(),
        updatedAt: result.updatedAt.toISOString(),
      }));

      return success({
        results: formattedResults,
        totalResults,
      });
    } catch (error) {
      logger.error("Failed to search threads", {
        ...databaseFailureDiagnostics(
          error instanceof Error ? error : parseError(error),
        ),
        stage,
        page: params.pagination?.page ?? 1,
        limit: params.pagination?.limit ?? 20,
        sortBy: params.sortBy ?? "relevance",
      });
      const { t } = scopedTranslation.scopedT(locale);
      return fail({
        message: t("get.errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
