/**
 * Fetch URL Content Repository
 * Production-ready implementation with Scrappey API integration and HTML to Markdown conversion.
 * Includes:
 *   - 5-minute cache with a bounded in-process tier and shared file storage
 *   - Middle-anchored truncation at MAX_CHARS with hint to re-query
 *   - Regex-based query filtering to extract matching paragraphs
 */

import "server-only";

import { createHash } from "node:crypto";

import { coreEnv } from "next-vibe/core/env";
import type { ToolExecutionContext } from "next-vibe/core/execution-context";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { isAgentAccessSuspended } from "next-vibe/identity/auth/account-access";
import { scopedTranslation as authTranslation } from "next-vibe/identity/auth/i18n";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import { foreignScriptRejectionOutcome } from "next-vibe/logger/http-refusal";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import {
  httpCallerForLogger,
  markHttpRefusalReported,
} from "next-vibe/logger/security-event";
import type { EndpointLogger } from "next-vibe/logger/types";
import { CLI_BYPASS_USER_ID } from "next-vibe/platforms/cli/auth/cli-bypass-user";

import {
  createFixtureFetch,
  isFixtureReplayOnly,
} from "../ai-stream/testing/fetch-cache";
import { getStorageAdapter } from "../chat/storage/index";
import { THREAD_MESSAGES_ALIAS } from "../chat/threads/[threadId]/messages/constants";
import { agentEnv } from "../env";
import { PROVIDER_SETUP_INSTRUCTIONS } from "../env-availability";
import { createWebToolObserver } from "../shared/web-tool-abuse";
import { selectFetchUrlContent } from "./content-preview";
import type { FetchUrlContentGetResponseOutput } from "./definition";
import {
  type DirectLaneEvidence,
  type DirectLaneResult,
  fetchDirect,
} from "./direct-fetch";
import type { FetchWorkerEvidence } from "./fetch-worker";
import { convertHtmlInWorker } from "./html-conversion";
import type { FetchUrlContentT } from "./i18n";
import { stripInlineImageData } from "./inline-image-data";
import { proxyCountryForHost } from "./proxy-country";
import { fetchUrlRejection, PUBLIC_FETCH_URL_HINT } from "./public-url";
import {
  describeSupplierAccessRefusal,
  describeSupplierError,
  type TargetNetworkFailure,
  targetNetworkFailure,
} from "./scrappey-envelope";
import { decodeScrappeyBody } from "./scrappey-response";
import {
  type FetchUrlSupplierReceipt,
  type FetchUrlTurnTiming,
  recordFetchUrlTurnTiming,
} from "./turn-timing-evidence";

interface FetchUrlResult {
  url: string;
  content: string;
  statusCode: number;
  timeElapsed: number;
  timestamp: number;
}
interface ScrappeyResponse {
  solution: { response: string; currentUrl: string; statusCode: number };
  timeElapsed: number;
  /**
   * False when Scrappey verified the page but reported no target status: the
   * content is kept, `statusCode` 200 is assumed, and it is never cached.
   */
  targetStatusReported: boolean;
}

/** Scrappey render mode: a full browser (default) or a plain HTTP request. */
type ScrapeMode = "browser" | "request";

/**
 * Verified target HTTP statuses that a headless browser cannot bypass:
 * permanent resource absences (404, 410, 451) and Cloudflare origin
 * infrastructure/TLS/DNS failures (521, 523, 525, 526, 530; prod
 * `yM6fG744NllD3z5M`: verified 526 on request lane while browser sat until 50s).
 * Anti-bot and transient statuses (401, 403, 429, 500, 502, 503, 504, 520,
 * 522, 524) intentionally stay excluded so the browser lane can still win.
 */
const TERMINAL_VERIFIED_TARGET_STATUSES: ReadonlySet<number> = new Set([
  404, 410, 451, 521, 523, 525, 526, 530,
]);

const SCRAPPEY_REQUEST_COMMAND = "request.get";

interface ScrapeResponseEvidence {
  headersMs?: number;
  bodyMs?: number;
  bodyChars?: number;
  decodeMs?: number;
  decodeMode?: "inline" | "worker";
  decodeWorkerEvidence?: FetchWorkerEvidence;
  proxyBodyRead?:
    | "complete"
    | "deadline"
    | "stream-error"
    | "invalid-json"
    | "decode-worker-failed";
  proxyBodyDeclaredBytes?: number;
  proxyBodyEncoding?: "identity" | "gzip" | "br" | "deflate" | "zstd" | "other";
  proxyPageIssues?: string[];
  invalidTargetStatusShape?:
    | "missing"
    | "numeric-string"
    | "other-string"
    | "number-outside-schema"
    | "other-type";
  solutionVerified?: boolean;
  proxyRequestId?: string;
  proxyEdgeRequestId?: string;
  proxySessionId?: string;
  proxyErrorCode?: string;
  supplierError?: ReturnType<typeof describeSupplierError>;
  supplierAccessRefusal?: ReturnType<typeof describeSupplierAccessRefusal>;
  supplierRedirected?: boolean;
  proxyReportedElapsedMs?: number;
  /** Anti-bot vendor the supplier detected in front of the target. */
  supplierAntibotProvider?: string;
  proxyBodyStatus?: string;
  transportCode?: string;
  transportErrorName?:
    | "AbortError"
    | "TimeoutError"
    | "TypeError"
    | "Error"
    | "other";
  transportSyscall?: "getaddrinfo" | "connect" | "read" | "write";
  failureStage?:
    | "proxy-headers"
    | "proxy-body"
    | "proxy-status"
    | "proxy-result"
    | "target-network"
    | "target-no-content"
    | "target-status";
  upstreamStatus?: number;
  targetStatusCode?: number;
  targetNetworkFailure?: TargetNetworkFailure;
  targetUrlEvidence?: ReturnType<typeof describeTargetUrl>;
}

function scraperFailureKind(
  evidence: ScrapeResponseEvidence,
  timedOut: boolean,
): string {
  if (evidence.failureStage === "target-status") {
    return `http-${evidence.targetStatusCode ?? "unknown"}`;
  }
  if (
    evidence.failureStage === "target-network" &&
    evidence.targetNetworkFailure
  ) {
    return evidence.targetNetworkFailure;
  }
  if (evidence.targetStatusCode === 407) {
    return "proxy-authentication";
  }
  if (evidence.failureStage === "proxy-status") {
    const status = `http-${evidence.upstreamStatus ?? "unknown"}`;
    return evidence.proxyErrorCode
      ? `${status}-${evidence.proxyErrorCode}`
      : status;
  }
  if (
    evidence.failureStage === "proxy-body" &&
    evidence.invalidTargetStatusShape
  ) {
    return `invalid-target-status-${evidence.invalidTargetStatusShape}`;
  }
  return timedOut
    ? "deadline"
    : (evidence.proxyErrorCode ?? evidence.proxyBodyRead ?? "unclassified");
}

/**
 * A failed first lane that still carried the site's own answer, while the
 * other lane then verified the site's status. That verified status is the
 * whole outcome; the site refusal row keeps both phases.
 * - A verified page without a target status, held aside (prod KJUjRJn0:
 *   statusless browser page, request verified 404).
 * - CODE-0021: the supplier wrapped the status the site answered in an error
 *   envelope (prod cdwnc1 04:11: "Target HTTP 307", request verified 403).
 * - A verified 407 behind the anti-bot vendor the supplier named, when the
 *   other lane verified the site's bot refusal 403/429 (prod FFGHtYod:
 *   recaptcha 407, request verified 403). A 407 without both can be the
 *   supplier's own proxy (the vendor field also names plain CDNs) and keeps
 *   its error.
 */
function firstLaneCarriedSiteAnswer(
  attempt: ScrapeAttempt,
  verifiedStatus: number,
): boolean {
  if (
    attempt.failureStage === "proxy-body" &&
    attempt.invalidTargetStatusShape === "missing" &&
    attempt.solutionVerified === true &&
    attempt.proxyBodyStatus === "success"
  ) {
    return true;
  }
  if (
    attempt.failureStage === "proxy-status" &&
    attempt.proxyErrorCode === "CODE-0021" &&
    attempt.targetStatusCode !== undefined
  ) {
    return true;
  }
  return (
    attempt.failureStage === "proxy-result" &&
    attempt.targetStatusCode === 407 &&
    attempt.solutionVerified === true &&
    attempt.supplierAntibotProvider !== undefined &&
    (verifiedStatus === 403 || verifiedStatus === 429)
  );
}

/** One scraper call inside a fetch, kept for the log row of its outcome. */
export interface ScrapeAttempt extends ScrapeResponseEvidence {
  mode: ScrapeMode;
  ok: boolean;
  startedAt: string;
  elapsedMs: number;
  deadlineMs: number;
  deadlineFired: boolean;
  deadlineAbortMs?: number;
  /** Stopped because the other lane of a quiet-browser hedge answered. */
  cancelledByHedge?: boolean;
  /** This attempt was the request lane started beside a quiet browser. */
  hedgeStartedAtMs?: number;
  otherAttemptsAtStart?: number;
  otherAttemptsAtFinish?: number;
  providerStepEvidence?: {
    peerHeadersDuringAttempt?: Record<ScrapeMode, number>;
    supplierError?: ReturnType<typeof describeSupplierError>;
    supplierAccessRefusal?: ReturnType<typeof describeSupplierAccessRefusal>;
    command: typeof SCRAPPEY_REQUEST_COMMAND;
    requestTypeField: "request" | "omitted";
    /** Scrappey exit country the request lane asked for (ccTLD host). */
    proxyCountry?: string;
    supplierRedirected?: boolean;
  };
  error?: string;
}

/**
 * Which remembered lane decision shaped this fetch's lane order:
 * - "request-url": this exact URL answered in request mode before
 * - "quiet-browser-host": the host's browser went quiet, both lanes start at once
 * - "browser-host": the host refused request mode with an unsolved challenge
 * - "browser-only-url": this URL refused request mode with 401/403
 * - "raw-github": raw GitHub files always start in request mode
 */
export type FetchLaneMemory =
  | "none"
  | "request-url"
  | "quiet-browser-host"
  | "browser-host"
  | "browser-only-url"
  | "raw-github";

type FetchResult<T> =
  | {
      ok: true;
      data: T;
      scraperAttempts?: ScrapeAttempt[];
      laneMemory?: FetchLaneMemory;
      /**
       * No lane succeeded; the page is the verified statusless page this
       * lane sent (keepStatuslessPage). Not a recovery by the other lane.
       */
      statuslessPageMode?: ScrapeMode;
    }
  | (ScrapeResponseEvidence & {
      ok: false;
      /** Every scraper call this fetch made, in order. */
      scraperAttempts?: ScrapeAttempt[];
      laneMemory?: FetchLaneMemory;
      error: string;
      isTimeout?: boolean;
      proxyElapsedMs?: number;
      deadlineFired?: boolean;
      /** The caller's input was unfetchable (bad URL, scraper answered 4xx). */
      isCallerError?: boolean;
      urlRejection?: NonNullable<ReturnType<typeof fetchUrlRejection>>;
      htmlConversionDetail?: {
        status: "parser-failed" | "worker-failed" | "deadline";
        elapsedMs: number;
        inputChars: number;
        workerEvidence?: FetchWorkerEvidence;
      };
    });

type ScrappeyAttemptResult = FetchResult<ScrappeyResponse> &
  ScrapeResponseEvidence & {
    /**
     * Failed for lack of a target status, but Scrappey verified the run and
     * sent the page HTML. Held aside (never logged), used only when the other
     * lane cannot establish the target's real status.
     */
    statuslessPage?: ScrappeyResponse;
  };

/** The statusless page of one fetch's attempts, see `statuslessPage`. */
interface KeptStatuslessPage {
  page?: ScrappeyResponse;
  /** The lane that sent the kept page. */
  mode?: ScrapeMode;
}

/**
 * A fetch that failed without a verified target status (other lane timed
 * out, scraper error) answers with the verified statusless page if one lane
 * kept it. A verified status from the other lane (e.g. 404) stands.
 */
