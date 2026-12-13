/**
 * Stale-build recovery for failed code chunks.
 *
 * After a deploy, a tab still running the old build asks for chunk hashes the
 * new server no longer has (404), and slow or flaky networks time out on a
 * chunk (webpack "timeout"). Either way the page is broken until it loads the
 * current build. Every place that can see a chunk failure (route error page,
 * error boundaries, global listeners, the definition loader, the icon loader)
 * calls `handleChunkLoadFailure`:
 *  - first failure in the window: reload the page once (guarded in
 *    sessionStorage so it can never loop). The failure report is kept in
 *    that record and sent ONCE, together with its outcome: one row per
 *    incident instead of a failure row plus a separate "started" row;
 *  - the reloaded page starts without a chunk error: the failure is reported
 *    with the observed recovery (build ids, retried asset timing);
 *  - a failure again within CHUNK_RELOAD_WINDOW_MS of that reload: the reload
 *    did not help, reported with both failures' diagnostics;
 *  - the page is left before the reload, or the next document cannot observe
 *    the outcome (other path, window expired): the failure is reported with
 *    that reason, so no failure is ever lost;
 *  - no working reload guard (storage unavailable): report the failure and
 *    skip the reload.
 * Platform-neutral: reloadPage / session storage are no-ops where they do not
 * apply (native, CLI).
 */

import {
  addDocumentListener,
  addWindowListener,
  getDocumentBody,
  getElementById,
  getReadyState,
  getVisibilityState,
  querySelector,
} from "next-vibe/ui/lib/dom";
import { getCurrentPathname, reloadPage } from "next-vibe/ui/lib/location";
import { isOnline } from "next-vibe/ui/lib/media";
import {
  getSessionItem,
  removeSessionItem,
  setSessionItem,
} from "next-vibe/ui/lib/storage";
import { z } from "zod";

import { sanitizeTelemetryUrl } from "../core/utils/telemetry-url";
import {
  readEdgeRequestId,
  readEdgeTimingNode,
} from "../realtime/core/proxy-timing";
import {
  browserTransportComparison,
  routeRenderTransportEvidence,
} from "./browser-transport-evidence";
import { chunkAttemptEvidence } from "./chunk-load-retry";
import {
  CHUNK_LOAD_ERROR_MESSAGE,
  CHUNK_RELOAD_DELAY_MS,
  CHUNK_RELOAD_KEY,
  CHUNK_RELOAD_WINDOW_MS,
} from "./chunk-reload-policy";
import { OperationalOutcome } from "./operational-outcomes";
import {
  chunkLoadDiagnostics,
  describeUrl,
  isApplicationBundlePath,
  navigationTimingEvidence,
  retriedChunkResourceTiming,
} from "./resource-diagnostics";
import type { EndpointLogger, ErrorLogLevel, LoggerMetadata } from "./types";

/** webpack's default chunkLoadTimeout (next.config sets none). */
const CHUNK_LOADER_TIMEOUT_MS = 120_000;
/** Cap secondary chunks attached to one pending reload record. */
const MAX_SECONDARY_PENDING_CHUNKS = 5;
/** Window for correlating a `<script>` element error with its ChunkLoadError. */
const CHUNK_HANDLED_WINDOW_BEFORE_MS = 5_000;
const CHUNK_HANDLED_WINDOW_AFTER_MS = 10_000;
const MAX_HANDLED_CHUNK_URLS = 32;
/** If location.reload() has not unloaded the page after this long, it was aborted. */
const CHUNK_RELOAD_STALE_MS = 30_000;

interface SecondaryPendingChunk {
  source: string;
  chunkId: string | null;
  chunkUrl: string | null;
  failKind: string | null;
  responseStatus: number | null;
  edgeRequestId: string | null;
  elapsedMs: number;
  afterReloadRequested: boolean;
  timeoutBeforeLoaderLimit: boolean | null;
}

const secondaryPendingChunkSchema = z.object({
  source: z.string(),
  chunkId: z.string().nullable(),
  chunkUrl: z.string().nullable(),
  failKind: z.string().nullable(),
  responseStatus: z.number().nullable(),
  edgeRequestId: z.string().nullable(),
  elapsedMs: z.number(),
  afterReloadRequested: z.boolean(),
  timeoutBeforeLoaderLimit: z.boolean().nullable(),
});

const secondaryPendingChunksSchema = z.array(secondaryPendingChunkSchema);

/** One reload per page, including when several chunks fail before it starts. */
let pendingReload: ChunkReloadRecord | null = null;
let pendingReloadBrowserEntry: PerformanceResourceTiming | null = null;
let reloadRequestedAt: number | null = null;
let staleReloadClears = 0;
let failedAfterReloadAt: number | null = null;
let observedReloadAt: number | null = null;
/** Deduplicate identical chunk errors seen by both route-error and unhandledrejection on one page. */
const reportedPostReloadChunks = new Set<string>();
/** Chunk URLs already accepted by handleChunkLoadFailure on this document. */
const handledChunkUrls = new Map<string, number>();
let detectedBuildId: string | null | undefined;

/** Test hook: forget the reload scheduled on this page. */
export function resetChunkReloadForTests(): void {
  pendingReload = null;
  pendingReloadBrowserEntry = null;
  reloadRequestedAt = null;
  staleReloadClears = 0;
  failedAfterReloadAt = null;
  observedReloadAt = null;
  detectedBuildId = undefined;
  reportedPostReloadChunks.clear();
  handledChunkUrls.clear();
}

function recordHandledChunkUrl(chunkUrl: string | null, at: number): void {
  if (!chunkUrl) {
    return;
  }
  handledChunkUrls.delete(chunkUrl);
  handledChunkUrls.set(chunkUrl, at);
  while (handledChunkUrls.size > MAX_HANDLED_CHUNK_URLS) {
    const oldest = handledChunkUrls.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    handledChunkUrls.delete(oldest);
  }
}

/**
 * Whether `handleChunkLoadFailure` already took ownership of a failed dynamic
 * webpack chunk URL around `failedAtMs`, so the window `<script>` resource
 * listener does not emit a duplicate `Resource failed to load: <script>` row
 * (prod `UKPfGQ4O2Dx4ztjM` + `7tSxb_5CCEtL6wLd`; `oX_GLnYz0oARoyxZ` + `2wdFMfzTRowCjNrL`).
 */
export function wasChunkUrlHandledByReload(
  resource: string | null,
  failedAtMs: number,
): boolean {
  if (!resource) {
    return false;
  }
  const handledAt = handledChunkUrls.get(resource);
  if (handledAt === undefined) {
    return false;
  }
  return (
    handledAt >= failedAtMs - CHUNK_HANDLED_WINDOW_BEFORE_MS &&
    handledAt <= failedAtMs + CHUNK_HANDLED_WINDOW_AFTER_MS
  );
}

/**
 * Whether `handleChunkLoadFailure` currently owns an active (non-stale) reload
 * on this document. Callers whose operation failed only because a chunk failed
 * to load can skip redundant error logging and keep URL parameters intact for
 * the reloaded page.
 */
