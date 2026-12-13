import type { TranslatedKeyType } from "../i18n/core/scoped-translation";
import type { ErrorResponseType } from "../route/response.schema";

/**
 * Custom error class that preserves the error type alongside the message.
 *
 * No interpolation params ride along: `ErrorResponseType.message` is already
 * fully substituted text by the time it reaches here, so the message IS the
 * detail - there is nothing left to fill in downstream.
 */
class ApiError extends Error {
  errorType?: string;
  translationKey?: TranslatedKeyType;

  constructor(options: {
    errorType: string;
    translationKey: TranslatedKeyType;
  }) {
    super(options.translationKey);
    this.name = "ApiError" as const;
    this.errorType = options.errorType;
    this.translationKey = options.translationKey;
  }
}

/**
 * Check if an object is an ErrorResponseType
 */
export function isErrorResponseType(
  // eslint-disable-next-line restricted/no-unknown -- Error parsing utility requires 'unknown' to handle any error input type
  obj: unknown,
): obj is ErrorResponseType {
  return (
    typeof obj === "object" &&
    obj !== null &&
    "success" in obj &&
    obj.success === false &&
    "message" in obj &&
    "errorType" in obj
  );
}

/**
 * True when a failure message is the browser's own "the request never got a
 * response" text: Chrome "Failed to fetch", Safari "Load failed" / "The
 * network connection was lost", Firefox "NetworkError when attempting to
 * fetch resource". callApi wraps these as `Request to <path> failed: <text>`,
 * so match anywhere in the message. Causes: offline, page navigated/closed
 * mid-request, or the server/proxy dropped the connection - pair with
 * navigator.onLine + document.visibilityState to tell them apart.
 */
export function isBrowserNetworkLossMessage(message: string): boolean {
  return /load failed|failed to fetch|networkerror|network connection was lost/i.test(
    message,
  );
}

/**
 * Possible error input types for error checking and parsing
 */

/**
 * Parse a parseable error into a proper Error object
 * Preserves error type and translation parameters if available
 *
 * @param error - The error to parse
 * @returns A proper Error object
 */
// eslint-disable-next-line restricted/no-unknown -- Error parsing utility requires 'unknown' to handle any error input type
export function parseError(error: unknown): Error {
  // Handle standard Error instances - extract cause for DB errors (e.g. Drizzle wraps PG errors)
  if (error instanceof Error) {
    const cause = error.cause;
    if (cause instanceof Error && cause.message) {
      // Append the root cause message so DB constraint errors are visible in logs
      // Keep the cause object itself so log serialization retains its
      // code/detail/stack (pg errors, provider status/body).
      const combined = new Error(`${error.message} | cause: ${cause.message}`, {
        cause,
      });
      combined.stack = error.stack;
      combined.name = error.name;
      return combined;
    }
    return error;
  }

  // Handle ErrorResponseType objects
  if (isErrorResponseType(error)) {
    return new ApiError({
      errorType: error.errorType.errorKey,
      translationKey: error.message,
    });
  }

  // Handle other objects
  if (typeof error === "object" && error !== null) {
    // Extract meaningful error info from objects without console.error pollution
    const rawError = "error" in error ? error.error : undefined;
    const rawMessage = "message" in error ? error.message : undefined;
    const candidate = rawError || rawMessage;
    if (typeof candidate === "string") {
      return new Error(candidate);
    }
    if (typeof candidate === "number" || typeof candidate === "boolean") {
      return new Error(String(candidate));
    }
    if (candidate instanceof Error) {
      return new Error(candidate.message);
    }
    if (
      typeof candidate === "object" &&
      candidate !== null &&
      "message" in candidate &&
      typeof candidate.message === "string"
    ) {
      return new Error(candidate.message);
    }
    if (typeof rawMessage === "string") {
      return new Error(rawMessage);
    }
    return new Error("An unknown error occurred");
  }

  // Handle string errors
  if (typeof error === "string") {
    return new Error(error);
  }

  // Handle null/undefined
  if (error === null || error === undefined) {
    return new Error("errors.noDetails");
  }

  // Default case
  return new Error("An unknown error occurred");
}

/**
 * Format strings with values using a template pattern
 *
 * @param strings - The strings to format
 * @param values - The values to insert into the strings
 * @returns The formatted strings
 */
export function format(
  strings: string[],
  values: Record<string, string | number | boolean | null | undefined>,
): string[] {
  return strings.map((part) =>
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Required by replace() API
    part.replaceAll(/{(\w+)}/g, (match, key: string) => {
      const value = values[key];
      if (value === null || value === undefined) {
        return "";
      }
      return String(value);
    }),
  );
}