function keepStatuslessPage(
  result: FetchResult<ScrappeyResponse>,
  kept: KeptStatuslessPage,
): FetchResult<ScrappeyResponse> {
  if (
    result.ok ||
    !kept.page ||
    (result.solutionVerified === true && result.targetStatusCode !== undefined)
  ) {
    return result;
  }
  return {
    ok: true,
    data: kept.page,
    scraperAttempts: result.scraperAttempts,
    laneMemory: result.laneMemory,
    statuslessPageMode: kept.mode,
  };
}

interface CacheLookupEvidence {
  elapsedMs: number;
  outcome: "hit" | "miss" | "deadline" | "read-failed";
  source: "memory" | "storage";
  phase?: "prefix-list" | "content";
}

type RequestModePreferenceEvidence = {
  prior: "absent" | "active" | "expired";
  saved: boolean;
  remainingMsAtStart: number | null;
  trackedUrlsAtStart: number;
  retiredBy: "expired" | "preferred-request-failed" | null;
  evictionCount: number;
};

type FetchUrlOutcome = FetchResult<FetchUrlResult> & {
  /** The direct lane, run only after both scraper lanes failed. */
  directLane?: DirectLaneEvidence;
  cacheLookup?: CacheLookupEvidence;
  htmlConversionMs?: number;
  requestModePreference?: RequestModePreferenceEvidence;
};

// ─── Constants ───────────────────────────────────────────────────────────────

/** Cache TTL in milliseconds (5 minutes) */
const CACHE_TTL_MS = 5 * 60 * 1000;

/** Keep the optional cache lookup within the 90 s route budget. */
const CACHE_LOOKUP_DEADLINE_MS = 2_000;

const HOT_CACHE_MAX_BYTES = 4 * 1024 * 1024;
const HOT_CACHE_MAX_ENTRIES = 128;

/** Virtual threadId namespace for URL cache - never a real chat thread */
const CACHE_THREAD_ID = "url-fetch-cache";
const CACHE_READ_FAILED = Symbol("URL cache read failed");

// ─── Cache helpers ────────────────────────────────────────────────────────────

function cacheKey(url: string): string {
  return createHash("sha256").update(url).digest("hex").slice(0, 16);
}

function cacheFilename(url: string): string {
  return `${cacheKey(url)}.md`;
}

function cacheFileIdPrefix(url: string): string {
  const key = cacheKey(url);
  return `${key.slice(0, 8)}-${key.slice(8, 12)}-`;
}

async function readFromCache(
  url: string,
  signal: AbortSignal,
  setPhase: (phase: NonNullable<CacheLookupEvidence["phase"]>) => void,
): Promise<string | null | typeof CACHE_READ_FAILED> {
  try {
    const adapter = getStorageAdapter();
    const filename = cacheFilename(url);
    const now = Date.now();
    const files = await adapter.listFilesByThread(CACHE_THREAD_ID, {
      signal,
      strict: true,
      uploadedAfter: new Date(now - CACHE_TTL_MS),
      fileIdPrefix: cacheFileIdPrefix(url),
    });
    const metadata = files
      .filter((file) => file.originalFilename === filename)
      .toSorted((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime())[0];
    if (signal.aborted || !metadata) {
      return null;
    }

    setPhase("content");
    const base64 = await adapter.readFileAsBase64(metadata.id, CACHE_THREAD_ID);
    if (!base64) {
      return CACHE_READ_FAILED;
    }

    return Buffer.from(base64, "base64").toString("utf-8");
  } catch {
    return CACHE_READ_FAILED;
  }
}

/** Undefined means the cache deadline expired and the scrape can start. */
async function readFromCacheWithinBudget(url: string): Promise<{
  cached: string | null | typeof CACHE_READ_FAILED | undefined;
  phase: NonNullable<CacheLookupEvidence["phase"]>;
}> {
  const controller = new AbortController();
  let phase: NonNullable<CacheLookupEvidence["phase"]> = "prefix-list";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      resolve(undefined);
      controller.abort();
    }, CACHE_LOOKUP_DEADLINE_MS);
  });
  try {
    const cached = await Promise.race([
      readFromCache(url, controller.signal, (nextPhase) => {
        phase = nextPhase;
      }),
      deadline,
    ]);
    return { cached, phase };
  } finally {
    clearTimeout(timer);
  }
}

async function writeToCache(url: string, content: string): Promise<void> {
  try {
    const adapter = getStorageAdapter();
    const buffer = Buffer.from(content, "utf-8");
    await adapter.uploadFile(buffer, {
      filename: cacheFilename(url),
      mimeType: "text/markdown",
      threadId: CACHE_THREAD_ID,
      fileIdPrefix: cacheFileIdPrefix(url),
    });
  } catch {
    // Cache write failures are non-fatal
  }
}

// ─── FetchUrlService ──────────────────────────────────────────────────────────

/** Whether trying the other Scrappey mode could recover this failure. */
export function shouldRetryScrapeMode(failure: {
  failureStage?: ScrapeResponseEvidence["failureStage"];
  isCallerError?: boolean;
  solutionVerified?: boolean;
  upstreamStatus?: number;
  targetStatusCode?: number;
}): boolean {
  if (failure.isCallerError || failure.failureStage === "target-no-content") {
    return false;
  }
  const target = failure.targetStatusCode;
  // Keep reporting known target refusals immediately. A proxy authentication
  // or explicitly unverified status can recover in plain-request mode.
  if (
    failure.solutionVerified !== false &&
    target !== undefined &&
    target >= 400 &&
    target < 500 &&
    target !== 407
  ) {
    return false;
  }
  const status = failure.upstreamStatus;
  // No headers / dropped body / empty 2xx solution, or a scraper 5xx.
  return status === undefined || status < 300 || status >= 500;
}

function describeScraperTransportError(
  error: Error,
): Pick<
  ScrapeResponseEvidence,
  "transportErrorName" | "transportCode" | "transportSyscall"
> {
  const { name } = error;
  let transportCode: string | undefined;
  let transportSyscall: ScrapeResponseEvidence["transportSyscall"];
  for (const source of [error.cause, error]) {
    if (!source || typeof source !== "object") {
      continue;
    }
    if (
      transportCode === undefined &&
      "code" in source &&
      typeof source.code === "string" &&
      /^(?:E[A-Z0-9_]{2,32}|UND_ERR_[A-Z_]{1,32}|CERT_HAS_EXPIRED|CERT_NOT_YET_VALID|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT_LOCALLY)$/.test(
        source.code,
      )
    ) {
      transportCode = source.code;
    }
    if (transportSyscall === undefined && "syscall" in source) {
      const { syscall } = source;
      if (
        syscall === "getaddrinfo" ||
        syscall === "connect" ||
        syscall === "read" ||
        syscall === "write"
      ) {
        transportSyscall = syscall;
      }
    }
  }
  return {
    transportCode,
    transportSyscall,
    transportErrorName:
      name === "AbortError" ||
      name === "TimeoutError" ||
      name === "TypeError" ||
      name === "Error"
        ? name
        : "other",
  };
}

type TargetUrlEvidence = Readonly<{
  reportedRelation:
    | "unreported"
    | "different-origin"
    | "different-path"
    | "different-query"
    | "same-url";
  requestedPathDepth: number;
  requestedPathTag: string;
  requestedHasQuery: boolean;
}>;

/** Compare the target addresses without retaining their paths or query values. */
function describeTargetUrl(
  requestUrl: string,
  reportedUrl: string | undefined,
): TargetUrlEvidence | undefined {
  const requested = URL.parse(requestUrl);
  if (!requested) {
    return undefined;
  }
  const reported = reportedUrl ? URL.parse(reportedUrl) : null;
  let reportedRelation: TargetUrlEvidence["reportedRelation"] = "unreported";
  if (reported?.protocol === "http:" || reported?.protocol === "https:") {
    if (reported.origin !== requested.origin) {
      reportedRelation = "different-origin";
    } else if (reported.pathname !== requested.pathname) {
      reportedRelation = "different-path";
    } else if (reported.search !== requested.search) {
      reportedRelation = "different-query";
    } else {
      reportedRelation = "same-url";
    }
  }
  return {
    reportedRelation,
    requestedPathDepth: Math.min(
      requested.pathname.split("/").filter(Boolean).length,
      16,
    ),
    requestedPathTag: cacheKey(requested.origin + requested.pathname),
    requestedHasQuery: requested.search.length > 0,
  };
}

class FetchUrlService {
  /**
   * Scrappey solves anti-bot pages in a real browser; ordinary pages (Google
   * Books, Open Library, fandom wikis, AliExpress) regularly passed 30 s, and
   * every such run came back as a timeout (prod error log, Aug-Nov 2026).
   * The browser run gets 50 s, the plain-request fallback 25 s: both together
   * leave room for cache lookup and conversion in the 90 s tool timeout.
   */
  readonly BROWSER_DEADLINE_MS = 50_000;
  /** Plain-request fallback: no rendering, so a page answers in seconds. */
  readonly REQUEST_MODE_DEADLINE_MS = 25_000;
  /**
   * Once Scrappey has already sent response headers (e.g. an HTTP 200 body
   * arriving right before the headers deadline), guarantee enough room to
   * finish reading and decoding the response body instead of aborting mid-read.
   */
  readonly BODY_READ_GRACE_MS = 10_000;
  /** Worst case of both attempts, still under the 90 s tool timeout. */
  readonly TIMEOUT = this.BROWSER_DEADLINE_MS + this.REQUEST_MODE_DEADLINE_MS;
  /**
   * A browser run with no answer after this long is quiet: request mode then
   * starts beside it and the first verified answer wins (orchestrator
   * 2026-12-06). Prod 2026-12-05/06: browser successes answered in
   * 9.5-27.8 s (median ~13 s), while quiet browser runs on first-visit hosts
   * sat until the 50 s deadline and request mode then returned the page in
   * 2.8-4 s (kHcXkgXx1GUp5HH9 slow turns). Nothing is aborted on this mark;
   * it only starts the second lane. A verified denial in request mode can
   * skip the hedge on the same URL while the browser route still works.
   */
  readonly BROWSER_QUIET_HEDGE_MS = 12_000;
  /**
   * Hosts where the request lane just beat a quiet browser. Their other pages
   * start both lanes at once: prod 2026-12-07 (kHcXkg) one turn fetched four
   * pages of one site and each waited the full quiet mark again before the
   * request lane answered (16.9-23 s per page, 4-9 s of real fetching).
   * The browser lane still runs, so a page that needs rendering still wins.
   */
  private readonly quietBrowserHostUntil = new Map<string, number>();
  /**
   * Hosts whose anti-bot challenge the request lane cannot pass while the
   * browser lane solves it. prod 2026-12-07 (kHcXkg): a publisher answered
   * the browser after 20.4 s of supplier time while every hedged request
   * lane failed with "Cloudflare was not solved on requestType request".
   * Their pages go straight to the browser lane: no extra request call at
   * the quiet mark. The sequential fallback to request mode still runs if
   * the browser fails.
   */
  private readonly browserHostUntil = new Map<string, number>();
  /** Exact URLs where request mode was refused while the browser answered. */
  private readonly browserOnlyUrlUntil = new Map<string, number>();
  /**
   * Hosts that answered a verified 403 or 429 in the last
   * HOST_REFUSAL_MEMORY_MS. prod 2026-12-07 21:01 (yM6fG744NllD3z5M): a model
   * fetched seven guessed pages of one Vercel site in parallel; the site
   * answered 404 five times, then 403, and the next fetch got no headers on
   * either lane (50 s browser, 25 s request through a Polish exit) while
   * other fetches of this process received scraper headers. The site was
   * holding our exits after refusing them, not the supplier failing.
   */
  private readonly hostRefusals = new Map<
    string,
    { statusCode: number; at: number }
  >();
  private readonly HOST_REFUSAL_MEMORY_MS = 2 * 60 * 1000;
  private readonly SCRAPPEY_API_URL = "https://publisher.scrappey.com/api/v1";
  private readonly REQUEST_MODE_PREFERENCE_MS = 30 * 60 * 1000;
  private readonly MAX_REQUEST_MODE_PREFERENCES = 256;
  private requestModeEvictionCount = 0;
  private readonly requestModeUntil = new Map<string, number>();
  private activeScrappeyAttempts = 0;
  private readonly scraperHeadersReceived: Record<ScrapeMode, number> = {
    browser: 0,
    request: 0,
  };
  private readonly hotCache = new Map<
    string,
    { content: string; byteLength: number; expiresAt: number }
  >();
  private hotCacheBytes = 0;