export function isChunkReloadPending(now = Date.now()): boolean {
  return (
    pendingReload !== null &&
    (reloadRequestedAt === null ||
      now - reloadRequestedAt < CHUNK_RELOAD_STALE_MS)
  );
}

function appendSecondaryPendingChunk(
  logger: EndpointLogger,
  entry: SecondaryPendingChunk,
  level: ErrorLogLevel,
): boolean {
  if (pendingReload === null) {
    return false;
  }
  const stored = readRecord(logger);
  if (stored?.at !== pendingReload.at || stored.reported) {
    return false;
  }
  const firstReport = parseStoredReport(stored);
  const existingParsed = secondaryPendingChunksSchema.safeParse(
    firstReport["secondaryChunkFailures"],
  );
  const existing: SecondaryPendingChunk[] = existingParsed.success
    ? existingParsed.data
    : [];
  const alreadyRecorded = existing.some(
    (item) =>
      (entry.chunkUrl !== null && item.chunkUrl === entry.chunkUrl) ||
      (entry.chunkId !== null && item.chunkId === entry.chunkId),
  );
  const nextSecondary: SecondaryPendingChunk[] =
    alreadyRecorded || existing.length >= MAX_SECONDARY_PENDING_CHUNKS
      ? existing
      : [...existing, entry];
  const merged: ChunkReloadRecord = {
    ...stored,
    level: level === "error" ? level : stored.level,
    report: JSON.stringify({
      ...firstReport,
      secondaryChunkFailures: nextSecondary,
    }),
  };
  const serialized = JSON.stringify(merged);
  setSessionItem(CHUNK_RELOAD_KEY, serialized, logger);
  if (getSessionItem(CHUNK_RELOAD_KEY, logger) === serialized) {
    Object.assign(pendingReload, merged);
    return true;
  }
  return false;
}

/**
 * Claim an application-bundle `<script>` resource error when `chunk-reload`
 * already owns either that exact chunk URL or an active reload for this page.
 * Sibling chunks failing in the same burst (e.g. 15 async chunks dropping
 * together before `location.reload()` completes, prod `UKPfGQ4O2Dx4ztjM`
 * 12:02Z) are attached to the pending reload's `secondaryChunkFailures` so no
 * diagnostic detail is lost if the reload fails or is aborted, without emitting
 * a burst of duplicate `<script>` rows when the reload recovers cleanly.
 */
export function claimScriptFailureForPendingReload(
  logger: EndpointLogger,
  {
    resource,
    failedAtMs,
    responseStatus,
    edgeRequestId,
  }: {
    resource: string | null;
    failedAtMs: number;
    responseStatus: number | null;
    edgeRequestId: string | null;
  },
): boolean {
  if (wasChunkUrlHandledByReload(resource, failedAtMs)) {
    return true;
  }
  if (
    !resource ||
    !isApplicationBundlePath(resource) ||
    pendingReload === null
  ) {
    return false;
  }
  if (
    reloadRequestedAt !== null &&
    failedAtMs - reloadRequestedAt >= CHUNK_RELOAD_STALE_MS
  ) {
    return false;
  }
  if (failedAtMs < pendingReload.at - CHUNK_HANDLED_WINDOW_BEFORE_MS) {
    return false;
  }
  recordHandledChunkUrl(resource, failedAtMs);
  appendSecondaryPendingChunk(
    logger,
    {
      source: "window.error.resource",
      chunkId: null,
      chunkUrl: resource,
      failKind: "script-error",
      responseStatus,
      edgeRequestId,
      elapsedMs: Math.max(0, failedAtMs - pendingReload.at),
      afterReloadRequested: reloadRequestedAt !== null,
      timeoutBeforeLoaderLimit: null,
    },
    "warn",
  );
  return true;
}

interface ChunkReloadRecord {
  at: number;
  reloadRequestedAt: number | null;
  source: string;
  path: string | null;
  level: ErrorLogLevel;
  buildId: string | null;
  chunkId: string | null;
  chunkUrl: string | null;
  failKind: string | null;
  responseStatus: number | null;
  edgeRequestId: string | null;
  edgeTimingNode: ReturnType<typeof readEdgeTimingNode>;
  resourceStartedAtMs: number | null;
  outcome: "started" | "failed" | null;
  /** The first failure's full report, sent once with its outcome. */
  report: string | null;
  /** false while that report still waits for its outcome. */
  reported: boolean;
}

const storedReportSchema = z.record(z.string(), z.json());

function parseStoredReport(
  record: ChunkReloadRecord,
): Record<string, LoggerMetadata> {
  if (record.report === null) {
    return {};
  }
  try {
    const parsed = storedReportSchema.safeParse(JSON.parse(record.report));
    return parsed.success ? parsed.data : { storedReportUnreadable: true };
  } catch {
    return { storedReportUnreadable: true };
  }
}

/**
 * Stale client after a deploy or a chunk that never arrived. webpack:
 * ChunkLoadError "Loading chunk N failed" / "Loading CSS chunk N failed";
 * Vite/native ESM: "Failed to fetch dynamically imported module" (Chrome) /
 * "error loading dynamically imported module" (Firefox) / "Importing a module
 * script failed" (Safari).
 */
export function isChunkLoadError(error: {
  name?: string;
  message?: string;
}): boolean {
  return (
    error.name === "ChunkLoadError" ||
    CHUNK_LOAD_ERROR_MESSAGE.test(error.message ?? "")
  );
}

// webpack's module-scope runtime; `u` maps a chunk id to the file this
// build serves for it. Absent outside webpack (Bun tests, TanStack/Vite).
declare const __webpack_require__:
  | { u?: (chunkId: string) => string }
  | undefined;

function runtimeChunkFile(chunkId: string): string | null {
  try {
    return typeof __webpack_require__ !== "undefined" &&
      typeof __webpack_require__.u === "function"
      ? __webpack_require__.u(chunkId)
      : null;
  } catch {
    return null;
  }
}

/**
 * A "(0 , x.y) is not a function" thrown inside a code chunk this page's
 * webpack runtime would never request: its file name for that chunk id is a
 * different build's. Next's router loaded the live build's chunk list into a
 * page still running a replaced build (prod 6cf98a79, 12-11 02:06: page build
 * 3fdd968ef7 restored by back/forward, chunk 274293-44eaf09f of r1210e+ while
 * the page's own runtime names 274293-7cdeae2a), so the new module calls an
 * export the old modules do not have. Returns the skewed asset path.
 */
export function buildSkewedBundleAsset(
  error: { name?: string; message?: string; stack?: string },
  chunkFile: (chunkId: string) => string | null = runtimeChunkFile,
): string | null {
  if (
    error.name !== "TypeError" ||
    !/^\(0\s*,\s*[\w$]+\.[\w$]+\) is not a (?:function|constructor)/.test(
      error.message ?? "",
    )
  ) {
    return null;
  }
  const asset = /\/_next\/static\/chunks\/(([0-9]+)[-.][0-9a-f]{8,}\.js)/.exec(
    error.stack ?? "",
  );
  if (!asset?.[1] || !asset[2]) {
    return null;
  }
  const expected = chunkFile(asset[2]);
  if (expected === null || expected.endsWith(`/${asset[1]}`)) {
    return null;
  }
  return `/_next/static/chunks/${asset[1]}`;
}

