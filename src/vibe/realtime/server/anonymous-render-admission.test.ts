/**
 * Anonymous page renders are capped per client network and per node, so a
 * distributed scraper burst cannot hold hundreds of renders open on the one
 * renderer thread (S2 2026-12-08 06:20, 362 in flight, renderer killed).
 */

import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";

import { AUTH_TOKEN_COOKIE_NAME, LEAD_ID_COOKIE_NAME } from "@/env/constants";

import { defaultLocale } from "../../core/i18n/core/config";
import { OperationalOutcome } from "../../logger/operational-outcomes";
import { createEndpointLogger } from "../../logger/server";
import type { LoggerMetadata } from "../../logger/types";
import {
  GUEST_LEAD_DB_BUDGET_MS,
  LEAD_CHECKOUT_DELAY_HEADER,
  LEAD_CONGESTION_DELAY_MS,
} from "../core/proxy-timing";
import {
  admitAnonymousRender,
  ANONYMOUS_RENDER_SHED_READINESS,
  ANONYMOUS_RENDERS_MIN_TOTAL,
  ANONYMOUS_RENDERS_PER_NETWORK,
  ANONYMOUS_RENDERS_TOTAL,
  anonymousRenderLimits,
  anonymousRendersInFlight,
  clientNetworkKey,
  reportAnonymousRenderLeadDelay,
  resetAnonymousRenderLimit,
  waitForAnonymousRender,
} from "./anonymous-render-admission";
import { handleHttpProxy } from "./http-proxy";

const logger = createEndpointLogger(false, defaultLocale);

describe("clientNetworkKey", () => {
  it("groups IPv4 by /16 and IPv6 by /48", () => {
    expect(clientNetworkKey("203.0.113.7")).toBe("203.0.0.0/16");
    expect(clientNetworkKey("::ffff:198.51.100.20")).toBe("198.51.0.0/16");
    expect(clientNetworkKey("2001:db8:abcd:12::1")).toBe("2001:db8:abcd::/48");
    expect(clientNetworkKey("2001:db8::1")).toBe("2001:db8:0::/48");
    expect(clientNetworkKey("[2001:0db8:0001::5]")).toBe("2001:db8:1::/48");
  });

  it("rejects values that are not addresses", () => {
    expect(clientNetworkKey("unknown")).toBeUndefined();
    expect(clientNetworkKey("300.1.2.3")).toBeUndefined();
    expect(clientNetworkKey("1::2::3")).toBeUndefined();
  });
});

