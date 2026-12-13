/**
 * Incognito history is client-supplied. The context builder reads every
 * storage file it references (attachments, generated media, media in tool
 * results) straight from the storage adapter, so a forged history could name
 * another user's file and have its bytes handed to the model. Before the
 * history is used, every storage reference the caller may not read is
 * removed. Foreign or unavailable files clear the tool result. Confirmed
 * missing files can be removed while keeping the rest of the result.
 */

import { createHash } from "node:crypto";

import type { ChatMessage } from "next-vibe/agent/chat/db";
import {
  checkStorageFileAccess,
  parseStorageUrl,
} from "next-vibe/agent/chat/storage/url-utils";
import type { WidgetData } from "next-vibe/core/utils/json";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";

type StorageRef = { threadId: string; fileId: string };
type AccessVerdict =
  | Awaited<ReturnType<typeof checkStorageFileAccess>>
  | "storage-metadata-unavailable";
type AccessCheck = (
  ref: StorageRef,
  user: JwtPayloadType,
) => Promise<AccessVerdict>;
/** Where in a history message a removed reference sat. */
type RefSource = "attachment" | "generatedMedia" | "toolResult";

/** Every storage reference among the string leaves of a tool result. */
function collectStorageRefs(value: WidgetData, out: StorageRef[]): void {
  if (typeof value === "string") {
    const ref = parseStorageUrl(value);
    if (ref) {
      out.push(ref);
    }
  } else if (Array.isArray(value)) {
    for (const item of value) {
      collectStorageRefs(item, out);
    }
  } else if (
    value !== null &&
    value !== undefined &&
    typeof value === "object" &&
    !(value instanceof Date)
  ) {
    for (const item of Object.values(value)) {
      collectStorageRefs(item, out);
    }
  }
}

function removeMissingResultRefs(
  value: WidgetData,
  missing: ReadonlySet<string>,
): WidgetData {
  if (typeof value === "string") {
    const ref = parseStorageUrl(value);
    return ref && missing.has(`${ref.threadId}/${ref.fileId}`) ? null : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => removeMissingResultRefs(item, missing));
  }
  if (value !== null && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        removeMissingResultRefs(item, missing),
      ]),
    );
  }
  return value;
}

