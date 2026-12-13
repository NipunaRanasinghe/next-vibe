/**
 * Thread by ID Client Repository
 * Client-side operations for individual threads using localStorage (incognito mode)
 * Mirrors server repository structure but runs in browser
 */

"use client";

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import type { EndpointLogger } from "next-vibe/logger/types";

import { ThreadStatus, ThreadStreamingState } from "../../enum";
import {
  deleteThread,
  loadIncognitoState,
  updateIncognitoThread,
} from "../../incognito/storage";
import type {
  ThreadDeleteResponseOutput,
  ThreadGetResponseOutput,
  ThreadPatchResponseOutput,
} from "./definition";
import { scopedTranslation } from "./i18n";

/**
 * Chat Thread by ID Client Repository
 * Mirrors individual thread operations from server, uses localStorage for incognito mode
 */
export class ChatThreadByIdRepositoryClient {
  /**
   * Get a single thread by ID
   */
  static async getThread(
    threadId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<ThreadGetResponseOutput>> {
    const { t } = scopedTranslation.scopedT(locale);
    try {
      const state = await loadIncognitoState(logger);
      const thread = state.threads[threadId];

      if (!thread) {
        return fail({
          message: t("get.errors.notFound.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      return success({
        userId: null as string | null,
        title: thread.title,
        folderId: thread.folderId ?? null,
        status: thread.status ?? ThreadStatus.ACTIVE,
        defaultModel:
          typeof thread.defaultModel === "string" ? thread.defaultModel : null,
        defaultSkill:
          (thread.defaultSkill as string | null | undefined) ?? null,
        systemPrompt:
          (thread.systemPrompt as string | null | undefined) ?? null,
        pinned: thread.pinned ?? false,
        archived: thread.archived ?? false,
        tags: thread.tags ?? [],
        description: (thread.description as string | null | undefined) ?? null,
        // No durable per-thread stream state to expose here.
        metadata: {},
        createdAt: new Date(thread.createdAt),
        updatedAt: new Date(thread.updatedAt),
        leadId: null as string | null,
        rootFolderId: thread.rootFolderId,
        rolesView: null,
        rolesEdit: null,
        rolesPost: null,
        rolesModerate: null,
        rolesAdmin: null,
        published: false,
        streamingState: ThreadStreamingState.IDLE,
      });
    } catch (error) {
      logger.error("Failed to get incognito thread", parseError(error));
      return fail({
        message: t("get.errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Update a thread
   */
  static async updateThread(
    threadId: string,
    data: {
      title?: string;
      folderId?: string | null;
      status?: string;
      defaultModel?: string | null;
      defaultSkill?: string | null;
      systemPrompt?: string;
      pinned?: boolean;
      archived?: boolean;
      tags?: string[];
      published?: boolean;
    },
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<ThreadPatchResponseOutput>> {
    const { t } = scopedTranslation.scopedT(locale);
    try {
      const state = await loadIncognitoState(logger);
      if (!state.threads[threadId]) {
        return fail({
          message: t("patch.errors.notFound.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      const updates: Parameters<typeof updateIncognitoThread>[1] = {};
      if (data.title !== undefined) {
        updates.title = data.title;
      }
      if (data.folderId !== undefined) {
        updates.folderId = data.folderId;
      }
      if (data.pinned !== undefined) {
        updates.pinned = data.pinned;
      }
      if (data.archived !== undefined) {
        updates.archived = data.archived;
      }
      if (data.tags !== undefined) {
        updates.tags = data.tags;
      }

      await updateIncognitoThread(threadId, updates, logger);
      logger.debug("Client: updated incognito thread", { threadId });

      return success({ updatedAt: new Date() });
    } catch (error) {
      logger.error("Failed to update incognito thread", parseError(error));
      return fail({
        message: t("patch.errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Delete a thread
   */
  static async deleteThread(
    threadId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<ThreadDeleteResponseOutput>> {
    const { t } = scopedTranslation.scopedT(locale);
    try {
      const state = await loadIncognitoState(logger);
      const thread = state.threads[threadId];

      if (!thread) {
        return fail({
          message: t("delete.errors.notFound.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      await deleteThread(threadId, logger);
      logger.debug("Client: deleted incognito thread", { threadId });

      return success({
        userId: null,
        title: thread.title,
        rootFolderId: thread.rootFolderId,
        folderId: thread.folderId ?? null,
        status: thread.status ?? ThreadStatus.ACTIVE,
        description: thread.description ?? null,
        createdAt: new Date(thread.createdAt),
        updatedAt: new Date(thread.updatedAt),
      });
    } catch (error) {
      logger.error("Failed to delete incognito thread", parseError(error));
      return fail({
        message: t("delete.errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