function readRecord(logger: EndpointLogger): ChunkReloadRecord | null {
  const raw = getSessionItem(CHUNK_RELOAD_KEY, logger);
  if (!raw) {
    return null;
  }
  try {
    const rawParsed = z
      .union([
        z.number(),
        z
          .object({
            at: z.number(),
            reloadRequestedAt: z.number().nullable().optional(),
            source: z.string().optional(),
            path: z.string().nullable().optional(),
            level: z.string().optional(),
            buildId: z.string().nullable().optional(),
            chunkId: z.string().nullable().optional(),
            chunkUrl: z.string().nullable().optional(),
            failKind: z.string().nullable().optional(),
            responseStatus: z.number().nullable().optional(),
            edgeRequestId: z.string().nullable().optional(),
            edgeTimingNode: z.string().nullable().optional(),
            resourceStartedAtMs: z.number().nullable().optional(),
            outcome: z.string().nullable().optional(),
            report: z.string().nullable().optional(),
            reported: z.boolean().optional(),
          })
          .passthrough(),
      ])
      .safeParse(JSON.parse(raw));
    if (!rawParsed.success) {
      return null;
    }
    const parsed =
      typeof rawParsed.data === "number"
        ? {
            at: rawParsed.data,
            reloadRequestedAt: undefined,
            source: undefined,
            path: undefined,
            level: undefined,
            buildId: undefined,
            chunkId: undefined,
            chunkUrl: undefined,
            failKind: undefined,
            responseStatus: undefined,
            edgeRequestId: undefined,
            edgeTimingNode: undefined,
            resourceStartedAtMs: undefined,
            outcome: undefined,
            report: undefined,
            reported: undefined,
          }
        : rawParsed.data;
    if (!Number.isFinite(parsed.at)) {
      return null;
    }
    return {
      at: parsed.at,
      reloadRequestedAt:
        typeof parsed.reloadRequestedAt === "number" &&
        Number.isFinite(parsed.reloadRequestedAt)
          ? parsed.reloadRequestedAt
          : null,
      source: typeof parsed.source === "string" ? parsed.source : "unknown",
      path: typeof parsed.path === "string" ? parsed.path : null,
      level: parsed.level === "warn" ? "warn" : "error",
      buildId: typeof parsed.buildId === "string" ? parsed.buildId : null,
      chunkId: typeof parsed.chunkId === "string" ? parsed.chunkId : null,
      chunkUrl: typeof parsed.chunkUrl === "string" ? parsed.chunkUrl : null,
      failKind: typeof parsed.failKind === "string" ? parsed.failKind : null,
      responseStatus:
        typeof parsed.responseStatus === "number"
          ? parsed.responseStatus
          : null,
      edgeRequestId: readEdgeRequestId(parsed.edgeRequestId ?? undefined),
      edgeTimingNode: readEdgeTimingNode(parsed.edgeTimingNode ?? undefined),
      resourceStartedAtMs:
        typeof parsed.resourceStartedAtMs === "number" &&
        Number.isFinite(parsed.resourceStartedAtMs)
          ? parsed.resourceStartedAtMs
          : null,
      outcome:
        parsed.outcome === "started" || parsed.outcome === "failed"
          ? parsed.outcome
          : null,
      report: typeof parsed.report === "string" ? parsed.report : null,
      // Records from older builds were reported when the failure happened.
      reported: parsed.reported !== false,
    };
  } catch {
    return null;
  }
}

export function currentBuildId(): string | null {
  if (typeof document === "undefined") {
    return null;
  }
  if (detectedBuildId !== undefined) {
    return detectedBuildId;
  }
  const buildId = detectBuildId();
  if (buildId !== null || getReadyState() === "complete") {
    detectedBuildId = buildId;
  }
  return buildId;
}

function detectBuildId(): string | null {
  try {
    const nextData = getElementById("__NEXT_DATA__")?.textContent;
    if (nextData) {
      const parsed = z
        .object({ buildId: z.string().optional() })
        .safeParse(JSON.parse(nextData));
      if (parsed.success && parsed.data.buildId) {
        return parsed.data.buildId;
      }
    }
    // App Router publishes the deployment id in asset URLs when configured.
    const script = querySelector<HTMLScriptElement>(
      'script[src*="/_next/static/"][src*="dpl="]',
    );
    const deploymentId = script && new URL(script.src).searchParams.get("dpl");
    if (deploymentId) {
      return deploymentId;
    }
    // Otherwise the build id is on the root row of Next's inlined Flight data.
    let tail = "";
    const scripts =
      getDocumentBody()?.querySelectorAll<HTMLScriptElement>(
        "script:not([src])",
      );
    for (const inline of scripts ?? []) {
      const call = /^self\.__next_f\.push\((\[1,.*\])\)$/.exec(inline.text);
      if (!call?.[1]) {
        continue;
      }
      const parsedPush = z
        .tuple([z.number(), z.string()])
        .safeParse(JSON.parse(call[1]));
      if (!parsedPush.success) {
        continue;
      }
      const [, data] = parsedPush.data;
      const rows = (tail + data).split("\n");
      tail = rows.pop() ?? "";
      const root = rows.find((row) => row.startsWith("0:{"));
      if (root) {
        const parsedRoot = z
          .object({ b: z.string().optional() })
          .safeParse(JSON.parse(root.slice(2)));
        return parsedRoot.success && parsedRoot.data.b
          ? parsedRoot.data.b
          : null;
      }
    }
  } catch {
    // Optional build diagnostics must never interrupt the error report.
  }
  return null;
}

function isNotExplicitlyFalse(value: boolean | undefined): boolean {
  return value !== false;
}

function logChunk(
  logger: EndpointLogger,
  level: ErrorLogLevel,
  message: string,
  details: Record<string, LoggerMetadata>,
): void {
  const report = { ...details, ...navigationTimingEvidence() };
  if (level === "warn") {
    logger.warn(message, report);
  } else {
    logger.error(message, report);
  }
}

function chunkNavigationType(): "reload" | "navigate" | "back_forward" | null {
  if (
    typeof performance === "undefined" ||
    typeof performance.getEntriesByType !== "function" ||
    !Number.isFinite(performance.timeOrigin)
  ) {
    return null;
  }
  const navigation = performance.getEntriesByType("navigation")[0];
  if (!navigation || !("type" in navigation)) {
    return null;
  }
  const type = navigation.type;
  return type === "reload" || type === "navigate" || type === "back_forward"
    ? type
    : null;
}

function navigationDocumentPath(): string | null {
  if (
    typeof performance === "undefined" ||
    typeof performance.getEntriesByType !== "function"
  ) {
    return null;
  }
  const navigation = performance.getEntriesByType("navigation")[0];
  if (!navigation || typeof navigation.name !== "string") {
    return null;
  }
  return describeUrl(navigation.name);
}

