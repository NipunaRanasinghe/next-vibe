import "server-only";

import { sql } from "drizzle-orm";
import type { ToolExecutionContext } from "next-vibe/core/execution-context";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
/**
 * Virtual Mount Resolver
 * Routes Cortex paths to the appropriate data source and renders as markdown
 */
import type { EndpointLogger } from "next-vibe/logger/types";

import type { SshWriteFailure } from "./ssh";

export interface VirtualReadResult {
  content: string;
  nodeType: "file" | "dir";
  updatedAt: string;
}

export interface VirtualListEntry {
  name: string;
  path: string;
  nodeType: "file" | "dir";
  size: number | null;
  updatedAt: string;
}

/** Context passed to mount write handlers - carries user identity + locale for native repos */
export interface MountWriteContext {
  userId: string;
  user: JwtPrivatePayloadType;
  locale: CountryLanguage;
  logger: EndpointLogger;
  /** Fixture chain of the triggering execution — binds embedding-sync calls
   *  so they record/replay. Required explicit (undefined outside tests). */
  toolExecutionContext: ToolExecutionContext;
}

export interface VirtualWriteResult {
  path: string;
  created: boolean;
}

export type VirtualSshWriteFailure = SshWriteFailure | "admin-required";

/** A /skills file write names no skill of the caller's. */
export type VirtualSkillWriteFailure = "skill-not-found";

export interface VirtualDeleteResult {
  path: string;
  deleted: boolean;
}

export interface VirtualMoveResult {
  from: string;
  to: string;
}

/**
 * Resolve a virtual path read to markdown content
 */
export async function resolveVirtualRead(
  userId: string,
  path: string,
  mountPrefix: string,
  isAdmin: boolean,
  locale: CountryLanguage,
): Promise<VirtualReadResult | null> {
  switch (mountPrefix) {
    case "/threads": {
      const { readThreadPath } = await import("./threads");
      return readThreadPath(userId, path);
    }
    case "/skills": {
      const { readSkillPath } = await import("./skills");
      return readSkillPath(userId, path, locale);
    }
    case "/favorites": {
      const { readFavoritePath } = await import("./favorites");
      return readFavoritePath(userId, path);
    }
    case "/tasks": {
      const { readTaskPath } = await import("./tasks");
      return readTaskPath(userId, path);
    }
    case "/uploads": {
      const { readUploadPath } = await import("./uploads");
      return readUploadPath(userId, path);
    }
    case "/searches": {
      const { readSearchPath } = await import("./searches");
      return readSearchPath(userId, path);
    }
    case "/gens": {
      const { readGenPath } = await import("./gens");
      return readGenPath(userId, path);
    }
    case "/ssh": {
      const { readSshPath } = await import("./ssh");
      return readSshPath(userId, path, isAdmin);
    }
    default:
      return null;
  }
}

/**
 * Resolve a virtual path listing
 */
export async function resolveVirtualList(
  userId: string,
  path: string,
  mountPrefix: string,
  isAdmin: boolean,
): Promise<VirtualListEntry[]> {
  switch (mountPrefix) {
    case "/threads": {
      const { listThreadPath } = await import("./threads");
      return listThreadPath(userId, path);
    }
    case "/skills": {
      const { listSkillPath } = await import("./skills");
      return listSkillPath(userId, path);
    }
    case "/favorites": {
      const { listFavoritePath } = await import("./favorites");
      return listFavoritePath(userId, path);
    }
    case "/tasks": {
      const { listTaskPath } = await import("./tasks");
      return listTaskPath(userId, path);
    }
    case "/uploads": {
      const { listUploadPath } = await import("./uploads");
      return listUploadPath(userId, path);
    }
    case "/searches": {
      const { listSearchPath } = await import("./searches");
      return listSearchPath(userId, path);
    }
    case "/gens": {
      const { listGenPath } = await import("./gens");
      return listGenPath(userId, path);
    }
    case "/ssh": {
      const { listSshPath } = await import("./ssh");
      return listSshPath(userId, path, isAdmin);
    }
    default:
      return [];
  }
}

type TrackMountCount = <T>(stage: string, query: Promise<T>) => Promise<T>;

/** A prompt uses both counts together, so they share one pool checkout. */
async function getPromptActivityCounts(
  userId: string,
): Promise<{ searches: number; gens: number }> {
  const [{ db }, { searchCountExpression }, { generationCountExpression }] =
    await Promise.all([
      import("next-vibe/database"),
      import("./searches"),
      import("./gens"),
    ]);
  const { rows } = await db.execute<{
    searches: string | number;
    gens: string | number;
  }>(sql`
    SELECT ${searchCountExpression(userId)} AS searches,
      ${generationCountExpression(userId)} AS gens
  `);
  return {
    searches: Number(rows[0]?.searches ?? 0),
    gens: Number(rows[0]?.gens ?? 0),
  };
}

async function getWorkspaceMountCounts(
  userId: string,
  trackCount: TrackMountCount,
): Promise<{
  documents: number;
  uploads: number;
  searches: number;
  gens: number;
}> {
  const [documents, uploads, activity] = await Promise.all([
    trackCount(
      "document-count",
      import("./documents").then((m) => m.countDocuments(userId)),
    ),
    trackCount(
      "upload-count",
      import("./uploads").then((m) => m.getUploadCounts(userId)),
    ),
    trackCount("search-and-generation-count", getPromptActivityCounts(userId)),
  ]);
  return {
    documents,
    uploads: uploads.total,
    ...activity,
  };
}

