import "server-only";

/**
 * Gens Virtual Mount
 * Exposes AI-generated media (images, audio, video) as markdown files
 * at /gens/<type>/<YYYY-MM>/<prompt-slug>-<id>.md.
 */
import {
  and,
  count,
  desc,
  eq,
  isNotNull,
  ne,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { DefaultFolderId } from "next-vibe/core/execution-context";
import { db } from "next-vibe/database";
import { z } from "zod";

import { chatMessages, chatThreads } from "../../chat/db";
import { ChatMessageRole, ThreadStatus } from "../../chat/enum";
import { isDeletedMediaResult } from "../../chat/storage/deleted-media";
import {
  normalizeStoredMediaCall,
  readStoredChatMediaResult,
  VIDEO_TOOL_RESULT_NAMES,
} from "../../chat/storage/tool-media-result";
import {
  storedMediaCallCandidates,
  storedMediaResultFilter,
  storedVideoResultFilter,
} from "../../chat/storage/video-result-filter";
import { studioGenerations } from "../../media-studio/db";
import { VIDEO_GEN_ALIAS } from "../../video-generation/constants";
import type { VirtualListEntry, VirtualReadResult } from "./resolver";

/**
 * Generation tool names and their media types
 */
const GEN_TOOLS = {
  images: "generate_image",
  audio: "generate_music",
  video: VIDEO_GEN_ALIAS,
} as const;
const GEN_TYPE_FOLDERS = ["images", "audio", "video"] as const;
type GenType = (typeof GEN_TYPE_FOLDERS)[number];

function isGenType(value: string): value is GenType {
  return GEN_TYPE_FOLDERS.some((folder) => folder === value);
}

interface GenRow {
  id: string;
  toolName: string;
  prompt: string;
  mediaType: GenType;
  mediaUrl: string;
  creditCost?: number;
  durationSeconds?: number;
  threadId?: string;
  threadTitle?: string;
  generatedAt: Date;
}

const genToolArgs = z.object({ prompt: z.string().optional() });
const legacyGenResult = z.object({
  audioUrl: z.string().optional(),
  imageUrl: z.string().optional(),
  url: z.string().optional(),
  creditCost: z.number().optional(),
  durationSeconds: z.number().optional(),
});

/**
 * Slugify a string for path segments
 */
function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, "-")
      .replaceAll(/^-|-$/g, "")
      .slice(0, 60) || "gen"
  );
}

/**
 * Format a date as YYYY-MM for month folder organization
 */
function toMonthFolder(date: Date): string {
  return date.toISOString().slice(0, 7);
}

function chatGenFilter(userId: string, type?: GenType): SQL | undefined {
  return and(
    eq(chatThreads.userId, userId),
    ne(chatThreads.status, ThreadStatus.DELETED),
    ne(chatThreads.rootFolderId, DefaultFolderId.INCOGNITO),
    eq(chatMessages.role, ChatMessageRole.TOOL),
    isNotNull(chatMessages.metadata),
    sql`(${chatMessages.metadata}->'toolCall'->'result') IS NOT NULL`,
    storedMediaCallCandidates([
      ...(!type || type === "images" ? [GEN_TOOLS.images] : []),
      ...(!type || type === "audio" ? [GEN_TOOLS.audio] : []),
      ...(!type || type === "video" ? VIDEO_TOOL_RESULT_NAMES : []),
    ]),
    // Direct calls and calls made through execute-tool alike.
    or(
      !type || type === "images"
        ? storedMediaResultFilter([GEN_TOOLS.images])
        : undefined,
      !type || type === "audio"
        ? storedMediaResultFilter([GEN_TOOLS.audio])
        : undefined,
      !type || type === "video" ? storedVideoResultFilter() : undefined,
    ),
  );
}

function studioVideoFilter(userId: string): SQL | undefined {
  return and(
    eq(studioGenerations.userId, userId),
    eq(studioGenerations.kind, "video"),
    eq(studioGenerations.status, "completed"),
    isNotNull(studioGenerations.url),
  );
}

