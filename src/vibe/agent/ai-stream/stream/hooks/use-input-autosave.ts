/**
 * Input Autosave Utilities
 * Manages auto-saving and restoring chat input drafts to localStorage
 * Each thread (including 'new' threads per folder) gets its own draft storage
 */

import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import type { EndpointLogger } from "next-vibe/logger/types";
import { largeStorage, storage } from "next-vibe/ui/lib/storage";
import { z } from "zod";

import type { DefaultFolderId } from "../../../../core/execution-context";
import { NEW_MESSAGE_ID } from "../../../chat/enum";
import { isBackingFileGone } from "./attachment-readability";

/**
 * Generates a unique storage key for the current thread/folder context
 * Examples:
 * - For new thread in root folder "general": "chat-draft:general:new"
 * - For new thread in subfolder: "chat-draft:general:subfolder-id:new"
 * - For existing thread: "chat-draft:thread-abc123"
 */
export function getDraftKey(
  activeThreadId: string | null,
  currentRootFolderId: DefaultFolderId,
  currentSubFolderId: string | null,
): string {
  // For existing threads, use the thread ID
  if (activeThreadId && activeThreadId !== NEW_MESSAGE_ID) {
    return `chat-draft:${activeThreadId}`;
  }

  // For new threads, use folder context
  if (currentSubFolderId) {
    return `chat-draft:${currentRootFolderId}:${currentSubFolderId}:new`;
  }

  return `chat-draft:${currentRootFolderId}:new`;
}

/**
 * Load a draft from localStorage
 */
export async function loadDraft(
  storageKey: string,
  logger: EndpointLogger,
): Promise<string> {
  try {
    const savedDraft = await storage.getItem(storageKey, logger);
    if (savedDraft) {
      return savedDraft;
    }

    return "";
  } catch (error) {
    logger.error("Chat Input Autosave", "Failed to load draft", {
      error: error instanceof Error ? error : String(error),
      storageKey,
    });
    return "";
  }
}

/**
 * Save a draft to localStorage
 */
export async function saveDraft(
  storageKey: string,
  input: string,
  logger: EndpointLogger,
): Promise<void> {
  try {
    if (input.trim()) {
      await storage.setItem(storageKey, input, logger);
    } else {
      // Remove empty drafts to keep storage clean
      await storage.removeItem(storageKey, logger);
    }
  } catch (error) {
    logger.error("Chat Input Autosave", "Failed to save draft", {
      error: error instanceof Error ? error : String(error),
      storageKey,
    });
  }
}

/**
 * Clear a draft from localStorage
 */
export async function clearDraft(
  storageKey: string,
  logger: EndpointLogger,
): Promise<void> {
  try {
    await storage.removeItem(storageKey, logger);
    await clearDraftAttachments(storageKey, logger);
  } catch (error) {
    logger.error("Chat Input Autosave", "Failed to clear draft", {
      error: error instanceof Error ? error : String(error),
      storageKey,
    });
  }
}

/**
 * Serializable file data for draft attachment storage
 */
interface SerializableFile {
  name: string;
  type: string;
  size: number;
  lastModified: number;
  data: string; // base64 encoded
}

/**
 * Convert File to base64 string
 */
async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      const result = reader.result;
      if (typeof result !== "string") {
        reject(new Error("FileReader returned no data URL"));
        return;
      }
      const delimiter = result.indexOf(",");
      if (delimiter === -1) {
        reject(new Error("FileReader returned a malformed data URL"));
        return;
      }
      resolve(result.slice(delimiter + 1));
    });
    reader.addEventListener("error", () =>
      reject(reader.error ?? new Error("FileReader failed to read attachment")),
    );
    reader.addEventListener("abort", () =>
      reject(new DOMException("Attachment read aborted", "AbortError")),
    );
    reader.readAsDataURL(file);
  });
}

/**
 * Convert base64 string back to File
 */
function base64ToFile(data: SerializableFile): File {
  const byteString = atob(data.data);
  const arrayBuffer = new ArrayBuffer(byteString.length);
  const uint8Array = new Uint8Array(arrayBuffer);

  for (let i = 0; i < byteString.length; i++) {
    uint8Array[i] = byteString.charCodeAt(i);
  }

  return new File([arrayBuffer], data.name, {
    type: data.type,
    lastModified: data.lastModified,
  });
}

