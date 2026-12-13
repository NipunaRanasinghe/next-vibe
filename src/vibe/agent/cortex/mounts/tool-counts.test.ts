import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterAll, beforeAll, expect, it, mock } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";

const pg = new PGlite();
const queries: string[] = [];
const db = drizzle(pg, {
  logger: {
    logQuery(query: string): void {
      queries.push(query);
    },
  },
});
mock.module("next-vibe/database", () => ({ db }));

const owner = "c8d910af-b361-4b3d-9374-e894d0a17929";
const otherUser = "bc23e53d-cfb2-4023-b73e-92c384f90e2e";
const threadId = "eb3a8c4c-de39-4d30-baad-fa32f10d555e";
const otherThreadId = "2d6b9a84-51a4-4f22-b4b2-d5e6415c9e11";

const MIGRATION_PATH = resolve(
  import.meta.dir,
  "../../../../../drizzle/20261207014744_tired_gravity.sql",
);

beforeAll(async () => {
  await pg.exec(`
    CREATE TABLE chat_threads (
      id uuid PRIMARY KEY, user_id uuid, title text,
      status text NOT NULL DEFAULT 'enums.threadStatus.active',
      root_folder_id text NOT NULL DEFAULT 'private'
    );
    CREATE TABLE chat_messages (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      thread_id uuid NOT NULL,
      role text NOT NULL DEFAULT 'user',
      metadata jsonb,
      content text,
      created_at timestamp NOT NULL DEFAULT now()
    );
    CREATE TABLE studio_generations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, kind text,
      status text, title text, url text, credits double precision,
      created_at timestamp NOT NULL DEFAULT now()
    );
    CREATE TABLE cortex_nodes (
      user_id uuid NOT NULL, node_type text NOT NULL, path text NOT NULL,
      is_deleted boolean NOT NULL DEFAULT false
    );
  `);

  const migrationSql = readFileSync(MIGRATION_PATH, "utf8").replaceAll(
    "--> statement-breakpoint",
    "",
  );
  await pg.exec(migrationSql);

  await pg.query(
    "INSERT INTO chat_threads (id, user_id, title) VALUES ($1, $2, 'Owner thread'), ($3, $4, 'Other thread')",
    [threadId, owner, otherThreadId, otherUser],
  );

  // Seed enough non-matching user/assistant rows so the planner prefers the
  // partial indexes over sequential scans.
  const bulkRows: string[] = [];
  for (let i = 0; i < 200; i++) {
    bulkRows.push(
      `('${threadId}', 'user', '{"attachments":[]}'::jsonb), ('${threadId}', 'assistant', '{}'::jsonb)`,
    );
  }
  await pg.exec(
    `INSERT INTO chat_messages (thread_id, role, metadata) VALUES ${bulkRows.join(",")};`,
  );

  // Matching search and generation tool calls plus non-matching tool rows.
  await pg.query(
    `INSERT INTO chat_messages (thread_id, role, metadata) VALUES
      ($1, 'tool', '{"toolCall":{"toolName":" web-search ","args":{"query":"a"},"result":{"output":"ok"}}}'::jsonb),
      ($1, 'tool', '{"toolCall":{"toolName":"brave-search","args":{"query":"b"},"result":{"results":[]}}}'::jsonb),
      ($1, 'tool', '{"toolCall":{"toolName":"web-search","args":{"query":"pending"}}}'::jsonb),
      ($1, 'user', '{"toolCall":{"toolName":"web-search","result":{"output":"ignored"}}}'::jsonb),
      ($1, 'tool', '{"toolCall":{"toolName":"generate_image","args":{"prompt":"cat"},"result":{"imageUrl":"https://example.com/cat.png"}}}'::jsonb),
      ($1, 'tool', '{"toolCall":{"toolName":"generate_video","args":{"prompt":"dog"},"result":{"videoUrl":"https://example.com/dog.mp4"}}}'::jsonb),
      ($1, 'tool', '{"toolCall":{"toolName":"generate_image","args":{"prompt":"pending"}}}'::jsonb),
      ($1, 'user', '{"attachments":[{"filename":"a.png","mimeType":"image/png","url":"https://example.com/a.png"}]}'::jsonb),
      ($2, 'tool', '{"toolCall":{"toolName":"web-search","args":{"query":"other"},"result":{"output":"other"}}}'::jsonb),
      ($2, 'tool', '{"toolCall":{"toolName":"generate_music","args":{"prompt":"song"},"result":{"audioUrl":"https://example.com/song.mp3"}}}'::jsonb)`,
    [threadId, otherThreadId],
  );
  await pg.exec("VACUUM ANALYZE chat_threads, chat_messages;");
});

afterAll(async () => {
  await pg.close();
});

it("queries only the mount counts rendered in a Cortex prompt", async () => {
  const { CortexNodeType } = await import("../enum");
  const { getCortexPromptMountCounts } = await import("./resolver");
  await pg.query(
    `INSERT INTO cortex_nodes (user_id, node_type, path, is_deleted) VALUES
      ($1, $3, '/documents/note.md', false),
      ($1, $3, '/documents/deleted.md', true),
      ($2, $3, '/documents/other.md', false)`,
    [owner, otherUser, CortexNodeType.FILE],
  );
  const stages: string[] = [];
  const start = queries.length;
  const counts = await getCortexPromptMountCounts(owner, (stage, query) => {
    stages.push(stage);
    return query;
  });
  expect(counts).toEqual({
    threads: { total: 1, byRoot: { private: 1 } },
    documents: 1,
    uploads: 1,
    searches: 2,
    gens: 2,
  });
  expect(stages.toSorted()).toEqual([
    "document-count",
    "search-and-generation-count",
    "thread-count",
    "upload-count",
  ]);
  expect(queries.slice(start)).toHaveLength(4);
});

