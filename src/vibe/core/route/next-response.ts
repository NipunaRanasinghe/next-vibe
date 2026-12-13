/**
 * Next.js Response Wrappers
 * Minimal wrappers to convert ResponseType to NextResponse
 * All validation is handled by genericHandler
 */

import type { NextRequest } from "next-vibe/ui/lib/request";
import { NextResponse } from "next-vibe/ui/lib/request";

import {
  AUTH_TOKEN_COOKIE_NAME,
  CSRF_TOKEN_HEADER_NAME,
  LEAD_ID_COOKIE_NAME,
} from "@/env/constants";

import { parseStorageFileRef } from "../../agent/chat/storage/storage-url";
import {
  describeHttpCaller,
  foreignScriptRejectionOutcome,
  httpRefusalMetadata,
} from "../../logger/http-refusal";
import {
  PAGE_BUILD_HEADER_NAME,
  readPageBuildId,
} from "../../logger/page-build-header";
import { userAgentFamily } from "../../logger/request-diagnostics";
import {
  hasReportedHttpRefusal,
  httpCallerForLogger,
  httpFailureSource,
  httpRefusalForLogger,
  securityClientIp,
} from "../../logger/security-event";
import type { EndpointLogger } from "../../logger/types";
import { Platform } from "../../platforms/platforms";
import { V1_API_PATH_REGEX } from "../../platforms/web/middleware/utils";
import {
  HANDLED_OUTCOME_EXTERNAL_SERVICE_ERROR,
  HANDLED_OUTCOME_HEADER,
} from "../../realtime/core/proxy-timing";
import { validateData } from "../core-utils/validation";
import type { CreateApiEndpointAny } from "../definition/endpoint-base";
import type { CountryLanguage } from "../i18n/core/config";
import { scopedTranslation as sharedScopedTranslation } from "../i18n/shared";
import { sanitizeTelemetryUrl } from "../utils/telemetry-url";
import { errorResponseSchema } from "./error-response.schema";
import type { ErrorResponseType, ResponseType } from "./response.schema";
import { ErrorResponseTypes, fail, success } from "./response.schema";
import { getToolRefusalEvidence } from "./tool-refusal-evidence";

/**
 * Wraps a validated success response in NextResponse
 * Validation is already done by genericHandler
 */
export function wrapSuccessResponse<TResponse>(
  data: TResponse,
  status = 200,
  headers?: Record<string, string>,
): NextResponse<ResponseType<TResponse>> {
  return NextResponse.json(success(data), { status, headers });
}

/**
 * Builds a clean, human-readable error chain for logging and debugging
 */
function buildErrorChain(error: ErrorResponseType): {
  logChain: string[];
  humanReadable: string;
  causeKeys: string[];
} {
  const logChain: string[] = [];
  const humanReadableParts: string[] = [];
  const causeKeys: string[] = [];
  // The confirmation prompt includes the address the caller just verified
  // with a password. Keep the delivery outcome and error keys in server logs.
  const logMessages =
    error.errorType.errorKey !==
    ErrorResponseTypes.EMAIL_CONFIRMATION_REQUIRED.errorKey;

  let currentError: ErrorResponseType | undefined = error;
  let depth = 0;

  while (currentError && !currentError.success && depth < 10) {
    // Prevent infinite loops
    const indent = "  ".repeat(depth);

    // For logging (includes error codes)
    const logMessage = logMessages ? `${currentError.message} ` : "";
    logChain.push(
      `${indent}${logMessage}[${currentError.errorType.errorKey} / ${currentError.errorType.errorCode}]`,
    );

    // For human-readable output (clean and simple)
    humanReadableParts.push(`${indent}${currentError.message}`);

    causeKeys.push(currentError.errorType.errorKey);
    currentError = currentError.cause;
    depth++;
  }

  return {
    logChain,
    humanReadable: humanReadableParts.join("\n"),
    causeKeys,
  };
}

const MAX_LOGGED_QUERY_KEYS = 30;
const MAX_LOGGED_QUERY_KEY_LENGTH = 80;

/** Distinct query-string key names (never values), bounded for the log row. */
export function queryKeysForLog(searchParams: URLSearchParams): string[] {
  const keys = new Set<string>();
  for (const key of searchParams.keys()) {
    keys.add(key.slice(0, MAX_LOGGED_QUERY_KEY_LENGTH));
    if (keys.size === MAX_LOGGED_QUERY_KEYS) {
      break;
    }
  }
  return [...keys];
}

