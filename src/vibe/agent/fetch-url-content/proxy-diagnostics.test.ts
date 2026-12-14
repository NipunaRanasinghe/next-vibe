import { describe, expect, it, spyOn } from "bun:test";
import { rootlessToolExecutionContext } from "next-vibe/core/execution-context";
import { ErrorResponseTypes } from "next-vibe/core/route/response.schema";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import {
  hasReportedHttpRefusal,
  setHttpSecurityContext,
} from "next-vibe/logger/security-event";
import { createEndpointLogger } from "next-vibe/logger/server";
import { NextRequest } from "next-vibe/ui/lib/request";

import { getStorageAdapter } from "../chat/storage";
import { agentEnv } from "../env";
import * as htmlConversion from "./html-conversion";
import { scopedTranslation } from "./i18n";
import {
  FetchUrlContentRepository,
  type ScrapeAttempt,
  shouldRetryScrapeMode,
} from "./repository";
import { takeFetchUrlTurnTiming } from "./turn-timing-evidence";

/** A fresh Response per call: the fallback mode reads the body again. */
function proxyResponse(makeResponse: () => Response): typeof fetch {
  return Object.assign(async () => makeResponse(), {
    preconnect: fetch.preconnect,
  });
}

const rawDownloadCases: {
  primaryStatus: number;
  modes: ScrapeAttempt["mode"][];
}[] = [
  { primaryStatus: 200, modes: ["request"] },
  { primaryStatus: 500, modes: ["request", "browser"] },
  { primaryStatus: 429, modes: ["request"] },
];

it("records the phases of a successful AI scrape with no persisted tool message", async () => {
  const priorKey = agentEnv.SCRAPPEY_API_KEY;
  agentEnv.SCRAPPEY_API_KEY = "local-proxy-fixture";
  const service = FetchUrlContentRepository.getFetchUrlService();
  const fetchUrl = service.fetchUrl.bind(service);
  const target = `https://example.test/${crypto.randomUUID()}?private=fixture`;
  const fixture = proxyResponse(() =>
    Response.json(
      {
        data: "success",
        timeElapsed: 19_932,
        session: "private-fixture-session",
        solution: {
          currentUrl: target,
          response: "<main><p>Fixture page</p></main>",
          verified: true,
          statusCode: 200,
        },
      },
      { headers: { "x-request-id": "fixture-supplier-request" } },
    ),
  );
  const cache = spyOn(getStorageAdapter(), "listFilesByThread").mockResolvedValue([]);
  const scrape = spyOn(service, "fetchUrl").mockImplementation((url) =>
    fetchUrl(url, fixture),
  );
  const logger = createEndpointLogger(false, "en-US");
  const info = spyOn(logger, "info").mockImplementation(() => undefined);
  const context = rootlessToolExecutionContext();
  context.aiMessageId = crypto.randomUUID();
  const { t } = scopedTranslation.scopedT("en-US");
  try {
    expect(await FetchUrlContentRepository.fetchUrl(target, undefined, logger, t, context))
      .toMatchObject({ success: true, data: { statusCode: 200, content: "Fixture page" } });
    expect(info).toHaveBeenCalledWith(
      "[Fetch URL] AI tool returned page content",
      expect.objectContaining({
        requestedUrlTag: expect.stringMatching(/^[0-9a-f]{16}$/),
        scrapeCallerContext: expect.objectContaining({
          hasAssistantTurn: true,
          hasToolMessage: false,
        }),
        cacheLookup: expect.objectContaining({ outcome: "miss" }),
        elapsedMs: expect.any(Number),
        htmlConversionMs: expect.any(Number),
        selectionMs: expect.any(Number),
        scraperAttempts: [
          expect.objectContaining({
            mode: "browser",
            elapsedMs: expect.any(Number),
            supplierElapsedMs: 19_932,
            supplierRequestId: "fixture-supplier-request",
          }),
        ],
        returnedContentChars: 12,
      }),
    );
    expect(JSON.stringify(info.mock.calls)).not.toContain(target);
    expect(JSON.stringify(info.mock.calls)).not.toContain("private-fixture-session");
    expect(JSON.stringify(info.mock.calls)).not.toContain("Fixture page");
  } finally {
    info.mockRestore();
    scrape.mockRestore();
    cache.mockRestore();
    agentEnv.SCRAPPEY_API_KEY = priorKey;
  }
});

