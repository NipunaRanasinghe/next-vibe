import { expect, it } from "bun:test";
import { NextRequest } from "next-vibe/ui/lib/request";

import { coreEnv } from "../core/env";
import { OperationalOutcome } from "./operational-outcomes";

import {
  describeHttpCaller,
  emptyApiKeyBodyRejectionOutcome,
  foreignScriptRejectionOutcome,
  type HttpCaller,
  httpRefusalFingerprint,
  httpRefusalMetadata,
  isBrowserImpersonatingScript,
  isNonBrowserScriptCaller,
} from "./http-refusal";

function caller(ip: string, userId: string | null = null): HttpCaller {
  return {
    ip,
    ipSource: "ha-edge",
    userId,
    leadId: null,
    presentedLeadId: null,
    userAgentFamily: "chrome",
    cookieHeaderPresent: false,
    sessionCookiePresent: false,
    leadCookiePresent: false,
    authorizationPresent: false,
    reportedPageBuildId: null,
  };
}

const shape = ["POST", "analytics/web-vitals", "missing", "telemetry", "chrome"];

it("keeps one group per refusal shape across callers and keeps the caller in the sample", () => {
  const a = httpRefusalMetadata("middleware-identity", caller("203.0.113.1"), undefined, shape);
  const b = httpRefusalMetadata("middleware-identity", caller("203.0.113.2", "u"), undefined, shape);
  expect(httpRefusalFingerprint([a])).toBe(httpRefusalFingerprint([b]));
  expect(b.httpCaller.ip).toBe("203.0.113.2");
  const other = httpRefusalMetadata("middleware-identity", caller("203.0.113.1"), undefined, [
    "GET",
    ...shape.slice(1),
  ]);
  expect(httpRefusalFingerprint([other])).not.toBe(httpRefusalFingerprint([a]));
});

it("retains verified crawler telemetry separately from unverified automation", () => {
  const request = caller("203.0.113.1");
  const meta = httpRefusalMetadata("middleware-identity", request, {
    verifiedTelemetryCrawler: "meta",
  });
  const otherAddress = httpRefusalMetadata(
    "middleware-identity",
    caller("203.0.113.2"),
    { verifiedTelemetryCrawler: "meta" },
  );
  const unverified = httpRefusalMetadata("middleware-identity", request, {
    verifiedTelemetryCrawler: null,
  });
  const google = httpRefusalMetadata("middleware-identity", request, {
    verifiedTelemetryCrawler: "google",
  });

  expect(httpRefusalFingerprint([meta])).toBe(
    httpRefusalFingerprint([otherAddress]),
  );
  expect(
    new Set([
      meta.httpRefusalGroup,
      google.httpRefusalGroup,
      unverified.httpRefusalGroup,
    ]).size,
  ).toBe(3);
});

it("still groups per caller when no shape is given", () => {
  const a = httpRefusalMetadata("http-403:x", caller("203.0.113.1"));
  const b = httpRefusalMetadata("http-403:x", caller("203.0.113.2"));
  expect(httpRefusalFingerprint([a])).not.toBe(httpRefusalFingerprint([b]));
});

it("links one asserted lead across refusals without changing the route groups", () => {
  const lead = "00000000-0000-0000-0000-000000000001";
  const csrf = httpRefusalMetadata("csrf_header_missing", {
    ...caller("203.0.113.1"), presentedLeadId: lead,
  });
  const validation = httpRefusalMetadata("request-validation", {
    ...caller("203.0.113.2"), presentedLeadId: lead,
  });
  const invalidLead = httpRefusalMetadata("csrf_header_missing", {
    ...caller("203.0.113.1"), presentedLeadId: "unvalidated-cookie",
  });
  expect(csrf.presentedLeadTag).toMatch(/^[a-zA-Z0-9_-]{16}$/u);
  expect(csrf.presentedLeadTag).toBe(validation.presentedLeadTag);
  expect(csrf.presentedLeadTag).not.toContain(lead);
  expect(invalidLead.presentedLeadTag).toBeUndefined();
  expect(httpRefusalFingerprint([csrf])).toBe(httpRefusalFingerprint([invalidLead]));
  expect(httpRefusalFingerprint([csrf])).not.toBe(httpRefusalFingerprint([validation]));
});

