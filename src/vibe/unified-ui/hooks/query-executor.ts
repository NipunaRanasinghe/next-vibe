import { z } from "zod";

import { scopedTranslation as sharedScopedTranslation } from "@/_pages/shared/i18n";

import { type CreateApiEndpointAny } from "../../core/definition/endpoint-base";
import { EndpointErrorTypes } from "../../core/definition/enums";
import type { CountryLanguage } from "../../core/i18n/core/config";
import type {
  ErrorResponseType,
  ResponseType,
} from "../../core/route/response.schema";
import { ErrorResponseTypes, fail } from "../../core/route/response.schema";
import type { WidgetData } from "../../core/utils/json";
import { parseError } from "../../core/utils/parse-error";
import type { JwtPayloadType } from "../../identity/auth/types";
import {
  handleChunkLoadFailure,
  isChunkLoadError,
} from "../../logger/chunk-reload";
import type { EndpointLogger } from "../../logger/types";
import type { callApi as CallApiFn } from "./call-api";
import { scopedTranslation as hooksTranslation } from "./i18n";

interface QueryExecutorOptions<TRequest, TResponse, TUrlVariables> {
  onSuccess?: (
    context: {
      requestData: TRequest;
      urlPathParams: TUrlVariables;
      responseData: TResponse;
    },
    user: JwtPayloadType,
    logger: EndpointLogger,
  ) => void | ErrorResponseType | Promise<void | ErrorResponseType>;

  onError?: (context: {
    error: ErrorResponseType;
    requestData: TRequest;
    urlPathParams: TUrlVariables;
  }) => void | Promise<void>;
}

// Resolved at CALL time, not import time. Bun links the entire static import
// graph before any module body runs, so the CLI override plugin registered in
// vibe-runtime.ts has not been installed yet when a top-level
// `import { callApi } from "./call-api"` is resolved — the web (HTTP) build wins
// and the CLI ends up making loopback requests to a server that is not running.
// A dynamic import resolves after registration, which is exactly why lazily
// imported widgets already got their .cli.tsx counterparts.
async function loadCallApi(): Promise<typeof CallApiFn> {
  const mod = await import("./call-api");
  return mod.callApi;
}

/**
 * Compact, PII-safe description of request-validation issues: the failing
 * field path, zod code and message, plus the shape (type/length) of the value
 * that was sent - never the value itself (it may be an email or a secret).
 */
export function describeRequestIssues(
  error: z.ZodError,
  requestData: WidgetData,
): string[] {
  return error.issues.map((issue) => {
    let value: WidgetData = requestData;
    for (const key of issue.path) {
      if (Array.isArray(value) && typeof key === "number") {
        value = value[key];
      } else if (
        value !== null &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        !(value instanceof Date) &&
        typeof key === "string"
      ) {
        value = value[key];
      } else {
        value = undefined;
      }
    }
    const shape =
      value === undefined
        ? "undefined"
        : value === null
          ? "null"
          : typeof value === "string"
            ? `string(len ${value.length})`
            : Array.isArray(value)
              ? `array(len ${value.length})`
              : typeof value;
    return `${issue.path.join(".") || "(root)"}: ${issue.code} - ${issue.message} [got ${shape}]`;
  });
}

const jsonWidgetDataSchema = z.custom<WidgetData>(() => true);

/** JSON round-trip into the canonical payload type (drops functions). */
function toWidgetData(value: WidgetData): WidgetData {
  if (value === undefined) {
    return undefined;
  }
  const parsed = jsonWidgetDataSchema.safeParse(
    JSON.parse(JSON.stringify(value)),
  );
  return parsed.success ? parsed.data : undefined;
}

/**
 * Whether requestData passes the endpoint's request schema, after the same
 * undefined/empty-object normalisation executeQuery applies. Used to hold
 * automatic fetches until the inputs a query depends on are complete.
 */
