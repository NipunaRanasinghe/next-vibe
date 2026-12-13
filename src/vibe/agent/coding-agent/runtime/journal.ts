import { closeSync, mkdirSync, openSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type * as NodeSqlite from "node:sqlite";

import type * as BunSqlite from "bun:sqlite";
import { z } from "zod";

import {
  type AgentEvent,
  agentEventRowsSchema,
  AgentEventType,
  type AgentProgress,
  FOLLOW_PAGE_SIZE,
} from "../follow/schema";
import type { CodingAgentProviderValue, RunStatus } from "../types";

type JournalDatabase = BunSqlite.Database | NodeSqlite.DatabaseSync;
type Parameter = string | number | null;

const loadBuiltin = createRequire(join(process.cwd(), "package.json"));

const bunSqliteModuleSchema = z.object({
  Database: z.custom<typeof BunSqlite.Database>(
    (value): value is typeof BunSqlite.Database => typeof value === "function",
  ),
});

const nodeSqliteModuleSchema = z.object({
  DatabaseSync: z.custom<typeof NodeSqlite.DatabaseSync>(
    (value): value is typeof NodeSqlite.DatabaseSync =>
      typeof value === "function",
  ),
});

function database(file: string): JournalDatabase {
  // Bun runs the CLI and TanStack. The Next.js renderer runs on Node.
  if (process.versions.bun) {
    const { Database } = bunSqliteModuleSchema.parse(loadBuiltin("bun:sqlite"));
    return new Database(file, { strict: true });
  }
  const { DatabaseSync } = nodeSqliteModuleSchema.parse(
    loadBuiltin("node:sqlite"),
  );
  return new DatabaseSync(file);
}

function write(db: JournalDatabase, sql: string, values: Parameter[]): void {
  db.prepare(sql).run(...values);
}

function openJournal(dir: string): JournalDatabase {
  // The directory also protects the SQLite WAL and shared-memory sidecar.
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, "events.sqlite");
  closeSync(openSync(file, "a", 0o600));
  const db = database(file);
  let ready = false;
  try {
    db.exec("PRAGMA busy_timeout = 10000");
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA synchronous = FULL");
    db.exec(`
      CREATE TABLE IF NOT EXISTS events (
        cursor INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        provider TEXT NOT NULL,
        turnId TEXT NOT NULL,
        at TEXT NOT NULL,
        type TEXT NOT NULL,
        text TEXT,
        pid INTEGER
      );
      CREATE INDEX IF NOT EXISTS events_name_cursor ON events (name, cursor);
      CREATE UNIQUE INDEX IF NOT EXISTS events_terminal ON events (turnId)
        WHERE type IN ('completed', 'failed', 'interrupted');
      CREATE TABLE IF NOT EXISTS live_turns (
        turnId TEXT PRIMARY KEY, name TEXT NOT NULL, provider TEXT NOT NULL, pid INTEGER NOT NULL
      );
      CREATE TRIGGER IF NOT EXISTS live_turn_start AFTER INSERT ON events
        WHEN new.type = 'start'
        BEGIN
          INSERT INTO live_turns (turnId, name, provider, pid)
          VALUES (new.turnId, new.name, new.provider, new.pid);
        END;
      CREATE TRIGGER IF NOT EXISTS live_turn_finish AFTER INSERT ON events
        WHEN new.type IN ('completed', 'failed', 'interrupted')
        BEGIN
          DELETE FROM live_turns WHERE turnId = new.turnId;
        END;
      CREATE TABLE IF NOT EXISTS claude_queue (
        id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, message TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS claude_queue_name ON claude_queue (name, id);
      CREATE TABLE IF NOT EXISTS quota_snapshots (
        key TEXT PRIMARY KEY, capturedAt REAL NOT NULL, data TEXT NOT NULL
      );
    `);
    ready = true;
    return db;
  } finally {
    if (!ready) {
      db.close();
    }
  }
}

function record(
  db: JournalDatabase,
  name: string,
  provider: CodingAgentProviderValue,
  turnId: string,
  type: AgentEvent["type"],
  text: string | null,
  pid: number | null = null,
): void {
  write(
    db,
    "INSERT OR IGNORE INTO events (name, provider, turnId, at, type, text, pid) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [name, provider, turnId, new Date().toISOString(), type, text, pid],
  );
}

export function startJournalTurn(
  dir: string,
  name: string,
  provider: CodingAgentProviderValue,
): { progress: AgentProgress; finish(status: RunStatus): void; close(): void } {
  const db = openJournal(dir);
  const turnId = crypto.randomUUID();
  let started = false;
  try {
    record(db, name, provider, turnId, AgentEventType.START, null, process.pid);
    started = true;
  } finally {
    if (!started) {
      db.close();
    }
  }
  return {
    progress: (type, text) => record(db, name, provider, turnId, type, text),
    finish: (status) => record(db, name, provider, turnId, status, null),
    close: () => db.close(),
  };
}

