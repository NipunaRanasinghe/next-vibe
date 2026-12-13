import "server-only";

import { and, eq } from "drizzle-orm";
import { DefaultFolderId } from "next-vibe/core/execution-context";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import { withHttpFailureSource } from "next-vibe/logger/security-event";
import type { EndpointLogger } from "next-vibe/logger/types";

import { chatFolders, chatMessages, chatThreads } from "../../../../../db";
import { canReadMessage } from "../../../../../permissions/permissions";
import type {
  VotePostRequestOutput,
  VotePostResponseOutput,
  VotePostUrlVariablesOutput,
} from "./definition";
import type { MessageVoteT } from "./i18n";

/**
 * Vote Message Repository
 * Handles voting on messages with permission checks
 */
export class voteRepository {
  /**
   * Vote on a message (upvote, downvote, or remove vote)
   */
  static async voteMessage(
    urlPathParams: VotePostUrlVariablesOutput,
    data: VotePostRequestOutput,
    user: JwtPayloadType,
    t: MessageVoteT,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<VotePostResponseOutput>> {
    try {
      // Type guard to ensure user has id
      if (!user.id) {
        return fail({
          message: t("post.errors.unauthorized.title"),
          errorType: ErrorResponseTypes.UNAUTHORIZED,
        });
      }

      const userId = user.id;

      // Get the message with thread info
      const [messageWithThread] = await db
        .select({
          message: chatMessages,
          thread: chatThreads,
        })
        .from(chatMessages)
        .innerJoin(chatThreads, eq(chatMessages.threadId, chatThreads.id))
        .where(
          and(
            eq(chatMessages.id, urlPathParams.messageId),
            eq(chatMessages.threadId, urlPathParams.threadId),
          ),
        )
        .limit(1);

      if (!messageWithThread) {
        return withHttpFailureSource(
          logger,
          fail({
            message: t("post.errors.notFound.title"),
            errorType: ErrorResponseTypes.NOT_FOUND,
          }),
          "handler-result",
          "chat-vote-message-missing",
        );
      }

      const { message, thread } = messageWithThread;

      // Reject incognito threads
      if (thread.rootFolderId === DefaultFolderId.INCOGNITO) {
        return fail({
          message: t("post.errors.forbidden.title"),
          errorType: ErrorResponseTypes.FORBIDDEN,
        });
      }

      // Only people who can read the thread may vote in it. Anything else
      // reads as not found, so the endpoint is no oracle for foreign ids.
      let folder = null;
      if (thread.folderId) {
        [folder] = await db
          .select()
          .from(chatFolders)
          .where(eq(chatFolders.id, thread.folderId))
          .limit(1);
      }
      if (
        !(await canReadMessage(user, thread, folder ?? null, logger, locale))
      ) {
        return withHttpFailureSource(
          logger,
          fail({
            message: t("post.errors.notFound.title"),
            errorType: ErrorResponseTypes.NOT_FOUND,
          }),
          "handler-result",
          "chat-vote-message-access-denied",
        );
      }

      // Get current metadata
      const currentMetadata = message.metadata;
      const voterIds: string[] = currentMetadata?.voterIds ?? [];
      const voteDetails: Array<{
        userId: string;
        vote: "up" | "down";
        timestamp: number;
      }> = currentMetadata?.voteDetails ?? [];

      // Find existing vote by this user
      const existingVoteIndex = voteDetails.findIndex(
        (v) => v.userId === userId,
      );
      const existingVote =
        existingVoteIndex >= 0 ? voteDetails[existingVoteIndex] : null;

      // Calculate new vote counts
      let upvotes = message.upvotes;
      let downvotes = message.downvotes;

      // Remove existing vote if any
      if (existingVote) {
        if (existingVote.vote === "up") {
          upvotes = Math.max(0, upvotes - 1);
        } else if (existingVote.vote === "down") {
          downvotes = Math.max(0, downvotes - 1);
        }
      }

      // Apply new vote
      let newVoteType: "up" | "down" | "none" = "none";
      const newVoteDetails = voteDetails.filter((v) => v.userId !== userId);
      const newVoterIds = voterIds.filter((id) => id !== userId);

      if (data.vote === "up") {
        upvotes += 1;
        newVoteType = "up";
        newVoteDetails.push({
          userId,
          vote: "up",
          timestamp: Date.now(),
        });
        newVoterIds.push(userId);
      } else if (data.vote === "down") {
        downvotes += 1;
        newVoteType = "down";
        newVoteDetails.push({
          userId,
          vote: "down",
          timestamp: Date.now(),
        });
        newVoterIds.push(userId);
      }
      // If vote === "remove", we already removed it above

      // Update message with new vote counts and metadata
      const newMetadata = {
        ...currentMetadata,
        voterIds: newVoterIds,
        voteDetails: newVoteDetails,
      };

      await db
        .update(chatMessages)
        .set({
          upvotes,
          downvotes,
          metadata: newMetadata,
          updatedAt: new Date(),
        })
        .where(eq(chatMessages.id, urlPathParams.messageId));

      logger.info("Vote recorded successfully", {
        messageId: urlPathParams.messageId,
        userId,
        vote: data.vote,
        upvotes,
        downvotes,
      });

      return success({
        upvotes,
        downvotes,
        userVote: newVoteType,
      });
    } catch (error) {
      logger.error("Failed to record vote", parseError(error));
      return fail({
        message: t("post.errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
