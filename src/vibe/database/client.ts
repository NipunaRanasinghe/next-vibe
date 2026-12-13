import "server-only";

import { existsSync, mkdirSync, renameSync, unlinkSync } from "node:fs";
import { join, resolve as resolvePath } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { PGlite } from "@electric-sql/pglite";
import { type NodePgDatabase } from "drizzle-orm/node-postgres";
import { type PgliteDatabase } from "drizzle-orm/pglite";
import type { Pool } from "pg";

import { defaultLocale } from "../core/i18n/core/config";
import { parseError } from "../core/utils/parse-error";
import { processManagesShutdown } from "../core/utils/process-shutdown";
import { createLogger } from "../logger/create-logger";
import { serverFileLog } from "../logger/file";
import type { LoggerMetadata } from "../logger/types";
import { resolveEffectiveDatabaseUrl } from "./effective-url";
import { databaseEnv } from "./env";
import {
  describePgliteHost,
  diagnosePgliteHost,
  isPreferredPgliteHost,
  PGLITE_STEP_DOWN_SIGNAL,
  reclaimFromNonPreferredHost,
  startHostHeartbeat,
} from "./pglite-host";
import {
  observePgliteQueryFailures,
  PglitePoolClient,
} from "./pglite-pool-client";
import type { ClaimedPgliteServer } from "./pglite-server";
import {
  APP_POOL_KEY,
  createStandardPool,
  GUEST_LEAD_POOL_KEY,
  GUEST_LEAD_POOL_MAX,
  isTransientConnectError,
  LONG_RUNNING_POOL_CHECKOUT_TIMEOUT_MS,
  LONG_RUNNING_POOL_MAX,
  observePgPoolCheckouts,
  PG_APP_NAME_ENV,
  processSharedPool,
  ResilientPool,
  resolveConnectRetryOptions,
  resolvePgApplicationName,
  sanitizePgApplicationName,
  setProcessSharedPool,
} from "./pool";

/**
 * Shared database connection primitives.
 *
 * ## Multi-process PGlite (TCP loopback proxy)
 *
 * PGlite's WASM Postgres engine can only be opened by ONE OS process at a
 * time — that is a hard PGlite constraint, not a design choice here. To let
 * N processes all read/write the same PGlite database concurrently anyway,
 * exactly one process hosts the WASM engine behind a Postgres wire-protocol
 * proxy on a TCP loopback port derived deterministically from the resolved
 * data-dir path (not a Unix domain socket — node-postgres only recognises a
 * `host` as a Unix socket directory when it starts with "/", which never
 * matches a Windows drive-letter path); every process, including the host
 * itself, talks to the DB through a normal `pg.Pool` against that port.
 *
 * Ownership is decided by racing to bind the port, not by a lock file:
 * binding a TCP port is atomically exclusive at the OS level (exactly one
 * process can ever win), and self-heals the instant the owner process exits
 * — the kernel frees the port immediately, so there is no stale state to
 * clean up and no PID bookkeeping. Any process, at any time, past or future,
 * that fails to bind the port becomes a pool client. A refused connection
 * triggers a fresh ownership election before retrying the connection.
 *
 *   - `pgliteClient` is non-null ONLY in the process that won the bind.
 *   - `pool` is always a `pg.Pool` in PGlite mode (loopback pool), in every
 *     process — including the owner, so query behaviour stays uniform.
 *   - `isPglite` stays true so feature-flag compat helpers still work.
 */

const DATABASE_URL = resolveEffectiveDatabaseUrl(
  process.env["DATABASE_URL"] ?? databaseEnv.DATABASE_URL,
);

export const isPglite = DATABASE_URL.startsWith("file:");

const pgliteLogger = createLogger(
  false,
  defaultLocale,
  undefined,
  serverFileLog,
);

// ─── Path helpers ─────────────────────────────────────────────────────────────

/**
 * Convert a DATABASE_URL (`file:./rel`, `file:///abs`, or a malformed
 * `file://./rel` / `file://C:\abs`) to an OS path. Only well-formed absolute
 * file URLs go through fileURLToPath, which throws on anything else.
 */
function pgliteUrlToOsPath(url: string): string {
  if (url.startsWith("file:///") || url.startsWith("file://localhost/")) {
    return fileURLToPath(url);
  }
  return url.replace(/^file:(\/\/)?/, "");
}

function resolvePgliteUrl(url: string): string {
  return pathToFileURL(resolvePath(pgliteUrlToOsPath(url))).href;
}

/**
 * Return the state DIRECTORY for PGlite. Created alongside the data dir;
 * currently unused for ownership (that's TCP-port-bind based, see above)
 * but kept for the port-hash namespace and heal/reset bookkeeping.
 */
