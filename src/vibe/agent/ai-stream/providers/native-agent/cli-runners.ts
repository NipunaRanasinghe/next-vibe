import "server-only";

import { randomBytes } from "node:crypto";
import { lstatSync } from "node:fs";
import { resolve } from "node:path";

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

import {
  AntigravityRun,
  type StdioMcpServer,
} from "../../../coding-agent/providers/antigravity/run";
import { spawnCodexAppServer } from "../../../coding-agent/providers/codex/process";
import {
  AgentRun,
  type RunHistoryMessage,
  type RunInput,
} from "../../../coding-agent/providers/codex/run";
import type { NativeEventSink } from "../../../coding-agent/runtime/native-events";
import { scopedTranslation } from "../../stream/i18n";
import {
  type NativeRunAuthContext,
  type ResolvedNativeRunPolicy,
  resolveNativeRunPolicy,
} from "./options/policy";
import type { NativeRunOptions } from "./options/schema";
import type { NativeCli } from "./tool-name";

export { CodexResumeMismatchError } from "../../../coding-agent/providers/codex/run";

export interface NativeCliRunOptions {
  cli: Exclude<NativeCli, "claude">;
  model: string;
  /** Current user turn, after the last history message. */
  prompt: string;
  history?: readonly RunHistoryMessage[] | undefined;
  system: string;
  workspace: string;
  runDir: string;
  resumeSessionId?: string | undefined;
  resumeCursor?: string | null | undefined;
  mcpServers?: readonly StdioMcpServer[] | undefined;
  /** Validated per-run policy produced by `resolveNativeRunPolicy`. */
  policy?: ResolvedNativeRunPolicy | undefined;
  onEvent: NativeEventSink;
}

export interface EnforcedNativeCliRunOptions {
  cli: Exclude<NativeCli, "claude">;
  baseModel: string;
  modelDisplayName?: string | undefined;
  prompt: string;
  history?: readonly RunHistoryMessage[] | undefined;
  system: string;
  /** Thread scratch dir; used when resolved policy stays in scratch mode. */
  scratchWorkspace: string;
  workspaceRoot: string;
  runDir: string;
  auth: NativeRunAuthContext;
  threadOptions?: NativeRunOptions | undefined;
  runOptions?: NativeRunOptions | undefined;
  scopes?: string | undefined;
  threadId?: string | undefined;
  skillId?: string | undefined;
  instanceRepoRoot?: string | undefined;
  allowedRepoRoots?: readonly string[] | undefined;
  requireGitRepo?: boolean | undefined;
  resumeSessionId?: string | undefined;
  resumeCursor?: string | null | undefined;
  mcpServers?: readonly StdioMcpServer[] | undefined;
  onEvent: NativeEventSink;
  locale?: CountryLanguage | undefined;
}

export interface EnforcedNativeCliRunnerResult {
  readonly runner: AgentRun | AntigravityRun;
  readonly policy: ResolvedNativeRunPolicy;
  readonly workspace: string;
}

function findRunGateway(
  runDir: string,
  servers: readonly StdioMcpServer[],
): StdioMcpServer | undefined {
  const socketPath = resolve(runDir, "tools.sock");
  const bridgePath = resolve(
    "src/vibe/agent/ai-stream/providers/native-agent/mcp-bridge.ts",
  );
  const server = servers.find(
    ({ name, command, args, env }) =>
      name === "vibe" &&
      command === process.execPath &&
      args.length === 2 &&
      args[0] === bridgePath &&
      args[1] === socketPath &&
      env.length === 0,
  );
  if (!server) {
    return undefined;
  }
  const socket = lstatSync(socketPath, { throwIfNoEntry: false });
  return socket?.isSocket() &&
    (socket.mode & 0o777) === 0o600 &&
    socket.uid === process.getuid?.()
    ? server
    : undefined;
}

/**
 * Strict allowlist environment for Codex / Antigravity subprocesses.
 * Uses the owner's saved CLI login. App credentials and secrets from the server
 * environment are never exposed to the CLI or any command it launches.
 */
export function buildNativeCliProcessEnv(
  baseEnv: NodeJS.ProcessEnv = process.env,
): Record<string, string | undefined> {
  const externalEnv = externalProcessEnv(baseEnv);
  return {
    HOME: externalEnv["HOME"],
    USERPROFILE: externalEnv["USERPROFILE"],
    LOCALAPPDATA: externalEnv["LOCALAPPDATA"],
    APPDATA: externalEnv["APPDATA"],
    CODEX_HOME: externalEnv["CODEX_HOME"],
    XDG_CONFIG_HOME: externalEnv["XDG_CONFIG_HOME"],
    XDG_DATA_HOME: externalEnv["XDG_DATA_HOME"],
    XDG_CACHE_HOME: externalEnv["XDG_CACHE_HOME"],
    PATH: externalEnv["PATH"],
    PATHEXT: externalEnv["PATHEXT"],
    SYSTEMROOT: externalEnv["SYSTEMROOT"],
    TMPDIR: externalEnv["TMPDIR"],
    TMP: externalEnv["TMP"],
    TEMP: externalEnv["TEMP"],
    LANG: externalEnv["LANG"],
    NODE_ENV: externalEnv["NODE_ENV"],
  };
}

