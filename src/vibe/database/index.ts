import "server-only";

import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Pool } from "pg";

import { parseError } from "../core/utils/parse-error";
import type { EndpointLogger } from "../logger/types";
import {
  createLongRunningPool,
  isPglite,
  onPgliteReopen,
  pool,
  recreatePool,
} from "./client";
import { pgDiagnosticQueryLogger } from "./pg-result-diagnostics";
import {
  describePgPoolCheckouts,
  GUEST_LEAD_POOL_KEY,
  LONG_RUNNING_POOL_KEY,
  processSharedPool,
  takeProcessSharedPool,
} from "./pool";
import { runOnPgPoolLane } from "./query-context";

export {
  getLivePgliteClient,
  isPglite,
  pgliteClient,
  retryPgliteOperation,
  serialisePgliteAccess,
} from "./client";
export { jsonbBool, supportsAdvancedSql } from "./compat";

/**
 * Default database client — registered with NO schema.
 *
 * In both standard (pg) and PGlite modes, `pool` is a pg.Pool:
 *  - Standard: pool → DATABASE_URL postgres
 *  - PGlite: pool → Unix socket served by pglite-server.ts
 *
 * This means `db` is always just drizzle(pool) — no Proxy needed.
 */

/**
 * PGlite shim that satisfies the Pool interface used by ping/health.
 */
interface RawPoolShim {
  query(sql: string): Promise<void>;
  totalCount: number;
  idleCount: number;
  waitingCount: number;
  ending: boolean;
  ended: boolean;
  end(): Promise<void>;
}

// pool is non-null at this point: isPglite initialises pool in client.ts,
// standard mode initialises pool in client.ts.
export let db: NodePgDatabase = drizzle(pool, {
  logger: pgDiagnosticQueryLogger,
});

export let rawPool: RawPoolShim = pool;

export function describeAppPoolCheckouts(): ReturnType<
  typeof describePgPoolCheckouts
> {
  return describePgPoolCheckouts(pool);
}

// In PGlite mode, after reopenPgliteAfterMigrations() the server restarts on
// the new instance. The socket pool continues to work unchanged — no rebuild needed.
// We still register a no-op so that relational.ts and other listeners remain in
// the callback set.
if (isPglite) {
  onPgliteReopen(() => {
    // Intentional no-op — socket pool connects to the restarted server automatically.
  });
}

// ─── Long-running pool ───────────────────────────────────────────────────────

let longRunningPool: Pool | null = null;
let longRunningDb: NodePgDatabase | null = null;

/**
 * Drizzle client for work whose single statements may legitimately run past
 * the normal statement timeout (DATABASE_STATEMENT_TIMEOUT_MS): admin SQL,
 * embedding backfills, bulk maintenance. Backed by a separate small pool with
 * DATABASE_LONG_STATEMENT_TIMEOUT_MS, so a long job never starves the request
 * pool. Created lazily on first use. PGlite: the normal `db` (no timeouts).
 */
export function getLongRunningDb(): NodePgDatabase {
  if (isPglite) {
    return db;
  }
  if (!longRunningDb) {
    longRunningDb = drizzle(getLongRunningPool(), {
      logger: pgDiagnosticQueryLogger,
    });
  }
  return longRunningDb;
}

function getLongRunningPool(): Pool {
  if (!longRunningPool || longRunningPool.ending || longRunningPool.ended) {
    longRunningPool = processSharedPool(
      LONG_RUNNING_POOL_KEY,
      createLongRunningPool,
    );
    longRunningDb = null;
  }
  return longRunningPool;
}

/**
 * Run a heavy read (admin dashboards, reports, analytics) on the long-running
 * pool: every request-pool checkout inside `fn`, including the ones made by
 * repositories that import `db`, is served by the long-running pool instead.
 * A slow admin load then queues on its own small pool and never holds the
 * connections user requests need (prod 2026-12-08: business overview loads
 * made anonymous lead creation and a chat send fail). PGlite: runs `fn` as is.
 */
export function runOnLongRunningPool<T>(fn: () => Promise<T>): Promise<T> {
  if (isPglite || !pool) {
    return fn();
  }
  // Await inside the lane: a Drizzle query is a lazy thenable that would
  // otherwise start (and check out) after the lane context is gone.
  return runOnPgPoolLane(
    { from: pool, to: getLongRunningPool() },
    async () => await fn(),
  );
}

async function closeSharedPool(
  key: string,
  own: Pool | null,
  label: string,
  logger: EndpointLogger,
): Promise<void> {
  // Another bundled copy of this module may have created the shared pool.
  const shared = takeProcessSharedPool(key);
  const p = own ?? shared;
  if (!p || p.ending || p.ended) {
    return;
  }
  try {
    await p.end();
  } catch (error) {
    logger.error(`${label} database pool close failed`, parseError(error));
  }
}

async function closeLongRunningPool(logger: EndpointLogger): Promise<void> {
  const own = longRunningPool;
  longRunningPool = null;
  longRunningDb = null;
  await closeSharedPool(LONG_RUNNING_POOL_KEY, own, "Long-running", logger);
}

let databaseClosed = false;
let databaseClosing = false;

/**
 * True once closeDatabase() started. Long background loops (embedding
 * backfill) stop at their next step instead of querying a pool that is
 * about to end.
 */
export function isDatabaseClosing(): boolean {
  return databaseClosing || databaseClosed;
}

/**
 * Fire-and-forget DB work (e.g. the balance broadcast after a credit charge)
 * that must finish before the pool closes. A short-lived process (CLI, MCP
 * call) otherwise ends the pool under it: "Cannot use a pool after calling
 * end on the pool".
 */
const pendingDbWork = new Set<Promise<void>>();
const PENDING_DB_WORK_DRAIN_MS = 3000;

export function trackPendingDbWork(work: Promise<void>): void {
  pendingDbWork.add(work);
  void (async (): Promise<void> => {
    await Promise.allSettled([work]);
    pendingDbWork.delete(work);
  })();
}

export async function closeDatabase(logger: EndpointLogger): Promise<void> {
  if (databaseClosed) {
    return;
  }
  databaseClosing = true;
  if (pendingDbWork.size > 0) {
    await Promise.race([
      Promise.allSettled(pendingDbWork),
      new Promise<void>((resolve) => {
        setTimeout(resolve, PENDING_DB_WORK_DRAIN_MS);
      }),
    ]);
  }
  await closeLongRunningPool(logger);
  if (!isPglite) {
    // PGlite's guest-lead loopback pool follows the host lifecycle instead.
    await closeSharedPool(GUEST_LEAD_POOL_KEY, null, "Guest lead", logger);
  }
  if (rawPool.ending || rawPool.ended) {
    databaseClosed = true;
    return;
  }
  try {
    databaseClosed = true;
    await rawPool.end();
  } catch (error) {
    logger.error("Database pool close failed", parseError(error));
  }
}

export function reopenDatabase(): void {
  if (isPglite) {
    return;
  }
  const newPool = recreatePool();
  db = drizzle(newPool, { logger: pgDiagnosticQueryLogger });
  rawPool = newPool;
  databaseClosed = false;
  databaseClosing = false;
}