/**
 * Attribute a reloaded document even when SPA `history.replaceState` changed
 * `location.pathname` after navigation (e.g. `/threads/incognito/new` ->
 * `/threads/incognito/:id`, prod `eyvipln1ubvqw2zQ` / `2wdFMfzTRowCjNrL` /
 * `7tSxb_5CCEtL6wLd`).
 */
function matchesReloadPath(recordPath: string | null): boolean {
  if (recordPath === null) {
    return false;
  }
  if (recordPath === sanitizeTelemetryUrl(getCurrentPathname())) {
    return true;
  }
  const docPath = navigationDocumentPath();
  return docPath !== null && recordPath === docPath;
}

/**
 * When a visitor clicks a link or closes a tab on a healthy page while a lazy
 * webpack chunk is still loading, browsers abort the `<script>` right before
 * non-persisted `pagehide`:
 *  - Chromium/WebKit leave `requestStart = 0` (`responseStatus: 0`,
 *    `responseSource: "never-sent"`, `resourceTimingPhase: "no-request-start"`).
 *  - Firefox/Gecko on a reused HTTP/2 connection stamps `requestStart =
 *    responseStart = responseEnd` at the abort time (`responseStatus: 0`,
 *    `responseSource: null`, `resourceTimingPhase: "response"`,
 *    `transferSize: 0`, `encodedBodySize: 0`, `decodedBodySize: 0`,
 *    `responseWaitMs: 0`, `responseReadMs: 0`, zero edge receipt).
 * Count those verified zero-byte unload teardowns when nearby edge assets on
 * the same document loaded cleanly instead of reporting
 * `[chunk] Load failed, page left before the reload`, while keeping HTTP
 * 404/500 errors, timeouts, non-zero waits/transfers, missing `responseStatus`,
 * network-outage failures, and bfcache hides at error level.
 */
export function isPagehideAbortedChunkLoad(params: {
  reloadRequestedAt: number | null;
  persisted: boolean | null;
  failKind: string | null;
  edgeRequestId: string | null;
  responseStatus: number | null;
  responseSource: string | null;
  resourceTimingPhase: string | null;
  transferSize?: number | null;
  encodedBodySize?: number | null;
  decodedBodySize?: number | null;
  responseWaitMs?: number | null;
  responseReadMs?: number | null;
  nearbyAssetEdgeTransfers: number | null;
  nearbyAssetHttpErrors: number | null;
  elapsedSinceFailureMs: number;
}): boolean {
  const zeroByteUnloadAbort =
    (params.responseSource === "never-sent" &&
      params.resourceTimingPhase === "no-request-start") ||
    (params.responseSource === null &&
      params.resourceTimingPhase === "response" &&
      params.transferSize === 0 &&
      params.encodedBodySize === 0 &&
      params.decodedBodySize === 0 &&
      params.responseWaitMs === 0 &&
      params.responseReadMs === 0);
  return (
    params.reloadRequestedAt === null &&
    params.persisted === false &&
    params.failKind === "error" &&
    params.edgeRequestId === null &&
    params.responseStatus === 0 &&
    zeroByteUnloadAbort &&
    params.nearbyAssetEdgeTransfers !== null &&
    params.nearbyAssetEdgeTransfers > 0 &&
    params.nearbyAssetHttpErrors === 0 &&
    params.elapsedSinceFailureMs >= 0 &&
    params.elapsedSinceFailureMs <= CHUNK_RELOAD_DELAY_MS
  );
}

function isObservedAutomaticReload(
  record: ChunkReloadRecord,
  navigationType: ReturnType<typeof chunkNavigationType>,
): boolean {
  return (
    navigationType === "reload" &&
    record.reloadRequestedAt !== null &&
    record.reloadRequestedAt >= record.at &&
    performance.timeOrigin >= record.reloadRequestedAt &&
    matchesReloadPath(record.path)
  );
}

/**
 * The guard window starts when the reload was asked for. A tab that failed in
 * the background reloads only once it is visible and online again (hours
 * later, prod `9gFTcFESkn8cU1hw`: reload 6.5 h after the failure, page
 * started 3 ms after it), and that reload is still this incident's reload.
 */
function incidentWindowStart(record: ChunkReloadRecord): number {
  return record.reloadRequestedAt ?? record.at;
}

/**
 * The failure happened while the tab was hidden and the failing document was
 * never shown again: no reload was asked for (a visible, online tab asks for
 * it at once) and the record says the tab never came back to the foreground.
 * Prod `lJp4Rq0mp2SKjMen` (Android tab frozen 83 min, closed hidden) and
 * `4uGjGAleLKXVElle` (hidden tab, next document a session restore 5.7 h later).
 */
function failedUnseen(record: ChunkReloadRecord): boolean {
  if (record.reloadRequestedAt !== null) {
    return false;
  }
  const report = parseStoredReport(record);
  return (
    report["visibilityAtFailure"] === "hidden" &&
    report["shownAfterFailure"] !== true
  );
}

