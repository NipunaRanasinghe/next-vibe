import "server-only";

/**
 * Searches Virtual Mount
 * Exposes past web search results as markdown files at /searches/<YYYY-MM>/<query-slug>-<messageId>.md
 * Reconstructed from chatMessages where metadata.toolCall.toolName = "web-search"
 */
import { and, desc, eq, isNotNull, or, type SQL, sql } from "drizzle-orm";
import { db } from "next-vibe/database";
import { z } from "zod";

import { chatMessages, chatThreads } from "../../chat/db";
import { ChatMessageRole } from "../../chat/enum";
import type { VirtualListEntry, VirtualReadResult } from "./resolver";

interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  age?: string;
  source?: string;
}

const searchToolCallMetaSchema = z.object({
  toolCall: z
    .object({
      toolName: z.string(),
      args: z.object({ query: z.string().optional() }).optional(),
      result: z
        .object({
          usedProvider: z.string().optional(),
          output: z.string().optional(),
          results: z
            .array(
              z.object({
                title: z.string(),
                url: z.string(),
                snippet: z.string(),
                age: z.string().optional(),
                source: z.string().optional(),
              }),
            )
            .optional(),
        })
        .optional(),
    })
    .optional(),
});

interface SearchRow {
  messageId: string;
  query: string;
  provider: string;
  output: string | undefined;
  results: SearchResult[];
  threadId: string;
  threadTitle: string;
  searchedAt: Date;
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
      .slice(0, 60) || "search"
  );
}

/**
 * Format a date as YYYY-MM for month folder organization
 */
function toMonthFolder(date: Date): string {
  return date.toISOString().slice(0, 7);
}

/**
 * Search tool names - covers all variants used across providers and API versions
 */
const SEARCH_TOOL_NAMES = [
  "web-search",
  "brave-search",
  "kagi-search",
  "mojeek-search",
  "yep-search",
  "agent_brave-search_GET",
  "v1_core_agent_brave-search_GET",
] as const;

/**
 * Load all web search tool calls for a user
 */
async function loadUserSearches(userId: string): Promise<SearchRow[]> {
  const rows = await db
    .select({
      messageId: chatMessages.id,
      metadata: chatMessages.metadata,
      createdAt: chatMessages.createdAt,
      threadId: chatMessages.threadId,
      threadTitle: chatThreads.title,
    })
    .from(chatMessages)
    .innerJoin(chatThreads, eq(chatMessages.threadId, chatThreads.id))
    .where(
      and(
        eq(chatThreads.userId, userId),
        eq(chatMessages.role, ChatMessageRole.TOOL),
        isNotNull(chatMessages.metadata),
        or(
          ...SEARCH_TOOL_NAMES.map(
            (name) =>
              sql`TRIM(${chatMessages.metadata}->'toolCall'->>'toolName') = ${name}`,
          ),
        ),
        sql`(${chatMessages.metadata}->'toolCall'->'result') IS NOT NULL`,
      ),
    )
    .orderBy(desc(chatMessages.createdAt))
    .limit(500);

  const searches: SearchRow[] = [];

  for (const row of rows) {
    const parsedMeta = searchToolCallMetaSchema.safeParse(row.metadata);
    const meta = parsedMeta.success ? parsedMeta.data : null;

    if (!meta?.toolCall) {
      continue;
    }
    const { args, result } = meta.toolCall;
    const query = args?.query;
    if (!query || !result) {
      continue;
    }

    searches.push({
      messageId: row.messageId,
      query,
      provider: result.usedProvider ?? "unknown",
      output: result.output,
      results: result.results ?? [],
      threadId: row.threadId,
      threadTitle: row.threadTitle ?? "Untitled",
      searchedAt: row.createdAt,
    });
  }

  return searches;
}

/**
 * Read a search result file rendered as markdown.
 * Path: /searches/<YYYY-MM>/<query-slug>-<messageId>.md
 */
