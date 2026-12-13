import { afterAll, expect, it, mock, spyOn } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { createEndpointLogger } from "next-vibe/logger/server";

import { type FileMetadata, getStorageAdapter } from "../chat/storage";

const pg = new PGlite();
mock.module("next-vibe/database", () => ({ db: drizzle(pg) }));

afterAll(async () => {
  mock.restore();
  await pg.close();
});

it("restores only the uniquely matched stored video, exactly once, with its split ledger total", async () => {
  await pg.exec(`
    CREATE TABLE provider_generation_attempts (generation_id text, thread_id uuid, message_id uuid, ended_at timestamp);
    CREATE TABLE credit_wallets (id uuid, user_id uuid);
    CREATE TABLE credit_transactions (wallet_id uuid, provider_job_id text, model_id text, feature text, amount numeric, created_at timestamp, metadata jsonb);
    CREATE TABLE studio_generations (id uuid PRIMARY KEY, user_id uuid, lead_id uuid, kind text, model text, title text, created_at timestamp, status text, url text, transcript text, credits double precision, provider_job_id text, settings jsonb);
    CREATE TABLE v1_media_jobs (id text, provider_job_id text, result_url text);
    CREATE TABLE chat_threads (id uuid PRIMARY KEY);
    CREATE TABLE deleted_thread_namespaces (thread_id uuid PRIMARY KEY);
    CREATE TABLE custom_voices (sample_url text);
    CREATE TABLE cortex_nodes (content text, is_deleted boolean NOT NULL DEFAULT false);
  `);
  const ownerId = crypto.randomUUID();
  const walletId = crypto.randomUUID();
  const paidAt = new Date(Date.now() - 120_000);
  const finishedAt = new Date(paidAt.getTime() - 3_000);
  const fileAt = new Date(paidAt.getTime() - 1_000);
  await pg.query("INSERT INTO credit_wallets VALUES ($1, $2)", [
    walletId,
    ownerId,
  ]);
  await pg.query(
    "INSERT INTO provider_generation_attempts (generation_id, ended_at) VALUES ('saved-video', $1), ('missing-video', $2), ('refused-video', $1)",
    [finishedAt, new Date(paidAt.getTime() + 1_000)],
  );
  await pg.query(
    `INSERT INTO credit_transactions VALUES
    ($1, 'saved-video', 'grok-imagine-video-1.5-lite', 'generate_video', -5, $2, '{}'),
    ($1, 'saved-video', 'grok-imagine-video-1.5-lite', 'generate_video', -3.4, $2, '{}'),
    ($1, 'missing-video', 'grok-imagine-video-1.5-lite', 'generate_video', -1, $3, '{}'),
    ($1, 'refused-video', 'grok-imagine-video-1.5-lite', 'generate_video', -31, $2, '{"reason":"provider refusal, billed by provider"}')`,
    [walletId, paidAt, new Date(paidAt.getTime() + 4_000)],
  );

  const file = (uploadedAt: Date): FileMetadata => {
    const id = crypto.randomUUID();
    return {
      id,
      filename: `${id}.mp4`,
      originalFilename: `generated-video-${uploadedAt.getTime()}.mp4`,
      mimeType: "video/mp4",
      size: 100,
      uploadedAt,
      uploadedBy: ownerId,
      threadId: crypto.randomUUID(),
    };
  };
  const clip = file(fileAt);
  const foreign = { ...file(fileAt), uploadedBy: crypto.randomUUID() };
  const tombstoned = file(fileAt);
  const missing = file(new Date(paidAt.getTime() + 2_000));
  await pg.query("INSERT INTO deleted_thread_namespaces VALUES ($1)", [
    tombstoned.threadId,
  ]);
  const files = [clip, foreign, tombstoned, missing];
  const adapter = getStorageAdapter();
  spyOn(adapter, "listThreadIds").mockResolvedValue(
    files.map(({ threadId }) => threadId),
  );
  spyOn(adapter, "listFilesByThread").mockImplementation(async (id) =>
    files.filter(({ threadId }) => threadId === id),
  );
  spyOn(adapter, "getFileSize").mockImplementation(async (threadId) =>
    threadId === clip.threadId ? clip.size : null,
  );

  const { recoverStandaloneVideos } = await import("./recover-videos");
  const logger = createEndpointLogger(false, defaultLocale);
  await recoverStandaloneVideos(logger);
  await recoverStandaloneVideos(logger);

  expect(
    (
      await pg.query(
        "SELECT id, user_id, credits, kind, status FROM studio_generations",
      )
    ).rows,
  ).toEqual([
    {
      id: clip.id,
      user_id: ownerId,
      credits: 8.4,
      kind: "video",
      status: "completed",
    },
  ]);
});
