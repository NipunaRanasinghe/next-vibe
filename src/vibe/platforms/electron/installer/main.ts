/**
 * next-vibe desktop installer: Electron main process.
 *
 * A small window with a step-by-step UI (renderer/). All install work runs
 * through the bundled install.sh / install.ps1 (see runner.ts), so the
 * terminal installer and this app share one idempotent, resumable flow.
 */

/* eslint-disable i18next/no-literal-string */
// Main process: window plumbing only, every visible string lives in the renderer i18n.

import {
  accessSync,
  constants,
  existsSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { IpcMainInvokeEvent } from "electron";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeImage,
  nativeTheme,
  shell,
} from "electron";
import { z } from "zod";

import { AUTOSTART_FLAG, isAutostartEnabled, setAutostart } from "./autostart";
import {
  checkInstallerProviderKey,
  checkUnbottledAccount,
  connectUnbottledAccount,
  hasConfiguredEnv,
  pullUpdates,
  writeAdminPassword,
  writeConfiguration,
} from "./configure";
import { GithubHelper } from "./github";
import type {
  ActionResult,
  ConfigureRequest,
  ConnectAccountRequest,
  FolderCheck,
  GhCode,
  GhCreateRequest,
  InstallerInfo,
  InstallState,
  LogLine,
  OsPlatform,
  PickFolderRequest,
  ProviderKeyCheckRequest,
  ResetPasswordRequest,
  RunRequest,
} from "./protocol";
import { INSTALLER_CHANNELS } from "./protocol";
import { isServerRunning, ScriptRunner, stopServer } from "./runner";
import { findExistingInstall, isNextVibeCheckout } from "./state-file";

app.setName("unbottled.ai Installer");
if (process.platform === "linux") {
  app.commandLine.appendSwitch("ozone-platform-hint", "auto");
}

const here = path.dirname(fileURLToPath(import.meta.url));

/** Bundled install scripts: extraResources when packaged, repo scripts in dev. */
function scriptsDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "install");
  }
  return path.resolve(here, "..", "..", "..", "..", "..", "scripts", "install");
}

function osPlatform(): OsPlatform {
  if (
    process.platform === "linux" ||
    process.platform === "darwin" ||
    process.platform === "win32"
  ) {
    return process.platform;
  }
  return "other";
}

function expandHome(dir: string): string {
  if (dir === "~") {
    return os.homedir();
  }
  if (dir.startsWith("~/") || dir.startsWith("~\\")) {
    return path.join(os.homedir(), dir.slice(2));
  }
  return dir;
}

function checkFolder(input: string): FolderCheck {
  const dir = path.resolve(expandHome(input.trim() || "."));
  if (!existsSync(dir)) {
    let parent = path.dirname(dir);
    while (!existsSync(parent) && path.dirname(parent) !== parent) {
      parent = path.dirname(parent);
    }
    try {
      accessSync(parent, constants.W_OK);
      return { path: dir, kind: "new", configured: false };
    } catch {
      return { path: dir, kind: "unwritable", configured: false };
    }
  }
  if (!statSync(dir).isDirectory()) {
    return { path: dir, kind: "file", configured: false };
  }
  if (isNextVibeCheckout(dir)) {
    return { path: dir, kind: "checkout", configured: hasConfiguredEnv(dir) };
  }
  if (readdirSync(dir).length > 0) {
    return { path: dir, kind: "occupied", configured: false };
  }
  try {
    accessSync(dir, constants.W_OK);
    return { path: dir, kind: "empty", configured: false };
  } catch {
    return { path: dir, kind: "unwritable", configured: false };
  }
}

let mainWindow: BrowserWindow | null = null;

type OutgoingPayload = LogLine | InstallState | GhCode;

function send(channel: string, payload: OutgoingPayload): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function sendLog(line: LogLine): void {
  send(INSTALLER_CHANNELS.log, line);
}

