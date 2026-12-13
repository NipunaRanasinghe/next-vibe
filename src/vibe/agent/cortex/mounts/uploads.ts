import "server-only";

/**
 * Uploads Virtual Mount
 * Exposes chat file attachments as a browseable folder at /uploads/<type>/<threadSlug>/<filename>.md
 * Each file renders as markdown with a download link + metadata frontmatter.
 * Organized by MIME type: images/, documents/, audio/, video/, other/
 */
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "next-vibe/database";

import { chatMessages, chatThreads } from "../../chat/db";
import { ChatMessageRole } from "../../chat/enum";
import { inlineImageDownloadName } from "../../chat/storage/inline-image";
import { buildStorageFilePath } from "../../chat/storage/storage-url";
import type { VirtualListEntry, VirtualReadResult } from "./resolver";

const TYPE_FOLDERS = [
  "images",
  "documents",
  "audio",
  "video",
  "other",
] as const;
type TypeFolder = (typeof TYPE_FOLDERS)[number];

function isTypeFolder(value: string): value is TypeFolder {
  return TYPE_FOLDERS.some((folder) => folder === value);
}

/**
 * Determine the type folder for a MIME type
 */
function getMimeTypeFolder(mimeType: string): TypeFolder {
  if (mimeType.startsWith("image/")) {
    return "images";
  }
  if (mimeType.startsWith("audio/")) {
    return "audio";
  }
  if (mimeType.startsWith("video/")) {
    return "video";
  }
  if (
    mimeType.startsWith("text/") ||
    mimeType === "application/pdf" ||
    mimeType === "application/msword" ||
    mimeType ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    mimeType === "application/vnd.ms-excel" ||
    mimeType ===
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    mimeType === "application/vnd.ms-powerpoint" ||
    mimeType ===
      "application/vnd.openxmlformats-officedocument.presentationml.presentation" ||
    mimeType === "application/json" ||
    mimeType === "application/xml"
  ) {
    return "documents";
  }
  return "other";
}

/**
 * Slugify a string for use as a path segment
 */
function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, "-")
      .replaceAll(/^-|-$/g, "")
      .slice(0, 50) || "untitled"
  );
}

interface AttachmentRow {
  /** Hosted or authorized download URL, when available. */
  url: string;
  filename: string;
  mimeType: string;
  size: number;
  /** User's message text when they uploaded the file */
  messageText: string;
  threadId: string;
  threadTitle: string;
  uploadedAt: Date;
}

interface AttachmentSummary {
  url: string | null;
  filename: string | null;
  name: string | null;
  mimeType: string | null;
  type: string | null;
  size: number | null;
  hasData: boolean;
}

const MESSAGE_CONTEXT_LIMIT = 1000;

/**
 * Load the attachment fields used by the virtual mount. Older uploads can
 * store megabytes of base64 in `data`, which the mount only checks for presence.
 */
async function loadUserAttachments(
  userId: string,
  includeMessageContext = false,
  threadId?: string,
): Promise<AttachmentRow[]> {
  const rows = await db
    .select({
      attachments: sql<AttachmentSummary[]>`(
        /* cortex-upload-listing */ SELECT jsonb_agg(jsonb_build_object(
          'url', entry->>'url',
          'filename', entry->>'filename',
          'name', entry->>'name',
          'mimeType', entry->>'mimeType',
          'type', entry->>'type',
          'size', entry->'size',
          'hasData', COALESCE(jsonb_typeof(entry->'data') = 'string'
            AND entry->'data' <> '""'::jsonb, false)
        ) ORDER BY ordinal)
        FROM jsonb_array_elements(${chatMessages.metadata}->'attachments')
          WITH ORDINALITY AS attachment(entry, ordinal)
      )`,
      messageContext: includeMessageContext
        ? sql<
            string | null
          >`left(${chatMessages.content}, ${MESSAGE_CONTEXT_LIMIT})`
        : sql<null>`NULL`,
      messageId: chatMessages.id,
      role: chatMessages.role,
      createdAt: chatMessages.createdAt,
      threadId: chatMessages.threadId,
      threadTitle: chatThreads.title,
    })
    .from(chatMessages)
    .innerJoin(chatThreads, eq(chatMessages.threadId, chatThreads.id))
    .where(
      and(
        eq(chatThreads.userId, userId),
        threadId ? eq(chatMessages.threadId, threadId) : undefined,
        isNotNull(chatMessages.metadata),
        sql`jsonb_typeof(${chatMessages.metadata}->'attachments') = 'array'`,
        sql`${chatMessages.metadata}->'attachments' <> '[]'::jsonb`,
      ),
    )
    .orderBy(desc(chatMessages.createdAt))
    .limit(1000);

  const attachments: AttachmentRow[] = [];

  for (const row of rows) {
    for (const [index, att] of row.attachments.entries()) {
      // Support both url-hosted and base64-embedded attachments
      const filename = att.filename ?? att.name ?? "";
      if (!filename) {
        continue;
      }
      const url = att.url ?? "";
      // Skip attachments with neither URL nor data
      if (!url && !att.hasData) {
        continue;
      }
      const inlineName =
        !url && row.role === ChatMessageRole.USER
          ? inlineImageDownloadName(att, row.messageId, index)
          : null;
      attachments.push({
        url: inlineName ? buildStorageFilePath(row.threadId, inlineName) : url,
        filename,
        mimeType: att.mimeType ?? att.type ?? "application/octet-stream",
        size: att.size ?? 0,
        messageText: row.messageContext ?? "",
        threadId: row.threadId,
        threadTitle: row.threadTitle ?? "Untitled",
        uploadedAt: row.createdAt,
      });
    }
  }

  return attachments;
}

