/**
 * Native per-run options enforcement tests:
 * - Local admin auth and safe defaults at actual run setup
 * - Admin-only explicit repo opt-in, canonical path containment and credential/remote blocking
 * - Sandbox, network restriction, OS sandbox, model override and reasoning effort contracts
 * - Claude launch spec, scrubbed subprocess env and transcript path containment
 * - Fake-CLI wire verification for Codex and Antigravity via `createEnforcedNativeCliRunner`
 */

import { afterAll, describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

import { ErrorResponseTypes } from "next-vibe/core/route/response.schema";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { z } from "zod";

import {
  appendClaudeHistory,
  claudeTranscriptMatches,
  resolveClaudeTranscriptPath,
  seedClaudeHistorySafe,
} from "../claude-session";
import {
  buildNativeCliProcessEnv,
  createEnforcedNativeCliRunner,
  createNativeCliRunnerForPolicy,
} from "../cli-runners";
import {
  buildClaudeProcessEnv,
  evaluateNativeRunPolicy,
  getNativeCliCapabilities,
  getSupportedEffortsForModel,
  isClaudeOsSandboxAvailable,
  isElevatedNativeOptions,
  mergeNativeRunOptions,
  type NativeRunAuthContext,
  nativeRunOptionsSchema,
  prepareClaudeNativeLaunch,
  resolveNativeRunPolicy,
} from "../options";
import {
  isPathWithinRoot,
  isSensitiveHostPath,
  resolveNativeRepository,
} from "../workspace";

const tempBase = mkdtempSync(join(tmpdir(), "vibe-native-options-test-"));
const workspaceRoot = join(tempBase, "native-root");
const allowedRepo = join(tempBase, "repo");
const allowedSubdir = join(allowedRepo, "packages", "demo");
const siblingPrefixRepo = join(tempBase, "repo-evil");
const nonGitDir = join(tempBase, "plain-dir");
const symlinkEscape = join(allowedRepo, "escape-link");
const fakeAgy = join(
  import.meta.dirname,
  "../../../../coding-agent/tests/fake-agy.fixture.mjs",
);

mkdirSync(workspaceRoot, { recursive: true, mode: 0o700 });
mkdirSync(join(allowedRepo, ".git"), { recursive: true, mode: 0o700 });
mkdirSync(allowedSubdir, { recursive: true, mode: 0o700 });
mkdirSync(join(siblingPrefixRepo, ".git"), { recursive: true, mode: 0o700 });
mkdirSync(nonGitDir, { recursive: true, mode: 0o700 });
if (process.platform !== "win32") {
  symlinkSync("/etc", symlinkEscape);
}

const canonicalAllowedRepo = realpathSync(allowedRepo);
const canonicalAllowedSubdir = realpathSync(allowedSubdir);

afterAll(() => {
  spawnSync("find", [tempBase, "-delete"]);
});

const localAdmin: NativeRunAuthContext = {
  user: { isPublic: false, roles: [UserPermissionRole.ADMIN] },
  isIncognito: false,
  relayReceiver: false,
};

const nonAdmin: NativeRunAuthContext = {
  user: { isPublic: false, roles: [UserPermissionRole.CUSTOMER] },
  isIncognito: false,
  relayReceiver: false,
};

const publicUser: NativeRunAuthContext = {
  user: { isPublic: true, roles: [UserPermissionRole.ADMIN] },
  isIncognito: false,
  relayReceiver: false,
};

const incognitoAdmin: NativeRunAuthContext = {
  ...localAdmin,
  isIncognito: true,
};

const remoteRelayAdmin: NativeRunAuthContext = {
  ...localAdmin,
  relayReceiver: true,
};

function baseParams(
  overrides: Partial<Parameters<typeof evaluateNativeRunPolicy>[0]> = {},
): Parameters<typeof evaluateNativeRunPolicy>[0] {
  return {
    cli: "claude",
    baseModel: "claude-sonnet-5-5",
    auth: localAdmin,
    workspaceRoot,
    instanceRepoRoot: allowedRepo,
    allowedRepoRoots: [allowedRepo],
    claudeOsSandboxAvailable: true,
    ...overrides,
  };
}

describe("native options portable schema and merging", () => {
  it("accepts valid portable options and rejects unknown fields or remote URLs", () => {
    expect(
      nativeRunOptionsSchema.safeParse({
        workspace: "repo",
        cwd: canonicalAllowedRepo,
        sandbox: "read-only",
        network: "off",
        effort: "medium",
        modelOverride: "claude-haiku-5-5",
      }).success,
    ).toBe(true);

    expect(
      nativeRunOptionsSchema.safeParse({
        cwd: "https://github.com/example/private-repo.git",
      }).success,
    ).toBe(false);
    expect(
      nativeRunOptionsSchema.safeParse({
        cwd: "git@github.com:example/private-repo.git",
      }).success,
    ).toBe(false);
    expect(
      nativeRunOptionsSchema.safeParse({
        cwd: "ssh://host/repo",
      }).success,
    ).toBe(false);
    expect(
      nativeRunOptionsSchema.safeParse({
        cwd: "\\\\fileserver\\share\\repo",
      }).success,
    ).toBe(false);
    expect(
      nativeRunOptionsSchema.safeParse({
        cwd: "/tmp/bad\u0000path",
      }).success,
    ).toBe(false);
    expect(
      nativeRunOptionsSchema.safeParse({
        modelOverride: "--dangerously-skip-permissions",
      }).success,
    ).toBe(false);
    expect(
      nativeRunOptionsSchema.safeParse({
        unexpectedFlag: true,
      }).success,
    ).toBe(false);
  });

  it("merges thread defaults with per-run overrides and clears inherited cwd on scratch downgrade", () => {
    expect(
      mergeNativeRunOptions(
        {
          workspace: "repo",
          cwd: canonicalAllowedRepo,
          sandbox: "workspace-write",
          effort: "high",
        },
        {
          workspace: "scratch",
          effort: "low",
        },
      ),
    ).toEqual({
      workspace: "scratch",
      sandbox: "workspace-write",
      effort: "low",
    });

    expect(isElevatedNativeOptions({})).toBe(false);
    expect(isElevatedNativeOptions({ sandbox: "read-only" })).toBe(false);
    expect(isElevatedNativeOptions({ workspace: "repo" })).toBe(true);
    expect(isElevatedNativeOptions({ network: "on" })).toBe(true);
    expect(isElevatedNativeOptions({ sandbox: "danger-full-access" })).toBe(
      true,
    );
  });
});

describe("native run auth and safe defaults at actual run setup", () => {
  it("refuses non-admin, public, missing user, incognito and remote relay callers", () => {
    for (const [auth, expectedCode] of [
      [nonAdmin, "admin_required"],
      [publicUser, "admin_required"],
      [{ user: null, isIncognito: false, relayReceiver: false }, "admin_required"],
      [incognitoAdmin, "local_only"],
      [remoteRelayAdmin, "local_only"],
    ] as const) {
      const evaluated = evaluateNativeRunPolicy(baseParams({ auth }));
      expect(evaluated.ok).toBe(false);
      if (!evaluated.ok) {
        expect(evaluated.code).toBe(expectedCode);
        expect(evaluated.errorType).toBe(ErrorResponseTypes.FORBIDDEN);
      }

      const response = resolveNativeRunPolicy(baseParams({ auth }));
      expect(response.success).toBe(false);
      if (!response.success) {
        expect(response.errorType).toBe(ErrorResponseTypes.FORBIDDEN);
      }
    }
  });

  it("preserves safe defaults per CLI when options are omitted", () => {
    const claude = evaluateNativeRunPolicy(baseParams({ cli: "claude" }));
    expect(claude.ok).toBe(true);
    if (claude.ok) {
      expect(claude.policy.workspaceMode).toBe("scratch");
      expect(claude.policy.repository).toBeUndefined();
      expect(claude.policy.sandbox).toBe("workspace-write");
      expect(claude.policy.network).toBe("off");
      expect(claude.policy.networkEnforced).toBe(true);
      expect(claude.policy.effort).toBeUndefined();
    }

    const codex = evaluateNativeRunPolicy(
      baseParams({ cli: "codex", baseModel: "gpt-6.2-sol" }),
    );
    expect(codex.ok).toBe(true);
    if (codex.ok) {
      expect(codex.policy.workspaceMode).toBe("scratch");
      expect(codex.policy.sandbox).toBe("workspace-write");
      expect(codex.policy.network).toBe("off");
      expect(codex.policy.networkEnforced).toBe(true);
    }

    const agy = evaluateNativeRunPolicy(
      baseParams({ cli: "agy", baseModel: "gemini-4-neon-high" }),
    );
    expect(agy.ok).toBe(true);
    if (agy.ok) {
      expect(agy.policy.workspaceMode).toBe("scratch");
      expect(agy.policy.sandbox).toBe("workspace-write");
      expect(agy.policy.network).toBe("provider-default");
      expect(agy.policy.networkEnforced).toBe(false);
    }

    // OpenCode has no sandbox flags; default workspace-write must be rejected honestly.
    const openCode = evaluateNativeRunPolicy(
      baseParams({ cli: "open-code", baseModel: "openai/gpt-5" }),
    );
    expect(openCode.ok).toBe(false);
    if (!openCode.ok) {
      expect(openCode.code).toBe("unsupported_sandbox");
    }
  });
});

describe("admin-only explicit repo opt-in and path containment", () => {
  it("allows local admin opt-in to the instance repo or an allowed subdirectory", () => {
    const repoDefault = evaluateNativeRunPolicy(
      baseParams({ runOptions: { workspace: "repo" } }),
    );
    expect(repoDefault.ok).toBe(true);
    if (repoDefault.ok) {
      expect(repoDefault.policy.workspaceMode).toBe("repo");
      expect(repoDefault.policy.repository).toBe(canonicalAllowedRepo);
    }

    const repoSubdir = evaluateNativeRunPolicy(
      baseParams({ runOptions: { workspace: "repo", cwd: allowedSubdir } }),
    );
    expect(repoSubdir.ok).toBe(true);
    if (repoSubdir.ok) {
      expect(repoSubdir.policy.workspaceMode).toBe("repo");
      expect(repoSubdir.policy.repository).toBe(canonicalAllowedSubdir);
    }

    const scoped = evaluateNativeRunPolicy(
      baseParams({
        scopes: "thread:t-123",
        threadId: "t-123",
        skillId: "default",
      }),
    );
    expect(scoped.ok).toBe(true);
    if (scoped.ok) {
      expect(scoped.policy.workspaceMode).toBe("repo");
      expect(scoped.policy.repository).toBe(canonicalAllowedRepo);
    }

    // Explicit per-run scratch overrides a thread-level scope opt-in.
    const downgraded = evaluateNativeRunPolicy(
      baseParams({
        scopes: "thread:t-123",
        threadId: "t-123",
        runOptions: { workspace: "scratch" },
      }),
    );
    expect(downgraded.ok).toBe(true);
    if (downgraded.ok) {
      expect(downgraded.policy.workspaceMode).toBe("scratch");
      expect(downgraded.policy.repository).toBeUndefined();
    }
  });

  it("blocks contradictory scratch+cwd, outside roots, prefix collisions, symlinks, non-git dirs, internal workspace root and host credential dirs", () => {
    const contradictory = evaluateNativeRunPolicy(
      baseParams({
        runOptions: { workspace: "scratch", cwd: canonicalAllowedRepo },
      }),
    );
    expect(contradictory.ok).toBe(false);
    if (!contradictory.ok) {
      expect(contradictory.code).toBe("invalid_workspace");
    }

    const relativeCwd = evaluateNativeRunPolicy(
      baseParams({ runOptions: { cwd: "./packages/demo" } }),
    );
    expect(relativeCwd.ok).toBe(false);
    if (!relativeCwd.ok) {
      expect(relativeCwd.code).toBe("invalid_workspace");
    }

    // Prefix collision: /tmp/.../repo-evil must NOT match /tmp/.../repo.
    expect(isPathWithinRoot(siblingPrefixRepo, allowedRepo)).toBe(false);
    const prefixEscape = evaluateNativeRunPolicy(
      baseParams({ runOptions: { cwd: siblingPrefixRepo } }),
    );
    expect(prefixEscape.ok).toBe(false);
    if (!prefixEscape.ok) {
      expect(prefixEscape.code).toBe("workspace_forbidden");
    }

    const internalRoot = evaluateNativeRunPolicy(
      baseParams({
        allowedRepoRoots: [allowedRepo, workspaceRoot],
        requireGitRepo: false,
        runOptions: { cwd: workspaceRoot },
      }),
    );
    expect(internalRoot.ok).toBe(false);
    if (!internalRoot.ok) {
      expect(internalRoot.code).toBe("workspace_forbidden");
    }

    const plainNonGit = evaluateNativeRunPolicy(
      baseParams({
        allowedRepoRoots: [nonGitDir],
        runOptions: { cwd: nonGitDir },
      }),
    );
    expect(plainNonGit.ok).toBe(false);
    if (!plainNonGit.ok) {
      expect(plainNonGit.code).toBe("invalid_workspace");
    }

    expect(isSensitiveHostPath("/")).toBe(true);
    expect(isSensitiveHostPath("/etc")).toBe(true);
    expect(isSensitiveHostPath(realpathSync(homedir()))).toBe(true);
    expect(isSensitiveHostPath(join(realpathSync(homedir()), ".ssh"))).toBe(
      true,
    );
    expect(isSensitiveHostPath(join(realpathSync(homedir()), ".aws"))).toBe(
      true,
    );
    expect(isSensitiveHostPath(join(realpathSync(homedir()), ".claude"))).toBe(
      true,
    );

    if (process.platform !== "win32") {
      const symlinkResult = evaluateNativeRunPolicy(
        baseParams({ runOptions: { cwd: symlinkEscape } }),
      );
      expect(symlinkResult.ok).toBe(false);
      if (!symlinkResult.ok) {
        expect(symlinkResult.code).toBe("workspace_forbidden");
      }
    }

    // resolveNativeRepository with non-admin auth returns undefined even on matching scope.
    expect(
      resolveNativeRepository({
        scopes: "thread:t-1",
        threadId: "t-1",
        skillId: "default",
        auth: nonAdmin,
      }),
    ).toBeUndefined();
    expect(
      resolveNativeRepository({
        scopes: "thread:t-1",
        threadId: "t-1",
        skillId: "default",
        auth: remoteRelayAdmin,
      }),
    ).toBeUndefined();
  });
});

describe("provider capability contracts: sandbox, network, OS sandbox and effort", () => {
  it("enforces Claude sandbox, network, OS sandbox and effort contracts", () => {
    expect(
      evaluateNativeRunPolicy(
        baseParams({
          cli: "claude",
          runOptions: { sandbox: "read-only", network: "off", effort: "max" },
        }),
      ).ok,
    ).toBe(true);

    // read-only + network=on rejected
    const roNetOn = evaluateNativeRunPolicy(
      baseParams({
        cli: "claude",
        runOptions: { sandbox: "read-only", network: "on" },
      }),
    );
    expect(roNetOn.ok).toBe(false);
    if (!roNetOn.ok) {
      expect(roNetOn.code).toBe("unsupported_network");
    }

    // danger-full-access requires explicit network=on
    const dfaDefaultNet = evaluateNativeRunPolicy(
      baseParams({
        cli: "claude",
        runOptions: { sandbox: "danger-full-access" },
      }),
    );
    expect(dfaDefaultNet.ok).toBe(false);
    if (!dfaDefaultNet.ok) {
      expect(dfaDefaultNet.code).toBe("unsupported_network");
    }

    const dfaNetOff = evaluateNativeRunPolicy(
      baseParams({
        cli: "claude",
        runOptions: { sandbox: "danger-full-access", network: "off" },
      }),
    );
    expect(dfaNetOff.ok).toBe(false);
    if (!dfaNetOff.ok) {
      expect(dfaNetOff.code).toBe("unsupported_network");
    }

    expect(
      evaluateNativeRunPolicy(
        baseParams({
          cli: "claude",
          runOptions: { sandbox: "danger-full-access", network: "on" },
        }),
      ).ok,
    ).toBe(true);

    // Claude repo workspace-write refuses to silently run unsandboxed when bwrap/Seatbelt is absent.
    const noOsSandbox = evaluateNativeRunPolicy(
      baseParams({
        cli: "claude",
        runOptions: { workspace: "repo", sandbox: "workspace-write" },
        claudeOsSandboxAvailable: false,
      }),
    );
    expect(noOsSandbox.ok).toBe(false);
    if (!noOsSandbox.ok) {
      expect(noOsSandbox.code).toBe("os_sandbox_unavailable");
    }

    expect(isClaudeOsSandboxAvailable({ platform: "win32" })).toBe(false);
    expect(isClaudeOsSandboxAvailable({ platform: "darwin" })).toBe(true);
    expect(
      isClaudeOsSandboxAvailable({
        platform: "linux",
        pathEnv: "/usr/bin",
        checkExecutable: () => false,
      }),
    ).toBe(false);

    // Claude rejects "ultra" effort (CLI would silently ignore it).
    const ultraEffort = evaluateNativeRunPolicy(
      baseParams({
        cli: "claude",
        runOptions: { effort: "ultra" },
      }),
    );
    expect(ultraEffort.ok).toBe(false);
    if (!ultraEffort.ok) {
      expect(ultraEffort.code).toBe("unsupported_effort");
    }
  });

  it("enforces Codex sandbox, network and per-model reasoning effort contracts", () => {
    expect(
      evaluateNativeRunPolicy(
        baseParams({
          cli: "codex",
          baseModel: "gpt-6.2-sol",
          runOptions: { sandbox: "read-only", network: "off", effort: "ultra" },
        }),
      ).ok,
    ).toBe(true);

    const roNetOn = evaluateNativeRunPolicy(
      baseParams({
        cli: "codex",
        baseModel: "gpt-6.2-sol",
        runOptions: { sandbox: "read-only", network: "on" },
      }),
    );
    expect(roNetOn.ok).toBe(false);
    if (!roNetOn.ok) {
      expect(roNetOn.code).toBe("unsupported_network");
    }

    expect(
      evaluateNativeRunPolicy(
        baseParams({
          cli: "codex",
          baseModel: "gpt-6.2-astra",
          runOptions: { sandbox: "workspace-write", network: "on" },
        }),
      ).ok,
    ).toBe(true);

    const lunaUltra = evaluateNativeRunPolicy(
      baseParams({
        cli: "codex",
        baseModel: "gpt-6-luna",
        runOptions: { effort: "ultra" },
      }),
    );
    expect(lunaUltra.ok).toBe(false);
    if (!lunaUltra.ok) {
      expect(lunaUltra.code).toBe("unsupported_effort");
    }
  });

  it("enforces Antigravity honest sandbox, network and per-model effort contracts", () => {
    for (const badSandbox of ["read-only", "danger-full-access"] as const) {
      const result = evaluateNativeRunPolicy(
        baseParams({
          cli: "agy",
          baseModel: "gemini-4-neon-high",
          runOptions: { sandbox: badSandbox },
        }),
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe("unsupported_sandbox");
      }
    }

    const agyNetOff = evaluateNativeRunPolicy(
      baseParams({
        cli: "agy",
        baseModel: "gemini-4-neon-high",
        runOptions: { network: "off" },
      }),
    );
    expect(agyNetOff.ok).toBe(false);
    if (!agyNetOff.ok) {
      expect(agyNetOff.code).toBe("unsupported_network");
    }

    expect(
      evaluateNativeRunPolicy(
        baseParams({
          cli: "agy",
          baseModel: "gemini-4-neon-high",
          runOptions: { effort: "xhigh" },
        }),
      ).ok,
    ).toBe(true);

    // Claude & Carbon on Antigravity do not offer xhigh; Orchestrator offers no effort levels.
    for (const [model, effort] of [
      ["claude-sonnet-5-5-high", "xhigh"],
      ["claude-opus-5-5-high", "xhigh"],
      ["gemini-4-carbon-high", "xhigh"],
      ["gemini-pro-orchestrator-neon", "low"],
      ["gemini-4-neon-high", "max"],
    ] as const) {
      const result = evaluateNativeRunPolicy(
        baseParams({
          cli: "agy",
          baseModel: model,
          runOptions: { effort },
        }),
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe("unsupported_effort");
      }
    }
  });

  it("enforces OpenCode honest contract and rejects unsupported sandbox/network/effort/model", () => {
    expect(getNativeCliCapabilities("open-code").supportedSandboxes).toEqual([
      "danger-full-access",
    ]);
    expect(getSupportedEffortsForModel("open-code", "openai/gpt-5")).toEqual(
      [],
    );

    const openCodeExplicit = evaluateNativeRunPolicy(
      baseParams({
        cli: "open-code",
        baseModel: "openai/gpt-5",
        runOptions: { sandbox: "danger-full-access", network: "on" },
      }),
    );
    expect(openCodeExplicit.ok).toBe(true);

    const openCodeBadModel = evaluateNativeRunPolicy(
      baseParams({
        cli: "open-code",
        baseModel: "gpt-5-without-provider",
        runOptions: { sandbox: "danger-full-access", network: "on" },
      }),
    );
    expect(openCodeBadModel.ok).toBe(false);
    if (!openCodeBadModel.ok) {
      expect(openCodeBadModel.code).toBe("invalid_model");
    }

    const openCodeEffort = evaluateNativeRunPolicy(
      baseParams({
        cli: "open-code",
        baseModel: "openai/gpt-5",
        runOptions: {
          sandbox: "danger-full-access",
          network: "on",
          effort: "low",
        },
      }),
    );
    expect(openCodeEffort.ok).toBe(false);
    if (!openCodeEffort.ok) {
      expect(openCodeEffort.code).toBe("unsupported_effort");
    }
  });
});

const claudeSettingsSchema = z.object({
  sandbox: z.object({
    enabled: z.boolean(),
    allowUnsandboxedCommands: z.boolean(),
    autoAllowBashIfSandboxed: z.boolean().optional(),
    network: z.object({ allowedDomains: z.array(z.string()) }),
    filesystem: z
      .object({
        allowWrite: z.array(z.string()),
        denyRead: z.array(z.string()),
      })
      .optional(),
  }),
});

const agyProbeSchema = z.object({
  argv: z.array(z.string()).optional(),
  message: z
    .object({
      method: z.string().optional(),
      params: z
        .object({
          configId: z.string().optional(),
          value: z.string().optional(),
        })
        .optional(),
    })
    .optional(),
});

describe("Claude launch spec, env scrubbing and claude-session hardening", () => {
  it("builds enforced Claude argv and 0o600 sandbox settings for read-only, workspace-write and danger-full-access", () => {
    const runDir = join(tempBase, "claude-run-spec");
    mkdirSync(runDir, { recursive: true, mode: 0o700 });
    const sessionId = crypto.randomUUID();
    const systemPromptFile = join(runDir, "system.md");

    const roPolicy = resolveNativeRunPolicy(
      baseParams({
        cli: "claude",
        runOptions: {
          workspace: "repo",
          sandbox: "read-only",
          network: "off",
          effort: "low",
          modelOverride: "claude-haiku-5-5",
        },
      }),
    );
    expect(roPolicy.success).toBe(true);
    if (roPolicy.success) {
      const launch = prepareClaudeNativeLaunch({
        policy: roPolicy.data,
        runDir,
        workspace: canonicalAllowedRepo,
        sessionId,
        systemPromptFile,
        budgetUsd: 0.5,
      });
      expect(launch.success).toBe(true);
      if (launch.success) {
        expect(launch.data.args).toContain("--restricted");
        expect(launch.data.args).toContain("--permission-mode");
        expect(
          launch.data.args[launch.data.args.indexOf("--permission-mode") + 1],
        ).toBe("plan");
        expect(
          launch.data.args[
            launch.data.args.indexOf("--permission-prompts") + 1
          ],
        ).toBe("none");
        expect(launch.data.args[launch.data.args.indexOf("--effort") + 1]).toBe(
          "low",
        );
        expect(launch.data.args[launch.data.args.indexOf("--model") + 1]).toBe(
          "claude-haiku-5-5",
        );
        expect(
          launch.data.args[launch.data.args.indexOf("--disallowedTools") + 1],
        ).toBe("Write,Edit,NotebookEdit,Bash,WebSearch,WebFetch");
        expect(launch.data.settingsFile).toBeDefined();
        if (launch.data.settingsFile) {
          if (process.platform !== "win32") {
            expect(statSync(launch.data.settingsFile).mode & 0o777).toBe(0o600);
          }
          const settings = claudeSettingsSchema.parse(
            JSON.parse(readFileSync(launch.data.settingsFile, "utf8")),
          );
          expect(settings.sandbox.enabled).toBe(true);
          expect(settings.sandbox.allowUnsandboxedCommands).toBe(false);
          expect(settings.sandbox.network.allowedDomains).toEqual([]);
          expect(settings.sandbox.filesystem?.allowWrite).toEqual([]);
        }
      }
    }

    const repoWritePolicy = resolveNativeRunPolicy(
      baseParams({
        cli: "claude",
        runOptions: {
          workspace: "repo",
          sandbox: "workspace-write",
          network: "off",
          effort: "high",
        },
      }),
    );
    expect(repoWritePolicy.success).toBe(true);
    if (repoWritePolicy.success) {
      const launch = prepareClaudeNativeLaunch({
        policy: repoWritePolicy.data,
        runDir,
        workspace: canonicalAllowedRepo,
        sessionId,
        systemPromptFile,
        budgetUsd: null,
      });
      expect(launch.success).toBe(true);
      if (launch.success) {
        expect(launch.data.args).not.toContain("--restricted");
        expect(
          launch.data.args[launch.data.args.indexOf("--permission-mode") + 1],
        ).toBe("acceptEdits");
        expect(
          launch.data.args[launch.data.args.indexOf("--disallowedTools") + 1],
        ).toBe("WebSearch,WebFetch");
        const settings = claudeSettingsSchema.parse(
          JSON.parse(readFileSync(launch.data.settingsFile ?? "", "utf8")),
        );
        expect(settings.sandbox.autoAllowBashIfSandboxed).toBe(true);
        expect(settings.sandbox.filesystem?.allowWrite).toEqual([
          canonicalAllowedRepo,
        ]);
      }
    }

    const dfaPolicy = resolveNativeRunPolicy(
      baseParams({
        cli: "claude",
        runOptions: { sandbox: "danger-full-access", network: "on" },
      }),
    );
    expect(dfaPolicy.success).toBe(true);
    if (dfaPolicy.success) {
      const launch = prepareClaudeNativeLaunch({
        policy: dfaPolicy.data,
        runDir,
        workspace: canonicalAllowedRepo,
        sessionId,
        systemPromptFile,
        budgetUsd: null,
      });
      expect(launch.success).toBe(true);
      if (launch.success) {
        expect(launch.data.settingsFile).toBeUndefined();
        expect(launch.data.args).toContain("--allow-dangerously-skip-permissions");
        expect(
          launch.data.args[launch.data.args.indexOf("--permission-mode") + 1],
        ).toBe("bypassPermissions");
      }
    }
  });

  it("scrubs host and server credentials from Claude and Codex/Agy subprocess environments", () => {
    const dirtyEnv: NodeJS.ProcessEnv = {
      HOME: "/home/tester",
      PATH: "/usr/bin",
      NODE_ENV: "production",
      ANTHROPIC_API_KEY: "sk-ant-secret",
      OPENAI_API_KEY: "sk-openai-secret",
      OPENROUTER_API_KEY: "sk-or-secret",
      DATABASE_URL: "postgres://secret",
      JWT_SECRET_KEY: "jwt-secret",
      AWS_SECRET_ACCESS_KEY: "aws-secret",
      FAKE_CLAUDE_ARGS_OUT: "/tmp/should-not-pass-in-prod",
    };

    const claudeEnv = buildClaudeProcessEnv({ baseEnv: dirtyEnv });
    expect(claudeEnv["ANTHROPIC_API_KEY"]).toBeUndefined();
    expect(claudeEnv["OPENAI_API_KEY"]).toBeUndefined();
    expect(claudeEnv["OPENROUTER_API_KEY"]).toBeUndefined();
    expect(claudeEnv["DATABASE_URL"]).toBeUndefined();
    expect(claudeEnv["JWT_SECRET_KEY"]).toBeUndefined();
    expect(claudeEnv["AWS_SECRET_ACCESS_KEY"]).toBeUndefined();
    expect(claudeEnv["FAKE_CLAUDE_ARGS_OUT"]).toBeUndefined();

    const cliEnv = buildNativeCliProcessEnv(dirtyEnv);
    expect(cliEnv["ANTHROPIC_API_KEY"]).toBeUndefined();
    expect(cliEnv["OPENAI_API_KEY"]).toBeUndefined();
    expect(cliEnv["OPENROUTER_API_KEY"]).toBeUndefined();
    expect(cliEnv["DATABASE_URL"]).toBeUndefined();
    expect(cliEnv["JWT_SECRET_KEY"]).toBeUndefined();
    expect(cliEnv["AWS_SECRET_ACCESS_KEY"]).toBeUndefined();
  });

  it("refuses path-traversal sessionIds in claude-session transcript helpers", () => {
    const configDir = join(tempBase, "claude-config");
    const previousConfig = process.env["CLAUDE_CONFIG_DIR"];
    process.env["CLAUDE_CONFIG_DIR"] = configDir;
    try {
      expect(
        resolveClaudeTranscriptPath(allowedRepo, "../../escape-id"),
      ).toBeNull();
      expect(
        claudeTranscriptMatches(allowedRepo, "../../escape-id", "cursor"),
      ).toBe(false);

      const badSeed = seedClaudeHistorySafe({
        workspace: allowedRepo,
        sessionId: "../../escape-id",
        cursor: null,
        model: "claude-sonnet-5-5",
        history: [{ role: "user", content: "hello" }],
      });
      expect(badSeed.success).toBe(false);

      appendClaudeHistory({
        workspace: allowedRepo,
        sessionId: "../../escape-id",
        cursor: null,
        model: "claude-sonnet-5-5",
        history: [{ role: "user", content: "hello" }],
      });
      expect(existsSync(join(configDir, "escape-id.jsonl"))).toBe(false);

      const goodId = crypto.randomUUID();
      const goodSeed = seedClaudeHistorySafe({
        workspace: allowedRepo,
        sessionId: goodId,
        cursor: null,
        model: "claude-sonnet-5-5",
        history: [{ role: "user", content: "synthetic hello" }],
      });
      expect(goodSeed.success).toBe(true);
      if (goodSeed.success && goodSeed.data.path) {
        expect(existsSync(goodSeed.data.path)).toBe(true);
      }
    } finally {
      if (previousConfig === undefined) {
        delete process.env["CLAUDE_CONFIG_DIR"];
      } else {
        process.env["CLAUDE_CONFIG_DIR"] = previousConfig;
      }
    }
  });
});

describe.skipIf(process.platform === "win32")(
  "fake-CLI wire enforcement via createEnforcedNativeCliRunner",
  () => {
    it("enforces Codex sandbox, network_access, effort, modelOverride and repo cwd on the JSON-RPC wire", async () => {
      const dir = mkdtempSync(join(tempBase, "fake-codex-"));
      const probeFile = join(dir, "codex-probe.jsonl");
      const bin = join(dir, "codex");
      writeFileSync(
        bin,
        `#!/usr/bin/env node
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
const probe = ${JSON.stringify(probeFile)};
const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\\n");
let threadId = "t-codex-1";
createInterface({ input: process.stdin }).on("line", (raw) => {
  const msg = JSON.parse(raw);
  appendFileSync(probe, JSON.stringify({ method: msg.method, params: msg.params }) + "\\n");
  if (msg.id === undefined) return;
  const reply = (result) => send({ id: msg.id, result });
  if (msg.method === "initialize") return reply({});
  if (msg.method === "config/read") return reply({ config: { mcp_servers: {} } });
  if (msg.method === "thread/start") return reply({ thread: { id: threadId } });
  if (msg.method === "turn/start") {
    reply({ turn: { id: "turn-1" } });
    send({ method: "turn/started", params: { threadId, turn: { id: "turn-1" } } });
    send({ method: "item/completed", params: { threadId, item: { type: "agentMessage", text: "ok", phase: "final_answer" } } });
    send({ method: "turn/completed", params: { threadId, turn: { id: "turn-1", status: "completed" } } });
    return;
  }
  reply({});
});
`,
      );
      chmodSync(bin, 0o700);
      const prevCodexBin = process.env["PCV_CODEX_BIN"];
      process.env["PCV_CODEX_BIN"] = bin;

      const codexProbeSchema = z.object({
        method: z.string(),
        params: z
          .object({
            cwd: z.string().optional(),
            model: z.string().optional(),
            sandbox: z.string().optional(),
            effort: z.string().optional(),
            config: z
              .object({
                model_reasoning_effort: z.string().optional(),
                sandbox_workspace_write: z
                  .object({
                    writable_roots: z.array(z.string()),
                    network_access: z.boolean(),
                  })
                  .optional(),
              })
              .optional(),
          })
          .optional(),
      });

      try {
        // 1. Rejected policy never spawns a process.
        const rejected = createEnforcedNativeCliRunner({
          cli: "codex",
          baseModel: "gpt-6.2-sol",
          prompt: "hello",
          system: "sys",
          scratchWorkspace: dir,
          workspaceRoot,
          runDir: dir,
          auth: localAdmin,
          runOptions: { sandbox: "read-only", network: "on" },
          instanceRepoRoot: allowedRepo,
          allowedRepoRoots: [allowedRepo],
          onEvent: () => undefined,
        });
        expect(rejected.success).toBe(false);
        expect(existsSync(probeFile)).toBe(false);

        // 2. read-only + repo + effort + modelOverride.
        const roRun = createEnforcedNativeCliRunner({
          cli: "codex",
          baseModel: "gpt-6.2-sol",
          prompt: "inspect",
          system: "sys",
          scratchWorkspace: dir,
          workspaceRoot,
          runDir: dir,
          auth: localAdmin,
          runOptions: {
            workspace: "repo",
            cwd: allowedSubdir,
            sandbox: "read-only",
            effort: "high",
            modelOverride: "gpt-6.2-astra",
          },
          instanceRepoRoot: allowedRepo,
          allowedRepoRoots: [allowedRepo],
          onEvent: () => undefined,
        });
        expect(roRun.success).toBe(true);
        if (roRun.success) {
          try {
            await roRun.data.runner.start();
            const res = await roRun.data.runner.result();
            expect(res.status).toBe("completed");
          } finally {
            await roRun.data.runner.close();
          }
        }

        // 3. workspace-write + network="on".
        const netOnRun = createEnforcedNativeCliRunner({
          cli: "codex",
          baseModel: "gpt-6.2-sol",
          prompt: "net",
          system: "sys",
          scratchWorkspace: dir,
          workspaceRoot,
          runDir: dir,
          auth: localAdmin,
          runOptions: {
            sandbox: "workspace-write",
            network: "on",
            effort: "low",
          },
          instanceRepoRoot: allowedRepo,
          allowedRepoRoots: [allowedRepo],
          onEvent: () => undefined,
        });
        expect(netOnRun.success).toBe(true);
        if (netOnRun.success) {
          try {
            await netOnRun.data.runner.start();
            const res = await netOnRun.data.runner.result();
            expect(res.status).toBe("completed");
          } finally {
            await netOnRun.data.runner.close();
          }
        }

        const frames = readFileSync(probeFile, "utf8")
          .trim()
          .split("\n")
          .map((line) => codexProbeSchema.parse(JSON.parse(line)));

        const threadStarts = frames.filter((f) => f.method === "thread/start");
        const turnStarts = frames.filter((f) => f.method === "turn/start");

        expect(threadStarts[0]?.params).toMatchObject({
          cwd: canonicalAllowedSubdir,
          model: "gpt-6.2-astra",
          sandbox: "read-only",
          config: { model_reasoning_effort: "high" },
        });
        expect(
          threadStarts[0]?.params?.config?.sandbox_workspace_write,
        ).toBeUndefined();
        expect(turnStarts[0]?.params?.effort).toBe("high");

        expect(threadStarts[1]?.params).toMatchObject({
          cwd: dir,
          model: "gpt-6.2-sol",
          sandbox: "workspace-write",
          config: {
            model_reasoning_effort: "low",
            sandbox_workspace_write: {
              writable_roots: [],
              network_access: true,
            },
          },
        });
        expect(turnStarts[1]?.params?.effort).toBe("low");
      } finally {
        if (prevCodexBin === undefined) {
          delete process.env["PCV_CODEX_BIN"];
        } else {
          process.env["PCV_CODEX_BIN"] = prevCodexBin;
        }
      }
    });

    it("enforces Antigravity thought_level, sandboxed=true and rejects unsupported policies before spawn", async () => {
      const dir = mkdtempSync(join(tempBase, "fake-agy-"));
      const probeFile = join(dir, "agy-probe.jsonl");
      const bin = join(dir, "agy");
      writeFileSync(
        bin,
        [
          "#!/bin/sh",
          `export AGY_PROBE_FILE="${probeFile}"`,
          "export AGY_FIXTURE_APPEND=1 AGY_FIXTURE_EMBEDDED=1",
          `exec node "${fakeAgy}" "$@"`,
          "",
        ].join("\n"),
        { mode: 0o700 },
      );
      const prevAgyBin = process.env["PCV_AGY_BIN"];
      process.env["PCV_AGY_BIN"] = bin;

      try {
        // Rejected policy does not spawn.
        const rejected = createEnforcedNativeCliRunner({
          cli: "agy",
          baseModel: "claude-sonnet-5-5-high",
          prompt: "hello",
          system: "sys",
          scratchWorkspace: dir,
          workspaceRoot,
          runDir: dir,
          auth: localAdmin,
          runOptions: { effort: "xhigh" },
          instanceRepoRoot: allowedRepo,
          allowedRepoRoots: [allowedRepo],
          onEvent: () => undefined,
        });
        expect(rejected.success).toBe(false);
        expect(existsSync(probeFile)).toBe(false);

        // Supported effort on Gemini 4 Neon + repo opt-in.
        const okRun = createEnforcedNativeCliRunner({
          cli: "agy",
          baseModel: "gemini-4-neon-high",
          prompt: "hello",
          system: "sys",
          scratchWorkspace: dir,
          workspaceRoot,
          runDir: dir,
          auth: localAdmin,
          runOptions: {
            workspace: "repo",
            effort: "medium",
          },
          instanceRepoRoot: allowedRepo,
          allowedRepoRoots: [allowedRepo],
          onEvent: () => undefined,
        });
        expect(okRun.success).toBe(true);
        if (okRun.success) {
          expect(okRun.data.workspace).toBe(canonicalAllowedRepo);
          try {
            await okRun.data.runner.start();
            const res = await okRun.data.runner.result();
            expect(res.status).toBe("completed");
          } finally {
            await okRun.data.runner.close();
          }
        }

        const lines = readFileSync(probeFile, "utf8")
          .trim()
          .split("\n")
          .map((line) => agyProbeSchema.parse(JSON.parse(line)));
        expect(lines[0]?.argv).toEqual([
          "acp",
          "--sandbox",
          "--disable-telemetry",
          "--include-default-customizations=false",
        ]);
        const setConfig = lines.find(
          (entry) => entry.message?.method === "session/set_config_option",
        );
        expect(setConfig?.message?.params).toMatchObject({
          configId: "thought_level",
          value: "medium",
        });

        // CLI mismatch rejected cleanly without throwing.
        const claudePolicy = resolveNativeRunPolicy(baseParams({ cli: "claude" }));
        expect(claudePolicy.success).toBe(true);
        if (claudePolicy.success) {
          const mismatch = createNativeCliRunnerForPolicy({
            cli: "agy",
            policy: claudePolicy.data,
            prompt: "hi",
            system: "sys",
            workspace: dir,
            runDir: dir,
            onEvent: () => undefined,
          });
          expect(mismatch.success).toBe(false);
        }
      } finally {
        if (prevAgyBin === undefined) {
          delete process.env["PCV_AGY_BIN"];
        } else {
          process.env["PCV_AGY_BIN"] = prevAgyBin;
        }
      }
    });
  },
);