/** Count only the mounts the prompt renders. Other prompt reads load their own summaries. */
export async function getCortexPromptMountCounts(
  userId: string,
  trackCount: TrackMountCount,
): Promise<{
  threads: { total: number; byRoot: Record<string, number> };
  documents: number;
  uploads: number;
  searches: number;
  gens: number;
}> {
  const [threads, workspace] = await Promise.all([
    trackCount(
      "thread-count",
      import("./threads").then((m) => m.getThreadCounts(userId)),
    ),
    getWorkspaceMountCounts(userId, trackCount),
  ]);
  return { threads, ...workspace };
}

/** Get counts for all virtual mounts in the tree. */
export async function getVirtualMountCounts(
  userId: string,
  isAdmin: boolean,
  trackQuery?: TrackMountCount,
): Promise<{
  threads: { total: number; byRoot: Record<string, number> };
  memories: number;
  skills: number;
  favorites: number;
  tasks: number;
  documents: number;
  uploads: number;
  searches: number;
  gens: number;
  ssh: number;
}> {
  const trackCount: TrackMountCount = (stage, query) =>
    trackQuery?.(stage, query) ?? query;
  const [threadCounts, skillCount, favoriteCount, taskCount] =
    await Promise.all([
      trackCount(
        "thread-count",
        import("./threads").then((m) => m.getThreadCounts(userId)),
      ),
      trackCount(
        "skill-count",
        import("./skills").then((m) => m.getSkillCount(userId)),
      ),
      trackCount(
        "favorite-count",
        import("./favorites").then((m) => m.getFavoriteCount(userId)),
      ),
      trackCount(
        "task-count",
        import("./tasks").then((m) => m.getTaskCount(userId)),
      ),
    ]);

  const [workspace, memoryCount, sshCount] = await Promise.all([
    getWorkspaceMountCounts(userId, trackCount),
    trackCount(
      "memory-count",
      import("./memories-count").then((m) => m.countMemories(userId)),
    ),
    trackCount(
      "ssh-count",
      import("./ssh").then((m) => m.getSshCount(userId, isAdmin)),
    ),
  ]);

  return {
    threads: threadCounts,
    memories: memoryCount,
    skills: skillCount,
    favorites: favoriteCount,
    tasks: taskCount,
    ...workspace,
    ssh: sshCount,
  };
}

/** Machine mounts (/ssh) are admin-only — see readSshPath */
function isSshAllowed(user: JwtPrivatePayloadType): boolean {
  return user.roles.includes(UserPermissionRole.ADMIN);
}

/**
 * Resolve a virtual path write - delegates to mount-specific handler
 */
export async function resolveVirtualWrite(
  ctx: MountWriteContext,
  path: string,
  content: string,
  mountPrefix: string,
  onSshFailure?: (failure: VirtualSshWriteFailure) => void,
  onSkillFailure?: (failure: VirtualSkillWriteFailure) => void,
): Promise<VirtualWriteResult | null> {
  switch (mountPrefix) {
    case "/skills": {
      const { writeSkillPath } = await import("./skills");
      const result = await writeSkillPath(ctx, path, content);
      if (result && "failure" in result) {
        onSkillFailure?.(result.failure);
        return null;
      }
      return result;
    }
    case "/ssh": {
      const { writeSshPath } = await import("./ssh");
      if (!isSshAllowed(ctx.user)) {
        onSshFailure?.("admin-required");
        return null;
      }
      const result = await writeSshPath(ctx.userId, path, content);
      if ("failure" in result) {
        onSshFailure?.(result.failure);
        return null;
      }
      return result;
    }
    default:
      return null;
  }
}

/**
 * Resolve a virtual path delete - delegates to mount-specific handler
 */
export async function resolveVirtualDelete(
  ctx: MountWriteContext,
  path: string,
  mountPrefix: string,
): Promise<VirtualDeleteResult | null> {
  switch (mountPrefix) {
    case "/skills": {
      const { deleteSkillPath } = await import("./skills");
      return deleteSkillPath(ctx, path);
    }
    case "/ssh": {
      const { deleteSshPath } = await import("./ssh");
      if (!isSshAllowed(ctx.user)) {
        return null;
      }
      return deleteSshPath(ctx.userId, path);
    }
    default:
      return null;
  }
}

/**
 * Resolve a virtual path move - delegates to mount-specific handler
 */
export async function resolveVirtualMove(
  ctx: MountWriteContext,
  fromPath: string,
  toPath: string,
  mountPrefix: string,
): Promise<VirtualMoveResult | null> {
  switch (mountPrefix) {
    case "/skills": {
      const { moveSkillPath } = await import("./skills");
      return moveSkillPath(ctx, fromPath, toPath);
    }
    case "/ssh": {
      const { moveSshPath } = await import("./ssh");
      if (!isSshAllowed(ctx.user)) {
        return null;
      }
      return moveSshPath(ctx.userId, fromPath, toPath);
    }
    default:
      return null;
  }
}
