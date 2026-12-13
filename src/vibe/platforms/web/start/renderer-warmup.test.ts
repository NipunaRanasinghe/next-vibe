import { expect, it } from "bun:test";

import { matchRegisteredApiRoute } from "../middleware/registered-api-route";
import { RENDERER_WARMUP_HEADER } from "../renderer-warmup-token";
import {
  mergeCookies,
  RENDERER_WARMUP_USER_AGENT,
  warmRenderer,
} from "./renderer-warmup";

it("keeps name=value pairs of Set-Cookie answers, later values win", () => {
  const jar = new Map<string, string>();
  mergeCookies(jar, ["lead_id=a; Path=/; HttpOnly; Secure", "csrf_token=b; Path=/"]);
  expect(mergeCookies(jar, ["lead_id=c; Path=/"])).toBe("lead_id=c; csrf_token=b");
});

it("requests every path in order as one guest and records failures", async () => {
  const seen: {
    url: string;
    cookie: string | null;
    ua: string | null;
    token: string | null;
  }[] = [];
  const steps = await warmRenderer({
    baseUrl: "http://127.0.0.1:1",
    token: "t".repeat(48),
    paths: ["/page", "/api/route", "/broken"],
    fetchImpl: (url, init) => {
      const headers = new Headers(init.headers);
      seen.push({
        url,
        cookie: headers.get("cookie"),
        ua: headers.get("user-agent"),
        token: headers.get(RENDERER_WARMUP_HEADER),
      });
      if (url.endsWith("/broken")) {
        return Promise.reject(new TypeError("connection refused"));
      }
      return Promise.resolve(
        new Response("ok", {
          status: url.endsWith("/page") ? 200 : 405,
          headers: url.endsWith("/page") ? { "set-cookie": "lead_id=l1; Path=/" } : {},
        }),
      );
    },
  });
  expect(seen.map((s) => s.url)).toEqual([
    "http://127.0.0.1:1/page",
    "http://127.0.0.1:1/api/route",
    "http://127.0.0.1:1/broken",
  ]);
  expect(seen[0]?.cookie).toBeNull();
  expect(seen[1]?.cookie).toBe("lead_id=l1");
  expect(seen.every((s) => s.ua === RENDERER_WARMUP_USER_AGENT)).toBe(true);
  expect(seen.every((s) => s.token === "t".repeat(48))).toBe(true);
  expect(steps.map((s) => [s.path, s.status, s.error])).toEqual([
    ["/page", 200, undefined],
    ["/api/route", 405, undefined],
    ["/broken", null, "TypeError"],
  ]);
});

it("warms the read API modules using an unimplemented method", async () => {
  const paths = [
    "/api/en-US/vibe/agent/models/uncensored-consent",
    "/api/en-US/vibe/agent/skills/favorites",
    "/api/en-US/leads/tracking",
    "/api/en-GLOBAL/analytics/web-vitals",
  ];
  const steps = await warmRenderer({
    baseUrl: "http://127.0.0.1:1",
    token: "t".repeat(48),
    paths,
    fetchImpl: (url, init) => {
      expect(init.method).toBe("PUT");
      const route = new URL(url).pathname.split("/").slice(3);
      expect(matchRegisteredApiRoute(route, init.method ?? "").kind).toBe(
        "method-not-allowed",
      );
      return Promise.resolve(new Response(null, { status: 405 }));
    },
  });
  expect(steps.map(({ status }) => status)).toEqual([405, 405, 405, 405]);
});

it("renders the signed-out chat and help pages before opening the proxy", async () => {
  const steps = await warmRenderer({
    baseUrl: "http://127.0.0.1:1",
    token: "t".repeat(48),
    fetchImpl: (url, init) => {
      const { pathname } = new URL(url);
      if (pathname === "/en-US/threads/private/new") {
        expect(init.redirect).toBe("manual");
        return Promise.resolve(new Response(null, { status: 307 }));
      }
      if (pathname.startsWith("/api/")) {
        return Promise.resolve(new Response(null, { status: 405 }));
      }
      expect(init.method).toBe("GET");
      return Promise.resolve(new Response(null, { status: 200 }));
    },
  });
  expect(steps.map(({ path, status }) => [path, status])).toContainEqual([
    "/en-GLOBAL/threads/incognito/new",
    200,
  ]);
  expect(steps.map(({ path, status }) => [path, status])).toContainEqual([
    "/en-GLOBAL/help",
    200,
  ]);
});
