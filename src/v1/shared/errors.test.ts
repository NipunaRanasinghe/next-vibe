import { expect, it } from "bun:test";
import { APICallError, StreamProviderError } from "ai";

import { scopedTranslation } from "../i18n";
import {
  extractUpstreamRateLimit,
  upstreamErrorClass,
  upstreamRateLimitError,
} from "./errors";

const { t } = scopedTranslation.scopedT("en-GLOBAL");

function rateLimited(body: string): APICallError {
  return new APICallError({
    message: body,
    url: "https://upstream.invalid/v1/chat/completions",
    requestBodyValues: {},
    statusCode: 429,
    responseHeaders: { "retry-after": "120" },
    responseBody: body,
  });
}

it("keeps a normal upstream 429 as a retryable rate limit", () => {
  const limit = extractUpstreamRateLimit(
    rateLimited('{"error":{"code":"rate_limit_exceeded"}}'),
  );
  expect(limit?.providerBudgetExhausted).toBeUndefined();
  const error = upstreamRateLimitError(limit!, t);
  expect(error.status).toBe(429);
  expect(error.headers["Retry-After"]).toBe("120");
});

it("reports our exhausted provider budget as 503 without leaking it", () => {
  const body =
    '{"error":{"code":"api_key_usd_limit","budget":{"limit":30,"spent":30.88}}}';
  const limit = extractUpstreamRateLimit(rateLimited(body));
  expect(limit?.providerBudgetExhausted).toBe(true);
  const error = upstreamRateLimitError(limit!, t);
  expect(error.status).toBe(503);
  expect(error.type).toBe("server_error");
  expect(error.message).not.toContain("30.88");
  expect(error.message).not.toContain("budget");
});

it("classifies an upstream busy stream even when the vendor omits its status", () => {
  const message = "The requested service is temporarily unavailable. Please try again later.";
  expect(upstreamErrorClass(new StreamProviderError({ message }))).toBe(
    "upstream_stream_busy",
  );
  expect(
    upstreamErrorClass(new StreamProviderError({ message, statusCode: 504 })),
  ).toBe("upstream_stream_http_504");
  expect(upstreamErrorClass(new Error(message))).toBe("upstream_Error");
  expect(upstreamErrorClass(rateLimited("busy"))).toBe("upstream_http_429");
});