export async function restrictIncognitoHistoryStorage(
  history: ChatMessage[],
  user: JwtPayloadType,
  logger: EndpointLogger,
  canRead: AccessCheck = (ref, caller) =>
    checkStorageFileAccess(ref, caller, { strict: true }),
): Promise<ChatMessage[]> {
  const verdicts = new Map<string, Promise<AccessVerdict>>();
  // Per refused reference: why (file gone vs owned by someone else) and where.
  // A file purged after retention and a forged foreign reference are different
  // findings (prod 9832eb12 12-11: "removed 1 of 50" could not tell them apart).
  const refusals = new Map<
    string,
    { verdict: Exclude<AccessVerdict, "allowed">; sources: Set<RefSource> }
  >();
  const check = (ref: StorageRef): Promise<AccessVerdict> => {
    const key = `${ref.threadId}/${ref.fileId}`;
    const known = verdicts.get(key);
    if (known) {
      return known;
    }
    // Keep unavailable metadata fail-closed and distinguish it from a file
    // the adapter confirmed is gone. Storage errors can contain object keys.
    const verdict = canRead(ref, user).catch(
      (): AccessVerdict => "storage-metadata-unavailable",
    );
    verdicts.set(key, verdict);
    return verdict;
  };
  const recordAccess = async (
    ref: StorageRef,
    source: RefSource,
  ): Promise<AccessVerdict> => {
    const verdict = await check(ref);
    if (verdict === "allowed") {
      return verdict;
    }
    const key = `${ref.threadId}/${ref.fileId}`;
    const refusal = refusals.get(key);
    if (refusal) {
      refusal.sources.add(source);
    } else {
      refusals.set(key, { verdict, sources: new Set([source]) });
    }
    return verdict;
  };
  const urlAllowed = async (
    url: string | undefined,
    source: RefSource,
  ): Promise<boolean> => {
    const ref = url ? parseStorageUrl(url) : null;
    return !ref || (await recordAccess(ref, source)) === "allowed";
  };

  let removed = 0;
  let preservedToolResults = 0;
  const result: ChatMessage[] = [];
  for (const message of history) {
    const metadata = message.metadata;
    if (!metadata) {
      result.push(message);
      continue;
    }

    const attachments = metadata.attachments
      ? (
          await Promise.all(
            metadata.attachments.map(async (attachment) =>
              (await urlAllowed(attachment.url, "attachment"))
                ? attachment
                : null,
            ),
          )
        ).filter((attachment) => attachment !== null)
      : undefined;
    const keepMedia = await urlAllowed(
      metadata.generatedMedia?.url,
      "generatedMedia",
    );

    let toolCall = metadata.toolCall;
    if (toolCall?.result !== undefined) {
      const refs: StorageRef[] = [];
      collectStorageRefs(toolCall.result, refs);
      const access = await Promise.all(
        refs.map(async (ref) => ({
          ref,
          verdict: await recordAccess(ref, "toolResult"),
        })),
      );
      const refused = access.filter(({ verdict }) => verdict !== "allowed");
      if (refused.length > 0) {
        const allMissing = refused.every(
          ({ verdict }) => verdict === "storage-metadata-missing",
        );
        const missing = new Set(
          refused.map(({ ref }) => `${ref.threadId}/${ref.fileId}`),
        );
        toolCall = {
          ...toolCall,
          result: allMissing
            ? (removeMissingResultRefs(toolCall.result, missing) ?? undefined)
            : undefined,
        };
        if (toolCall.result !== undefined) {
          preservedToolResults += 1;
        }
        removed += 1;
      }
    }

    const droppedAttachments =
      (metadata.attachments?.length ?? 0) - (attachments?.length ?? 0);
    removed += droppedAttachments + (keepMedia ? 0 : 1);
    if (
      droppedAttachments === 0 &&
      keepMedia &&
      toolCall === metadata.toolCall
    ) {
      result.push(message);
      continue;
    }
    result.push({
      ...message,
      metadata: {
        ...metadata,
        attachments,
        generatedMedia: keepMedia ? metadata.generatedMedia : undefined,
        toolCall,
      },
    });
  }

  if (removed > 0) {
    const refused = [...refusals.values()];
    const filesOf = (verdict: Exclude<AccessVerdict, "allowed">): number =>
      refused.filter((refusal) => refusal.verdict === verdict).length;
    const deniedFiles = filesOf("storage-access-denied");
    const missingFiles = filesOf("storage-metadata-missing");
    const unavailableFiles = filesOf("storage-metadata-unavailable");
    // Correlate repeat submissions without logging any storage keys.
    const missingSetTag = missingFiles
      ? createHash("sha256")
          .update(
            JSON.stringify(
              [...refusals]
                .filter(
                  ([, refusal]) =>
                    refusal.verdict === "storage-metadata-missing",
                )
                .map(([key]) => key)
                .toSorted(),
            ),
          )
          .digest("base64url")
          .slice(0, 16)
      : undefined;
    const refusalDetail = {
      removed,
      historyLength: history.length,
      deniedFiles,
      missingFiles,
      unavailableFiles,
      ...(missingSetTag && { missingSetTag }),
      ...(preservedToolResults > 0 && { preservedToolResults }),
      sources: [
        ...new Set(refused.flatMap((refusal) => [...refusal.sources])),
      ].toSorted(),
      callerIsPublic: user.isPublic,
    };
    if (unavailableFiles > 0) {
      logger.error(
        "[Setup] Could not verify storage references in incognito history",
        { refusalDetail },
      );
    }
    if (deniedFiles > 0) {
      logger.warn(
        "[Setup] Removed storage references the caller may not read from incognito history",
        { refusalDetail },
      );
    } else if (missingFiles > 0) {
      logger.warn(
        "[Setup] Removed references to storage files that no longer exist from incognito history",
        { refusalDetail },
      );
    }
  }
  return result;
}
