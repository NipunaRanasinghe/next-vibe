import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it, mock } from "bun:test";
import { drizzle } from "drizzle-orm/pglite";

import { createEndpointLogger } from "../../logger/server";

const pg = new PGlite();
beforeAll(async () => {
  const database = { ...(await import("..")) };
  void mock.module("..", () => ({
    ...database,
    db: drizzle(pg),
    supportsAdvancedSql: true,
  }));
});

afterAll(async () => {
  await pg.close();
});

it("retains the complete database function row when PostgreSQL decodes a JSONB column", async () => {
  await pg.exec(`
    CREATE FUNCTION sample_summary()
    RETURNS TABLE (total numeric, detail jsonb)
    LANGUAGE SQL AS $$ SELECT 12.5::numeric, '{"count":2}'::jsonb $$
  `);
  const { defineDbFunction } = await import("./define");
  const summary = defineDbFunction({
    name: "sample_summary",
    tables: [],
    params: {},
    returns: { total: "numeric", detail: "jsonb" },
    queries: () => ({}),
    logic: () => ({ total: 12.5, detail: '{"count":2}' }),
  });
  const result = await summary.call({}, createEndpointLogger(false, "en-US"));
  expect(result.total).toBe(12.5);
  expect(result.detail).toBe('{"count":2}');
});
