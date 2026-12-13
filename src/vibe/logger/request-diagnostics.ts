import { sanitizeTelemetryUrl } from "../core/utils/telemetry-url";

/** A path segment that is an id or a secret (uuid, numeric id, long token). */
function isIdLikeSegment(segment: string): boolean {
  if (/^\d+$/.test(segment)) {
    return true;
  }
  if (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      segment,
    )
  ) {
    return true;
  }
  // Reset-password / verification tokens and other opaque ids. Real route
  // segments are short slugs; anything this long and slug-less is an id.
  return segment.length >= 20 && /^[A-Za-z0-9_.~%-]+$/.test(segment);
}

/**
 * Pathname with id/token segments replaced by ":id" so reports group by route
 * and never carry a reset-password token or similar secret from the URL.
 */
export function sanitizeRoutePath(pathname: string): string {
  return (sanitizeTelemetryUrl(pathname) ?? "/")
    .split("/")
    .map((segment) => (isIdLikeSegment(segment) ? ":id" : segment))
    .join("/");
}

/** Attribute automated traffic for diagnostics only. */
export function identifyBrowserAutomation(userAgent: string): string | null {
  if (
    /meta-externalagent|meta-externalfetcher|meta-webindexer|facebookexternalhit/i.test(
      userAgent,
    )
  ) {
    return "meta-crawler";
  }
  if (/google-safety/i.test(userAgent)) {
    return "google-safety-scanner";
  }
  if (
    /\b(?:googlebot|google-read-aloud|google-inspectiontool|googleother|adsbot-google|mediapartners-google|storebot-google|apis-google|feedfetcher-google|google-site-verification|bingbot|gptbot|claudebot|bytespider|yandexbot|petalbot|headlesschrome)\b|\bcrawler\b/i.test(
      userAgent,
    )
  ) {
    return "other-crawler";
  }
  return null;
}

/**
 * The leading product name of a user agent ("Mozilla", "CFNetwork",
 * "Dart", "okhttp", ...), without its version or comments, so a refusal
 * from a client family we do not recognise names the software that sent it.
 */
export function userAgentProduct(userAgent: string | null): string {
  if (!userAgent?.trim()) {
    return "none";
  }
  const product = /^\s*([A-Za-z][A-Za-z0-9._-]{0,31})(?:\/|\s|$)/.exec(
    userAgent,
  )?.[1];
  return product ?? "unparsed";
}

/** Coarse browser/client family for diagnostics. */
export function userAgentFamily(userAgent: string | null): string {
  if (!userAgent) {
    return "none";
  }
  const family = /bot|crawl|spider|slurp|preview|headless/i.test(userAgent)
    ? "bot"
    : /curl|wget|python|node|bun|undici|axios|go-http|okhttp/i.test(userAgent)
      ? "script"
      : userAgent.includes("Edg/")
        ? "edge"
        : userAgent.includes("OPR/")
          ? "opera"
          : userAgent.includes("Firefox/")
            ? "firefox"
            : /Chrome\/|Chromium\//.test(userAgent)
              ? "chrome"
              : userAgent.includes("Safari/")
                ? "safari"
                : "other";
  return /Mobile|Android|iPhone|iPad/.test(userAgent)
    ? `${family}-mobile`
    : family;
}