export function createNativeCliRunner({
  cli,
  model,
  prompt,
  history = [],
  system,
  workspace,
  runDir,
  resumeSessionId,
  resumeCursor,
  mcpServers = [],
  policy,
  onEvent,
}: NativeCliRunOptions): AgentRun | AntigravityRun {
  const effectiveModel = policy?.cli === cli ? policy.model : model;
  const effectiveSandbox =
    policy?.cli === cli ? policy.sandbox : "workspace-write";
  const effectiveEffort = policy?.cli === cli ? policy.effort : undefined;
  const effectiveNetworkAccess =
    policy?.cli === cli ? policy.network === "on" : false;

  const input: RunInput = {
    name: "native",
    cwd: workspace,
    model: effectiveModel,
    ...(effectiveEffort ? { effort: effectiveEffort } : {}),
    prompt,
    resume: resumeSessionId,
    history,
    sandbox: cli === "agy" ? "workspace-write" : effectiveSandbox,
  };
  const env = buildNativeCliProcessEnv(process.env);

  if (cli === "agy") {
    // Give this registration its own namespace so saved MCP servers and
    // permission requests from previous runs cannot match the active gateway.
    // AntigravityRun always keeps `sandboxed: true` so telemetry/customization
    // isolation and gateway-only permissions are never weakened.
    const gateway = findRunGateway(runDir, mcpServers);
    const gatewayName = gateway && `vibe${randomBytes(6).toString("hex")}`;
    return new AntigravityRun(
      runDir,
      input,
      () => undefined,
      "",
      undefined,
      onEvent,
      {
        systemContext: [
          system,
          "Use the embedded previous-turns.json, when present, as earlier conversation in the listed role order. Answer the current user message.",
        ]
          .filter(Boolean)
          .join("\n\n"),
        gatewayName,
        mcpServers: mcpServers.map((server) =>
          gatewayName && server === gateway
            ? { ...server, name: gatewayName }
            : server,
        ),
        sandboxed: true,
        env,
      },
    );
  }

  return new AgentRun(
    {
      dir: runDir,
      connect: () =>
        spawnCodexAppServer(
          undefined,
          {
            ...env,
            PCV_CODEX_BIN: process.env["PCV_CODEX_BIN"],
          },
          workspace,
        ),
      preamble: () => system,
      isolateMcp: true,
      requestTimeoutMs: null,
      config: () => ({
        model_provider: "openai",
        ...(effectiveSandbox === "workspace-write"
          ? {
              sandbox_workspace_write: {
                writable_roots: [],
                network_access: effectiveNetworkAccess,
              },
            }
          : {}),
        features: { apps: false, plugins: false },
        mcp_servers: Object.fromEntries(
          mcpServers.map((server) => [
            server.name,
            {
              enabled: true,
              command: server.command,
              args: server.args,
              env: Object.fromEntries(
                server.env.map(({ name, value }) => [name, value]),
              ),
              default_tools_approval_mode: "approve",
            },
          ]),
        ),
      }),
      onEvent,
    },
    { ...input, resumeCursor },
  );
}

/**
 * Create a Codex or Antigravity runner from a pre-validated `ResolvedNativeRunPolicy`.
 * Refuses CLI mismatches without spawning a process or throwing.
 */
export function createNativeCliRunnerForPolicy(
  options: Omit<NativeCliRunOptions, "policy" | "model"> & {
    policy: ResolvedNativeRunPolicy;
    locale?: CountryLanguage | undefined;
  },
): ResponseType<AgentRun | AntigravityRun> {
  if (options.policy.cli !== options.cli) {
    const { t } = scopedTranslation.scopedT(options.locale ?? defaultLocale);
    return fail({
      message: t("route.errors.invalidRequestData", {
        issue: `Resolved policy targets "${options.policy.cli}", not "${options.cli}".`,
      }),
      errorType: ErrorResponseTypes.BAD_REQUEST,
    });
  }
  return success(
    createNativeCliRunner({
      cli: options.cli,
      model: options.policy.model,
      prompt: options.prompt,
      history: options.history,
      system: options.system,
      workspace: options.workspace,
      runDir: options.runDir,
      resumeSessionId: options.resumeSessionId,
      resumeCursor: options.resumeCursor,
      mcpServers: options.mcpServers,
      policy: options.policy,
      onEvent: options.onEvent,
    }),
  );
}

/**
 * Authorize, validate policy and construct a Codex or Antigravity runner at
 * actual run setup. Rejects unsupported or unauthorized policies before any CLI
 * process is spawned.
 */
export function createEnforcedNativeCliRunner(
  options: EnforcedNativeCliRunOptions,
): ResponseType<EnforcedNativeCliRunnerResult> {
  const resolved = resolveNativeRunPolicy({
    cli: options.cli,
    baseModel: options.baseModel,
    modelDisplayName: options.modelDisplayName,
    auth: options.auth,
    threadOptions: options.threadOptions,
    runOptions: options.runOptions,
    scopes: options.scopes,
    threadId: options.threadId,
    skillId: options.skillId,
    workspaceRoot: options.workspaceRoot,
    instanceRepoRoot: options.instanceRepoRoot,
    allowedRepoRoots: options.allowedRepoRoots,
    requireGitRepo: options.requireGitRepo,
    locale: options.locale,
  });
  if (!resolved.success) {
    return resolved;
  }
  const policy = resolved.data;
  const workspace = policy.repository ?? options.scratchWorkspace;
  const runner = createNativeCliRunner({
    cli: options.cli,
    model: policy.model,
    prompt: options.prompt,
    history: options.history,
    system: options.system,
    workspace,
    runDir: options.runDir,
    resumeSessionId: options.resumeSessionId,
    resumeCursor: options.resumeCursor,
    mcpServers: options.mcpServers,
    policy,
    onEvent: options.onEvent,
  });
  return success({ runner, policy, workspace });
}
