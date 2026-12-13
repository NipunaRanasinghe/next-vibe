/**
 * Folders and repository opt-in validation for native agent runs.
 *
 * - `<root>/threads/<threadId>/`: the thread's private scratch working directory
 *   (safe default). Persists across turns so the agent finds its own files again.
 * - `<root>/runs/<runId>/`: per-run files (system prompt, sandbox settings, MCP
 *   config, gateway socket), removed after the turn.
 * - Repository mode (`workspace: "repo"` / explicit `cwd` / `NATIVE_AGENT_REPO_SCOPES`):
 *   admin-only, local-only opt-in validated against canonical paths, credential
 *   directory denylists and allowed local repository roots.
 */

import "server-only";

import {
  existsSync,
  mkdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  parse,
  relative,
  resolve,
} from "node:path";

import {
  UserPermissionRole,
  type UserRoleValue,
} from "next-vibe/identity/roles/enum";

import { nativeCwdSchema, type NativeWorkspaceMode } from "./options/schema";
import type { SeedAttachment } from "./seed-transcript";

export interface NativeRunDirs {
  workspace: string;
  runDir: string;
  scratch: string;
}

export interface NativeWorkspaceAuthUser {
  readonly isPublic: boolean;
  readonly roles: readonly UserRoleValue[];
}

export interface NativeWorkspaceAuthContext {
  user: NativeWorkspaceAuthUser | null | undefined;
  isIncognito: boolean;
  relayReceiver: boolean;
}

export type NativeWorkspaceValidationErrorCode =
  | "admin_required"
  | "local_only"
  | "invalid_workspace"
  | "workspace_forbidden";

export type NativeWorkspaceValidationResult =
  | {
      ok: true;
      workspaceMode: NativeWorkspaceMode;
      repository: string | undefined;
    }
  | {
      ok: false;
      code: NativeWorkspaceValidationErrorCode;
      reason: string;
    };

const SENSITIVE_SYSTEM_DIRS = [
  "/etc",
  "/proc",
  "/sys",
  "/dev",
  "/root",
  "/boot",
  "/run",
  "/var/run",
  "/private/etc",
  "/private/var/run",
] as const;

const SENSITIVE_HOME_ENTRIES = [
  ".ssh",
  ".aws",
  ".gnupg",
  ".kube",
  ".docker",
  ".claude",
  ".codex",
  ".gemini",
  ".config",
  ".netrc",
  ".npmrc",
  ".pypirc",
  ".git-credentials",
] as const;

/** `~` expanded, default `~/.cache/vibe-native-agent`. */
export function nativeWorkspaceRoot(configured: string | undefined): string {
  const raw = configured?.trim() || join("~", ".cache", "vibe-native-agent");
  return resolve(
    raw === "~" || raw.startsWith("~/") ? join(homedir(), raw.slice(1)) : raw,
  );
}

/** Ids become folder names: keep them to one safe path segment. */
function segment(id: string): string {
  return id.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80) || "_";
}

function safeRealpath(target: string): string | undefined {
  try {
    return realpathSync(target);
  } catch {
    return undefined;
  }
}

function safeIsDirectory(target: string): boolean {
  try {
    return statSync(target).isDirectory();
  } catch {
    return false;
  }
}