describe("admitAnonymousRender", () => {
  it("caps one network, keeps others open, and frees slots on release", () => {
    const slots = [];
    for (let i = 0; i < ANONYMOUS_RENDERS_PER_NETWORK; i++) {
      const admission = admitAnonymousRender(
        new Headers({ "x-forwarded-for": `203.0.${String(i)}.9` }),
      );
      expect(admission?.admitted).toBe(true);
      if (admission?.admitted) {
        slots.push(admission.slot);
      }
    }
    const refused = admitAnonymousRender(
      new Headers({ "x-forwarded-for": "203.0.200.1, 10.0.0.1" }),
    );
    expect(refused).toMatchObject({
      admitted: false,
      scope: "network",
      network: "203.0.0.0/16",
    });
    const otherNetwork = admitAnonymousRender(
      new Headers({ "x-forwarded-for": "198.51.100.1" }),
    );
    expect(otherNetwork?.admitted).toBe(true);
    if (otherNetwork?.admitted) {
      otherNetwork.slot.release();
    }
    for (const slot of slots) {
      slot.release();
      slot.release();
    }
    expect(anonymousRendersInFlight()).toBe(0);
    const reopened = admitAnonymousRender(
      new Headers({ "x-forwarded-for": "203.0.1.1" }),
    );
    expect(reopened?.admitted).toBe(true);
    if (reopened?.admitted) {
      reopened.slot.release();
    }
  });

  it("caps the node across many networks", () => {
    const slots = [];
    for (let i = 0; anonymousRendersInFlight() < ANONYMOUS_RENDERS_TOTAL; i++) {
      const admission = admitAnonymousRender(
        new Headers({ "x-forwarded-for": `10.${String(i)}.0.1` }),
      );
      if (admission?.admitted) {
        slots.push(admission.slot);
      }
    }
    expect(
      admitAnonymousRender(new Headers({ "x-forwarded-for": "192.0.2.1" })),
    ).toMatchObject({ admitted: false, scope: "total" });
    for (const slot of slots) {
      slot.release();
    }
    expect(anonymousRendersInFlight()).toBe(0);
  });

  it("lets a page's own prefetches past the network cap but not the node cap", () => {
    // Prod 2026-12-08 09:01: a real Chrome on the story pages had its link
    // prefetches shed. Those carry same-origin fetch metadata and the lead
    // cookie; the 06:20 scraper sent neither.
    const inApp = (ip: string): Headers =>
      new Headers({
        "x-forwarded-for": ip,
        "sec-fetch-site": "same-origin",
        cookie: `${LEAD_ID_COOKIE_NAME}=lead-fixture`,
      });
    const slots = [];
    for (let i = 0; i < ANONYMOUS_RENDERS_PER_NETWORK; i++) {
      const admission = admitAnonymousRender(
        new Headers({ "x-forwarded-for": `203.0.${String(i)}.9` }),
      );
      if (admission?.admitted) {
        slots.push(admission.slot);
      }
    }
    // The network is full for cookieless or cross-site requests ...
    expect(
      admitAnonymousRender(
        new Headers({
          "x-forwarded-for": "203.0.50.1",
          cookie: `${LEAD_ID_COOKIE_NAME}=lead-fixture`,
        }),
      ),
    ).toMatchObject({ admitted: false, scope: "network" });
    // ... but in-app requests from it are admitted and hold a node slot.
    for (let i = 0; anonymousRendersInFlight() < ANONYMOUS_RENDERS_TOTAL; i++) {
      const admission = admitAnonymousRender(inApp(`203.0.60.${String(i)}`));
      expect(admission?.admitted).toBe(true);
      if (admission?.admitted) {
        slots.push(admission.slot);
      }
    }
    expect(admitAnonymousRender(inApp("203.0.61.1"))).toMatchObject({
      admitted: false,
      scope: "total",
    });
    for (const slot of slots) {
      slot.release();
    }
    expect(anonymousRendersInFlight()).toBe(0);
    // In-app releases never touched the network count: it is free again.
    const after = admitAnonymousRender(
      new Headers({ "x-forwarded-for": "203.0.70.1" }),
    );
    expect(after?.admitted).toBe(true);
    if (after?.admitted) {
      after.slot.release();
    }
  });

  it("halves the node limit while guest lead checkouts queue and regrows it on fast pages", () => {
    // Prod S2 2026-12-08 11:33: three scraper /16s held 8 renders each (24,
    // far under the fixed node cap of 48) and still queued guest lead
    // checkouts past their budget. The limit must follow the lead pool.
    resetAnonymousRenderLimit();
    const slots = [];
    for (const network of ["198.18", "198.19", "203.0"]) {
      for (let i = 0; i < ANONYMOUS_RENDERS_PER_NETWORK; i++) {
        const admission = admitAnonymousRender(
          new Headers({ "x-forwarded-for": `${network}.${String(i)}.9` }),
        );
        expect(admission?.admitted).toBe(true);
        if (admission?.admitted) {
          slots.push(admission.slot);
        }
      }
    }
    expect(anonymousRendersInFlight()).toBe(24);

    const congestedAt = 10_000;
    reportAnonymousRenderLeadDelay(LEAD_CONGESTION_DELAY_MS, congestedAt);
    expect(anonymousRenderLimits()).toEqual({ total: 12, network: 3 });
    // Responses rendered before the cut still report the old load.
    reportAnonymousRenderLeadDelay(GUEST_LEAD_DB_BUDGET_MS, congestedAt + 10);
    expect(anonymousRenderLimits().total).toBe(12);
    expect(
      admitAnonymousRender(new Headers({ "x-forwarded-for": "192.0.2.1" })),
    ).toMatchObject({ admitted: false, scope: "total" });

    reportAnonymousRenderLeadDelay(
      GUEST_LEAD_DB_BUDGET_MS,
      congestedAt + GUEST_LEAD_DB_BUDGET_MS,
    );
    expect(anonymousRenderLimits()).toEqual({ total: 6, network: 1 });
    reportAnonymousRenderLeadDelay(
      GUEST_LEAD_DB_BUDGET_MS,
      congestedAt + 2 * GUEST_LEAD_DB_BUDGET_MS,
    );
    expect(anonymousRenderLimits().total).toBe(ANONYMOUS_RENDERS_MIN_TOTAL);

    for (const slot of slots) {
      slot.release();
    }
    // One network now holds a single slot of the reduced capacity.
    const first = admitAnonymousRender(
      new Headers({ "x-forwarded-for": "198.19.1.1" }),
    );
    expect(first?.admitted).toBe(true);
    expect(
      admitAnonymousRender(new Headers({ "x-forwarded-for": "198.19.2.2" })),
    ).toMatchObject({ admitted: false, scope: "network" });
    const other = admitAnonymousRender(
      new Headers({ "x-forwarded-for": "198.51.100.1" }),
    );
    expect(other?.admitted).toBe(true);
    if (first?.admitted) {
      first.slot.release();
    }
    if (other?.admitted) {
      other.slot.release();
    }

    for (let i = 0; i < 2000; i++) {
      reportAnonymousRenderLeadDelay(LEAD_CONGESTION_DELAY_MS - 1);
    }
    expect(anonymousRenderLimits()).toEqual({
      total: ANONYMOUS_RENDERS_TOTAL,
      network: ANONYMOUS_RENDERS_PER_NETWORK,
    });
    expect(anonymousRendersInFlight()).toBe(0);
    resetAnonymousRenderLimit();
  });

  it("keeps the limit when a slow checkout meets few anonymous renders", () => {
    // Prod S1 2026-12-11 18:47: warm-up and signed-in pages after a deploy
    // met a cold lead pool with 0-1 anonymous renders in flight; the limit
    // fell from 48 to 4 and a visitor's prefetches were shed during the
    // peer's drain at 1-3 renders in flight.
    resetAnonymousRenderLimit();
    reportAnonymousRenderLeadDelay(GUEST_LEAD_DB_BUDGET_MS, 50_000);
    expect(anonymousRenderLimits()).toEqual({
      total: ANONYMOUS_RENDERS_TOTAL,
      network: ANONYMOUS_RENDERS_PER_NETWORK,
    });
    const slots = [];
    for (let i = 0; i < ANONYMOUS_RENDERS_TOTAL / 2; i++) {
      const admission = admitAnonymousRender(
        new Headers({ "x-forwarded-for": `10.${String(i)}.0.1` }),
      );
      if (admission?.admitted) {
        slots.push(admission.slot);
      }
    }
    expect(slots).toHaveLength(ANONYMOUS_RENDERS_TOTAL / 2);
    reportAnonymousRenderLeadDelay(GUEST_LEAD_DB_BUDGET_MS, 60_000);
    expect(anonymousRenderLimits().total).toBe(ANONYMOUS_RENDERS_TOTAL / 4);
    for (const slot of slots) {
      slot.release();
    }
    resetAnonymousRenderLimit();
  });

  it("never caps signed-in visitors or requests without an edge address", () => {
    expect(
      admitAnonymousRender(
        new Headers({
          "x-forwarded-for": "203.0.113.7",
          cookie: `a=1; ${AUTH_TOKEN_COOKIE_NAME}=session`,
        }),
      ),
    ).toBeUndefined();
    expect(admitAnonymousRender(new Headers())).toBeUndefined();
  });

  it("reserves render slots for navigations during a distributed crawl", async () => {
    const crawler = (ip: string): Headers =>
      new Headers({ "x-forwarded-for": ip, "user-agent": "ExampleCrawler/1" });
    const slots = [];
    const backgroundLimit = ANONYMOUS_RENDERS_TOTAL - ANONYMOUS_RENDERS_PER_NETWORK;
    for (let i = 0; i < backgroundLimit; i++) {
      const admission = admitAnonymousRender(crawler(`10.${String(i)}.0.1`));
      if (admission?.admitted) slots.push(admission.slot);
    }
    expect(slots).toHaveLength(backgroundLimit);
    const headers = crawler("203.0.113.1");
    const refusal = admitAnonymousRender(headers);
    expect(refusal?.admitted).toBe(false);
    if (!refusal || refusal.admitted) return;
    const client = new AbortController();
    const abandoned = waitForAnonymousRender(headers, refusal, client.signal);
    client.abort();
    expect(await abandoned).toBe(refusal);
    const queued = waitForAnonymousRender(headers, refusal, new AbortController().signal);
    const visitor = admitAnonymousRender(new Headers({ "x-forwarded-for": "203.0.113.2" }));
    expect(visitor?.admitted).toBe(true);
    if (visitor?.admitted) visitor.slot.release();
    slots.shift()?.release();
    const admitted = await queued;
    expect(admitted.admitted).toBe(true);
    if (admitted.admitted) admitted.slot.release();
    for (const slot of slots) slot.release();
    expect(anonymousRendersInFlight()).toBe(0);
  });
});

