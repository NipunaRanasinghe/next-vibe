/**
 * Server-side authorization and capability policy enforcement for native agent runs.
 *
 * Enforced at actual run setup:
 * - Preserves safe defaults (`workspace: "scratch"`, `sandbox: "workspace-write"`,
 *   `network: "off"` on enforcing CLIs).
 * - Requires local admin auth (never public, non-admin, incognito or relay receiver).
 * - Rejects unsupported combinations rather than silently weakening policy.
 */

import "server-only";

import { accessSync, constants, statSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";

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
import { UserPermissionRole } from "next-vibe/identity/roles/enum";

import { scopedTranslation } from "../../../stream/i18n";
import {
  type NativeWorkspaceAuthContext,
  resolveValidatedNativeRepository,
} from "../workspace";
import {
  getNativeCliCapabilities,
  getSupportedEffortsForModel,
  isNetworkSupportedForSandbox,
  isSandboxSupported,
  isValidCliModelId,
  type NativeEffectiveNetwork,
} from "./capabilities";
import {
  DEFAULT_NATIVE_SANDBOX_MODE,
  mergeNativeRunOptions,
  type NativeOptionCli,
  type NativeReasoningEffort,
  type NativeRunOptions,
  nativeRunOptionsSchema,
  type NativeSandboxMode,
  type NativeWorkspaceMode,
} from "./schema";

const RESOLVED_NATIVE_POLICY_BRAND: unique symbol = Symbol(
  "ResolvedNativeRunPolicy",
);

export type NativeRunAuthContext = NativeWorkspaceAuthContext;

export type NativePolicyErrorCode =
  | "admin_required"
  | "local_only"
  | "invalid_options"
  | "invalid_model"
  | "unsupported_sandbox"
  | "unsupported_network"
  | "unsupported_effort"
  | "os_sandbox_unavailable"
  | "invalid_workspace"
  | "workspace_forbidden";

export interface ResolvedNativeRunPolicy {
  readonly [RESOLVED_NATIVE_POLICY_BRAND]: true;
  readonly cli: NativeOptionCli;
  readonly model: string;
  readonly workspaceMode: NativeWorkspaceMode;
  readonly repository: string | undefined;
  readonly sandbox: NativeSandboxMode;
  readonly network: NativeEffectiveNetwork;
  /** True only when the provider actively enforces outbound network restriction. */
  readonly networkEnforced: boolean;
  readonly effort: NativeReasoningEffort | undefined;
}

export type NativePolicyEvaluation =
  | { readonly ok: true; readonly policy: ResolvedNativeRunPolicy }
  | {
      readonly ok: false;
      readonly code: NativePolicyErrorCode;
      readonly errorType: typeof ErrorResponseTypes.FORBIDDEN;
      readonly reason: string;
    };

export interface ResolveNativeRunPolicyParams {
  readonly cli: NativeOptionCli;
  /** Default CLI model ID (without `<cli>:` prefix). */
  readonly baseModel: string;
  /** Display name used in localized auth error messages. */
  readonly modelDisplayName?: string | undefined;
  readonly auth: NativeRunAuthContext;
  readonly threadOptions?: NativeRunOptions | undefined;
  readonly runOptions?: NativeRunOptions | undefined;
  readonly scopes?: string | undefined;
  readonly threadId?: string | undefined;
  readonly skillId?: string | undefined;
  readonly workspaceRoot: string;
  readonly instanceRepoRoot?: string | undefined;
  readonly allowedRepoRoots?: readonly string[] | undefined;
  readonly requireGitRepo?: boolean | undefined;
  /** Override for tests; defaults to probing the host OS sandbox availability. */
  readonly claudeOsSandboxAvailable?: boolean | undefined;
  readonly locale?: CountryLanguage | undefined;
}

function defaultExecutableCheck(path: string): boolean {
  try {
    accessSync(
      path,
      process.platform === "win32" ? constants.F_OK : constants.X_OK,
    );
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * Claude's OS sandbox (`sandbox.enabled: true`) requires `bwrap` on Linux and uses
 * built-in Seatbelt on macOS. Returns false when the host cannot enforce it.
 */
export function isClaudeOsSandboxAvailable(params?: {
  platform?: NodeJS.Platform;
  pathEnv?: string;
  checkExecutable?: (path: string) => boolean;
}): boolean {
  const platform = params?.platform ?? process.platform;
  if (platform === "darwin") {
    return true;
  }
  if (platform !== "linux") {
    return false;
  }
  const check = params?.checkExecutable ?? defaultExecutableCheck;
  const searchDirs = (params?.pathEnv ?? process.env["PATH"] ?? "")
    .split(delimiter)
    .filter((entry) => entry.length > 0 && isAbsolute(entry));
  for (const dir of [...searchDirs, "/usr/bin", "/bin"]) {
    if (check(join(dir, "bwrap"))) {
      return true;
    }
  }
  return false;
}

function createResolvedPolicy(fields: {
  cli: NativeOptionCli;
  model: string;
  workspaceMode: NativeWorkspaceMode;
  repository: string | undefined;
  sandbox: NativeSandboxMode;
  network: NativeEffectiveNetwork;
  networkEnforced: boolean;
  effort: NativeReasoningEffort | undefined;
}): ResolvedNativeRunPolicy {
  return {
    [RESOLVED_NATIVE_POLICY_BRAND]: true,
    ...fields,
  };
}

/**
 * Check auth, schema, workspace/repo opt-in, sandbox, network, OS sandbox and
 * reasoning effort against the verified CLI capability contract.
 */
export function evaluateNativeRunPolicy(
  params: ResolveNativeRunPolicyParams,
): NativePolicyEvaluation {
  const { auth, cli, baseModel } = params;

  if (
    !auth.user ||
    auth.user.isPublic ||
    !auth.user.roles.includes(UserPermissionRole.ADMIN)
  ) {
    return {
      ok: false,
      code: "admin_required",
      errorType: ErrorResponseTypes.FORBIDDEN,
      reason: "Native agent runs require an authenticated local admin user.",
    };
  }
  if (auth.isIncognito || auth.relayReceiver) {
    return {
      ok: false,
      code: "local_only",
      errorType: ErrorResponseTypes.FORBIDDEN,
      reason:
        "Native agent runs are local-only and are forbidden in incognito or over a remote relay.",
    };
  }

  const merged = mergeNativeRunOptions(params.threadOptions, params.runOptions);
  const parsedOptions = nativeRunOptionsSchema.safeParse(merged);
  if (!parsedOptions.success) {
    return {
      ok: false,
      code: "invalid_options",
      errorType: ErrorResponseTypes.BAD_REQUEST,
      reason:
        parsedOptions.error.issues[0]?.message ?? "Invalid native run options.",
    };
  }
  const options = parsedOptions.data;

  const effectiveModel = options.modelOverride ?? baseModel;
  if (!isValidCliModelId(cli, effectiveModel)) {
    return {
      ok: false,
      code: "invalid_model",
      errorType: ErrorResponseTypes.BAD_REQUEST,
      reason: `Model "${effectiveModel}" is not a valid model identifier for native CLI "${cli}".`,
    };
  }

  const workspaceCheck = resolveValidatedNativeRepository({
    auth,
    workspace: options.workspace,
    cwd: options.cwd,
    scopes: params.scopes,
    threadId: params.threadId,
    skillId: params.skillId,
    workspaceRoot: params.workspaceRoot,
    instanceRepoRoot: params.instanceRepoRoot,
    allowedRepoRoots: params.allowedRepoRoots,
    requireGitRepo: params.requireGitRepo,
  });
  if (!workspaceCheck.ok) {
    return {
      ok: false,
      code: workspaceCheck.code,
      errorType:
        workspaceCheck.code === "admin_required" ||
        workspaceCheck.code === "local_only" ||
        workspaceCheck.code === "workspace_forbidden"
          ? ErrorResponseTypes.FORBIDDEN
          : ErrorResponseTypes.BAD_REQUEST,
      reason: workspaceCheck.reason,
    };
  }

  const capabilities = getNativeCliCapabilities(cli);
  const sandbox: NativeSandboxMode =
    options.sandbox ?? DEFAULT_NATIVE_SANDBOX_MODE;
  if (!isSandboxSupported(cli, sandbox)) {
    return {
      ok: false,
      code: "unsupported_sandbox",
      errorType: ErrorResponseTypes.BAD_REQUEST,
      reason: `Native CLI "${cli}" does not support sandbox "${sandbox}". Supported sandboxes: ${capabilities.supportedSandboxes.join(", ")}.`,
    };
  }

  let network: NativeEffectiveNetwork;
  let networkEnforced: boolean;
  if (options.network !== undefined) {
    if (!isNetworkSupportedForSandbox(cli, sandbox, options.network)) {
      const allowed = capabilities.networkBySandbox[sandbox];
      const allowedText =
        allowed.length > 0 ? allowed.join(", ") : "none (not configurable)";
      return {
        ok: false,
        code: "unsupported_network",
        errorType: ErrorResponseTypes.BAD_REQUEST,
        reason: `Native CLI "${cli}" with sandbox "${sandbox}" does not support network="${options.network}". Supported network modes for this sandbox: ${allowedText}.`,
      };
    }
    network = options.network;
    networkEnforced = options.network === "off";
  } else if (sandbox === "danger-full-access") {
    return {
      ok: false,
      code: "unsupported_network",
      errorType: ErrorResponseTypes.BAD_REQUEST,
      reason: `Sandbox "danger-full-access" disables network isolation and requires explicit network="on" on "${cli}".`,
    };
  } else if (capabilities.defaultNetwork === "off") {
    network = "off";
    networkEnforced = true;
  } else {
    network = "provider-default";
    networkEnforced = false;
  }

  if (
    cli === "claude" &&
    sandbox === "workspace-write" &&
    workspaceCheck.workspaceMode === "repo"
  ) {
    const osSandboxReady =
      params.claudeOsSandboxAvailable ?? isClaudeOsSandboxAvailable();
    if (!osSandboxReady) {
      return {
        ok: false,
        code: "os_sandbox_unavailable",
        errorType: ErrorResponseTypes.BAD_REQUEST,
        reason:
          'Claude Code repo "workspace-write" requires an OS sandbox (bubblewrap `bwrap` on Linux or Seatbelt on macOS) and will not silently run unsandboxed.',
      };
    }
  }

  if (options.effort !== undefined) {
    const supportedEfforts = getSupportedEffortsForModel(cli, effectiveModel);
    if (!supportedEfforts.includes(options.effort)) {
      const supportedText =
        supportedEfforts.length > 0 ? supportedEfforts.join(", ") : "none";
      return {
        ok: false,
        code: "unsupported_effort",
        errorType: ErrorResponseTypes.BAD_REQUEST,
        reason: `Reasoning effort "${options.effort}" is not supported by "${cli}" model "${effectiveModel}". Supported efforts: ${supportedText}.`,
      };
    }
  }

  return {
    ok: true,
    policy: createResolvedPolicy({
      cli,
      model: effectiveModel,
      workspaceMode: workspaceCheck.workspaceMode,
      repository: workspaceCheck.repository,
      sandbox,
      network,
      networkEnforced,
      effort: options.effort,
    }),
  };
}

/**
 * Standard `ResponseType<ResolvedNativeRunPolicy>` wrapper for route/provider setup.
 * Never throws; maps auth denials and policy rejections to localized `fail()` responses.
 */
export function resolveNativeRunPolicy(
  params: ResolveNativeRunPolicyParams,
): ResponseType<ResolvedNativeRunPolicy> {
  const evaluation = evaluateNativeRunPolicy(params);
  if (evaluation.ok) {
    return success(evaluation.policy);
  }
  const { t } = scopedTranslation.scopedT(params.locale ?? defaultLocale);
  const modelLabel =
    params.modelDisplayName ?? `${params.cli}:${params.baseModel}`;
  if (evaluation.code === "admin_required") {
    return fail({
      message: t("route.errors.modelAdminOnly", { model: modelLabel }),
      errorType: ErrorResponseTypes.FORBIDDEN,
    });
  }
  if (evaluation.code === "local_only") {
    return fail({
      message: t("route.errors.nativeAgentLocalOnly", { model: modelLabel }),
      errorType: ErrorResponseTypes.FORBIDDEN,
    });
  }
  return fail({
    message: t("route.errors.invalidRequestData", { issue: evaluation.reason }),
    errorType: evaluation.errorType,
  });
}