export function isQueryRequestValid<TEndpoint extends CreateApiEndpointAny>(
  endpoint: TEndpoint,
  requestData: TEndpoint["types"]["RequestOutput"],
): boolean {
  const options = endpoint.options;
  if (
    options &&
    "autoFetchRequires" in options &&
    options.autoFetchRequires?.some((key) => {
      if (
        !requestData ||
        typeof requestData !== "object" ||
        !(key in requestData)
      ) {
        return true;
      }
      const value = Reflect.get(requestData, key);
      return value === undefined || value === null || value === "";
    })
  ) {
    return false;
  }
  const requestSchema: z.ZodTypeAny = endpoint.requestSchema;
  if (requestSchema instanceof z.ZodNever) {
    return true;
  }
  const isUndefinedSchema =
    requestSchema.safeParse(undefined).success &&
    !requestSchema.safeParse({}).success;
  if (isUndefinedSchema) {
    return true;
  }
  const isEmptyObjectSchema =
    requestSchema instanceof z.ZodObject &&
    Object.keys(requestSchema.shape || {}).length === 0;
  const normalized =
    isEmptyObjectSchema && requestData === undefined ? {} : requestData;
  return requestSchema.safeParse(normalized).success;
}

export async function executeQuery<TEndpoint extends CreateApiEndpointAny>({
  endpoint,
  logger,
  requestData: initialRequestData,
  pathParams,
  locale,
  user,
  signal,
  refetchesOnReconnect = false,
  options = {},
}: {
  endpoint: TEndpoint;
  logger: EndpointLogger;
  requestData: TEndpoint["types"]["RequestOutput"] extends never
    ? undefined
    : TEndpoint["types"]["RequestOutput"];
  pathParams: TEndpoint["types"]["UrlVariablesOutput"] extends never
    ? undefined
    : TEndpoint["types"]["UrlVariablesOutput"];
  locale: CountryLanguage;
  user: JwtPayloadType;
  /**
   * Aborts the request and every retry callApi would still send, including
   * the hidden-tab recovery that waits for the next visible return.
   */
  signal?: AbortSignal;
  /**
   * The caller is a query hook that reads again on reconnect when the result
   * is a `noHttpResponse` failure (see callApi).
   */
  refetchesOnReconnect?: boolean;
  options?: QueryExecutorOptions<
    TEndpoint["types"]["RequestOutput"],
    TEndpoint["types"]["ResponseOutput"],
    TEndpoint["types"]["UrlVariablesOutput"]
  >;
}): Promise<ResponseType<TEndpoint["types"]["ResponseOutput"]>> {
  let requestData = initialRequestData;

  const isUndefinedSchema =
    endpoint.requestSchema.safeParse(undefined).success &&
    !endpoint.requestSchema.safeParse({}).success;

  const requestSchema: z.ZodTypeAny = endpoint.requestSchema;
  const isEmptyObjectSchema =
    requestSchema instanceof z.ZodObject &&
    Object.keys(requestSchema.shape || {}).length === 0;

  if (
    isUndefinedSchema &&
    typeof requestData === "object" &&
    requestData !== null
  ) {
    requestData = undefined;
  }

  if (isEmptyObjectSchema && requestData === undefined) {
    requestData = {} as TEndpoint["types"]["RequestOutput"];
  }

  const isNeverSchema = requestSchema instanceof z.ZodNever;

  if (!isNeverSchema) {
    const requestValidation = requestSchema.safeParse(requestData);

    if (!requestValidation.success) {
      // No request was sent: the caller handed executeQuery input its own
      // endpoint rejects. Say which endpoint, which fields and why, (the
      // client logger adds the route) - the raw zod dump alone was unreadable.
      logger.error("executeQuery: request validation failed", {
        endpointPath: endpoint.path.join("/"),
        method: endpoint.method,
        alias: endpoint.aliases?.[0],
        issues: describeRequestIssues(
          requestValidation.error,
          toWidgetData(requestData),
        ).join("; "),
        requestKeys:
          requestData !== null && typeof requestData === "object"
            ? Object.keys(requestData).join(", ")
            : typeof requestData,
        hasPathParams: pathParams !== undefined && pathParams !== null,
      });

      const validationErrorConfig =
        endpoint.errorTypes?.[EndpointErrorTypes.VALIDATION_FAILED];

      const { t: sharedT } = sharedScopedTranslation.scopedT(locale);
      const message = validationErrorConfig?.description
        ? endpoint.scopedTranslation
            .scopedT(locale)
            .t(validationErrorConfig.description)
        : sharedT("errors.validationFailed.description");

      // `message` is whichever error-type description the endpoint declared -
      // already translated in its own scope, so it rides in as `reason` rather
      // than gaining a placeholder it cannot carry.
      const errorResponse = fail({
        message: hooksTranslation
          .scopedT(locale)
          .t("apiUtils.errors.endpointFailed", {
            reason: message,
            path: endpoint.path.join("/"),
            error: requestValidation.error.message,
          }),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });

      if (options.onError) {
        void options.onError({
          error: errorResponse,
          requestData,
          urlPathParams: pathParams,
        });
      }

      return errorResponse;
    }
  }

  let phase: "load-client" | "call-api" | "on-error" | "on-success" =
    "load-client";
  try {
    const callApi = await loadCallApi();
    phase = "call-api";
    const response = await callApi(
      endpoint,
      logger,
      user,
      locale,
      requestData,
      pathParams,
      undefined,
      { signal, refetchesOnReconnect },
    );

    if (!response.success) {
      // An aborted read belongs to a view that is gone: its caller's error
      // handling (toasts, form errors) must not run for it.
      if (options.onError && !signal?.aborted) {
        phase = "on-error";
        void options.onError({
          error: response,
          requestData,
          urlPathParams: pathParams,
        });
      }
      return response;
    }

    if (options.onSuccess) {
      phase = "on-success";
      const onSuccessResult = await options.onSuccess(
        {
          requestData,
          urlPathParams: pathParams,
          responseData: response.data,
        },
        user,
        logger,
      );

      if (onSuccessResult) {
        if (options.onError) {
          phase = "on-error";
          void options.onError({
            error: onSuccessResult,
            requestData,
            urlPathParams: pathParams,
          });
        }
        return onSuccessResult;
      }
    }

    return response;
  } catch (err) {
    const parsedError = parseError(err);

    if (
      typeof window !== "undefined" &&
      (phase === "load-client" || phase === "call-api") &&
      isChunkLoadError(parsedError)
    ) {
      handleChunkLoadFailure(logger, {
        source: "query-executor",
        error: parsedError,
        context: {
          endpoint: endpoint.path.join("/"),
          method: endpoint.method,
          phase,
        },
      });
    }

    const serverErrorConfig =
      endpoint.errorTypes?.[EndpointErrorTypes.SERVER_ERROR];
    const networkErrorConfig =
      endpoint.errorTypes?.[EndpointErrorTypes.NETWORK_ERROR];

    const isNetworkError =
      parsedError.message.toLowerCase().includes("network") ||
      parsedError.message.toLowerCase().includes("fetch");
    const errorConfig = isNetworkError ? networkErrorConfig : serverErrorConfig;

    const { t: sharedT3 } = sharedScopedTranslation.scopedT(locale);
    const message = errorConfig?.description
      ? endpoint.scopedTranslation.scopedT(locale).t(errorConfig.description)
      : sharedT3("errors.serverError.description");

    const errorResponse = fail({
      message: hooksTranslation
        .scopedT(locale)
        .t("apiUtils.errors.endpointFailed", {
          reason: message,
          path: endpoint.path.join("/"),
          error: parsedError.message,
        }),
      errorType: ErrorResponseTypes.INTERNAL_ERROR,
    });

    if (options.onError) {
      void options.onError({
        error: errorResponse,
        requestData,
        urlPathParams: pathParams,
      });
    }

    return errorResponse;
  }
}
