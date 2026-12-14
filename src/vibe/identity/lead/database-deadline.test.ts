import { randomUUID } from "node:crypto";
import { connect, createServer, type Socket } from "node:net";

import { afterAll, beforeAll, describe, expect, it, spyOn } from "bun:test";
import { sql } from "drizzle-orm";
import { Pool } from "pg";

import {
  GuestLeadDatabaseDeadlineError,
  guestLeadCheckoutDelayMs,
  withLeadDatabaseDeadline,
  withLeadLookupDeadline,
} from "./database-deadline";

const connectionString =
  process.env["VIBE_TEST_PG_URL"] ??
  "postgres://postgres:postgres@localhost:5433/hermes";
const observer = new Pool({
  connectionString,
  max: 1,
  connectionTimeoutMillis: 1000,
});
const table = `guest_lead_deadline_${randomUUID().replaceAll("-", "")}`;
const relation = sql.identifier(table);

describe("guest lead database deadline (local Postgres)", () => {
  afterAll(async () => {
    try {
      await observer.query(`DROP TABLE IF EXISTS ${table}`);
    } finally {
      await observer.end();
    }
  });
  beforeAll(async () => {
    await observer.query(`CREATE TABLE ${table} (id integer PRIMARY KEY)`);
  });

  it("releases a late checkout without ever starting its work", async () => {
    const pool = new Pool({ connectionString, max: 1 });
    const held = await pool.connect();
    let fixtureReleased = false;
    let started = false;
    try {
      const start = performance.now();
      await expect(
        withLeadDatabaseDeadline(pool, start + 100, async () => {
          started = true;
        }),
      ).rejects.toMatchObject({
        message: "Guest lead database deadline exceeded",
        phase: "checkout",
        poolTotal: 1,
        poolIdle: 0,
        poolWaiting: 1,
        evidence: { checkoutStartedWith: { total: 1, idle: 0, waiting: 0 } },
      });
      expect(performance.now() - start).toBeLessThan(1500);
      held.release();
      fixtureReleased = true;
      await pool.query("SELECT 1");
      expect(started).toBe(false);
      expect(pool.idleCount).toBe(1);
      expect(pool.waitingCount).toBe(0);
    } finally {
      if (!fixtureReleased) {
        held.release();
      }
      await pool.end();
    }
  });

  it("reports the queued checkout delay, then the recent wait, then nothing", async () => {
    // The Bun proxy sizes anonymous render admission from this delay.
    const pool = new Pool({ connectionString, max: 1 });
    const held = await pool.connect();
    let fixtureReleased = false;
    try {
      const lookup = withLeadLookupDeadline(
        pool,
        performance.now() + 1500,
        () => Promise.resolve(true),
      );
      await Bun.sleep(120);
      expect(guestLeadCheckoutDelayMs()).toBeGreaterThanOrEqual(100);
      held.release();
      fixtureReleased = true;
      expect(await lookup).toBe(true);
      const afterCheckout = performance.now();
      expect(guestLeadCheckoutDelayMs(afterCheckout)).toBeGreaterThanOrEqual(
        100,
      );
      expect(guestLeadCheckoutDelayMs(afterCheckout + 1100)).toBe(0);
    } finally {
      if (!fixtureReleased) {
        held.release();
      }
      await pool.end();
    }
  });

  it("removes expired guest waiters before they enter pg-pool", async () => {
    const pool = new Pool({ connectionString, max: 1 });
    const held = await pool.connect();
    const checkout = spyOn(pool, "connect");
    let fixtureReleased = false;
    try {
      const expiredDeadline = performance.now() + 100;
      let expiredWorkStarted = false;
      const expiring = Array.from({ length: 8 }, () =>
        withLeadLookupDeadline(pool, expiredDeadline, () => {
          expiredWorkStarted = true;
          return Promise.resolve(false);
        }),
      );
      const expiration = Promise.allSettled(expiring);
      const live = withLeadLookupDeadline(
        pool,
        performance.now() + 1500,
        () => Promise.resolve(true),
      );
      expect(pool.waitingCount).toBe(1);
      expect((await expiration).map(({ status }) => status)).toEqual(
        Array.from({ length: 8 }, () => "rejected"),
      );
      expect(pool.waitingCount).toBe(1);
      held.release();
      fixtureReleased = true;
      expect(await live).toBe(true);
      expect(pool.waitingCount).toBe(0);
      expect(checkout).toHaveBeenCalledTimes(1);
      expect(expiredWorkStarted).toBe(false);
    } finally {
      checkout.mockRestore();
      if (!fixtureReleased) {
        held.release();
      }
      await pool.end();
    }
  });

  it("uses a returned connection while the first checkout is still connecting", async () => {
    const pool = new Pool({ connectionString, max: 2 });
    const held = await pool.connect();
    const connecting = Promise.withResolvers<void>();
    const connectClient = pool.connect.bind(pool);
    const checkout = spyOn(pool, "connect").mockImplementationOnce(async () => {
      const client = await connectClient();
      await connecting.promise;
      return client;
    });
    let heldReleased = false;
    const deadline = performance.now() + 1500;
    const first = withLeadLookupDeadline(pool, deadline, async () => "first");
    const second = withLeadLookupDeadline(pool, deadline, async () => "second");
    const results = Promise.allSettled([first, second]);
    try {
      expect(checkout).toHaveBeenCalledTimes(1);

      held.release();
      heldReleased = true;
      expect(await first).toBe("first");
      expect(await results).toEqual([
        { status: "fulfilled", value: "first" },
        { status: "fulfilled", value: "second" },
      ]);
      expect(checkout).toHaveBeenCalledTimes(3);
      expect(pool.waitingCount).toBe(0);
    } finally {
      connecting.resolve();
      if (!heldReleased) {
        held.release();
      }
      await results;
      checkout.mockRestore();
      await pool.end();
    }
  });

  it("hands a returned socket to a sole waiter whose checkout is still connecting", async () => {
    const pool = new Pool({ connectionString, max: 2 });
    const held = await pool.connect();
    const firstCheckedOut = Promise.withResolvers<void>();
    const resumeFirst = Promise.withResolvers<void>();
    const connectClient = pool.connect.bind(pool);
    const checkout = spyOn(pool, "connect").mockImplementationOnce(async () => {
      const client = await connectClient();
      firstCheckedOut.resolve();
      await resumeFirst.promise;
      return client;
    });
    let heldReleased = false;
    let queryCount = 0;
    const lookup = withLeadLookupDeadline(
      pool,
      performance.now() + 1500,
      async () => ++queryCount,
    );
    try {
      await firstCheckedOut.promise;
      expect(pool.idleCount).toBe(0);
      held.release();
      heldReleased = true;
      await expect(lookup).resolves.toBe(1);
      expect(checkout).toHaveBeenCalledTimes(2);
      expect(queryCount).toBe(1);
    } finally {
      resumeFirst.resolve();
      if (!heldReleased) {
        held.release();
      }
      await lookup.catch(() => undefined);
      checkout.mockRestore();
      await pool.end();
    }
  });

  it("fills cold connection slots for a burst without queueing extra pg checkouts", async () => {
    const pool = new Pool({ connectionString, max: 4 });
    const release = Promise.withResolvers<void>();
    const deadline = performance.now() + 1500;
    const results = Promise.allSettled(
      Array.from({ length: 8 }, (_, index) =>
        withLeadLookupDeadline(pool, deadline, async () => {
          await release.promise;
          return index;
        }),
      ),
    );
    try {
      expect(pool.totalCount).toBe(4);
      expect(pool.waitingCount).toBe(0);
      release.resolve();
      expect(await results).toEqual(
        Array.from({ length: 8 }, (_, value) => ({
          status: "fulfilled",
          value,
        })),
      );
    } finally {
      release.resolve();
      await results;
      await pool.end();
    }
  });

  it("reserves connection slots before detached pg checkouts register", async () => {
    const pool = new Pool({ connectionString, max: 4 });
    const held = await pool.connect();
    const register = Promise.withResolvers<void>();
    const connectClient = pool.connect.bind(pool);
    const checkout = spyOn(pool, "connect").mockImplementation(async () => {
      await register.promise;
      return connectClient();
    });
    const deadline = performance.now() + 1500;
    const results = Promise.allSettled(
      Array.from({ length: 8 }, () =>
        withLeadLookupDeadline(pool, deadline, async () => true),
      ),
    );
    try {
      expect(checkout).toHaveBeenCalledTimes(3);
      expect(pool.totalCount).toBe(1);
      expect(pool.waitingCount).toBe(0);
      register.resolve();
      expect((await results).map(({ status }) => status)).toEqual(
        Array.from({ length: 8 }, () => "fulfilled"),
      );
    } finally {
      register.resolve();
      held.release();
      await results;
      checkout.mockRestore();
      await pool.end();
    }
  });

  it("executes an existing lead lookup in a single round trip", async () => {
    const pool = new Pool({ connectionString, max: 1 });
    const held = await pool.connect();
    const query = spyOn(held, "query");
    held.release();
    try {
      await observer.query(`INSERT INTO ${table} VALUES (5)`);
      const rows = await withLeadLookupDeadline(
        pool,
        performance.now() + 1500,
        (db) =>
          db
            .select({ id: sql<number>`id` })
            .from(sql`${relation}`)
            .where(sql`id = 5`),
      );
      expect(rows).toEqual([{ id: 5 }]);
      expect(query).toHaveBeenCalledTimes(1);
      expect(pool.idleCount).toBe(1);
    } finally {
      query.mockRestore();
      await pool.end();
    }
  });

  it("reuses a guest with one SELECT and without starting a transaction", async () => {
    const pool = new Pool({ connectionString, max: 1 });
    const held = await pool.connect();
    const query = spyOn(held, "query");
    held.release();
    try {
      const reusableId = 12;
      await observer.query(`INSERT INTO ${table} VALUES ($1)`, [reusableId]);
      const result = await withLeadDatabaseDeadline<number>(
        pool,
        performance.now() + 1500,
        () => Promise.reject(new Error("Unexpected provisioning")),
        async (db) => {
          const [row] = await db
            .select({ id: sql<number>`id` })
            .from(sql`${relation}`)
            .where(sql`id = ${reusableId}`);
          return row?.id;
        },
      );
      expect(result).toBe(reusableId);
      expect(query).toHaveBeenCalledTimes(1);
      expect(pool.idleCount).toBe(1);
    } finally {
      query.mockRestore();
      await pool.end();
    }
  });

  it("holds the same checkout and commits only when reuse misses", async () => {
    const pool = new Pool({ connectionString, max: 1 });
    const held = await pool.connect();
    const query = spyOn(held, "query");
    held.release();
    try {
      const checkout = spyOn(pool, "connect");
      const result = await withLeadDatabaseDeadline<number>(
        pool,
        performance.now() + 1500,
        async (db) => {
          await db.execute(sql`INSERT INTO ${relation} VALUES (6)`);
          return 6;
        },
        async (db) => {
          const [row] = await db
            .select({ id: sql<number>`id` })
            .from(sql`${relation}`)
            .where(sql`id = 6`);
          return row?.id;
        },
      );
      expect(result).toBe(6);
      expect(checkout).toHaveBeenCalledTimes(1);
      expect(query).toHaveBeenCalledTimes(4);
      const inserted = await observer.query(`SELECT id FROM ${table} WHERE id = 6`);
      expect(inserted.rowCount).toBe(1);
    } finally {
      query.mockRestore();
      await pool.end();
    }
  });

  it("bounds a read-only SELECT and releases pool capacity", async () => {
    const pool = new Pool({ connectionString, max: 1 });
    try {
      const start = performance.now();
      const deadline = await withLeadLookupDeadline(
        pool,
        start + 150,
        (db) =>
          db
            .select({ value: sql`pg_sleep(2)` })
            .from(sql`(VALUES (1)) AS fixture(id)`),
      ).catch((error: Error) => error);
      expect(deadline).toMatchObject({
        message: "Guest lead database deadline exceeded",
        phase: "lookup",
      });
      expect(deadline).toBeInstanceOf(GuestLeadDatabaseDeadlineError);
      if (deadline instanceof GuestLeadDatabaseDeadlineError) {
        expect(deadline.evidence?.lookupSocketProgress?.bytesRead).toBe(0);
        expect(
          deadline.evidence?.lookupSocketProgress?.bytesWritten ?? 0,
        ).toBeGreaterThan(0);
      }
      expect(performance.now() - start).toBeLessThan(1500);
      await pool.query("SELECT 1");
      expect(pool.idleCount).toBe(1);
    } finally {
      await pool.end();
    }
  });

  it("sets transaction-local server limits and commits successful work", async () => {
    const pool = new Pool({ connectionString });
    try {
      const result = await withLeadDatabaseDeadline(
        pool,
        performance.now() + 1500,
        async (db) => {
          const settings = await db.execute<{
            lock: number;
            statement: number;
          }>(sql`
          SELECT setting::int AS lock,
            (SELECT setting::int FROM pg_settings WHERE name = 'statement_timeout') AS statement
          FROM pg_settings WHERE name = 'lock_timeout'`);
          await db.execute(sql`INSERT INTO ${relation} VALUES (1)`);
          return settings.rows[0];
        },
      );
      expect(result?.lock).toBeGreaterThan(0);
      expect(result?.lock).toBeLessThan(result?.statement ?? 0);
      expect(result?.statement).toBeLessThanOrEqual(1500);
      expect(
        (await observer.query(`SELECT id FROM ${table} WHERE id=1`)).rowCount,
      ).toBe(1);
    } finally {
      await pool.end();
    }
  });

  it("rolls back an earlier write when a subsequent insert blocks on a lock", async () => {
    const pool = new Pool({ connectionString });
    const blocker = await observer.connect();
    try {
      await blocker.query("BEGIN");
      await blocker.query(`INSERT INTO ${table} VALUES (2)`);
      const start = performance.now();
      await expect(
        withLeadDatabaseDeadline(pool, start + 1500, async (db) => {
          await db.execute(sql`INSERT INTO ${relation} VALUES (3)`);
          // Give PostgreSQL a distinct deadline for this lock, so slow setup
          // or an earlier write cannot race its error against the client timer.
          await db.execute(sql`SET LOCAL lock_timeout = '50ms'`);
          await db.execute(sql`INSERT INTO ${relation} VALUES (2)`);
        }),
      ).rejects.toMatchObject({ cause: { code: "55P03" } });
      expect(performance.now() - start).toBeLessThan(1500);
      await blocker.query("ROLLBACK");
      expect(
        (await blocker.query(`SELECT id FROM ${table} WHERE id IN (2, 3)`))
          .rowCount,
      ).toBe(0);
      await pool.query("SELECT 1");
    } finally {
      await blocker.query("ROLLBACK");
      blocker.release();
      await pool.end();
    }
  });

  it("cancels a slow statement before the client deadline", async () => {
    const pool = new Pool({ connectionString });
    try {
      const start = performance.now();
      await expect(
        withLeadDatabaseDeadline(pool, start + 400, (db) =>
          db.execute(sql`SELECT pg_sleep(2)`),
        ),
      ).rejects.toMatchObject({ cause: { code: "57014" } });
      expect(performance.now() - start).toBeLessThan(1500);
    } finally {
      await pool.end();
    }
  });

  it("discards the client and rolls back the insert when an upstream reply never arrives", async () => {
    const target = new URL(connectionString);
    const sockets = new Set<Socket>();
    let dropReplies = false;
    const proxy = createServer((downstream) => {
      const upstream = connect(Number(target.port) || 5432, target.hostname);
      sockets.add(downstream);
      sockets.add(upstream);
      downstream.pipe(upstream);
      upstream.on("data", (data: Buffer) => {
        if (!dropReplies) {
          downstream.write(data);
        }
      });
      const close = (): void => {
        downstream.destroy();
        upstream.destroy();
      };
      downstream.on("close", close).on("error", close);
      upstream.on("close", close).on("error", close);
    });
    const pool = await new Promise<Pool>((resolve, reject) => {
      proxy.once("error", reject);
      proxy.listen(0, "127.0.0.1", () => {
        const address = proxy.address();
        if (!address || typeof address === "string") {
          reject(new Error("TCP fixture unavailable"));
          return;
        }
        const proxied = new URL(target);
        proxied.hostname = "127.0.0.1";
        proxied.port = String(address.port);
        resolve(
          new Pool({
            connectionString: proxied.href,
            max: 1,
            connectionTimeoutMillis: 950,
            query_timeout: 950,
          }),
        );
      });
    });
    try {
      const start = performance.now();
      await expect(
        withLeadDatabaseDeadline(pool, start + 400, async (db) => {
          await db.execute(sql`INSERT INTO ${relation} VALUES (4)`);
          dropReplies = true;
          await db.execute(sql`SELECT 1`);
        }),
      ).rejects.toMatchObject({
        message: "Guest lead database deadline exceeded",
        phase: "provision",
        evidence: {
          backendProcessId: expect.any(Number),
          commitAcknowledgement: "not-started",
          timerOverrunMs: expect.any(Number),
          completedPhases: [
            { phase: "checkout", elapsedMs: expect.any(Number) },
            { phase: "begin", elapsedMs: expect.any(Number) },
          ],
        },
      });
      expect(dropReplies).toBe(true);
      expect(performance.now() - start).toBeLessThan(1500);
      dropReplies = false;
      await pool.query("SELECT 1");
      expect(
        (await observer.query(`SELECT id FROM ${table} WHERE id=4`)).rowCount,
      ).toBe(0);
      expect(pool.idleCount).toBe(1);
    } finally {
      for (const socket of sockets) {
        socket.destroy();
      }
      await pool.end();
      await new Promise<void>((resolve) => {
        proxy.close(() => resolve());
      });
    }
  });

  it("rejects with GuestLeadDatabaseDeadlineError and marks isExpired when the deadline fires before a follow-up step", async () => {
    const pool = new Pool({ connectionString, max: 1 });
    let followUpRan = false;
    let expiredObserved = false;
    let closedClientError: Error | null = null;
    try {
      const start = performance.now();
      const failure = await withLeadDatabaseDeadline(
        pool,
        start + 120,
        async (db, setStep, isExpired) => {
          setStep("insert-guest");
          await db.execute(sql`SELECT 1`);
          await Bun.sleep(160);
          setStep("link-guest-pool");
          expiredObserved = isExpired();
          if (expiredObserved) {
            return "expired";
          }
          followUpRan = true;
          try {
            await db.execute(sql`SELECT 1`);
          } catch (error) {
            closedClientError = error instanceof Error ? error : null;
            throw error;
          }
          return "linked";
        },
      ).catch((error: Error) => error);
      expect(failure).toBeInstanceOf(GuestLeadDatabaseDeadlineError);
      expect(failure).toMatchObject({
        message: "Guest lead database deadline exceeded",
      });
      await Bun.sleep(60);
      expect(expiredObserved).toBe(true);
      expect(followUpRan).toBe(false);
      expect(closedClientError).toBeNull();
    } finally {
      await pool.end();
    }
  });

  it("sets synchronous_commit locally off only inside the guest lead provisioning transaction", async () => {
    const pool = new Pool({ connectionString, max: 1 });
    try {
      const before = await pool.query<{ synchronous_commit: string }>(
        "SHOW synchronous_commit",
      );
      const inside = await withLeadDatabaseDeadline(
        pool,
        performance.now() + 1500,
        async (db) => {
          const res = await db.execute(sql`SHOW synchronous_commit`);
          const first = res.rows[0];
          return first &&
            "synchronous_commit" in first &&
            typeof first["synchronous_commit"] === "string"
            ? first["synchronous_commit"]
            : null;
        },
      );
      const after = await pool.query<{ synchronous_commit: string }>(
        "SHOW synchronous_commit",
      );
      expect(inside).toBe("off");
      expect(after.rows[0]?.synchronous_commit).toBe(
        before.rows[0]?.synchronous_commit,
      );
    } finally {
      await pool.end();
    }
  });
});
