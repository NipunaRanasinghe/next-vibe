import {
  RENDERER_WARMUP_HEADER,
  RENDERER_WARMUP_PATHS,
  rendererWarmupMethod,
} from "../renderer-warmup-token";

/**
 * Warm the Next.js renderer before this node binds its public proxy.
 *
 * The proxy (and with it `/_ha/ready`, the edge admission and DNS) opens only
 * after this returns, so a node never takes traffic while its first real
 * requests still compile or load their module graphs. Prod 2026-12-11: the
 * first chat message after every deploy froze the renderer 7.7-14 s (the
 * endpoint registry compiling on its first call) while the node was the only
 * one serving, and the edge shed anonymous pages.
 *
 * The requests go straight to the renderer's loopback port with a monitor
 * user agent; cookies the renderer sets are sent back on later requests.
 * Page GETs and unimplemented API methods load the modules without writing a
 * lead or running an API handler. Each
 * request carries this boot's warm-up token (../renderer-warmup-token.ts):
 * checks meant for outside probes skip it explicitly instead of logging our
 * own unimplemented methods on API routes as probes.
 */

export const RENDERER_WARMUP_USER_AGENT =
  "unbottled-renderer-warmup-bot/1 monitor";

/**
 * Liveness bound per request: a renderer that does not answer within this is
 * wedged, not warming. Reported as a failed step; the caller then opens the
 * proxy and the renderer watchdog owns the rest.
 */
const WARMUP_REQUEST_DEADLINE_MS = 120_000;

export interface RendererWarmupStep {
  path: string;
  status: number | null;
  ms: number;
  error?: string;
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** Fold `Set-Cookie` answers into one `Cookie` header value (name=value only). */
export function mergeCookies(
  jar: Map<string, string>,
  setCookies: readonly string[],
): string {
  for (const header of setCookies) {
    const pair = header.split(";", 1)[0] ?? "";
    const eq = pair.indexOf("=");
    if (eq > 0) {
      jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }
  return [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
}

export async function warmRenderer(options: {
  baseUrl: string;
  /** This boot's warm-up token, sent in {@link RENDERER_WARMUP_HEADER}. */
  token: string;
  paths?: readonly string[];
  fetchImpl?: FetchLike;
}): Promise<RendererWarmupStep[]> {
  const fetchImpl: FetchLike =
    options.fetchImpl ??
    ((url, init) =>
      // oxlint-disable-next-line restricted/no-raw-fetch -- pre-proxy loopback warm-up of this node's own renderer (no route handler is reachable yet)
      fetch(url, init));
  const jar = new Map<string, string>();
  let cookie = "";
  const steps: RendererWarmupStep[] = [];
  for (const path of options.paths ?? RENDERER_WARMUP_PATHS) {
    const started = performance.now();
    try {
      const response = await fetchImpl(`${options.baseUrl}${path}`, {
        method: rendererWarmupMethod(path),
        redirect: "manual",
        headers: {
          "user-agent": RENDERER_WARMUP_USER_AGENT,
          "x-forwarded-proto": "https",
          [RENDERER_WARMUP_HEADER]: options.token,
          ...(cookie ? { cookie } : {}),
        },
        signal: AbortSignal.timeout(WARMUP_REQUEST_DEADLINE_MS),
      });
      // Drain the body: a streamed page finishes rendering only when read.
      await response.arrayBuffer();
      cookie = mergeCookies(jar, response.headers.getSetCookie());
      steps.push({
        path,
        status: response.status,
        ms: Math.round(performance.now() - started),
      });
    } catch (error) {
      steps.push({
        path,
        status: null,
        ms: Math.round(performance.now() - started),
        error: error instanceof Error ? error.name : "unknown",
      });
    }
  }
  return steps;
}