/**
 * Read an upload file rendered as markdown.
 * Path: /uploads/<type>/<threadSlug>/<filename>.md
 */
export async function readUploadPath(
  userId: string,
  path: string,
): Promise<VirtualReadResult | null> {
  const attachment = await findUploadAttachment(userId, path);
  if (!attachment) {
    return null;
  }
  return renderUploadAttachment(attachment);
}

/**
 * The stored file URL behind a Cortex upload path, for tools that receive the
 * virtual path instead of the file. Models pass "/uploads/images/<thread>/
 * <file>.md" (or prefix it with the site origin) as an input image URL; prod
 * 2026-11-25: image-to-image and describe-image failed with "Error while
 * downloading https://unbottled.ai/uploads/images/...-png.md" (a 404 page).
 * null = not an upload path, or no such file for this user.
 */
export async function resolveUploadAttachmentUrl(
  userId: string,
  path: string,
): Promise<string | null> {
  const attachment = await findUploadAttachment(userId, path);
  return attachment?.url || null;
}

/**
 * Stored file URL and original name behind a Cortex upload path
 * (cortex-save-media). null = not an upload path, or no such stored file.
 */
export async function resolveUploadAttachment(
  userId: string,
  path: string,
): Promise<{ url: string; filename: string } | null> {
  const attachment = await findUploadAttachment(userId, path);
  return attachment?.url
    ? { url: attachment.url, filename: attachment.filename }
    : null;
}

async function findUploadAttachment(
  userId: string,
  path: string,
): Promise<AttachmentRow | null> {
  const segments = path.split("/").filter(Boolean);
  // uploads / type / threadSlug / filename.md
  if (segments.length < 4) {
    return null;
  }

  const typeFolder = segments[1];
  if (!isTypeFolder(typeFolder)) {
    return null;
  }

  const threadSlugSegment = segments[2];
  const filenameSegment = segments[3];
  if (!threadSlugSegment || !filenameSegment) {
    return null;
  }

  // Extract thread ID from slug (last part after last `-`)
  const threadIdMatch = threadSlugSegment.match(
    /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i,
  );
  if (!threadIdMatch) {
    return null;
  }
  const threadId = threadIdMatch[1];

  // Load attachments for this thread
  const allAttachments = await loadUserAttachments(userId, true, threadId);
  const threadAttachments = allAttachments.filter(
    (a) =>
      a.threadId === threadId && getMimeTypeFolder(a.mimeType) === typeFolder,
  );

  // Find the specific file by normalized filename
  const targetFilename = filenameSegment.replace(/\.md$/, "");
  const matches = threadAttachments.filter(
    (a) =>
      slugify(a.filename) === targetFilename || a.filename === targetFilename,
  );

  return matches.find((attachment) => attachment.url) ?? matches[0] ?? null;
}

async function renderUploadAttachment(
  attachment: AttachmentRow,
): Promise<VirtualReadResult> {
  const { formatBytes } = await import("../_shared/format-bytes");

  const frontmatterLines = [
    "---",
    `filename: "${attachment.filename.replaceAll('"', '\\"')}"`,
    ...(attachment.url ? [`url: "${attachment.url}"`] : [`embedded: true`]),
    `mimeType: "${attachment.mimeType}"`,
    `size: "${formatBytes(attachment.size)}"`,
    `threadId: "${attachment.threadId}"`,
    `threadTitle: "${attachment.threadTitle.replaceAll('"', '\\"')}"`,
    `uploadedAt: "${attachment.uploadedAt.toISOString()}"`,
    "---",
  ];

  const downloadLine = attachment.url
    ? `**Download:** [${attachment.filename}](${attachment.url})`
    : `**Stored:** base64-embedded (no public URL)`;

  const lines = [
    frontmatterLines.join("\n"),
    "",
    `# ${attachment.filename}`,
    "",
    downloadLine,
    "",
    `| Field | Value |`,
    `| --- | --- |`,
    `| Type | \`${attachment.mimeType}\` |`,
    `| Size | ${formatBytes(attachment.size)} |`,
    `| Thread | ${attachment.threadTitle} |`,
    `| Uploaded | ${attachment.uploadedAt.toISOString().slice(0, 10)} |`,
    ...(attachment.messageText
      ? [
          "",
          "## Message Context",
          "",
          attachment.messageText.slice(0, MESSAGE_CONTEXT_LIMIT),
        ]
      : []),
  ];

  return {
    content: lines.join("\n"),
    nodeType: "file",
    updatedAt: attachment.uploadedAt.toISOString(),
  };
}

