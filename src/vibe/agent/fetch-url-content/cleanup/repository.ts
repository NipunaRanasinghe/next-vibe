/**
 * URL Cache Cleanup Repository
 * Deletes stale URL fetch cache files older than RETENTION_DAYS.
 * Uses StorageAdapter - works transparently with S3 or local filesystem.
 */

import "server-only";

import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import type { EndpointLogger } from "next-vibe/logger/types";

import { getStorageAdapter } from "../../chat/storage/index";
import type { FetchUrlContentT } from "../i18n";
import type { UrlCacheCleanupPostResponseOutput } from "./definition";

const CACHE_THREAD_ID = "url-fetch-cache";
const RETENTION_DAYS = 7;
const RETENTION_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000;
const DELETE_CONCURRENCY = 4;

export class UrlCacheCleanupRepository {
  static async cleanup(
    logger: EndpointLogger,
    t: FetchUrlContentT,
    abortSignal?: AbortSignal,
  ): Promise<ResponseType<UrlCacheCleanupPostResponseOutput>> {
    const cutoff = new Date(Date.now() - RETENTION_MS);

    logger.debug(
      `Cleaning URL cache files older than ${cutoff.toISOString()} (${RETENTION_DAYS} days)`,
    );

    const adapter = getStorageAdapter();
    let deletedCount = 0;
    let totalScanned = 0;
    let failedCount = 0;
    let phase = "list";
    const failure = (): ResponseType<UrlCacheCleanupPostResponseOutput> =>
      fail({
        message: t("cleanup.errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });

    try {
      const allFiles = await adapter.listFilesByThread(CACHE_THREAD_ID, {
        strict: true,
        signal: abortSignal,
        parallelMetadataReads: true,
      });
      totalScanned = allFiles.length;
      const stale = allFiles.filter((file) => file.uploadedAt < cutoff);
      phase = "delete";
      for (
        let offset = 0;
        offset < stale.length;
        offset += DELETE_CONCURRENCY
      ) {
        if (offset > 0) {
          await new Promise<void>((resolve) => {
            setTimeout(resolve, 0);
          });
        }
        if (abortSignal?.aborted) {
          break;
        }
        const batch = await Promise.allSettled(
          stale.slice(offset, offset + DELETE_CONCURRENCY).map((file) =>
            adapter.deleteFile(file.id, CACHE_THREAD_ID, {
              file,
              signal: abortSignal,
            }),
          ),
        );
        for (const entry of batch) {
          if (entry.status === "fulfilled") {
            deletedCount++;
          } else {
            failedCount++;
            logger.error(
              "[URL Cache Cleanup] File deletion failed",
              parseError(entry.reason),
            );
          }
        }
      }
    } catch (error) {
      logger.error(
        "[URL Cache Cleanup] Storage operation failed",
        parseError(error),
        {
          phase,
          totalScanned,
          deletedCount,
          aborted: abortSignal?.aborted ?? false,
        },
      );
      return failure();
    }
    if (failedCount > 0 || abortSignal?.aborted) {
      logger.error("[URL Cache Cleanup] Cleanup did not finish", {
        totalScanned,
        deletedCount,
        failedCount,
        aborted: abortSignal?.aborted ?? false,
      });
      return failure();
    }

    if (deletedCount > 0) {
      logger.info(
        `Cleaned up ${deletedCount} stale URL cache files (scanned ${totalScanned})`,
      );
    } else {
      logger.debug(
        `No stale URL cache files to clean up (scanned ${totalScanned})`,
      );
    }

    return success({
      deletedCount,
      totalScanned,
      retentionDays: RETENTION_DAYS,
    });
  }
}