it("keeps categorical browser evidence without retaining header values", () => {
  const request = new NextRequest(coreEnv.NEXT_PUBLIC_APP_URL, {
    headers: {
      origin: "chrome-extension://fixture-extension",
      referer: `${coreEnv.NEXT_PUBLIC_APP_URL}/private?token=fixture-only`,
      "sec-fetch-site": "cross-site",
      "sec-fetch-mode": "cors",
      "sec-fetch-dest": "unrecognized-value",
      "sec-ch-ua": '"Microsoft Edge";v="142"',
      "user-agent": "Mozilla/5.0 Electron/30.0 Edg/142.0",
    },
  });
  const callerEvidence = describeHttpCaller(request);
  expect(callerEvidence.userAgentPresent).toBe(true);
  expect(describeHttpCaller(new NextRequest(coreEnv.NEXT_PUBLIC_APP_URL)).userAgentPresent).toBe(false);
  expect(callerEvidence.requestContext).toEqual({
    origin: "extension",
    referer: "app",
    fetchSite: "cross-site",
    fetchMode: "cors",
    fetchDestination: null,
    edgeClientHint: true,
    electronUserAgent: true,
    httpToolUserAgent: false,
    apiCredentialPresent: false,
  });
  expect(JSON.stringify(callerEvidence)).not.toMatch(
    /fixture-extension|fixture-only|unrecognized-value/,
  );
});

it("recognizes a script reusing a browser user agent and never our own clients", () => {
  const context = {
    origin: null,
    referer: null,
    fetchSite: null,
    fetchMode: null,
    fetchDestination: null,
    edgeClientHint: false,
    electronUserAgent: false,
  };
  // Prod frD_eY1kXDUEfdZa: GET chat/threads/1 with a Chrome user agent, a lead
  // cookie and none of the headers Chrome sends.
  const scripted: HttpCaller = {
    ...caller("203.0.113.1"),
    leadCookiePresent: true,
    cookieHeaderPresent: true,
    requestContext: context,
  };
  expect(isBrowserImpersonatingScript(scripted)).toBe(true);
  // Prod tjRQnJXc890zc0xT: the same shape with a copied Origin and Referer.
  expect(
    isBrowserImpersonatingScript({
      ...scripted,
      sessionCookiePresent: true,
      requestContext: { ...context, origin: "app", referer: "app" },
    }),
  ).toBe(true);
  // Our web client: fetch metadata, referer and the page build header.
  expect(
    isBrowserImpersonatingScript({
      ...scripted,
      reportedPageBuildId: "1515ede70bf1a672784e5ccf531de25ac3122740",
      requestContext: {
        ...context,
        referer: "app",
        fetchSite: "same-origin",
        fetchMode: "cors",
        fetchDestination: "empty",
      },
    }),
  ).toBe(false);
  // A page build header alone marks our web client, even without metadata.
  expect(
    isBrowserImpersonatingScript({
      ...scripted,
      reportedPageBuildId: "1515ede70bf1a672784e5ccf531de25ac3122740",
    }),
  ).toBe(false);
  // Old Safari sends no fetch metadata; the native app and CLI do not claim
  // a browser user agent.
  for (const userAgentFamily of ["safari", "safari-mobile", "script", "other"]) {
    expect(isBrowserImpersonatingScript({ ...scripted, userAgentFamily })).toBe(
      false,
    );
  }
  expect(
    isBrowserImpersonatingScript({
      ...scripted,
      requestContext: { ...context, electronUserAgent: true },
    }),
  ).toBe(false);
  expect(
    isBrowserImpersonatingScript({ ...scripted, requestContext: undefined }),
  ).toBe(false);
});