  private forgetHotCacheEntry(urlKey: string): void {
    const entry = this.hotCache.get(urlKey);
    if (entry) {
      this.hotCache.delete(urlKey);
      this.hotCacheBytes -= entry.byteLength;
    }
  }

  private rememberHotCacheEntry(urlKey: string, content: string): void {
    const byteLength = Buffer.byteLength(content);
    if (byteLength > HOT_CACHE_MAX_BYTES) {
      return;
    }
    this.forgetHotCacheEntry(urlKey);
    this.hotCache.set(urlKey, {
      content,
      byteLength,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
    this.hotCacheBytes += byteLength;
    for (const key of this.hotCache.keys()) {
      if (
        this.hotCacheBytes <= HOT_CACHE_MAX_BYTES &&
        this.hotCache.size <= HOT_CACHE_MAX_ENTRIES
      ) {
        break;
      }
      this.forgetHotCacheEntry(key);
    }
  }

  private cachedResult(
    url: string,
    content: string,
    cacheLookup: CacheLookupEvidence,
  ): FetchResult<FetchUrlResult> & { cacheLookup: CacheLookupEvidence } {
    return {
      ok: true,
      cacheLookup,
      data: {
        url,
        // Entries cached before inline images were stripped.
        content: stripInlineImageData(content),
        statusCode: 200,
        timeElapsed: 0,
        timestamp: Date.now(),
      },
    };
  }

  private isReusableRequestOutcome(
    attempt: ScrapeAttempt | undefined,
    notFoundRedirect: "none" | "same-origin" | "root-origin" = "none",
  ): boolean {
    const url = attempt?.targetUrlEvidence;
    return (
      attempt?.mode === "request" &&
      (attempt.failureStage === "target-no-content" ||
        (attempt.failureStage === "target-status" &&
          (attempt.targetStatusCode === 401 ||
            attempt.targetStatusCode === 403 ||
            attempt.targetStatusCode === 404 ||
            attempt.targetStatusCode === 429))) &&
      attempt.solutionVerified === true &&
      (url?.reportedRelation === "same-url" ||
        (notFoundRedirect !== "none" &&
          attempt.targetStatusCode === 404 &&
          url !== undefined &&
          !url.requestedHasQuery &&
          (url.reportedRelation === "different-path" ||
            (notFoundRedirect === "root-origin" &&
              url.reportedRelation === "different-origin" &&
              url.requestedPathDepth === 0))))
    );
  }

  private isBrowserTransportDeadline(
    attempt: ScrapeAttempt | undefined,
  ): boolean {
    return (
      attempt?.mode === "browser" &&
      attempt.deadlineFired &&
      (attempt.failureStage === "proxy-headers" ||
        (attempt.failureStage === "proxy-body" &&
          attempt.proxyBodyRead === "deadline"))
    );
  }

  private isBrowserProxyAuthenticationFailure(
    attempt: ScrapeAttempt | undefined,
  ): boolean {
    return (
      attempt?.mode === "browser" &&
      attempt.targetStatusCode === 407 &&
      (attempt.failureStage === "proxy-result" ||
        (attempt.failureStage === "proxy-status" &&
          attempt.upstreamStatus === 500 &&
          (attempt.proxyErrorCode === "CODE-0048" ||
            attempt.proxyErrorCode === "CODE-0050" ||
            attempt.proxyErrorCode === "CODE-0053" ||
            attempt.proxyErrorCode === "CODE-0059")))
    );
  }

  private isBrowserCode0021Failure(
    attempt: ScrapeAttempt | undefined,
  ): boolean {
    return (
      attempt?.mode === "browser" &&
      attempt.failureStage === "proxy-status" &&
      attempt.upstreamStatus === 500 &&
      attempt.proxyErrorCode === "CODE-0021" &&
      attempt.solutionVerified === false
    );
  }

  private isBrowserMissingTargetStatusFailure(
    attempt: ScrapeAttempt | undefined,
  ): boolean {
    return (
      attempt?.mode === "browser" &&
      attempt.failureStage === "proxy-body" &&
      attempt.invalidTargetStatusShape === "missing" &&
      attempt.solutionVerified === true
    );
  }

  private isQuietBrowserHost(url: string): boolean {
    const host = URL.parse(url)?.hostname;
    const until =
      host === undefined ? undefined : this.quietBrowserHostUntil.get(host);
    if (host === undefined || until === undefined) {
      return false;
    }
    if (until <= Date.now()) {
      this.quietBrowserHostUntil.delete(host);
      return false;
    }
    return true;
  }

  private rememberQuietBrowserHost(url: string): void {
    const host = URL.parse(url)?.hostname;
    if (host === undefined) {
      return;
    }
    this.browserHostUntil.delete(host);
    this.quietBrowserHostUntil.delete(host);
    this.quietBrowserHostUntil.set(
      host,
      Date.now() + this.REQUEST_MODE_PREFERENCE_MS,
    );
    if (this.quietBrowserHostUntil.size > this.MAX_REQUEST_MODE_PREFERENCES) {
      const oldest = this.quietBrowserHostUntil.keys().next().value;
      if (oldest !== undefined) {
        this.quietBrowserHostUntil.delete(oldest);
      }
    }
  }

  private static hostOf(url: string): string | undefined {
    return URL.parse(url)?.hostname;
  }

  private isBrowserHost(url: string): boolean {
    const host = FetchUrlService.hostOf(url);
    const until =
      host === undefined ? undefined : this.browserHostUntil.get(host);
    if (host === undefined || until === undefined) {
      return false;
    }
    if (until <= Date.now()) {
      this.browserHostUntil.delete(host);
      return false;
    }
    return true;
  }

  rememberHostRefusal(url: string, statusCode: number): void {
    const host = FetchUrlService.hostOf(url);
    if (host === undefined) {
      return;
    }
    this.hostRefusals.delete(host);
    this.hostRefusals.set(host, { statusCode, at: Date.now() });
    if (this.hostRefusals.size > this.MAX_REQUEST_MODE_PREFERENCES) {
      const oldest = this.hostRefusals.keys().next().value;
      if (oldest !== undefined) {
        this.hostRefusals.delete(oldest);
      }
    }
  }

  recentHostRefusal(
    url: string,
  ): { statusCode: number; msSinceRefusal: number } | undefined {
    const host = FetchUrlService.hostOf(url);
    const refusal =
      host === undefined ? undefined : this.hostRefusals.get(host);
    if (host === undefined || refusal === undefined) {
      return undefined;
    }
    const msSinceRefusal = Date.now() - refusal.at;
    if (msSinceRefusal > this.HOST_REFUSAL_MEMORY_MS) {
      this.hostRefusals.delete(host);
      return undefined;
    }
    return { statusCode: refusal.statusCode, msSinceRefusal };
  }

  private rememberBrowserHost(url: string): void {
    const host = FetchUrlService.hostOf(url);
    if (host === undefined) {
      return;
    }
    // One lane decision per host: the newest evidence wins.
    this.quietBrowserHostUntil.delete(host);
    this.browserHostUntil.delete(host);
    this.browserHostUntil.set(
      host,
      Date.now() + this.REQUEST_MODE_PREFERENCE_MS,
    );
    if (this.browserHostUntil.size > this.MAX_REQUEST_MODE_PREFERENCES) {
      const oldest = this.browserHostUntil.keys().next().value;
      if (oldest !== undefined) {
        this.browserHostUntil.delete(oldest);
      }
    }
  }

  private rememberRequestMode(urlKey: string): void {
    this.requestModeUntil.delete(urlKey);
    this.requestModeUntil.set(
      urlKey,
      Date.now() + this.REQUEST_MODE_PREFERENCE_MS,
    );
    if (this.requestModeUntil.size > this.MAX_REQUEST_MODE_PREFERENCES) {
      const oldest = this.requestModeUntil.keys().next().value;
      if (oldest !== undefined) {
        this.requestModeUntil.delete(oldest);
        this.requestModeEvictionCount++;
      }
    }
  }

  async fetchGuarded(
    url: string,
    fetchImpl: typeof globalThis.fetch,
    onTarget: (target: URL) => Promise<void>,
    signal: AbortSignal,
  ): Promise<FetchUrlOutcome> {
    const validation = this.validateUrl(url);
    if (!validation.ok) {
      return validation;
    }
    await onTarget(new URL(url));
    const direct = await fetchDirect(
      url,
      fetchImpl,
      this.REQUEST_MODE_DEADLINE_MS,
      {
        strict: true,
        onTarget,
        signal,
      },
    );
    if (!direct.ok) {
      const { outcome, status } = direct.evidence;
      const refused = outcome === "ssrf-refused";
      return {
        ok: false,
        error: refused
          ? PUBLIC_FETCH_URL_HINT
          : "Public page could not be fetched",
        isCallerError: refused,
        ...(refused && { urlRejection: "private-target" }),
        ...(status !== undefined && { targetStatusCode: status }),
        ...(outcome === "robots-disallowed" && {
          targetStatusCode: 403,
          failureStage: "target-status",
        }),
        isTimeout: outcome === "deadline",
        directLane: direct.evidence,
      };
    }
    const markdown = await convertHtmlInWorker(direct.html, direct.currentUrl);
    if (!markdown.ok) {
      return { ok: false, error: markdown.error, directLane: direct.evidence };
    }
    return {
      ok: true,
      directLane: direct.evidence,
      data: {
        url: direct.currentUrl,
        content: markdown.data,
        statusCode: direct.statusCode,
        timeElapsed: direct.evidence.elapsedMs,
        timestamp: Date.now(),
      },
    };
  }

  async fetchUrl(
    url: string,
    fetchImpl: typeof globalThis.fetch,
  ): Promise<FetchUrlOutcome> {
    const validateResult = this.validateUrl(url);
    if (!validateResult.ok) {
      return validateResult;
    }

    // Reuse a freshly scraped page while its shared storage write finishes,
    // even if enumerating the shared cache is currently slow.
    const urlKey = cacheKey(url);
    const cacheStartedAt = performance.now();
    const hot = this.hotCache.get(urlKey);
    if (hot && hot.expiresAt > Date.now()) {
      return this.cachedResult(url, hot.content, {
        elapsedMs: Math.round(performance.now() - cacheStartedAt),
        outcome: "hit",
        source: "memory",
      });
    }
    this.forgetHotCacheEntry(urlKey);

    const { cached, phase } = await readFromCacheWithinBudget(url);
    const cacheLookup: CacheLookupEvidence = {
      elapsedMs: Math.round(performance.now() - cacheStartedAt),
      source: "storage",
      phase,
      outcome:
        cached === undefined
          ? "deadline"
          : cached === CACHE_READ_FAILED
            ? "read-failed"
            : cached === null
              ? "miss"
              : "hit",
    };
    if (typeof cached === "string") {
      return this.cachedResult(url, cached, cacheLookup);
    }

    const preference = this.requestModeUntil.get(urlKey);
    const remaining = preference === undefined ? null : preference - Date.now();
    const preferRequest = remaining !== null && remaining > 0;
    const requestModePreference: RequestModePreferenceEvidence = {
      prior:
        preference === undefined
          ? "absent"
          : preferRequest
            ? "active"
            : "expired",
      saved: false,
      remainingMsAtStart: remaining,
      trackedUrlsAtStart: this.requestModeUntil.size,
      retiredBy: null,
      evictionCount: this.requestModeEvictionCount,
    };
    const scraperStartedAt = performance.now();
    const scrappeyResult = await this.fetchFromScrappey(
      url,
      fetchImpl,
      false,
      preferRequest,
    );
    const [firstAttempt, secondAttempt] = scrappeyResult.scraperAttempts ?? [];
    if (
      preference !== undefined &&
      (!preferRequest ||
        (!firstAttempt?.ok &&
          !this.isReusableRequestOutcome(firstAttempt, "root-origin"))) &&
      this.requestModeUntil.get(urlKey) === preference
    ) {
      this.requestModeUntil.delete(urlKey);
      requestModePreference.retiredBy = preferRequest
        ? "preferred-request-failed"
        : "expired";
    }

    let scrappeyResponse: ScrappeyResponse;
    let directLane: DirectLaneEvidence | undefined;
    if (!scrappeyResult.ok) {
      // Reuse the lane that answered for this exact input. A verified 404
      // after a redirect can qualify after a browser timeout or missing
      // status. Cross-origin redirects qualify only from a queryless root.
      // The next request still follows redirects live from the original URL.
      const requestStatus = secondAttempt?.targetStatusCode;
      const browserDeadline = this.isBrowserTransportDeadline(firstAttempt);
      const browserMissingStatus =
        this.isBrowserMissingTargetStatusFailure(firstAttempt);
      if (
        this.isReusableRequestOutcome(
          secondAttempt,
          browserMissingStatus
            ? "root-origin"
            : browserDeadline
              ? "same-origin"
              : "none",
        ) &&
        (browserDeadline ||
          (requestStatus === 204 &&
            this.isBrowserCode0021Failure(firstAttempt) &&
            firstAttempt?.targetStatusCode === 204) ||
          ((requestStatus === 401 ||
            requestStatus === 403 ||
            requestStatus === 404) &&
            (this.isBrowserProxyAuthenticationFailure(firstAttempt) ||
              browserMissingStatus ||
              (this.isBrowserCode0021Failure(firstAttempt) &&
                firstAttempt?.targetStatusCode === undefined))))
      ) {
        this.rememberRequestMode(urlKey);
        requestModePreference.saved = true;
      }
      if (!this.directLaneEligible(url, scrappeyResult)) {
        return { ...scrappeyResult, cacheLookup, requestModePreference };
      }
      // The direct lane gets what is left of the scraper budget, capped
      // like the request lane, so the tool still answers in time.
      const directDeadlineMs = Math.min(
        this.REQUEST_MODE_DEADLINE_MS,
        Math.round(this.TIMEOUT - (performance.now() - scraperStartedAt)),
      );
      const direct: DirectLaneResult =
        directDeadlineMs > 0
          ? await fetchDirect(url, fetchImpl, directDeadlineMs)
          : {
              ok: false,
              evidence: {
                outcome: "no-budget",
                deadlineMs: directDeadlineMs,
                elapsedMs: 0,
              },
            };
      if (!direct.ok) {
        return {
          ...scrappeyResult,
          cacheLookup,
          requestModePreference,
          directLane: direct.evidence,
        };
      }
      directLane = direct.evidence;
      scrappeyResponse = {
        solution: {
          response: direct.html,
          currentUrl: direct.currentUrl,
          statusCode: direct.statusCode,
        },
        timeElapsed: direct.evidence.elapsedMs,
        targetStatusReported: true,
      };
    } else {
      scrappeyResponse = scrappeyResult.data;
    }

    const conversionStartedAt = performance.now();
    const markdownResult = await convertHtmlInWorker(
      scrappeyResponse.solution.response,
      scrappeyResponse.solution.currentUrl,
    );
    const htmlConversionMs = Math.round(
      performance.now() - conversionStartedAt,
    );
    if (!markdownResult.ok) {
      return {
        ok: false,
        error: markdownResult.error,
        cacheLookup,
        requestModePreference,
        scraperAttempts: scrappeyResult.scraperAttempts,
        laneMemory: scrappeyResult.laneMemory,
        directLane,
        htmlConversionDetail: {
          status: markdownResult.conversionStatus,
          elapsedMs: htmlConversionMs,
          inputChars: scrappeyResponse.solution.response.length,
          workerEvidence: markdownResult.workerEvidence,
        },
      };
    }

    const content = markdownResult.data;

    const browserAttempt = firstAttempt;
    const requestAttempt = secondAttempt;
    // Reuse a verified exact-URL page when the request lane beat a quiet
    // browser or recovered a failed browser run.
    if (
      browserAttempt?.mode === "browser" &&
      (browserAttempt.cancelledByHedge === true ||
        this.isBrowserTransportDeadline(browserAttempt) ||
        this.isBrowserMissingTargetStatusFailure(browserAttempt) ||
        this.isBrowserProxyAuthenticationFailure(browserAttempt) ||
        (browserAttempt.failureStage === "proxy-result" &&
          browserAttempt.upstreamStatus === 200 &&
          browserAttempt.proxyErrorCode === "CODE-0002" &&
          browserAttempt.solutionVerified === false &&
          browserAttempt.invalidTargetStatusShape === "missing") ||
        (browserAttempt.failureStage === "proxy-status" &&
          browserAttempt.upstreamStatus === 500 &&
          browserAttempt.proxyErrorCode === "CODE-0019") ||
        this.isBrowserCode0021Failure(browserAttempt)) &&
      requestAttempt?.mode === "request" &&
      requestAttempt.solutionVerified === true &&
      // Any verified 2xx page: prod 2026-12-07 a publisher answered 203
      // (Non-Authoritative Information) and the host was never remembered.
      scrappeyResponse.solution.statusCode >= 200 &&
      scrappeyResponse.solution.statusCode < 300 &&
      requestAttempt.targetUrlEvidence?.reportedRelation === "same-url" &&
      content.trim().length > 0
    ) {
      this.rememberRequestMode(urlKey);
      requestModePreference.saved = true;
      if (
        browserAttempt.cancelledByHedge === true ||
        requestAttempt.hedgeStartedAtMs !== undefined
      ) {
        this.rememberQuietBrowserHost(url);
      }
    }

    if (
      scrappeyResponse.solution.statusCode === 200 &&
      scrappeyResponse.targetStatusReported
    ) {
      this.rememberHotCacheEntry(urlKey, content);
      // Cache entries represent successful content and replay as HTTP 200.
      void writeToCache(url, content);
    }

    return {
      ok: true,
      cacheLookup,
      htmlConversionMs,
      requestModePreference,
      scraperAttempts: scrappeyResult.scraperAttempts,
      laneMemory: scrappeyResult.laneMemory,
      statuslessPageMode: scrappeyResult.ok
        ? scrappeyResult.statuslessPageMode
        : undefined,
      directLane,
      data: {
        url: scrappeyResponse.solution.currentUrl,
        content,
        statusCode: scrappeyResponse.solution.statusCode,
        timeElapsed: scrappeyResponse.timeElapsed,
        timestamp: Date.now(),
      },
    };
  }

  /**
   * Fetch a page's raw HTML through Scrappey (no cache, no Markdown). For
   * callers that parse page data themselves (embedded JSON on anti-bot sites).
   */
  async fetchRawHtml(
    url: string,
    fetchImpl: typeof globalThis.fetch,
  ): Promise<
    FetchResult<{ html: string; statusCode: number; currentUrl: string }>
  > {
    const validateResult = this.validateUrl(url);
    if (!validateResult.ok) {
      return validateResult;
    }
    const result = await this.fetchFromScrappey(url, fetchImpl, true);
    if (!result.ok) {
      return result;
    }
    return {
      ok: true,
      scraperAttempts: result.scraperAttempts,
      statuslessPageMode: result.statuslessPageMode,
      data: {
        html: result.data.solution.response,
        statusCode: result.data.solution.statusCode,
        currentUrl: result.data.solution.currentUrl,
      },
    };
  }

  /** Try the other mode once when the first mode could not verify the page. */
  private async fetchFromScrappey(
    url: string,
    fetchImpl: typeof globalThis.fetch,
    allowTargetErrorHtml: boolean,
    preferRequest = false,
  ): Promise<FetchResult<ScrappeyResponse>> {
    // GitHub serves raw repository files from its download origin. The
    // browser lane took 50 s to time out on a saved production sample that
    // plain request mode fetched in 4 s. Keep the browser fallback.
    const rawGithub = URL.parse(url)?.hostname === "raw.githubusercontent.com";
    const requestFirst = preferRequest || rawGithub;
    const attempts: ScrapeAttempt[] = [];
    const kept: KeptStatuslessPage = {};
    const urlKey = cacheKey(url);
    const browserOnlyUrl = !requestFirst && this.isBrowserOnlyUrl(urlKey);
    const browserHost =
      !requestFirst && !browserOnlyUrl && this.isBrowserHost(url);
    const quietBrowserHost =
      !requestFirst &&
      !browserOnlyUrl &&
      !browserHost &&
      this.isQuietBrowserHost(url);
    const laneMemory: FetchLaneMemory = preferRequest
      ? "request-url"
      : rawGithub
        ? "raw-github"
        : browserOnlyUrl
          ? "browser-only-url"
          : browserHost
            ? "browser-host"
            : quietBrowserHost
              ? "quiet-browser-host"
              : "none";
    if (!requestFirst && !browserOnlyUrl && !browserHost) {
      return keepStatuslessPage(
        {
          ...(await this.hedgedScrappeyAttempts(
            url,
            urlKey,
            fetchImpl,
            allowTargetErrorHtml,
            quietBrowserHost,
            kept,
          )),
          laneMemory,
        },
        kept,
      );
    }
    const first = await this.timedScrappeyAttempt(
      url,
      requestFirst ? "request" : "browser",
      fetchImpl,
      allowTargetErrorHtml,
      attempts,
      kept,
    );
    if (first.ok || !shouldRetryScrapeMode(first)) {
      return keepStatuslessPage(
        { ...first, scraperAttempts: attempts, laneMemory },
        kept,
      );
    }
    const second = await this.timedScrappeyAttempt(
      url,
      requestFirst ? "browser" : "request",
      fetchImpl,
      allowTargetErrorHtml,
      attempts,
      kept,
    );
    return keepStatuslessPage(
      { ...second, scraperAttempts: attempts, laneMemory },
      kept,
    );
  }

  /**
   * The direct lane runs only when both scraper lanes ran and failed at the
   * supplier: no lane verified a site status or a site-side network failure,
   * the caller's input was fine, and the host did not just refuse us (that
   * answer stays the site's refusal).
   */
  private directLaneEligible(
    url: string,
    result: Extract<FetchResult<ScrappeyResponse>, { ok: false }>,
  ): boolean {
    const attempts = result.scraperAttempts ?? [];
    const modes = new Set(attempts.map((attempt) => attempt.mode));
    return (
      !result.isCallerError &&
      result.urlRejection === undefined &&
      modes.has("browser") &&
      modes.has("request") &&
      attempts.every(
        (attempt) =>
          !attempt.ok &&
          attempt.failureStage?.startsWith("proxy-") === true &&
          !(
            attempt.solutionVerified === true &&
            attempt.targetStatusCode !== undefined &&
            attempt.targetStatusCode !== 407
          ),
      ) &&
      this.recentHostRefusal(url) === undefined
    );
  }

  private isBrowserOnlyUrl(urlKey: string): boolean {
    const until = this.browserOnlyUrlUntil.get(urlKey);
    if (until === undefined) {
      return false;
    }
    if (until <= Date.now()) {
      this.browserOnlyUrlUntil.delete(urlKey);
      return false;
    }
    return true;
  }

  private rememberBrowserOnlyUrl(urlKey: string): void {
    this.browserOnlyUrlUntil.delete(urlKey);
    this.browserOnlyUrlUntil.set(
      urlKey,
      Date.now() + this.REQUEST_MODE_PREFERENCE_MS,
    );
    if (this.browserOnlyUrlUntil.size > this.MAX_REQUEST_MODE_PREFERENCES) {
      const oldest = this.browserOnlyUrlUntil.keys().next().value;
      if (oldest !== undefined) {
        this.browserOnlyUrlUntil.delete(oldest);
      }
    }
  }

  /**
   * Browser first; when it stays quiet past BROWSER_QUIET_HEDGE_MS, request
   * mode starts beside it and the first successful lane wins (the other is
   * cancelled). Without a hedge this is the plain browser-then-request
   * fallback. Attempts are reported browser first, request second.
   */
  private async hedgedScrappeyAttempts(
    url: string,
    urlKey: string,
    fetchImpl: typeof globalThis.fetch,
    allowTargetErrorHtml: boolean,
    quietBrowserHost: boolean,
    kept: KeptStatuslessPage,
  ): Promise<FetchResult<ScrappeyResponse>> {
    const browserAttempts: ScrapeAttempt[] = [];
    const requestAttempts: ScrapeAttempt[] = [];
    const ordered = (): ScrapeAttempt[] => [
      ...browserAttempts,
      ...requestAttempts,
    ];
    const browserCancel = new AbortController();
    const startedAt = performance.now();
    const browserRun = this.timedScrappeyAttempt(
      url,
      "browser",
      fetchImpl,
      allowTargetErrorHtml,
      browserAttempts,
      kept,
      browserCancel.signal,
    );
    let quietTimer: ReturnType<typeof setTimeout> | undefined;
    const quiet = new Promise<"quiet">((resolve) => {
      quietTimer = setTimeout(
        () => resolve("quiet"),
        quietBrowserHost ? 0 : this.BROWSER_QUIET_HEDGE_MS,
      );
    });
    const early = await Promise.race([browserRun, quiet]);
    clearTimeout(quietTimer);
    if (early !== "quiet") {
      if (early.ok || !shouldRetryScrapeMode(early)) {
        return { ...early, scraperAttempts: ordered() };
      }
      const fallback = await this.timedScrappeyAttempt(
        url,
        "request",
        fetchImpl,
        allowTargetErrorHtml,
        requestAttempts,
        kept,
      );
      return { ...fallback, scraperAttempts: ordered() };
    }

    const requestCancel = new AbortController();
    const hedgeStartedAtMs = Math.round(performance.now() - startedAt);
    const requestRun = this.timedScrappeyAttempt(
      url,
      "request",
      fetchImpl,
      allowTargetErrorHtml,
      requestAttempts,
      kept,
      requestCancel.signal,
      hedgeStartedAtMs,
    );
    const first = await Promise.race([
      browserRun.then((result) => ({ lane: "browser" as const, result })),
      requestRun.then((result) => ({ lane: "request" as const, result })),
    ]);
    if (
      first.result.ok ||
      (!first.result.ok &&
        first.result.solutionVerified === true &&
        first.result.failureStage === "target-status" &&
        first.result.targetStatusCode !== undefined &&
        TERMINAL_VERIFIED_TARGET_STATUSES.has(first.result.targetStatusCode))
    ) {
      (first.lane === "browser" ? requestCancel : browserCancel).abort();
      return { ...first.result, scraperAttempts: ordered() };
    }
    const [browser, request] =
      first.lane === "browser"
        ? [first.result, await requestRun]
        : [await browserRun, first.result];
    if (browser.ok) {
      // Only a denial from this URL establishes a reason to prefer the
      // browser. A scraper-side error can recover on the next request.
      if (
        !request.ok &&
        request.solutionVerified === true &&
        request.failureStage === "target-status" &&
        request.targetUrlEvidence?.reportedRelation === "same-url" &&
        (request.targetStatusCode === 401 || request.targetStatusCode === 403)
      ) {
        this.rememberBrowserOnlyUrl(urlKey);
      }
      // The supplier says request mode cannot pass this site's anti-bot
      // challenge: the host's other pages skip the request call.
      if (
        !request.ok &&
        request.solutionVerified !== true &&
        request.supplierError?.reportsUnsolvedChallenge === true
      ) {
        this.rememberBrowserHost(url);
      }
      return { ...browser, scraperAttempts: ordered() };
    }
    if (request.ok) {
      return { ...request, scraperAttempts: ordered() };
    }
    // Same final result as the sequential fallback: a browser failure that
    // the other mode cannot recover stays the reported one.
    const final = shouldRetryScrapeMode(browser) ? request : browser;
    return { ...final, scraperAttempts: ordered() };
  }

  private async timedScrappeyAttempt(
    url: string,
    mode: ScrapeMode,
    fetchImpl: typeof globalThis.fetch,
    allowTargetErrorHtml: boolean,
    attempts: ScrapeAttempt[],
    kept: KeptStatuslessPage,
    cancel?: AbortSignal,
    hedgeStartedAtMs?: number,
  ): Promise<FetchResult<ScrappeyResponse>> {
    const deadlineMs =
      mode === "browser"
        ? this.BROWSER_DEADLINE_MS
        : this.REQUEST_MODE_DEADLINE_MS;
    const startedAt = performance.now();
    const startedAtUtc = new Date().toISOString();
    const headersDeadline = AbortSignal.timeout(deadlineMs);
    const attemptDeadline = new AbortController();
    const deadline = attemptDeadline.signal;
    const signal = cancel ? AbortSignal.any([deadline, cancel]) : deadline;
    const headersAtStart = { ...this.scraperHeadersReceived };
    // Measure callback delivery separately from when the fetch settles.
    let deadlineAbortMs: number | undefined;
    const abortAttempt = (reason: DOMException | Error): void => {
      if (deadline.aborted) {
        return;
      }
      deadlineAbortMs = Math.round(performance.now() - startedAt);
      attemptDeadline.abort(reason);
    };
    const onHeadersDeadlineAbort = (): void => {
      abortAttempt(
        headersDeadline.reason instanceof Error
          ? headersDeadline.reason
          : new DOMException("The operation timed out.", "TimeoutError"),
      );
    };
    if (headersDeadline.aborted) {
      onHeadersDeadlineAbort();
    } else {
      headersDeadline.addEventListener("abort", onHeadersDeadlineAbort, {
        once: true,
      });
    }
    let bodyDeadline: AbortSignal | undefined;
    const onBodyDeadlineAbort = (): void => {
      abortAttempt(
        bodyDeadline?.reason instanceof Error
          ? bodyDeadline.reason
          : new DOMException("The operation timed out.", "TimeoutError"),
      );
    };
    const extendForBodyRead = (): void => {
      if (deadline.aborted || cancel?.aborted || this.BODY_READ_GRACE_MS <= 0) {
        return;
      }
      const remainingMs = deadlineMs - (performance.now() - startedAt);
      if (remainingMs >= this.BODY_READ_GRACE_MS) {
        return;
      }
      headersDeadline.removeEventListener("abort", onHeadersDeadlineAbort);
      bodyDeadline = AbortSignal.timeout(this.BODY_READ_GRACE_MS);
      if (bodyDeadline.aborted) {
        onBodyDeadlineAbort();
      } else {
        bodyDeadline.addEventListener("abort", onBodyDeadlineAbort, {
          once: true,
        });
      }
    };
    const otherAttemptsAtStart = this.activeScrappeyAttempts++;
    // Capture the cancellation synchronously so the winner can return while
    // the losing transport finishes. Each hedged lane owns its attempt list.
    const attemptIndex = attempts.length;
    const recordHedgeCancel = (): void => {
      attempts[attemptIndex] = {
        mode,
        ok: false,
        startedAt: startedAtUtc,
        elapsedMs: Math.round(performance.now() - startedAt),
        deadlineMs,
        deadlineFired: deadline.aborted,
        deadlineAbortMs,
        cancelledByHedge: !deadline.aborted,
        hedgeStartedAtMs,
        otherAttemptsAtStart,
      };
    };
    cancel?.addEventListener("abort", recordHedgeCancel, { once: true });
    let result: ScrappeyAttemptResult;
    try {
      result = await this.requestScrappey(
        url,
        signal,
        fetchImpl,
        mode,
        allowTargetErrorHtml,
        extendForBodyRead,
      );
    } finally {
      this.activeScrappeyAttempts--;
      headersDeadline.removeEventListener("abort", onHeadersDeadlineAbort);
      bodyDeadline?.removeEventListener("abort", onBodyDeadlineAbort);
      cancel?.removeEventListener("abort", recordHedgeCancel);
    }
    const cancelledByHedge = cancel?.aborted === true && !deadline.aborted;
    // Other responses show whether this process received scraper headers
    // during the gap. A response here cannot establish this attempt's phase.
    const peerHeadersDuringAttempt =
      result.failureStage === "proxy-headers"
        ? {
            browser:
              this.scraperHeadersReceived.browser - headersAtStart.browser,
            request:
              this.scraperHeadersReceived.request - headersAtStart.request,
          }
        : undefined;
    attempts[attemptIndex] = {
      mode,
      ok: result.ok,
      startedAt: startedAtUtc,
      elapsedMs: Math.round(performance.now() - startedAt),
      deadlineMs,
      deadlineFired:
        !cancelledByHedge &&
        ((!result.ok && result.deadlineFired === true) || deadline.aborted),
      deadlineAbortMs,
      ...(cancelledByHedge ? { cancelledByHedge } : {}),
      ...(hedgeStartedAtMs === undefined ? {} : { hedgeStartedAtMs }),
      otherAttemptsAtStart,
      otherAttemptsAtFinish: this.activeScrappeyAttempts,
      providerStepEvidence: result.ok
        ? undefined
        : {
            peerHeadersDuringAttempt,
            supplierError: result.supplierError,
            supplierAccessRefusal: result.supplierAccessRefusal,
            command: SCRAPPEY_REQUEST_COMMAND,
            requestTypeField: mode === "request" ? "request" : "omitted",
            proxyCountry: this.requestLaneProxyCountry(url, mode),
            supplierRedirected: result.supplierRedirected,
          },
      failureStage: result.failureStage,
      headersMs: result.headersMs,
      bodyMs: result.bodyMs,
      bodyChars: result.bodyChars,
      decodeMs: result.decodeMs,
      decodeMode: result.decodeMode,
      decodeWorkerEvidence: result.decodeWorkerEvidence,
      transportCode: result.transportCode,
      transportErrorName: result.transportErrorName,
      transportSyscall: result.transportSyscall,
      proxyBodyRead: result.proxyBodyRead,
      proxyBodyDeclaredBytes: result.proxyBodyDeclaredBytes,
      proxyBodyEncoding: result.proxyBodyEncoding,
      proxyPageIssues: result.proxyPageIssues,
      invalidTargetStatusShape: result.invalidTargetStatusShape,
      proxyBodyStatus: result.proxyBodyStatus,
      proxyRequestId: result.proxyRequestId,
      proxyEdgeRequestId: result.proxyEdgeRequestId,
      proxySessionId: result.proxySessionId,
      proxyErrorCode: result.proxyErrorCode,
      proxyReportedElapsedMs: result.proxyReportedElapsedMs,
      supplierAntibotProvider: result.supplierAntibotProvider,
      solutionVerified: result.solutionVerified,
      upstreamStatus: result.upstreamStatus,
      targetStatusCode: result.targetStatusCode,
      targetNetworkFailure: result.targetNetworkFailure,
      targetUrlEvidence: result.targetUrlEvidence,
      error: result.ok ? undefined : result.error,
    };
    if (!result.ok && result.statuslessPage) {
      // The page stays out of the result, which reaches the logs.
      const { statuslessPage, ...failure } = result;
      kept.page = statuslessPage;
      kept.mode = mode;
      return failure;
    }
    return result;
  }

  /**
   * The request lane exits in the host's country (see proxy-country.ts): a
   * geofenced national site never answers the default pool. The browser lane
   * keeps the default pool, so sites reachable worldwide are unaffected.
   */
  private requestLaneProxyCountry(
    url: string,
    mode: ScrapeMode,
  ): string | undefined {
    if (mode !== "request") {
      return undefined;
    }
    try {
      return proxyCountryForHost(new URL(url).hostname);
    } catch {
      return undefined;
    }
  }

  private async requestScrappey(
    url: string,
    signal: AbortSignal,
    fetchImpl: typeof globalThis.fetch,
    mode: ScrapeMode,
    allowTargetErrorHtml: boolean,
    onHeadersReceived?: () => void,
  ): Promise<ScrappeyAttemptResult> {
    const apiUrl = `${this.SCRAPPEY_API_URL}?key=${agentEnv.SCRAPPEY_API_KEY}`;
    const proxyCountry = this.requestLaneProxyCountry(url, mode);
    const proxyStartedAt = performance.now();
    const evidence: ScrapeResponseEvidence = {};

    try {
      const response = await fetchImpl(apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          cmd: SCRAPPEY_REQUEST_COMMAND,
          url: url,
          // "browser" is Scrappey's default; only the fallback names a mode.
          ...(mode === "request" ? { requestType: "request" } : {}),
          ...(proxyCountry ? { proxyCountry } : {}),
        }),
        signal,
      });
      onHeadersReceived?.();
      this.scraperHeadersReceived[mode]++;
      const headersAt = performance.now();
      evidence.headersMs = Math.round(headersAt - proxyStartedAt);
      evidence.upstreamStatus = response.status;
      evidence.supplierRedirected = response.redirected;
      evidence.proxyRequestId = response.headers
        .get("x-request-id")
        ?.match(/^[a-zA-Z0-9._:-]{1,128}$/)?.[0];
      evidence.proxyEdgeRequestId = response.headers
        .get("cf-ray")
        ?.match(/^[a-f0-9]{16}-[A-Z]{3}$/)?.[0];

      // Error bodies can contain target content, cookies and proxy details.
      // Keep only documented correlation and outcome fields.
      let raw: string | undefined;
      try {
        raw = await response.text();
        evidence.proxyBodyRead = "complete";
      } catch (error) {
        evidence.proxyBodyRead = signal.aborted ? "deadline" : "stream-error";
        const contentLength = response.headers.get("content-length");
        if (contentLength && /^\d{1,15}$/.test(contentLength)) {
          evidence.proxyBodyDeclaredBytes = Number(contentLength);
        }
        const encoding =
          response.headers.get("content-encoding")?.toLowerCase() || "identity";
        evidence.proxyBodyEncoding =
          encoding === "identity" ||
          encoding === "gzip" ||
          encoding === "br" ||
          encoding === "deflate" ||
          encoding === "zstd"
            ? encoding
            : "other";
        if (error instanceof Error) {
          Object.assign(evidence, describeScraperTransportError(error));
        }
      }
      evidence.bodyMs = Math.round(performance.now() - headersAt);

      evidence.bodyChars = raw?.length;
      const decoded =
        raw === undefined
          ? undefined
          : await decodeScrappeyBody(raw, response.ok, signal);
      const envelope = decoded?.envelope;
      const page = envelope?.page;
      if (decoded) {
        evidence.decodeMs = decoded.elapsedMs;
        evidence.decodeMode = decoded.mode;
        evidence.decodeWorkerEvidence = decoded.workerEvidence;
        evidence.proxyBodyRead =
          envelope?.outcome === "decoded"
            ? "complete"
            : envelope?.outcome === "invalid-json"
              ? "invalid-json"
              : signal.aborted
                ? "deadline"
                : "decode-worker-failed";
        const status = envelope?.status;
        evidence.proxyBodyStatus = status?.data ?? status?.status;
        evidence.proxySessionId = status?.session;
        evidence.proxyReportedElapsedMs = status?.timeElapsed;
        evidence.supplierAntibotProvider =
          status?.solution?.detectedAntibotProviders?.primaryProvider;
        evidence.proxyErrorCode = status?.error?.match(/\bCODE-\d{4}\b/)?.[0];
        evidence.supplierError = status?.error
          ? describeSupplierError(status.error)
          : undefined;
        evidence.targetStatusCode = status?.solution?.statusCode;
        evidence.solutionVerified = status?.solution?.verified;
        evidence.targetNetworkFailure = targetNetworkFailure(status?.error);
        evidence.invalidTargetStatusShape = envelope?.invalidTargetStatusShape;
        if (
          response.ok &&
          evidence.solutionVerified === true &&
          evidence.targetStatusCode !== undefined
        ) {
          evidence.targetUrlEvidence = describeTargetUrl(
            url,
            status?.solution?.currentUrl,
          );
        }
      }

      const failure = {
        ...evidence,
        proxyElapsedMs: Math.round(performance.now() - proxyStartedAt),
        deadlineFired: signal.aborted,
      };

      if (!response.ok) {
        const supplierAccessRefusal =
          response.status === 401 ||
          response.status === 402 ||
          response.status === 403
            ? describeSupplierAccessRefusal(raw, envelope?.status?.error)
            : undefined;
        const target = evidence.targetStatusCode
          ? `Target HTTP ${evidence.targetStatusCode}.`
          : "No target HTTP status reported.";
        const verification =
          evidence.solutionVerified === false
            ? " Scraper solution unverified."
            : "";
        return {
          ...failure,
          supplierAccessRefusal,
          ok: false,
          // eslint-disable-next-line i18next/no-literal-string
          error: `Scrappey HTTP ${response.status}. ${target}${verification}`,
          failureStage: "proxy-status",
          // Scrappey's status is about OUR API call, not the target page (a
          // page 404 comes back as 200 + solution.statusCode). Only a rejected
          // URL (400/422) is the caller's; 401/402/403/429 mean our key,
          // balance or quota broke - those must stay errors.
          isCallerError: response.status === 400 || response.status === 422,
        };
      }

      const targetStatusCode = evidence.targetStatusCode;
      if (
        !allowTargetErrorHtml &&
        targetStatusCode === 204 &&
        evidence.solutionVerified === true &&
        evidence.proxyBodyStatus === "success"
      ) {
        return {
          ...failure,
          ok: false,
          // eslint-disable-next-line i18next/no-literal-string
          error: "Target HTTP 204.",
          failureStage: "target-no-content",
        };
      }

      const targetRejected =
        targetStatusCode !== undefined && targetStatusCode >= 400;
      const rawTargetPage =
        targetRejected &&
        targetStatusCode !== 407 &&
        allowTargetErrorHtml &&
        page !== undefined;
      if (
        targetRejected &&
        targetStatusCode !== 407 &&
        !rawTargetPage &&
        evidence.solutionVerified !== false
      ) {
        return {
          ...failure,
          ok: false,
          // eslint-disable-next-line i18next/no-literal-string
          error: `Target HTTP ${targetStatusCode}.`,
          failureStage: "target-status",
        };
      }

      const reportedFailure =
        evidence.proxyBodyStatus !== undefined &&
        evidence.proxyBodyStatus !== "success";
      if (targetStatusCode === 407) {
        return {
          ...failure,
          ok: false,
          error: "Scrappey proxy authentication required",
          failureStage: "proxy-result",
        };
      }
      if (
        evidence.targetNetworkFailure &&
        (reportedFailure || evidence.solutionVerified === false)
      ) {
        return {
          ...failure,
          ok: false,
          error: "Scrappey reported a target connection failure",
          failureStage: "target-network",
        };
      }
      if (
        !rawTargetPage &&
        (reportedFailure || evidence.solutionVerified === false)
      ) {
        return {
          ...failure,
          ok: false,
          error: reportedFailure
            ? "Scrappey reported a failed request"
            : "Scrappey could not verify the page",
          failureStage: "proxy-result",
        };
      }

      // Verified, successful run with the page HTML but no target status
      // (prod KJUjRJn0, yM6fG744): the page may be the site's error page, so
      // the other lane still runs; this page is the answer only when that
      // lane cannot report a verified status either.
      const statuslessPage =
        !page &&
        evidence.solutionVerified === true &&
        evidence.proxyBodyStatus === "success" &&
        evidence.invalidTargetStatusShape === "missing" &&
        envelope?.statuslessPage
          ? {
              solution: {
                response: envelope.statuslessPage.solution.response,
                currentUrl: envelope.statuslessPage.solution.currentUrl ?? url,
                statusCode: 200,
              },
              timeElapsed:
                evidence.proxyReportedElapsedMs ?? failure.proxyElapsedMs,
              targetStatusReported: false,
            }
          : undefined;

      if (!page) {
        return {
          ...failure,
          proxyPageIssues: envelope?.pageIssues,
          statuslessPage,
          ok: false,
          // eslint-disable-next-line i18next/no-literal-string
          error: "No content received from Scrappey API",
          isTimeout: evidence.proxyBodyRead === "deadline",
          failureStage: "proxy-body",
        };
      }

      return {
        ...evidence,
        ok: true,
        data: {
          solution: {
            ...page.solution,
            currentUrl: page.solution.currentUrl ?? url,
          },
          timeElapsed:
            evidence.proxyReportedElapsedMs ?? failure.proxyElapsedMs,
          targetStatusReported: true,
        },
      };
    } catch (error) {
      // Transport messages may echo the authenticated scraper URL.
      const isTimeout =
        signal.aborted ||
        (error instanceof Error &&
          (error.name === "AbortError" || error.name === "TimeoutError"));
      return {
        ...evidence,
        ...(error instanceof Error ? describeScraperTransportError(error) : {}),
        ok: false,
        error: isTimeout
          ? "Scrappey request timed out"
          : "Scrappey request failed",
        proxyElapsedMs: Math.round(performance.now() - proxyStartedAt),
        deadlineFired: signal.aborted,
        isTimeout,
        failureStage:
          evidence.upstreamStatus === undefined
            ? "proxy-headers"
            : "proxy-body",
      };
    }
  }

  private validateUrl(url: string): FetchResult<void> {
    const refusal = fetchUrlRejection(url);
    return refusal
      ? {
          ok: false,
          error: PUBLIC_FETCH_URL_HINT,
          isCallerError: true,
          urlRejection: refusal,
        }
      : { ok: true, data: undefined };
  }
}