/** Canonical containment check without prefix-collision bugs (`/repo` vs `/repo-2`). */
export function isPathWithinRoot(candidate: string, root: string): boolean {
  const rel = relative(root, candidate);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/** Reject filesystem root, user home root, system paths and host credential directories. */
export function isSensitiveHostPath(canonicalPath: string): boolean {
  if (parse(canonicalPath).root === canonicalPath) {
    return true;
  }
  const home = safeRealpath(homedir()) ?? resolve(homedir());
  if (canonicalPath === home) {
    return true;
  }
  for (const entry of SENSITIVE_HOME_ENTRIES) {
    const rawTarget = resolve(home, entry);
    if (isPathWithinRoot(canonicalPath, rawTarget)) {
      return true;
    }
    const realTarget = safeRealpath(rawTarget);
    if (realTarget && isPathWithinRoot(canonicalPath, realTarget)) {
      return true;
    }
  }
  for (const sysDir of SENSITIVE_SYSTEM_DIRS) {
    const resolvedSys = resolve(sysDir);
    if (isPathWithinRoot(canonicalPath, resolvedSys)) {
      return true;
    }
    const realSys = safeRealpath(resolvedSys);
    if (realSys && isPathWithinRoot(canonicalPath, realSys)) {
      return true;
    }
  }
  return false;
}

/** Walk upward to confirm a local Git repository boundary (`.git` dir or worktree file). */
export function hasGitAncestor(
  canonicalDir: string,
  stopAtRoot?: string,
): boolean {
  let current = canonicalDir;
  while (true) {
    if (existsSync(join(current, ".git"))) {
      return true;
    }
    if (stopAtRoot && current === stopAtRoot) {
      return false;
    }
    const parent = dirname(current);
    if (parent === current) {
      return false;
    }
    current = parent;
  }
}

function matchesRepoScope(
  scopes: string | undefined,
  threadId: string | undefined,
  skillId: string | undefined,
): boolean {
  if (!scopes) {
    return false;
  }
  const allowed = new Set(
    scopes
      .split(",")
      .map((scope) => scope.trim())
      .filter(Boolean),
  );
  return (
    (threadId !== undefined && allowed.has(`thread:${threadId}`)) ||
    (skillId !== undefined && allowed.has(`skill:${skillId}`))
  );
}

function checkLocalAdminAuth(
  auth: NativeWorkspaceAuthContext,
):
  | { ok: true }
  | { ok: false; code: "admin_required" | "local_only"; reason: string } {
  if (
    !auth.user ||
    auth.user.isPublic ||
    !auth.user.roles.includes(UserPermissionRole.ADMIN)
  ) {
    return {
      ok: false,
      code: "admin_required",
      reason: "Native agent runs require an authenticated local admin user.",
    };
  }
  if (auth.isIncognito || auth.relayReceiver) {
    return {
      ok: false,
      code: "local_only",
      reason:
        "Native agent runs are local-only and are forbidden in incognito or over a remote relay.",
    };
  }
  return { ok: true };
}

export function createRunDirs(
  root: string,
  threadId: string | undefined,
  runId: string,
  repository?: string,
): NativeRunDirs {
  const scratch = join(
    root,
    "threads",
    threadId ? segment(threadId) : `run-${segment(runId)}`,
  );
  const runDir = join(root, "runs", segment(runId));
  mkdirSync(scratch, { recursive: true, mode: 0o700 });
  mkdirSync(runDir, { recursive: true, mode: 0o700 });
  return { workspace: repository ?? scratch, scratch, runDir };
}

/**
 * Host configuration opts exact stored thread or skill IDs into the instance repository.
 * When `auth` is provided, also enforces local-admin authorization.
 */
export function resolveNativeRepository(params: {
  scopes: string | undefined;
  threadId: string;
  skillId: string;
  auth?: NativeWorkspaceAuthContext;
}): string | undefined {
  if (params.auth && !checkLocalAdminAuth(params.auth).ok) {
    return undefined;
  }
  if (!matchesRepoScope(params.scopes, params.threadId, params.skillId)) {
    return undefined;
  }
  const cwd = safeRealpath(process.cwd());
  return cwd && existsSync(join(cwd, ".git")) ? cwd : undefined;
}

/**
 * Validate and resolve the effective workspace mode and canonical repository path
 * at actual run setup. Safe default is always private thread scratch (`repository: undefined`).
 */
export function resolveValidatedNativeRepository(params: {
  auth: NativeWorkspaceAuthContext;
  workspace?: NativeWorkspaceMode | undefined;
  cwd?: string | undefined;
  scopes?: string | undefined;
  threadId?: string | undefined;
  skillId?: string | undefined;
  workspaceRoot: string;
  instanceRepoRoot?: string | undefined;
  allowedRepoRoots?: readonly string[] | undefined;
  requireGitRepo?: boolean | undefined;
}): NativeWorkspaceValidationResult {
  const authCheck = checkLocalAdminAuth(params.auth);
  if (!authCheck.ok) {
    return authCheck;
  }

  if (params.workspace === "scratch" && params.cwd !== undefined) {
    return {
      ok: false,
      code: "invalid_workspace",
      reason:
        "Cannot specify cwd when workspace mode is explicitly set to scratch.",
    };
  }

  if (params.workspace === "scratch") {
    return { ok: true, workspaceMode: "scratch", repository: undefined };
  }

  const scopeOptIn = matchesRepoScope(
    params.scopes,
    params.threadId,
    params.skillId,
  );
  const repoRequested =
    params.workspace === "repo" || params.cwd !== undefined || scopeOptIn;
  if (!repoRequested) {
    return { ok: true, workspaceMode: "scratch", repository: undefined };
  }

  const rawInstanceRepo = params.instanceRepoRoot ?? process.cwd();
  const canonicalInstanceRepo = safeRealpath(rawInstanceRepo);

  let candidate: string;
  if (params.cwd !== undefined) {
    const parsedCwd = nativeCwdSchema.safeParse(params.cwd);
    if (!parsedCwd.success) {
      return {
        ok: false,
        code: "invalid_workspace",
        reason:
          parsedCwd.error.issues[0]?.message ??
          "Invalid repository working directory.",
      };
    }
    if (!isAbsolute(parsedCwd.data)) {
      return {
        ok: false,
        code: "invalid_workspace",
        reason: "Explicit repository cwd must be an absolute local path.",
      };
    }
    candidate = parsedCwd.data;
  } else {
    if (!canonicalInstanceRepo) {
      return {
        ok: false,
        code: "invalid_workspace",
        reason: "Instance repository path does not exist.",
      };
    }
    candidate = canonicalInstanceRepo;
  }

  const canonical = safeRealpath(candidate);
  if (!canonical || !safeIsDirectory(canonical)) {
    return {
      ok: false,
      code: "invalid_workspace",
      reason:
        "Repository working directory does not exist or is not a directory.",
    };
  }

  if (isSensitiveHostPath(canonical)) {
    return {
      ok: false,
      code: "workspace_forbidden",
      reason:
        "Repository working directory points to a forbidden host system or credential directory.",
    };
  }

  const canonicalWorkspaceRoot =
    safeRealpath(params.workspaceRoot) ?? resolve(params.workspaceRoot);
  if (isPathWithinRoot(canonical, canonicalWorkspaceRoot)) {
    return {
      ok: false,
      code: "workspace_forbidden",
      reason:
        "Repository working directory cannot be inside the internal native workspace root.",
    };
  }

  const canonicalAllowedRoots: string[] = [];
  if (params.allowedRepoRoots !== undefined) {
    for (const root of params.allowedRepoRoots) {
      const resolvedRoot = safeRealpath(root);
      if (resolvedRoot && safeIsDirectory(resolvedRoot)) {
        canonicalAllowedRoots.push(resolvedRoot);
      }
    }
  } else if (
    canonicalInstanceRepo &&
    safeIsDirectory(canonicalInstanceRepo) &&
    hasGitAncestor(canonicalInstanceRepo)
  ) {
    canonicalAllowedRoots.push(canonicalInstanceRepo);
  }

  const matchingRoot = canonicalAllowedRoots.find((root) =>
    isPathWithinRoot(canonical, root),
  );
  if (!matchingRoot) {
    return {
      ok: false,
      code: "workspace_forbidden",
      reason:
        "Repository working directory is outside the allowed local repository roots.",
    };
  }

  if (
    params.requireGitRepo !== false &&
    !hasGitAncestor(canonical, matchingRoot)
  ) {
    return {
      ok: false,
      code: "invalid_workspace",
      reason:
        "Repository working directory must be inside a local Git repository.",
    };
  }

  return { ok: true, workspaceMode: "repo", repository: canonical };
}

export function writeRunFile(
  runDir: string,
  name: string,
  content: string | Uint8Array,
): string {
  const path = join(runDir, basename(name));
  writeFileSync(path, content, { mode: 0o600 });
  return path;
}

/** Saves an attachment under `<workspace>/attachments/` and returns its path. */
export function saveAttachment(
  workspace: string,
  runId: string,
  index: number,
  attachment: SeedAttachment,
): string {
  const dir = join(workspace, "attachments", segment(runId));
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, `${index}-${segment(basename(attachment.name))}`);
  writeFileSync(path, attachment.bytes, { mode: 0o600 });
  return path;
}

export function removeRunDir(runDir: string): void {
  rmSync(runDir, { recursive: true, force: true });
}