/**
 * Request context for an API error log line: enough to find the caller (which
 * page fired it, logged in or not, which client) without secrets - no query
 * values, no body, no cookie/token values. Query KEYS are kept: the 2026-11-29
 * outage came from a `?__proto__[x]=` key and no log could show it.
 */
export function describeRequestForLog(request: NextRequest): {
  method: string;
  path: string;
  queryKeys: string[];
  referer: string | null;
  auth: "bearer" | "cookie" | "none";
  hasLeadCookie: boolean;
  hasCsrfHeader: boolean;
  fetchSite: string | null;
  fetchMode: string | null;
  client: string;
  forwardedAddressFamily: "ipv4" | "ipv6" | null;
  reportedPageBuildId: string | null;
  refererThreadMatch:
    | "same"
    | "different"
    | "malformed-contains-referrer"
    | null;
} {
  const forwardedIp = securityClientIp(request.headers);
  const referer = request.headers.get("referer");
  const attachmentThread = parseStorageFileRef(
    request.nextUrl.pathname,
  )?.threadId;
  const requestedThread =
    attachmentThread?.toLowerCase() ??
    /\/threads\/([0-9a-f-]{36})(?:\/|$)/i
      .exec(request.nextUrl.pathname)?.[1]
      ?.toLowerCase();
  const referringThread =
    requestedThread && referer
      ? /\/threads\/(?:[^/]+\/)*([0-9a-f-]{36})(?:\/|$)/i.exec(
          URL.parse(referer)?.pathname ?? "",
        )?.[1]
      : undefined;
  const safeReferer = sanitizeTelemetryUrl(referer);
  const referringThreadId = referringThread?.toLowerCase();
  return {
    method: request.method,
    path: sanitizeTelemetryUrl(request.nextUrl.pathname) ?? "/",
    queryKeys: queryKeysForLog(request.nextUrl.searchParams),
    referer:
      referringThread && safeReferer
        ? safeReferer.replace(referringThread, ":token")
        : safeReferer,
    auth: request.headers.get("authorization")
      ? "bearer"
      : request.cookies.get(AUTH_TOKEN_COOKIE_NAME)?.value
        ? "cookie"
        : "none",
    client: userAgentFamily(request.headers.get("user-agent")),
    forwardedAddressFamily: forwardedIp
      ? forwardedIp.includes(":")
        ? "ipv6"
        : "ipv4"
      : null,
    hasLeadCookie: request.cookies.has(LEAD_ID_COOKIE_NAME),
    hasCsrfHeader: request.headers.has(CSRF_TOKEN_HEADER_NAME),
    fetchSite: request.headers.get("sec-fetch-site"),
    fetchMode: request.headers.get("sec-fetch-mode"),
    reportedPageBuildId: readPageBuildId(
      request.headers.get(PAGE_BUILD_HEADER_NAME),
    ),
    refererThreadMatch: !referringThreadId
      ? null
      : requestedThread === referringThreadId
        ? "same"
        : attachmentThread && requestedThread?.includes(referringThreadId)
          ? "malformed-contains-referrer"
          : "different",
  };
}

/**
 * Wraps an error response in NextResponse
 * Builds clean error chains. Messages arrive already translated and, for
 * validation failures, already formatted by validateData.
 */
/** OpenAI error `type` for an HTTP status. */
function openAiErrorKind(status: number): string {
  if (status === 401) {
    return "authentication_error";
  }
  if (status === 402) {
    return "insufficient_quota";
  }
  if (status === 403) {
    return "permission_error";
  }
  if (status === 404) {
    return "not_found_error";
  }
  if (status === 429) {
    return "rate_limit_error";
  }
  return status >= 500 ? "server_error" : "invalid_request_error";
}

/** Anthropic error `type` for an HTTP status. */
function anthropicErrorKind(status: number): string {
  if (status === 400 || status === 422) {
    return "invalid_request_error";
  }
  if (status === 402) {
    return "billing_error";
  }
  if (status === 403) {
    return "permission_error";
  }
  if (status === 413) {
    return "request_too_large";
  }
  return status < 500 ? openAiErrorKind(status) : "api_error";
}

/**
 * The public OpenAI/Anthropic-compatible API (/api/<locale>/v1/*) is called by
 * stock SDKs and coding agents that only understand their own error envelope.
 * Framework-level failures there (schema validation, CSRF, unexpected throws)
 * are answered in that envelope instead of {success:false,...}.
 */