/** Observe the next same-route document after the app installs its logger. */
export function observeChunkReloadOutcome(logger: EndpointLogger): void {
  const previous = readRecord(logger);
  if (
    !previous ||
    pendingReload !== null ||
    observedReloadAt === previous.at ||
    typeof performance === "undefined" ||
    !Number.isFinite(performance.timeOrigin) ||
    // Still the document that failed (it reports on its own).
    performance.timeOrigin < previous.at
  ) {
    return;
  }
  const navigationType = chunkNavigationType();
  const docStartedAfterFailureMs = Math.round(
    performance.timeOrigin - previous.at,
  );
  const observationReason =
    previous.outcome !== null
      ? "previously-settled"
      : performance.timeOrigin - incidentWindowStart(previous) >=
          CHUNK_RELOAD_WINDOW_MS
        ? "window-expired"
        : !matchesReloadPath(previous.path)
          ? "route-changed"
          : navigationType === null
            ? "no-navigation-timing"
            : null;
  if (observationReason !== null) {
    if (previous.reported) {
      return;
    }
    observedReloadAt = previous.at;
    const navigationEvidence = navigationTimingEvidence();
    const outcomeDocument = {
      outcomeDocumentEdgeRequestId: navigationEvidence.documentEdgeRequestId,
      outcomeDocumentEdgeTimingNode: navigationEvidence.documentEdgeTimingNode,
      outcomeDocumentStartedAfterFailureMs: docStartedAfterFailureMs,
    };
    if (failedUnseen(previous)) {
      // Nobody saw the failed document: count it, with its evidence.
      setSessionItem(
        CHUNK_RELOAD_KEY,
        JSON.stringify({ ...previous, reported: true }),
        logger,
      );
      logger.info(OperationalOutcome.CHUNK_LEFT_UNSEEN, {
        ...parseStoredReport(previous),
        ...outcomeDocument,
        recoveredByReload: null,
        recoveryEvidence: "background-tab-unseen",
        sinceFailureMs: Date.now() - previous.at,
        buildIdAfter: currentBuildId(),
      });
      return;
    }
    // The outcome cannot be attributed to this document. Keep the failure.
    reportStoredFailure(
      logger,
      previous,
      "[chunk] Load failed, reload outcome not observed",
      {
        ...outcomeDocument,
        recoveredByReload: null,
        recoveryEvidence: "not-observed",
        reloadObservationReason: observationReason,
        observedNavigationType: navigationType,
        sinceFailureMs: Date.now() - previous.at,
        reloadRequestedAt: previous.reloadRequestedAt,
        buildIdAfter: currentBuildId(),
      },
    );
    return;
  }
  const reloaded = isObservedAutomaticReload(previous, navigationType);
  observedReloadAt = previous.at;
  const onLoaded = (): void => {
    // Let startup errors already queued by hydration reach their handlers.
    setTimeout(() => {
      if (failedAfterReloadAt === previous.at) {
        return;
      }
      const { evidence: retriedAsset, assetMatch } = retriedChunkResourceTiming(
        previous.chunkUrl,
      );
      const navigationEvidence = navigationTimingEvidence();
      // Chromium and WebKit can start the document after location.reload()
      // as a "navigate" (Next's hard-navigation fallback for a failed route
      // races the reload). It is still the recovery when it started after
      // the reload was asked for and downloaded the failed chunk (prod
      // `q-UmDEnyjkzLM87C`, `z4talw_Fcujik1Ao`: 3.5 s / 6.9 s later, chunk
      // body received). Without the asset evidence it stays actionable.
      const navigatedAfterReload =
        !reloaded &&
        navigationType === "navigate" &&
        previous.reloadRequestedAt !== null &&
        performance.timeOrigin >= previous.reloadRequestedAt &&
        retriedAsset.resourceFailureKind === "body-received" &&
        (assetMatch === "exact" || assetMatch === "public-asset-path");
      const context = {
        // The stored failure describes the old document. Keep the receipt
        // for the later document distinct from that and the retried asset.
        outcomeDocumentEdgeRequestId: navigationEvidence.documentEdgeRequestId,
        outcomeDocumentEdgeTimingNode:
          navigationEvidence.documentEdgeTimingNode,
        outcomeDocumentStartedAfterFailureMs: Math.round(
          performance.timeOrigin - previous.at,
        ),
        retriedAssetStatus: retriedAsset.responseStatus,
        retriedAssetMediaType: retriedAsset.responseMediaType,
        retriedAssetDeliveryType: retriedAsset.deliveryType,
        retriedAssetEdgeTimingNode: retriedAsset.edgeTimingNode,
        retriedAssetFailureKind: retriedAsset.resourceFailureKind,
        retriedAssetEdgeRequestId: retriedAsset.edgeRequestId,
        retriedAssetMatch: assetMatch,
        source: previous.source,
        chunkId: previous.chunkId,
        chunkUrl: previous.chunkUrl,
        chunkFailKind: previous.failKind,
        responseStatus: previous.responseStatus,
        firstEdgeRequestId: previous.edgeRequestId,
        firstEdgeTimingNode: previous.edgeTimingNode,
        firstResourceStartedAtMs: previous.resourceStartedAtMs,
        chunkReloadAt: previous.at,
        reloadRequestedAt: previous.reloadRequestedAt,
        buildIdBefore: previous.buildId,
        buildIdAfter: currentBuildId(),
        recoveredByReload: reloaded ? true : null,
        recoveryEvidence: reloaded
          ? "page-startup"
          : navigatedAfterReload
            ? "navigation-after-reload-loaded-chunk"
            : "later-navigation",
        observedNavigationType: navigationType,
      };
      if (reloaded || previous.reported || navigatedAfterReload) {
        logger.info(
          reloaded
            ? OperationalOutcome.CHUNK_RELOAD
            : OperationalOutcome.CHUNK_LATER_NAVIGATION,
          {
            ...parseStoredReport(previous),
            ...context,
            ...navigationEvidence,
          },
        );
        setSessionItem(
          CHUNK_RELOAD_KEY,
          JSON.stringify({ ...previous, reported: true, outcome: "started" }),
          logger,
        );
        return;
      }
      reportStoredFailure(
        logger,
        { ...previous, outcome: "started" },
        "[chunk] Load failed, page started on a later navigation",
        context,
      );
    }, CHUNK_RELOAD_DELAY_MS);
  };
  if (getReadyState() === "complete") {
    onLoaded();
  } else {
    addWindowListener("load", onLoaded, { once: true });
  }
}

/**
 * The failed document came to the foreground: whoever looks at it now sees
 * its state, so a later exit is no longer "unseen".
 */
function markShownAfterFailure(
  logger: EndpointLogger,
  record: ChunkReloadRecord,
): void {
  const stored = readRecord(logger);
  if (stored?.at !== record.at || stored.reported) {
    return;
  }
  const report = parseStoredReport(stored);
  if (report["shownAfterFailure"] === true) {
    return;
  }
  const merged: ChunkReloadRecord = {
    ...stored,
    report: JSON.stringify({ ...report, shownAfterFailure: true }),
  };
  setSessionItem(CHUNK_RELOAD_KEY, JSON.stringify(merged), logger);
  if (pendingReload?.at === record.at) {
    Object.assign(pendingReload, merged);
  }
}

/**
 * Send the stored first-failure report once, merged with what happened next,
 * and mark the record reported.
 */
function reportStoredFailure(
  logger: EndpointLogger,
  record: ChunkReloadRecord,
  message: string,
  outcome: Record<string, LoggerMetadata>,
): void {
  setSessionItem(
    CHUNK_RELOAD_KEY,
    JSON.stringify({ ...record, reported: true }),
    logger,
  );
  const report = { ...parseStoredReport(record), ...outcome };
  if (record.level === "warn") {
    logger.warn(message, report);
  } else {
    logger.error(message, report);
  }
}

/**
 * Report every chunk load failure and reload once within the guard window.
 * Returns true while a reload is in flight (the caller should render nothing
 * new / never resolve), false when the caller must show its error state.
 */