const cursorSchema = z.object({ cursor: z.number().int().nonnegative() });
function head(db: JournalDatabase): number {
  return cursorSchema.parse(
    db.prepare("SELECT coalesce(max(cursor), 0) AS cursor FROM events").get(),
  ).cursor;
}

const ownerSchema = z.array(
  z.object({
    name: z.string(),
    provider: z.string(),
    turnId: z.string(),
    pid: z.number().int().positive(),
  }),
);

function processIsGone(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "ESRCH";
  }
}

function recoverAbandonedTurns(db: JournalDatabase): void {
  const rows = ownerSchema.parse(
    db.prepare("SELECT name, provider, turnId, pid FROM live_turns").all(),
  );
  for (const row of rows) {
    if (processIsGone(row.pid)) {
      write(
        db,
        "INSERT OR IGNORE INTO events (name, provider, turnId, at, type) VALUES (?, ?, ?, ?, 'failed')",
        [row.name, row.provider, row.turnId, new Date().toISOString()],
      );
    }
  }
}

export function readJournal(
  dir: string,
  since: number | undefined,
  name?: string,
  limit = FOLLOW_PAGE_SIZE,
): { events: AgentEvent[]; nextCursor: number; hasMore: boolean } {
  const db = openJournal(dir);
  try {
    recoverAbandonedTurns(db);
    db.exec("BEGIN");
    let committed = false;
    try {
      const current = head(db);
      if (since === undefined) {
        db.exec("COMMIT");
        committed = true;
        return { events: [], nextCursor: current, hasMore: false };
      }
      const columns = "cursor, name, provider, turnId, at, type, text";
      const events = agentEventRowsSchema.parse(
        name === undefined
          ? db
              .prepare(
                `SELECT ${columns} FROM events WHERE cursor > ? ORDER BY cursor LIMIT ?`,
              )
              .all(since, limit + 1)
          : db
              .prepare(
                `SELECT ${columns} FROM events WHERE name = ? AND cursor > ? ORDER BY cursor LIMIT ?`,
              )
              .all(name, since, limit + 1),
      );
      const hasMore = events.length > limit;
      if (hasMore) {
        events.pop();
      }
      db.exec("COMMIT");
      committed = true;
      return {
        events,
        nextCursor: hasMore
          ? (events.at(-1)?.cursor ?? since)
          : Math.max(current, since),
        hasMore,
      };
    } finally {
      if (!committed) {
        db.exec("ROLLBACK");
      }
    }
  } finally {
    db.close();
  }
}

export function queueClaudeMessage(
  dir: string,
  name: string,
  message: string,
): void {
  const db = openJournal(dir);
  try {
    write(db, "INSERT INTO claude_queue (name, message) VALUES (?, ?)", [
      name,
      message,
    ]);
  } finally {
    db.close();
  }
}

const queueSchema = z.array(
  z.object({ id: z.number().int(), message: z.string() }),
);

export function readClaudeMessages(
  dir: string,
  name: string,
): z.infer<typeof queueSchema> {
  const db = openJournal(dir);
  try {
    return queueSchema.parse(
      db
        .prepare(
          "SELECT id, message FROM claude_queue WHERE name = ? ORDER BY id",
        )
        .all(name),
    );
  } finally {
    db.close();
  }
}

export function acknowledgeClaudeMessages(
  dir: string,
  name: string,
  through: number,
): void {
  const db = openJournal(dir);
  try {
    write(db, "DELETE FROM claude_queue WHERE name = ? AND id <= ?", [
      name,
      through,
    ]);
  } finally {
    db.close();
  }
}

export function readQuotaSnapshot(
  dir: string,
  key: string,
): string | undefined {
  const db = openJournal(dir);
  try {
    return z
      .object({ data: z.string() })
      .safeParse(
        db.prepare("SELECT data FROM quota_snapshots WHERE key = ?").get(key),
      ).data?.data;
  } finally {
    db.close();
  }
}

export function saveQuotaSnapshot(
  dir: string,
  key: string,
  capturedAt: number,
  data: string,
): void {
  const db = openJournal(dir);
  try {
    write(
      db,
      `
      INSERT INTO quota_snapshots (key, capturedAt, data) VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET capturedAt = excluded.capturedAt, data = excluded.data
      WHERE excluded.capturedAt >= quota_snapshots.capturedAt
    `,
      [key, capturedAt, data],
    );
  } finally {
    db.close();
  }
}
