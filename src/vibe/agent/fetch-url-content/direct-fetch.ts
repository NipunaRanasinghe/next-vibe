/**
 * Third Fetch URL lane: our own server fetches the page when both scraper
 * lanes failed at the supplier without a verified site status (prod
 * 01WZYSiY / mW-EEw416 / aBqiM7oj 2026-12-09..10: Scrappey deadlines,
 * CODE-0004/0031/0059/0002 on both lanes while the target was up).
 *
 * - Every hop (robots.txt and the page, every redirect) goes through the
 *   SSRF guard `fetchPublicUrl`, which resolves and pins public addresses.
 * - No cookies, no credentials, an honest user agent naming this fetcher.
 * - robots.txt is respected per RFC 9309: a disallowed path, or a robots.txt
 *   the site cannot serve (5xx, unreachable), means no fetch.
 * - The whole lane shares one deadline handed in by the caller (what is
 *   left of the scraper budget), and the body is bounded.
 */

import "server-only";

import { fetchPublicUrl } from "next-vibe/core/utils/ssrf-guard";

/** Product token sites can address in robots.txt. */
export const DIRECT_FETCH_ROBOTS_TOKEN = "unbottled-fetch";

export const DIRECT_FETCH_USER_AGENT = `Mozilla/5.0 (compatible; ${DIRECT_FETCH_ROBOTS_TOKEN}/1.0; +https://unbottled.ai)`;

/**
 * Page body cap. The HTML converter handles a 9 MB page within its budget
 * (prod 79dac79a, a Google Drive listing, after ac2a2648b3); larger bodies
 * are refused unread instead of buffered.
 */
export const DIRECT_FETCH_MAX_BYTES = 10 * 1024 * 1024;

/** RFC 9309 2.5: crawlers must parse at least 500 KiB of robots.txt. */
const ROBOTS_MAX_BYTES = 500 * 1024;

const READABLE_CONTENT_TYPES = new Set([
  "text/html",
  "application/xhtml+xml",
  "text/plain",
  "text/markdown",
  "text/xml",
  "application/xml",
]);

export type DirectLaneOutcome =
  | "recovered"
  | "robots-disallowed"
  | "robots-unavailable"
  | "ssrf-refused"
  | "http-status"
  | "unsupported-content-type"
  | "too-large"
  | "empty"
  | "deadline"
  | "transport-error"
  | "no-budget";

/** Log evidence of the direct lane. Never carries the URL or the page. */
export interface DirectLaneEvidence {
  outcome: DirectLaneOutcome;
  deadlineMs: number;
  elapsedMs: number;
  robotsStatus?: number | null;
  status?: number;
  redirectHops?: number;
  bodyBytes?: number;
  contentType?: string;
  refusal?: string;
  /**
   * Why our own fetch threw: error name and system code only (prod
   * 93094846, 12-11 17:55: "transport-error" after 14 ms said nothing).
   */
  transportError?: { name: string; code: string | null };
}

export type DirectLaneResult =
  | {
      ok: true;
      html: string;
      currentUrl: string;
      statusCode: number;
      evidence: DirectLaneEvidence;
    }
  | { ok: false; evidence: DirectLaneEvidence };

interface RobotsGroup {
  agents: string[];
  rules: { allow: boolean; pattern: string }[];
}

function parseRobots(text: string): RobotsGroup[] {
  const groups: RobotsGroup[] = [];
  let current: RobotsGroup | undefined;
  let lastWasAgent = false;
  for (const rawLine of text.split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    const separator = line.indexOf(":");
    if (separator <= 0) {
      continue;
    }
    const key = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    if ((key === "allow" || key === "disallow") && current) {
      // An empty Disallow allows everything; it adds no rule.
      if (value !== "") {
        current.rules.push({ allow: key === "allow", pattern: value });
      }
    }
    lastWasAgent = false;
  }
  return groups;
}

function ruleMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const source = body
    .split("*")
    .map((part) => part.replaceAll(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${source}${anchored ? "$" : ""}`).test(path);
}

/**
 * RFC 9309 matching: the groups naming our token (else `*`) apply, the
 * longest matching rule wins, and Allow wins a tie.
 */
export function robotsAllows(
  robotsTxt: string,
  token: string,
  pathWithQuery: string,
): boolean {
  if (pathWithQuery === "/robots.txt") {
    return true;
  }
  const groups = parseRobots(robotsTxt);
  const ownToken = token.toLowerCase();
  const own = groups.filter((group) => group.agents.includes(ownToken));
  const applicable =
    own.length > 0 ? own : groups.filter((group) => group.agents.includes("*"));
  let best: { allow: boolean; length: number } | undefined;
  for (const { rules } of applicable) {
    for (const rule of rules) {
      if (!ruleMatches(rule.pattern, pathWithQuery)) {
        continue;
      }
      const length = rule.pattern.length;
      if (
        !best ||
        length > best.length ||
        (length === best.length && rule.allow && !best.allow)
      ) {
        best = { allow: rule.allow, length };
      }
    }
  }
  return best?.allow ?? true;
}

async function readBounded(
  response: Response,
  maxBytes: number,
): Promise<
  { tooLarge: true; bytes: number } | { tooLarge: false; data: Uint8Array }
> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    return { tooLarge: true, bytes: declared };
  }
  const reader = response.body?.getReader();
  if (!reader) {
    return { tooLarge: false, data: new Uint8Array(0) };
  }
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { tooLarge: true, bytes };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const data = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { tooLarge: false, data };
}

function decodeBody(data: Uint8Array, contentType: string | null): string {
  const charset = /charset=["']?([\w-]+)/i.exec(contentType ?? "")?.[1];
  try {
    return new TextDecoder(charset ?? "utf-8").decode(data);
  } catch {
    return new TextDecoder("utf-8").decode(data);
  }
}

function isAbort(error: Error): boolean {
  return error.name === "AbortError" || error.name === "TimeoutError";
}

/**
 * Fetch `url` from this server under one deadline: robots.txt first, then
 * the page. Only a 2xx readable page counts as recovered.
 */
export async function fetchDirect(
  url: string,
  fetchImpl: typeof globalThis.fetch,
  deadlineMs: number,
  options?: {
    strict: boolean;
    onTarget?: (target: URL) => void | Promise<void>;
    signal?: AbortSignal;
  },
): Promise<DirectLaneResult> {
  const startedAt = performance.now();
  const evidence: DirectLaneEvidence = {
    outcome: "transport-error",
    deadlineMs,
    elapsedMs: 0,
  };
  const finish = (
    outcome: DirectLaneOutcome,
  ): { ok: false; evidence: DirectLaneEvidence } => {
    evidence.outcome = outcome;
    evidence.elapsedMs = Math.round(performance.now() - startedAt);
    return { ok: false, evidence };
  };
  const target = URL.parse(url);
  if (!target) {
    return finish("ssrf-refused");
  }
  const deadline = AbortSignal.timeout(deadlineMs);
  const signal = options?.signal
    ? AbortSignal.any([deadline, options.signal])
    : deadline;
  const init: RequestInit = {
    signal,
    credentials: "omit",
    headers: {
      "User-Agent": DIRECT_FETCH_USER_AGENT,
      Accept:
        "text/html,application/xhtml+xml,text/plain;q=0.9,application/xml;q=0.8",
    },
  };
  const recordRefusal = ({ refusal }: { refusal: string | null }): void => {
    evidence.refusal = refusal ?? undefined;
  };
  try {
    // oxlint-disable-next-line restricted/no-raw-fetch -- external API: the target site's robots.txt (SSRF-guarded)
    const robots = await fetchPublicUrl(
      new URL("/robots.txt", target.origin).toString(),
      fetchImpl,
      init,
      recordRefusal,
      options && { strict: options.strict },
    );
    if (!robots) {
      return finish("ssrf-refused");
    }
    evidence.robotsStatus = robots.status;
    if (robots.status >= 500) {
      // RFC 9309 2.3.1.4: an unreachable robots.txt means complete disallow.
      await robots.body?.cancel().catch(() => undefined);
      return finish("robots-unavailable");
    }
    if (robots.status >= 200 && robots.status < 300) {
      const body = await readBounded(robots, ROBOTS_MAX_BYTES);
      // Past the parse limit RFC 9309 lets us use what was read; a bounded
      // reader drops it, so an oversized file counts as unavailable.
      if (body.tooLarge) {
        return finish("robots-unavailable");
      }
      const text = decodeBody(body.data, robots.headers.get("content-type"));
      if (
        !robotsAllows(
          text,
          DIRECT_FETCH_ROBOTS_TOKEN,
          `${target.pathname}${target.search}`,
        )
      ) {
        return finish("robots-disallowed");
      }
    } else {
      // 4xx (and a 3xx without a location): RFC 9309 2.3.1.3 allows all.
      await robots.body?.cancel().catch(() => undefined);
    }

    let hops = 0;
    // oxlint-disable-next-line restricted/no-raw-fetch -- external API: the requested page, after both scraper lanes failed (SSRF-guarded)
    let currentUrl = url;
    const response = await fetchPublicUrl(
      url,
      fetchImpl,
      init,
      (outcome) => {
        hops = outcome.redirectHops;
        recordRefusal(outcome);
      },
      {
        strict: options?.strict ?? false,
        onTarget: async (pageUrl) => {
          currentUrl = pageUrl.href;
          await options?.onTarget?.(pageUrl);
        },
      },
    );
    evidence.redirectHops = hops;
    if (!response) {
      return finish("ssrf-refused");
    }
    evidence.status = response.status;
    const contentType = response.headers.get("content-type");
    const mime = contentType?.split(";")[0]?.trim().toLowerCase();
    evidence.contentType = mime;
    if (response.status < 200 || response.status >= 300) {
      await response.body?.cancel().catch(() => undefined);
      return finish("http-status");
    }
    if (mime && !READABLE_CONTENT_TYPES.has(mime)) {
      await response.body?.cancel().catch(() => undefined);
      return finish("unsupported-content-type");
    }
    const body = await readBounded(response, DIRECT_FETCH_MAX_BYTES);
    if (body.tooLarge) {
      evidence.bodyBytes = body.bytes;
      return finish("too-large");
    }
    evidence.bodyBytes = body.data.byteLength;
    const html = decodeBody(body.data, contentType);
    if (html.trim() === "") {
      return finish("empty");
    }
    evidence.outcome = "recovered";
    evidence.elapsedMs = Math.round(performance.now() - startedAt);
    return {
      ok: true,
      html,
      currentUrl,
      statusCode: response.status,
      evidence,
    };
  } catch (error) {
    if (error instanceof Error && (isAbort(error) || signal.aborted)) {
      return finish("deadline");
    }
    evidence.transportError =
      error instanceof Error
        ? describeTransportError(error)
        : { name: typeof error, code: null };
    return finish("transport-error");
  }
}

/** Name and system code of a thrown fetch error, never its message. */
export function describeTransportError(error: Error): {
  name: string;
  code: string | null;
} {
  const own =
    "code" in error && typeof error.code === "string" ? error.code : undefined;
  const causeCode =
    error.cause instanceof Error &&
    "code" in error.cause &&
    typeof error.cause.code === "string"
      ? error.cause.code
      : undefined;
  const code = own ?? causeCode ?? null;
  return { name: error.name, code };
}