it("treats credentialless non-browser agents as scripts and never our own clients", () => {
  const context = {
    origin: null,
    referer: null,
    fetchSite: null,
    fetchMode: null,
    fetchDestination: null,
    edgeClientHint: false,
    electronUserAgent: false,
  };
  // Prod _tYrq77lkma1gUnS: a bare user agent without cookies or metadata.
  const bare: HttpCaller = {
    ...caller("203.0.113.1"),
    userAgentFamily: "other",
    requestContext: context,
  };
  for (const userAgentFamily of ["other", "script"]) {
    expect(isNonBrowserScriptCaller({ ...bare, userAgentFamily })).toBe(true);
  }
  // A Chrome user agent without fetch metadata (prod j2vjoA_KH5zLqFn9).
  expect(isNonBrowserScriptCaller({ ...bare, userAgentFamily: "chrome" })).toBe(
    true,
  );
  // The native app, CLI and remote instances carry a cookie or Authorization.
  expect(isNonBrowserScriptCaller({ ...bare, cookieHeaderPresent: true })).toBe(
    false,
  );
  expect(isNonBrowserScriptCaller({ ...bare, authorizationPresent: true })).toBe(
    false,
  );
  // Our pages, browsers with fetch metadata, old Safari and Electron.
  expect(
    isNonBrowserScriptCaller({
      ...bare,
      reportedPageBuildId: "1515ede70bf1a672784e5ccf531de25ac3122740",
    }),
  ).toBe(false);
  expect(
    isNonBrowserScriptCaller({
      ...bare,
      userAgentFamily: "chrome",
      requestContext: { ...context, fetchSite: "none", fetchMode: "navigate" },
    }),
  ).toBe(false);
  expect(isNonBrowserScriptCaller({ ...bare, userAgentFamily: "safari" })).toBe(
    false,
  );
  expect(
    isNonBrowserScriptCaller({
      ...bare,
      requestContext: { ...context, electronUserAgent: true },
    }),
  ).toBe(false);
  expect(isNonBrowserScriptCaller({ ...bare, requestContext: undefined })).toBe(
    false,
  );
});