function getPgliteSocketDir(dbUrl: string): string {
  return `${resolvePath(pgliteUrlToOsPath(dbUrl))}.pg`;
}

/**
 * Deterministic TCP loopback port for the wire-protocol proxy, derived from
 * the resolved data-dir path so every process pointed at the same
 * DATABASE_URL agrees on it without a discovery round-trip.
 */
function getPglitePort(dbUrl: string): number {
  const path = getPgliteSocketDir(dbUrl);
  let hash = 0;
  for (let i = 0; i < path.length; i++) {
    hash = (Math.imul(hash, 31) + path.charCodeAt(i)) | 0;
  }
  return 40000 + (Math.abs(hash) % 10000);
}

/** Is this a PGlite WASM-heap corruption abort, as opposed to some other failure? */
function isPgliteCorruptionError(error: Error): boolean {
  return error.message.includes("Aborted");
}

/**
 * Pin the session to UTC. Columns are `timestamp` (no tz): Drizzle writes Dates
 * as UTC wall-clock, so a local-zone `DEFAULT now()` would stamp rows (e.g.
 * user messages) with local wall-clock — hours ahead of their UTC replies.
 */
/**
 * Load the PGlite engine on first use. Importing the module costs ~180 MB RSS
 * (WASM Postgres), which every process on a real Postgres URL (servers, CLI,
 * the low-memory pod) would otherwise pay without ever opening it.
 */
async function newPglite(dbPath: string): Promise<PGlite> {
  const { PGlite: PGliteEngine } = await import("@electric-sql/pglite");
  return new PGliteEngine(dbPath);
}

async function pinPgliteUtc(client: PGlite): Promise<PGlite> {
  await client.waitReady;
  await client.exec("SET TIME ZONE 'UTC'");
  return client;
}

/**
 * Open a PGlite instance. An "Aborted()" on open goes through
 * `reopenPgliteAfterAbort` (fresh engine on the same files first, move-aside
 * only as the last step), so a dev/CLI data directory is never deleted.
 */
async function openPgliteWithSelfHeal(dbPath: string): Promise<PGlite> {
  try {
    return await pinPgliteUtc(await newPglite(dbPath));
  } catch (error) {
    if (!isPgliteCorruptionError(parseError(error))) {
      // eslint-disable-next-line restricted/restricted-syntax -- not a recoverable corruption case, propagate
      throw error;
    }
    return await reopenPgliteAfterAbort(dbPath, parseError(error));
  }
}

function removeStalePgliteLock(resolvedUrl: string): void {
  try {
    const dbPath = fileURLToPath(resolvedUrl);
    const lockPath = join(dbPath, "postmaster.pid");
    if (existsSync(lockPath)) {
      unlinkSync(lockPath);
    }
  } catch {
    // Non-fatal.
  }
}

// ─── Pool factory ─────────────────────────────────────────────────────────────

/** The app's request pool (real Postgres). */
export function createPool(): Pool {
  return createStandardPool({
    connectionString: DATABASE_URL,
    max: databaseEnv.DATABASE_POOL_MAX,
    statementTimeoutMs: databaseEnv.DATABASE_STATEMENT_TIMEOUT_MS,
    applicationName: resolvePgApplicationName("vibe-app"),
  });
}

/**
 * Separate pool for work that legitimately runs statements past the normal
 * statement timeout (admin SQL, embedding backfills, bulk maintenance).
 * Same keepalive / dead-client handling, longer statement timeout.
 * Real Postgres only: PGlite callers use the main pool.
 */
export function createLongRunningPool(): Pool {
  return createStandardPool({
    connectionString: DATABASE_URL,
    max: LONG_RUNNING_POOL_MAX,
    statementTimeoutMs: databaseEnv.DATABASE_LONG_STATEMENT_TIMEOUT_MS,
    connectionTimeoutMs: LONG_RUNNING_POOL_CHECKOUT_TIMEOUT_MS,
    applicationName: resolvePgApplicationName("vibe-app", undefined, "-long"),
  });
}

/** Small pool for the middleware's bounded guest-lead lookups (real Postgres). */
export function createGuestLeadPool(): Pool {
  return createStandardPool({
    connectionString: DATABASE_URL,
    max: GUEST_LEAD_POOL_MAX,
    statementTimeoutMs: databaseEnv.DATABASE_STATEMENT_TIMEOUT_MS,
    applicationName: resolvePgApplicationName("vibe-app", undefined, "-guest"),
  });
}

function resolvePgliteProxyApplicationName(
  poolName: "app" | "guest-lead",
): string {
  const envName =
    process.env[PG_APP_NAME_ENV]?.trim() || process.env["PGAPPNAME"]?.trim();
  const base = envName ? `vibe-pglite-proxy:${envName}` : "vibe-pglite-proxy";
  return sanitizePgApplicationName(
    poolName === "guest-lead" ? `${base}:guest` : base,
  );
}