it("counts only completed tool rows for searches and generations and uses the partial tool index", async () => {
  const { getSearchCounts } = await import("./searches");
  const { getGenCounts } = await import("./gens");

  expect((await getSearchCounts(owner)).total).toBe(2);
  expect((await getSearchCounts(otherUser)).total).toBe(1);
  expect((await getGenCounts(owner)).total).toBe(2);
  expect((await getGenCounts(otherUser)).total).toBe(1);

  const searchExplain = await pg.query<{ "QUERY PLAN": string }>(
    `EXPLAIN
     SELECT COUNT(*)
     FROM chat_messages m
     INNER JOIN chat_threads t ON m.thread_id = t.id
     WHERE t.user_id = $1
       AND m.role = 'tool'
       AND m.metadata IS NOT NULL
       AND (
         TRIM(m.metadata->'toolCall'->>'toolName') = 'web-search'
         OR TRIM(m.metadata->'toolCall'->>'toolName') = 'brave-search'
       )
       AND (m.metadata->'toolCall'->'result') IS NOT NULL`,
    [owner],
  );
  const searchPlan = searchExplain.rows.map((r) => r["QUERY PLAN"]).join("\n");
  expect(searchPlan).toContain("chat_messages_thread_tool_call_idx");

  const genExplain = await pg.query<{ "QUERY PLAN": string }>(
    `EXPLAIN
     SELECT COUNT(*)
     FROM chat_messages m
     INNER JOIN chat_threads t ON m.thread_id = t.id
     WHERE t.user_id = $1
       AND m.role = 'tool'
       AND m.metadata IS NOT NULL
       AND (
         TRIM(m.metadata->'toolCall'->>'toolName') = 'generate_image'
         OR TRIM(m.metadata->'toolCall'->>'toolName') = 'generate_music'
         OR TRIM(m.metadata->'toolCall'->>'toolName') = 'generate_video'
       )
       AND (m.metadata->'toolCall'->'result') IS NOT NULL`,
    [owner],
  );
  const genPlan = genExplain.rows.map((r) => r["QUERY PLAN"]).join("\n");
  expect(genPlan).toContain("chat_messages_thread_tool_call_idx");
});

it("uses the partial attachments index for upload counts", async () => {
  const { getUploadCounts } = await import("./uploads");
  expect((await getUploadCounts(owner)).total).toBe(1);
  expect((await getUploadCounts(otherUser)).total).toBe(0);

  const uploadExplain = await pg.query<{ "QUERY PLAN": string }>(
    `EXPLAIN
     SELECT COALESCE(SUM(CASE WHEN jsonb_typeof(attachments) = 'array'
       THEN jsonb_array_length(attachments) END), 0)
     FROM chat_messages m
     INNER JOIN chat_threads t ON m.thread_id = t.id
     CROSS JOIN LATERAL (SELECT m.metadata->'attachments' AS attachments OFFSET 0) AS upload
     WHERE t.user_id = $1
       AND m.metadata IS NOT NULL
       AND jsonb_typeof(m.metadata->'attachments') = 'array'
       AND m.metadata->'attachments' <> '[]'::jsonb`,
    [owner],
  );
  const uploadPlan = uploadExplain.rows.map((r) => r["QUERY PLAN"]).join("\n");
  expect(uploadPlan).toContain("chat_messages_thread_attachments_idx");
});

it("lists stored videos from execute-tool completions, native chat and Studio", async () => {
  await pg.query(
    `INSERT INTO chat_messages (thread_id, role, metadata, created_at) VALUES
      ($1, 'tool', '{"toolCall":{"toolName":"execute-tool","args":{"toolName":"generate_video","input":{"prompt":"old clip"}},"result":{"result":{"videoUrl":"https://example.com/old.mp4","durationSeconds":10,"creditCost":12.3}}}}'::jsonb, '2026-01-03'),
      ($1, 'tool', '{"toolCall":{"toolName":"execute-tool","args":{"toolName":"generate_video"},"result":{"result":{"jobId":"dispatch"}}}}'::jsonb, '2026-01-04'),
      ($1, 'tool', '{"toolCall":{"toolName":"execute-tool","args":{"toolName":"generate_video"},"result":{"result":{"mediaDeleted":true,"videoUrl":"https://example.com/deleted.mp4"}}}}'::jsonb, '2026-01-05'),
      ($1, 'tool', '{"toolCall":{"toolName":"video_gen","args":{"prompt":""},"result":{"file":"https://example.com/native.mp4"}}}'::jsonb, '2026-01-06')`,
    [threadId],
  );
  await pg.query(
    `INSERT INTO studio_generations (user_id, kind, status, title, url, credits, created_at)
     VALUES ($1, 'video', 'completed', 'Studio clip', 'https://example.com/studio.mp4', 16.8, '2026-01-07'),
            ($2, 'video', 'completed', 'Other clip', 'https://example.com/other.mp4', 2, '2026-01-07')`,
    [owner, otherUser],
  );
  const { listGenPath, readGenPath } = await import("./gens");
  const items = await listGenPath(owner, "/gens/video/2026-01");
  expect(items.map((item) => item.path)).toEqual([
    expect.stringContaining("studio-clip"),
    expect.stringContaining("owner-thread"),
    expect.stringContaining("old-clip"),
  ]);
  const path = items.at(-1)?.path ?? "";
  expect((await readGenPath(owner, path))?.content).toContain(
    "durationSeconds: 10",
  );
  expect(await readGenPath(otherUser, path)).toBeNull();
});
