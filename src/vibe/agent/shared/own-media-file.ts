/**
 * The caller's own stored media files, for tools that edit or join them
 * without a provider (concat_audio, concat_video, image_audio_to_video,
 * cortex-save-media): open a file only through the file route's ownership
 * check, and store a result owned like any generated file.
 */

import "server-only";

import {
  DefaultFolderId,
  type ToolExecutionContext,
} from "next-vibe/core/execution-context";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { parseError } from "next-vibe/core/utils/parse-error";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";

import { type FileMetadata, getStorageAdapter } from "../chat/storage/index";
import { parseStorageFileRef } from "../chat/storage/storage-url";
import { ChatFileRepository } from "../chat/threads/files/[threadId]/[filename]/repository";
import { resolveUploadAttachmentUrl } from "../cortex/mounts/uploads";
import { parseBase64DataUri, resolveMediaReference } from "./media-generation";

export interface OwnMediaFile {
  bytes: Buffer;
  /** Content type the file was stored with ("" when unknown). */
  mimeType: string;
  /** Owning lead when the file is incognito or guest media. */
  leadId: string | null;
  /** Stored file name (the last URL segment), when the file is in storage. */
  filename: string | null;
}

/**
 * One of the caller's own files. Chat/studio storage files pass the same
 * ownership check as the file route (incognito and guest files by leadId),
 * Cortex upload paths resolve to the caller's own attachment. Outside URLs
 * are refused: nothing proves they are the caller's, and fetching them would
 * make the tool a free download proxy. null = not readable for this caller
 * (the reason is logged under `logTag`).
 */
export async function loadOwnMediaFile(params: {
  url: string;
  position: number;
  user: JwtPayloadType;
  locale: CountryLanguage;
  logger: EndpointLogger;
  logTag: string;
  onFailure?: (reason: string) => void;
}): Promise<OwnMediaFile | null> {
  const { url, position, user, locale, logger, logTag, onFailure } = params;
  const ref = parseStorageFileRef(url);
  if (ref) {
    const file = await ChatFileRepository.getFile(
      ref,
      user,
      logger,
      locale,
      logTag,
    );
    if (file.buffer.length === 0) {
      onFailure?.(file.failure ?? "empty");
      logger.info(`${logTag} File not readable`, {
        position,
        reason: file.failure ?? "empty",
      });
      return null;
    }
    // Ownership already passed: the metadata only tells lead-owned
    // (incognito/guest) files apart. Inline thread images carry none.
    const fileId = ref.filename.split(".")[0];
    let metadata: FileMetadata | null = null;
    if (fileId) {
      try {
        metadata = await getStorageAdapter().getFileMetadata(
          fileId,
          ref.threadId,
        );
      } catch (error) {
        // The bytes are already read and owned by the caller: continue with
        // the served content type, but keep the storage failure visible.
        logger.warn(`${logTag} File metadata unreadable`, {
          position,
          error: parseError(error).message,
        });
      }
    }
    return {
      bytes: file.buffer,
      mimeType: metadata?.mimeType ?? file.contentType,
      leadId: metadata?.leadId ?? null,
      filename: ref.filename,
    };
  }
  // A Cortex upload path names a stored attachment: open that file, so its
  // owner and content type come along.
  if (url.startsWith("/uploads/") && !user.isPublic) {
    const attachmentUrl = await resolveUploadAttachmentUrl(user.id, url);
    if (attachmentUrl && parseStorageFileRef(attachmentUrl)) {
      return loadOwnMediaFile({ ...params, url: attachmentUrl });
    }
  }
  const reference = await resolveMediaReference(
    url,
    user,
    logger,
    locale,
    (reason) => {
      onFailure?.(reason);
      logger.info(`${logTag} File not resolvable`, { position, reason });
    },
  );
  const inline = reference ? parseBase64DataUri(reference) : null;
  if (!inline) {
    if (reference) {
      onFailure?.("external-url-requires-owned-file");
    }
    logger.info(`${logTag} File refused: not a stored file`, {
      position,
      external: reference !== null,
    });
    return null;
  }
  return {
    bytes: Buffer.from(inline.base64, "base64"),
    mimeType: inline.mimeType,
    leadId: null,
    filename: null,
  };
}

/**
 * Store a tool result in our own storage, owned like every generated file:
 * incognito chats and guests by lead, everyone else by user id. A chat run
 * stores under its thread; a standalone run (CLI, MCP, tool page) under a
 * fresh namespace. Returns the file URL, or null after logging the failure.
 */
export async function storeOwnToolMedia(params: {
  bytes: Buffer;
  filename: string;
  mimeType: string;
  user: JwtPayloadType;
  toolExecutionContext: ToolExecutionContext;
  logger: EndpointLogger;
  logTag: string;
}): Promise<string | null> {
  const { bytes, filename, mimeType, user, toolExecutionContext, logger } =
    params;
  const threadId = toolExecutionContext.threadId ?? crypto.randomUUID();
  const leadOwned = toolExecutionContext.threadId
    ? toolExecutionContext.rootFolderId === DefaultFolderId.INCOGNITO
    : user.isPublic;
  try {
    const uploaded = await getStorageAdapter().uploadFile(bytes, {
      filename,
      mimeType,
      threadId,
      userId: leadOwned ? undefined : user.id,
      leadId: leadOwned ? user.leadId : undefined,
    });
    return uploaded.url || null;
  } catch (error) {
    logger.error(`${params.logTag} Failed to store the result file`, {
      error: parseError(error).message,
      bytes: bytes.byteLength,
      mimeType,
    });
    return null;
  }
}