function pgliteConnectionErrorDetails(error: Error): LoggerMetadata {
  // pg-pool attaches the client to idle errors. Keep that client and its
  // connection settings out of the archive.
  return {
    name: error.name,
    message: error.message,
    stack: error.stack,
    code:
      "code" in error && typeof error.code === "string"
        ? error.code
        : undefined,
  };
}

async function recoverPgliteAfterIdleError(
  port: number,
  resolvedUrl: string,
  poolName: "app" | "guest-lead",
  socketPool: Pool,
): Promise<void> {
  try {
    await ensurePgliteOwner(port, resolvedUrl, "idle-recovery");
    // The old owner can drop idle clients before it releases the listening
    // port. Recheck once after it has had time to finish closing.
    if (!globalThis.__vibe_pglite_client__ && !socketPool.ending) {
      await delay(250);
      if (!socketPool.ending) {
        await ensurePgliteOwner(port, resolvedUrl, "idle-recovery");
      }
    }
  } catch (error) {
    pgliteLogger.error(
      "[pglite] Loopback recovery after idle connection failure failed",
      pgliteConnectionErrorDetails(parseError(error)),
      { port, poolName, processId: process.pid },
    );
  }
}

function createSocketPool(
  port: number,
  resolvedUrl: string,
  poolName: "app" | "guest-lead" = "app",
): Pool {
  // Database connection errors must reach the dev archive without trying to
  // persist them through the connection that just failed.
  const socketPool = new ResilientPool(
    {
      Client: PglitePoolClient,
      host: "127.0.0.1",
      port,
      database: "postgres",
      user: "postgres",
      password: "postgres",
      application_name: resolvePgliteProxyApplicationName(poolName),
      max: poolName === "guest-lead" ? 2 : 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 30_000,
    },
    resolveConnectRetryOptions({
      retries: 2,
      onRetry: (error, attempt, delayMs) => {
        pgliteLogger.error(
          "[pglite] Connection checkout failed. Retrying.",
          pgliteConnectionErrorDetails(error),
          {
            port,
            poolName,
            processId: process.pid,
            ownsListener: !!globalThis.__vibe_pglite_client__,
            attempt: attempt + 1,
            delayMs,
            // A blocked host accepts no connection; its heartbeat says so.
            ...describePgliteHost(
              diagnosePgliteHost(getPgliteSocketDir(resolvedUrl), port),
            ),
          },
        );
      },
      // A previous owner can accept TCP and exit before completing the pg
      // handshake. Re-elect on that path too, before spending another attempt.
      recover: () =>
        ensurePgliteOwner(port, resolvedUrl, "connection-recovery"),
    }),
  );
  socketPool.on("error", (error, client) => {
    pgliteLogger.error(
      "[pglite] Idle connection failed and was discarded",
      pgliteConnectionErrorDetails(error),
      {
        port,
        poolName,
        processId: process.pid,
        ownsListener: !!globalThis.__vibe_pglite_client__,
        listenerProcessId:
          client instanceof PglitePoolClient
            ? client.loopbackOwnerPid
            : undefined,
      },
    );
    // Let the long-lived dev host start opening the engine during a handoff,
    // before a guest request has to spend its lookup deadline on recovery.
    if (
      processManagesShutdown() &&
      !socketPool.ending &&
      !globalThis.__vibe_pglite_client__ &&
      !globalThis.__vibePgliteOwnership &&
      isTransientConnectError(error)
    ) {
      void recoverPgliteAfterIdleError(port, resolvedUrl, poolName, socketPool);
    }
  });
  observePgliteQueryFailures(socketPool, port);
  observePgPoolCheckouts(socketPool);
  return socketPool;
}

// ─── Module singletons ────────────────────────────────────────────────────────

declare global {
  var __vibe_pglite_client__: PGlite | undefined;
  var __vibePgliteOwnership: Promise<void> | undefined;
  /** Stops this host's heartbeat; set only while this process hosts. */
  var __vibePgliteStopHeartbeat: (() => void) | undefined;
  /** When this process last handed the engine off (ms). */
  var __vibePgliteSteppedDownAt: number | undefined;
  var __vibePgliteStepDownRegistered: boolean | undefined;
}

/**
 * After a step-down, give the process that asked for the engine this long to
 * bind the port before this process competes for it again.
 */
const HAND_OFF_GRACE_MS = 10_000;
/** How long a preferred host waits for a non-preferred host to hand off. */
const HAND_OFF_WAIT_MS = 60_000;

/**
 * Close the hosted engine cleanly and free the port (SIGUSR2, or a preferred
 * host taking over). In-flight batches and open transactions finish first;
 * this process's own pool re-elects on its next query and becomes a client.
 */