async function loadUserGens(
  userId: string,
  type: GenType,
  id?: string,
): Promise<GenRow[]> {
  const chat = db
    .select({
      id: chatMessages.id,
      metadata: chatMessages.metadata,
      createdAt: chatMessages.createdAt,
      threadId: chatMessages.threadId,
      threadTitle: chatThreads.title,
    })
    .from(chatMessages)
    .innerJoin(chatThreads, eq(chatMessages.threadId, chatThreads.id))
    .where(
      and(
        chatGenFilter(userId, type),
        id ? eq(chatMessages.id, id) : undefined,
      ),
    )
    .orderBy(desc(chatMessages.createdAt))
    .limit(500);

  const studio =
    type === "video"
      ? db
          .select({
            id: studioGenerations.id,
            title: studioGenerations.title,
            url: studioGenerations.url,
            credits: studioGenerations.credits,
            createdAt: studioGenerations.createdAt,
          })
          .from(studioGenerations)
          .where(
            and(
              studioVideoFilter(userId),
              id ? eq(studioGenerations.id, id) : undefined,
            ),
          )
          .orderBy(desc(studioGenerations.createdAt))
          .limit(500)
      : [];
  const [rows, studioRows] = await Promise.all([chat, studio]);
  const chatGens = rows.flatMap((row): GenRow[] => {
    const storedCall = row.metadata?.toolCall;
    if (
      !storedCall ||
      storedCall.error ||
      storedCall.status === "failed" ||
      storedCall.status === "pending" ||
      isDeletedMediaResult(storedCall.result)
    ) {
      return [];
    }
    const call = normalizeStoredMediaCall(storedCall);
    const args = genToolArgs.safeParse(call.args);
    const prompt =
      args.data?.prompt?.trim() || (type === "video" ? row.threadTitle : null);
    const video = type === "video" ? readStoredChatMediaResult(call) : null;
    const legacy =
      type !== "video"
        ? legacyGenResult.safeParse(call.result).data
        : undefined;
    const mediaUrl =
      video?.url ?? legacy?.audioUrl ?? legacy?.imageUrl ?? legacy?.url;
    return prompt && mediaUrl
      ? [
          {
            id: row.id,
            toolName: GEN_TOOLS[type],
            prompt,
            mediaType: type,
            mediaUrl,
            creditCost: video?.creditCost ?? legacy?.creditCost,
            durationSeconds: video?.durationSeconds ?? legacy?.durationSeconds,
            threadId: row.threadId,
            threadTitle: row.threadTitle,
            generatedAt: row.createdAt,
          },
        ]
      : [];
  });
  const studioGens = studioRows.flatMap((row): GenRow[] =>
    row.url
      ? [
          {
            id: row.id,
            toolName: VIDEO_GEN_ALIAS,
            prompt: row.title,
            mediaType: "video",
            mediaUrl: row.url,
            creditCost: row.credits ?? undefined,
            generatedAt: row.createdAt,
          },
        ]
      : [],
  );
  return [...chatGens, ...studioGens]
    .toSorted((a, b) => b.generatedAt.getTime() - a.generatedAt.getTime())
    .slice(0, 500);
}

/**
 * The generation behind a /gens/<type>/<YYYY-MM>/<prompt-slug>-<id>.md path,
 * or null when the path is malformed or names nothing of this user's.
 */
async function findGen(userId: string, path: string): Promise<GenRow | null> {
  const segments = path.split("/").filter(Boolean);
  // gens / type / YYYY-MM / prompt-slug-messageId.md
  if (segments.length < 4) {
    return null;
  }

  const typeSegment = segments[1];
  const monthSegment = segments[2];
  const filenameSegment = segments[3];

  if (
    !typeSegment ||
    !isGenType(typeSegment) ||
    !monthSegment ||
    !filenameSegment
  ) {
    return null;
  }

  if (!/^\d{4}-\d{2}$/.test(monthSegment)) {
    return null;
  }

  // Extract message ID (UUID before optional .md extension)
  const filenameBase = filenameSegment.replace(/\.md$/i, "");
  const uuidMatch = filenameBase.match(
    /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i,
  );
  if (!uuidMatch) {
    return null;
  }
  const [gen] = await loadUserGens(userId, typeSegment, uuidMatch[1]);
  return gen ?? null;
}

/**
 * The stored file behind a /gens/ path, for tools that receive the virtual
 * path instead of the file (cortex-save-media). null = no such generation.
 */
export async function resolveGenMedia(
  userId: string,
  path: string,
): Promise<{ mediaUrl: string; prompt: string } | null> {
  const gen = await findGen(userId, path);
  return gen ? { mediaUrl: gen.mediaUrl, prompt: gen.prompt } : null;
}

/**
 * Read a generated media file rendered as markdown.
 * Path: /gens/<type>/<YYYY-MM>/<prompt-slug>-<messageId>.md
 */
