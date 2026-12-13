/**
 * Optional private GitHub copy.
 *
 * GitHub does not allow a private fork of a public repository, so the private
 * copy is a new private repository: clone upstream, create the repo with the
 * GitHub CLI, keep upstream as `upstream`, point `origin` at the private repo
 * and push. When `gh` is missing it is downloaded into the installer's own
 * user-data folder (no admin rights). Tokens stay inside gh's own store.
 */

/* eslint-disable i18next/no-literal-string */
// Main process only: command lines and release asset names, no user-facing text.

import type { ChildProcess } from "node:child_process";
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { z } from "zod";

import type {
  ActionResult,
  GhCode,
  GhCreateRequest,
  GhCreateResult,
  GhStatus,
  LogLine,
} from "./protocol";
import { childEnv, spawnLogged } from "./runner";

const UPSTREAM_REPO_URL = "https://github.com/techfreaque/next-vibe.git";
const GITHUB_DEVICE_URL = "https://github.com/login/device";
const DEVICE_CODE_PATTERN = /\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/;
const REPO_NAME_PATTERN = /^[a-zA-Z0-9._-]{1,100}$/;
const LOGIN_TIMEOUT_MS = 15 * 60 * 1000;

const releaseSchema = z.object({
  assets: z.array(
    z.object({ name: z.string(), browser_download_url: z.string() }),
  ),
});

interface ExecResult {
  ok: boolean;
  stdout: string;
  stderr: string;
}

function exec(
  file: string,
  args: string[],
  cwd: string,
  extraEnv: Record<string, string> = {},
): Promise<ExecResult> {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      {
        cwd,
        env: { ...childEnv(), ...extraEnv },
        windowsHide: true,
        timeout: 60_000,
      },
      (error, stdout, stderr) => {
        resolve({
          ok: !error,
          stdout: stdout.trim(),
          stderr: stderr.trim(),
        });
      },
    );
  });
}

function findFile(dir: string, fileName: string): string | null {
  if (!existsSync(dir)) {
    return null;
  }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = findFile(full, fileName);
      if (nested) {
        return nested;
      }
    } else if (entry.name === fileName) {
      return full;
    }
  }
  return null;
}

function fail(error: string): GhCreateResult {
  return { ok: false, error, repoUrl: "" };
}

export class GithubHelper {
  private loginProcess: ChildProcess | null = null;

  constructor(
    private readonly toolsDir: string,
    private readonly onLog: (line: LogLine) => void,
  ) {}

  private ghFileName(): string {
    return process.platform === "win32" ? "gh.exe" : "gh";
  }

  /** gh from PATH, or the copy this installer downloaded. */
  private async ghPath(): Promise<string | null> {
    const fromPath = await exec("gh", ["--version"], this.toolsDir);
    if (fromPath.ok) {
      return "gh";
    }
    return findFile(path.join(this.toolsDir, "gh"), this.ghFileName());
  }

  async status(): Promise<GhStatus> {
    mkdirSync(this.toolsDir, { recursive: true });
    const gh = await this.ghPath();
    if (!gh) {
      return { installed: false, loggedIn: false, user: "" };
    }
    const user = await exec(
      gh,
      ["api", "user", "--jq", ".login"],
      this.toolsDir,
    );
    return {
      installed: true,
      loggedIn: user.ok && user.stdout.length > 0,
      user: user.ok ? user.stdout : "",
    };
  }

  private assetPattern(): RegExp | null {
    const arm = process.arch === "arm64";
    if (process.platform === "linux") {
      return arm ? /_linux_arm64\.tar\.gz$/ : /_linux_amd64\.tar\.gz$/;
    }
    if (process.platform === "darwin") {
      return arm
        ? /_macOS_(arm64|universal)\.zip$/
        : /_macOS_(amd64|universal)\.zip$/;
    }
    if (process.platform === "win32") {
      return arm ? /_windows_arm64\.zip$/ : /_windows_amd64\.zip$/;
    }
    return null;
  }

