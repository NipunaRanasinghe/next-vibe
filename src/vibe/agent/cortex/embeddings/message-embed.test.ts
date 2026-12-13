import { afterAll, beforeAll, expect, it, mock } from "bun:test";

import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { rootlessToolExecutionContext } from "next-vibe/core/execution-context";

import { ChatMessageRole } from "../../chat/enum";

const pg = new PGlite();
const db = drizzle(pg);
const generateEmbedding = mock<
  (text: string) => Promise<number[] | null>
>(async () => [0.5]);

mock.module("next-vibe/database", () => ({ db }));
mock.module("./service", () => ({
  EMBEDDING_MODEL: "saved-fixture",
  generateEmbedding,
}));

const context = rootlessToolExecutionContext();

beforeAll(async () => {
  await pg.exec(`
    CREATE TABLE chat_messages (
      id uuid PRIMARY KEY, role text, content text,
      embedding_hash text, embedding text
    );
  `);
});

afterAll(async () => {
  await pg.close();
});

it("stores a new assistant embedding and reuses it on repeat indexing", async () => {
  const { embedAssistantMessageRow } = await import("./message-embed");
  const id = crypto.randomUUID();
  const content = "Mara gave the harbor key to Ivo.";
  await pg.query(
    "INSERT INTO chat_messages (id, role, content) VALUES ($1, $2, $3)",
    [id, ChatMessageRole.ASSISTANT, content],
  );
  generateEmbedding.mockClear();

  await embedAssistantMessageRow(id, `  ${content}\n`, context);
  expect(
    (await pg.query("SELECT embedding, embedding_hash FROM chat_messages WHERE id = $1", [id])).rows,
  ).toEqual([{ embedding: "[0.5]", embedding_hash: expect.any(String) }]);

  await embedAssistantMessageRow(id, content, context);
  expect(generateEmbedding).toHaveBeenCalledTimes(1);
});

it("keeps the newer assistant embedding when an older request finishes late", async () => {
  const { embedAssistantMessageRow } = await import("./message-embed");
  const id = crypto.randomUUID();
  const original = "Mara has the harbor key.";
  const revised = "Ivo has the harbor key.";
  await pg.query(
    "INSERT INTO chat_messages (id, role, content) VALUES ($1, $2, $3)",
    [id, ChatMessageRole.ASSISTANT, original],
  );
  generateEmbedding.mockImplementationOnce(async () => {
    await pg.query("UPDATE chat_messages SET content = $1 WHERE id = $2", [
      revised,
      id,
    ]);
    generateEmbedding.mockResolvedValueOnce([1]);
    await embedAssistantMessageRow(id, revised, context);
    return [0];
  });

  await embedAssistantMessageRow(id, original, context);
  expect(
    (await pg.query("SELECT embedding FROM chat_messages WHERE id = $1", [id])).rows,
  ).toEqual([{ embedding: "[1]" }]);
});