describe("proxy admission", () => {
  let upstream: ReturnType<typeof Bun.serve>;
  let renders = 0;
  let finishRenders = Promise.withResolvers<void>();

  beforeAll(() => {
    upstream = Bun.serve({
      port: 0,
      fetch: async () => {
        renders++;
        await finishRenders.promise;
        return new Response("<html>page</html>", {
          headers: {
            "content-type": "text/html",
            [LEAD_CHECKOUT_DELAY_HEADER]: "0",
          },
        });
      },
    });
  });

  afterAll(async () => {
    await upstream.stop(true);
  });

  it("answers renders over the network cap with the retry page and counts them", async () => {
    expect(anonymousRendersInFlight()).toBe(0);
    const info = mock((_message: string, ..._metadata: LoggerMetadata[]) => {});
    const ctx = {
      nextPort: upstream.port ?? 0,
      logger: { ...logger, info },
      isShuttingDown: (): boolean => false,
    };
    const page = (ip: string, cookie?: string, pageRenderTimeoutMs?: number): Promise<Response> =>
      handleHttpProxy(
        new Request("http://127.0.0.1:3000/en-US/story", {
          headers: {
            "x-forwarded-for": ip,
            accept: "text/html",
            ...(cookie ? { cookie } : {}),
          },
        }),
        { ...ctx, pageRenderTimeoutMs },
      );

    const admitted = Array.from({ length: ANONYMOUS_RENDERS_PER_NETWORK }, (_, i) =>
      page(`203.0.${String(i)}.50`),
    );
    while (renders < ANONYMOUS_RENDERS_PER_NETWORK) {
      await Bun.sleep(5);
    }
    const shed = await page("203.0.99.1", undefined, 10);
    expect(shed.status).toBe(503);
    expect(shed.headers.get("retry-after")).toBe("5");
    // The edge 503 reporter skips this marker: the shed is counted here.
    expect(shed.headers.get("x-ha-readiness")).toBe(
      ANONYMOUS_RENDER_SHED_READINESS,
    );
    expect(shed.headers.get("x-ha-readiness-detail")).toBe(
      "renderer-capacity-network",
    );
    expect(shed.headers.get("content-type")).toContain("text/html");
    expect(await shed.text()).toContain("<!DOCTYPE html>");
    expect(renders).toBe(ANONYMOUS_RENDERS_PER_NETWORK);

    const signedIn = page("203.0.99.2", `${AUTH_TOKEN_COOKIE_NAME}=session`);
    while (renders < ANONYMOUS_RENDERS_PER_NETWORK + 1) {
      await Bun.sleep(5);
    }

    finishRenders.resolve();
    for (const response of await Promise.all([...admitted, signedIn])) {
      expect(response.status).toBe(200);
      // The renderer's lead pool signal never reaches the client.
      expect(response.headers.has(LEAD_CHECKOUT_DELAY_HEADER)).toBe(false);
      expect(await response.text()).toBe("<html>page</html>");
    }
    expect(anonymousRendersInFlight()).toBe(0);

    finishRenders = Promise.withResolvers<void>();
    finishRenders.resolve();
    const afterBurst = await page("203.0.99.3");
    expect(afterBurst.status).toBe(200);
    await afterBurst.text();

    await Bun.sleep(1100);
    expect(info).toHaveBeenCalledWith(
      OperationalOutcome.ANONYMOUS_RENDER_SHED,
      expect.objectContaining({
        outcomeCount: 1,
        networkCapShed: 1,
        topNetworks: "203.0.0.0/16 x1",
      }),
    );
  });

  it("queues the ten-read burst while schema misses and API calls skip render admission", async () => {
    const ctx = {
      nextPort: upstream.port ?? 0,
      logger,
      isShuttingDown: (): boolean => false,
    };
    const request = (path: string, body?: string): Promise<Response> =>
      handleHttpProxy(
        new Request(`http://127.0.0.1:3000${path}`, {
          method: body === undefined ? "GET" : "POST",
          body,
          headers: {
            "x-forwarded-for": "203.0.113.50",
            "user-agent": "ExampleCrawler/1",
            ...(body === undefined ? {} : { "content-type": "application/json" }),
          },
        }),
        ctx,
      );
    const before = renders;
    finishRenders = Promise.withResolvers<void>();
    const pages = Array.from({ length: 10 }, (_, i) =>
      request(i === 0 ? "/en-GLOBAL/docs/api" : `/pt-BR/models/model-${String(i)}`).then(async (response) => {
        await response.text();
        return response.status;
      }),
    );
    while (renders < before + ANONYMOUS_RENDERS_PER_NETWORK) {
      await Bun.sleep(5);
    }
    expect(anonymousRendersInFlight()).toBe(ANONYMOUS_RENDERS_PER_NETWORK);
    for (const path of ["/v2/api.yaml", "/v1/oas.yaml", "/en-GLOBAL/v2/oas.yaml", "/v2/swagger"]) {
      expect((await request(path)).status).toBe(404);
    }
    expect(renders).toBe(before + ANONYMOUS_RENDERS_PER_NETWORK);
    const apiRequests = [
      request("/v1/models"),
      request("/api/en-GLOBAL/vibe/agent/skills/favorites"),
      request("/api/en-GLOBAL/leads/tracking", JSON.stringify({ fixture: true })),
    ];
    while (renders < before + ANONYMOUS_RENDERS_PER_NETWORK + apiRequests.length) {
      await Bun.sleep(5);
    }
    expect(anonymousRendersInFlight()).toBe(ANONYMOUS_RENDERS_PER_NETWORK);
    finishRenders.resolve();
    for (const response of await Promise.all(apiRequests)) {
      expect(response.status).toBe(200);
      await response.text();
    }
    expect(await Promise.all(pages)).toEqual(Array<number>(10).fill(200));
    expect(anonymousRendersInFlight()).toBe(0);
  });
});
