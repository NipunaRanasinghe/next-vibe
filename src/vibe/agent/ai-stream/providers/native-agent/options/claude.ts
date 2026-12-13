/**
 * Enforced Claude Code CLI launch specification (args, sandbox settings JSON,
 * and credential-scrubbed environment) built exclusively from a validated
 * `ResolvedNativeRunPolicy`.
 */

import "server-only";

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
import { externalProcessEnv } from "next-vibe/env/derived-env";

import { scopedTranslation } from "../../../stream/i18n";
import { writeRunFile } from "../workspace";
import type { ResolvedNativeRunPolicy } from "./policy";

export const CLAUDE_SANDBOX_DENY_READ_PATHS = [
  "~/.ssh",
  "~/.aws",
  "~/.gnupg",
  "~/.kube",
  "~/.docker",
  "~/.netrc",
  "~/.npmrc",
] as const;

export interface ClaudeSandboxSettings {
  readonly sandbox: {
    readonly enabled: true;
    readonly allowUnsandboxedCommands: false;
    readonly autoAllowBashIfSandboxed?: true;
    readonly network: {
      readonly allowedDomains: readonly string[];
    };
    readonly filesystem?: {
      readonly allowWrite: readonly string[];
      readonly denyRead: readonly string[];
    };
  };
}

export interface ClaudeNativeLaunchSpec {
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly settingsFile: string | undefined;
}

/**
 * Build Claude Code `--settings` JSON matching the resolved sandbox and network policy.
 * Returns `undefined` for `danger-full-access` (where sandboxing is explicitly disabled).
 */
export function buildClaudeSandboxSettings(
  policy: ResolvedNativeRunPolicy,
  workspace: string,
): ClaudeSandboxSettings | undefined {
  if (policy.sandbox === "danger-full-access") {
    return undefined;
  }
  if (policy.sandbox === "read-only") {
    return {
      sandbox: {
        enabled: true,
        allowUnsandboxedCommands: false,
        network: {
          allowedDomains: [],
        },
        filesystem: {
          allowWrite: [],
          denyRead: [...CLAUDE_SANDBOX_DENY_READ_PATHS],
        },
      },
    };
  }
  const allowNetwork = policy.network === "on";
  return {
    sandbox: {
      enabled: true,
      allowUnsandboxedCommands: false,
      ...(policy.workspaceMode === "repo"
        ? { autoAllowBashIfSandboxed: true }
        : {}),
      network: {
        allowedDomains: allowNetwork ? ["*"] : [],
      },
      filesystem: {
        allowWrite: [workspace],
        denyRead: [...CLAUDE_SANDBOX_DENY_READ_PATHS],
      },
    },
  };
}

/**
 * Build enforced Claude Code CLI argv for a validated policy.
 *
 * Notice `--disallowedTools` is variadic in Claude CLI, so we pass a single
 * comma-separated value followed by explicit flag options (and prompt via stdin).
 */
export function buildClaudeCliArgs(params: {
  readonly policy: ResolvedNativeRunPolicy;
  readonly sessionId: string;
  readonly resume?: boolean | undefined;
  readonly systemPromptFile: string;
  readonly settingsFile?: string | undefined;
  readonly budgetUsd: number | null;
  readonly mcpConfigFile?: string | undefined;
}): string[] {
  const { policy } = params;
  const disallowedTools: string[] = [];
  const sandboxFlags: string[] = [];

  if (policy.sandbox === "read-only") {
    sandboxFlags.push(
      "--restricted",
      "--permission-mode",
      "plan",
      "--permission-prompts",
      "none",
    );
    disallowedTools.push(
      "Write",
      "Edit",
      "NotebookEdit",
      "Bash",
      "WebSearch",
      "WebFetch",
    );
  } else if (policy.sandbox === "workspace-write") {
    if (policy.workspaceMode === "scratch" && policy.network !== "on") {
      sandboxFlags.push("--restricted");
    }
    sandboxFlags.push(
      "--permission-mode",
      "acceptEdits",
      "--permission-prompts",
      "none",
    );
    if (policy.workspaceMode === "scratch") {
      disallowedTools.push("Bash");
    }
    if (policy.network === "off") {
      disallowedTools.push("WebSearch", "WebFetch");
    }
  } else {
    sandboxFlags.push(
      "--permission-mode",
      "bypassPermissions",
      "--allow-dangerously-skip-permissions",
    );
  }

  return [
    "-p",
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
    ...(params.resume
      ? ["--resume", params.sessionId]
      : ["--session-id", params.sessionId]),
    "--model",
    policy.model,
    ...(policy.effort ? ["--effort", policy.effort] : []),
    "--append-system-prompt-file",
    params.systemPromptFile,
    "--system-prompt-snapshot",
    "off",
    // The host's CLAUDE.md, hooks, settings and MCP servers never leak in.
    "--setting-sources",
    "",
    "--strict-mcp-config",
    ...(params.settingsFile ? ["--settings", params.settingsFile] : []),
    ...(params.mcpConfigFile
      ? ["--mcp-config", params.mcpConfigFile, "--allowedTools", "mcp__vibe__*"]
      : []),
    ...sandboxFlags,
    ...(disallowedTools.length > 0
      ? ["--disallowedTools", disallowedTools.join(",")]
      : []),
    ...(params.budgetUsd !== null && params.budgetUsd > 0
      ? ["--max-budget-usd", params.budgetUsd.toFixed(4)]
      : []),
  ];
}

