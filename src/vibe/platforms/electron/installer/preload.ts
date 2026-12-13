/**
 * next-vibe desktop installer: preload bridge.
 *
 * Exposes `window.vibeInstaller` (see protocol.ts) to the sandboxed renderer.
 * Compiled to CommonJS because sandboxed preloads cannot be ES modules.
 */

import type { IpcRendererEvent } from "electron";
import { contextBridge, ipcRenderer } from "electron";

import type {
  AccountCheckResult,
  ActionResult,
  ConfigureRequest,
  ConnectAccountRequest,
  FolderCheck,
  GhCode,
  GhCreateRequest,
  GhCreateResult,
  GhStatus,
  InstallerBridge,
  InstallerInfo,
  InstallState,
  LogLine,
  PickFolderRequest,
  ProviderKeyCheckRequest,
  ProviderKeyCheckResult,
  ResetPasswordRequest,
  RunRequest,
  RunResult,
} from "./protocol";
import { INSTALLER_CHANNELS } from "./protocol";

interface InstallerEventPayloads {
  [INSTALLER_CHANNELS.log]: LogLine;
  [INSTALLER_CHANNELS.state]: InstallState;
  [INSTALLER_CHANNELS.ghCode]: GhCode;
}

function subscribe<TChannel extends keyof InstallerEventPayloads>(
  channel: TChannel,
  handler: (payload: InstallerEventPayloads[TChannel]) => void,
): () => void {
  const listener = (
    ...args: [IpcRendererEvent, InstallerEventPayloads[TChannel]]
  ): void => {
    handler(args[1]);
  };
  ipcRenderer.on(channel, listener);
  return (): void => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const bridge: InstallerBridge = {
  info: (): Promise<InstallerInfo> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.info),
  pickFolder: (request: PickFolderRequest): Promise<string | null> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.pickFolder, request),
  checkFolder: (dir: string): Promise<FolderCheck> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.checkFolder, dir),
  run: (request: RunRequest): Promise<RunResult> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.run, request),
  onLog: (handler: (line: LogLine) => void): (() => void) =>
    subscribe(INSTALLER_CHANNELS.log, handler),
  onState: (handler: (state: InstallState) => void): (() => void) =>
    subscribe(INSTALLER_CHANNELS.state, handler),
  ghStatus: (): Promise<GhStatus> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.ghStatus),
  ghInstall: (): Promise<ActionResult> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.ghInstall),
  ghLogin: (): Promise<ActionResult> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.ghLogin),
  ghCancel: (): Promise<void> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.ghCancel),
  onGhCode: (handler: (code: GhCode) => void): (() => void) =>
    subscribe(INSTALLER_CHANNELS.ghCode, handler),
  ghCreate: (request: GhCreateRequest): Promise<GhCreateResult> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.ghCreate, request),
  configure: (request: ConfigureRequest): Promise<ActionResult> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.configure, request),
  connectAccount: (request: ConnectAccountRequest): Promise<ActionResult> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.connectAccount, request),
  checkAccount: (request: ConnectAccountRequest): Promise<AccountCheckResult> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.checkAccount, request),
  checkProviderKey: (
    request: ProviderKeyCheckRequest,
  ): Promise<ProviderKeyCheckResult> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.checkProviderKey, request),
  stopServer: (installDir: string): Promise<ActionResult> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.stopServer, installDir),
  serverRunning: (installDir: string): Promise<boolean> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.serverRunning, installDir),
  cancelRun: (): Promise<boolean> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.cancelRun),
  removePartial: (installDir: string): Promise<ActionResult> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.removePartial, installDir),
  getAutostart: (): Promise<boolean> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.getAutostart),
  setAutostart: (enabled: boolean): Promise<boolean> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.setAutostart, enabled),
  pullUpdates: (installDir: string): Promise<ActionResult> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.pullUpdates, installDir),
  resetPassword: (request: ResetPasswordRequest): Promise<ActionResult> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.resetPassword, request),
  openUrl: (url: string): Promise<void> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.openUrl, url),
  openFolder: (dir: string): Promise<void> =>
    ipcRenderer.invoke(INSTALLER_CHANNELS.openFolder, dir),
  quit: (): Promise<void> => ipcRenderer.invoke(INSTALLER_CHANNELS.quit),
};

contextBridge.exposeInMainWorld("vibeInstaller", bridge);
