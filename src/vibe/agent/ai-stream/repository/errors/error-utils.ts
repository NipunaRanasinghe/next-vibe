/**
 * Error Serialization Utilities
 * Centralized utilities for handling ErrorResponseType serialization/deserialization
 */

import { APICallError, type JSONValue } from "ai";
import type { ErrorResponseType } from "next-vibe/core/route/response.schema";
import { z } from "zod";

import { extractHeaderRequestId } from "../../../shared/provider-job-id";

/**
 * Serialize ErrorResponseType to JSON string for storage/transmission
 */
export function serializeError(error: ErrorResponseType): string {
  return JSON.stringify(error);
}

const upstreamCode = z.union([
  z.string().regex(/^[a-z0-9_.:-]{1,80}$/i),
  z.number().int(),
]);
const upstreamFailureBody = z.object({
  code: upstreamCode.optional().catch(undefined),
  error: z.object({ code: upstreamCode }).optional().catch(undefined),
});

/** Supplier receipts for HTTP rejections, including before any SSE output. */
export function upstreamHttpAttempt(error: APICallError): {
  status: number | null;
  providerRequestId: string | null;
  code: string | number | null;
} {
  let failureBody = upstreamFailureBody.safeParse(error.data).data;
  if (!failureBody?.error?.code && !failureBody?.code && error.responseBody) {
    try {
      failureBody = upstreamFailureBody.safeParse(JSON.parse(error.responseBody)).data;
    } catch {
      failureBody = undefined;
    }
  }
  return {
    status: error.statusCode ?? null,
    providerRequestId:
      extractHeaderRequestId(error.responseHeaders)?.match(/^[a-z0-9_.:-]{1,128}$/i)?.[0] ??
      null,
    code: failureBody?.error?.code ?? failureBody?.code ?? null,
  };
}

const UPSTREAM_CONNECTION_CODES = new Set([
  "EAI_AGAIN",
  "ENOTFOUND",
  "ECONNREFUSED",
  "ECONNRESET",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_SOCKET",
  "CERT_HAS_EXPIRED",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
]);

/** Record bounded connection codes, including individual address failures
 * hidden by the AggregateError used by the network stack. */
export function upstreamConnectionCodes(error: APICallError | null): string[] {
  const codes = new Set<string>();
  const visit = (cause: Error, depth: number): void => {
    if (
      "code" in cause &&
      typeof cause.code === "string" &&
      UPSTREAM_CONNECTION_CODES.has(cause.code)
    ) {
      codes.add(cause.code);
    }
    if (depth >= 4) {
      return;
    }
    if (cause.cause instanceof Error) {
      visit(cause.cause, depth + 1);
    }
    if (cause instanceof AggregateError) {
      for (const nested of cause.errors.slice(0, 4)) {
        if (nested instanceof Error) {
          visit(nested, depth + 1);
        }
      }
    }
  };
  if (error?.cause instanceof Error) {
    visit(error.cause, 0);
  }
  return [...codes].toSorted();
}

/**
 * Socket codes that mean the peer or the path to it died while the response
 * body was streaming. A kernel read timeout (`read ETIMEDOUT`, prod
 * 2026-12-09 12:42 OpenUncensored: 70 s of silence after the first events)
 * is the same outcome for the user as a reset: the answer was cut, a new
 * request is the remedy.
 */
const MID_BODY_DISCONNECT_CODES: ReadonlySet<string> = new Set([
  "UND_ERR_SOCKET",
  "UND_ERR_BODY_TIMEOUT",
  "ECONNRESET",
  "ECONNABORTED",
  "EPIPE",
  "ETIMEDOUT",
]);

/** The AI SDK wraps a successful HTTP response whose body read disconnected. */
export function upstreamDisconnectCode(
  error: Error | JSONValue,
): string | null {
  if (
    !APICallError.isInstance(error) ||
    error.statusCode === undefined ||
    error.statusCode < 200 ||
    error.statusCode >= 300
  ) {
    return null;
  }

  let cause = error.cause;
  for (let depth = 0; depth < 4 && cause instanceof Error; depth += 1) {
    if (
      "code" in cause &&
      typeof cause.code === "string" &&
      MID_BODY_DISCONNECT_CODES.has(cause.code)
    ) {
      return cause.code;
    }
    cause = cause.cause;
  }
  return null;
}
