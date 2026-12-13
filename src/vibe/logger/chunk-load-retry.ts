/**
 * One retry for a webpack chunk whose download got no HTTP answer.
 *
 * Prod 2026-12-07 (`UKPfGQ4O2Dx4ztjM`, 24 of 102 rows that day): Chromium
 * tabs on the live build lose an app chunk with status 0 and no request
 * start, while 15 sibling assets and an API call fail in the same seconds.
 * That is a client network drop, not a missing file. webpack rejects the
 * chunk promise at once. Flight preloads swallow that rejection, so the page
 * breaks later. The settings client route bubbles it up as a fake HTTP 500
 * ("Failed to apply linked chat model" for an incognito tab, `Gebn-z72wz5ZcBHo`).
 *
 * webpack forgets a failed chunk, so asking for it again starts a fresh
 * download. This wrapper retries once when the tab is visible and online, and
 * waits for both first (event driven, no timer). It never retries an HTTP
 * error (>= 400: stale tab after a deploy, chunk-reload owns that) or the
 * loader's own timeout. The resource listener reads the settlement: a
 * recovered chunk is a counted outcome, a second failure stays a warning.
 */

import {
  addDocumentListener,
  addWindowListener,
  getVisibilityState,
} from "next-vibe/ui/lib/dom";
import { isOnline } from "next-vibe/ui/lib/media";

import { chunkLoadDiagnostics } from "./resource-diagnostics";

type EnsureChunk = (chunkId: string | number) => Promise<void>;

/** The part of the webpack runtime (`__webpack_require__`) this module wraps. */
export interface WebpackChunkRuntime {
  e: EnsureChunk;
}

export interface ChunkRetryEnvironment {
  isReady: () => boolean;
  /** Calls `onChange` when visibility or connectivity changes; returns the unsubscribe. */
  watchReadiness: (onChange: () => void) => () => void;
}

function isNotExplicitlyFalse(value: boolean | undefined): boolean {
  return value !== false;
}

const browserEnvironment: ChunkRetryEnvironment = {
  isReady: () =>
    getVisibilityState() === "visible" && isNotExplicitlyFalse(isOnline()),
  watchReadiness: (onChange) => {
    const stopVisibility = addDocumentListener("visibilitychange", onChange);
    const stopOnline = addWindowListener("online", onChange);
    return (): void => {
      stopVisibility();
      stopOnline();
    };
  },
};

export interface ChunkRetryRecord {
  /** Resolves true when the second download loaded the chunk. */
  settlement: Promise<boolean>;
  /** Date.now() when the second download started; null while waiting. */
  retryStartedAt: number | null;
}

interface ChunkAttemptEvidence {
  webpackFirstLoadStartedAtMs: number;
  webpackFirstLoadFailedAtMs: number;
  webpackRetryStartedAtMs: number | null;
}

/** Chunk path (as the resource listener names it) -> its retry. */
const settlements = new Map<string, ChunkRetryRecord>();
const MAX_SETTLEMENTS = 50;
const wrappedRuntimes = new WeakSet<WebpackChunkRuntime>();
const failedAttempts = new WeakMap<Error, ChunkAttemptEvidence>();

/** Use the rejected error itself to identify this transfer even without Resource Timing. */
export function chunkAttemptEvidence(
  error: Error,
): ChunkAttemptEvidence | undefined {
  return failedAttempts.get(error);
}

/** The pending or finished retry for this chunk path on this page, if any. */
export function chunkRetryFor(
  resource: string | null,
): ChunkRetryRecord | null {
  return resource === null ? null : (settlements.get(resource) ?? null);
}

export function resetChunkLoadRetryForTests(): void {
  settlements.clear();
}

function rememberSettlement(path: string, record: ChunkRetryRecord): void {
  settlements.delete(path);
  settlements.set(path, record);
  while (settlements.size > MAX_SETTLEMENTS) {
    const oldest = settlements.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    settlements.delete(oldest);
  }
}

/** The chunk path when this rejection is a network loss worth one more try. */
export function retryableChunkPath(error: Error): string | null {
  if (error.name !== "ChunkLoadError") {
    return null;
  }
  const diagnostics = chunkLoadDiagnostics(error.message);
  const status = diagnostics.responseStatus ?? null;
  if (
    diagnostics.chunkFailKind !== "error" ||
    !diagnostics.chunkUrl ||
    (status !== null && status >= 400)
  ) {
    return null;
  }
  return diagnostics.chunkUrl;
}

function waitUntilReady(environment: ChunkRetryEnvironment): Promise<void> {
  if (environment.isReady()) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const stop = environment.watchReadiness(() => {
      if (environment.isReady()) {
        stop();
        resolve();
      }
    });
  });
}

/** Wrap `ensureChunk` so a no-response failure is downloaded once more. */
export function withChunkLoadRetry(
  ensureChunk: EnsureChunk,
  environment: ChunkRetryEnvironment = browserEnvironment,
): EnsureChunk {
  const pending = new Map<string, Promise<void>>();
  // webpack's contract is a promise that rejects with the ChunkLoadError, so
  // failures pass through as rejections (no ResponseType at this boundary).
  return (chunkId) => {
    // webpack indexes chunks by object property, so 123 and "123" are the
    // same chunk. Share the recovery and its receipt across its importers.
    const key = String(chunkId);
    const existing = pending.get(key);
    if (existing !== undefined) {
      return existing;
    }
    const startedAt = Date.now();
    const load = ensureChunk(chunkId)
      .catch(async (error: Error) => {
        if (!(error instanceof Error) || error.name !== "ChunkLoadError") {
          return Promise.reject(error);
        }
        const evidence: ChunkAttemptEvidence = {
          webpackFirstLoadStartedAtMs: startedAt,
          webpackFirstLoadFailedAtMs: Date.now(),
          webpackRetryStartedAtMs: null,
        };
        failedAttempts.set(error, evidence);
        const path = retryableChunkPath(error);
        if (path === null) {
          return Promise.reject(error);
        }
        const settlers: ((recovered: boolean) => void)[] = [];
        const settle = (recovered: boolean): void => {
          for (const settler of settlers) {
            settler(recovered);
          }
        };
        const record: ChunkRetryRecord = {
          settlement: new Promise<boolean>((resolve) => {
            settlers.push(resolve);
          }),
          retryStartedAt: null,
        };
        rememberSettlement(path, record);
        await waitUntilReady(environment);
        record.retryStartedAt = Date.now();
        evidence.webpackRetryStartedAtMs = record.retryStartedAt;
        return ensureChunk(chunkId).then(
          () => {
            settle(true);
            return undefined;
          },
          (retryError: Error) => {
            if (retryError instanceof Error) {
              failedAttempts.set(retryError, evidence);
            }
            settle(false);
            return Promise.reject(retryError);
          },
        );
      })
      .finally(() => {
        pending.delete(key);
      });
    pending.set(key, load);
    return load;
  };
}

/** Install once per webpack runtime (instrumentation can re-run under HMR). */
export function installChunkLoadRetry(
  runtime: WebpackChunkRuntime,
  environment: ChunkRetryEnvironment = browserEnvironment,
): void {
  if (wrappedRuntimes.has(runtime)) {
    return;
  }
  wrappedRuntimes.add(runtime);
  runtime.e = withChunkLoadRetry(runtime.e, environment);
}