export async function stepDownPgliteHost(reason: string): Promise<void> {
  const engine = globalThis.__vibe_pglite_client__;
  if (!engine) {
    return;
  }
  globalThis.__vibePgliteSteppedDownAt = Date.now();
  const { stopServingPglite } = await import("./pglite-server");
  const startedAt = Date.now();
  await stopServingPglite(async () => {
    try {
      await engine.exec("CHECKPOINT");
    } finally {
      await engine.close();
    }
  });
  globalThis.__vibe_pglite_client__ = undefined;
  pgliteClient = null;
  globalThis.__vibePgliteStopHeartbeat?.();
  globalThis.__vibePgliteStopHeartbeat = undefined;
  pgliteLogger.info("[pglite] Host stepped down and closed the database", {
    reason,
    processId: process.pid,
    elapsedMs: Date.now() - startedAt,
  });
}

function registerStepDownSignal(): void {
  if (globalThis.__vibePgliteStepDownRegistered) {
    return;
  }
  globalThis.__vibePgliteStepDownRegistered = true;
  process.on(PGLITE_STEP_DOWN_SIGNAL, () => {
    void stepDownPgliteHost(PGLITE_STEP_DOWN_SIGNAL).catch((error) => {
      pgliteLogger.error("[pglite] Host step-down failed", parseError(error), {
        processId: process.pid,
      });
    });
  });
}

/** Right after a hand-off, wait for the new host instead of re-claiming. */
async function waitForHandOffTarget(port: number): Promise<void> {
  const steppedDownAt = globalThis.__vibePgliteSteppedDownAt;
  if (steppedDownAt === undefined) {
    return;
  }
  const { isSomethingListening } = await import("./pglite-server");
  while (Date.now() - steppedDownAt < HAND_OFF_GRACE_MS) {
    // eslint-disable-next-line no-await-in-loop -- polling one port
    if (await isSomethingListening(port)) {
      return;
    }
    // eslint-disable-next-line no-await-in-loop -- polling one port
    await delay(100);
  }
}

/**
 * A preferred host (dev server) lost the election: ask a non-preferred host
 * to hand off, or stop it when its loop is blocked, then claim the port.
 */
async function claimFromNonPreferredHost(
  port: number,
  stateDir: string,
): Promise<ClaimedPgliteServer | null> {
  const result = await reclaimFromNonPreferredHost(stateDir, port);
  if (result.action === "none") {
    return null;
  }
  if (result.action === "stopped-stalled-host") {
    pgliteLogger.error(
      "[pglite] Stopped a database host whose event loop was blocked",
      {
        port,
        processId: process.pid,
        hostPid: result.pid,
        heartbeatAgeMs: result.staleMs,
      },
    );
  } else {
    pgliteLogger.info("[pglite] Asked a non-preferred host to hand off", {
      port,
      processId: process.pid,
      hostPid: result.pid,
    });
  }
  const { tryClaimPgliteOwnership } = await import("./pglite-server");
  const deadline = Date.now() + HAND_OFF_WAIT_MS;
  while (Date.now() < deadline) {
    // eslint-disable-next-line no-await-in-loop -- sequential claim of one port
    const claimed = await tryClaimPgliteOwnership(port);
    if (claimed) {
      return claimed;
    }
    // eslint-disable-next-line no-await-in-loop -- deliberate backoff
    await delay(200);
  }
  pgliteLogger.error(
    "[pglite] Database host did not hand off; staying a client",
    {
      port,
      processId: process.pid,
      ...describePgliteHost(diagnosePgliteHost(stateDir, port)),
    },
  );
  return null;
}

/** How often the dev-server host refreshes planner statistics. */
const PGLITE_ANALYZE_INTERVAL_MS = 6 * 60 * 60 * 1000;

declare global {
  var __vibePgliteAnalyzeTimer: ReturnType<typeof setInterval> | undefined;
}

/**
 * PGlite runs no autovacuum, so tables are never analyzed and the planner
 * works from defaults: on Atlas (55k leads, 35k visits, reltuples -1) the
 * acquisition report's per-lead first-visit lookup scanned the visited_at
 * index once per lead and leads/stats ran for minutes, blocking the host's
 * event loop and every client (2026-12-11; ANALYZE: 90 s+ -> 4 s, itself
 * under 3 s). The long-lived dev-server host analyzes after it opens the
 * engine and every few hours; short-lived CLI hosts skip it.
 */