export async function readGenPath(
  userId: string,
  path: string,
): Promise<VirtualReadResult | null> {
  const gen = await findGen(userId, path);
  if (!gen) {
    return null;
  }

  const mediaLabel =
    gen.mediaType === "images"
      ? "Image"
      : gen.mediaType === "audio"
        ? "Audio"
        : "Video";

  const frontmatterLines = [
    "---",
    `prompt: "${gen.prompt.replaceAll('"', '\\"')}"`,
    `mediaType: "${gen.mediaType}"`,
    `mediaUrl: "${gen.mediaUrl}"`,
    `tool: "${gen.toolName}"`,
    ...(gen.threadId ? [`threadId: "${gen.threadId}"`] : []),
    ...(gen.threadTitle
      ? [`threadTitle: "${gen.threadTitle.replaceAll('"', '\\"')}"`]
      : []),
    `generatedAt: "${gen.generatedAt.toISOString()}"`,
    ...(gen.creditCost !== undefined ? [`creditCost: ${gen.creditCost}`] : []),
    ...(gen.durationSeconds !== undefined
      ? [`durationSeconds: ${gen.durationSeconds}`]
      : []),
    "---",
  ];

  const lines = [
    frontmatterLines.join("\n"),
    "",
    `# ${gen.prompt.slice(0, 80)}`,
    "",
    `**${mediaLabel}:** [View](${gen.mediaUrl})`,
    "",
    `| Field | Value |`,
    `| --- | --- |`,
    `| Type | ${gen.mediaType} |`,
    `| Tool | \`${gen.toolName}\` |`,
    ...(gen.threadTitle ? [`| Thread | ${gen.threadTitle} |`] : []),
    `| Generated | ${gen.generatedAt.toISOString().slice(0, 10)} |`,
    ...(gen.creditCost !== undefined
      ? [`| Credits | ${gen.creditCost} |`]
      : []),
    ...(gen.durationSeconds !== undefined
      ? [`| Duration | ${gen.durationSeconds}s |`]
      : []),
  ];

  return {
    content: lines.join("\n"),
    nodeType: "file",
    updatedAt: gen.generatedAt.toISOString(),
  };
}

/**
 * List gens at a virtual path
 */
export async function listGenPath(
  userId: string,
  path: string,
): Promise<VirtualListEntry[]> {
  if (path === "/gens") {
    // Return type folders that have content
    return GEN_TYPE_FOLDERS.map((folder) => ({
      name: folder,
      path: `/gens/${folder}`,
      nodeType: "dir" as const,
      size: null,
      updatedAt: new Date().toISOString(),
    }));
  }

  const segments = path.split("/").filter(Boolean);

  // /gens/<type>
  if (segments.length === 2) {
    const typeSegment = segments[1];
    if (!typeSegment || !isGenType(typeSegment)) {
      return [];
    }

    const typeGens = await loadUserGens(userId, typeSegment);

    // Group by month
    const monthSet = new Set<string>();
    const monthUpdated = new Map<string, Date>();
    for (const g of typeGens) {
      const month = toMonthFolder(g.generatedAt);
      monthSet.add(month);
      const existing = monthUpdated.get(month);
      if (!existing || g.generatedAt > existing) {
        monthUpdated.set(month, g.generatedAt);
      }
    }

    return [...monthSet]
      .toSorted()
      .toReversed()
      .map((month) => ({
        name: month,
        path: `/gens/${typeSegment}/${month}`,
        nodeType: "dir" as const,
        size: null,
        updatedAt: (monthUpdated.get(month) ?? new Date()).toISOString(),
      }));
  }

  // /gens/<type>/<YYYY-MM>
  if (segments.length === 3) {
    const typeSegment = segments[1];
    const monthSegment = segments[2];
    if (
      !typeSegment ||
      !isGenType(typeSegment) ||
      !monthSegment ||
      !/^\d{4}-\d{2}$/.test(monthSegment)
    ) {
      return [];
    }

    const allGens = await loadUserGens(userId, typeSegment);
    const monthGens = allGens.filter(
      (g) => toMonthFolder(g.generatedAt) === monthSegment,
    );

    return monthGens.map((g) => {
      const slug = `${slugify(g.prompt)}-${g.id}`;
      return {
        name: `${slug}.md`,
        path: `/gens/${typeSegment}/${monthSegment}/${slug}.md`,
        nodeType: "file" as const,
        size: null,
        updatedAt: g.generatedAt.toISOString(),
      };
    });
  }

  return [];
}

export function generationCountExpression(userId: string): SQL {
  const chat = db
    .select({ total: count() })
    .from(chatMessages)
    .innerJoin(chatThreads, eq(chatMessages.threadId, chatThreads.id))
    .where(chatGenFilter(userId));
  const studio = db
    .select({ total: count() })
    .from(studioGenerations)
    .where(studioVideoFilter(userId));
  return sql`(${chat}) + (${studio})`;
}

/** Get the number of available media generations across chats and Studio. */
export async function getGenCounts(
  userId: string,
): Promise<{ total: number; byType: Record<string, number> }> {
  const { rows } = await db.execute<{ total: string | number }>(
    sql`SELECT ${generationCountExpression(userId)} AS total`,
  );
  return { total: Number(rows[0]?.total ?? 0), byType: {} };
}