describe("Scrappey proxy failures", () => {
  const accessFixtures: Array<{
    body: string;
    headers: Record<string, string>;
    bodyKind: string;
    reportedReason: string | null;
    serverVendor: string | null;
    hasCfRay: boolean;
    contentTypeKind: string | null;
  }> = [
    {
      body: "Invalid API key: private-fixture",
      headers: { "content-type": "text/plain" },
      bodyKind: "text",
      reportedReason: "credential",
      serverVendor: null,
      hasCfRay: false,
      contentTypeKind: "text",
    },
    {
      body: "Insufficient credits: private-fixture",
      headers: { "content-type": "text/plain" },
      bodyKind: "text",
      reportedReason: "credits",
      serverVendor: null,
      hasCfRay: false,
      contentTypeKind: "text",
    },
    {
      body: "Domain is blocked by policy: private-fixture",
      headers: { "content-type": "text/plain", server: "cloudflare" },
      bodyKind: "text",
      reportedReason: "domain-blocked",
      serverVendor: "cloudflare",
      hasCfRay: false,
      contentTypeKind: "text",
    },
    {
      body: "error code: 1010 private-fixture",
      headers: {
        "content-type": "text/plain",
        server: "cloudflare",
        "cf-ray": "999999999999-FRA",
      },
      bodyKind: "text",
      reportedReason: "waf-or-edge",
      serverVendor: "cloudflare",
      hasCfRay: true,
      contentTypeKind: "text",
    },
    {
      body: "<html>private-fixture</html>",
      headers: { "content-type": "text/html" },
      bodyKind: "markup",
      reportedReason: null,
      serverVendor: null,
      hasCfRay: false,
      contentTypeKind: "html",
    },
  ];
  it.each(accessFixtures)("retains bounded access evidence from a Scrappey 403 $bodyKind response ($reportedReason)", async (fixture) => {
    const service = FetchUrlContentRepository.getFetchUrlService();
    const list = spyOn(getStorageAdapter(), "listFilesByThread").mockResolvedValue([]);
    let scrappeyAttempts = 0;
    const upstream: typeof fetch = Object.assign(
      async (input: RequestInfo | URL) => {
        const target = String(input);
        if (target.startsWith("https://publisher.scrappey.com/")) {
          scrappeyAttempts += 1;
          return new Response(fixture.body, { status: 403, headers: fixture.headers });
        }
        return new Response("User-agent: *\nDisallow: /\n", {
          headers: { "content-type": "text/plain" },
        });
      },
      { preconnect: fetch.preconnect },
    );
    try {
      const result = await service.fetchUrl(
        `https://example.test/${crypto.randomUUID()}`,
        upstream,
      );
      expect(result).toMatchObject({
        ok: false,
        failureStage: "proxy-status",
        upstreamStatus: 403,
        isCallerError: false,
        directLane: expect.objectContaining({ outcome: "robots-disallowed" }),
        scraperAttempts: [expect.objectContaining({
          providerStepEvidence: expect.objectContaining({
            supplierAccessRefusal: {
              bodyKind: fixture.bodyKind,
              reportedReason: fixture.reportedReason,
              serverVendor: fixture.serverVendor,
              hasCfRay: fixture.hasCfRay,
              contentTypeKind: fixture.contentTypeKind,
            },
          }),
        })],
      });
      expect(scrappeyAttempts).toBe(1);
      expect(JSON.stringify(result)).not.toContain("private-fixture");
    } finally {
      list.mockRestore();
    }
  });

  it("recovers via the direct lane when Scrappey returns a supplier HTTP 403 without retrying the second Scrappey lane", async () => {
    const apiKey = agentEnv.SCRAPPEY_API_KEY;
    agentEnv.SCRAPPEY_API_KEY = "local-proxy-fixture";
    const service = FetchUrlContentRepository.getFetchUrlService();
    const fetchUrl = service.fetchUrl.bind(service);
    const origin = `https://direct-403-${crypto.randomUUID()}.test`;
    const url = `${origin}/article`;
    const calls: string[] = [];
    const fixture: typeof fetch = Object.assign(
      async (input: RequestInfo | URL) => {
        const target = String(input);
        if (target.startsWith("https://publisher.scrappey.com/")) {
          calls.push("scrappey");
          return new Response(
            "You do not have enough balance to process this request on your Scrappey account.",
            { status: 403, headers: { "content-type": "text/html" } },
          );
        }
        if (target === `${origin}/robots.txt`) {
          calls.push("robots");
          return new Response("User-agent: *\nAllow: /\n", {
            headers: { "content-type": "text/plain" },
          });
        }
        calls.push("direct");
        return new Response("<main><p>Recovered directly after supplier 403</p></main>", {
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      },
      { preconnect: fetch.preconnect },
    );
    const scrape = spyOn(service, "fetchUrl").mockImplementation((target) =>
      fetchUrl(target, fixture),
    );
    const list = spyOn(getStorageAdapter(), "listFilesByThread").mockResolvedValue([]);
    const upload = spyOn(getStorageAdapter(), "uploadFile").mockImplementation(() =>
      Promise.reject(new Error("Fixture cache disabled")),
    );
    const logger = createEndpointLogger(false, "en-US");
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const { t } = scopedTranslation.scopedT("en-US");
    const context = rootlessToolExecutionContext();
    context.callerToolCallId = "direct-recovery-403";
    try {
      const result = await FetchUrlContentRepository.fetchUrl(
        url,
        undefined,
        logger,
        t,
        context,
      );
      expect(result).toMatchObject({
        success: true,
        data: {
          statusCode: 200,
          content: "Recovered directly after supplier 403",
        },
      });
      expect(calls).toEqual(["scrappey", "robots", "direct"]);
      expect(error).toHaveBeenCalledTimes(1);
      expect(error).toHaveBeenCalledWith(
        "Fetch URL error",
        expect.objectContaining({
          provider: "scrappey",
          recovered: true,
          recoveredBy: "direct",
          failureStage: "proxy-status",
          upstreamStatus: 403,
        }),
      );
      expect(info).toHaveBeenCalledWith(
        OperationalOutcome.FETCH_DIRECT,
        expect.objectContaining({
          directLane: expect.objectContaining({
            outcome: "recovered",
            status: 200,
          }),
        }),
      );
    } finally {
      error.mockRestore();
      info.mockRestore();
      list.mockRestore();
      upload.mockRestore();
      scrape.mockRestore();
      agentEnv.SCRAPPEY_API_KEY = apiKey;
    }
  });

  it.each([
    { statusCode: 401, proxyStatus: 200, failureStage: "proxy-result" },
    { statusCode: 403, proxyStatus: 200, failureStage: "proxy-result" },
    { statusCode: 404, proxyStatus: 500, failureStage: "proxy-status" },
  ])("reuses the verified exact-URL $statusCode lane after browser proxy authentication fails", async ({
    statusCode,
    proxyStatus,
    failureStage,
  }) => {
    const service = FetchUrlContentRepository.getFetchUrlService();
    const list = spyOn(getStorageAdapter(), "listFilesByThread").mockResolvedValue(
      [],
    );
    const url = `https://example.test/${crypto.randomUUID()}?view=full`;
    let attempts = 0;
    const fixture = proxyResponse(() => {
      attempts++;
      return attempts === 1
        ? Response.json(
            {
              data: proxyStatus === 200 ? "success" : "error",
              error: proxyStatus === 200 ? undefined : "CODE-0050",
              solution: {
                currentUrl: url,
                response: "<p>Proxy authentication required</p>",
                verified: proxyStatus === 200,
                statusCode: 407,
              },
            },
            { status: proxyStatus },
          )
        : Response.json({
            data: "success",
            solution: {
              currentUrl: url,
              response: "<p>The target refused the request</p>",
              statusCode,
              verified: true,
            },
          });
    });
    try {
      expect(await service.fetchUrl(url, fixture)).toMatchObject({
        ok: false,
        targetStatusCode: statusCode,
        requestModePreference: { prior: "absent", saved: true },
        scraperAttempts: [
          { mode: "browser", failureStage, targetStatusCode: 407 },
          { mode: "request", targetStatusCode: statusCode },
        ],
      });
      expect(await service.fetchUrl(url, fixture)).toMatchObject({
        ok: false,
        targetStatusCode: statusCode,
        requestModePreference: { prior: "active", saved: false },
        scraperAttempts: [{ mode: "request", targetStatusCode: statusCode }],
      });
      expect(attempts).toBe(3);
    } finally {
      list.mockRestore();
    }
  });

  it.each([
    { statusCode: 401, destination: "same-url", save: true },
    { statusCode: 401, destination: "different-path", save: false },
    { statusCode: 403, destination: "same-url", save: true },
    { statusCode: 403, destination: "different-path", save: false },
    { statusCode: 404, destination: "same-url", save: true },
    { statusCode: 404, destination: "different-path", save: true },
    { statusCode: 404, destination: "different-path-with-query", save: false },
    { statusCode: 404, destination: "different-query", save: false },
    { statusCode: 404, destination: "different-origin", save: false },
    { statusCode: 429, destination: "same-url", save: true },
    { statusCode: 429, destination: "different-path", save: false },
  ])(
    "saves request mode ($save) after a browser timeout and HTTP $statusCode at $destination",
    async ({ statusCode, destination, save }) => {
      const service = FetchUrlContentRepository.getFetchUrlService();
      const list = spyOn(
        getStorageAdapter(),
        "listFilesByThread",
      ).mockResolvedValue([]);
      const deadline = new DOMException("Fixture deadline", "TimeoutError");
      const timeout = spyOn(AbortSignal, "timeout").mockImplementationOnce(() =>
        AbortSignal.abort(deadline),
      );
      const path = crypto.randomUUID();
      const base = `https://example.test/${path}`;
      const hasQuery =
        destination === "different-path-with-query" ||
        destination === "different-query";
      const url = hasQuery ? `${base}?view=full` : base;
      const destinations = {
        "same-url": url,
        "different-path": "https://example.test/not-found",
        "different-path-with-query": "https://example.test/not-found?view=full",
        "different-query": `${base}?view=summary`,
        "different-origin": `https://other.example.test/${path}`,
      };
      const modes: ScrapeAttempt["mode"][] = [];
      const fixture = Object.assign(
        async (
          ...[, init]: [input: RequestInfo | URL, init?: RequestInit]
        ): Promise<Response> => {
          modes.push(
            typeof init?.body === "string" &&
              init.body.includes('"requestType"')
              ? "request"
              : "browser",
          );
          if (init?.signal?.aborted) {
            return Promise.reject(deadline);
          }
          return Response.json({
            data: "success",
            solution: {
              currentUrl: destinations[destination],
              response: "<p>The target refused the request</p>",
              statusCode,
              verified: true,
            },
          });
        },
        { preconnect: fetch.preconnect },
      );
      try {
        expect(await service.fetchUrl(url, fixture)).toMatchObject({
          ok: false,
          targetStatusCode: statusCode,
          requestModePreference: { prior: "absent", saved: save },
        });
        expect(await service.fetchUrl(url, fixture)).toMatchObject({
          ok: false,
          targetStatusCode: statusCode,
          requestModePreference: {
            prior: save ? "active" : "absent",
            saved: false,
          },
        });
        expect(await service.fetchUrl(url, fixture)).toMatchObject({
          ok: false,
          targetStatusCode: statusCode,
        });
        const expectedModes: ScrapeAttempt["mode"][] = save
          ? ["browser", "request", "request", "request"]
          : ["browser", "request", "browser", "browser"];
        expect(modes).toEqual(expectedModes);
      } finally {
        timeout.mockRestore();
        list.mockRestore();
      }
    },
  );

  it("returns an unbilled 204 and reuses the request route that verified it", async () => {
    const apiKey = agentEnv.SCRAPPEY_API_KEY;
    agentEnv.SCRAPPEY_API_KEY = "local-proxy-fixture";
    const service = FetchUrlContentRepository.getFetchUrlService();
    const list = spyOn(
      getStorageAdapter(),
      "listFilesByThread",
    ).mockResolvedValue([]);
    const fetchUrl = service.fetchUrl.bind(service);
    const url = `https://example.test/${crypto.randomUUID()}`;
    const modes: ScrapeAttempt["mode"][] = [];
    const fixture: typeof fetch = Object.assign(
      async (...[, init]: [input: RequestInfo | URL, init?: RequestInit]) => {
        const requestMode =
          typeof init?.body === "string" && init.body.includes('"requestType"');
        modes.push(requestMode ? "request" : "browser");
        return requestMode
          ? Response.json({
              data: "success",
              solution: { currentUrl: url, statusCode: 204, verified: true },
            })
          : Response.json(
              {
                data: "error",
                error: "CODE-0021",
                solution: { statusCode: 204, verified: false },
              },
              { status: 500 },
            );
      },
      { preconnect: fetch.preconnect },
    );
    const scrape = spyOn(service, "fetchUrl").mockImplementation((input) =>
      fetchUrl(input, fixture),
    );
    const logger = createEndpointLogger(false, "en-US");
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    const { t } = scopedTranslation.scopedT("en-US");
    try {
      for (let call = 0; call < 3; call++) {
        const result = await FetchUrlContentRepository.fetchUrl(
          url,
          undefined,
          logger,
          t,
          rootlessToolExecutionContext(),
        );
        expect(result).toMatchObject({
          success: true,
          isErrorResponse: true,
          data: {
            fetchedUrl: url,
            statusCode: 204,
            content: "",
            message: expect.stringContaining("returned no content"),
          },
        });
      }
      expect(modes).toEqual(["browser", "request", "request", "request"]);
      expect(info).toHaveBeenCalledTimes(3);
      expect(info).toHaveBeenCalledWith(
        OperationalOutcome.FETCH_NO_CONTENT,
        expect.objectContaining({
          phases: [
            expect.objectContaining({ failureStage: "target-no-content" }),
          ],
        }),
      );
      // The browser lane reported the same 204 that request mode verified
      // (prod cdwnc1): the site's own answer, not a supplier fault. The
      // outcome row keeps the browser phase.
      expect(error).not.toHaveBeenCalled();
      expect(info).toHaveBeenCalledWith(
        OperationalOutcome.FETCH_NO_CONTENT,
        expect.objectContaining({
          phases: [
            expect.objectContaining({
              mode: "browser",
              proxyErrorCode: "CODE-0021",
              targetStatusCode: 204,
            }),
            expect.objectContaining({ failureStage: "target-no-content" }),
          ],
        }),
      );
    } finally {
      error.mockRestore();
      info.mockRestore();
      scrape.mockRestore();
      list.mockRestore();
      agentEnv.SCRAPPEY_API_KEY = apiKey;
    }
  });

  it.each(rawDownloadCases)("starts raw GitHub downloads in request mode after HTTP $primaryStatus", async ({
    primaryStatus,
    modes,
  }) => {
    const requests: ScrapeAttempt["mode"][] = [];
    const fixture = Object.assign(
      async (
        ...[, init]: [input: RequestInfo | URL, init?: RequestInit]
      ): Promise<Response> => {
        requests.push(
          typeof init?.body === "string" && init.body.includes('"requestType"')
            ? "request"
            : "browser",
        );
        const status = requests.length === 1 ? primaryStatus : 200;
        return Response.json(
          status === 200
            ? {
                solution: {
                  response: "<pre>Saved raw file</pre>",
                  statusCode: 200,
                  verified: true,
                },
              }
            : { data: "error", solution: { verified: false } },
          { status },
        );
      },
      { preconnect: fetch.preconnect },
    );

    const result =
      await FetchUrlContentRepository.getFetchUrlService().fetchRawHtml(
        "https://raw.githubusercontent.com/example/project/main/readme.md",
        fixture,
      );
    expect(requests).toEqual(modes);
    expect(result.ok).toBe(primaryStatus !== 429);
    expect(result.scraperAttempts?.map(({ mode }) => mode) ?? []).toEqual(modes);
  });

  it("decodes a large successful proxy envelope off the request thread", async () => {
    const html = "<p>Saved page</p>".repeat(8_000);
    const service = FetchUrlContentRepository.getFetchUrlService();
    const result = await service.fetchRawHtml(
      "https://example.test",
      proxyResponse(() =>
        Response.json({
          data: "success",
          solution: {
            response: html,
            verified: true,
            statusCode: 200,
          },
        }),
      ),
    );
    expect(result).toMatchObject({
      ok: true,
      data: { html, statusCode: 200, currentUrl: "https://example.test" },
      scraperAttempts: [
        {
          mode: "browser",
          proxyBodyRead: "complete",
          decodeMode: "worker",
          decodeMs: expect.any(Number),
          decodeWorkerEvidence: {
            outcome: "complete",
            queueMs: expect.any(Number),
            workerMs: expect.any(Number),
          },
        },
      ],
    });
  });

  it.each([
    { failure: "header deadline", stage: "proxy-headers" },
    { failure: "body deadline", stage: "proxy-body" },
    { failure: "missing target status", stage: "proxy-body" },
    { failure: "proxy authentication", stage: "proxy-result" },
    { failure: "supplier CODE-0059", stage: "proxy-status" },
    { failure: "unverified CODE-0002", stage: "proxy-result" },
    { failure: "supplier CODE-0019", stage: "proxy-status" },
  ])("tries request mode first for an exact URL after recovery from $failure", async ({
    failure,
    stage,
  }) => {
    const service = FetchUrlContentRepository.getFetchUrlService();
    const storage = getStorageAdapter();
    const list = spyOn(storage, "listFilesByThread").mockResolvedValue([]);
    const write = spyOn(storage, "uploadFile").mockImplementation(() =>
      Promise.reject(new Error("Fixture cache disabled")),
    );
    const deadline = new DOMException("Fixture deadline", "TimeoutError");
    const bodyDeadline = new AbortController();
    const timeout = spyOn(AbortSignal, "timeout");
    if (failure === "header deadline") {
      timeout.mockImplementationOnce(() => AbortSignal.abort(deadline));
    } else if (failure === "body deadline") {
      timeout.mockImplementationOnce(() => bodyDeadline.signal);
    }
    const expiresAfterMs = 5 * 60 * 1000 + 1;
    let now = Date.now();
    const clock = spyOn(Date, "now").mockImplementation(() => now);
    const url = `https://example.test/${crypto.randomUUID()}?view=full`;
    const modes: ScrapeAttempt["mode"][] = [];
    const fixture = Object.assign(
      async (
        ...[, init]: [input: RequestInfo | URL, init?: RequestInit]
      ): Promise<Response> => {
        modes.push(
          typeof init?.body === "string" && init.body.includes('"requestType"')
            ? "request"
            : "browser",
        );
        if (init?.signal?.aborted) {
          return Promise.reject(deadline);
        }
        if (modes.length === 1) {
          if (failure === "body deadline") {
            return new Response(
              new ReadableStream({
                pull(controller): void {
                  bodyDeadline.abort(deadline);
                  controller.error(deadline);
                },
              }),
            );
          }
          if (failure === "supplier CODE-0059") {
            return Response.json(
              {
                data: "error",
                error: "CODE-0059",
                solution: { verified: false, statusCode: 407 },
              },
              { status: 500 },
            );
          }
          if (failure === "unverified CODE-0002") {
            return Response.json({
              data: "error",
              error: "CODE-0002",
              solution: { verified: false },
            });
          }
          if (failure === "supplier CODE-0019") {
            return Response.json(
              { data: "error", error: "CODE-0019" },
              { status: 500 },
            );
          }
          return Response.json({
            data: "success",
            solution: {
              currentUrl: url,
              response: "<p>Not a verified target page</p>",
              statusCode: failure === "proxy authentication" ? 407 : undefined,
              verified: true,
            },
          });
        }
        if (modes.length === 4) {
          return Response.json({ data: "error" }, { status: 500 });
        }
        return Response.json({
          data: "success",
          solution: {
            currentUrl: url,
            response: "<p>Recovered fixture page</p>",
            statusCode: 200,
            verified: true,
          },
        });
      },
      { preconnect: fetch.preconnect },
    );
    try {
      expect(await service.fetchUrl(url, fixture)).toMatchObject({
        ok: true,
        requestModePreference: { prior: "absent", saved: true },
        scraperAttempts: [
          { mode: "browser", failureStage: stage },
          { mode: "request", ok: true },
        ],
      });
      const cacheReadsAfterRecovery = list.mock.calls.length;
      expect(cacheReadsAfterRecovery).toBe(1);
      const cachePrefix = list.mock.calls[0]?.[1]?.fileIdPrefix;
      expect(cachePrefix).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-$/);
      expect(write).toHaveBeenCalledWith(
        expect.any(Buffer),
        expect.objectContaining({ fileIdPrefix: cachePrefix }),
      );
      expect(await service.fetchUrl(url, fixture)).toMatchObject({
        ok: true,
        cacheLookup: { outcome: "hit", source: "memory" },
        data: { content: "Recovered fixture page" },
      });
      expect(list).toHaveBeenCalledTimes(cacheReadsAfterRecovery);
      expect(
        await service.fetchUrl(url.replace("?view=full", "?view=summary"), fixture),
      ).toMatchObject({ ok: true, scraperAttempts: [{ mode: "browser" }] });
      now += expiresAfterMs;
      expect(await service.fetchUrl(url, fixture)).toMatchObject({
        ok: true,
        requestModePreference: {
          prior: "active",
          saved: false,
          remainingMsAtStart: expect.any(Number),
          retiredBy: "preferred-request-failed",
        },
        scraperAttempts: [
          { mode: "request", upstreamStatus: 500 },
          { mode: "browser", ok: true },
        ],
      });
      now += expiresAfterMs;
      expect(await service.fetchUrl(url, fixture)).toMatchObject({
        ok: true,
        scraperAttempts: [{ mode: "browser" }],
      });
      expect(modes).toEqual([
        "browser",
        "request",
        "browser",
        "request",
        "browser",
        "browser",
      ]);
    } finally {
      clock.mockRestore();
      timeout.mockRestore();
      write.mockRestore();
      list.mockRestore();
    }
  });

  it("preserves the fallback and diagnostics for malformed large JSON", async () => {
    let calls = 0;
    const service = FetchUrlContentRepository.getFetchUrlService();
    const result = await service.fetchRawHtml(
      "https://example.test",
      proxyResponse(() =>
        ++calls === 1
          ? new Response(`{"solution":"${"x".repeat(80_000)}`)
          : Response.json({
              solution: { response: "<p>Recovered page</p>", statusCode: 200 },
            }),
      ),
    );
    expect(result).toMatchObject({
      ok: true,
      data: { html: "<p>Recovered page</p>" },
      scraperAttempts: [
        { mode: "browser", proxyBodyRead: "invalid-json", decodeMode: "worker" },
        { mode: "request", proxyBodyRead: "complete", decodeMode: "inline" },
      ],
    });
  });

  it("distinguishes missing and differently encoded target statuses", async () => {
    const service = FetchUrlContentRepository.getFetchUrlService();
    let attempts = 0;
    const result = await service.fetchRawHtml(
      "https://example.test",
      proxyResponse(() =>
        Response.json({
          data: "success",
          solution: {
            response: "Saved fixture body",
            verified: true,
            statusCode: ++attempts === 1 ? undefined : "200",
          },
        }),
      ),
    );

    // The request lane could not report a verified status either, so the
    // verified browser page without a status is the answer (prod KJUjRJn0).
    // It is the browser lane's page, not a request-mode recovery.
    expect(result).toMatchObject({
      ok: true,
      statuslessPageMode: "browser",
      data: { html: "Saved fixture body", statusCode: 200 },
      scraperAttempts: [
        {
          mode: "browser",
          ok: false,
          invalidTargetStatusShape: "missing",
          solutionVerified: true,
        },
        { mode: "request", ok: false, invalidTargetStatusShape: "numeric-string" },
      ],
    });
    // The page never rides along in the attempt log rows.
    expect(JSON.stringify(result.scraperAttempts)).not.toContain(
      "Saved fixture body",
    );
  });

  it("keeps a verified statusless browser page only when the request lane cannot verify a status", async () => {
    const service = FetchUrlContentRepository.getFetchUrlService();
    let attempts = 0;
    const result = await service.fetchRawHtml(
      "https://example.test/missing",
      proxyResponse(() =>
        Response.json({
          data: "success",
          solution: {
            response: "Site error page",
            verified: true,
            statusCode: ++attempts === 1 ? undefined : 404,
            currentUrl: "https://example.test/missing",
          },
        }),
      ),
    );

    // The request lane's verified 404 stands over the assumed 200 (raw HTML
    // callers get the site's error page with its real status).
    expect(result).toMatchObject({
      ok: true,
      data: { html: "Site error page", statusCode: 404 },
    });
  });

  it("retains the proxy HTTP status and reported target status", async () => {
    const service = FetchUrlContentRepository.getFetchUrlService();
    const result = await service.fetchRawHtml(
      "https://example.test",
      proxyResponse(() =>
        Response.json(
          { status: "success", solution: { statusCode: 407, verified: false } },
          { status: 500 },
        ),
      ),
    );

    expect(result).toMatchObject({
      ok: false,
      upstreamStatus: 500,
      targetStatusCode: 407,
      solutionVerified: false,
      proxyBodyRead: "complete",
      failureStage: "proxy-status",
    });
  });

  it("keeps the failed stage evidence when the next mode succeeds", async () => {
    let calls = 0;
    const result =
      await FetchUrlContentRepository.getFetchUrlService().fetchRawHtml(
        "https://example.test",
        proxyResponse(() =>
          ++calls === 1
            ? Response.json(
                { solution: { statusCode: 407, verified: false } },
                { status: 500 },
              )
            : Response.json({
                solution: {
                  statusCode: 200,
                  response: "fixture",
                  currentUrl: "https://example.test",
                },
              }),
        ),
      );
    expect(result.ok).toBe(true);
    expect(result.scraperAttempts?.[0]).toMatchObject({
      mode: "browser",
      targetStatusCode: 407,
      solutionVerified: false,
      proxyBodyRead: "complete",
      headersMs: expect.any(Number),
      bodyMs: expect.any(Number),
    });
  });

  it("recovers a missing target response once in plain-request mode", async () => {
    const bodies: string[] = [];
    const signals: Array<AbortSignal | null | undefined> = [];
    const fetchImpl = Object.assign(
      async (
        ...[, init]: [input: RequestInfo | URL, init?: RequestInit]
      ): Promise<Response> => {
        bodies.push(typeof init?.body === "string" ? init.body : "");
        signals.push(init?.signal);
        return bodies.length === 1
          ? Response.json(
              {
                solution: { verified: false, ipInfo: { city: "fixture-city" } },
              },
              { status: 500 },
            )
          : Response.json({
              solution: {
                statusCode: 200,
                currentUrl: "https://example.test",
                response: "fixture page",
              },
              timeElapsed: 11,
            });
      },
      { preconnect: fetch.preconnect },
    );
    const result =
      await FetchUrlContentRepository.getFetchUrlService().fetchRawHtml(
        "https://example.test",
        fetchImpl,
      );
    expect(result).toMatchObject({ ok: true, data: { html: "fixture page" } });
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).not.toContain("requestType");
    expect(bodies[1]).toContain('"requestType":"request"');
    // Each mode runs under its own deadline.
    expect(signals[1]).not.toBe(signals[0]);
    expect(result.scraperAttempts?.map((a) => [a.mode, a.ok])).toEqual([
      ["browser", false],
      ["request", true],
    ]);
  });

  it.each([
    { upstreamStatus: 500, failureStage: "proxy-status" },
    { upstreamStatus: 200, failureStage: "proxy-result" },
  ])(
    "recovers an unverified target 405 from Scrappey HTTP $upstreamStatus",
    async ({ upstreamStatus, failureStage }) => {
      let attempts = 0;
      const result =
        await FetchUrlContentRepository.getFetchUrlService().fetchRawHtml(
          "https://example.test",
          proxyResponse(() =>
            ++attempts === 1
              ? Response.json(
                  {
                    data: "error",
                    error: "CODE-0021 fixture provider details",
                    solution: { statusCode: 405, verified: false },
                  },
                  { status: upstreamStatus },
                )
              : Response.json({
                  data: "success",
                  solution: {
                    statusCode: 200,
                    response: "fixture page",
                    currentUrl: "https://example.test",
                    verified: true,
                  },
                }),
          ),
        );
      expect(result).toMatchObject({
        ok: true,
        data: { html: "fixture page", statusCode: 200 },
        scraperAttempts: [
          {
            mode: "browser",
            ok: false,
            upstreamStatus,
            targetStatusCode: 405,
            failureStage,
            solutionVerified: false,
            proxyErrorCode: "CODE-0021",
          },
          { mode: "request", ok: true },
        ],
      });
    },
  );

  it("reports the rejected schema field when a verified scraper response has no target status", async () => {
    let attempts = 0;
    const result =
      await FetchUrlContentRepository.getFetchUrlService().fetchRawHtml(
        "https://example.test",
        proxyResponse(() => {
          attempts++;
          return Response.json({
            data: "success",
            solution: {
              verified: true,
              response: "fixture page",
              ...(attempts === 2 ? { statusCode: 200 } : {}),
            },
          });
        }),
      );
    expect(result).toMatchObject({
      ok: true,
      data: { html: "fixture page", statusCode: 200 },
      scraperAttempts: [
        {
          mode: "browser",
          ok: false,
          failureStage: "proxy-body",
          proxyPageIssues: ["solution.statusCode"],
        },
        { mode: "request", ok: true },
      ],
    });
  });

  it("keeps the separate scraper request IDs and envelope statuses after a proxy refusal", async () => {
    let attempts = 0;
    const result =
      await FetchUrlContentRepository.getFetchUrlService().fetchRawHtml(
        "https://example.test",
        proxyResponse(() => {
          attempts++;
          return Response.json(
            {
              status: "failed",
              solution: {
                verified: false,
                ...(attempts === 1 ? { statusCode: 407 } : {}),
              },
            },
            { status: 500, headers: { "x-request-id": `scrape-${attempts}` } },
          );
        }),
      );
    expect(result.scraperAttempts).toMatchObject([
      {
        mode: "browser",
        proxyRequestId: "scrape-1",
        proxyBodyStatus: "failed",
        targetStatusCode: 407,
      },
      {
        mode: "request",
        proxyRequestId: "scrape-2",
        proxyBodyStatus: "failed",
        solutionVerified: false,
      },
    ]);
  });

  it("retries an HTTP 200 Scrappey failure and correlates both provider sessions", async () => {
    const failedSession = "a38acee2-c175-40ef-a2e8-26c886b1e1b2";
    const servedSession = "c31d8154-0d23-4f49-b5d7-99b1d109865b";
    let calls = 0;
    const result =
      await FetchUrlContentRepository.getFetchUrlService().fetchRawHtml(
        "https://example.test/page",
        proxyResponse(() => {
          calls++;
          return calls === 1
            ? Response.json(
                {
                  data: "error",
                  error: "CODE-0010 fixture provider details",
                  session: failedSession,
                  timeElapsed: 4100,
                  solution: {
                    verified: false,
                    statusCode: 200,
                    response: "<p>fixture verification page</p>",
                  },
                },
                { headers: { "cf-ray": "947fb8313e8fd6db-IAD" } },
              )
            : Response.json({
                data: "success",
                session: servedSession,
                timeElapsed: 800,
                solution: {
                  verified: true,
                  statusCode: 200,
                  response: "<p>fixture page</p>",
                },
              });
        }),
      );
    expect(result).toMatchObject({
      ok: true,
      data: {
        currentUrl: "https://example.test/page",
        html: "<p>fixture page</p>",
      },
    });
    expect(result.scraperAttempts).toMatchObject([
      {
        mode: "browser",
        ok: false,
        startedAt: expect.any(String),
        upstreamStatus: 200,
        failureStage: "proxy-result",
        proxyEdgeRequestId: "947fb8313e8fd6db-IAD",
        proxySessionId: failedSession,
        proxyBodyStatus: "error",
        proxyErrorCode: "CODE-0010",
        proxyReportedElapsedMs: 4100,
        solutionVerified: false,
      },
      {
        mode: "request",
        ok: true,
        startedAt: expect.any(String),
        upstreamStatus: 200,
        proxySessionId: servedSession,
        proxyBodyStatus: "success",
        proxyReportedElapsedMs: 800,
      },
    ]);
    const phases = JSON.stringify(result.scraperAttempts);
    expect(phases).not.toContain("fixture provider details");
    expect(phases).not.toContain("fixture verification page");
  });

  it("keeps the submitted command and bounded supplier error clues when both lanes return 500", async () => {
    let attempts = 0;
    const fetchImpl = Object.assign(
      async (...[, init]: [input: RequestInfo | URL, init?: RequestInit]) => {
        attempts++;
        const requestMode = attempts === 2;
        const requestBody: { cmd?: string; requestType?: string } = JSON.parse(
          String(init?.body),
        );
        expect(requestBody).toMatchObject({ cmd: "request.get" });
        expect(requestBody.requestType).toBe(
          requestMode ? "request" : undefined,
        );
        return Response.json(
          {
            data: "error",
            error: requestMode
              ? "CODE-0004 Invalid cmd command. private fixture"
              : "CODE-0059 Proxy connection reset. private fixture",
            solution: {
              verified: false,
              ...(requestMode ? {} : { statusCode: 407 }),
            },
          },
          { status: 500 },
        );
      },
      { preconnect: fetch.preconnect },
    );
    const result =
      await FetchUrlContentRepository.getFetchUrlService().fetchRawHtml(
        "https://example.test/fixture",
        fetchImpl,
      );

    expect(result.ok).toBe(false);
    expect(attempts).toBe(2);
    expect(result.scraperAttempts).toMatchObject([
      {
        failureStage: "proxy-status",
        proxyErrorCode: "CODE-0059",
        providerStepEvidence: {
          command: "request.get",
          requestTypeField: "omitted",
          supplierRedirected: false,
          supplierError: {
            form: "text",
            mentionsProxy: true,
            networkHint: "reset",
            reportsInvalidCommand: false,
          },
        },
      },
      {
        failureStage: "proxy-status",
        proxyErrorCode: "CODE-0004",
        providerStepEvidence: {
          command: "request.get",
          requestTypeField: "request",
          supplierRedirected: false,
          supplierError: {
            form: "text",
            mentionsProxy: false,
            networkHint: null,
            reportsInvalidCommand: true,
          },
        },
      },
    ]);
    expect(JSON.stringify(result.scraperAttempts)).not.toContain(
      "private fixture",
    );
  });

  it("keeps a Bun socket code when no scraper headers arrived", async () => {
    const result =
      await FetchUrlContentRepository.getFetchUrlService().fetchRawHtml(
        "https://example.test",
        Object.assign(
          () =>
            Promise.reject(
              Object.assign(
                new Error(
                  "connection reset: https://example.test/?key=fixture",
                ),
                {
                  code: "ECONNRESET",
                  syscall: "read",
                },
              ),
            ),
          { preconnect: fetch.preconnect },
        ),
      );
    const transportFailure = {
      failureStage: "proxy-headers",
      transportErrorName: "Error",
      transportCode: "ECONNRESET",
      transportSyscall: "read",
      deadlineFired: false,
    };
    expect(result.scraperAttempts).toMatchObject([
      transportFailure,
      transportFailure,
    ]);
    expect(JSON.stringify(result)).not.toContain("key=fixture");
  });

  it("falls back to plain-request mode when the browser run sends no headers", async () => {
    const bodies: string[] = [];
    const fetchImpl = Object.assign(
      async (
        ...[, init]: [input: RequestInfo | URL, init?: RequestInit]
      ): Promise<Response> => {
        bodies.push(typeof init?.body === "string" ? init.body : "");
        if (bodies.length === 1) {
          return Promise.reject(
            new DOMException("The operation timed out.", "TimeoutError"),
          );
        }
        return Response.json({
          solution: {
            statusCode: 200,
            currentUrl: "https://example.test/repo",
            response: "<p>fixture repo</p>",
          },
          timeElapsed: 900,
        });
      },
      { preconnect: fetch.preconnect },
    );
    const result =
      await FetchUrlContentRepository.getFetchUrlService().fetchRawHtml(
        "https://example.test/repo",
        fetchImpl,
      );
    expect(result.ok).toBe(true);
    expect(result.scraperAttempts?.[0]).toMatchObject({
      mode: "browser",
      ok: false,
      failureStage: "proxy-headers",
      transportErrorName: "TimeoutError",
      deadlineFired: false,
    });
    expect(result.scraperAttempts?.[0]?.deadlineAbortMs).toBeUndefined();
    expect(bodies[1]).toContain('"requestType":"request"');
  });

  it("records deadline delivery and peer headers when a scraper attempt provides no headers", async () => {
    const deadline = new AbortController();
    const timeout = spyOn(AbortSignal, "timeout").mockReturnValueOnce(
      deadline.signal,
    );
    // The first browser call carries the mocked deadline (combined with the
    // hedge cancel signal), so it is the one that hangs.
    let calls = 0;
    const fetchImpl = Object.assign(
      () => {
        if (calls++ === 0) {
          const { promise, reject } = Promise.withResolvers<Response>();
          deadline.signal.addEventListener(
            "abort",
            () => reject(new DOMException("fixture deadline", "TimeoutError")),
            { once: true },
          );
          return promise;
        }
        return Promise.resolve(
          Response.json({
            data: "success",
            solution: { statusCode: 200, response: "<p>fixture page</p>" },
          }),
        );
      },
      { preconnect: fetch.preconnect },
    );
    const service = FetchUrlContentRepository.getFetchUrlService();
    try {
      const waiting = service.fetchRawHtml(
        "https://example.test/first",
        fetchImpl,
      );
      const overlapping = await service.fetchRawHtml(
        "https://example.test/second",
        fetchImpl,
      );
      deadline.abort();
      const result = await waiting;

      expect(overlapping.scraperAttempts).toMatchObject([
        { ok: true, otherAttemptsAtStart: 1, otherAttemptsAtFinish: 1 },
      ]);
      expect(result.scraperAttempts).toMatchObject([
        {
          ok: false,
          mode: "browser",
          failureStage: "proxy-headers",
          transportErrorName: "TimeoutError",
          deadlineFired: true,
          deadlineAbortMs: expect.any(Number),
          otherAttemptsAtStart: 0,
          otherAttemptsAtFinish: 0,
          providerStepEvidence: {
            peerHeadersDuringAttempt: { browser: 1, request: 0 },
          },
        },
        { ok: true, mode: "request", otherAttemptsAtStart: 0 },
      ]);
      expect(JSON.stringify(result.scraperAttempts)).not.toContain(
        "fixture deadline",
      );
    } finally {
      deadline.abort();
      timeout.mockRestore();
    }
  });

  it("reports a timeout on both modes as one timeout failure with both phases", async () => {
    const fetchImpl = Object.assign(
      (): Promise<Response> =>
        Promise.reject(
          new DOMException("The operation timed out.", "TimeoutError"),
        ),
      { preconnect: fetch.preconnect },
    );
    const result =
      await FetchUrlContentRepository.getFetchUrlService().fetchRawHtml(
        "https://example.test/slow",
        fetchImpl,
      );
    expect(result).toMatchObject({
      ok: false,
      isTimeout: true,
      failureStage: "proxy-headers",
    });
    expect(result.scraperAttempts?.map((a) => a.mode)).toEqual([
      "browser",
      "request",
    ]);
  });

  it.each([521, 522])(
    "rejects target HTTP %i even when request mode returns HTML in a successful proxy response",
    async (targetStatusCode) => {
      let attempts = 0;
      const result =
        await FetchUrlContentRepository.getFetchUrlService().fetchUrl(
          "https://example.test",
          proxyResponse(() => {
            attempts++;
            return attempts === 1
              ? Response.json(
                  { solution: { statusCode: 407 } },
                  { status: 500 },
                )
              : Response.json(
                  {
                    solution: {
                      statusCode: targetStatusCode,
                      response: "<p>Gateway error</p>",
                    },
                  },
                  { headers: { "x-request-id": "request-mode-fixture" } },
                );
          }),
        );

      expect(result).toMatchObject({
        ok: false,
        upstreamStatus: 200,
        targetStatusCode,
        failureStage: "target-status",
        proxyRequestId: "request-mode-fixture",
      });
      expect(result.scraperAttempts).toMatchObject([
        { mode: "browser", ok: false, targetStatusCode: 407 },
        { mode: "request", ok: false, targetStatusCode },
      ]);
    },
  );

  it("records a target 403 as a refusal and skips the second scrape", async () => {
    let attempts = 0;
    const result =
      await FetchUrlContentRepository.getFetchUrlService().fetchRawHtml(
        "https://example.test",
        proxyResponse(() => {
          attempts++;
          return Response.json({ solution: { statusCode: 403 } });
        }),
      );

    expect(attempts).toBe(1);
    expect(result).toMatchObject({
      ok: false,
      targetStatusCode: 403,
      failureStage: "target-status",
    });
  });

  it.each([
    {
      statusCode: 400,
      verified: true,
      detail: "The site rejected the request",
    },
    {
      statusCode: 401,
      verified: true,
      detail: "Use a public link to the content",
    },
    { statusCode: 403, verified: true, detail: "The site denied access" },
    {
      statusCode: 404,
      verified: true,
      detail: "The site could not find this page",
    },
    {
      statusCode: 405,
      verified: true,
      detail: "The site rejected the GET request",
    },
  ])(
    "explains target HTTP $statusCode (verified: $verified) in the tool response",
    async ({ statusCode, verified, detail }) => {
      const apiKey = agentEnv.SCRAPPEY_API_KEY;
      agentEnv.SCRAPPEY_API_KEY = "local-proxy-fixture";
      const service = FetchUrlContentRepository.getFetchUrlService();
      const fetchUrl = service.fetchUrl.bind(service);
      let scrapes = 0;
      const fixture = proxyResponse(() => {
        scrapes++;
        return Response.json({
          data: "success",
          solution: {
            statusCode,
            verified,
            response: "fixture body",
            currentUrl:
              "https://example.test/private-landing?value=landing-fixture",
          },
        });
      });
      const serviceSpy = spyOn(service, "fetchUrl").mockImplementation((url) =>
        fetchUrl(url, fixture),
      );
      const logger = createEndpointLogger(false, "en-US");
      const reportOutcome = spyOn(logger, "info").mockImplementation(
        () => undefined,
      );
      const reportError = spyOn(logger, "error").mockImplementation(
        () => undefined,
      );
      const { t } = scopedTranslation.scopedT("en-US");
      try {
        const result = await FetchUrlContentRepository.fetchUrl(
          `https://example.test/${crypto.randomUUID()}/private-request?value=request-fixture`,
          undefined,
          logger,
          t,
          rootlessToolExecutionContext(),
        );

        expect(result).toMatchObject({
          success: true,
          isErrorResponse: true,
          data: {
            message: expect.stringContaining(detail),
            statusCode,
            content: "",
          },
        });
        expect(reportError).not.toHaveBeenCalled();
        expect(reportOutcome).toHaveBeenCalledWith(
          "[Fetch URL] Site returned a refusal",
          expect.objectContaining({
            failureStage: "target-status",
            upstreamStatus: 200,
            targetStatusCode: statusCode,
            solutionVerified: verified,
            requestedPathTag: expect.stringMatching(/^[0-9a-f]{16}$/),
            scrapeCallerContext: {
              hasAssistantTurn: false,
              hasToolMessage: false,
              assistantTurnTag: null,
              toolMessageTag: null,
              headless: true,
              relayReceiver: false,
              subAgent: false,
            },
            phases: [
              expect.objectContaining({
                targetUrlEvidence: verified
                  ? {
                      reportedRelation: "different-path",
                      requestedPathDepth: 2,
                      requestedPathTag: expect.stringMatching(/^[0-9a-f]{16}$/),
                      requestedHasQuery: true,
                    }
                  : undefined,
              }),
            ],
          }),
        );
        const recordedOutcome = JSON.stringify(reportOutcome.mock.calls);
        expect(recordedOutcome).not.toContain("private-request");
        expect(recordedOutcome).not.toContain("private-landing");
        expect(recordedOutcome).not.toContain("request-fixture");
        expect(recordedOutcome).not.toContain("landing-fixture");
        expect(scrapes).toBe(1);
      } finally {
        reportOutcome.mockRestore();
        reportError.mockRestore();
        serviceSpy.mockRestore();
        agentEnv.SCRAPPEY_API_KEY = apiKey;
      }
    },
  );

  it.each([
    { statusCode: 404, detail: "could not find this page" },
    { statusCode: 500, detail: "Try another source or retry later" },
    { statusCode: 503, detail: "Try another source or retry later" },
    { statusCode: 502, detail: "Try another source or retry later" },
    { statusCode: 504, detail: "Try another source or retry later" },
    { statusCode: 451, detail: "Try another source or retry later" },
    { statusCode: 565, detail: "Try another source or retry later" },
    { statusCode: 522, detail: "timed out" },
    { statusCode: 404, detail: "could not find this page", proxyAuth: true },
    { statusCode: 429, detail: "Try another source or retry later", proxyAuth: true },
  ])(
    "returns a verified fallback $statusCode and still reports the browser failure",
    async ({ detail, statusCode, proxyAuth }) => {
      const apiKey = agentEnv.SCRAPPEY_API_KEY;
      agentEnv.SCRAPPEY_API_KEY = "local-proxy-fixture";
      const service = FetchUrlContentRepository.getFetchUrlService();
      const fetchUrl = service.fetchUrl.bind(service);
      let attempts = 0;
      const fixture: typeof fetch = Object.assign(
        async () => {
          if (++attempts === 1) {
            if (proxyAuth) {
              return Response.json(
                {
                  data: "error",
                  error: "CODE-0059",
                  solution: { verified: false, statusCode: 407 },
                },
                { status: 500 },
              );
            }
            return Promise.reject(
              new DOMException("Fixture deadline", "TimeoutError"),
            );
          }
          return Response.json({
            data: "success",
            solution: {
              verified: true,
              statusCode,
              currentUrl: "https://example.test/redirected",
            },
          });
        },
        { preconnect: fetch.preconnect },
      );
      const scrape = spyOn(service, "fetchUrl").mockImplementation((url) =>
        fetchUrl(url, fixture),
      );
      const logger = createEndpointLogger(false, "en-US");
      const info = spyOn(logger, "info").mockImplementation(() => undefined);
      const error = spyOn(logger, "error").mockImplementation(() => undefined);
      const { t } = scopedTranslation.scopedT("en-US");
      const url = `https://example.test/${crypto.randomUUID()}`;
      const failureStage = proxyAuth ? "proxy-status" : "proxy-headers";
      try {
        const result = await FetchUrlContentRepository.fetchUrl(
          url,
          undefined,
          logger,
          t,
          rootlessToolExecutionContext(),
        );
        expect(result).toMatchObject({
          success: true,
          isErrorResponse: true,
          data: {
            fetchedUrl: url,
            statusCode,
            content: "",
            message: expect.stringContaining(detail),
          },
        });
        expect(info).toHaveBeenCalledWith(
          "[Fetch URL] Site returned a refusal",
          expect.objectContaining({
            phases: [
              expect.objectContaining({
                mode: "browser",
                failureStage,
              }),
              expect.objectContaining({
                mode: "request",
                failureStage: "target-status",
              }),
            ],
          }),
        );
        expect(error).toHaveBeenCalledTimes(1);
        expect(error).toHaveBeenCalledWith(
          "Fetch URL error",
          expect.objectContaining({
            scraperMode: "browser",
            failureStage,
            failureKind: proxyAuth ? "proxy-authentication" : "deadline",
            isTimeout: !proxyAuth,
            siteRefusal: { statusCode },
            ...(proxyAuth ? { targetStatusCode: 407, upstreamStatus: 500 } : {}),
          }),
        );
      } finally {
        error.mockRestore();
        info.mockRestore();
        scrape.mockRestore();
        agentEnv.SCRAPPEY_API_KEY = apiKey;
      }
    },
  );

  it.each([
    { fallback: "timeout", expectedStatus: 503 },
    { fallback: "proxy-outage", expectedStatus: 503 },
    { fallback: "scraper-quota", expectedStatus: undefined },
  ])(
    "retains a verified browser response when fallback ends in $fallback",
    async ({ fallback, expectedStatus }) => {
      const apiKey = agentEnv.SCRAPPEY_API_KEY;
      agentEnv.SCRAPPEY_API_KEY = "local-proxy-fixture";
      const service = FetchUrlContentRepository.getFetchUrlService();
      const fetchUrl = service.fetchUrl.bind(service);
      let attempts = 0;
      const toolCallId = `scraper-fallback-${crypto.randomUUID()}`;
      const fixture: typeof fetch = Object.assign(
        async () => {
          if (++attempts === 1) {
            return Response.json(
              { data: "success", solution: { verified: true, statusCode: 503 } },
              { headers: { "x-request-id": "browser-status-receipt" } },
            );
          }
          if (fallback === "timeout") {
            return Promise.reject(new DOMException("Fixture deadline", "TimeoutError"));
          }
          return Response.json(
            { data: "error", error: "CODE-0031" },
            {
              status: fallback === "proxy-outage" ? 500 : 429,
              headers: { "x-request-id": "request-failure-receipt" },
            },
          );
        },
        { preconnect: fetch.preconnect },
      );
      const scrape = spyOn(service, "fetchUrl").mockImplementation((url) => fetchUrl(url, fixture));
      const logger = createEndpointLogger(false, "en-US");
      const report = spyOn(logger, "error").mockImplementation(() => undefined);
      const { t } = scopedTranslation.scopedT("en-US");
      try {
        const result = await FetchUrlContentRepository.fetchUrl(
          `https://example.test/${crypto.randomUUID()}`,
          undefined,
          logger,
          t,
          { ...rootlessToolExecutionContext(), callerToolCallId: toolCallId },
        );
        if (expectedStatus === undefined) {
          expect(result).toMatchObject({
            success: false,
            errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
          });
        } else {
          expect(result).toMatchObject({
            success: true,
            isErrorResponse: true,
            data: { statusCode: expectedStatus, content: "" },
          });
        }
        expect(attempts).toBe(2);
        const lanes = takeFetchUrlTurnTiming(toolCallId);
        if (fallback === "proxy-outage") {
          expect(lanes).toMatchObject({
            supplierReceipt: { mode: "browser", requestId: "browser-status-receipt" },
            alternateSupplierReceipt: { mode: "request", requestId: "request-failure-receipt" },
          });
        }
        expect(report).toHaveBeenCalledWith(
          "Fetch URL error",
          expect.objectContaining({
            ...(expectedStatus === undefined
              ? {}
              : { siteRefusal: { statusCode: expectedStatus } }),
            phases: [
              expect.objectContaining({
                mode: "browser",
                solutionVerified: true,
                targetStatusCode: 503,
              }),
              expect.objectContaining({
                mode: "request",
                failureStage: fallback === "timeout" ? "proxy-headers" : "proxy-status",
              }),
            ],
          }),
        );
      } finally {
        report.mockRestore();
        scrape.mockRestore();
        agentEnv.SCRAPPEY_API_KEY = apiKey;
      }
    },
  );

  it("presents a header deadline right after the same host refused with 403 as the site's refusal (prod yM6fG744 21:01)", async () => {
    const apiKey = agentEnv.SCRAPPEY_API_KEY;
    agentEnv.SCRAPPEY_API_KEY = "local-proxy-fixture";
    const service = FetchUrlContentRepository.getFetchUrlService();
    const fetchUrl = service.fetchUrl.bind(service);
    const host = `${crypto.randomUUID()}.example.test`;
    const refused = proxyResponse(() =>
      Response.json({
        data: "success",
        solution: { statusCode: 403, verified: true, response: "denied" },
      }),
    );
    const quietLane = (
      mode: ScrapeAttempt["mode"],
      peers: number,
    ): ScrapeAttempt => ({
      mode,
      ok: false,
      startedAt: new Date().toISOString(),
      elapsedMs: mode === "browser" ? 50_001 : 25_002,
      deadlineMs: mode === "browser" ? 50_000 : 25_000,
      deadlineFired: true,
      failureStage: "proxy-headers",
      transportErrorName: "TimeoutError",
      providerStepEvidence: {
        command: "request.get",
        requestTypeField: mode === "request" ? "request" : "omitted",
        peerHeadersDuringAttempt: { browser: peers, request: peers },
      },
    });
    const timedOut = (peers: number): ReturnType<typeof fetchUrl> =>
      Promise.resolve({
        ok: false,
        error: "Scrappey request timed out",
        isTimeout: true,
        deadlineFired: true,
        failureStage: "proxy-headers",
        scraperAttempts: [quietLane("browser", peers), quietLane("request", peers)],
      });
    const serviceSpy = spyOn(service, "fetchUrl")
      .mockImplementationOnce((url) => fetchUrl(url, refused))
      .mockImplementationOnce(() => timedOut(1))
      .mockImplementationOnce(() => timedOut(0));
    const logger = createEndpointLogger(false, "en-US");
    const reportOutcome = spyOn(logger, "info").mockImplementation(
      () => undefined,
    );
    const reportError = spyOn(logger, "error").mockImplementation(
      () => undefined,
    );
    const { t } = scopedTranslation.scopedT("en-US");
    const fetchPage = (path: string): ReturnType<typeof FetchUrlContentRepository.fetchUrl> =>
      FetchUrlContentRepository.fetchUrl(
        `https://${host}/${path}`,
        undefined,
        logger,
        t,
        rootlessToolExecutionContext(),
      );
    try {
      expect(await fetchPage("guessed-page")).toMatchObject({
        success: true,
        isErrorResponse: true,
        data: { statusCode: 403 },
      });
      // Other fetches received scraper headers meanwhile: the site holds us.
      expect(await fetchPage("next-guess")).toMatchObject({
        success: true,
        isErrorResponse: true,
        data: {
          message: expect.stringContaining("The site denied access"),
          statusCode: 403,
        },
      });
      expect(reportError).not.toHaveBeenCalled();
      expect(reportOutcome).toHaveBeenLastCalledWith(
        "[Fetch URL] Site returned a refusal",
        expect.objectContaining({
          failureKind: "blocked-after-refusal",
          blockedAfterRefusal: {
            statusCode: 403,
            msSinceRefusal: expect.any(Number),
          },
        }),
      );
      // No scraper headers anywhere: that is a supplier outage, still an error.
      expect(await fetchPage("third-guess")).toMatchObject({
        success: false,
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
      expect(reportError).toHaveBeenCalledWith(
        "Fetch URL error",
        expect.objectContaining({ failureKind: "deadline" }),
      );
    } finally {
      serviceSpy.mockRestore();
      agentEnv.SCRAPPEY_API_KEY = apiKey;
    }
  });

  it("shows a scraper outage after both modes fail and keeps the proxy details in the log", async () => {
    const apiKey = agentEnv.SCRAPPEY_API_KEY;
    agentEnv.SCRAPPEY_API_KEY = "local-proxy-fixture";
    const service = FetchUrlContentRepository.getFetchUrlService();
    const fetchUrl = service.fetchUrl.bind(service);
    const browserSession = "11111111-1111-4111-8111-111111111111";
    const requestSession = "22222222-2222-4222-8222-222222222222";
    let attempts = 0;
    const fixture = proxyResponse(() => {
      attempts++;
      return Response.json(
        {
          data: "error",
          error: attempts === 1 ? "CODE-0059" : "CODE-0031",
          session: attempts === 1 ? browserSession : requestSession,
          solution: {
            verified: false,
            ...(attempts === 1 ? { statusCode: 407 } : {}),
          },
        },
        { status: 500 },
      );
    });
    const scrape = spyOn(service, "fetchUrl").mockImplementation((url) =>
      fetchUrl(url, fixture),
    );
    const logger = createEndpointLogger(false, "en-US");
    const reportError = spyOn(logger, "error").mockImplementation(
      () => undefined,
    );
    const { t } = scopedTranslation.scopedT("en-US");
    try {
      const result = await FetchUrlContentRepository.fetchUrl(
        // Own host: no other test's remembered refusal skips the direct lane.
        `https://outage-${crypto.randomUUID()}.test/page`,
        undefined,
        logger,
        t,
        rootlessToolExecutionContext(),
      );
      expect(result).toMatchObject({
        success: false,
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
        message:
          "The service could not fetch this page. Try again later or use another source.",
      });
      // Both scraper lanes, then the direct lane's robots.txt, which answered
      // 500 here: RFC 9309 complete disallow, the page is never requested.
      expect(attempts).toBe(3);
      // The "Fetch URL error" row is the record; the HTTP layer adds no
      // "API Error" companion for it (prod zJjeV3HL).
      expect(!result.success && hasReportedHttpRefusal(result)).toBe(true);
      expect(reportError).toHaveBeenCalledWith(
        "Fetch URL error",
        expect.objectContaining({
          failureStage: "proxy-status",
          failureKind: "http-500-CODE-0031",
          upstreamStatus: 500,
          directLane: expect.objectContaining({
            outcome: "robots-unavailable",
            robotsStatus: 500,
          }),
          phases: [
            expect.objectContaining({
              mode: "browser",
              proxyErrorCode: "CODE-0059",
              proxySessionId: browserSession,
              targetStatusCode: 407,
              solutionVerified: false,
              upstreamStatus: 500,
            }),
            expect.objectContaining({
              mode: "request",
              proxyErrorCode: "CODE-0031",
              proxySessionId: requestSession,
              solutionVerified: false,
              upstreamStatus: 500,
            }),
          ],
        }),
      );
    } finally {
      reportError.mockRestore();
      scrape.mockRestore();
      agentEnv.SCRAPPEY_API_KEY = apiKey;
    }
  });

  it("fetches directly only after both scraper lanes failed at the supplier, honestly and without credentials", async () => {
    const apiKey = agentEnv.SCRAPPEY_API_KEY;
    agentEnv.SCRAPPEY_API_KEY = "local-proxy-fixture";
    const service = FetchUrlContentRepository.getFetchUrlService();
    const fetchUrl = service.fetchUrl.bind(service);
    const origin = `https://direct-${crypto.randomUUID()}.test`;
    const url = `${origin}/article?id=1`;
    const calls: { lane: string; headers: Headers; credentials?: string }[] = [];
    const fixture: typeof fetch = Object.assign(
      async (
        ...[input, init]: [input: RequestInfo | URL, init?: RequestInit]
      ) => {
        const target = String(input);
        const headers = new Headers(init?.headers);
        if (target.startsWith("https://publisher.scrappey.com/")) {
          const lane = String(init?.body).includes('"requestType":"request"')
            ? "request"
            : "browser";
          calls.push({ lane, headers });
          return Response.json(
            { data: "error", error: "CODE-0031", solution: { verified: false } },
            { status: 500 },
          );
        }
        if (target === `${origin}/robots.txt`) {
          calls.push({ lane: "robots", headers, credentials: init?.credentials });
          return new Response("User-agent: *\nDisallow: /private\n", {
            headers: { "content-type": "text/plain" },
          });
        }
        calls.push({ lane: "direct", headers, credentials: init?.credentials });
        return new Response("<main><p>Direct page body</p></main>", {
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      },
      { preconnect: fetch.preconnect },
    );
    const scrape = spyOn(service, "fetchUrl").mockImplementation((target) =>
      fetchUrl(target, fixture),
    );
    const list = spyOn(getStorageAdapter(), "listFilesByThread").mockResolvedValue([]);
    const upload = spyOn(getStorageAdapter(), "uploadFile").mockImplementation(() =>
      Promise.reject(new Error("Fixture cache disabled")),
    );
    const logger = createEndpointLogger(false, "en-US");
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const { t } = scopedTranslation.scopedT("en-US");
    const context = rootlessToolExecutionContext();
    context.callerToolCallId = "direct-recovery";
    try {
      const result = await FetchUrlContentRepository.fetchUrl(
        url,
        undefined,
        logger,
        t,
        context,
      );
      expect(result).toMatchObject({
        success: true,
        data: { statusCode: 200, content: "Direct page body" },
      });
      expect(calls.map(({ lane }) => lane)).toEqual([
        "browser",
        "request",
        "robots",
        "direct",
      ]);
      for (const call of calls.slice(2)) {
        expect(call.headers.get("user-agent")).toContain("unbottled-fetch/1.0");
        expect(call.headers.get("cookie")).toBeNull();
        expect(call.headers.get("authorization")).toBeNull();
        expect(call.credentials).toBe("omit");
      }
      expect(takeFetchUrlTurnTiming("direct-recovery")).toMatchObject({
        winningLane: "direct",
        fetchMs: expect.any(Number),
        directLaneMs: expect.any(Number),
      });
      expect(error).toHaveBeenCalledTimes(2);
      for (const scraperMode of ["browser", "request"]) {
        expect(error).toHaveBeenCalledWith(
          "Fetch URL error",
          expect.objectContaining({
            provider: "scrappey",
            recovered: true,
            failureStage: "proxy-status",
            failureKind: "http-500-CODE-0031",
            scraperMode,
          }),
        );
      }
      expect(info).toHaveBeenCalledWith(
        OperationalOutcome.FETCH_DIRECT,
        expect.objectContaining({
          directLane: expect.objectContaining({
            outcome: "recovered",
            robotsStatus: 200,
            status: 200,
            contentType: "text/html",
          }),
          phases: [
            expect.objectContaining({ mode: "browser", ok: false }),
            expect.objectContaining({ mode: "request", ok: false }),
          ],
        }),
      );
      expect(JSON.stringify(info.mock.calls)).not.toContain(url);
      expect(JSON.stringify(info.mock.calls)).not.toContain("Direct page body");

      // robots.txt disallows the path: the existing scraper failure answer
      // and error row stand, the page is never requested.
      calls.length = 0;
      error.mockClear();
      context.callerToolCallId = "no-recovery";
      const disallowed = await FetchUrlContentRepository.fetchUrl(
        `${origin}/private/report`,
        undefined,
        logger,
        t,
        context,
      );
      expect(disallowed).toMatchObject({
        success: false,
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
        message: expect.stringContaining("use another source"),
      });
      expect(calls.map(({ lane }) => lane)).toEqual([
        "browser",
        "request",
        "robots",
      ]);
      expect(error).toHaveBeenCalledWith(
        "Fetch URL error",
        expect.objectContaining({
          directLane: expect.objectContaining({ outcome: "robots-disallowed" }),
        }),
      );
      const failedTiming = takeFetchUrlTurnTiming("no-recovery");
      expect(failedTiming?.winningLane).toBeUndefined();
      expect(failedTiming?.fetchMs).toBeGreaterThanOrEqual(0);
    } finally {
      error.mockRestore();
      info.mockRestore();
      upload.mockRestore();
      list.mockRestore();
      scrape.mockRestore();
      agentEnv.SCRAPPEY_API_KEY = apiKey;
    }
  });

  it("counts a kept statusless page as its own outcome, not a request-mode recovery", async () => {
    const apiKey = agentEnv.SCRAPPEY_API_KEY;
    agentEnv.SCRAPPEY_API_KEY = "local-proxy-fixture";
    const service = FetchUrlContentRepository.getFetchUrlService();
    const fetchUrl = service.fetchUrl.bind(service);
    const url = `https://statusless-${crypto.randomUUID()}.test/page`;
    const fixture: typeof fetch = Object.assign(
      async (
        ...[, init]: [input: RequestInfo | URL, init?: RequestInit]
      ) =>
        String(init?.body).includes('"requestType":"request"')
          ? Response.json(
              { data: "error", error: "CODE-0031", solution: { verified: false } },
              { status: 500 },
            )
          : Response.json({
              data: "success",
              solution: {
                response: "<main><p>Statusless page body</p></main>",
                verified: true,
                currentUrl: url,
              },
            }),
      { preconnect: fetch.preconnect },
    );
    const scrape = spyOn(service, "fetchUrl").mockImplementation((target) =>
      fetchUrl(target, fixture),
    );
    const list = spyOn(getStorageAdapter(), "listFilesByThread").mockResolvedValue([]);
    const upload = spyOn(getStorageAdapter(), "uploadFile").mockImplementation(() =>
      Promise.reject(new Error("Fixture cache disabled")),
    );
    const logger = createEndpointLogger(false, "en-US");
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const { t } = scopedTranslation.scopedT("en-US");
    try {
      const result = await FetchUrlContentRepository.fetchUrl(
        url,
        undefined,
        logger,
        t,
        rootlessToolExecutionContext(),
      );
      expect(result.success).toBe(true);
      const outcomes = info.mock.calls.map(([message]) => message);
      expect(outcomes).toContain(OperationalOutcome.FETCH_STATUSLESS_PAGE);
      expect(outcomes).not.toContain(OperationalOutcome.FETCH_REQUEST);
      expect(outcomes).not.toContain(OperationalOutcome.FETCH_BROWSER);
      expect(info).toHaveBeenCalledWith(
        OperationalOutcome.FETCH_STATUSLESS_PAGE,
        expect.objectContaining({ pageLane: "browser" }),
      );
    } finally {
      info.mockRestore();
      upload.mockRestore();
      list.mockRestore();
      scrape.mockRestore();
      agentEnv.SCRAPPEY_API_KEY = apiKey;
    }
  });

  it("answers with the site's status when only our direct fetch reached the site", async () => {
    // Prod 832da6df 12-11 17:32: both scraper lanes failed at the supplier,
    // the site answered our own fetch 429; the caller was told the service
    // failed. The supplier failure keeps its error row.
    const apiKey = agentEnv.SCRAPPEY_API_KEY;
    agentEnv.SCRAPPEY_API_KEY = "local-proxy-fixture";
    const service = FetchUrlContentRepository.getFetchUrlService();
    const fetchUrl = service.fetchUrl.bind(service);
    const origin = `https://limited-${crypto.randomUUID()}.test`;
    const url = `${origin}/article`;
    const fixture: typeof fetch = Object.assign(
      async (...[input]: [input: RequestInfo | URL, init?: RequestInit]) => {
        const target = String(input);
        if (target.startsWith("https://publisher.scrappey.com/")) {
          return Response.json(
            { data: "error", error: "CODE-0002", solution: { verified: false } },
            { status: 500 },
          );
        }
        return new Response("Too many requests", { status: 429 });
      },
      { preconnect: fetch.preconnect },
    );
    const scrape = spyOn(service, "fetchUrl").mockImplementation((target) =>
      fetchUrl(target, fixture),
    );
    const list = spyOn(getStorageAdapter(), "listFilesByThread").mockResolvedValue([]);
    const logger = createEndpointLogger(false, "en-US");
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const { t } = scopedTranslation.scopedT("en-US");
    try {
      const result = await FetchUrlContentRepository.fetchUrl(
        url,
        undefined,
        logger,
        t,
        rootlessToolExecutionContext(),
      );
      expect(result).toMatchObject({
        success: true,
        data: {
          statusCode: 429,
          message: t("get.errors.target.httpStatus", { status: "429" }),
        },
      });
      expect(error).toHaveBeenCalledWith(
        "Fetch URL error",
        expect.objectContaining({
          directLane: expect.objectContaining({ outcome: "http-status", status: 429 }),
        }),
      );
    } finally {
      error.mockRestore();
      info.mockRestore();
      list.mockRestore();
      scrape.mockRestore();
      agentEnv.SCRAPPEY_API_KEY = apiKey;
    }
  });

  it("skips the direct lane when a scraper lane verified the site's status", async () => {
    const apiKey = agentEnv.SCRAPPEY_API_KEY;
    agentEnv.SCRAPPEY_API_KEY = "local-proxy-fixture";
    const service = FetchUrlContentRepository.getFetchUrlService();
    const fetchUrl = service.fetchUrl.bind(service);
    const url = `https://verified-${crypto.randomUUID()}.test/missing`;
    const targets: string[] = [];
    const fixture: typeof fetch = Object.assign(
      async (
        ...[input, init]: [input: RequestInfo | URL, init?: RequestInit]
      ) => {
        targets.push(String(input));
        return String(init?.body).includes('"requestType":"request"')
          ? Response.json({
              data: "success",
              solution: { verified: true, statusCode: 404, currentUrl: url },
            })
          : Response.json(
              { data: "error", error: "CODE-0031", solution: { verified: false } },
              { status: 500 },
            );
      },
      { preconnect: fetch.preconnect },
    );
    const scrape = spyOn(service, "fetchUrl").mockImplementation((target) =>
      fetchUrl(target, fixture),
    );
    const logger = createEndpointLogger(false, "en-US");
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const { t } = scopedTranslation.scopedT("en-US");
    try {
      expect(
        await FetchUrlContentRepository.fetchUrl(
          url,
          undefined,
          logger,
          t,
          rootlessToolExecutionContext(),
        ),
      ).toMatchObject({ success: true, data: { statusCode: 404 } });
      expect(targets).toHaveLength(2);
      expect(
        targets.every((target) =>
          target.startsWith("https://publisher.scrappey.com/"),
        ),
      ).toBe(true);
    } finally {
      error.mockRestore();
      info.mockRestore();
      scrape.mockRestore();
      agentEnv.SCRAPPEY_API_KEY = apiKey;
    }
  });

  it.each([
    ["Target host DNS lookup failed: net::ERR_NAME_NOT_RESOLVED", "dns", "could not be resolved"],
    ["Target server TLS handshake failed", "tls", "secure connection"],
    ["Target connection reset (ECONNRESET)", "reset", "was reset"],
    ["Target site timed out", "timeout", "timed out"],
    ["CODE-0024: Proxy timeout", "proxy", "The service could not fetch"],
  ])(
    "routes a saved supplier outcome %s to the appropriate result",
    async (reason, kind, message) => {
      const apiKey = agentEnv.SCRAPPEY_API_KEY;
      agentEnv.SCRAPPEY_API_KEY = "local-proxy-fixture";
      const service = FetchUrlContentRepository.getFetchUrlService();
      const fetchUrl = service.fetchUrl.bind(service);
      const fixture = proxyResponse(() =>
        Response.json({
          data: "error",
          error: reason,
          solution: { verified: false },
        }),
      );
      const scrape = spyOn(service, "fetchUrl").mockImplementation((url) => fetchUrl(url, fixture));
      const logger = createEndpointLogger(false, "en-US");
      const error = spyOn(logger, "error").mockImplementation(() => undefined);
      const info = spyOn(logger, "info").mockImplementation(() => undefined);
      const { t } = scopedTranslation.scopedT("en-US");
      try {
        const result = await FetchUrlContentRepository.fetchUrl(
          `https://example.test/${crypto.randomUUID()}`,
          undefined,
          logger,
          t,
          rootlessToolExecutionContext(),
        );
        if (kind === "proxy") {
          expect(result).toMatchObject({
            success: false,
            message: expect.stringContaining(message),
          });
          expect(error).toHaveBeenCalledWith(
            "Fetch URL error",
            expect.objectContaining({
              failureStage: "proxy-result",
              failureKind: "CODE-0024",
              attemptCount: 2,
            }),
          );
          expect(info).not.toHaveBeenCalled();
        } else {
          expect(result).toMatchObject({
            success: true,
            isErrorResponse: true,
            data: {
              content: "",
              message: expect.stringContaining(message),
            },
          });
          expect(error).not.toHaveBeenCalled();
          expect(info).toHaveBeenCalledWith(
            "[Fetch URL] Site returned a refusal",
            expect.objectContaining({
              failureStage: "target-network",
              failureKind: kind,
              attemptCount: 2,
            }),
          );
        }
      } finally {
        error.mockRestore();
        info.mockRestore();
        scrape.mockRestore();
        agentEnv.SCRAPPEY_API_KEY = apiKey;
      }
    },
  );

  it("correlates a scraper header timeout and a later recovery by path", async () => {
    const apiKey = agentEnv.SCRAPPEY_API_KEY;
    agentEnv.SCRAPPEY_API_KEY = "local-proxy-fixture";
    const service = FetchUrlContentRepository.getFetchUrlService();
    const failedAttempt = {
      mode: "browser",
      ok: false,
      failureStage: "proxy-headers",
      startedAt: "2026-12-01T22:12:00.000Z",
      elapsedMs: 50_002,
      deadlineMs: 50_000,
      deadlineFired: true,
    } satisfies ScrapeAttempt;
    const scrape = spyOn(service, "fetchUrl")
      .mockResolvedValueOnce({
        ok: false,
        error: "Scrappey request timed out",
        isTimeout: true,
        failureStage: "proxy-headers",
        scraperAttempts: [failedAttempt],
      })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          url: "https://example.test/fixture-recovery",
          content: "fixture body",
          statusCode: 200,
          timeElapsed: 50,
          timestamp: 0,
        },
        scraperAttempts: [failedAttempt],
      });
    const logger = createEndpointLogger(false, "en-US");
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    const { t } = scopedTranslation.scopedT("en-US");
    const context = rootlessToolExecutionContext();
    context.aiMessageId = "fixture-assistant-turn";
    context.currentToolMessageId = "fixture-first-tool";
    try {
      await FetchUrlContentRepository.fetchUrl(
        "https://example.test/fixture-recovery?value=first-fixture",
        undefined,
        logger,
        t,
        context,
      );
      context.currentToolMessageId = "fixture-second-tool";
      await FetchUrlContentRepository.fetchUrl(
        "https://example.test/fixture-recovery?value=second-fixture",
        undefined,
        logger,
        t,
        context,
      );
      const requestedPathTag = "c5f91a7eb82428c9";
      expect(error.mock.calls).toEqual([
        [
          "Fetch URL error",
          expect.objectContaining({
            requestedPathTag,
            scrapeCallerContext: expect.objectContaining({
              assistantTurnTag: expect.stringMatching(/^[0-9a-f]{16}$/),
              toolMessageTag: expect.stringMatching(/^[0-9a-f]{16}$/),
            }),
          }),
        ],
        [
          "Fetch URL error",
          expect.objectContaining({
            requestedPathTag,
            recovered: true,
            failureStage: "proxy-headers",
            failureKind: "deadline",
          }),
        ],
      ]);
      expect(info.mock.calls).toEqual([
        [
          "Fetch URL recovered via scraper request mode",
          expect.objectContaining({ requestedPathTag, failureKind: "deadline" }),
        ],
      ]);
      const evidence = JSON.stringify([...info.mock.calls, ...error.mock.calls]);
      expect(evidence).not.toContain("fixture-recovery");
      expect(evidence).not.toContain("first-fixture");
      expect(evidence).not.toContain("second-fixture");
      expect(evidence).not.toContain(context.aiMessageId);
      expect(evidence).not.toContain(context.currentToolMessageId);
    } finally {
      info.mockRestore();
      error.mockRestore();
      scrape.mockRestore();
      agentEnv.SCRAPPEY_API_KEY = apiKey;
    }
  });

  it("reports conversion failure after a verified scraper response", async () => {
    const apiKey = agentEnv.SCRAPPEY_API_KEY;
    agentEnv.SCRAPPEY_API_KEY = "local-proxy-fixture";
    const html = "<p>Private fixture page text</p>";
    const target = `https://example.test/${crypto.randomUUID()}`;
    const service = FetchUrlContentRepository.getFetchUrlService();
    const fetchUrl = service.fetchUrl.bind(service);
    const fixture = proxyResponse(() =>
      Response.json({
        data: "success",
        solution: { response: html, verified: true, statusCode: 200 },
      }),
    );
    const scrape = spyOn(service, "fetchUrl").mockImplementation((url) =>
      fetchUrl(url, fixture),
    );
    const convert = spyOn(htmlConversion, "convertHtmlInWorker").mockResolvedValue({
      ok: false,
      conversionStatus: "worker-failed",
      error: "Failed to convert fetched HTML to Markdown",
    });
    const logger = createEndpointLogger(false, "en-US");
    const report = spyOn(logger, "error").mockImplementation(() => undefined);
    const { t } = scopedTranslation.scopedT("en-US");
    try {
      const result = await FetchUrlContentRepository.fetchUrl(
        target,
        undefined,
        logger,
        t,
        rootlessToolExecutionContext(),
      );
      expect(result).toMatchObject({
        success: false,
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
      expect(convert).toHaveBeenCalledWith(html, target);
      expect(report).toHaveBeenCalledWith(
        "Fetch URL error",
        expect.objectContaining({
          htmlConversionDetail: {
            elapsedMs: expect.any(Number),
            inputChars: html.length,
            status: "worker-failed",
          },
          phases: [
            expect.objectContaining({
              ok: true,
              solutionVerified: true,
              targetStatusCode: 200,
            }),
          ],
        }),
      );
      expect(JSON.stringify(report.mock.calls)).not.toContain(html);
    } finally {
      report.mockRestore();
      convert.mockRestore();
      scrape.mockRestore();
      agentEnv.SCRAPPEY_API_KEY = apiKey;
    }
  });

  it("retains HTTP error HTML for raw page classifiers", async () => {
    const result =
      await FetchUrlContentRepository.getFetchUrlService().fetchRawHtml(
        "https://example.test",
        proxyResponse(() =>
          Response.json({
            data: "error",
            solution: {
              verified: false,
              currentUrl: "https://example.test",
              response: "<p>Forbidden</p>",
              statusCode: 403,
            },
          }),
        ),
      );

    expect(result).toMatchObject({
      ok: true,
      data: { html: "<p>Forbidden</p>", statusCode: 403 },
    });
  });

  it("does not re-send a target refusal or our own key/quota failure", () => {
    expect(
      shouldRetryScrapeMode({ upstreamStatus: 500, targetStatusCode: 404 }),
    ).toBe(false);
    expect(
      shouldRetryScrapeMode({ upstreamStatus: 500, targetStatusCode: 429 }),
    ).toBe(false);
    expect(
      shouldRetryScrapeMode({
        upstreamStatus: 429,
        targetStatusCode: 405,
        solutionVerified: false,
      }),
    ).toBe(false);
    expect(shouldRetryScrapeMode({ upstreamStatus: 401 })).toBe(false);
    expect(shouldRetryScrapeMode({ upstreamStatus: 402 })).toBe(false);
    expect(shouldRetryScrapeMode({ upstreamStatus: 429 })).toBe(false);
    expect(
      shouldRetryScrapeMode({ upstreamStatus: 400, isCallerError: true }),
    ).toBe(false);
    expect(shouldRetryScrapeMode({})).toBe(true);
    expect(
      shouldRetryScrapeMode({ upstreamStatus: 500, targetStatusCode: 407 }),
    ).toBe(true);
    expect(
      shouldRetryScrapeMode({ upstreamStatus: 500, targetStatusCode: 307 }),
    ).toBe(true);
    expect(shouldRetryScrapeMode({ upstreamStatus: 502 })).toBe(true);
    expect(shouldRetryScrapeMode({ upstreamStatus: 200 })).toBe(true);
  });

  it("reports a repeated unverified scrape without copying upstream location data", async () => {
    let attempts = 0;
    const fetchImpl = Object.assign(
      async () => {
        attempts++;
        return Response.json(
          { solution: { verified: false, ipInfo: { city: "fixture-city" } } },
          { status: 500 },
        );
      },
      { preconnect: fetch.preconnect },
    );
    const result =
      await FetchUrlContentRepository.getFetchUrlService().fetchRawHtml(
        "https://example.test",
        fetchImpl,
      );
    expect(attempts).toBe(2);
    expect(result).toMatchObject({
      ok: false,
      upstreamStatus: 500,
      solutionVerified: false,
    });
    expect(JSON.stringify(result)).toContain("No target HTTP status reported");
    expect(JSON.stringify(result)).not.toContain("fixture-city");
  });

  it("records bounded framing evidence when reading the proxy body fails", async () => {
    let attempts = 0;
    const result =
      await FetchUrlContentRepository.getFetchUrlService().fetchRawHtml(
        "https://example.test",
        proxyResponse(
          () =>
            new Response(
              new ReadableStream({
                start(controller): void {
                  controller.error(new Error("fixture body stream reset"));
                },
              }),
              {
                status: 502,
                headers: ++attempts === 1
                  ? { "content-length": "32768", "content-encoding": "GZip" }
                  : { "content-length": "429e3", "content-encoding": "private-fixture" },
              },
            ),
        ),
      );

    expect(result).toMatchObject({
      ok: false,
      upstreamStatus: 502,
      proxyBodyRead: "stream-error",
      proxyBodyEncoding: "other",
      failureStage: "proxy-status",
      scraperAttempts: [
        { mode: "browser", proxyBodyDeclaredBytes: 32_768, proxyBodyEncoding: "gzip" },
        { mode: "request", proxyBodyDeclaredBytes: undefined, proxyBodyEncoding: "other" },
      ],
    });
    expect(JSON.stringify(result)).not.toContain("private-fixture");
  });

  it("retains scraper correlation headers when a successful response cannot be parsed", async () => {
    const result =
      await FetchUrlContentRepository.getFetchUrlService().fetchRawHtml(
        "https://example.test",
        proxyResponse(
          () =>
            new Response("{", {
              headers: { "x-request-id": "fixture-incomplete-json" },
            }),
        ),
      );

    expect(result).toMatchObject({
      ok: false,
      upstreamStatus: 200,
      proxyRequestId: "fixture-incomplete-json",
      proxyBodyRead: "invalid-json",
      failureStage: "proxy-body",
    });
  });

  it.each([
    {
      // prod KJUjRJn0: verified browser page without a target status.
      lane: "statusless verified page",
      verified: 404,
      logsError: false,
      browser: () =>
        Response.json({
          data: "success",
          solution: { verified: true, response: "<p>Site error page</p>" },
        }),
    },
    {
      // prod cdwnc1 04:11: CODE-0021 wrapped the site's 307.
      lane: "CODE-0021 with the site's status",
      verified: 403,
      logsError: false,
      browser: () =>
        Response.json(
          {
            data: "error",
            error: "CODE-0021",
            solution: { verified: false, statusCode: 307 },
          },
          { status: 500 },
        ),
    },
    {
      // prod FFGHtYod: recaptcha answered the browser with 407.
      lane: "anti-bot 407",
      verified: 403,
      logsError: false,
      browser: () =>
        Response.json({
          data: "success",
          solution: {
            verified: true,
            statusCode: 407,
            detectedAntibotProviders: { primaryProvider: "recaptcha" },
          },
        }),
    },
    {
      // No anti-bot verdict behind the 407: maybe the supplier's own proxy.
      lane: "anti-bot 407 before a verified 404",
      verified: 404,
      logsError: true,
      browser: () =>
        Response.json({
          data: "success",
          solution: {
            verified: true,
            statusCode: 407,
            detectedAntibotProviders: { primaryProvider: "recaptcha" },
          },
        }),
    },
  ])(
    "keeps a browser $lane out of fetch errors only when it carried the site's answer",
    async ({ verified, logsError, browser }) => {
      const apiKey = agentEnv.SCRAPPEY_API_KEY;
      agentEnv.SCRAPPEY_API_KEY = "local-proxy-fixture";
      const service = FetchUrlContentRepository.getFetchUrlService();
      const fetchUrl = service.fetchUrl.bind(service);
      const url = `https://example.test/site-answer-${crypto.randomUUID()}`;
      const modes: string[] = [];
      const fixture: typeof fetch = Object.assign(
        async (...[, init]: [input: RequestInfo | URL, init?: RequestInit]) => {
          const mode =
            typeof init?.body === "string" &&
            init.body.includes('"requestType":"request"')
              ? "request"
              : "browser";
          modes.push(mode);
          return mode === "browser"
            ? browser()
            : Response.json({
                data: "success",
                solution: { verified: true, statusCode: verified, currentUrl: url },
              });
        },
        { preconnect: fetch.preconnect },
      );
      const scrape = spyOn(service, "fetchUrl").mockImplementation((target) =>
        fetchUrl(target, fixture),
      );
      const list = spyOn(getStorageAdapter(), "listFilesByThread").mockResolvedValue([]);
      const logger = createEndpointLogger(false, "en-US");
      const error = spyOn(logger, "error").mockImplementation(() => undefined);
      const info = spyOn(logger, "info").mockImplementation(() => undefined);
      const { t } = scopedTranslation.scopedT("en-US");
      try {
        const result = await FetchUrlContentRepository.fetchUrl(
          url,
          undefined,
          logger,
          t,
          rootlessToolExecutionContext(),
        );
        expect(result).toMatchObject({
          success: true,
          isErrorResponse: true,
          data: { statusCode: verified, content: "" },
        });
        expect(modes).toEqual(["browser", "request"]);
        expect(error).toHaveBeenCalledTimes(logsError ? 1 : 0);
        expect(info).toHaveBeenCalledWith(
          "[Fetch URL] Site returned a refusal",
          expect.objectContaining({
            failureKind: `http-${verified}`,
            phases: [
              expect.objectContaining({ mode: "browser", ok: false }),
              expect.objectContaining({ mode: "request", targetStatusCode: verified }),
            ],
          }),
        );
        expect(JSON.stringify(info.mock.calls)).not.toContain("Site error page");
      } finally {
        error.mockRestore();
        info.mockRestore();
        list.mockRestore();
        scrape.mockRestore();
        agentEnv.SCRAPPEY_API_KEY = apiKey;
      }
    },
  );

  it("reuses request mode on repeat exact-URL fetches after browser CODE-0021 fails and request verifies 404", async () => {
    const apiKey = agentEnv.SCRAPPEY_API_KEY;
    agentEnv.SCRAPPEY_API_KEY = "local-proxy-fixture";
    const service = FetchUrlContentRepository.getFetchUrlService();
    const fetchUrl = service.fetchUrl.bind(service);
    const url = `https://example.test/code-0021-${crypto.randomUUID()}`;
    const modes: string[] = [];
    const fixture: typeof fetch = Object.assign(
      async (...[, init]: [input: RequestInfo | URL, init?: RequestInit]) => {
        const mode =
          typeof init?.body === "string" &&
          init.body.includes('"requestType":"request"')
            ? "request"
            : "browser";
        modes.push(mode);
        if (mode === "browser") {
          return Response.json(
            {
              data: "error",
              error: "CODE-0021",
              solution: { verified: false },
            },
            { status: 500 },
          );
        }
        return Response.json({
          data: "success",
          solution: {
            verified: true,
            statusCode: 404,
            currentUrl: url,
          },
        });
      },
      { preconnect: fetch.preconnect },
    );
    const scrape = spyOn(service, "fetchUrl").mockImplementation((target) =>
      fetchUrl(target, fixture),
    );
    const logger = createEndpointLogger(false, "en-US");
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const { t } = scopedTranslation.scopedT("en-US");
    try {
      const first = await FetchUrlContentRepository.fetchUrl(
        url,
        undefined,
        logger,
        t,
        rootlessToolExecutionContext(),
      );
      expect(first).toMatchObject({
        success: true,
        isErrorResponse: true,
        data: { statusCode: 404, fetchedUrl: url },
      });
      expect(modes).toEqual(["browser", "request"]);
      expect(error).toHaveBeenCalledTimes(1);

      const second = await FetchUrlContentRepository.fetchUrl(
        url,
        undefined,
        logger,
        t,
        rootlessToolExecutionContext(),
      );
      expect(second).toMatchObject({
        success: true,
        isErrorResponse: true,
        data: { statusCode: 404, fetchedUrl: url },
      });
      // Repeat request goes straight to request mode with no browser failure.
      expect(modes).toEqual(["browser", "request", "request"]);
      expect(error).toHaveBeenCalledTimes(1);
    } finally {
      error.mockRestore();
      info.mockRestore();
      scrape.mockRestore();
      agentEnv.SCRAPPEY_API_KEY = apiKey;
    }
  });

  it("reuses request mode on repeat exact-URL fetches after browser CODE-0048 407 fails and request verifies 404", async () => {
    const apiKey = agentEnv.SCRAPPEY_API_KEY;
    agentEnv.SCRAPPEY_API_KEY = "local-proxy-fixture";
    const service = FetchUrlContentRepository.getFetchUrlService();
    const fetchUrl = service.fetchUrl.bind(service);
    const url = `https://example.test/code-0048-${crypto.randomUUID()}`;
    const modes: string[] = [];
    const fixture: typeof fetch = Object.assign(
      async (...[, init]: [input: RequestInfo | URL, init?: RequestInit]) => {
        const mode =
          typeof init?.body === "string" &&
          init.body.includes('"requestType":"request"')
            ? "request"
            : "browser";
        modes.push(mode);
        if (mode === "browser") {
          return Response.json(
            {
              data: "error",
              error: "CODE-0048",
              solution: { verified: false, statusCode: 407 },
            },
            { status: 500 },
          );
        }
        return Response.json({
          data: "success",
          solution: {
            verified: true,
            statusCode: 404,
            currentUrl: url,
          },
        });
      },
      { preconnect: fetch.preconnect },
    );
    const scrape = spyOn(service, "fetchUrl").mockImplementation((target) =>
      fetchUrl(target, fixture),
    );
    const logger = createEndpointLogger(false, "en-US");
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const { t } = scopedTranslation.scopedT("en-US");
    try {
      const first = await FetchUrlContentRepository.fetchUrl(
        url,
        undefined,
        logger,
        t,
        rootlessToolExecutionContext(),
      );
      expect(first).toMatchObject({
        success: true,
        isErrorResponse: true,
        data: { statusCode: 404, fetchedUrl: url },
      });
      expect(modes).toEqual(["browser", "request"]);
      expect(error).toHaveBeenCalledTimes(1);

      const second = await FetchUrlContentRepository.fetchUrl(
        url,
        undefined,
        logger,
        t,
        rootlessToolExecutionContext(),
      );
      expect(second).toMatchObject({
        success: true,
        isErrorResponse: true,
        data: { statusCode: 404, fetchedUrl: url },
      });
      // Repeat request goes straight to request mode with no browser 407 failure.
      expect(modes).toEqual(["browser", "request", "request"]);
      expect(error).toHaveBeenCalledTimes(1);
    } finally {
      error.mockRestore();
      info.mockRestore();
      scrape.mockRestore();
      agentEnv.SCRAPPEY_API_KEY = apiKey;
    }
  });
});

/**
 * Prod 2026-12-06 (kHcXkgXx1GUp5HH9): browser mode sat at its 50 s deadline
 * with no headers on first-visit hosts while request mode answered in
 * 2.8-4 s. A quiet browser now gets request mode beside it.
 */
function laneFetch(
  request: () => Promise<Response>,
  browser: (signal: AbortSignal | null | undefined) => Promise<Response>,
  seen: ScrapeAttempt["mode"][],
): typeof fetch {
  return Object.assign(
    (...[, init]: [input: RequestInfo | URL, init?: RequestInit]) => {
      const lane = String(init?.body).includes('"requestType":"request"')
        ? "request"
        : "browser";
      seen.push(lane);
      return lane === "request" ? request() : browser(init?.signal);
    },
    { preconnect: fetch.preconnect },
  );
}

const page = (marker: string): Promise<Response> =>
  Promise.resolve(
    Response.json({
      data: "success",
      solution: { statusCode: 200, response: `<p>${marker}</p>` },
    }),
  );

function hanging(signal: AbortSignal | null | undefined): Promise<Response> {
  const { promise, reject } = Promise.withResolvers<Response>();
  signal?.addEventListener(
    "abort",
    () => reject(new DOMException("cancelled", "AbortError")),
    { once: true },
  );
  return promise;
}

async function browserAfterHedge(marker: string): Promise<Response> {
  await Bun.sleep(30);
  return page(marker);
}

function withShortHedge(): () => void {
  const service = FetchUrlContentRepository.getFetchUrlService();
  Object.defineProperty(service, "BROWSER_QUIET_HEDGE_MS", {
    value: 5,
    configurable: true,
  });
  return () => {
    Object.defineProperty(service, "BROWSER_QUIET_HEDGE_MS", {
      value: 12_000,
      configurable: true,
    });
  };
}

describe("Quiet browser hedge", () => {
  it("reuses a verified request winner after its cached page expires", async () => {
    const restore = withShortHedge();
    const storage = getStorageAdapter();
    const list = spyOn(storage, "listFilesByThread").mockResolvedValue([]);
    const url = `https://request-winner-${crypto.randomUUID()}.test/page`;
    const seen: ScrapeAttempt["mode"][] = [];
    const fixture = laneFetch(
      async () =>
        Response.json({
          data: "success",
          solution: {
            currentUrl: url,
            response: "<main>Verified request page</main>",
            statusCode: 200,
            verified: true,
          },
        }),
      hanging,
      seen,
    );
    const service = FetchUrlContentRepository.getFetchUrlService();
    const now = Date.now();
    const clock = spyOn(Date, "now").mockReturnValue(now);
    try {
      const first = await service.fetchUrl(url, fixture);
      expect(first).toMatchObject({
        ok: true,
        requestModePreference: { saved: true },
      });
      expect(seen).toEqual(["browser", "request"]);

      clock.mockReturnValue(now + 6 * 60 * 1000);
      const second = await service.fetchUrl(url, fixture);
      expect(second).toMatchObject({
        ok: true,
        requestModePreference: { prior: "active" },
      });
      expect(seen).toEqual(["browser", "request", "request"]);
    } finally {
      clock.mockRestore();
      list.mockRestore();
      restore();
    }
  });

  it("sends other pages of a host whose challenge request mode cannot pass straight to the browser, and attributes the supplier time (prod kHcXkg 15:51)", async () => {
    const restore = withShortHedge();
    const storage = getStorageAdapter();
    const list = spyOn(storage, "listFilesByThread").mockResolvedValue([]);
    const host = `challenge-host-${crypto.randomUUID()}.test`;
    const seen: ScrapeAttempt["mode"][] = [];
    const unsolved = (): Promise<Response> =>
      Promise.resolve(
        Response.json(
          {
            data: "error",
            error:
              "Cloudflare was not solved on requestType request, cookies invalid, solve again: ",
            timeElapsed: 1863,
            solution: { verified: false },
          },
          { status: 500 },
        ),
      );
    const solvedBrowser = async (): Promise<Response> => {
      await Bun.sleep(30);
      return Response.json({
        data: "success",
        timeElapsed: 20,
        solution: {
          statusCode: 200,
          verified: true,
          response: "<main>Challenge-protected article</main>",
          detectedAntibotProviders: { primaryProvider: "cloudflare" },
        },
      }, { headers: { "x-request-id": "browser-solver-receipt" } });
    };
    const service = FetchUrlContentRepository.getFetchUrlService();
    const fetchUrl = service.fetchUrl.bind(service);
    const scrape = spyOn(service, "fetchUrl").mockImplementation((target) =>
      fetchUrl(target, laneFetch(unsolved, solvedBrowser, seen)),
    );
    const logger = createEndpointLogger(false, "en-US");
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const { t } = scopedTranslation.scopedT("en-US");
    try {
      const first = await service.fetchUrl(`https://${host}/first`, fetch);
      expect(first).toMatchObject({
        ok: true,
        laneMemory: "none",
        scraperAttempts: [
          { mode: "browser", ok: true, supplierAntibotProvider: "cloudflare" },
          {
            mode: "request",
            ok: false,
            providerStepEvidence: {
              supplierError: { reportsUnsolvedChallenge: true },
            },
          },
        ],
      });
      expect(seen).toEqual(["browser", "request"]);

      // The host's next page skips the request call, even at the hedge mark.
      const toolCallId = `call-${crypto.randomUUID()}`;
      const second = await FetchUrlContentRepository.fetchUrl(
        `https://${host}/second`,
        undefined,
        logger,
        t,
        { ...rootlessToolExecutionContext(), callerToolCallId: toolCallId },
      );
      expect(second.success).toBe(true);
      expect(seen).toEqual(["browser", "request", "browser"]);
      const lanes = takeFetchUrlTurnTiming(toolCallId);
      expect(lanes).toMatchObject({
        winningLane: "browser",
        laneMemory: "browser-host",
        supplierMs: 20,
        supplierAntibotProvider: "cloudflare",
        supplierReceipt: { mode: "browser", requestId: "browser-solver-receipt" },
      });
      expect(lanes?.otherLane).toBeUndefined();
      expect(lanes?.supplierTransitMs).toBeGreaterThanOrEqual(0);
      expect(lanes?.ownMs).toBeGreaterThanOrEqual(0);
      // Read once: a later step of the turn cannot pick up a stale entry.
      expect(takeFetchUrlTurnTiming(toolCallId)).toBeUndefined();
    } finally {
      info.mockRestore();
      scrape.mockRestore();
      list.mockRestore();
      restore();
    }
  });

  it("remembers a host whose request lane won with a verified 203 page", async () => {
    const restore = withShortHedge();
    const storage = getStorageAdapter();
    const list = spyOn(storage, "listFilesByThread").mockResolvedValue([]);
    const url = `https://non-authoritative-${crypto.randomUUID()}.test/article`;
    const seen: ScrapeAttempt["mode"][] = [];
    const fixture = laneFetch(
      async () =>
        Response.json({
          data: "success",
          solution: {
            currentUrl: url,
            response: "<main>Mirror page</main>",
            statusCode: 203,
            verified: true,
          },
        }),
      hanging,
      seen,
    );
    const service = FetchUrlContentRepository.getFetchUrlService();
    try {
      expect(await service.fetchUrl(url, fixture)).toMatchObject({
        ok: true,
        requestModePreference: { saved: true },
      });
    } finally {
      list.mockRestore();
      restore();
    }
  });

  it("starts the request lane at once for other pages of a host whose browser stayed quiet (prod kHcXkg)", async () => {
    const restore = withShortHedge();
    const storage = getStorageAdapter();
    const list = spyOn(storage, "listFilesByThread").mockResolvedValue([]);
    const host = `quiet-host-${crypto.randomUUID()}.test`;
    const seen: ScrapeAttempt["mode"][] = [];
    const fixture = (url: string): typeof fetch =>
      laneFetch(
        async () =>
          Response.json({
            data: "success",
            solution: {
              currentUrl: url,
              response: "<main>Verified request page</main>",
              statusCode: 200,
              verified: true,
            },
          }),
        hanging,
        seen,
      );
    const service = FetchUrlContentRepository.getFetchUrlService();
    try {
      const firstUrl = `https://${host}/first`;
      expect(await service.fetchUrl(firstUrl, fixture(firstUrl))).toMatchObject(
        { ok: true, requestModePreference: { saved: true } },
      );
      // Back to the production quiet mark: only the host memory can make the
      // next page start its request lane without waiting for it.
      restore();
      const secondUrl = `https://${host}/second`;
      const startedAt = performance.now();
      const second = await service.fetchUrl(secondUrl, fixture(secondUrl));
      expect(performance.now() - startedAt).toBeLessThan(2_000);
      expect(second).toMatchObject({
        ok: true,
        requestModePreference: { prior: "absent" },
        scraperAttempts: [
          { mode: "browser", ok: false, cancelledByHedge: true },
          { mode: "request", ok: true },
        ],
      });
      expect(seen).toEqual(["browser", "request", "browser", "request"]);

      // Another host still waits for its own quiet mark.
      const otherRestore = withShortHedge();
      const other = await service.fetchRawHtml(
        `https://fast-other-${crypto.randomUUID()}.test/page`,
        laneFetch(() => page("request lane"), () => page("browser"), seen),
      );
      otherRestore();
      expect(other.ok && other.data.html).toContain("browser");
      expect(seen.slice(4)).toEqual(["browser"]);
    } finally {
      list.mockRestore();
      restore();
    }
  });

  it("returns the request result before a cancelled browser transport settles", async () => {
    const restore = withShortHedge();
    const seen: ScrapeAttempt["mode"][] = [];
    const aborted = Promise.withResolvers<void>();
    const browser = Promise.withResolvers<Response>();
    try {
      const fetchResult =
        FetchUrlContentRepository.getFetchUrlService().fetchRawHtml(
          `https://cancel-${crypto.randomUUID()}.test/page`,
          laneFetch(
            () => page("request ready"),
            (signal) => {
              signal?.addEventListener("abort", () => aborted.resolve(), {
                once: true,
              });
              return browser.promise;
            },
            seen,
          ),
        );
      const result = await Promise.race([
        fetchResult,
        aborted.promise.then(async () => {
          await Bun.sleep(0);
          return null;
        }),
      ]);
      expect(result?.ok && result.data.html).toContain("request ready");
      expect(result?.scraperAttempts).toMatchObject([
        { mode: "browser", ok: false, cancelledByHedge: true },
        { mode: "request", ok: true },
      ]);
      expect(seen).toEqual(["browser", "request"]);
    } finally {
      browser.reject(new DOMException("cancelled", "AbortError"));
      restore();
    }
  });

  it("takes the request lane when the browser stays quiet and cancels the browser", async () => {
    const restore = withShortHedge();
    const seen: ScrapeAttempt["mode"][] = [];
    try {
      const result =
        await FetchUrlContentRepository.getFetchUrlService().fetchRawHtml(
          `https://quiet-${crypto.randomUUID()}.test/page`,
          laneFetch(() => page("request lane"), hanging, seen),
        );
      expect(result.ok).toBe(true);
      expect(result.ok && result.data.html).toContain("request lane");
      expect(seen).toEqual(["browser", "request"]);
      expect(result.scraperAttempts).toMatchObject([
        {
          mode: "browser",
          ok: false,
          cancelledByHedge: true,
          deadlineFired: false,
        },
        { mode: "request", ok: true, hedgeStartedAtMs: expect.any(Number) },
      ]);
    } finally {
      restore();
    }
  });

  it("keeps a fast browser answer without starting request mode", async () => {
    const restore = withShortHedge();
    const seen: ScrapeAttempt["mode"][] = [];
    try {
      const result =
        await FetchUrlContentRepository.getFetchUrlService().fetchRawHtml(
          `https://fast-${crypto.randomUUID()}.test/page`,
          laneFetch(() => page("request lane"), () => page("browser"), seen),
        );
      expect(result.ok && result.data.html).toContain("browser");
      expect(seen).toEqual(["browser"]);
    } finally {
      restore();
    }
  });

  it("keeps hedging after a supplier error in request mode", async () => {
    const restore = withShortHedge();
    const host = `browser-only-${crypto.randomUUID()}.test`;
    const seen: ScrapeAttempt["mode"][] = [];
    try {
      const service = FetchUrlContentRepository.getFetchUrlService();
      const first = await service.fetchRawHtml(
        `https://${host}/a`,
        laneFetch(
          () =>
            Promise.resolve(
              Response.json(
                { error: "Scrappey failure", code: "CODE-0004" },
                { status: 500 },
              ),
            ),
          () => browserAfterHedge("browser"),
          seen,
        ),
      );
      expect(first.ok && first.data.html).toContain("browser");
      expect(seen).toEqual(["browser", "request"]);

      seen.length = 0;
      const second = await service.fetchRawHtml(
        `https://${host}/b`,
        laneFetch(() => page("request recovered"), hanging, seen),
      );
      expect(second.ok && second.data.html).toContain("request recovered");
      expect(seen).toEqual(["browser", "request"]);
    } finally {
      restore();
    }
  });

  it("cancels a quiet browser when the hedged request verifies 404 and logs refusal at info only", async () => {
    const restore = withShortHedge();
    const apiKey = agentEnv.SCRAPPEY_API_KEY;
    agentEnv.SCRAPPEY_API_KEY = "test-scrappey-key";
    const service = FetchUrlContentRepository.getFetchUrlService();
    const fetchUrl = service.fetchUrl.bind(service);
    const seen: ScrapeAttempt["mode"][] = [];
    const logger = createEndpointLogger(false, "en-US");
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const { t } = scopedTranslation.scopedT("en-US");
    const url = `https://missing-${crypto.randomUUID()}.test/gone`;
    const notFound = (): Promise<Response> =>
      Promise.resolve(
        Response.json(
          {
            solution: {
              verified: true,
              statusCode: 404,
              currentUrl: url,
              response: "<html><body>Not Found</body></html>",
            },
            timeElapsed: 420,
            data: "success",
          },
          { status: 200 },
        ),
      );
    const fixture = laneFetch(notFound, hanging, seen);
    const scrape = spyOn(service, "fetchUrl").mockImplementation((target) =>
      fetchUrl(target, fixture),
    );
    try {
      const result = await FetchUrlContentRepository.fetchUrl(
        url,
        undefined,
        logger,
        t,
        rootlessToolExecutionContext(),
      );
      expect(result).toMatchObject({
        success: true,
        isErrorResponse: true,
        data: {
          fetchedUrl: url,
          statusCode: 404,
          content: "",
        },
      });
      expect(seen).toEqual(["browser", "request"]);
      expect(error).not.toHaveBeenCalled();
      expect(info).toHaveBeenCalledWith(
        "[Fetch URL] Site returned a refusal",
        expect.objectContaining({
          failureStage: "target-status",
          targetStatusCode: 404,
          phases: [
            expect.objectContaining({
              mode: "browser",
              cancelledByHedge: true,
              deadlineFired: false,
            }),
            expect.objectContaining({
              mode: "request",
              failureStage: "target-status",
              targetStatusCode: 404,
            }),
          ],
        }),
      );
    } finally {
      scrape.mockRestore();
      error.mockRestore();
      info.mockRestore();
      agentEnv.SCRAPPEY_API_KEY = apiKey;
      restore();
    }
  });

  it("remembers a verified 403 for that URL and still hedges on other paths", async () => {
    const restore = withShortHedge();
    const seen: ScrapeAttempt["mode"][] = [];
    const url = `https://waf-${crypto.randomUUID()}.test/page`;
    const forbidden = (): Promise<Response> =>
      Promise.resolve(
        Response.json(
          {
            solution: {
              verified: true,
              statusCode: 403,
              currentUrl: url,
              response: "<html><body>Forbidden</body></html>",
            },
            timeElapsed: 120,
            data: "success",
          },
          { status: 200 },
        ),
      );
    try {
      const service = FetchUrlContentRepository.getFetchUrlService();
      const result = await service.fetchUrl(
        url,
        laneFetch(forbidden, () => browserAfterHedge("browser ok"), seen),
      );
      expect(result.ok && result.data.content).toContain("browser ok");
      expect(seen).toEqual(["browser", "request"]);

      seen.length = 0;
      const sameUrl = await service.fetchRawHtml(
        url,
        laneFetch(forbidden, () => browserAfterHedge("browser ok"), seen),
      );
      expect(sameUrl.ok && sameUrl.data.html).toContain("browser ok");
      expect(seen).toEqual(["browser"]);

      seen.length = 0;
      const otherPath = await service.fetchRawHtml(
        `${url}/other`,
        laneFetch(() => page("request lane"), hanging, seen),
      );
      expect(otherPath.ok && otherPath.data.html).toContain("request lane");
      expect(seen).toEqual(["browser", "request"]);
    } finally {
      restore();
    }
  });

  it("cancels a quiet browser when the hedged request verifies Cloudflare origin TLS 526 (prod yM6fG744NllD3z5M)", async () => {
    const restore = withShortHedge();
    const apiKey = agentEnv.SCRAPPEY_API_KEY;
    agentEnv.SCRAPPEY_API_KEY = "test-scrappey-key";
    const service = FetchUrlContentRepository.getFetchUrlService();
    const fetchUrl = service.fetchUrl.bind(service);
    const seen: ScrapeAttempt["mode"][] = [];
    const logger = createEndpointLogger(false, "en-US");
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const { t } = scopedTranslation.scopedT("en-US");
    const url = `https://invalid-cert-${crypto.randomUUID()}.test/page`;
    const invalidSsl = (): Promise<Response> =>
      Promise.resolve(
        Response.json(
          {
            solution: {
              verified: true,
              statusCode: 526,
              currentUrl: url,
              response: "<html><body>Invalid SSL certificate</body></html>",
            },
            timeElapsed: 2170,
            data: "success",
          },
          { status: 200 },
        ),
      );
    const fixture = laneFetch(invalidSsl, hanging, seen);
    const scrape = spyOn(service, "fetchUrl").mockImplementation((target) =>
      fetchUrl(target, fixture),
    );
    try {
      const result = await FetchUrlContentRepository.fetchUrl(
        url,
        undefined,
        logger,
        t,
        rootlessToolExecutionContext(),
      );
      expect(result).toMatchObject({
        success: true,
        isErrorResponse: true,
        data: {
          fetchedUrl: url,
          statusCode: 526,
          content: "",
        },
      });
      expect(seen).toEqual(["browser", "request"]);
      expect(error).not.toHaveBeenCalled();
      expect(info).toHaveBeenCalledWith(
        "[Fetch URL] Site returned a refusal",
        expect.objectContaining({
          failureStage: "target-status",
          targetStatusCode: 526,
          phases: [
            expect.objectContaining({
              mode: "browser",
              cancelledByHedge: true,
              deadlineFired: false,
            }),
            expect.objectContaining({
              mode: "request",
              failureStage: "target-status",
              targetStatusCode: 526,
            }),
          ],
        }),
      );
    } finally {
      scrape.mockRestore();
      error.mockRestore();
      info.mockRestore();
      agentEnv.SCRAPPEY_API_KEY = apiKey;
      restore();
    }
  });

  it.each([
    { path: "/v1", redirect: false, status: 403, reuse: true },
    { path: "/", redirect: true, status: 404, reuse: true },
    { path: "/v1", redirect: true, status: 404, reuse: false },
    { path: "/?id=fixture", redirect: true, status: 404, reuse: false },
  ])("reuses request mode ($reuse) when a missing browser status is followed by a verified $status for $path, redirect=$redirect", async ({ path, redirect, status, reuse }) => {
    const apiKey = agentEnv.SCRAPPEY_API_KEY;
    agentEnv.SCRAPPEY_API_KEY = "test-scrappey-key";
    const service = FetchUrlContentRepository.getFetchUrlService();
    const fetchUrl = service.fetchUrl.bind(service);
    const seen: ScrapeAttempt["mode"][] = [];
    const logger = createEndpointLogger(false, "en-US");
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const { t } = scopedTranslation.scopedT("en-US");
    const url = `https://missing-status-${crypto.randomUUID()}.test${path}`;
    const missingStatusBrowser = (): Promise<Response> =>
      Promise.resolve(
        Response.json(
          {
            solution: {
              verified: true,
              currentUrl: url,
              response: "<html><body></body></html>",
            },
            timeElapsed: 1200,
            data: "success",
          },
          { status: 200 },
        ),
      );
    const verifiedRequest = (): Promise<Response> =>
      Promise.resolve(
        Response.json(
          {
            solution: {
              verified: true,
              statusCode: status,
              currentUrl: redirect ? "https://destination.example.test/" : url,
              response: "<html><body>Fixture refusal</body></html>",
            },
            timeElapsed: 400,
            data: "success",
          },
          { status: 200 },
        ),
      );
    const fixture = laneFetch(
      verifiedRequest,
      missingStatusBrowser,
      seen,
    );
    const scrape = spyOn(service, "fetchUrl").mockImplementation((target) =>
      fetchUrl(target, fixture),
    );
    try {
      const first = await FetchUrlContentRepository.fetchUrl(
        url,
        undefined,
        logger,
        t,
        rootlessToolExecutionContext(),
      );
      expect(first).toMatchObject({
        success: true,
        isErrorResponse: true,
        data: { fetchedUrl: url, statusCode: status, content: "" },
      });
      expect(seen).toEqual(["browser", "request"]);
      // The statusless browser page was held aside; the verified status is
      // the outcome (prod KJUjRJn0), logged as the site's refusal.
      expect(error).not.toHaveBeenCalled();

      seen.length = 0;

      const second = await FetchUrlContentRepository.fetchUrl(
        url,
        undefined,
        logger,
        t,
        rootlessToolExecutionContext(),
      );
      expect(second).toMatchObject({
        success: true,
        isErrorResponse: true,
        data: { fetchedUrl: url, statusCode: status, content: "" },
      });
      expect(seen).toEqual(reuse ? ["request"] : ["browser", "request"]);
      expect(error).not.toHaveBeenCalled();
    } finally {
      scrape.mockRestore();
      error.mockRestore();
      info.mockRestore();
      agentEnv.SCRAPPEY_API_KEY = apiKey;
    }
  });

  it("finishes reading a response body whose HTTP 200 headers arrive right before the headers deadline", async () => {
    const service = FetchUrlContentRepository.getFetchUrlService();
    const storage = getStorageAdapter();
    const list = spyOn(storage, "listFilesByThread").mockResolvedValue([]);
    const write = spyOn(storage, "uploadFile").mockImplementation(() =>
      Promise.reject(new Error("Fixture cache disabled")),
    );
    const originalRequestDeadline = service.REQUEST_MODE_DEADLINE_MS;
    const originalBodyGrace = service.BODY_READ_GRACE_MS;
    Object.defineProperty(service, "REQUEST_MODE_DEADLINE_MS", {
      value: 35,
      configurable: true,
    });
    Object.defineProperty(service, "BODY_READ_GRACE_MS", {
      value: 150,
      configurable: true,
    });
    const url = `https://raw.githubusercontent.com/org/repo/${crypto.randomUUID()}.txt`;
    const bodyText = JSON.stringify({
      data: "success",
      solution: {
        currentUrl: url,
        response: "<main>Completed after headers arrived near deadline</main>",
        statusCode: 200,
        verified: true,
      },
      timeElapsed: 45,
    });
    const fixture = Object.assign(
      async (
        ...[, init]: [input: RequestInfo | URL, init?: RequestInit]
      ): Promise<Response> => {
        // Headers arrive 20 ms into the 35 ms deadline (only 15 ms remaining).
        await Bun.sleep(20);
        const signal = init?.signal;
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller): void {
              const onAbort = (): void => {
                controller.error(
                  signal?.reason instanceof Error
                    ? signal.reason
                    : new DOMException("The operation timed out.", "TimeoutError"),
                );
              };
              signal?.addEventListener("abort", onAbort, { once: true });
              // Body completes 40 ms after headers (past the 35 ms headers
              // deadline, well within the 150 ms body-read grace).
              setTimeout(() => {
                signal?.removeEventListener("abort", onAbort);
                if (!signal?.aborted) {
                  controller.enqueue(new TextEncoder().encode(bodyText));
                  controller.close();
                }
              }, 40);
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
      { preconnect: globalThis.fetch.preconnect },
    );
    try {
      const result = await service.fetchUrl(url, fixture);
      expect(result).toMatchObject({
        ok: true,
        data: {
          statusCode: 200,
          content: "Completed after headers arrived near deadline",
        },
      });
    } finally {
      Object.defineProperty(service, "REQUEST_MODE_DEADLINE_MS", {
        value: originalRequestDeadline,
        configurable: true,
      });
      Object.defineProperty(service, "BODY_READ_GRACE_MS", {
        value: originalBodyGrace,
        configurable: true,
      });
      list.mockRestore();
      write.mockRestore();
    }
  });

  it("still aborts with proxyBodyRead deadline when a response body stalls past the body-read grace", async () => {
    const service = FetchUrlContentRepository.getFetchUrlService();
    const storage = getStorageAdapter();
    const list = spyOn(storage, "listFilesByThread").mockResolvedValue([]);
    const write = spyOn(storage, "uploadFile").mockImplementation(() =>
      Promise.reject(new Error("Fixture cache disabled")),
    );
    const originalRequestDeadline = service.REQUEST_MODE_DEADLINE_MS;
    const originalBrowserDeadline = service.BROWSER_DEADLINE_MS;
    const originalBodyGrace = service.BODY_READ_GRACE_MS;
    Object.defineProperty(service, "REQUEST_MODE_DEADLINE_MS", {
      value: 25,
      configurable: true,
    });
    Object.defineProperty(service, "BROWSER_DEADLINE_MS", {
      value: 25,
      configurable: true,
    });
    Object.defineProperty(service, "BODY_READ_GRACE_MS", {
      value: 40,
      configurable: true,
    });
    const url = `https://raw.githubusercontent.com/org/repo/${crypto.randomUUID()}.txt`;
    const fixture = Object.assign(
      async (
        ...[, init]: [input: RequestInfo | URL, init?: RequestInit]
      ): Promise<Response> => {
        await Bun.sleep(10);
        const signal = init?.signal;
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller): void {
              signal?.addEventListener(
                "abort",
                () => {
                  controller.error(
                    signal.reason instanceof Error
                      ? signal.reason
                      : new DOMException("The operation timed out.", "TimeoutError"),
                  );
                },
                { once: true },
              );
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
      { preconnect: globalThis.fetch.preconnect },
    );
    try {
      const result = await service.fetchUrl(url, fixture);
      expect(result).toMatchObject({
        ok: false,
        failureStage: "proxy-body",
        proxyBodyRead: "deadline",
        deadlineFired: true,
      });
    } finally {
      Object.defineProperty(service, "REQUEST_MODE_DEADLINE_MS", {
        value: originalRequestDeadline,
        configurable: true,
      });
      Object.defineProperty(service, "BROWSER_DEADLINE_MS", {
        value: originalBrowserDeadline,
        configurable: true,
      });
      Object.defineProperty(service, "BODY_READ_GRACE_MS", {
        value: originalBodyGrace,
        configurable: true,
      });
      list.mockRestore();
      write.mockRestore();
    }
  });

  it("counts a scraper caller error for curl and warns for our clients", async () => {
    // Prod KNanWBxhB-EYYNPO: curl asked for http://localtest.me (a public
    // name for 127.0.0.1); the scraper answered 400 and so did we.
    const apiKey = agentEnv.SCRAPPEY_API_KEY;
    agentEnv.SCRAPPEY_API_KEY = "local-proxy-fixture";
    const service = FetchUrlContentRepository.getFetchUrlService();
    const fetchUrl = service.fetchUrl.bind(service);
    const list = spyOn(
      getStorageAdapter(),
      "listFilesByThread",
    ).mockResolvedValue([]);
    const fixture = proxyResponse(() =>
      Response.json({ error: "Invalid url" }, { status: 400 }),
    );
    const scrape = spyOn(service, "fetchUrl").mockImplementation((input) =>
      fetchUrl(input, fixture),
    );
    const { t } = scopedTranslation.scopedT("en-US");
    const run = async (userAgent: string) => {
      const logger = createEndpointLogger(false, "en-US");
      const info = spyOn(logger, "info").mockImplementation(() => undefined);
      const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
      const request = new NextRequest(
        "https://example.test/api/en-US/vibe/agent/fetch-url-content",
        { headers: { "user-agent": userAgent, cookie: "lead_id=fixture" } },
      );
      setHttpSecurityContext(logger, request.headers, undefined, request);
      const result = await FetchUrlContentRepository.fetchUrl(
        `http://localtest.me/${crypto.randomUUID()}`,
        undefined,
        logger,
        t,
        rootlessToolExecutionContext(),
      );
      expect(result).toMatchObject({
        success: false,
        errorType: ErrorResponseTypes.BAD_REQUEST,
      });
      return { info, warn };
    };
    try {
      const curl = await run("curl/8.22.0");
      expect(curl.warn).not.toHaveBeenCalledWith(
        "Fetch URL error",
        expect.anything(),
      );
      expect(curl.info).toHaveBeenCalledWith(
        OperationalOutcome.HTTP_TOOL_REQUEST_REJECTED,
        expect.objectContaining({ isCallerError: true }),
      );
      const app = await run("okhttp/4.12.0");
      expect(app.warn).toHaveBeenCalledWith(
        "Fetch URL error",
        expect.objectContaining({ isCallerError: true }),
      );
    } finally {
      scrape.mockRestore();
      list.mockRestore();
      agentEnv.SCRAPPEY_API_KEY = apiKey;
    }
  });

  it("keeps supplier session receipts on recovered CODE-0048 failures and remembers the host as quiet-browser", async () => {
    const restore = withShortHedge();
    const apiKey = agentEnv.SCRAPPEY_API_KEY;
    agentEnv.SCRAPPEY_API_KEY = "test-scrappey-key";
    const service = FetchUrlContentRepository.getFetchUrlService();
    const fetchUrl = service.fetchUrl.bind(service);
    const list = spyOn(
      getStorageAdapter(),
      "listFilesByThread",
    ).mockResolvedValue([]);
    const write = spyOn(getStorageAdapter(), "uploadFile").mockImplementation(
      () => Promise.reject(new Error("Fixture cache disabled")),
    );
    const host = `recovered-code48-${crypto.randomUUID()}.test`;
    const firstUrl = `https://${host}/first`;
    const secondUrl = `https://${host}/second`;
    const sessionId = crypto.randomUUID();
    const seen: ScrapeAttempt["mode"][] = [];
    const logger = createEndpointLogger(false, "en-US");
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const { t } = scopedTranslation.scopedT("en-US");

    let currentUrl = firstUrl;
    const fixture = laneFetch(
      async () => {
        await Bun.sleep(25);
        return Response.json({
          data: "success",
          timeElapsed: 18,
          solution: {
            currentUrl,
            response: "<main>Recovered page content</main>",
            statusCode: 200,
            verified: true,
          },
        });
      },
      async () => {
        // Stay quiet past the 5 ms hedge mark, then fail with CODE-0048 407.
        await Bun.sleep(15);
        return Response.json(
          {
            data: "error",
            session: sessionId,
            error: "CODE-0048",
            timeElapsed: 14,
            solution: { verified: false, statusCode: 407 },
          },
          { status: 500 },
        );
      },
      seen,
    );
    const scrape = spyOn(service, "fetchUrl").mockImplementation((target) =>
      fetchUrl(target, fixture),
    );
    try {
      const first = await FetchUrlContentRepository.fetchUrl(
        firstUrl,
        undefined,
        logger,
        t,
        rootlessToolExecutionContext(),
      );
      expect(first.success).toBe(true);
      expect(seen).toEqual(["browser", "request"]);
      expect(error).toHaveBeenCalledTimes(1);
      expect(error).toHaveBeenCalledWith(
        "Fetch URL error",
        expect.objectContaining({
          provider: "scrappey",
          recovered: true,
          recoveredBy: "request",
          scraperMode: "browser",
          startedAt: expect.any(String),
          deadlineMs: service.BROWSER_DEADLINE_MS,
          deadlineFired: false,
          failureStage: "proxy-status",
          failureKind: "proxy-authentication",
          upstreamStatus: 500,
          targetStatusCode: 407,
          solutionVerified: false,
          proxyErrorCode: "CODE-0048",
          proxySessionId: sessionId,
          proxyBodyStatus: "error",
          proxyBodyRead: "complete",
          proxyReportedElapsedMs: 14,
          otherAttemptsAtStart: expect.any(Number),
          otherAttemptsAtFinish: expect.any(Number),
          providerStepEvidence: expect.objectContaining({
            command: "request.get",
            requestTypeField: "omitted",
          }),
          targetHost: host,
        }),
      );

      // Restore production 12 s hedge mark: sibling page on the same host must
      // start both lanes immediately via quiet-browser-host memory.
      restore();
      currentUrl = secondUrl;
      seen.length = 0;
      const toolCallId = `quiet-sibling-${crypto.randomUUID()}`;
      const startedAt = performance.now();
      const second = await FetchUrlContentRepository.fetchUrl(
        secondUrl,
        undefined,
        logger,
        t,
        { ...rootlessToolExecutionContext(), callerToolCallId: toolCallId },
      );
      expect(second.success).toBe(true);
      expect(performance.now() - startedAt).toBeLessThan(2_000);
      expect(seen).toEqual(["browser", "request"]);
      expect(takeFetchUrlTurnTiming(toolCallId)).toMatchObject({
        winningLane: "request",
        laneMemory: "quiet-browser-host",
      });
    } finally {
      scrape.mockRestore();
      error.mockRestore();
      info.mockRestore();
      list.mockRestore();
      write.mockRestore();
      agentEnv.SCRAPPEY_API_KEY = apiKey;
      restore();
    }
  });

  it("keeps peer-header and deadline receipts when a hedged request times out and browser recovers", async () => {
    const restore = withShortHedge();
    const apiKey = agentEnv.SCRAPPEY_API_KEY;
    agentEnv.SCRAPPEY_API_KEY = "test-scrappey-key";
    const service = FetchUrlContentRepository.getFetchUrlService();
    const fetchUrl = service.fetchUrl.bind(service);
    const originalRequestDeadline = service.REQUEST_MODE_DEADLINE_MS;
    Object.defineProperty(service, "REQUEST_MODE_DEADLINE_MS", {
      value: 20,
      configurable: true,
    });
    const list = spyOn(
      getStorageAdapter(),
      "listFilesByThread",
    ).mockResolvedValue([]);
    const write = spyOn(getStorageAdapter(), "uploadFile").mockImplementation(
      () => Promise.reject(new Error("Fixture cache disabled")),
    );
    const host = `recovered-deadline-${crypto.randomUUID()}.test`;
    const url = `https://${host}/repo`;
    const logger = createEndpointLogger(false, "en-US");
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const { t } = scopedTranslation.scopedT("en-US");
    const fixture: typeof fetch = Object.assign(
      async (...[, init]: [input: RequestInfo | URL, init?: RequestInit]) => {
        const isRequest =
          typeof init?.body === "string" &&
          init.body.includes('"requestType":"request"');
        if (isRequest) {
          return hanging(init?.signal);
        }
        await Bun.sleep(45);
        return Response.json({
          data: "success",
          timeElapsed: 40,
          solution: {
            currentUrl: url,
            response: "<main>Browser recovered page</main>",
            statusCode: 200,
            verified: true,
          },
        });
      },
      { preconnect: fetch.preconnect },
    );
    const scrape = spyOn(service, "fetchUrl").mockImplementation((target) =>
      fetchUrl(target, fixture),
    );
    try {
      const result = await FetchUrlContentRepository.fetchUrl(
        url,
        undefined,
        logger,
        t,
        rootlessToolExecutionContext(),
      );
      expect(result.success).toBe(true);
      expect(error).toHaveBeenCalledWith(
        "Fetch URL error",
        expect.objectContaining({
          provider: "scrappey",
          recovered: true,
          recoveredBy: "browser",
          scraperMode: "request",
          startedAt: expect.any(String),
          deadlineMs: 20,
          deadlineFired: true,
          failureStage: "proxy-headers",
          failureKind: "deadline",
          isTimeout: true,
          otherAttemptsAtStart: expect.any(Number),
          otherAttemptsAtFinish: expect.any(Number),
          providerStepEvidence: expect.objectContaining({
            command: "request.get",
            requestTypeField: "request",
            peerHeadersDuringAttempt: expect.objectContaining({
              browser: expect.any(Number),
              request: expect.any(Number),
            }),
          }),
          targetHost: host,
        }),
      );
    } finally {
      Object.defineProperty(service, "REQUEST_MODE_DEADLINE_MS", {
        value: originalRequestDeadline,
        configurable: true,
      });
      scrape.mockRestore();
      error.mockRestore();
      info.mockRestore();
      list.mockRestore();
      write.mockRestore();
      agentEnv.SCRAPPEY_API_KEY = apiKey;
      restore();
    }
  });

  it("attributes concurrent browser wait after a non-terminal request refusal to Scrappey rather than ownMs", async () => {
    const restore = withShortHedge();
    const apiKey = agentEnv.SCRAPPEY_API_KEY;
    agentEnv.SCRAPPEY_API_KEY = "test-scrappey-key";
    const service = FetchUrlContentRepository.getFetchUrlService();
    const fetchUrl = service.fetchUrl.bind(service);
    const originalBrowserDeadline = service.BROWSER_DEADLINE_MS;
    Object.defineProperty(service, "BROWSER_DEADLINE_MS", {
      value: 120,
      configurable: true,
    });
    const list = spyOn(
      getStorageAdapter(),
      "listFilesByThread",
    ).mockResolvedValue([]);
    const url = `https://slow-refusal-${crypto.randomUUID()}.test/page`;
    const toolCallId = `refusal-span-${crypto.randomUUID()}`;
    const logger = createEndpointLogger(false, "en-US");
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const { t } = scopedTranslation.scopedT("en-US");
    const seen: ScrapeAttempt["mode"][] = [];
    const fixture = laneFetch(
      async () => {
        await Bun.sleep(10);
        return Response.json({
          data: "success",
          timeElapsed: 8,
          solution: {
            currentUrl: url,
            response: "<html><body>Unprocessable</body></html>",
            statusCode: 422,
            verified: true,
          },
        });
      },
      hanging,
      seen,
    );
    const scrape = spyOn(service, "fetchUrl").mockImplementation((target) =>
      fetchUrl(target, fixture),
    );
    try {
      const result = await FetchUrlContentRepository.fetchUrl(
        url,
        undefined,
        logger,
        t,
        { ...rootlessToolExecutionContext(), callerToolCallId: toolCallId },
      );
      expect(result).toMatchObject({
        success: true,
        isErrorResponse: true,
        data: { statusCode: 422, fetchedUrl: url },
      });
      expect(seen).toEqual(["browser", "request"]);
      const lanes = takeFetchUrlTurnTiming(toolCallId);
      expect(lanes).toMatchObject({
        winningLane: "request",
        siteRefusalStatus: 422,
        otherLane: { mode: "browser", outcome: "failed" },
      });
      // Browser sat for ~120 ms while request verified 422 at ~15 ms.
      // ownMs must not absorb the ~105 ms of concurrent Scrappey browser wait.
      expect(lanes?.fetchMs).toBeGreaterThanOrEqual(100);
      expect(lanes?.ownMs).toBeLessThan(40);
    } finally {
      Object.defineProperty(service, "BROWSER_DEADLINE_MS", {
        value: originalBrowserDeadline,
        configurable: true,
      });
      scrape.mockRestore();
      error.mockRestore();
      info.mockRestore();
      list.mockRestore();
      agentEnv.SCRAPPEY_API_KEY = apiKey;
      restore();
    }
  });
});