function schedulePgliteAnalyze(engine: PGlite): void {
  const analyze = async (): Promise<void> => {
    if (globalThis.__vibe_pglite_client__ !== engine) {
      return;
    }
    const startedAt = Date.now();
    try {
      const { serialisePglite } = await import("./pglite-server");
      await serialisePglite(() => engine.exec("ANALYZE"));
      pgliteLogger.debug("[pglite] Planner statistics refreshed", {
        elapsedMs: Date.now() - startedAt,
      });
    } catch (error) {
      pgliteLogger.error(
        "[pglite] ANALYZE failed; queries plan without statistics",
        parseError(error),
        { processId: process.pid },
      );
    }
  };
  void analyze();
  clearInterval(globalThis.__vibePgliteAnalyzeTimer);
  globalThis.__vibePgliteAnalyzeTimer = setInterval(
    () => void analyze(),
    PGLITE_ANALYZE_INTERVAL_MS,
  );
  allowProcessExit(globalThis.__vibePgliteAnalyzeTimer);
}

async function ensurePgliteOwner(
  port: number,
  resolvedUrl: string,
  reason:
    | "startup"
    | "connection-recovery"
    | "idle-recovery"
    | "operation-recovery",
): Promise<void> {
  if (!globalThis.__vibe_pglite_client__) {
    globalThis.__vibePgliteOwnership ??= (async (): Promise<void> => {
      const { tryClaimPgliteOwnership, servePgliteOn } =
        await import("./pglite-server");
      const stateDir = getPgliteSocketDir(resolvedUrl);
      const preferred = isPreferredPgliteHost();
      // After a step-down (hand-off or `stop-dev`), never re-open at once.
      await waitForHandOffTarget(port);
      let tookOver = false;
      let claimed = await tryClaimPgliteOwnership(port);
      if (!claimed && preferred) {
        claimed = await claimFromNonPreferredHost(port, stateDir);
        tookOver = claimed !== null;
      }
      if (!claimed) {
        return;
      }
      let fresh: PGlite | undefined;
      try {
        removeStalePgliteLock(resolvedUrl);
        const dbPath = fileURLToPath(resolvedUrl);
        if (reason === "startup" && !tookOver) {
          fresh = await openPgliteWithSelfHeal(dbPath);
        } else {
          // Also after a takeover: the previous host may have been stopped
          // mid-statement, which Postgres recovers from its WAL; never wipe.
          // A dropped connection alone is never a reason to discard data.
          fresh = await newPglite(dbPath);
          await pinPgliteUtc(fresh);
        }
        servePgliteOn(claimed, fresh);
        globalThis.__vibe_pglite_client__ = fresh;
        globalThis.__vibePgliteSteppedDownAt = undefined;
        globalThis.__vibePgliteStopHeartbeat?.();
        globalThis.__vibePgliteStopHeartbeat = startHostHeartbeat(
          stateDir,
          port,
          preferred,
        );
        registerStepDownSignal();
        if (preferred) {
          schedulePgliteAnalyze(fresh);
        }
        const ownership = {
          port,
          processId: process.pid,
          reason,
        };
        if (reason === "startup") {
          pgliteLogger.debug("[pglite] Loopback ownership acquired", ownership);
        } else {
          pgliteLogger.info("[pglite] Loopback ownership recovered", ownership);
        }
      } catch (error) {
        try {
          await fresh?.close();
        } catch (closeError) {
          process.stderr.write(
            `[pglite] Failed to close database after initialization error on port ${String(port)}: ${parseError(closeError).message}\n`,
          );
        } finally {
          claimed.release();
        }
        // eslint-disable-next-line restricted/restricted-syntax -- pg connect must reject with the initialization failure
        throw error;
      }
    })().finally(() => {
      globalThis.__vibePgliteOwnership = undefined;
    });
    await globalThis.__vibePgliteOwnership;
  }
  pgliteClient = globalThis.__vibe_pglite_client__ ?? null;
}

/** Replay a read or an explicitly idempotent statement once after transport loss. */
export async function retryPgliteOperation<T>(
  operation: () => PromiseLike<T>,
  onRetry: (error: Error) => void,
): Promise<T> {
  if (!isPglite) {
    return operation();
  }
  try {
    return await operation();
  } catch (error) {
    if (!(error instanceof Error)) {
      return Promise.reject(error);
    }
    const driver = error.cause instanceof Error ? error.cause : error;
    if (!isTransientConnectError(driver)) {
      return Promise.reject(error);
    }

    onRetry(error);
    const resolvedUrl = resolvePgliteUrl(DATABASE_URL);
    await ensurePgliteOwner(
      getPglitePort(resolvedUrl),
      resolvedUrl,
      "operation-recovery",
    );
    return operation();
  }
}

/** Non-null only in the process that owns the PGlite WASM instance. */
export let pgliteClient: PGlite | null = null;

/**
 * Always non-null after module init.
 * Standard mode: pool → DATABASE_URL postgres, ONE per process: the Next.js
 * build inlines this module into several bundle layers (route handlers,
 * middleware, a separate server chunk), each evaluating it once. Before
 * `processSharedPool` every copy opened its own pool, multiplying
 * DATABASE_POOL_MAX per process (prod incident 2026-11-18: S2's app held 92
 * of S1's 100 connections). Also keeps dev HMR from orphaning the old pool.
 * PGlite mode: pool → TCP loopback served by pglite-server.ts.
 */
