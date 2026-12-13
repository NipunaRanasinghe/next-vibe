import type { IncomingMessage, Server, ServerResponse } from "node:http";

import {
  isRendererWarmupRequest,
  RENDERER_WARMUP_HEADER,
  RENDERER_WARMUP_PATHS,
  rendererWarmupMethod,
} from "../renderer-warmup-token";

interface WarmupRequest {
  startedAt: number;
  endedAt?: number;
}

type WarmupPath = (typeof RENDERER_WARMUP_PATHS)[number];

declare global {
  /**
   * HTTP servers the production renderer opened, filled by
   * ./renderer-listeners.preload.ts. Undefined when the preload did not run
   * (Node, `vibe dev`).
   */
  var __vibeRendererListeners: Set<Server> | undefined;
  var __vibeRendererWarmup: Map<WarmupPath, WarmupRequest> | undefined;
}

/** Capture named startup work before Next enters its first route import. */
export function recordRendererWarmupRequest(
  request: IncomingMessage,
  response: ServerResponse,
): void {
  const token = request.headers[RENDERER_WARMUP_HEADER];
  if (typeof token !== "string" || !isRendererWarmupRequest(token)) {
    return;
  }
  const path = RENDERER_WARMUP_PATHS.find((entry) => entry === request.url);
  if (!path || request.method !== rendererWarmupMethod(path)) {
    return;
  }
  const interval: WarmupRequest = { startedAt: Date.now() };
  globalThis.__vibeRendererWarmup ??= new Map();
  globalThis.__vibeRendererWarmup.set(path, interval);
  const settle = (): void => {
    interval.endedAt ??= Date.now();
  };
  response.once("finish", settle);
  response.once("close", settle);
}

export function rendererWarmupDuring(
  startedAt: number,
  endedAt: number,
): string {
  return [...(globalThis.__vibeRendererWarmup ?? [])]
    .filter(
      ([, interval]) =>
        interval.startedAt <= endedAt &&
        (interval.endedAt === undefined || interval.endedAt >= startedAt),
    )
    .map(([path]) => path)
    .join(", ");
}

/**
 * Stop accepting new connections on every HTTP server the renderer preload
 * recorded. In-flight requests and open streams continue. Returns the number
 * of servers closed, or null when this process has no recorded listeners.
 */
export function closeRecordedListeners(): number | null {
  const recorded = globalThis.__vibeRendererListeners;
  if (recorded === undefined) {
    return null;
  }
  let closed = 0;
  for (const server of recorded) {
    if (server.listening) {
      server.close();
      closed++;
    }
  }
  return closed;
}