interface InstallerInvokeArgs {
  [INSTALLER_CHANNELS.info]: undefined;
  [INSTALLER_CHANNELS.pickFolder]: PickFolderRequest;
  [INSTALLER_CHANNELS.checkFolder]: string;
  [INSTALLER_CHANNELS.run]: RunRequest;
  [INSTALLER_CHANNELS.ghStatus]: undefined;
  [INSTALLER_CHANNELS.ghInstall]: undefined;
  [INSTALLER_CHANNELS.ghLogin]: undefined;
  [INSTALLER_CHANNELS.ghCancel]: undefined;
  [INSTALLER_CHANNELS.ghCreate]: GhCreateRequest;
  [INSTALLER_CHANNELS.configure]: ConfigureRequest;
  [INSTALLER_CHANNELS.connectAccount]: ConnectAccountRequest;
  [INSTALLER_CHANNELS.checkAccount]: ConnectAccountRequest;
  [INSTALLER_CHANNELS.checkProviderKey]: ProviderKeyCheckRequest;
  [INSTALLER_CHANNELS.stopServer]: string;
  [INSTALLER_CHANNELS.serverRunning]: string;
  [INSTALLER_CHANNELS.cancelRun]: undefined;
  [INSTALLER_CHANNELS.removePartial]: string;
  [INSTALLER_CHANNELS.getAutostart]: undefined;
  [INSTALLER_CHANNELS.setAutostart]: boolean;
  [INSTALLER_CHANNELS.pullUpdates]: string;
  [INSTALLER_CHANNELS.resetPassword]: ResetPasswordRequest;
  [INSTALLER_CHANNELS.openUrl]: string;
  [INSTALLER_CHANNELS.openFolder]: string;
  [INSTALLER_CHANNELS.quit]: undefined;
}

/** ipcMain.handle with a single typed argument (the event is not needed). */
function handle<TChannel extends keyof InstallerInvokeArgs, TResult>(
  channel: TChannel,
  fn: (arg: InstallerInvokeArgs[TChannel]) => TResult | Promise<TResult>,
): void {
  ipcMain.handle(
    channel,
    (...args: [IpcMainInvokeEvent, InstallerInvokeArgs[TChannel]]) =>
      fn(args[1]),
  );
}

const runner = new ScriptRunner(scriptsDir());
const github = new GithubHelper(
  path.join(app.getPath("userData"), "tools"),
  sendLog,
);

async function pickFolder(request: PickFolderRequest): Promise<string | null> {
  const options = {
    title: request.title,
    defaultPath: request.current || os.homedir(),
    properties: ["openDirectory" as const, "createDirectory" as const],
  };
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options);
  return result.canceled ? null : (result.filePaths[0] ?? null);
}

function registerIpc(): void {
  handle(INSTALLER_CHANNELS.info, async (): Promise<InstallerInfo> => ({
    repoSizeMb: await repoSizeMb(),
    platform: osPlatform(),
    arch: process.arch,
    osLocale: app.getLocale(),
    defaultDir: path.join(os.homedir(), "unbottled.ai"),
    prefersDark: nativeTheme.shouldUseDarkColors,
    appVersion: app.getVersion(),
    existing: findExistingInstall(),
  }));
  handle(INSTALLER_CHANNELS.pickFolder, pickFolder);
  handle(INSTALLER_CHANNELS.checkFolder, checkFolder);
  handle(INSTALLER_CHANNELS.run, (request: RunRequest) =>
    runner.run(request, {
      onLog: sendLog,
      onState: (state) => {
        send(INSTALLER_CHANNELS.state, state);
      },
    }),
  );
  handle(INSTALLER_CHANNELS.ghStatus, () => github.status());
  handle(INSTALLER_CHANNELS.ghInstall, () => github.install());
  handle(INSTALLER_CHANNELS.ghLogin, () =>
    github.login((code) => {
      send(INSTALLER_CHANNELS.ghCode, code);
    }),
  );
  handle(INSTALLER_CHANNELS.ghCancel, (): void => {
    github.cancelLogin();
  });
  handle(INSTALLER_CHANNELS.ghCreate, (request: GhCreateRequest) =>
    github.createPrivateCopy(request),
  );
  handle(INSTALLER_CHANNELS.configure, writeConfiguration);
  handle(INSTALLER_CHANNELS.connectAccount, (request: ConnectAccountRequest) =>
    connectUnbottledAccount(request, sendLog),
  );
  handle(INSTALLER_CHANNELS.checkAccount, checkUnbottledAccount);
  handle(INSTALLER_CHANNELS.checkProviderKey, checkInstallerProviderKey);
  handle(INSTALLER_CHANNELS.stopServer, stopServer);
  handle(INSTALLER_CHANNELS.serverRunning, isServerRunning);
  handle(INSTALLER_CHANNELS.cancelRun, () => runner.cancel());
  handle(INSTALLER_CHANNELS.removePartial, removePartialCheckout);
  handle(INSTALLER_CHANNELS.getAutostart, isAutostartEnabled);
  handle(INSTALLER_CHANNELS.setAutostart, setAutostart);
  handle(INSTALLER_CHANNELS.pullUpdates, (dir: string) =>
    pullUpdates(dir, sendLog),
  );
  handle(INSTALLER_CHANNELS.resetPassword, writeAdminPassword);
  handle(INSTALLER_CHANNELS.openUrl, async (url: string): Promise<void> => {
    // Automated UI tests set this so no real browser window opens.
    if (process.env["VIBE_INSTALLER_NO_OPEN"] === "1") {
      sendLog({ text: `open ${url}`, isError: false });
      return;
    }
    if (/^https?:\/\//.test(url)) {
      await shell.openExternal(url);
    }
  });
  handle(INSTALLER_CHANNELS.openFolder, async (dir: string): Promise<void> => {
    if (existsSync(dir)) {
      await shell.openPath(dir);
    }
  });
  handle(INSTALLER_CHANNELS.quit, (): void => {
    github.cancelLogin();
    app.quit();
  });
}