export let pool: Pool = isPglite
  ? (() => {
      const resolvedUrl = resolvePgliteUrl(DATABASE_URL);
      return processSharedPool(`pglite:${resolvedUrl}`, () =>
        createSocketPool(getPglitePort(resolvedUrl), resolvedUrl),
      );
    })()
  : processSharedPool(APP_POOL_KEY, createPool);

/** Let the dev host hear its peer disconnect between task pulses. */
export function retainPgliteIdleConnection(): void {
  if (isPglite) {
    pool.options.min = 1;
  }
}

/** Unrelated requests can exhaust the app pool before a guest lookup gets a
 * connection (prod 2026-12-09: four slow reads held the request pool, guest
 * lookups failed with 503). Reserve a small pool for the bounded middleware
 * operations: its own Postgres connections, or PGlite loopback clients. */
export function getGuestLeadPool(): Pool | null {
  if (!isPglite) {
    return processSharedPool(GUEST_LEAD_POOL_KEY, createGuestLeadPool);
  }
  const resolvedUrl = resolvePgliteUrl(DATABASE_URL);
  return processSharedPool(`pglite:guest-lead:${resolvedUrl}`, () =>
    createSocketPool(getPglitePort(resolvedUrl), resolvedUrl, "guest-lead"),
  );
}

/**
 * Resolves once PGlite ownership for this process has been decided (owner or
 * client) and, if owner, once the WASM instance has finished loading. The
 * result contains the startup error if opening the database failed.
 * Callers that touch `pgliteClient` synchronously right after import (e.g.
 * running migrations at server startup) MUST await this first — ownership is
 * decided by an async port-bind race, so `pgliteClient` is not guaranteed to
 * be set yet on the same tick the module finishes evaluating.
 * Resolves immediately in non-PGlite mode.
 *
 * A `const` holding a promise whose *resolution* we trigger later (via the
 * stored resolver) rather than an exported `let` we reassign — reassigning
 * an exported binding depends on the bundler correctly propagating ESM live
 * bindings to every importer, which is not something to lean on here.
 */
let resolvePgliteReady: (error?: Error) => void = () => undefined;
export const pgliteReady: Promise<Error | undefined> = isPglite
  ? new Promise<Error | undefined>((resolve) => {
      resolvePgliteReady = resolve;
    })
  : Promise.resolve(undefined);

// ─── PGlite socket-server initialisation ─────────────────────────────────────

if (isPglite) {
  const resolvedUrl = resolvePgliteUrl(DATABASE_URL);
  const socketDir = getPgliteSocketDir(DATABASE_URL);
  const port = getPglitePort(DATABASE_URL);

  // Ensure the state directory exists (heal/reset bookkeeping lives here).
  mkdirSync(socketDir, { recursive: true });

  void ensurePgliteOwner(port, resolvedUrl, "startup")
    .then(() => resolvePgliteReady())
    .catch((error) => {
      const startupError = parseError(error);
      process.stderr.write(
        `[pglite] Database initialization failed on port ${String(port)}: ${startupError.message}\n`,
      );
      resolvePgliteReady(startupError);
    });

  // Keep warm loopback clients when Nitro evaluates this module again.
  // (`pool` is already initialized above with the same processSharedPool key.)
}

// ─── No-op shims ──────────────────────────────────────────────────────────────

/** No-op kept for call-site compatibility. */
export function openPglite(): void {
  // intentional no-op
}

/**
 * Serialise any direct PGlite access (migrations, db-functions, etc.) through
 * the same global FIFO queue used by the socket server.  Prevents concurrent
 * WASM access across connection callbacks (Aborted() crashes).
 * No-op passthrough in non-PGlite mode.
 */
export async function serialisePgliteAccess<T>(
  fn: () => Promise<T>,
): Promise<T> {
  if (!isPglite) {
    return fn();
  }
  const { serialisePglite } = await import("./pglite-server");
  return serialisePglite(fn);
}

// ─── PGlite lifecycle (used by db-setup) ─────────────────────────────────────

export async function reinitPgliteClient(): Promise<void> {
  if (!isPglite) {
    return;
  }
  const resolvedUrl = resolvePgliteUrl(DATABASE_URL);
  const port = getPglitePort(DATABASE_URL);

  const fresh = await openPgliteWithSelfHeal(fileURLToPath(resolvedUrl));
  pgliteClient = fresh;
  globalThis.__vibe_pglite_client__ = fresh;

  const { startPgliteServer } = await import("./pglite-server");
  startPgliteServer(fresh, { port });

  for (const cb of pgliteRebuildCallbacks) {
    cb(fresh);
  }
}