/**
 * List uploads at a virtual path
 */
export async function listUploadPath(
  userId: string,
  path: string,
): Promise<VirtualListEntry[]> {
  if (path === "/uploads") {
    // Return type folders
    return TYPE_FOLDERS.map((folder) => ({
      name: folder,
      path: `/uploads/${folder}`,
      nodeType: "dir" as const,
      size: null,
      updatedAt: new Date().toISOString(),
    }));
  }

  const segments = path.split("/").filter(Boolean);

  // /uploads/<type>
  if (segments.length === 2) {
    const typeFolder = segments[1];
    if (!isTypeFolder(typeFolder)) {
      return [];
    }

    const allAttachments = await loadUserAttachments(userId);
    const typeAttachments = allAttachments.filter(
      (a) => getMimeTypeFolder(a.mimeType) === typeFolder,
    );

    // Group by thread
    const threadMap = new Map<
      string,
      { slug: string; title: string; updatedAt: Date }
    >();
    for (const att of typeAttachments) {
      if (!threadMap.has(att.threadId)) {
        threadMap.set(att.threadId, {
          slug: `${slugify(att.threadTitle)}-${att.threadId}`,
          title: att.threadTitle,
          updatedAt: att.uploadedAt,
        });
      }
    }

    return [...threadMap.entries()].map(([, info]) => ({
      name: info.slug,
      path: `/uploads/${typeFolder}/${info.slug}`,
      nodeType: "dir" as const,
      size: null,
      updatedAt: info.updatedAt.toISOString(),
    }));
  }

  // /uploads/<type>/<threadSlug>
  if (segments.length === 3) {
    const typeFolder = segments[1];
    const threadSlugSegment = segments[2];
    if (!isTypeFolder(typeFolder) || !threadSlugSegment) {
      return [];
    }

    const threadIdMatch = threadSlugSegment.match(
      /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i,
    );
    if (!threadIdMatch) {
      return [];
    }
    const threadId = threadIdMatch[1];

    const allAttachments = await loadUserAttachments(userId, false, threadId);
    const threadAttachments = allAttachments.filter(
      (a) =>
        a.threadId === threadId && getMimeTypeFolder(a.mimeType) === typeFolder,
    );

    return threadAttachments.map((att) => ({
      name: `${slugify(att.filename)}.md`,
      path: `/uploads/${typeFolder}/${threadSlugSegment}/${slugify(att.filename)}.md`,
      nodeType: "file" as const,
      size: att.size,
      updatedAt: att.uploadedAt.toISOString(),
    }));
  }

  return [];
}

/**
 * Get upload counts by type folder
 */
export async function getUploadCounts(
  userId: string,
): Promise<{ total: number; byType: Record<string, number> }> {
  // COUNT in SQL — sum the attachment-array lengths directly. The previous impl
  // loaded up to 1000 FULL message rows (metadata carries base64 attachment
  // bytes — megabytes) just to take `.length`, and this runs on EVERY turn to
  // render one "uploads: N" number in the system prompt. The aggregate transfers
  // a single integer. byType is unused by callers (only `.total` is read), so it
  // is left empty rather than paying the full-row scan to bucket by MIME.
  const [row] = await db
    .select({
      total: sql<
        string | number
      >`/* cortex-upload-count */ COALESCE(SUM(CASE WHEN jsonb_typeof(attachments) = 'array'
        THEN jsonb_array_length(attachments) END), 0)`,
    })
    .from(chatMessages)
    .innerJoin(chatThreads, eq(chatMessages.threadId, chatThreads.id))
    // Keep extraction behind a subquery boundary. Legacy metadata is TOASTed
    // and unpacking it repeatedly can exhaust the statement deadline.
    .crossJoinLateral(
      sql`(SELECT ${chatMessages.metadata}->'attachments' AS attachments OFFSET 0) AS upload`,
    )
    .where(
      and(
        eq(chatThreads.userId, userId),
        isNotNull(chatMessages.metadata),
        sql`jsonb_typeof(${chatMessages.metadata}->'attachments') = 'array'`,
        sql`${chatMessages.metadata}->'attachments' <> '[]'::jsonb`,
      ),
    );

  return { total: Number(row?.total ?? 0), byType: {} };
}