  /** Downloads the GitHub CLI release for this OS into the tools folder. */
  async install(): Promise<ActionResult> {
    const pattern = this.assetPattern();
    if (!pattern) {
      return { ok: false, error: "unsupported platform" };
    }
    try {
      this.onLog({ text: "Downloading GitHub CLI...", isError: false });
      // oxlint-disable-next-line restricted/no-raw-fetch -- external API (GitHub releases)
      const releaseRes = await fetch(
        "https://api.github.com/repos/cli/cli/releases/latest",
        { headers: { Accept: "application/vnd.github+json" } },
      );
      if (!releaseRes.ok) {
        return { ok: false, error: `GitHub API ${releaseRes.status}` };
      }
      const release = releaseSchema.safeParse(await releaseRes.json());
      const asset = release.success
        ? release.data.assets.find((item) => pattern.test(item.name))
        : undefined;
      if (!asset) {
        return { ok: false, error: "no GitHub CLI build for this system" };
      }
      const targetDir = path.join(this.toolsDir, "gh");
      mkdirSync(targetDir, { recursive: true });
      const archive = path.join(this.toolsDir, asset.name);
      // oxlint-disable-next-line restricted/no-raw-fetch -- external API (GitHub releases)
      const download = await fetch(asset.browser_download_url);
      if (!download.ok) {
        return { ok: false, error: `download ${download.status}` };
      }
      writeFileSync(archive, Buffer.from(await download.arrayBuffer()));
      const extract = asset.name.endsWith(".tar.gz")
        ? await exec("tar", ["-xzf", archive, "-C", targetDir], this.toolsDir)
        : process.platform === "darwin"
          ? await exec("ditto", ["-x", "-k", archive, targetDir], this.toolsDir)
          : await exec("tar", ["-xf", archive, "-C", targetDir], this.toolsDir);
      if (!extract.ok) {
        return { ok: false, error: extract.stderr || "extract failed" };
      }
      const gh = findFile(targetDir, this.ghFileName());
      if (!gh) {
        return { ok: false, error: "gh binary missing in archive" };
      }
      this.onLog({ text: `GitHub CLI ready: ${gh}`, isError: false });
      return { ok: true, error: "" };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Starts the gh device login. Sends the one-time code as soon as gh prints
   * it, resolves once the user approved it on github.com (or it failed).
   */
  async login(onCode: (code: GhCode) => void): Promise<ActionResult> {
    const gh = await this.ghPath();
    if (!gh) {
      return { ok: false, error: "gh missing" };
    }
    this.loginProcess?.kill();
    return new Promise((resolve) => {
      // gh opens no browser: the installer shows the code and its own button.
      const noBrowser = process.platform === "win32" ? "cmd /c rem" : "true";
      const proc = spawn(
        gh,
        [
          "auth",
          "login",
          "--hostname",
          "github.com",
          "--git-protocol",
          "https",
          "--web",
        ],
        {
          cwd: this.toolsDir,
          env: { ...childEnv(), BROWSER: noBrowser, GH_BROWSER: noBrowser },
          stdio: ["pipe", "pipe", "pipe"],
          windowsHide: true,
        },
      );
      this.loginProcess = proc;
      proc.stdin?.write("\n");
      let sentCode = false;
      const onChunk = (chunk: Buffer): void => {
        const match = DEVICE_CODE_PATTERN.exec(chunk.toString("utf-8"));
        if (match?.[1] && !sentCode) {
          sentCode = true;
          onCode({ code: match[1], url: GITHUB_DEVICE_URL });
        }
      };
      proc.stdout?.on("data", onChunk);
      proc.stderr?.on("data", onChunk);
      const timer = setTimeout(() => {
        proc.kill();
      }, LOGIN_TIMEOUT_MS);
      proc.on("error", (error) => {
        clearTimeout(timer);
        resolve({ ok: false, error: error.message });
      });
      proc.on("close", (code) => {
        clearTimeout(timer);
        this.loginProcess = null;
        resolve({ ok: code === 0, error: code === 0 ? "" : `gh exit ${code}` });
      });
    });
  }

  cancelLogin(): void {
    this.loginProcess?.kill();
    this.loginProcess = null;
  }

  /** Creates (or reuses) the private repo, rewires remotes and pushes. */
  async createPrivateCopy(request: GhCreateRequest): Promise<GhCreateResult> {
    if (!REPO_NAME_PATTERN.test(request.name)) {
      return fail("invalid repository name");
    }
    const gh = await this.ghPath();
    if (!gh) {
      return fail("gh missing");
    }
    const cwd = request.installDir;
    const owner = await exec(gh, ["api", "user", "--jq", ".login"], cwd);
    if (!owner.ok || !owner.stdout) {
      return fail("not signed in to GitHub");
    }
    const slug = `${owner.stdout}/${request.name}`;
    const repoUrl = `https://github.com/${slug}.git`;
    const existing = await exec(
      gh,
      ["repo", "view", slug, "--json", "name"],
      cwd,
    );
    if (!existing.ok) {
      this.onLog({
        text: `Creating private repository ${slug}`,
        isError: false,
      });
      const created = await exec(
        gh,
        [
          "repo",
          "create",
          request.name,
          "--private",
          "--description",
          "My private next-vibe instance",
        ],
        cwd,
      );
      if (!created.ok) {
        return fail(created.stderr || "gh repo create failed");
      }
    } else {
      this.onLog({ text: `Reusing repository ${slug}`, isError: false });
    }

    const origin = await exec("git", ["remote", "get-url", "origin"], cwd);
    const upstream = await exec("git", ["remote", "get-url", "upstream"], cwd);
    if (!upstream.ok) {
      const upstreamUrl =
        origin.ok && origin.stdout.includes("techfreaque/next-vibe")
          ? origin.stdout
          : UPSTREAM_REPO_URL;
      await exec("git", ["remote", "add", "upstream", upstreamUrl], cwd);
    }
    await exec(
      "git",
      origin.ok
        ? ["remote", "set-url", "origin", repoUrl]
        : ["remote", "add", "origin", repoUrl],
      cwd,
    );
    await exec(gh, ["auth", "setup-git"], cwd);

    this.onLog({ text: `Pushing to ${repoUrl}`, isError: false });
    const { done } = spawnLogged(
      "git",
      ["push", "--progress", "-u", "origin", "HEAD"],
      { cwd, env: childEnv() },
      this.onLog,
    );
    const code = await done;
    if (code !== 0) {
      return fail("git push failed");
    }
    return { ok: true, error: "", repoUrl };
  }
}