export async function reopenPgliteAfterMigrations(): Promise<void> {
  if (!isPglite || !pgliteClient) {
    return;
  }
  // In socket-proxy mode: all DB access goes through the loopback pool —
  // there is no need to close+reopen the WASM instance. Doing so would allocate
  // a second heap in the same process and hang. Just checkpoint so the
  // post-migration state is durable, then let the socket pool continue.
  // Serialised through the same FIFO queue the wire-protocol server uses —
  // an unserialised direct call here can race concurrent socket traffic
  // (e.g. seeding running over the pool) and deadlock PGlite's
  // single-threaded engine instead of erroring.
  try {
    await serialisePgliteAccess(() => pgliteClient!.exec("CHECKPOINT"));
  } catch {
    try {
      await serialisePgliteAccess(() => pgliteClient!.syncToFs());
    } catch {
      /* best effort */
    }
  }
  for (const cb of pgliteRebuildCallbacks) {
    cb(pgliteClient);
  }
}

export function getLivePgliteClient(): PGlite | null {
  if (!isPglite) {
    return null;
  }
  return globalThis.__vibe_pglite_client__ ?? pgliteClient;
}

// ─── Rebuild callbacks ────────────────────────────────────────────────────────

const pgliteRebuildCallbacks = new Set<(client: PGlite) => void>();

export function onPgliteReopen(callback: (client: PGlite) => void): () => void {
  pgliteRebuildCallbacks.add(callback);
  return () => pgliteRebuildCallbacks.delete(callback);
}

const poolRebuildCallbacks = new Set<() => void>();

export function onPoolRebuild(callback: () => void): () => void {
  poolRebuildCallbacks.add(callback);
  return () => poolRebuildCallbacks.delete(callback);
}

export function recreatePool(): Pool {
  if (isPglite) {
    return pool;
  }
  pool = createPool();
  setProcessSharedPool(APP_POOL_KEY, pool);
  for (const cb of poolRebuildCallbacks) {
    cb();
  }
  return pool;
}

// ─── PGlite heal ─────────────────────────────────────────────────────────────

/**
 * Recover from a WASM "Aborted()" without losing data. The abort is usually a
 * broken in-memory heap, not broken files: a fresh engine on the untouched data
 * directory replays the WAL and opens fine. Only when that second open aborts
 * too is the directory moved aside (never deleted) to `<dir>.aborted-<stamp>`,
 * so the dev DB starts empty and the old files stay restorable by hand.
 */
async function reopenPgliteAfterAbort(
  dbPath: string,
  abortError: Error,
): Promise<PGlite> {
  pgliteLogger.error(
    "PGlite aborted; reopening the same data directory in a fresh engine",
    { dbPath, message: abortError.message },
  );
  try {
    return await pinPgliteUtc(await newPglite(dbPath));
  } catch (retryError) {
    const parsedRetry = parseError(retryError);
    if (!isPgliteCorruptionError(parsedRetry)) {
      // eslint-disable-next-line restricted/restricted-syntax -- not a recoverable corruption case, propagate
      throw retryError;
    }
    const asidePath = movePgliteDataDirAside(dbPath);
    pgliteLogger.error(
      "PGlite data directory aborts on open twice; moved it aside and starting an empty database. Restore: stop every vibe process, then move the aside directory back over the data directory",
      { dbPath, asidePath, message: parsedRetry.message },
    );
    return await pinPgliteUtc(await newPglite(dbPath));
  }
}

function movePgliteDataDirAside(dbPath: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const asidePath = `${dbPath}.aborted-${stamp}`;
  renameSync(dbPath, asidePath);
  mkdirSync(dbPath, { recursive: true });
  return asidePath;
}

export async function healPgliteIfCorrupted(): Promise<void> {
  if (!isPglite || !pgliteClient) {
    return;
  }
  try {
    // Direct WASM access MUST go through the same FIFO queue the wire-protocol
    // server uses (see pglite-server.ts) — an unserialised call here can race
    // a concurrent query arriving over the socket and deadlock PGlite's
    // single-threaded engine instead of erroring, hanging every query on the
    // pool until connectionTimeoutMillis.
    await serialisePgliteAccess(() => pgliteClient!.query("SELECT 1"));
  } catch (probeError) {
    if (!isPgliteCorruptionError(parseError(probeError))) {
      // eslint-disable-next-line restricted/restricted-syntax -- non-corruption errors propagate normally
      throw probeError;
    }
    const resolvedUrl = resolvePgliteUrl(DATABASE_URL);
    const port = getPglitePort(DATABASE_URL);
    const dbPath = fileURLToPath(resolvedUrl);
    const fresh = await reopenPgliteAfterAbort(dbPath, parseError(probeError));
    pgliteClient = fresh;
    globalThis.__vibe_pglite_client__ = fresh;
    const { startPgliteServer } = await import("./pglite-server");
    startPgliteServer(fresh, { port });
    for (const cb of pgliteRebuildCallbacks) {
      cb(fresh);
    }
  }
}