const FALLBACK_REPO_MB = 1150;
const repoSizeSchema = z.object({ size: z.number() });

/** Size of the repository download in MB (GitHub reports KB). */
async function repoSizeMb(): Promise<number> {
  try {
    // oxlint-disable-next-line restricted/no-raw-fetch -- external API (GitHub repository size)
    const response = await fetch(
      "https://api.github.com/repos/techfreaque/next-vibe",
      {
        headers: { Accept: "application/vnd.github+json" },
        signal: AbortSignal.timeout(4000),
      },
    );
    const parsed = repoSizeSchema.safeParse(await response.json());
    return parsed.success
      ? Math.max(1, Math.round(parsed.data.size / 1024))
      : FALLBACK_REPO_MB;
  } catch {
    return FALLBACK_REPO_MB;
  }
}

/**
 * Login autostart: start the server of the finished install, no window.
 * The script reuses a server that is already running for that folder.
 */
async function autostartServer(): Promise<void> {
  const existing = findExistingInstall();
  if (!existing) {
    return;
  }
  await runner.run(
    { installDir: existing.installDir, steps: ["server"], port: existing.port },
    {
      onLog: () => undefined,
      onState: () => undefined,
    },
  );
}

/**
 * Removes a cancelled, half-finished download. Only for a folder that holds
 * nothing but that download (the renderer calls it only for folders that were
 * new or empty when setup started), never the home directory itself.
 */
function removePartialCheckout(dir: string): ActionResult {
  const target = path.resolve(dir);
  const home = os.homedir();
  if (target === home || target === path.parse(target).root) {
    return { ok: false, error: "refused" };
  }
  if (!existsSync(target)) {
    return { ok: true, error: "" };
  }
  try {
    rmSync(target, { recursive: true, force: true });
    return { ok: true, error: "" };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function createWindow(): void {
  const iconPath = path.join(here, "..", "assets", "icon.png");
  const icon = existsSync(iconPath)
    ? nativeImage.createFromPath(iconPath)
    : undefined;
  const win = new BrowserWindow({
    width: 1040,
    height: 720,
    minWidth: 880,
    minHeight: 640,
    show: false,
    icon,
    title: "unbottled.ai Installer",
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#0c0f17" : "#f7f8fb",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(here, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setMenuBarVisibility(false);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith("file://")) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });
  win.once("ready-to-show", () => {
    win.show();
  });
  void win.loadFile(path.join(here, "renderer", "index.html"));
  mainWindow = win;
  win.on("closed", () => {
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }
  });
  void (async (): Promise<void> => {
    await app.whenReady();
    if (process.argv.includes(AUTOSTART_FLAG)) {
      await autostartServer();
      app.quit();
      return;
    }
    registerIpc();
    createWindow();
  })();
  app.on("window-all-closed", () => {
    github.cancelLogin();
    app.quit();
  });
}
