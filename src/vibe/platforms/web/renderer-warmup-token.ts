/**
 * Marks the start warm-up's own requests (platforms/web/start/renderer-warmup.ts)
 * so request checks meant for outside callers skip them explicitly.
 *
 * `vibe start` mints a random token per boot and hands it to the Next.js
 * renderer in {@link RENDERER_WARMUP_TOKEN_ENV}; the warm-up sends it in
 * {@link RENDERER_WARMUP_HEADER}. Nobody outside the node knows the token, so
 * an outside probe that copies the header name is still checked as before.
 */
export const RENDERER_WARMUP_TOKEN_ENV = "VIBE_RENDERER_WARMUP_TOKEN";
export const RENDERER_WARMUP_HEADER = "x-vibe-renderer-warmup";
const API_MODULE_WARMUP_PATHS = [
  "/api/en-US/vibe/agent/models/uncensored-consent",
  "/api/en-US/vibe/agent/skills/favorites",
  "/api/en-US/leads/tracking",
  "/api/en-GLOBAL/analytics/web-vitals",
] as const;
/** Cold imports the proxy warms before admitting this renderer. */
export const RENDERER_WARMUP_PATHS = [
  "/en-US/story",
  "/en-US/threads/private/new",
  // The guest private URL redirects. Render the real chat and Help
  // documents before they compete with identity lookups on the handoff.
  "/en-GLOBAL/threads/incognito/new",
  "/en-GLOBAL/help",
  "/en-US/tools",
  ...API_MODULE_WARMUP_PATHS,
  "/api/en-US/vibe/agent/ai-stream/stream",
] as const;

/** An unimplemented method loads the route module without running a handler. */
export function rendererWarmupMethod(path: string): "GET" | "PUT" {
  return API_MODULE_WARMUP_PATHS.some((apiPath) => apiPath === path)
    ? "PUT"
    : "GET";
}

const MIN_TOKEN_LENGTH = 32;

/** True only for the exact token of this boot (never for an unset token). */
export function isRendererWarmupRequest(
  headerValue: string | null,
  token: string | undefined = process.env[RENDERER_WARMUP_TOKEN_ENV],
): boolean {
  return (
    token !== undefined &&
    token.length >= MIN_TOKEN_LENGTH &&
    headerValue === token
  );
}