it("counts curl and similar HTTP tools, even with a cookie jar or a token, and never our own clients", () => {
  // Prod 2026-12-07 kKNVXdsyCYhGCBmx / HgY2CJSW14aLd8XA: curl posting
  // newsletter/unsubscribe and credits/purchase with a lead cookie, a bearer
  // token of a fresh account and hand-set Origin / Sec-Fetch-Site headers.
  const describe = (headers: Record<string, string>): HttpCaller =>
    describeHttpCaller(
      new NextRequest(`${coreEnv.NEXT_PUBLIC_APP_URL}/api/en-GLOBAL/credits/purchase`, {
        method: "POST",
        headers,
      }),
    );
  const curl = describe({
    "user-agent": "curl/8.22.0",
    cookie: "lead_id=fixture",
    // The session token of the account the script created.
    authorization: "Bearer fixture.session.token",
    origin: coreEnv.NEXT_PUBLIC_APP_URL,
    "sec-fetch-site": "same-origin",
  });
  expect(curl.requestContext?.httpToolUserAgent).toBe(true);
  expect(foreignScriptRejectionOutcome(curl)).toBe(
    OperationalOutcome.HTTP_TOOL_REQUEST_REJECTED,
  );
  for (const userAgent of [
    "Wget/1.25.0",
    "python-requests/2.32.3",
    "Go-http-client/2.0",
  ]) {
    expect(
      foreignScriptRejectionOutcome(describe({ "user-agent": userAgent })),
    ).toBe(OperationalOutcome.HTTP_TOOL_REQUEST_REJECTED);
  }
  // Our clients: the CLI and remote instances (Bun), the Android app
  // (okhttp), the iOS app (CFNetwork), a page of ours, a real browser.
  const ownClients: Record<string, string>[] = [
    { "user-agent": "Bun/1.4.4", authorization: "Bearer fixture" },
    { "user-agent": "okhttp/4.12.0", cookie: "lead_id=fixture" },
    { "user-agent": "unbottled/1 CFNetwork/1568.100.1 Darwin/24.0.0" },
    { "user-agent": "curl/8.22.0", "x-vibe-page-build": "1515ede70bf1a672784e5ccf531de25ac3122740" },
    {
      "user-agent":
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
      "sec-fetch-site": "same-origin",
      "sec-fetch-mode": "cors",
      "sec-fetch-dest": "empty",
    },
  ];
  for (const headers of ownClients) {
    expect(foreignScriptRejectionOutcome(describe(headers))).toBeNull();
  }
  // Prod 2026-12-09 ai-stream POSTs: browser fetch metadata and our origin,
  // but not the page build header every callApi request carries. Not our
  // client code. Images, navigations and beacons cannot carry custom headers
  // and stay with their own classification.
  const chrome =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";
  const forgedFetch = {
    "user-agent": chrome,
    origin: coreEnv.NEXT_PUBLIC_APP_URL,
    "sec-fetch-site": "same-origin",
    "sec-fetch-mode": "cors",
    "sec-fetch-dest": "empty",
  };
  expect(foreignScriptRejectionOutcome(describe(forgedFetch))).toBe(
    OperationalOutcome.BROWSER_IMPERSONATING_SCRIPT_REJECTED,
  );
  for (const headers of [
    { ...forgedFetch, "x-vibe-page-build": "1515ede70bf1a672784e5ccf531de25ac3122740" },
    { ...forgedFetch, "sec-fetch-mode": "no-cors", "sec-fetch-dest": "image" },
    { ...forgedFetch, "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" },
    { ...forgedFetch, "sec-fetch-site": "cross-site" },
  ]) {
    expect(foreignScriptRejectionOutcome(describe(headers))).toBeNull();
  }
  // Customers of the OpenAI/Anthropic compatible API call it from these same
  // tools with their API key: a rejected request of theirs stays visible.
  const apiCustomers: Record<string, string>[] = [
    { "user-agent": "curl/8.22.0", authorization: "Bearer sk-unb-fixture" },
    { "user-agent": "python-requests/2.32.3", "x-api-key": "sk-unb-fixture" },
  ];
  for (const headers of apiCustomers) {
    const customer = describe(headers);
    expect(customer.requestContext?.apiCredentialPresent).toBe(true);
    expect(foreignScriptRejectionOutcome(customer)).toBeNull();
  }
  expect(foreignScriptRejectionOutcome(undefined)).toBeNull();
});

it("counts an API key customer's empty v1 body, never a filled body, our clients or other routes", () => {
  // Prod 6Y_9Ban-z1RB6wng 2026-12-09: python-requests posted `{}` to v1/music.
  const describe = (headers: Record<string, string>): HttpCaller =>
    describeHttpCaller(
      new NextRequest(`${coreEnv.NEXT_PUBLIC_APP_URL}/api/en-GLOBAL/v1/music`, {
        method: "POST",
        headers,
      }),
    );
  const customer = describe({
    "user-agent": "python-requests/2.32.3",
    authorization: "Bearer sk-unb-fixture",
  });
  expect(emptyApiKeyBodyRejectionOutcome(customer, "v1/music/POST", true)).toBe(
    OperationalOutcome.API_KEY_EMPTY_BODY_REJECTED,
  );
  // A body with fields may expose a docs mismatch: it stays visible.
  expect(
    emptyApiKeyBodyRejectionOutcome(customer, "v1/music/POST", false),
  ).toBeNull();
  // Outside the OpenAI-compatible surface.
  expect(
    emptyApiKeyBodyRejectionOutcome(customer, "credits/purchase/POST", true),
  ).toBeNull();
  // Our CLI and remote instances (Bun) and callers without an API key.
  expect(
    emptyApiKeyBodyRejectionOutcome(
      describe({ "user-agent": "Bun/1.4.4", authorization: "Bearer fixture" }),
      "v1/music/POST",
      true,
    ),
  ).toBeNull();
  expect(
    emptyApiKeyBodyRejectionOutcome(
      describe({ "user-agent": "curl/8.22.0" }),
      "v1/music/POST",
      true,
    ),
  ).toBeNull();
  expect(
    emptyApiKeyBodyRejectionOutcome(undefined, "v1/music/POST", true),
  ).toBeNull();
});