export async function readSearchPath(
  userId: string,
  path: string,
): Promise<VirtualReadResult | null> {
  const segments = path.split("/").filter(Boolean);
  // searches / YYYY-MM / query-slug-messageId.md
  if (segments.length < 3) {
    return null;
  }

  const monthSegment = segments[1];
  const filenameSegment = segments[2];
  if (!monthSegment || !filenameSegment) {
    return null;
  }

  // Validate month format YYYY-MM
  if (!/^\d{4}-\d{2}$/.test(monthSegment)) {
    return null;
  }

  // Extract message ID from filename (UUID before optional .md extension)
  const filenameBase = filenameSegment.replace(/\.md$/i, "");
  const uuidMatch = filenameBase.match(
    /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i,
  );
  if (!uuidMatch) {
    return null;
  }
  const messageId = uuidMatch[1];

  const allSearches = await loadUserSearches(userId);
  const search = allSearches.find((s) => s.messageId === messageId);
  if (!search) {
    return null;
  }

  const { truncateContent } = await import("../_shared/text-utils");

  const frontmatterLines = [
    "---",
    `query: "${search.query.replaceAll('"', '\\"')}"`,
    `provider: "${search.provider}"`,
    `threadId: "${search.threadId}"`,
    `threadTitle: "${search.threadTitle.replaceAll('"', '\\"')}"`,
    `searchedAt: "${search.searchedAt.toISOString()}"`,
    `resultCount: ${search.results.length}`,
    "---",
  ];

  const contentLines: string[] = [
    frontmatterLines.join("\n"),
    "",
    `# ${search.query}`,
    "",
  ];

  if (search.output) {
    contentLines.push("## AI Answer", "", search.output, "");
  }

  if (search.results.length > 0) {
    contentLines.push("## Results", "");
    for (let i = 0; i < search.results.length; i++) {
      const result = search.results[i];
      if (!result) {
        continue;
      }
      const snippet = truncateContent(result.snippet, 200);
      const meta = [result.source, result.age].filter(Boolean).join(" · ");
      contentLines.push(
        `${i + 1}. **[${result.title}](${result.url})**${meta ? ` - ${meta}` : ""}`,
        `   ${snippet}`,
        "",
      );
    }
  }

  return {
    content: contentLines.join("\n"),
    nodeType: "file",
    updatedAt: search.searchedAt.toISOString(),
  };
}

/**
 * List searches at a virtual path
 */
export async function listSearchPath(
  userId: string,
  path: string,
): Promise<VirtualListEntry[]> {
  if (path === "/searches") {
    // Return month folders that have searches
    const allSearches = await loadUserSearches(userId);

    const monthSet = new Set<string>();
    const monthUpdated = new Map<string, Date>();
    for (const s of allSearches) {
      const month = toMonthFolder(s.searchedAt);
      monthSet.add(month);
      const existing = monthUpdated.get(month);
      if (!existing || s.searchedAt > existing) {
        monthUpdated.set(month, s.searchedAt);
      }
    }

    return [...monthSet]
      .toSorted()
      .toReversed()
      .map((month) => ({
        name: month,
        path: `/searches/${month}`,
        nodeType: "dir" as const,
        size: null,
        updatedAt: (monthUpdated.get(month) ?? new Date()).toISOString(),
      }));
  }

  const segments = path.split("/").filter(Boolean);

  // /searches/<YYYY-MM>
  if (segments.length === 2) {
    const monthSegment = segments[1];
    if (!monthSegment || !/^\d{4}-\d{2}$/.test(monthSegment)) {
      return [];
    }

    const allSearches = await loadUserSearches(userId);
    const monthSearches = allSearches.filter(
      (s) => toMonthFolder(s.searchedAt) === monthSegment,
    );

    return monthSearches.map((s) => {
      const slug = `${slugify(s.query)}-${s.messageId}`;
      return {
        name: `${slug}.md`,
        path: `/searches/${monthSegment}/${slug}.md`,
        nodeType: "file" as const,
        size: null,
        updatedAt: s.searchedAt.toISOString(),
      };
    });
  }

  return [];
}

export function searchCountExpression(userId: string): SQL {
  const query = db
    .select({ total: sql<string | number>`COUNT(*)` })
    .from(chatMessages)
    .innerJoin(chatThreads, eq(chatMessages.threadId, chatThreads.id))
    .where(
      and(
        eq(chatThreads.userId, userId),
        eq(chatMessages.role, ChatMessageRole.TOOL),
        isNotNull(chatMessages.metadata),
        or(
          ...SEARCH_TOOL_NAMES.map(
            (name) =>
              sql`TRIM(${chatMessages.metadata}->'toolCall'->>'toolName') = ${name}`,
          ),
        ),
        sql`(${chatMessages.metadata}->'toolCall'->'result') IS NOT NULL`,
      ),
    );
  return sql`(${query})`;
}

/** Get the number of completed search results in the user's threads. */
export async function getSearchCounts(
  userId: string,
): Promise<{ total: number; byMonth: Record<string, number> }> {
  const { rows } = await db.execute<{ total: string | number }>(
    sql`SELECT ${searchCountExpression(userId)} AS total`,
  );
  return { total: Number(rows[0]?.total ?? 0), byMonth: {} };
}
