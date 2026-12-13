import { expect, mock, test } from "bun:test";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { createEndpointLogger } from "next-vibe/logger/server";

test("URL cache cleanup uses bounded parallel reads and retains metadata when a delete fails", async () => {
  const namespace = "chat-attachments/url-fetch-cache";
  const staleIds = ["old-1", "old-2", "old-3", "old-4", "old-5"];
  const metadataReads: string[] = [];
  const deletes: string[] = [];
  let activeReads = 0;
  let peakReads = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (url.searchParams.has("list-type")) {
        const contents = [...staleIds, "fresh"]
          .map(
            (id) =>
              `<Contents><Key>${namespace}/.metadata/${id}.json</Key></Contents>`,
          )
          .join("");
        return new Response(
          `<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><IsTruncated>false</IsTruncated>${contents}</ListBucketResult>`,
          { headers: { "Content-Type": "application/xml" } },
        );
      }
      const path = url.pathname.substring(url.pathname.indexOf(namespace));
      if (request.method === "DELETE") {
        deletes.push(path);
        return new Response(null, {
          status: path.endsWith("old-2.md") ? 403 : 204,
        });
      }
      const id =
        path
          .split("/")
          .at(-1)
          ?.replace(/\.json$/, "") ?? "";
      metadataReads.push(id);
      activeReads++;
      peakReads = Math.max(peakReads, activeReads);
      await Bun.sleep(20);
      activeReads--;
      return Response.json({
        id,
        filename: `${id}.md`,
        originalFilename: "cache-entry.md",
        mimeType: "text/markdown",
        size: 16,
        threadId: "url-fetch-cache",
        uploadedAt:
          id === "fresh"
            ? new Date().toISOString()
            : "2020-01-01T00:00:00.000Z",
      });
    },
  });
  void mock.module("../../env", () => ({
    agentEnv: {
      CHAT_STORAGE_TYPE: "s3",
      S3_ENDPOINT: server.url.origin,
      S3_REGION: "us-east-1",
      S3_BUCKET: "fixture-media",
      S3_ACCESS_KEY_ID: "fixture-access-key",
      S3_SECRET_ACCESS_KEY: "fixture-secret-key",
    },
  }));
  try {
    const [{ UrlCacheCleanupRepository }, { scopedTranslation }] =
      await Promise.all([import("./repository"), import("../i18n")]);
    const { t } = scopedTranslation.scopedT(defaultLocale);
    const result = await UrlCacheCleanupRepository.cleanup(
      createEndpointLogger(false, defaultLocale),
      t,
    );
    expect(result.success).toBe(false);
    expect(peakReads).toBe(4);
    expect(metadataReads.toSorted()).toEqual(["fresh", ...staleIds]);
    expect(deletes.toSorted()).toEqual(
      [
        ...staleIds.map((id) => `${namespace}/${id}.md`),
        ...staleIds
          .filter((id) => id !== "old-2")
          .map((id) => `${namespace}/.metadata/${id}.json`),
      ].toSorted(),
    );
  } finally {
    await server.stop(true);
  }
});