/**
 * Save draft attachments (IndexedDB on web via largeStorage)
 */
export async function saveDraftAttachments(
  storageKey: string,
  files: File[],
  logger: EndpointLogger,
): Promise<void> {
  let stage = "storage";
  try {
    const attachmentKey = `${storageKey}-attachments`;

    if (files.length === 0) {
      await largeStorage.removeItem(attachmentKey, logger);
      logger.debug("Chat Input Autosave", "Removed empty draft attachments", {
        storageKey,
      });
      return;
    }

    // A file picker handle can outlive its backing file. Keep the readable
    // attachments in the draft when a peer can no longer be opened.
    stage = "file-read";
    const fileReads = await Promise.allSettled(
      files.map(async (file): Promise<SerializableFile> => ({
        name: file.name,
        type: file.type,
        size: file.size,
        lastModified: file.lastModified,
        data: await fileToBase64(file),
      })),
    );
    const serializableFiles: SerializableFile[] = [];
    for (const [attachmentIndex, result] of fileReads.entries()) {
      if (result.status === "fulfilled") {
        serializableFiles.push(result.value);
      } else {
        const errorName =
          result.reason instanceof Error ? result.reason.name : null;
        // The picked file is gone: the draft keeps the readable ones and the
        // send path tells the user (toast). Counted, not an error.
        const logMeta = {
          stage,
          errorName,
          attachmentIndex,
          attachmentCount: files.length,
        };
        if (isBackingFileGone(errorName)) {
          logger.info(OperationalOutcome.CHAT_ATTACHMENT_FILE_GONE, logMeta);
        } else {
          logger.error("Chat draft attachment is unreadable", logMeta);
        }
      }
    }
    // Keep the last saved snapshot if none of the current handles can be read.
    if (serializableFiles.length === 0) {
      return;
    }

    // Base64 attachments are MBs: IndexedDB on web, never localStorage
    stage = "storage";
    await largeStorage.setItem(
      attachmentKey,
      JSON.stringify(serializableFiles),
      logger,
    );
    logger.debug("Chat Input Autosave", "Saved draft attachments", {
      storageKey,
      fileCount: serializableFiles.length,
    });
  } catch (error) {
    logger.error("Chat Input Autosave", "Failed to save draft attachments", {
      error: error instanceof Error ? error.message : String(error),
      errorName: error instanceof Error ? error.name : null,
      stage,
      fileCount: files.length,
      totalBytes: files.reduce((sum, file) => sum + file.size, 0),
      storageKey,
    });
  }
}

const serializableFileSchema = z.object({
  name: z.string(),
  type: z.string(),
  size: z.number(),
  lastModified: z.number(),
  data: z.string(),
});

/**
 * Load draft attachments (reads + migrates old localStorage values)
 */
export async function loadDraftAttachments(
  storageKey: string,
  logger: EndpointLogger,
): Promise<File[]> {
  try {
    const attachmentKey = `${storageKey}-attachments`;
    const saved = await largeStorage.getItem(attachmentKey, logger);

    if (!saved) {
      return [];
    }

    const parsed = z.array(serializableFileSchema).safeParse(JSON.parse(saved));
    if (!parsed.success) {
      return [];
    }
    const files = parsed.data.map(base64ToFile);

    logger.debug("Chat Input Autosave", "Loaded draft attachments", {
      storageKey,
      fileCount: files.length,
    });

    return files;
  } catch (error) {
    logger.error("Chat Input Autosave", "Failed to load draft attachments", {
      error: error instanceof Error ? error.message : String(error),
      storageKey,
    });
    return [];
  }
}

/**
 * Clear draft attachments from storage
 */
export async function clearDraftAttachments(
  storageKey: string,
  logger: EndpointLogger,
): Promise<void> {
  try {
    const attachmentKey = `${storageKey}-attachments`;
    await largeStorage.removeItem(attachmentKey, logger);
    logger.debug("Chat Input Autosave", "Cleared draft attachments", {
      storageKey,
    });
  } catch (error) {
    logger.error("Chat Input Autosave", "Failed to clear draft attachments", {
      error: error instanceof Error ? error.message : String(error),
      storageKey,
    });
  }
}