// ─── Repository ───────────────────────────────────────────────────────────────

export class FetchUrlContentRepository {
  private static fetchUrlInstance: FetchUrlService | null = null;

  static getFetchUrlService(): FetchUrlService {
    if (!FetchUrlContentRepository.fetchUrlInstance) {
      FetchUrlContentRepository.fetchUrlInstance = new FetchUrlService();
    }
    return FetchUrlContentRepository.fetchUrlInstance;
  }

  static async fetchUrl(
    url: string,
    query: string | undefined,
    logger: EndpointLogger,
    t: FetchUrlContentT,
    toolExecutionContext: ToolExecutionContext,
    user?: JwtPayloadType,
    locale?: CountryLanguage,
  ): Promise<ResponseType<FetchUrlContentGetResponseOutput>> {
    if (
      user &&
      locale &&
      user.id !== CLI_BYPASS_USER_ID &&
      (await isAgentAccessSuspended(user))
    ) {
      const { t: authT } = authTranslation.scopedT(locale);
      return fail({
        message: authT("errors.invalid_session"),
        errorType: ErrorResponseTypes.UNAUTHORIZED,
      });
    }
    const target = URL.parse(url);
    if (
      target &&
      target.origin === URL.parse(coreEnv.NEXT_PUBLIC_APP_URL)?.origin &&
      /^\/(?:[a-z-]+\/)?threads\/private(?:\/|$)/i.test(target.pathname)
    ) {
      return fail({
        message: t("get.errors.privateThread", { tool: THREAD_MESSAGES_ALIAS }),
        errorType: ErrorResponseTypes.FORBIDDEN,
      });
    }

    const replay = isFixtureReplayOnly(
      toolExecutionContext.fixtureScopeId ?? toolExecutionContext.threadId,
    );
    if ((!user || replay) && !agentEnv.SCRAPPEY_API_KEY) {
      const {
        envKey,
        url: setupUrl,
        label,
      } = PROVIDER_SETUP_INSTRUCTIONS.scrappey;
      return fail({
        message: t("get.errors.notConfigured.title", {
          label,
          envKey,
          url: setupUrl,
        }),
        errorType: ErrorResponseTypes.BAD_REQUEST,
      });
    }

    if (!url || typeof url !== "string" || url.trim() === "") {
      return fail({
        message: t("get.errors.validation.title"),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }

    const fetchService = FetchUrlContentRepository.getFetchUrlService();
    const startedAt = Date.now();
    const fetchImpl = createFixtureFetch(toolExecutionContext, logger);
    const result =
      user && !replay
        ? await fetchService.fetchGuarded(
            url,
            fetchImpl,
            createWebToolObserver(user, "fetch", logger),
            toolExecutionContext.abortSignal,
          )
        : await fetchService.fetchUrl(url, fetchImpl);
    const targetHost = target?.hostname ?? null;
    // Available even when the scraper never sends response headers.
    const requestedPathTag =
      target && (target.protocol === "https:" || target.protocol === "http:")
        ? cacheKey(target.origin + target.pathname)
        : undefined;
    const requestedUrlTag =
      requestedPathTag && (result.ok || !result.urlRejection)
        ? cacheKey(url)
        : undefined;
    const phases =
      result.scraperAttempts?.map((attempt) => ({ ...attempt })) ?? [];
    const scrapeCallerContext = {
      hasAssistantTurn: !!toolExecutionContext.aiMessageId,
      hasToolMessage: !!toolExecutionContext.currentToolMessageId,
      assistantTurnTag: toolExecutionContext.aiMessageId
        ? cacheKey(toolExecutionContext.aiMessageId)
        : null,
      toolMessageTag: toolExecutionContext.currentToolMessageId
        ? cacheKey(toolExecutionContext.currentToolMessageId)
        : null,
      headless: toolExecutionContext.headless === true,
      relayReceiver: toolExecutionContext.relayReceiver === true,
      subAgent: toolExecutionContext.subAgentDepth > 0,
    };
    const receiptFor = (
      attempt: ScrapeAttempt | undefined,
    ): FetchUrlSupplierReceipt | undefined =>
      attempt &&
      (attempt.proxyRequestId ||
        attempt.proxyEdgeRequestId ||
        attempt.proxySessionId)
        ? {
            mode: attempt.mode,
            requestId: attempt.proxyRequestId,
            edgeId: attempt.proxyEdgeRequestId,
            sessionId: attempt.proxySessionId,
          }
        : undefined;
    // Split supplier and local time. If the scraper never serves a response,
    // measure through its last completion and keep direct site time separate.
    const recordLaneTiming = (
      lane: ScrapeAttempt,
      winningLane: FetchUrlTurnTiming["winningLane"],
      siteRefusalStatus?: number,
    ): void => {
      if (!toolExecutionContext.callerToolCallId) {
        return;
      }
      const fetchMs = Date.now() - startedAt;
      const cacheLookupMs = result.cacheLookup?.elapsedMs ?? 0;
      const laneStartMs = Math.max(0, Date.parse(lane.startedAt) - startedAt);
      const scraperStartMs = phases.reduce(
        (earliest, attempt) =>
          Math.min(
            earliest,
            Math.max(0, Date.parse(attempt.startedAt) - startedAt),
          ),
        laneStartMs,
      );
      const scraperEndMs = phases.reduce(
        (latest, attempt) =>
          Math.max(
            latest,
            Math.max(0, Date.parse(attempt.startedAt) - startedAt) +
              attempt.elapsedMs,
          ),
        laneStartMs + lane.elapsedMs,
      );
      const scraperSpanMs = Math.max(0, scraperEndMs - scraperStartMs);
      // Our server's own fetch of the site runs after both scraper lanes
      // failed: the site's time, not our processing.
      const directLaneMs = result.directLane?.elapsedMs;
      const loser = phases.find((attempt) => attempt !== lane);
      recordFetchUrlTurnTiming(toolExecutionContext.callerToolCallId, {
        winningLane,
        laneMemory: result.laneMemory ?? "none",
        fetchMs,
        ownMs: Math.max(0, fetchMs - scraperSpanMs - (directLaneMs ?? 0)),
        waitBeforeWinningLaneMs: Math.max(0, laneStartMs - cacheLookupMs),
        supplierMs: lane.proxyReportedElapsedMs,
        supplierTransitMs:
          lane.proxyReportedElapsedMs === undefined
            ? undefined
            : Math.max(0, lane.elapsedMs - lane.proxyReportedElapsedMs),
        supplierAntibotProvider: lane.supplierAntibotProvider,
        supplierReceipt: receiptFor(lane),
        alternateSupplierReceipt: receiptFor(loser),
        siteRefusalStatus,
        directLaneMs,
        otherLane: loser && {
          mode: loser.mode,
          outcome: loser.cancelledByHedge ? "cancelled" : "failed",
          proxyErrorCode: loser.proxyErrorCode,
          unsolvedChallenge:
            loser.providerStepEvidence?.supplierError?.reportsUnsolvedChallenge,
        },
      });
    };
    const lastCompletedLane = phases.reduce<ScrapeAttempt | undefined>(
      (last, lane) => {
        const endedAt = Date.parse(lane.startedAt) + lane.elapsedMs;
        if (!last || endedAt > Date.parse(last.startedAt) + last.elapsedMs) {
          return lane;
        }
        return last;
      },
      undefined,
    );

    if (!result.ok) {
      const firstAttempt = phases[0];
      const firstStatus = firstAttempt?.targetStatusCode;
      const targetNoContent = result.failureStage === "target-no-content";
      // The fallback may fail at the proxy after the preferred mode received
      // a verified site response. Keep that status for the caller.
      // A failure of our scraper key or quota still takes precedence.
      const proxyFallbackFailed =
        phases.length > 1 &&
        result.failureStage?.startsWith("proxy-") &&
        (result.upstreamStatus === undefined ||
          (result.upstreamStatus >= 200 && result.upstreamStatus < 300) ||
          result.upstreamStatus >= 500);
      const priorVerifiedStatus =
        proxyFallbackFailed &&
        firstStatus !== undefined &&
        firstStatus >= 500 &&
        firstAttempt?.failureStage === "target-status" &&
        firstAttempt.solutionVerified === true
          ? firstStatus
          : undefined;
      // The site's own answer when the last lane to end failed at the
      // supplier: a status another lane verified (prod 1b013be3 12-11 17:48:
      // request lane verified 422, browser lane timed out, the caller was
      // told the service failed), else the status our direct fetch received
      // (prod 832da6df 17:32: both scraper lanes failed, the site answered
      // our own fetch 429).
      // A failure of our scraper key or quota (supplier 4xx) still takes
      // precedence, as for priorVerifiedStatus.
      const supplierKeyOrQuotaFailure =
        result.upstreamStatus !== undefined &&
        result.upstreamStatus >= 400 &&
        result.upstreamStatus < 500;
      const otherLaneSiteStatus =
        result.failureStage === "target-status" || supplierKeyOrQuotaFailure
          ? undefined
          : (phases.find(
              (phase) =>
                !phase.ok &&
                phase.failureStage === "target-status" &&
                phase.solutionVerified === true &&
                phase.targetStatusCode !== undefined &&
                phase.targetStatusCode !== 407,
            )?.targetStatusCode ??
            (result.directLane?.outcome === "http-status"
              ? result.directLane.status
              : undefined));
      const targetStatusCode =
        (targetNoContent || result.failureStage === "target-status") &&
        result.solutionVerified === true
          ? result.targetStatusCode
          : (priorVerifiedStatus ?? otherLaneSiteStatus);
      const networkFailure =
        result.failureStage === "target-network"
          ? result.targetNetworkFailure
          : proxyFallbackFailed &&
              firstAttempt?.failureStage === "target-network"
            ? firstAttempt.targetNetworkFailure
            : undefined;
      // Every lane hit its deadline before scraper headers while this process
      // received headers for other fetches, right after the same host
      // answered a verified 403/429: the site is holding our exits.
      const blockedAfterRefusal =
        targetStatusCode === undefined &&
        networkFailure === undefined &&
        result.isTimeout === true &&
        phases.length > 0 &&
        phases.every(
          (phase) =>
            !phase.ok &&
            phase.deadlineFired &&
            phase.failureStage === "proxy-headers",
        ) &&
        phases.some((phase) => {
          const peers = phase.providerStepEvidence?.peerHeadersDuringAttempt;
          return peers !== undefined && peers.browser + peers.request > 0;
        })
          ? fetchService.recentHostRefusal(url)
          : undefined;
      const presentedStatusCode =
        targetStatusCode ?? blockedAfterRefusal?.statusCode;
      const targetMessage = networkFailure
        ? t(`get.errors.target.network.${networkFailure}`)
        : this.targetRefusalMessage(presentedStatusCode, url, t);
      const failureStage = result.htmlConversionDetail
        ? "html-conversion"
        : result.failureStage;
      const requestEvidence = {
        provider: user && !replay ? "direct" : "scrappey",
        attemptCount: phases.length,
        phases,
        cacheLookup: result.cacheLookup && { ...result.cacheLookup },
        requestModePreference: result.requestModePreference,
        ...(result.directLane && { directLane: { ...result.directLane } }),
        scrapeCallerContext,
        timeoutMs: fetchService.TIMEOUT,
        elapsedMs: Date.now() - startedAt,
        targetHost: result.urlRejection ? undefined : targetHost,
        requestedPathTag: result.urlRejection ? undefined : requestedPathTag,
        requestedUrlTag,
        refusalDetail: {
          firstAttemptMode: firstAttempt?.mode ?? null,
          finalAttemptMode: phases.at(-1)?.mode ?? null,
          verifiedTargetStatus: targetStatusCode ?? null,
          targetNetworkFailure: networkFailure ?? null,
          targetRefusalPresented: Boolean(targetMessage) && !targetNoContent,
        },
      };
      const evidence = {
        ...requestEvidence,
        urlRejection: result.urlRejection,
        scraperMode: phases.at(-1)?.mode ?? null,
        error: result.error,
        isTimeout: result.isTimeout ?? false,
        isCallerError: result.isCallerError ?? false,
        proxyElapsedMs: result.proxyElapsedMs,
        proxyBodyStatus: result.proxyBodyStatus,
        proxyBodyRead: result.proxyBodyRead,
        proxyBodyDeclaredBytes: result.proxyBodyDeclaredBytes,
        proxyBodyEncoding: result.proxyBodyEncoding,
        bodyChars: result.bodyChars,
        decodeMs: result.decodeMs,
        decodeMode: result.decodeMode,
        decodeWorkerEvidence: result.decodeWorkerEvidence,
        htmlConversionDetail: result.htmlConversionDetail,
        proxyPageIssues: result.proxyPageIssues,
        invalidTargetStatusShape: result.invalidTargetStatusShape,
        targetStatusCode: result.targetStatusCode,
        solutionVerified: result.solutionVerified,
        deadlineFired: result.deadlineFired,
        upstreamStatus: result.upstreamStatus,
        failureStage,
        failureKind:
          result.htmlConversionDetail?.status ??
          scraperFailureKind(result, result.isTimeout === true),
      };

      if (targetMessage) {
        const siteRefusal = {
          statusCode: presentedStatusCode,
          networkFailure,
          ...(blockedAfterRefusal && { blockedAfterRefusal }),
        };
        if (targetStatusCode === 403 || targetStatusCode === 429) {
          fetchService.rememberHostRefusal(url, targetStatusCode);
        }
        if (
          !targetNoContent &&
          !blockedAfterRefusal &&
          result.failureStage !== "target-status" &&
          result.failureStage !== "target-network"
        ) {
          logger.error("Fetch URL error", { ...evidence, siteRefusal });
        } else if (
          !blockedAfterRefusal &&
          phases.length > 1 &&
          firstAttempt?.failureStage?.startsWith("proxy-") &&
          !firstAttempt.cancelledByHedge &&
          // The first lane already reported the status the other lane then
          // verified (prod cdwnc1: browser HTTP 500 CODE-0021 "Target HTTP
          // 204", request verified 204). The supplier wrapped the site's own
          // answer in an error envelope; no fault changed what the caller
          // got. The outcome log below keeps both phases.
          (targetStatusCode === undefined ||
            (firstAttempt.targetStatusCode !== targetStatusCode &&
              !firstLaneCarriedSiteAnswer(firstAttempt, targetStatusCode)))
        ) {
          const timedOut =
            firstAttempt.deadlineFired ||
            firstAttempt.transportErrorName === "TimeoutError";
          logger.error("Fetch URL error", {
            ...firstAttempt,
            ...requestEvidence,
            siteRefusal,
            scraperMode: firstAttempt.mode,
            isTimeout: timedOut,
            failureKind: scraperFailureKind(firstAttempt, timedOut),
          });
        }
        if (targetNoContent) {
          logger.info(OperationalOutcome.FETCH_NO_CONTENT, requestEvidence);
        } else {
          logger.info("[Fetch URL] Site returned a refusal", {
            ...evidence,
            failureStage: networkFailure ? "target-network" : "target-status",
            failureKind: blockedAfterRefusal
              ? "blocked-after-refusal"
              : (networkFailure ?? `http-${targetStatusCode ?? "unknown"}`),
            targetStatusCode,
            ...(blockedAfterRefusal && { blockedAfterRefusal }),
          });
        }
        // The site's refusal is the answer the caller gets; the time to it
        // was spent at the supplier and the site (prod ppUNMVzo 12-11 16:41:
        // two 50 s fetches answered 504 and 403 were reported as our own slow
        // tool execution because only page answers carried lane timing).
        const answeringLane = phases.findLast(
          (attempt) =>
            targetStatusCode !== undefined &&
            attempt.targetStatusCode === targetStatusCode &&
            attempt.solutionVerified === true,
        );
        const timingLane = answeringLane ?? lastCompletedLane;
        if (timingLane) {
          recordLaneTiming(
            timingLane,
            answeringLane?.mode ??
              (result.directLane?.outcome === "http-status"
                ? "direct"
                : undefined),
            presentedStatusCode,
          );
        }
        return success(
          {
            message: targetMessage,
            content: "",
            fetchedUrl: url,
            statusCode: presentedStatusCode,
            timeElapsed: Date.now() - startedAt,
          },
          { isErrorResponse: true },
        );
      }

      const isWarn = result.isCallerError;
      // A caller error from a script that is provably not our client (prod
      // KNanWBxhB-EYYNPO: curl probing localtest.me through the scraper) got
      // its 400; it is counted. Our clients' caller errors keep the warning.
      const scriptedOutcome = isWarn
        ? foreignScriptRejectionOutcome(httpCallerForLogger(logger))
        : null;
      const logMessage = result.urlRejection
        ? "[Fetch URL] Target rejected"
        : "Fetch URL error";
      if (scriptedOutcome !== null) {
        logger.info(scriptedOutcome, evidence);
      } else if (isWarn) {
        logger.warn(logMessage, evidence);
      } else {
        logger.error(logMessage, evidence);
      }

      if (result.isCallerError) {
        return fail({
          message: t("get.errors.internal.detail", { message: result.error }),
          errorType: ErrorResponseTypes.BAD_REQUEST,
        });
      }

      // The "Fetch URL error" row above is this failure's record, with every
      // phase. The HTTP layer's "API Error" companion only repeated it under
      // the same requestId (prod zJjeV3HL 08:23: a script's GET of a page
      // whose request lane hit its deadline).
      const supplierFailed =
        result.isTimeout === true ||
        (result.failureStage !== undefined &&
          result.failureStage !== "target-status");
      if (lastCompletedLane) {
        recordLaneTiming(lastCompletedLane, undefined);
      }
      const failure = supplierFailed
        ? fail({
            message: t("get.errors.scraperUnavailable"),
            errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
          })
        : fail({
            message: t("get.errors.internal.detail", { message: result.error }),
            errorType: ErrorResponseTypes.INTERNAL_ERROR,
          });
      markHttpRefusalReported(failure);
      return failure;
    }

    const recoveredFrom = result.scraperAttempts?.find((a) => !a.ok);
    const {
      content: rawContent,
      url: fetchedUrl,
      statusCode,
      timeElapsed,
    } = result.data;
    const selectionStartedAt = performance.now();
    const processed = selectFetchUrlContent(rawContent, query);
    const selectionMs = Math.round(performance.now() - selectionStartedAt);
    const winner = phases.find(
      (attempt) => attempt.ok || attempt.mode === result.statuslessPageMode,
    );
    if (winner) {
      recordLaneTiming(winner, winner.mode);
    } else if (
      result.directLane?.outcome === "recovered" &&
      lastCompletedLane
    ) {
      recordLaneTiming(lastCompletedLane, "direct");
    }

    const recoveredBy =
      winner?.mode ??
      (result.directLane?.outcome === "recovered" ? "direct" : undefined);
    for (const attempt of phases) {
      if (
        attempt.ok ||
        attempt.cancelledByHedge ||
        !attempt.failureStage?.startsWith("proxy-") ||
        firstLaneCarriedSiteAnswer(attempt, statusCode)
      ) {
        continue;
      }
      const isTimeout =
        attempt.deadlineFired || attempt.transportErrorName === "TimeoutError";
      logger.error("Fetch URL error", {
        provider: "scrappey",
        recovered: true,
        recoveredBy,
        scraperMode: attempt.mode,
        startedAt: attempt.startedAt,
        deadlineMs: attempt.deadlineMs,
        deadlineFired: attempt.deadlineFired,
        ...(attempt.deadlineAbortMs !== undefined && {
          deadlineAbortMs: attempt.deadlineAbortMs,
        }),
        failureStage: attempt.failureStage,
        failureKind: scraperFailureKind(attempt, isTimeout),
        upstreamStatus: attempt.upstreamStatus,
        targetStatusCode: attempt.targetStatusCode,
        solutionVerified: attempt.solutionVerified,
        proxyErrorCode: attempt.proxyErrorCode,
        proxySessionId: attempt.proxySessionId,
        proxyBodyStatus: attempt.proxyBodyStatus,
        proxyBodyRead: attempt.proxyBodyRead,
        proxyReportedElapsedMs: attempt.proxyReportedElapsedMs,
        proxyRequestId: attempt.proxyRequestId,
        proxyEdgeRequestId: attempt.proxyEdgeRequestId,
        transportCode: attempt.transportCode,
        transportErrorName: attempt.transportErrorName,
        transportSyscall: attempt.transportSyscall,
        otherAttemptsAtStart: attempt.otherAttemptsAtStart,
        otherAttemptsAtFinish: attempt.otherAttemptsAtFinish,
        providerStepEvidence: attempt.providerStepEvidence,
        ...(result.directLane && { directLane: { ...result.directLane } }),
        elapsedMs: attempt.elapsedMs,
        isTimeout,
        targetHost,
        requestedPathTag,
        requestedUrlTag,
        scrapeCallerContext,
      });
    }

    if (result.directLane?.outcome === "recovered") {
      logger.info(OperationalOutcome.FETCH_DIRECT, {
        provider: "direct",
        targetHost,
        requestedPathTag,
        requestedUrlTag,
        directLane: { ...result.directLane },
        phases,
        cacheLookup: result.cacheLookup && { ...result.cacheLookup },
        scrapeCallerContext,
        htmlConversionMs: result.htmlConversionMs,
        selectionMs,
        elapsedMs: Date.now() - startedAt,
      });
    } else if (result.statuslessPageMode) {
      // No lane succeeded: the page is the verified one a lane sent without
      // the site's status. Counted on its own; before, it was counted as a
      // request-mode recovery whenever the browser attempt came first (alert
      // 2026-12-11 17:13: 20 "recovered via request mode" in hour 16 right
      // after r1211h restored the statusless-page keep).
      logger.info(OperationalOutcome.FETCH_STATUSLESS_PAGE, {
        provider: "scrappey",
        targetHost,
        requestedPathTag,
        requestedUrlTag,
        pageLane: result.statuslessPageMode,
        phases,
        scrapeCallerContext,
        elapsedMs: Date.now() - startedAt,
      });
    } else if (recoveredFrom) {
      // Keep the failed attempt visible even when the fallback delivered the page.
      const browserFailed = recoveredFrom.mode === "browser";
      logger.info(
        browserFailed
          ? OperationalOutcome.FETCH_REQUEST
          : OperationalOutcome.FETCH_BROWSER,
        {
          provider: "scrappey",
          targetHost,
          requestedPathTag,
          requestedUrlTag,
          failureKind: recoveredFrom.cancelledByHedge
            ? "hedge-cancelled"
            : scraperFailureKind(
                recoveredFrom,
                recoveredFrom.deadlineFired ||
                  recoveredFrom.transportErrorName === "TimeoutError",
              ),
          ...(browserFailed
            ? {
                browserFailureStage: recoveredFrom.failureStage ?? null,
                browserUpstreamStatus: recoveredFrom.upstreamStatus ?? null,
                browserTargetStatus: recoveredFrom.targetStatusCode ?? null,
              }
            : {
                requestFailureStage: recoveredFrom.failureStage ?? null,
                requestUpstreamStatus: recoveredFrom.upstreamStatus ?? null,
                requestTargetStatus: recoveredFrom.targetStatusCode ?? null,
              }),
          phases,
          cacheLookup: result.cacheLookup && { ...result.cacheLookup },
          requestModePreference: result.requestModePreference,
          scrapeCallerContext,
          htmlConversionMs: result.htmlConversionMs,
          selectionMs,
          elapsedMs: Date.now() - startedAt,
        },
      );
    } else if (statusCode === 200 && scrapeCallerContext.hasAssistantTurn) {
      // The AI warning knows the total tool time. Record the source phases
      // for successful scrapes as well, including ephemeral turns.
      logger.info("[Fetch URL] AI tool returned page content", {
        requestedUrlTag,
        scrapeCallerContext,
        elapsedMs: Date.now() - startedAt,
        cacheLookup: result.cacheLookup && { ...result.cacheLookup },
        htmlConversionMs: result.htmlConversionMs,
        selectionMs,
        scraperAttempts: phases.map((attempt) => ({
          mode: attempt.mode,
          elapsedMs: attempt.elapsedMs,
          headersMs: attempt.headersMs,
          bodyMs: attempt.bodyMs,
          decodeMs: attempt.decodeMs,
          supplierElapsedMs: attempt.proxyReportedElapsedMs,
          supplierAntibotProvider: attempt.supplierAntibotProvider,
          supplierRequestId: attempt.proxyRequestId,
          supplierEdgeId: attempt.proxyEdgeRequestId,
        })),
        laneMemory: result.laneMemory,
        returnedContentChars: processed.content.length,
      });
    }

    return success({
      success: true,
      message: t("get.success.detail", { url: fetchedUrl }),
      content: processed.content,
      fetchedUrl,
      statusCode,
      timeElapsed,
      truncated: processed.truncated,
      truncatedNote: processed.truncatedNote,
    });
  }

  private static targetRefusalMessage(
    statusCode: number | undefined,
    url: string,
    t: FetchUrlContentT,
  ): string | undefined {
    switch (statusCode) {
      case 204:
        return t("get.errors.target.noContent");
      case 400:
        return t("get.errors.target.badRequest");
      case 401:
        return t("get.errors.target.authenticationRequired");
      case 403:
        return t("get.errors.target.accessDenied");
      case 404:
        return t("get.errors.target.notFound");
      case 405:
        return t("get.errors.target.methodNotAllowed");
      case 522:
        return t("get.errors.timeout.detail", { url });
      default:
        // Any other verified answer (451, 410, 429, 502, 504, 565 ...) is
        // still the site's answer, not a fault of ours: same unbilled retry
        // message, without naming a status the locale texts do not cover.
        return statusCode !== undefined && statusCode >= 400 && statusCode < 600
          ? t("get.errors.target.httpStatus", { status: String(statusCode) })
          : undefined;
    }
  }
}