function v1WireErrorResponse(
  request: NextRequest,
  status: number,
  message: string,
): NextResponse<ErrorResponseType> | undefined {
  const pathname = new URL(request.url).pathname;
  if (!V1_API_PATH_REGEX.test(pathname)) {
    return undefined;
  }
  const anthropic = /\/v1\/messages(\/|$)/.test(pathname);
  const body = anthropic
    ? { type: "error", error: { type: anthropicErrorKind(status), message } }
    : {
        error: {
          message,
          type: openAiErrorKind(status),
          param: null,
          code: status === 400 ? "invalid_request" : null,
        },
      };
  return new NextResponse<ErrorResponseType>(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** The chat stream endpoint, whose 402 renders the OutOfCreditsCard. */
const AI_STREAM_ENDPOINT_PATH = "vibe/agent/ai-stream/stream";

export function wrapErrorResponse(
  error: ErrorResponseType,
  logger: EndpointLogger,
  locale: CountryLanguage,
  endpoint?: CreateApiEndpointAny | null,
  /** The incoming request - adds caller context (page, auth, client) to the log. */
  request?: NextRequest | null,
  refusalAlreadyReported = false,
): NextResponse<ErrorResponseType> {
  // Build clean error chain
  const { logChain, humanReadable, causeKeys } = buildErrorChain(error);

  // 4xx: delivered to the caller - usually expected (bad input, auth, no
  // credits), but several real client bugs only ever surfaced here (guest UI
  // calling an account-only endpoint, empty path params, version skew), so
  // they stay visible at warn. 5xx is an unexpected server failure.
  const errorCode = error.errorType.errorCode;
  const requestMeta = request ? describeRequestForLog(request) : undefined;
  const refusalClass = `http-${errorCode}:${error.errorType.errorKey}`;
  const source = httpFailureSource(error);
  // A typed handler decision (the handler accepted the caller, then named the
  // branch that refused) is one row per endpoint + decision, whatever caller
  // or IP hit it: grouping it per caller split one wrong-password or private
  // attachment branch into a new row for every visitor. The caller stays in
  // the stored sample. Untyped, authentication and admission refusals keep
  // per-caller groups so sweeping probes stay attributable.
  const typedHandlerRefusalShape =
    source?.stage === "handler-result" && source.denialCode && endpoint
      ? [endpoint.path.join("/"), endpoint.method, source.denialCode]
      : undefined;
  const refusalMeta =
    request && errorCode >= 400 && errorCode < 500
      ? (httpRefusalForLogger(logger, refusalClass, typedHandlerRefusalShape) ??
        httpRefusalMetadata(
          refusalClass,
          describeHttpCaller(request),
          undefined,
          typedHandlerRefusalShape,
        ))
      : undefined;
  const classMeta = {
    endpoint:
      endpoint?.aliases?.[0] ?? endpoint?.path.join("/") ?? requestMeta?.path,
    endpointPath: endpoint?.path.join("/"),
    errorKey: error.errorType.errorKey,
    errorCode,
    causeKey: causeKeys.at(-1),
    publicRoleDenial: error.publicRoleDenial === true,
    httpFailureDetail: {
      stage: source?.stage ?? null,
      denialCode: source?.denialCode ?? null,
      ...(source?.evidence ? { evidence: source.evidence } : {}),
    },
  };
  const scriptedOutcome =
    request && errorCode >= 400 && errorCode < 500
      ? foreignScriptRejectionOutcome(
          httpCallerForLogger(logger) ?? describeHttpCaller(request),
        )
      : null;
  const toolRefusal = getToolRefusalEvidence(error);
  const refusalDetail = {
    causeKeys,
    chain: logChain.join("\n"),
    ...requestMeta,
    ...(toolRefusal ? { toolRefusal: { ...toolRefusal } } : {}),
    ...(error.allowance ? { allowance: { ...error.allowance } } : {}),
  };
  const logMeta = {
    ...classMeta,
    ...refusalMeta,
    method: requestMeta?.method ?? null,
    auth: requestMeta?.auth ?? null,
    refusalDetail,
  };
  if (refusalAlreadyReported || hasReportedHttpRefusal(error)) {
    logger.debug("API refusal response already reported", {
      ...classMeta,
      ...refusalMeta,
    });
  } else if (error.expected) {
    // A benign, expected 4xx - a logged-out visitor's /me probe, or a public
    // caller hitting a role-gated endpoint. Not a fault; kept at debug so real
    // auth drops (a logged-IN user wrongly seen as public) stay visible at warn.
    logger.debug(`API Error (expected):\n${logChain.join("\n")}`, logMeta);
  } else if (scriptedOutcome !== null) {
    // The 4xx answer (with its message and the numbers) is the whole outcome
    // for a caller that is provably not one of our clients: curl, python or a
    // script posing as a browser (prod rmoNFF 2026-12-09 05:19: 40 ai-run
    // 402s in 27 s from one script holding a guest lead, yS2Kpf: its
    // persistent-folder 403). Counted by its outcome name; our own clients
    // keep the warn rows below, an API key customer's refusal stays visible.
    logger.info(scriptedOutcome, logMeta);
  } else if (errorCode === ErrorResponseTypes.PAYMENT_REQUIRED.errorCode) {
    // A credit refusal (empty wallet, daily free limit, allowance held by a
    // running reply). The deciding layer logged it with the numbers
    // ("[AiStream] Setup failed", "[PublicCap] <kind>", "[TTS] Insufficient
    // credits", same requestId). The translated chain carries amounts and
    // the locale, which split one class into one row per sentence and
    // language (16 rows for "exceeds your free limit"); it moves under
    // refusalDetail so the class is one row per endpoint + error key.
    // Chat shows its OutOfCreditsCard. Same-origin speech clients show the
    // declined quote in Read Aloud or the top-up card in Speech Studio.
    const speechAllowanceRefusal =
      classMeta.endpointPath === "vibe/agent/text-to-speech" &&
      source?.stage === "handler-result" &&
      (source.denialCode === "speech-wallet-below-text-estimate" ||
        source.denialCode === "speech-pool-credits-held") &&
      requestMeta?.fetchSite === "same-origin";
    const paymentMessage = `API Error:\npayment refused [${error.errorType.errorKey} / ${String(errorCode)}]`;
    if (
      classMeta.endpointPath === AI_STREAM_ENDPOINT_PATH ||
      speechAllowanceRefusal
    ) {
      logger.info(paymentMessage, logMeta);
    } else {
      logger.warn(paymentMessage, logMeta);
    }
  } else if (
    error.errorType.errorKey ===
    ErrorResponseTypes.EXTERNAL_SERVICE_ERROR.errorKey
  ) {
    // A third party or peer instance failed (provider down, peer offline).
    // Not our bug, but worth seeing - warn; the cause was logged where the
    // upstream call failed.
    logger.warn(`API Error:\n${logChain.join("\n")}`, logMeta);
  } else if (errorCode >= 500) {
    logger.error(`API Error:\n${logChain.join("\n")}`, logMeta);
  } else {
    // Any other refusal (wrong code, taken email, throwaway inbox, invalid
    // login, CSRF, validation). Same shape as the 402 row: the translated
    // chain carried the locale and per-person values (an email address, a
    // code age), one row per language and sentence. HTTP rows group by caller and
    // error class. The latest sample keeps the response chain and endpoint. The browser no longer
    // re-reports a refusal answered with its request id (callApi).
    logger.warn(
      `API Error:\nrequest refused [${error.errorType.errorKey} / ${String(errorCode)}]`,
      logMeta,
    );
  }

  const wireError = request
    ? v1WireErrorResponse(
        request,
        error.errorType.errorCode,
        humanReadable.replaceAll(/\n\s*/g, " ").trim(),
      )
    : undefined;
  if (wireError) {
    return wireError;
  }

  // Validate error response format
  const validationResult = validateData(
    error,
    errorResponseSchema,
    logger,
    Platform.NEXT_API,
    "error-response-schema",
    locale,
  );

  // Handle validation errors in the error response itself
  if (!validationResult.success) {
    logger.error(
      `Error response validation failed: ${validationResult.message ?? "Unknown validation error"}`,
    );
    const { t } = sharedScopedTranslation.scopedT(locale);
    return NextResponse.json(
      fail({
        message: t("errors.invalidErrorResponseDetail", {
          error: validationResult.message,
        }),
        errorType: ErrorResponseTypes.INVALID_RESPONSE_ERROR,
      }),
      { status: 500 },
    );
  }

  // Return the validated error response. An external-service failure was
  // logged above ("API Error", warn) and by the call that failed; the header
  // tells the Bun proxy not to log the same 5xx a third time.
  return NextResponse.json(validationResult.data, {
    status: error.errorType.errorCode,
    ...(error.errorType.errorKey ===
      ErrorResponseTypes.EXTERNAL_SERVICE_ERROR.errorKey && {
      headers: {
        [HANDLED_OUTCOME_HEADER]: HANDLED_OUTCOME_EXTERNAL_SERVICE_ERROR,
      },
    }),
  });
}
