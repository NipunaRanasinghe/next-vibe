import { describe, expect, it, mock } from "bun:test";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { createEndpointLogger } from "next-vibe/logger/server";

import type { FileListOptions, FileMetadata } from "../../chat/storage/index";
import { scopedTranslation } from "../i18n";

const logger = createEndpointLogger(false, defaultLocale);
const { t } = scopedTranslation.scopedT(defaultLocale);

const staleDate = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
const freshDate = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000);

const observed: { signal: AbortSignal | undefined } = { signal: undefined };
const deletedIds: string[] = [];
let filesToReturn: FileMetadata[] = [];
let onDeleteHook: ((id: string) => void) | undefined;

mock.module("../../chat/storage/index", () => ({
  getStorageAdapter: () => ({
    listFilesByThread: async (
      _threadId: string,
      options?: FileListOptions,
    ): Promise<FileMetadata[]> => {
      observed.signal = options?.signal;
      return filesToReturn;
    },
    deleteFile: async (id: string): Promise<void> => {
      deletedIds.push(id);
      onDeleteHook?.(id);
    },
  }),
}));

describe("UrlCacheCleanupRepository", () => {
  it("yields between batches and reports an interrupted cleanup", async () => {
    const { UrlCacheCleanupRepository } = await import("./repository");
    const controller = new AbortController();

    observed.signal = undefined;
    deletedIds.length = 0;
    filesToReturn = [
      "stale-1",
      "stale-2",
      "stale-3",
      "stale-4",
      "stale-5",
      "fresh-1",
    ].map((id) => ({
      id,
      filename: `${id}.json`,
      originalFilename: `${id}.json`,
      mimeType: "application/json",
      size: 100,
      uploadedAt: id === "fresh-1" ? freshDate : staleDate,
      threadId: "url-fetch-cache",
    }));

    let timerTicksDuringRun = 0;
    onDeleteHook = (id) => {
      if (id === "stale-1") {
        setTimeout(() => {
          timerTicksDuringRun++;
        }, 0);
      }
      if (id === "stale-4") {
        controller.abort();
      }
    };

    const result = await UrlCacheCleanupRepository.cleanup(
      logger,
      t,
      controller.signal,
    );

    expect(result.success).toBe(false);
    expect(observed.signal === controller.signal).toBe(true);
    expect(deletedIds).toEqual(["stale-1", "stale-2", "stale-3", "stale-4"]);
    expect(timerTicksDuringRun).toBe(1);
  });
});
