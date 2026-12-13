/**
 * Empirically verified capability contracts for native agent CLIs.
 *
 * Portable (browser-safe, no `server-only` or `node:*` imports) so UI, CLI help,
 * definitions and server enforcement consult the same exact provider matrix.
 */

import type {
  NativeNetworkMode,
  NativeOptionCli,
  NativeReasoningEffort,
  NativeRunOptions,
  NativeSandboxMode,
} from "./schema";

export type NativeEffectiveNetwork = NativeNetworkMode | "provider-default";

export interface NativeCliCapabilityContract {
  readonly cli: NativeOptionCli;
  readonly verifiedCliVersion: string;
  readonly supportedSandboxes: readonly NativeSandboxMode[];
  /**
   * Effective network behavior when `options.network` is omitted on a supported
   * non-full-access sandbox:
   * - `"off"`: provider actively blocks outbound network by default.
   * - `"provider-default"`: provider exposes no enforceable network-off toggle.
   */
  readonly defaultNetwork: "off" | "provider-default";
  readonly networkBySandbox: Readonly<
    Record<NativeSandboxMode, readonly NativeNetworkMode[]>
  >;
  readonly requiresOsSandboxForRepoWrite: boolean;
  readonly supportsRepoCwd: boolean;
  readonly defaultSupportedEfforts: readonly NativeReasoningEffort[];
  readonly notes: string;
}

