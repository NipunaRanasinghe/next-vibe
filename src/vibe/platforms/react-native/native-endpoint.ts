/**
 * Native Endpoint Utility
 * Typesafe polyfill for calling API endpoints from React Native
 *
 * This utility enables the same repository code to work on both web and native:
 * - Web: Direct database access via server repository
 * - Native: HTTP calls via this utility using endpoint definitions
 *
 * Key Features:
 * - Full type safety: request/response types inferred from endpoint definitions
 * - Automatic URL construction from endpoint metadata
 * - Built-in request validation using endpoint schemas
 * - Consistent ResponseType<T> return format
 * - Single source of truth (definition.ts files)
 * - Clean architecture: Uses env-client.native.ts for configuration
 */

import { z } from "zod";

import { type CreateApiEndpointAny } from "../../core/definition/endpoint-base";
import { coreClientEnv as envClient } from "../../core/env-client";
import { type CountryLanguage } from "../../core/i18n/core/config";
import type { ResponseType } from "../../core/route/response.schema";
import { ErrorResponseTypes, fail } from "../../core/route/response.schema";
import { WidgetDataSchema } from "../../core/utils/json";
import { parseError } from "../../core/utils/parse-error";
import type { EndpointLogger } from "../../logger/types";
import { CREDIT_USAGE_NATIVE_HEADER } from "../platforms";
import { scopedTranslation as reactNativeScopedTranslation } from "./i18n";

/**
 * Type helpers to extract input/output types from endpoint definitions
 */

export type InferRequestInput<T> = T extends CreateApiEndpointAny
  ? T["types"]["RequestInput"]
  : never;

export type InferRequestOutput<T> = T extends CreateApiEndpointAny
  ? T["types"]["RequestOutput"]
  : never;

export type InferResponseOutput<T> = T extends CreateApiEndpointAny
  ? T["types"]["ResponseOutput"]
  : never;

export type InferUrlVariablesInput<T> = T extends CreateApiEndpointAny
  ? T["types"]["UrlVariablesInput"]
  : never;

export type InferUrlVariablesOutput<T> = T extends CreateApiEndpointAny
  ? T["types"]["UrlVariablesOutput"]
  : never;

/**
 * Combined parameters for endpoint calls
 * Merges request data and URL parameters into a single object
 */
type EndpointParams<TEndpoint> =
  (InferRequestOutput<TEndpoint> extends undefined
    ? // eslint-disable-next-line @typescript-eslint/no-empty-object-type
      {}
    : { data: InferRequestOutput<TEndpoint> }) &
    (InferUrlVariablesOutput<TEndpoint> extends undefined
      ? // eslint-disable-next-line @typescript-eslint/no-empty-object-type
        {}
      : { urlPathParams: InferUrlVariablesOutput<TEndpoint> });

/**
 * Construct URL path from endpoint definition and parameters
 * Uses envClientNative.API_BASE_URL for clean configuration
 */
function constructUrl<TEndpoint extends CreateApiEndpointAny>(
  endpoint: TEndpoint,
  params: EndpointParams<TEndpoint>,
  locale: CountryLanguage,
): ResponseType<string> {
  try {
    // Use clean config from env-client.native
    const baseUrl = envClient.NEXT_PUBLIC_APP_URL;

    // Build path from endpoint.path array
    let urlPath = `${baseUrl}/api/${locale}`;

    for (const segment of endpoint.path) {
      // Check if this segment is a URL parameter (wrapped in brackets)
      if (segment.startsWith("[") && segment.endsWith("]")) {
        // Extract parameter name (e.g., "[id]" → "id")
        const paramName = segment.slice(1, -1);

        // Get value from urlPathParams
        const parsedUrlParams =
          "urlPathParams" in params
            ? z
                .record(z.string(), WidgetDataSchema)
                .safeParse(params.urlPathParams)
            : null;
        const paramValue = parsedUrlParams?.success
          ? parsedUrlParams.data[paramName]
          : undefined;

        if (paramValue === undefined) {
          return fail({
            message: reactNativeScopedTranslation
              .scopedT(locale)
              .t("errors.missingUrlParam", {
                paramName,
                endpoint: endpoint.title,
              }),
            errorType: ErrorResponseTypes.INTERNAL_ERROR,
          });
        }

        const paramStr =
          typeof paramValue === "string"
            ? paramValue
            : typeof paramValue === "number" || typeof paramValue === "boolean"
              ? String(paramValue)
              : paramValue instanceof Date
                ? paramValue.toISOString()
                : JSON.stringify(paramValue);
        urlPath += `/${encodeURIComponent(paramStr)}`;
      } else {
        urlPath += `/${segment}`;
      }
    }

    return { success: true, data: urlPath };
  } catch (error) {
    return fail({
      message: reactNativeScopedTranslation
        .scopedT(locale)
        .t("errors.urlConstructionFailed", { error: String(error) }),
      errorType: ErrorResponseTypes.INTERNAL_ERROR,
    });
  }
}

/**
 * Typesafe native endpoint caller
 *
 * @param endpoint - Endpoint definition from definition.ts file
 * @param params - Request data and/or URL parameters (fully typed from endpoint)
 * @param logger - Endpoint logger for tracking operations
 * @returns Promise<ResponseType<T>> where T is inferred from endpoint's response schema
 *
 * @example
 * ```typescript
 * import { nativeEndpoint } from './native-endpoint';
 * import { getUserByIdEndpoint } from '../../logger/types';
 *
 * // TypeScript automatically infers:
 * // - params must be: { urlPathParams: { id: string } }
 * // - return type is: ResponseType<UserType>
 * const user = await nativeEndpoint(
 *   getUserByIdEndpoint.GET,
 *   { urlPathParams: { id: '123' } });
 *   logger
 * );
 * ```
 */
