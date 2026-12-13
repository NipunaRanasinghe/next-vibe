import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import { ErrorResponseTypes, fail } from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { smsEnv } from "../env";
import { scopedTranslation } from "../i18n";
import {
  phoneNumberSchema,
  type SendSmsParams,
  type SmsProvider,
  SmsProviders,
  type SmsResponseData,
  type SmsResult,
  type SmsResultMetadata,
} from "../utils";

// Define specific interfaces instead of Record types
interface HttpRequestBody {
  [key: string]: string | number | boolean;
}

interface HttpResponseData {
  [key: string]: string | number | boolean | null | HttpResponseData;
}

const customHeadersSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean()]).catch(false),
);

const smsResponseValueSchema: z.ZodType<
  string | number | boolean | null | SmsResponseData
> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    smsResponseDataSchema,
  ]),
);

const smsResponseDataSchema: z.ZodType<SmsResponseData> = z.record(
  z.string(),
  smsResponseValueSchema.catch(null),
);

/**
 * HTTP Generic SMS Provider
 * Can be configured to work with virtually any HTTP-based SMS API
 */
export function getHttpProvider(): SmsProvider {
  // Cache the API URL to avoid repeated environment lookups
  const apiUrl = smsEnv.SMS_HTTP_API_URL;
  const apiKey = smsEnv.SMS_HTTP_API_KEY;
  const apiMethod = smsEnv.SMS_HTTP_API_METHOD ?? "POST";

  // Field mappings (configurable)
  const toField = smsEnv.SMS_HTTP_TO_FIELD ?? "to";
  const messageField = smsEnv.SMS_HTTP_MESSAGE_FIELD ?? "message";
  const fromField = smsEnv.SMS_HTTP_FROM_FIELD ?? "from";
  const messageIdField = smsEnv.SMS_HTTP_RESPONSE_ID_FIELD ?? "id";

  // Cache additional configuration settings
  const additionalHeaders: Record<string, string> = {};
  try {
    if (smsEnv.SMS_HTTP_CUSTOM_HEADERS) {
      // Parse custom headers safely
      const parsed = customHeadersSchema.safeParse(
        JSON.parse(smsEnv.SMS_HTTP_CUSTOM_HEADERS),
      );
      if (parsed.success) {
        // Safely iterate and add only string values to headers
        Object.entries(parsed.data).forEach(([key, value]) => {
          if (typeof value === "string") {
            additionalHeaders[key] = value;
          }
        });
      }
    }
  } catch {
    // Failed to parse SMS_HTTP_CUSTOM_HEADERS - will use default headers
    // Note: logger not available at provider initialization time
  }

  return {
    name: SmsProviders.HTTP,

    validatePhoneNumber(
      phoneNumber: string,
      logger: EndpointLogger,
    ): {
      valid: boolean;
      reason?: string;
    } {
      // For HTTP provider, we allow custom regex via env vars
      // Otherwise use the standard E.164 validation
      let pattern: RegExp;
      try {
        if (smsEnv.SMS_HTTP_PHONE_REGEX) {
          pattern = new RegExp(smsEnv.SMS_HTTP_PHONE_REGEX);
          const customSchema = z
            .string()
            .refine((value) => pattern.test(value), {
              message: "sms.error.invalid_phone_format",
            });

          const result = customSchema.safeParse(phoneNumber);
          if (!result.success) {
            return {
              valid: false,
              reason:
                result.error.issues[0]?.message ??
                "sms.error.invalid_phone_format",
            };
          }
          return { valid: true };
        }
      } catch (error) {
        logger.warn("Invalid SMS_HTTP_PHONE_REGEX, falling back to default", {
          error: parseError(error),
        });
      }

      // Fall back to standard E.164 validation
      const result = phoneNumberSchema.safeParse(phoneNumber);
      if (!result.success) {
        return {
          valid: false,
          reason: "sms.error.invalid_phone_format",
        };
      }
      return { valid: true };
    },

    async sendSms(
      params: SendSmsParams,
      logger: EndpointLogger,
      locale: CountryLanguage,
    ): Promise<ResponseType<SmsResult>> {
      const { t } = scopedTranslation.scopedT(locale);
      try {
        logger.debug("Sending SMS via HTTP provider", { to: params.to });

        // Validate required configuration early
        if (!apiUrl) {
          return fail({
            message: t("sms.error.missing_aws_region"),
            errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
          });
        }

        // Validate required parameters
        if (!params.to) {
          return fail({
            message: t("sms.error.invalid_phone_format"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        if (!params.message || params.message.trim() === "") {
          return fail({
            message: t("sms.error.empty_message"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        // Default to JSON content type
        const contentType = smsEnv.SMS_HTTP_CONTENT_TYPE ?? "application/json";

        // Prepare headers
        const headers: Record<string, string> = {
          "Content-Type": contentType,
          ...additionalHeaders,
        };

        // Add authorization header if API key is provided
        if (apiKey) {
          const authScheme = smsEnv.SMS_HTTP_AUTH_SCHEME;
          // eslint-disable-next-line i18next/no-literal-string
          const bearerDefault = "Bearer";
          const scheme = authScheme ?? bearerDefault;
          headers.Authorization = `${scheme} ${apiKey}`;
        }

        // Add custom headers from options with type safety
        if (
          params.options &&
          typeof params.options === "object" &&
          params.options.headers &&
          typeof params.options.headers === "object"
        ) {
          // Safely iterate through headers
          Object.entries(params.options.headers).forEach(([key, value]) => {
            if (typeof key === "string" && typeof value === "string") {
              headers[key] = value;
            }
          });
        }

        // Build the request body based on the content type
        let body: string;
        let parsedUrl = apiUrl;

        // The body structure can be customized through env vars
        const requestBody: HttpRequestBody = {
          [toField]: params.to,
          [messageField]: params.message,
        };

        if (params.from) {
          requestBody[fromField] = params.from;
        }

        // Add any extra fields from options with proper typing
        if (
          params.options &&
          typeof params.options === "object" &&
          params.options.extraFields &&
          typeof params.options.extraFields === "object"
        ) {
          Object.entries(params.options.extraFields).forEach(([key, value]) => {
            if (
              typeof value === "string" ||
              typeof value === "number" ||
              typeof value === "boolean"
            ) {
              requestBody[key] = value;
            }
          });
        }

        // Special handling for form-urlencoded content
        if (contentType === "application/x-www-form-urlencoded") {
          const formData = new URLSearchParams();
          Object.entries(requestBody).forEach(([key, value]) => {
            formData.append(key, String(value));
          });
          body = formData.toString();
        }
        // URL query parameters (for GET requests)
        else if (apiMethod === "GET") {
          const url = new URL(apiUrl);
          Object.entries(requestBody).forEach(([key, value]) => {
            url.searchParams.append(key, String(value));
          });
          parsedUrl = url.toString();
          body = "";
        }
        // Default to JSON
        else {
          body = JSON.stringify(requestBody);
        }

        // Make the API request with type-safe handling of body
        const requestInit: RequestInit = {
          method: apiMethod,
          headers,
        };

        // Only add the body property if it's not a GET request
        if (apiMethod !== "GET") {
          requestInit.body = body;
        }

        // oxlint-disable-next-line restricted/no-raw-fetch
        const response = await fetch(parsedUrl, requestInit);

        // Handle HTTP errors
        if (!response.ok) {
          return fail({
            message: t("sms.error.delivery_failed_status", {
              phoneNumber: params.to,
              status: response.status,
            }),
            errorType: ErrorResponseTypes.SMS_ERROR,
          });
        }

        // Parse successful response
        let data: SmsResponseData;
        const nonParseableKey = "raw";
        // eslint-disable-next-line i18next/no-literal-string
        const nonParseableMsg = "Non-parseable response";
        const nonParseableValue = nonParseableMsg;
        try {
          const contentTypeHeader = response.headers.get("content-type") ?? "";
          if (contentTypeHeader.includes("application/json")) {
            const parsed = smsResponseDataSchema.safeParse(
              await response.json(),
            );
            data = parsed.success
              ? parsed.data
              : { [nonParseableKey]: nonParseableValue };
          } else {
            data = { [nonParseableKey]: await response.text() };
          }
        } catch {
          // Intentionally empty catch block
          data = { [nonParseableKey]: nonParseableValue };
        }

        // Extract message ID from response based on configuration
        let messageId: string;
        const extractNestedValue = (
          obj: HttpResponseData,
          path: string[],
        ): string | undefined => {
          // Start with the object and handle type narrowing
          let current: string | number | boolean | null | HttpResponseData =
            obj;

          for (const segment of path) {
            // Safety check for type
            if (current === null || typeof current !== "object") {
              return undefined;
            }

            // Check if the current object has the property
            const typedCurrent: HttpResponseData = current;
            if (!(segment in typedCurrent)) {
              return undefined;
            }

            // Move to the nested property
            current = typedCurrent[segment];
          }

          // Return the value if it's a string
          return typeof current === "string" ? current : undefined;
        };

        // Extract message ID using helper function
        // eslint-disable-next-line i18next/no-literal-string
        const httpPrefixStr = "http-";
        const httpPrefix = httpPrefixStr;
        const timestamp = Date.now();
        const fallbackId = `${httpPrefix}${timestamp}`;
        if (typeof data === "object" && data !== null) {
          const fieldPath = messageIdField.split(".");
          const extractedId = extractNestedValue(data, fieldPath);
          messageId = extractedId ?? fallbackId;
        } else {
          messageId = fallbackId;
        }

        // Build a properly typed metadata object
        const metadata: SmsResultMetadata = {
          responseStatus: response.status,
          responseData: data,
        };

        // Build the response object with optional properties correctly handled
        const responseData: SmsResult = {
          messageId,
          provider: SmsProviders.HTTP,
          timestamp: new Date().toISOString(),
          to: params.to,
          metadata,
        };

        return {
          success: true,
          data: responseData,
        };
      } catch (error) {
        return fail({
          message: t("sms.error.delivery_failed", {
            phoneNumber: params.to,
            error:
              error instanceof Error
                ? error.message
                : t("sms.error.unknown_error"),
          }),
          errorType: ErrorResponseTypes.SMS_ERROR,
        });
      }
    },
  };
}
