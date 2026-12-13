import { APICallError } from "ai";
import { describe, expect, it } from "bun:test";

import {
  upstreamConnectionCodes,
  upstreamDisconnectCode,
  upstreamHttpAttempt,
} from "./error-utils";

function responseError(statusCode: number, cause: Error): APICallError {
  return new APICallError({
    message: "Failed to process successful response",
    url: "https://provider.invalid/chat/completions",
    requestBodyValues: {},
    statusCode,
    cause,
  });
}

it("keeps the HTTP receipt and machine code of a failed pre-stream attempt", () => {
  const error = new APICallError({
    message: "Empty response.",
    url: "https://provider.invalid/chat/completions",
    requestBodyValues: {},
    responseHeaders: { "X-Request-Id": "fixture-attempt" },
    responseBody: '{"error":{"code":"empty_response","message":"Empty response."}}',
    statusCode: 502,
  });
  expect(upstreamHttpAttempt(error)).toEqual({
    status: 502,
    providerRequestId: "fixture-attempt",
    code: "empty_response",
  });
});

it("extracts bounded codes from a retry's aggregate connection failure", () => {
  const cause = new AggregateError([
    Object.assign(new Error("first address"), { code: "ETIMEDOUT" }),
    Object.assign(new Error("second address"), { code: "ENETUNREACH" }),
    Object.assign(new Error("private diagnostic"), { code: "unknown-code" }),
    Object.assign(new Error("third address"), { code: "ETIMEDOUT" }),
  ]);
  const error = new APICallError({
    message: "Could not reach provider",
    url: "https://provider.invalid/chat/completions",
    requestBodyValues: {},
    cause,
  });
  expect(upstreamConnectionCodes(error)).toEqual(["ENETUNREACH", "ETIMEDOUT"]);
  expect(upstreamConnectionCodes(null)).toEqual([]);
});

describe("upstreamDisconnectCode", () => {
  it("identifies a nested provider socket failure after HTTP 200", () => {
    const socket = Object.assign(new Error("other side closed"), {
      code: "UND_ERR_SOCKET",
    });
    const terminated = new TypeError("terminated", { cause: socket });

    expect(upstreamDisconnectCode(responseError(200, terminated))).toBe(
      "UND_ERR_SOCKET",
    );
    expect(upstreamDisconnectCode(responseError(503, terminated))).toBeNull();
  });

  it("identifies a kernel read timeout that cut a 200 response body", () => {
    const timedOut = Object.assign(new Error("read ETIMEDOUT"), {
      code: "ETIMEDOUT",
    });
    const terminated = new TypeError("terminated", { cause: timedOut });

    expect(upstreamDisconnectCode(responseError(200, terminated))).toBe(
      "ETIMEDOUT",
    );
    expect(upstreamDisconnectCode(responseError(503, terminated))).toBeNull();
  });

  it("keeps response schema errors and local application errors distinct", () => {
    expect(
      upstreamDisconnectCode(responseError(200, new SyntaxError("bad JSON"))),
    ).toBeNull();
    expect(
      upstreamDisconnectCode(
        Object.assign(new Error("local read failed"), { code: "ECONNRESET" }),
      ),
    ).toBeNull();
  });
});