export async function nativeEndpoint<TEndpoint extends CreateApiEndpointAny>(
  endpoint: TEndpoint,
  params: EndpointParams<TEndpoint>,
  logger: EndpointLogger,
  locale: CountryLanguage,
): Promise<ResponseType<InferResponseOutput<TEndpoint>>> {
  try {
    // Construct URL from endpoint metadata and parameters
    const urlResult = constructUrl(endpoint, params, locale);
    if (!urlResult.success) {
      return urlResult;
    }
    const url = urlResult.data;

    // Extract request data if present
    const requestData = "data" in params ? params.data : undefined;

    // Validate request data against endpoint schema (if present)
    if (requestData && endpoint.requestSchema) {
      try {
        endpoint.requestSchema.parse(requestData);
      } catch (validationError) {
        logger.error("Request validation failed", parseError(validationError));
        return fail({
          message: reactNativeScopedTranslation
            .scopedT(locale)
            .t("errors.validationFailed", { error: String(validationError) }),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }
    }

    // Make HTTP call based on method
    let response: ResponseType<InferResponseOutput<TEndpoint>>;

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      [CREDIT_USAGE_NATIVE_HEADER]: "react-native",
    };

    // Get auth token from native storage and include in request
    try {
      const { storage } = await import("next-vibe/ui/lib/storage");
      const token = await storage.getItem("@auth/token", logger);
      // TODO requires leadid
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }
    } catch (storageError) {
      logger.debug("Could not get auth token from storage", {
        error: parseError(storageError),
      });
      // Continue without auth token - endpoint may not require it
    }

    let fetchUrl = url;
    let fetchOptions: RequestInit = {
      method: endpoint.method,
      headers,
    };

    // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-comparison
    if (endpoint.method === "GET" || endpoint.method === "DELETE") {
      // For GET/DELETE requests, send data as query parameters
      if (requestData) {
        const searchParams = new URLSearchParams();
        for (const [key, value] of Object.entries(requestData)) {
          searchParams.append(key, String(value));
        }
        // eslint-disable-next-line i18next/no-literal-string
        fetchUrl = `${url}?${searchParams.toString()}`;
      }
    } else {
      // For POST/PUT/PATCH, send data in body
      if (requestData) {
        fetchOptions.body = JSON.stringify(requestData);
      }
    }

    logger.debug("Native endpoint request", {
      url: fetchUrl,
      method: endpoint.method,
      hasBody: !!fetchOptions.body,
    });

    // Platform transport primitive: the native client's HTTP layer to the
    // server. A mobile device has no in-process server, so this is the wire —
    // it's the RN equivalent of the web client's fetch, not an app-code call.
    // oxlint-disable-next-line restricted/no-raw-fetch -- native platform transport primitive
    const fetchResponse = await fetch(fetchUrl, fetchOptions);

    // Check if response is OK
    if (!fetchResponse.ok) {
      logger.error("HTTP error response", {
        status: fetchResponse.status,
        statusText: fetchResponse.statusText,
        url: fetchUrl,
      });
    }

    // Get response text first to check if it's valid JSON
    const responseText = await fetchResponse.text();

    logger.debug("Native endpoint response received", {
      status: fetchResponse.status,
      contentType: fetchResponse.headers.get("content-type"),
      bodyLength: responseText.length,
      bodyPreview: responseText.slice(0, 200),
    });

    // Try to parse as JSON
    const nativeResponseSchema = z.custom<
      ResponseType<InferResponseOutput<TEndpoint>>
    >((v) => typeof v === "object" && v !== null && "success" in v);
    let jsonResponse: ResponseType<InferResponseOutput<TEndpoint>>;
    try {
      const parsedResponse = nativeResponseSchema.safeParse(
        JSON.parse(responseText),
      );
      if (!parsedResponse.success) {
        return fail({
          message: reactNativeScopedTranslation
            .scopedT(locale)
            .t("errors.networkError", { error: "Invalid JSON response shape" }),
          errorType: ErrorResponseTypes.INTERNAL_ERROR,
        });
      }
      jsonResponse = parsedResponse.data;
    } catch (jsonParseError) {
      logger.error("Failed to parse response as JSON", {
        error:
          jsonParseError instanceof Error
            ? jsonParseError.message
            : String(jsonParseError),
        responseText: responseText.slice(0, 500),
        contentType: fetchResponse.headers.get("content-type"),
      });

      // Check if it's HTML (likely an error page)
      if (
        // eslint-disable-next-line i18next/no-literal-string
        responseText.includes("<!DOCTYPE") ||
        // eslint-disable-next-line i18next/no-literal-string
        responseText.includes("<html")
      ) {
        return fail({
          message: reactNativeScopedTranslation
            .scopedT(locale)
            .t("errors.htmlResponseReceived", {
              url: fetchUrl,
              status: fetchResponse.status,
            }),
          errorType: ErrorResponseTypes.INTERNAL_ERROR,
        });
      }

      // eslint-disable-next-line restricted/restricted-syntax -- Infrastructure code requires throwing for system-level errors and initialization failures
      throw jsonParseError;
    }

    response = jsonResponse;

    // Validate response against endpoint schema (if present and successful)
    if (response.success && endpoint.responseSchema) {
      try {
        endpoint.responseSchema.parse(response.data);
      } catch (validationError) {
        logger.warn("Response validation failed", parseError(validationError));
        // Log but don't fail - server might have added new fields
      }
    }

    return response;
  } catch (error) {
    logger.error("Native endpoint call failed", parseError(error));
    return fail({
      message: reactNativeScopedTranslation
        .scopedT(locale)
        .t("errors.networkError", { error: String(error) }),
      errorType: ErrorResponseTypes.INTERNAL_ERROR,
    });
  }
}
