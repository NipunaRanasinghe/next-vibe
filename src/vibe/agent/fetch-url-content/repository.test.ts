import { expect, it, spyOn } from "bun:test";
import { coreEnv } from "next-vibe/core/env";
import { rootlessToolExecutionContext } from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { ErrorResponseTypes } from "next-vibe/core/route/response.schema";
import { createEndpointLogger } from "next-vibe/logger/server";

import { getStorageAdapter } from "../chat/storage";
import { selectFetchUrlContent } from "./content-preview";
import { scopedTranslation } from "./i18n";
import { FetchUrlContentRepository } from "./repository";

it("keeps private chat links off the scraper and points to the authenticated reader", async () => {
  const service = spyOn(FetchUrlContentRepository.getFetchUrlService(), "fetchUrl");
  const target = new URL(`/en-GLOBAL/threads/private/${crypto.randomUUID()}`, coreEnv.NEXT_PUBLIC_APP_URL);
  const logger = createEndpointLogger(false, defaultLocale);
  const { t } = scopedTranslation.scopedT(defaultLocale);
  try {
    const result = await FetchUrlContentRepository.fetchUrl(
      target.href,
      undefined,
      logger,
      t,
      rootlessToolExecutionContext(),
    );
    expect(result).toMatchObject({ success: false, errorType: ErrorResponseTypes.FORBIDDEN });
    if (!result.success) {
      expect(result.message).toContain("thread-messages");
    }
    expect(service).not.toHaveBeenCalled();
  } finally {
    service.mockRestore();
  }
});

it("keeps a query miss within the response budget", () => {
  const page = "paragraph from the saved page\n\n".repeat(165_000);
  const result = selectFetchUrlContent(page, "absent phrase");
  expect(result.content).toHaveLength(12_000);
  expect(result.truncated).toBe(true);
  expect(result.truncatedNote).toContain("No sections matched");
  expect(result.truncatedNote).toContain("middle section");
  expect(selectFetchUrlContent("small page", "absent phrase")).toMatchObject({
    content: "small page",
    truncated: false,
  });
});

it("returns a bounded excerpt containing the match in an oversized paragraph", () => {
  const page = `${"a".repeat(15_000)}needle${"b".repeat(15_000)}`;
  const result = selectFetchUrlContent(page, "needle");
  expect(result.content).toHaveLength(12_000);
  expect(result.content).toContain("needle");
  expect(result.truncated).toBe(true);
});

it("separates the scraper HTTP failure from its reported target status", async () => {
  const fetch = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async () =>
        Response.json(
          {
            status: "success",
            solution: { statusCode: 429, verified: false, response: "fixture body" },
          },
          { status: 500 },
        ),
      { preconnect: globalThis.fetch.preconnect },
    ),
  );
  try {
    const result = await FetchUrlContentRepository.getFetchUrlService().fetchRawHtml(
      "https://example.test/item",
      globalThis.fetch,
    );
    expect(result).toMatchObject({
      ok: false,
      failureStage: "proxy-status",
      upstreamStatus: 500,
      proxyBodyStatus: "success",
      targetStatusCode: 429,
      solutionVerified: false,
      deadlineFired: false,
    });
    expect(result.scraperAttempts).toHaveLength(2);
  } finally {
    fetch.mockRestore();
  }
});

it("continues to Scrappey when an optional cache lookup does not finish", async () => {
  const listCacheFiles = spyOn(
    getStorageAdapter(),
    "listFilesByThread",
  ).mockImplementation(
    () => new Promise<never>(() => {
      // The fixture lookup stays open until the scrape bypasses it.
    }),
  );
  const scraper = spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({
      solution: { statusCode: 405, verified: true },
    }),
  );
  try {
    const result = await FetchUrlContentRepository.getFetchUrlService().fetchUrl(
      "https://example.test/item",
      globalThis.fetch,
    );
    expect(result).toMatchObject({
      ok: false,
      targetStatusCode: 405,
      cacheLookup: {
        outcome: "deadline",
        elapsedMs: expect.any(Number),
        source: "storage",
        phase: "prefix-list",
      },
      scraperAttempts: [{ mode: "browser", failureStage: "target-status" }],
    });
    expect(listCacheFiles.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(listCacheFiles.mock.calls[0]?.[1]?.uploadedAfter).toBeInstanceOf(Date);
    expect(scraper).toHaveBeenCalledTimes(1);
  } finally {
    listCacheFiles.mockRestore();
    scraper.mockRestore();
  }
});

it("distinguishes a cache read failure from an ordinary miss", async () => {
  const listCacheFiles = spyOn(
    getStorageAdapter(),
    "listFilesByThread",
  ).mockRejectedValue(new Error("storage fixture unavailable"));
  const scraper = spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({ solution: { statusCode: 404, verified: true } }),
  );
  try {
    const result = await FetchUrlContentRepository.getFetchUrlService().fetchUrl(
      "https://example.test/item",
      globalThis.fetch,
    );
    expect(result).toMatchObject({
      ok: false,
      targetStatusCode: 404,
      cacheLookup: { outcome: "read-failed" },
    });
    expect(scraper).toHaveBeenCalledTimes(1);
  } finally {
    listCacheFiles.mockRestore();
    scraper.mockRestore();
  }
});

it("sends the request lane through a proxy in the host's country", async () => {
  const bodies: string[] = [];
  const fetch = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        bodies.push(typeof init?.body === "string" ? init.body : "");
        return Response.json(
          { status: "error", error: "fixture supplier failure" },
          { status: 500 },
        );
      },
      { preconnect: globalThis.fetch.preconnect },
    ),
  );
  try {
    const service = FetchUrlContentRepository.getFetchUrlService();
    // Prod 2026-12-07: a Turkey-only site that the default pool never reached.
    const geofenced = await service.fetchRawHtml(
      "https://www.example.com.tr/",
      globalThis.fetch,
    );
    expect(bodies.map((body) => JSON.parse(body))).toEqual([
      { cmd: "request.get", url: "https://www.example.com.tr/" },
      {
        cmd: "request.get",
        url: "https://www.example.com.tr/",
        requestType: "request",
        proxyCountry: "Turkey",
      },
    ]);
    expect(geofenced.scraperAttempts?.[1]?.providerStepEvidence).toMatchObject({
      requestTypeField: "request",
      proxyCountry: "Turkey",
    });

    bodies.length = 0;
    await service.fetchRawHtml("https://example.com/item", globalThis.fetch);
    expect(bodies.map((body) => JSON.parse(body))).toEqual([
      { cmd: "request.get", url: "https://example.com/item" },
      {
        cmd: "request.get",
        url: "https://example.com/item",
        requestType: "request",
      },
    ]);
  } finally {
    fetch.mockRestore();
  }
});