const CLAUDE_EFFORTS: readonly NativeReasoningEffort[] = [
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

const CODEX_FULL_EFFORTS: readonly NativeReasoningEffort[] = [
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
];

const CODEX_STANDARD_EFFORTS: readonly NativeReasoningEffort[] = [
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

const AGY_EXTENDED_EFFORTS: readonly NativeReasoningEffort[] = [
  "low",
  "medium",
  "high",
  "xhigh",
];

const AGY_STANDARD_EFFORTS: readonly NativeReasoningEffort[] = [
  "low",
  "medium",
  "high",
];

const NO_EFFORTS: readonly NativeReasoningEffort[] = [];

export const NATIVE_CLI_CAPABILITIES: Readonly<
  Record<NativeOptionCli, NativeCliCapabilityContract>
> = {
  claude: {
    cli: "claude",
    verifiedCliVersion: "2.1.346",
    supportedSandboxes: ["read-only", "workspace-write", "danger-full-access"],
    defaultNetwork: "off",
    networkBySandbox: {
      "read-only": ["off"],
      "workspace-write": ["off", "on"],
      "danger-full-access": ["on"],
    },
    requiresOsSandboxForRepoWrite: true,
    supportsRepoCwd: true,
    defaultSupportedEfforts: CLAUDE_EFFORTS,
    notes:
      "read-only uses --restricted --permission-mode plan --permission-prompts none, write/bash/web tools disallowed, and sandbox network denied. workspace-write in scratch keeps Bash disallowed; in repo requires OS sandbox (bwrap/Seatbelt) with allowUnsandboxedCommands=false. danger-full-access requires explicit network=on.",
  },
  codex: {
    cli: "codex",
    verifiedCliVersion: "0.170.0",
    supportedSandboxes: ["read-only", "workspace-write", "danger-full-access"],
    defaultNetwork: "off",
    networkBySandbox: {
      "read-only": ["off"],
      "workspace-write": ["off", "on"],
      "danger-full-access": ["on"],
    },
    requiresOsSandboxForRepoWrite: false,
    supportsRepoCwd: true,
    defaultSupportedEfforts: CODEX_STANDARD_EFFORTS,
    notes:
      "read-only enforces network-off via thread/start sandbox=read-only (Codex rejects sandbox_read_only config overrides). workspace-write enforces network via sandbox_workspace_write.network_access. danger-full-access requires explicit network=on.",
  },
  agy: {
    cli: "agy",
    verifiedCliVersion: "1.5.30",
    supportedSandboxes: ["workspace-write"],
    defaultNetwork: "provider-default",
    networkBySandbox: {
      "read-only": [],
      "workspace-write": ["on"],
      "danger-full-access": [],
    },
    requiresOsSandboxForRepoWrite: false,
    supportsRepoCwd: true,
    defaultSupportedEfforts: AGY_STANDARD_EFFORTS,
    notes:
      "AntigravityRun enforces --sandbox --disable-telemetry --include-default-customizations=false and gateway-only permissions (workspace-write). read-only, danger-full-access and explicit network=off are rejected because agy acp / AntigravityRun do not enforce them without dropping isolation.",
  },
  "open-code": {
    cli: "open-code",
    verifiedCliVersion: "1.0.15",
    supportedSandboxes: ["danger-full-access"],
    defaultNetwork: "provider-default",
    networkBySandbox: {
      "read-only": [],
      "workspace-write": [],
      "danger-full-access": ["on"],
    },
    requiresOsSandboxForRepoWrite: false,
    supportsRepoCwd: true,
    defaultSupportedEfforts: NO_EFFORTS,
    notes:
      "OpenCode CLI exposes --model provider/model and no sandbox, network restriction or reasoning effort flags. Enforced read-only, workspace-write, network=off and effort requests are rejected rather than silently weakened.",
  },
};

export function getNativeCliCapabilities(
  cli: NativeOptionCli,
): NativeCliCapabilityContract {
  return NATIVE_CLI_CAPABILITIES[cli];
}

export function isSandboxSupported(
  cli: NativeOptionCli,
  sandbox: NativeSandboxMode,
): boolean {
  return NATIVE_CLI_CAPABILITIES[cli].supportedSandboxes.includes(sandbox);
}

export function isNetworkSupportedForSandbox(
  cli: NativeOptionCli,
  sandbox: NativeSandboxMode,
  network: NativeNetworkMode,
): boolean {
  return NATIVE_CLI_CAPABILITIES[cli].networkBySandbox[sandbox].includes(
    network,
  );
}

const STANDARD_CLI_MODEL_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const OPENCODE_MODEL_PATTERN =
  /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}\/[a-zA-Z0-9][a-zA-Z0-9._:@-]{0,127}$/;

/** Verify model ID syntax matches the target CLI and cannot inject CLI flags or cross-provider prefixes. */
export function isValidCliModelId(
  cli: NativeOptionCli,
  model: string,
): boolean {
  const trimmed = model.trim();
  if (!trimmed || trimmed !== model || trimmed.includes("..")) {
    return false;
  }
  if (cli === "open-code") {
    return OPENCODE_MODEL_PATTERN.test(trimmed);
  }
  return STANDARD_CLI_MODEL_PATTERN.test(trimmed);
}

const CODEX_ULTRA_MODELS = new Set([
  "gpt-6.2-sol",
  "gpt-6.2-astra",
  "gpt-6.1-terra",
  "gpt-6.1-sol",
  "gpt-6-astra",
  "gpt-6-sol",
]);

/**
 * Exact reasoning efforts verified for `(cli, model)`.
 * Rejecting unsupported values upfront prevents CLIs (like Claude) from
 * silently ignoring them or failing after session setup (like Antigravity).
 */
export function getSupportedEffortsForModel(
  cli: NativeOptionCli,
  model: string,
): readonly NativeReasoningEffort[] {
  const normalized = model.trim().toLowerCase();
  switch (cli) {
    case "claude":
      return CLAUDE_EFFORTS;
    case "codex":
      return CODEX_ULTRA_MODELS.has(normalized)
        ? CODEX_FULL_EFFORTS
        : CODEX_STANDARD_EFFORTS;
    case "agy":
      if (normalized.startsWith("gemini-pro-orchestrator")) {
        return NO_EFFORTS;
      }
      if (
        normalized.startsWith("gemini-4-neon") ||
        normalized.startsWith("gemini-4-hydrogen")
      ) {
        return AGY_EXTENDED_EFFORTS;
      }
      if (
        normalized.startsWith("gemini-4-carbon") ||
        normalized.startsWith("claude-opus-5-5") ||
        normalized.startsWith("claude-sonnet-5-5")
      ) {
        return AGY_STANDARD_EFFORTS;
      }
      return AGY_STANDARD_EFFORTS;
    case "open-code":
      return NO_EFFORTS;
    default:
      return NO_EFFORTS;
  }
}

/** True when options request elevated access beyond safe defaults (scratch, workspace-write, offline). */
export function isElevatedNativeOptions(
  options: NativeRunOptions | undefined,
): boolean {
  if (!options) {
    return false;
  }
  return (
    options.workspace === "repo" ||
    options.cwd !== undefined ||
    options.sandbox === "danger-full-access" ||
    options.network === "on"
  );
}