// ─── Type bridge (used by pglite-server.ts) ──────────────────────────────────

// PGlite is API-compatible with NodePgDatabase at runtime.
// eslint-disable-next-line restricted/no-unknown -- drizzle's schema generic is bound to Record<string, unknown>; this must match its constraint exactly.
export function pgliteAsNodePg<TSchema extends Record<string, unknown>>(
  client: PgliteDatabase<TSchema>,
): NodePgDatabase<TSchema> {
  // @ts-expect-error — PgliteDatabase and NodePgDatabase share identical pg-core APIs
  // at runtime; only their HKT type params differ. Cast is safe for this use.
  return client;
}

// ─── INSERT…RETURNING fix ─────────────────────────────────────────────────────
// Kept for use in pglite-server.ts. Not used directly from index.ts any more.

const pgliteQueryFixCache = new WeakMap<PGlite, PGlite>();

function countInsertRows(sql: string): number {
  const valuesIdx = sql.search(/\bvalues\s*\(/i);
  if (valuesIdx === -1) {
    return 1;
  }
  const valuesPart = sql.slice(valuesIdx);
  let depth = 0;
  let count = 0;
  for (const ch of valuesPart) {
    if (ch === "(") {
      depth++;
      if (depth === 1) {
        count++;
      }
    } else if (ch === ")") {
      depth--;
    }
  }
  return Math.max(count, 1);
}

export function wrapPgliteQueryFix(raw: PGlite): PGlite {
  const cached = pgliteQueryFixCache.get(raw);
  if (cached) {
    return cached;
  }
  type PgliteRow = Record<string, string | number | boolean | null>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PGlite query options type uses any internally
  // oxlint-disable-next-line no-explicit-any
  type QueryOptions = Record<string, any>;
  const wrapped = new Proxy(raw, {
    // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Proxy get trap return type is too complex to express statically
    get(target, prop) {
      if (prop !== "query") {
        const isKey = (k: string | symbol): k is keyof PGlite => k in target;
        if (!isKey(prop)) {
          return undefined;
        }
        return typeof target[prop] === "function"
          ? target[prop].bind(target)
          : target[prop];
      }
      const queryFn = async (
        sql: string,
        params?: (string | number | boolean | null)[],
        options?: QueryOptions,
      ): ReturnType<PGlite["query"]> => {
        const isArrayMode = options?.["rowMode"] === "array";
        if (/^\s*insert\s+into\s/i.test(sql) && /\sreturning\s/i.test(sql)) {
          const tableMatch = /^\s*insert\s+into\s+"?([^"\s(]+)"?/i.exec(sql);
          const tableName = tableMatch?.[1];
          const sqlWithoutReturning = sql.replace(
            /\s+returning\s+[\s\S]+$/i,
            "",
          );
          const inserted = await target.query(sqlWithoutReturning, params, {
            rowMode: "object",
          });
          if (tableName) {
            // ON CONFLICT DO NOTHING writes fewer rows than the VALUES list.
            const rowCount = Math.min(
              countInsertRows(sql),
              inserted.affectedRows ?? Number.MAX_SAFE_INTEGER,
            );
            if (rowCount === 0) {
              return { rows: [], fields: [] };
            }
            const selectSql = `SELECT * FROM "${tableName}" ORDER BY ctid DESC LIMIT ${rowCount}`;
            const selectResult = await target.query<PgliteRow>(selectSql, [], {
              rowMode: "object",
            });
            const orderedRows = selectResult.rows.toReversed();
            if (isArrayMode) {
              return {
                ...selectResult,
                rows: orderedRows.map((row) => Object.values(row)),
              };
            }
            return { ...selectResult, rows: orderedRows };
          }
          return { rows: [], fields: [] };
        }
        if (!isArrayMode) {
          return target.query(sql, params, options);
        }
        const objectResult = await target.query<PgliteRow>(sql, params, {
          ...options,
          rowMode: "object",
        });
        return {
          ...objectResult,
          rows: objectResult.rows.map((row) => Object.values(row)),
        };
      };
      return queryFn;
    },
  });
  pgliteQueryFixCache.set(raw, wrapped);
  return wrapped;
}

/**
 * Node/Bun timers are objects with unref(). Taken as a parameter so the union
 * survives (a typed const narrows to whichever setInterval overload the active
 * lib picked).
 */
function allowProcessExit(handle: number | { unref?: () => void }): void {
  if (typeof handle === "object") {
    handle.unref?.();
  }
}
