/**
 * Portable per-run / per-thread options schema for native CLI agents.
 *
 * Kept free of `server-only` and `node:*` imports so endpoint definitions
 * (`ai-stream/run`, `ai-stream/stream`), UI controls and server enforcement
 * share one exact contract.
 */

import { z } from "zod";

export const NATIVE_OPTION_CLIS = [
  "claude",
  "codex",
  "agy",
  "open-code",
] as const;
export type NativeOptionCli = (typeof NATIVE_OPTION_CLIS)[number];
export const nativeOptionCliSchema = z.enum(NATIVE_OPTION_CLIS);

export const NATIVE_WORKSPACE_MODES = ["scratch", "repo"] as const;
export type NativeWorkspaceMode = (typeof NATIVE_WORKSPACE_MODES)[number];
export const nativeWorkspaceModeSchema = z.enum(NATIVE_WORKSPACE_MODES);

/** Wire-compatible with `coding-agent/enum.ts` Sandbox values. */
export const NATIVE_SANDBOX_MODES = [
  "read-only",
  "workspace-write",
  "danger-full-access",
] as const;
export type NativeSandboxMode = (typeof NATIVE_SANDBOX_MODES)[number];
export const nativeSandboxModeSchema = z.enum(NATIVE_SANDBOX_MODES);

export const NATIVE_NETWORK_MODES = ["off", "on"] as const;
export type NativeNetworkMode = (typeof NATIVE_NETWORK_MODES)[number];
export const nativeNetworkModeSchema = z.enum(NATIVE_NETWORK_MODES);

export const NATIVE_REASONING_EFFORTS = [
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
] as const;
export type NativeReasoningEffort = (typeof NATIVE_REASONING_EFFORTS)[number];
export const nativeReasoningEffortSchema = z.enum(NATIVE_REASONING_EFFORTS);

export const DEFAULT_NATIVE_WORKSPACE_MODE: NativeWorkspaceMode = "scratch";
export const DEFAULT_NATIVE_SANDBOX_MODE: NativeSandboxMode = "workspace-write";

const URL_SCHEME_PATTERN = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//;
const SCP_REMOTE_PATTERN = /^[^/\s\\]+@[^/\s\\]+:/;

function hasControlChar(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/** Local directory path only; rejects remote URLs, SCP specs, UNC shares and control bytes. */
export const nativeCwdSchema = z
  .string()
  .trim()
  .min(1)
  .max(4096)
  .refine((value) => !hasControlChar(value), {
    message: "Working directory must not contain control characters.",
  })
  .refine(
    (value) =>
      !URL_SCHEME_PATTERN.test(value) &&
      !SCP_REMOTE_PATTERN.test(value) &&
      !value.startsWith("\\\\"),
    {
      message: "Remote repository URLs and network paths are not allowed.",
    },
  );

/**
 * CLI model override token (e.g. `claude-sonnet-5-5`, `gpt-6.2-sol`,
 * `gemini-4-neon-high`, or `provider/model` for OpenCode).
 * Per-CLI syntax is validated further in `capabilities.ts`.
 */
export const nativeModelOverrideSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .refine(
    (value) =>
      /^[a-zA-Z0-9][a-zA-Z0-9._/:@-]{0,127}$/.test(value) &&
      !value.includes(".."),
    {
      message: "Model override contains unsupported characters.",
    },
  );

/** Portable per-run / per-thread options payload for native CLI execution. */
export const nativeRunOptionsSchema = z
  .object({
    workspace: nativeWorkspaceModeSchema.optional(),
    cwd: nativeCwdSchema.optional(),
    sandbox: nativeSandboxModeSchema.optional(),
    network: nativeNetworkModeSchema.optional(),
    effort: nativeReasoningEffortSchema.optional(),
    modelOverride: nativeModelOverrideSchema.optional(),
  })
  .strict();

export type NativeRunOptions = z.infer<typeof nativeRunOptionsSchema>;

/**
 * Merge thread-level native defaults with per-run overrides.
 * Explicit run values win; switching `workspace` back to `"scratch"` without an
 * explicit run `cwd` clears any inherited thread `cwd`.
 */
export function mergeNativeRunOptions(
  threadDefaults: NativeRunOptions | undefined,
  runOverrides: NativeRunOptions | undefined,
): NativeRunOptions {
  if (!threadDefaults && !runOverrides) {
    return {};
  }
  const mergedWorkspace = runOverrides?.workspace ?? threadDefaults?.workspace;
  const clearInheritedCwd =
    runOverrides?.workspace === "scratch" && runOverrides.cwd === undefined;
  const mergedCwd = clearInheritedCwd
    ? undefined
    : (runOverrides?.cwd ?? threadDefaults?.cwd);
  const mergedSandbox = runOverrides?.sandbox ?? threadDefaults?.sandbox;
  const mergedNetwork = runOverrides?.network ?? threadDefaults?.network;
  const mergedEffort = runOverrides?.effort ?? threadDefaults?.effort;
  const mergedModelOverride =
    runOverrides?.modelOverride ?? threadDefaults?.modelOverride;

  return {
    ...(mergedWorkspace !== undefined ? { workspace: mergedWorkspace } : {}),
    ...(mergedCwd !== undefined ? { cwd: mergedCwd } : {}),
    ...(mergedSandbox !== undefined ? { sandbox: mergedSandbox } : {}),
    ...(mergedNetwork !== undefined ? { network: mergedNetwork } : {}),
    ...(mergedEffort !== undefined ? { effort: mergedEffort } : {}),
    ...(mergedModelOverride !== undefined
      ? { modelOverride: mergedModelOverride }
      : {}),
  };
}