/**
 * Strict allowlist environment for Claude Code subprocesses.
 * Uses the owner's saved CLI login and never exposes server/app credentials
 * (`ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `DATABASE_URL`, `JWT_SECRET_KEY`, etc.).
 */
export function buildClaudeProcessEnv(params?: {
  readonly gatewayActive?: boolean | undefined;
  readonly baseEnv?: NodeJS.ProcessEnv | undefined;
}): Record<string, string | undefined> {
  const source = params?.baseEnv ?? process.env;
  const externalEnv = externalProcessEnv(source);
  const isTest = source["NODE_ENV"] === "test";
  return {
    NODE_ENV: externalEnv["NODE_ENV"],
    HOME: externalEnv["HOME"],
    USERPROFILE: externalEnv["USERPROFILE"],
    PATH: externalEnv["PATH"],
    PATHEXT: externalEnv["PATHEXT"],
    SYSTEMROOT: externalEnv["SYSTEMROOT"],
    CLAUDE_CONFIG_DIR: source["CLAUDE_CONFIG_DIR"],
    XDG_CONFIG_HOME: externalEnv["XDG_CONFIG_HOME"],
    XDG_DATA_HOME: externalEnv["XDG_DATA_HOME"],
    XDG_CACHE_HOME: externalEnv["XDG_CACHE_HOME"],
    TMPDIR: externalEnv["TMPDIR"],
    TMP: externalEnv["TMP"],
    TEMP: externalEnv["TEMP"],
    TERM: source["TERM"],
    LANG: externalEnv["LANG"],
    ...(params?.gatewayActive ? { MCP_TOOL_TIMEOUT: "2147483647" } : {}),
    ...(isTest
      ? {
          FAKE_CLAUDE_ARGS_OUT: source["FAKE_CLAUDE_ARGS_OUT"],
          FAKE_CLAUDE_RECORD_SESSION: source["FAKE_CLAUDE_RECORD_SESSION"],
        }
      : {}),
  };
}

/**
 * Write per-run Claude sandbox settings (mode 0o600) into `runDir` when required
 * and return the complete enforced launch spec.
 */
export function prepareClaudeNativeLaunch(params: {
  readonly policy: ResolvedNativeRunPolicy;
  readonly runDir: string;
  readonly workspace: string;
  readonly sessionId: string;
  readonly resume?: boolean | undefined;
  readonly systemPromptFile: string;
  readonly budgetUsd: number | null;
  readonly mcpConfigFile?: string | undefined;
  readonly baseEnv?: NodeJS.ProcessEnv | undefined;
  readonly locale?: CountryLanguage | undefined;
}): ResponseType<ClaudeNativeLaunchSpec> {
  const { t } = scopedTranslation.scopedT(params.locale ?? defaultLocale);
  if (params.policy.cli !== "claude") {
    return fail({
      message: t("route.errors.invalidRequestData", {
        issue: `Expected "claude" policy for Claude launch, got "${params.policy.cli}".`,
      }),
      errorType: ErrorResponseTypes.BAD_REQUEST,
    });
  }

  const sandboxSettings = buildClaudeSandboxSettings(
    params.policy,
    params.workspace,
  );
  let settingsFile: string | undefined;
  if (sandboxSettings) {
    try {
      settingsFile = writeRunFile(
        params.runDir,
        "settings.json",
        JSON.stringify(sandboxSettings),
      );
    } catch {
      return fail({
        message: t("route.errors.invalidRequestData", {
          issue: "Failed to write per-run Claude sandbox settings file.",
        }),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  const args = buildClaudeCliArgs({
    policy: params.policy,
    sessionId: params.sessionId,
    resume: params.resume,
    systemPromptFile: params.systemPromptFile,
    settingsFile,
    budgetUsd: params.budgetUsd,
    mcpConfigFile: params.mcpConfigFile,
  });
  const env = buildClaudeProcessEnv({
    gatewayActive: params.mcpConfigFile !== undefined,
    baseEnv: params.baseEnv,
  });

  return success({ args, env, settingsFile });
}