export function handleChunkLoadFailure(
  logger: EndpointLogger,
  {
    source,
    error,
    level = "error",
    context,
  }: {
    /** Who saw it: "route-error", "error-boundary:<name>", "definition-loader", ... */
    source: string;
    error: Error;
    level?: ErrorLogLevel;
    context?: Record<string, LoggerMetadata>;
  },
): boolean {
  const transfer: { failedEntry: PerformanceResourceTiming | null } = {
    failedEntry: null,
  };
  const diagnostics = chunkLoadDiagnostics(error.message, (entry) => {
    transfer.failedEntry = entry;
  });
  const failedBrowserEntry =
    isApplicationBundlePath(diagnostics.chunkUrl ?? null) &&
    diagnostics.resourceOrigin === "same-origin" &&
    diagnostics.resourceTimingInitiator === "script" &&
    diagnostics.chunkFailKind === "error" &&
    diagnostics.responseStatus === 0 &&
    diagnostics.resourceTimingPhase === "no-request-start"
      ? transfer.failedEntry
      : null;
  const buildId = currentBuildId();
  const now = Date.now();
  recordHandledChunkUrl(diagnostics.chunkUrl ?? null, now);
  const pageAgeMs =
    typeof performance === "undefined" ? null : Math.round(performance.now());
  const details = {
    source,
    errorName: error.name,
    errorMessage: error.message.slice(0, 300),
    stack: error.stack?.slice(0, 1500),
    ...diagnostics,
    ...chunkAttemptEvidence(error),
    chunkId: diagnostics.chunkId ?? null,
    pageAgeMs,
    wallClockPageAgeMs:
      typeof performance !== "undefined" &&
      Number.isFinite(performance.timeOrigin)
        ? Math.round(now - performance.timeOrigin)
        : null,
    // Compare both browser clocks when the 120 s loader timer appears to
    // fire early. Virtual time and clock changes can affect this evidence.
    timeoutBeforeLoaderLimit:
      diagnostics.chunkFailKind === "timeout" && pageAgeMs !== null
        ? pageAgeMs < CHUNK_LOADER_TIMEOUT_MS
        : null,
    visibilityAtFailure: getVisibilityState(),
    ...context,
    browserTransportDetail: {
      ...routeRenderTransportEvidence(now),
      comparison: browserTransportComparison("http", now) ?? null,
    },
  };
  if (
    diagnostics.chunkFailKind === "timeout" &&
    pageAgeMs !== null &&
    pageAgeMs < CHUNK_LOADER_TIMEOUT_MS &&
    details.wallClockPageAgeMs !== null &&
    details.wallClockPageAgeMs < CHUNK_LOADER_TIMEOUT_MS
  ) {
    // webpack's 120 s chunk timer fired although both the monotonic and the
    // wall clock of this document read less than 120 s since it started.
    // Real browsers fire timers late (throttling, sleep), never early: this
    // is a headless renderer fast-forwarding virtual time before the request
    // even started (prod `6huKfju5pfFzK3fM` / `kMi78QkN00ie5tm2`: Chrome 155,
    // 1920x1080, cloud-provider addresses, timeout at 4.9 s and again after
    // the reload). A reload cannot help it; count it, show the error state.
    logger.info(OperationalOutcome.CHUNK_VIRTUAL_CLOCK_TIMEOUT, details);
    return false;
  }
  if (
    pendingReload !== null &&
    reloadRequestedAt !== null &&
    now - reloadRequestedAt >= CHUNK_RELOAD_STALE_MS
  ) {
    // A previously requested reload did not unload this document within 30 s
    // (e.g. mobile Firefox aborted an offline reload navigation and kept the
    // SPA alive; prod i5c9gjjj6JmPi7rh). Clear the stale pending state; allow
    // at most one fresh reload attempt on this document so a browser that
    // blocks reloadPage() can never loop.
    const staleAt = pendingReload.at;
    const stored = readRecord(logger);
    if (stored?.at === staleAt && !stored.reported) {
      reportStoredFailure(
        logger,
        stored,
        "[chunk] Load failed, reload outcome not observed",
        {
          recoveredByReload: null,
          recoveryEvidence: "not-observed",
          reloadObservationReason: "document-still-active",
          reloadRequestedAt,
          sinceFailureMs: now - stored.at,
        },
      );
    }
    pendingReload = null;
    pendingReloadBrowserEntry = null;
    reloadRequestedAt = null;
    if (staleReloadClears === 0) {
      staleReloadClears++;
      if (stored?.at === staleAt && !stored.reported) {
        removeSessionItem(CHUNK_RELOAD_KEY, logger);
      }
    }
  }
  if (pendingReload !== null) {
    // The global rejection listener and the route boundary can see the same
    // failed script transfer. Keep both observers with the first report so
    // the reader can see the transfer and its reload outcome together.
    const sharedEdgeReceipt =
      pendingReload.edgeRequestId !== null &&
      pendingReload.edgeRequestId === diagnostics.edgeRequestId;
    // A script can fail before the browser observes a request start. A shared
    // timing entry identifies that attempt even when it has no edge receipt.
    const sharedBrowserEntry =
      reloadRequestedAt === null &&
      pendingReload.edgeRequestId === null &&
      diagnostics.edgeRequestId === null &&
      failedBrowserEntry !== null &&
      failedBrowserEntry === pendingReloadBrowserEntry &&
      ((pendingReload.source === "unhandledrejection" &&
        source === "route-error") ||
        (pendingReload.source === "route-error" &&
          source === "unhandledrejection"));
    if (
      pendingReload.source !== source &&
      pendingReload.chunkUrl !== null &&
      pendingReload.chunkUrl === diagnostics.chunkUrl &&
      (sharedEdgeReceipt || sharedBrowserEntry) &&
      diagnostics.resourceTimingCandidateCount === 1
    ) {
      const stored = readRecord(logger);
      if (stored?.at === pendingReload.at && !stored.reported) {
        const firstReport = parseStoredReport(stored);
        if (firstReport["resourceTimingCandidateCount"] === 1) {
          const merged: ChunkReloadRecord = {
            ...stored,
            level: level === "error" ? level : stored.level,
            report: JSON.stringify({
              ...firstReport,
              repeatedTransferObserver: source,
              repeatedTransferEvidence: sharedEdgeReceipt
                ? "edge-request-id"
                : "browser-resource-entry",
            }),
          };
          const serialized = JSON.stringify(merged);
          setSessionItem(CHUNK_RELOAD_KEY, serialized, logger);
          if (getSessionItem(CHUNK_RELOAD_KEY, logger) === serialized) {
            Object.assign(pendingReload, merged);
            return true;
          }
        }
      }
    }
    const isSamePendingChunk =
      (diagnostics.chunkUrl !== null &&
        pendingReload.chunkUrl !== null &&
        diagnostics.chunkUrl === pendingReload.chunkUrl) ||
      (diagnostics.chunkId !== null &&
        pendingReload.chunkId !== null &&
        diagnostics.chunkId === pendingReload.chunkId);
    const samePendingChunkWithoutNewTransfer =
      reloadRequestedAt === null &&
      isSamePendingChunk &&
      pendingReload.source === source &&
      pendingReload.failKind === (diagnostics.chunkFailKind ?? null) &&
      pendingReload.edgeRequestId === (diagnostics.edgeRequestId ?? null) &&
      (pendingReloadBrowserEntry === null ||
        failedBrowserEntry === null ||
        failedBrowserEntry === pendingReloadBrowserEntry);
    if (samePendingChunkWithoutNewTransfer) {
      // Multiple components sharing one lazy webpack chunk (e.g. sibling
      // `<Icon>` mounts calling `icon-loader`, prod G_ybILqqXQE3v1D2) receive
      // rejected promises in the same tick when that single chunk times out
      // before `reloadPage()` has been called. Merge their count onto the
      // pending record instead of opening a premature pending-reload warning.
      const stored = readRecord(logger);
      if (stored?.at === pendingReload.at && !stored.reported) {
        const firstReport = parseStoredReport(stored);
        const existingCount =
          typeof firstReport["duplicatePendingFailures"] === "number" &&
          Number.isFinite(firstReport["duplicatePendingFailures"])
            ? firstReport["duplicatePendingFailures"]
            : 0;
        const merged: ChunkReloadRecord = {
          ...stored,
          level: level === "error" ? level : stored.level,
          report: JSON.stringify({
            ...firstReport,
            duplicatePendingFailures: existingCount + 1,
          }),
        };
        const serialized = JSON.stringify(merged);
        setSessionItem(CHUNK_RELOAD_KEY, serialized, logger);
        if (getSessionItem(CHUNK_RELOAD_KEY, logger) === serialized) {
          Object.assign(pendingReload, merged);
          return true;
        }
      }
    }
    const isDistinctPendingChunk =
      (diagnostics.chunkUrl !== null &&
        pendingReload.chunkUrl !== null &&
        diagnostics.chunkUrl !== pendingReload.chunkUrl) ||
      (diagnostics.chunkId !== null &&
        pendingReload.chunkId !== null &&
        diagnostics.chunkId !== pendingReload.chunkId);
    if (isDistinctPendingChunk) {
      // A sibling chunk failing during the same pre-reload or unload window is
      // part of the same reload incident. Attach it to the pending record so
      // the reload outcome reports once instead of logging a premature error
      // before location.reload() finishes (prod 5T4ERMKBIEseMI0G / esK66MtoQGgK-NAL).
      if (
        appendSecondaryPendingChunk(
          logger,
          {
            source,
            chunkId: diagnostics.chunkId ?? null,
            chunkUrl: diagnostics.chunkUrl ?? null,
            failKind: diagnostics.chunkFailKind ?? null,
            responseStatus: diagnostics.responseStatus ?? null,
            edgeRequestId: diagnostics.edgeRequestId ?? null,
            elapsedMs: Math.max(0, now - pendingReload.at),
            afterReloadRequested: reloadRequestedAt !== null,
            timeoutBeforeLoaderLimit: details.timeoutBeforeLoaderLimit,
          },
          level,
        )
      ) {
        return true;
      }
    }
    logChunk(logger, level, "[chunk] Load failed while a reload is pending", {
      ...details,
      chunkReloadAt: pendingReload.at,
      reloadRequestedAt,
      reloadTimerElapsedMs:
        (reloadRequestedAt ?? Date.now()) - pendingReload.at,
      firstSource: pendingReload.source,
      firstChunkId: pendingReload.chunkId,
      firstFailKind: pendingReload.failKind,
      firstResponseStatus: pendingReload.responseStatus,
      firstEdgeRequestId: pendingReload.edgeRequestId,
      firstEdgeTimingNode: pendingReload.edgeTimingNode,
      firstResourceStartedAtMs: pendingReload.resourceStartedAtMs,
      sameFailedAsset:
        diagnostics.chunkUrl && pendingReload.chunkUrl
          ? diagnostics.chunkUrl === pendingReload.chunkUrl
          : null,
      buildIdBefore: pendingReload.buildId,
      buildIdAfter: null,
      recoveredByReload: null,
    });
    return true;
  }
  const previous = readRecord(logger);
  if (
    previous &&
    now - incidentWindowStart(previous) < CHUNK_RELOAD_WINDOW_MS
  ) {
    failedAfterReloadAt = previous.at;
    const dedupKey =
      diagnostics.chunkUrl ??
      diagnostics.chunkId ??
      error.message.slice(0, 120);
    if (reportedPostReloadChunks.has(dedupKey)) {
      return false;
    }
    reportedPostReloadChunks.add(dedupKey);
    const navigationType = chunkNavigationType();
    const reloaded = isObservedAutomaticReload(previous, navigationType);
    const message =
      reloaded && previous.outcome !== "started"
        ? "[chunk] Load still failing after an automatic reload"
        : "[chunk] Load failed during the reload guard window";
    const firstReport = previous.reported ? null : parseStoredReport(previous);
    logChunk(logger, level, message, {
      ...details,
      ...(firstReport
        ? {
            firstErrorMessage: firstReport["errorMessage"] ?? null,
            firstStack: firstReport["stack"] ?? null,
            firstPageAgeMs: firstReport["pageAgeMs"] ?? null,
            firstWallClockPageAgeMs: firstReport["wallClockPageAgeMs"] ?? null,
            firstTimeoutBeforeLoaderLimit:
              firstReport["timeoutBeforeLoaderLimit"] ?? null,
            ...(firstReport["secondaryChunkFailures"] !== undefined
              ? {
                  secondaryChunkFailures: firstReport["secondaryChunkFailures"],
                }
              : {}),
          }
        : {}),
      sinceReloadMs: reloaded
        ? now - (previous.reloadRequestedAt ?? previous.at)
        : null,
      observedNavigationType: navigationType,
      chunkReloadAt: previous.at,
      reloadRequestedAt: previous.reloadRequestedAt,
      firstSource: previous.source,
      firstChunkId: previous.chunkId,
      firstChunkUrl: previous.chunkUrl,
      sameFailedAsset:
        diagnostics.chunkUrl && previous.chunkUrl
          ? diagnostics.chunkUrl === previous.chunkUrl
          : null,
      firstFailKind: previous.failKind,
      firstResponseStatus: previous.responseStatus,
      firstEdgeRequestId: previous.edgeRequestId,
      firstEdgeTimingNode: previous.edgeTimingNode,
      firstResourceStartedAtMs: previous.resourceStartedAtMs,
      buildIdBefore: previous.buildId,
      buildIdAfter: buildId,
      recoveredByReload: reloaded ? false : null,
    });
    if (previous.outcome === null || !previous.reported) {
      setSessionItem(
        CHUNK_RELOAD_KEY,
        JSON.stringify({
          ...previous,
          outcome: previous.outcome ?? "failed",
          reported: true,
        }),
        logger,
      );
    }
    return false;
  }
  const record: ChunkReloadRecord = {
    at: now,
    reloadRequestedAt: null,
    source,
    path:
      typeof window === "undefined"
        ? null
        : sanitizeTelemetryUrl(getCurrentPathname()),
    level,
    buildId,
    chunkId: diagnostics.chunkId ?? null,
    chunkUrl: diagnostics.chunkUrl ?? null,
    failKind: diagnostics.chunkFailKind ?? null,
    responseStatus: diagnostics.responseStatus ?? null,
    edgeRequestId: diagnostics.edgeRequestId ?? null,
    edgeTimingNode: diagnostics.edgeTimingNode ?? null,
    resourceStartedAtMs: diagnostics.resourceStartedAtMs ?? null,
    outcome: null,
    report: JSON.stringify({
      ...details,
      ...navigationTimingEvidence(),
      chunkReloadAt: now,
      buildIdBefore: buildId,
      buildIdAfter: null,
    }),
    reported: false,
  };
  const serialized = JSON.stringify(record);
  setSessionItem(CHUNK_RELOAD_KEY, serialized, logger);
  // Read back: without a working guard a reload could loop
  if (getSessionItem(CHUNK_RELOAD_KEY, logger) !== serialized) {
    logChunk(
      logger,
      level,
      "[chunk] Load failed and no reload guard is available",
      {
        ...details,
        buildIdBefore: buildId,
        buildIdAfter: null,
        reloadSkipped: true,
        recoveredByReload: false,
      },
    );
    return false;
  }
  pendingReload = record;
  pendingReloadBrowserEntry = failedBrowserEntry;
  let pageCached = false;
  let restoredFromPageCache = false;
  // The report waits for the reloaded page, which sends it with its outcome.
  // Leaving before the reload starts means no next page will: send it now,
  // unless the browser provably aborted an in-flight lazy chunk on a healthy
  // document during page unload.
  const stopWatchingPageHide = addWindowListener("pagehide", (event) => {
    const persisted =
      "persisted" in event && typeof event.persisted === "boolean"
        ? event.persisted
        : null;
    pageCached = persisted === true;
    if (reloadRequestedAt === null) {
      const stored = readRecord(logger);
      if (stored && stored.at === record.at && !stored.reported) {
        const storedReport = parseStoredReport(stored);
        const responseSource =
          typeof storedReport["responseSource"] === "string"
            ? storedReport["responseSource"]
            : null;
        const resourceTimingPhase =
          typeof storedReport["resourceTimingPhase"] === "string"
            ? storedReport["resourceTimingPhase"]
            : null;
        const transferSize =
          typeof storedReport["transferSize"] === "number"
            ? storedReport["transferSize"]
            : null;
        const encodedBodySize =
          typeof storedReport["encodedBodySize"] === "number"
            ? storedReport["encodedBodySize"]
            : null;
        const decodedBodySize =
          typeof storedReport["decodedBodySize"] === "number"
            ? storedReport["decodedBodySize"]
            : null;
        const responseWaitMs =
          typeof storedReport["responseWaitMs"] === "number"
            ? storedReport["responseWaitMs"]
            : null;
        const responseReadMs =
          typeof storedReport["responseReadMs"] === "number"
            ? storedReport["responseReadMs"]
            : null;
        const nearbyAssetEdgeTransfers =
          typeof storedReport["nearbyAssetEdgeTransfers"] === "number"
            ? storedReport["nearbyAssetEdgeTransfers"]
            : null;
        const nearbyAssetHttpErrors =
          typeof storedReport["nearbyAssetHttpErrors"] === "number"
            ? storedReport["nearbyAssetHttpErrors"]
            : null;
        if (
          isPagehideAbortedChunkLoad({
            reloadRequestedAt,
            persisted,
            failKind: stored.failKind,
            edgeRequestId: stored.edgeRequestId,
            responseStatus: stored.responseStatus,
            responseSource,
            resourceTimingPhase,
            transferSize,
            encodedBodySize,
            decodedBodySize,
            responseWaitMs,
            responseReadMs,
            nearbyAssetEdgeTransfers,
            nearbyAssetHttpErrors,
            elapsedSinceFailureMs: Date.now() - stored.at,
          })
        ) {
          stopWatchingTriggers();
          clearTimeout(reloadTimer);
          removeSessionItem(CHUNK_RELOAD_KEY, logger);
          logger.info(OperationalOutcome.CHUNK_ABORTED_ON_PAGEHIDE, {
            ...storedReport,
            recoveredByReload: null,
            recoveryEvidence: "page-left-aborted",
          });
          return;
        }
        if (!pageCached) {
          stopWatchingTriggers();
          clearTimeout(reloadTimer);
        }
        record.reported = true;
        if (failedUnseen(stored)) {
          setSessionItem(
            CHUNK_RELOAD_KEY,
            JSON.stringify({ ...stored, reported: true }),
            logger,
          );
          logger.info(OperationalOutcome.CHUNK_LEFT_UNSEEN, {
            ...storedReport,
            recoveredByReload: null,
            recoveryEvidence: "background-tab-unseen",
          });
          return;
        }
        reportStoredFailure(
          logger,
          stored,
          "[chunk] Load failed, page left before the reload",
          {
            recoveredByReload: null,
            recoveryEvidence: "page-left",
            pagehidePersisted: persisted,
          },
        );
      }
    }
  });
  const requestReload = (): void => {
    if (pendingReload !== record || reloadRequestedAt !== null || pageCached) {
      return;
    }
    if (
      !isNotExplicitlyFalse(isOnline()) ||
      getVisibilityState() === "hidden"
    ) {
      // Calling location.reload() while offline or hidden fails, gets aborted,
      // or turns into a delayed non-reload navigation on mobile browsers (prod
      // i5c9gjjj6JmPi7rh, ViM8aiSxAFAeDp64). Wait for the browser to return
      // online and visible before reloading.
      return;
    }
    stopWatchingTriggers();
    clearTimeout(reloadTimer);
    // Another document may have stored a newer incident while this one was
    // cached. Leave its reload guard in place.
    if (restoredFromPageCache && readRecord(logger)?.at !== record.at) {
      return;
    }
    reloadRequestedAt = Date.now();
    // Capture the pathname actually being reloaded in case the SPA navigated
    // (e.g. /threads/private/new -> /threads/private/:id) during the 800 ms
    // delay before location.reload().
    const reloadPath =
      typeof window === "undefined"
        ? record.path
        : (sanitizeTelemetryUrl(getCurrentPathname()) ?? record.path);
    const updatedRecord: ChunkReloadRecord = {
      ...pendingReload,
      path: reloadPath,
      reloadRequestedAt,
      ...(restoredFromPageCache
        ? {
            report: JSON.stringify({
              ...parseStoredReport(record),
              restoredFromPageCache: true,
            }),
          }
        : {}),
    };
    Object.assign(pendingReload, updatedRecord);
    setSessionItem(CHUNK_RELOAD_KEY, JSON.stringify(updatedRecord), logger);
    reloadPage();
  };
  let reloadTimer = setTimeout(requestReload, CHUNK_RELOAD_DELAY_MS);
  const stopWatchingPageShow = addWindowListener("pageshow", (event) => {
    if (!pageCached || !event.persisted) {
      return;
    }
    pageCached = false;
    restoredFromPageCache = true;
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(
      requestReload,
      Math.max(0, record.at + CHUNK_RELOAD_DELAY_MS - Date.now()),
    );
  });
  // Hidden tabs can defer the timer long after its wall-clock deadline.
  const stopWatchingVisibility = addDocumentListener("visibilitychange", () => {
    if (getVisibilityState() === "visible") {
      markShownAfterFailure(logger, record);
    }
    if (
      getVisibilityState() === "visible" &&
      isNotExplicitlyFalse(isOnline()) &&
      Date.now() >= record.at + CHUNK_RELOAD_DELAY_MS
    ) {
      requestReload();
    }
  });
  const stopWatchingOnline = addWindowListener("online", () => {
    if (
      isNotExplicitlyFalse(isOnline()) &&
      getVisibilityState() === "visible" &&
      Date.now() >= record.at + CHUNK_RELOAD_DELAY_MS
    ) {
      requestReload();
    }
  });
  const stopWatchingTriggers = (): void => {
    stopWatchingVisibility();
    stopWatchingOnline();
    stopWatchingPageHide();
    stopWatchingPageShow();
  };
  return true;
}
