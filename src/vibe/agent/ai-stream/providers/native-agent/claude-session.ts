import "server-only";

import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

import {
  type CountryLanguage,
  defaultLocale,
} from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { z } from "zod";

import { scopedTranslation } from "../../stream/i18n";

export {
  buildClaudeCliArgs,
  buildClaudeProcessEnv,
  buildClaudeSandboxSettings,
  CLAUDE_SANDBOX_DENY_READ_PATHS,
  type ClaudeNativeLaunchSpec,
  type ClaudeSandboxSettings,
  prepareClaudeNativeLaunch,
} from "./options/claude";

export interface ClaudeHistoryEntry {
  role: "user" | "assistant";
  content: string;
}

const cursorSchema = z.object({
  type: z.enum(["user", "assistant"]),
  uuid: z.uuid(),
  sessionId: z.uuid(),
  isSidechain: z.boolean().optional(),
  isMeta: z.boolean().optional(),
});

/**
 * Resolve the canonical Claude Code session transcript path.
 * Strictly requires a UUID `sessionId` and verifies path containment inside the
 * project directory so a malformed session ID can never write outside `projects/<key>`.
 */
export function resolveClaudeTranscriptPath(
  workspace: string,
  sessionId: string,
): string | null {
  if (!z.uuid().safeParse(sessionId).success) {
    return null;
  }
  let canonicalWorkspace: string;
  try {
    canonicalWorkspace = realpathSync(workspace);
  } catch {
    return null;
  }
  const configDir =
    process.env["CLAUDE_CONFIG_DIR"] || join(homedir(), ".claude");
  const project = canonicalWorkspace.replace(/[^a-zA-Z0-9]/g, "-");
  // Claude truncates long project paths and appends its portable DJB2 hash.
  let hash = 5381;
  for (const char of project) {
    hash = (hash * 33) ^ char.charCodeAt(0);
  }
  const key =
    project.length <= 200
      ? project
      : `${project.slice(0, 200)}-${(hash >>> 0).toString(36)}`;
  const projectDir = resolve(configDir, "projects", key);
  const filePath = resolve(projectDir, `${sessionId}.jsonl`);
  return dirname(filePath) === projectDir ? filePath : null;
}

/** Read the persisted main-chain checkpoint. Session IDs are never used as paths. */
export function claudeTranscriptMatches(
  workspace: string,
  sessionId: string,
  cursor: string | null,
): boolean {
  if (!cursor) {
    return false;
  }
  const path = resolveClaudeTranscriptPath(workspace, sessionId);
  if (!path) {
    return false;
  }
  try {
    const lines = readFileSync(path, "utf8").trimEnd().split("\n");
    for (let index = lines.length - 1; index >= 0; index--) {
      const row = cursorSchema.safeParse(JSON.parse(lines[index] ?? "{}"));
      if (row.success && !row.data.isSidechain && !row.data.isMeta) {
        return row.data.sessionId === sessionId && row.data.uuid === cursor;
      }
    }
  } catch {
    // Removed or unreadable local sessions are seeded from the chat history.
  }
  return false;
}

function buildClaudeTranscriptJsonl(params: {
  workspace: string;
  sessionId: string;
  cursor: string | null;
  model: string;
  history: readonly ClaudeHistoryEntry[];
}): string {
  let parentUuid = params.cursor;
  const lines = params.history.map(({ role, content }) => {
    const uuid = crypto.randomUUID();
    const entry = {
      uuid,
      parentUuid,
      type: role,
      isSidechain: false,
      cwd: params.workspace,
      sessionId: params.sessionId,
      timestamp: new Date().toISOString(),
      message:
        role === "user"
          ? { role, content }
          : {
              id: `msg_${uuid.replaceAll("-", "")}`,
              type: "message",
              role,
              model: params.model,
              content: [{ type: "text", text: content }],
              stop_reason: "end_turn",
              stop_sequence: null,
              usage: {
                input_tokens: 0,
                output_tokens: 0,
                cache_creation_input_tokens: 0,
                cache_read_input_tokens: 0,
              },
            },
    };
    parentUuid = uuid;
    return JSON.stringify(entry);
  });
  return `${lines.join("\n")}\n`;
}

/**
 * Zero-throw `ResponseType` wrapper for seeding Claude's role-based local transcript.
 * Refuses invalid session IDs, non-existent workspaces and filesystem write errors.
 */
export function seedClaudeHistorySafe(params: {
  workspace: string;
  sessionId: string;
  cursor: string | null;
  model: string;
  history: readonly ClaudeHistoryEntry[];
  locale?: CountryLanguage | undefined;
}): ResponseType<{ path: string | null; written: number }> {
  const { t } = scopedTranslation.scopedT(params.locale ?? defaultLocale);
  if (params.history.length === 0) {
    return success({ path: null, written: 0 });
  }
  const path = resolveClaudeTranscriptPath(params.workspace, params.sessionId);
  if (!path) {
    return fail({
      message: t("route.errors.invalidRequestData", {
        issue:
          "Invalid Claude session ID or non-existent workspace directory for transcript seeding.",
      }),
      errorType: ErrorResponseTypes.BAD_REQUEST,
    });
  }
  const jsonl = buildClaudeTranscriptJsonl(params);
  try {
    if (params.cursor) {
      appendFileSync(path, jsonl, { mode: 0o600 });
    } else {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      writeFileSync(path, jsonl, { flag: "wx", mode: 0o600 });
    }
    return success({ path, written: params.history.length });
  } catch {
    return fail({
      message: t("route.errors.invalidRequestData", {
        issue: "Failed to write Claude local session transcript.",
      }),
      errorType: ErrorResponseTypes.INTERNAL_ERROR,
    });
  }
}

/**
 * Seed Claude's role-based local transcript before launching its CLI. Claude's
 * stream-json input starts an inference for each user envelope and cannot
 * import assistant turns there. A seeded transcript is resumed once, with
 * only the pending user input on stdin.
 */
export function appendClaudeHistory(params: {
  workspace: string;
  sessionId: string;
  cursor: string | null;
  model: string;
  history: readonly ClaudeHistoryEntry[];
}): void {
  if (params.history.length === 0) {
    return;
  }
  const path = resolveClaudeTranscriptPath(params.workspace, params.sessionId);
  if (!path) {
    return;
  }
  const jsonl = buildClaudeTranscriptJsonl(params);
  if (params.cursor) {
    appendFileSync(path, jsonl, { mode: 0o600 });
  } else {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(path, jsonl, { flag: "wx", mode: 0o600 });
  }
}
