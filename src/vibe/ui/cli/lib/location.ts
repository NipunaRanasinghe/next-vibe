import { execSync } from "node:child_process";

import type { EndpointLogger } from "../../../logger/types";

function openSystemUrl(url: string): void {
  try {
    const platform = process.platform;
    if (platform === "darwin") {
      execSync(`open "${url}"`, { stdio: "ignore" });
    } else if (platform === "win32") {
      execSync(`cmd /c start "" "${url}"`, { stdio: "ignore" });
    } else {
      execSync(`xdg-open "${url}"`, { stdio: "ignore" });
    }
  } catch {
    // silent
  }
}

export function getCurrentUrl(): string {
  return "";
}

export function getCurrentOrigin(): string {
  return "";
}

export function getCurrentPathname(): string {
  return "/";
}

export function getCurrentSearch(): string {
  return "";
}

export function getCurrentHostname(): string {
  return "";
}

export function getCurrentProtocol(): string {
  return "http:";
}

export function getCurrentHost(): string {
  return "localhost";
}

export function openUrl(url: string): void {
  openSystemUrl(url);
}

export const openInNewTab: (url: string, logger: EndpointLogger) => void = (
  url: string,
): void => {
  openSystemUrl(url);
};

export function assignUrl(url: string): void {
  openSystemUrl(url);
}

export function reloadPage(): void {
  // no-op in terminal
}

export const silentPushState: (url: string) => void = (): void => undefined;

export const silentReplaceState: (url: string) => void = (): void => undefined;

/** history.state key holding the widget navigation stack (JSON string). */
export const HISTORY_NAV_STATE_KEY = "__vibeNav";

export function getHistoryNavState(): string | null {
  return null;
}

export const historyGo: (delta: number) => void = (): void => undefined;

export function historyBack(): void {
  // no-op in terminal
}

export function replaceUrl(url: string): void {
  openSystemUrl(url);
}

export const openWithTarget: (
  url: string,
  target: string,
  logger: EndpointLogger,
) => void = (url: string): void => {
  openSystemUrl(url);
};
