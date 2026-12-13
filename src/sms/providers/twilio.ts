/// <reference types="node" />
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
} from "next-vibe/core/route/response.schema";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { smsEnv } from "../env";
import { scopedTranslation } from "../i18n";
import type { SendSmsParams, SmsProvider, SmsResult } from "../utils";
import { SmsProviders } from "../utils";

const twilioErrorResponseSchema = z.object({
  message: z.string().optional(),
  error_message: z.string().optional(),
  code: z.union([z.string(), z.number()]).optional(),
  error_code: z.union([z.string(), z.number()]).optional(),
});

const twilioSuccessResponseSchema = z.object({
  sid: z.string(),
  status: z.string().optional(),
  num_segments: z.string().optional(),
  price: z.string().optional(),
  price_unit: z.string().optional(),
  direction: z.string().optional(),
  uri: z.string().optional(),
  account_sid: z.string().optional(),
});

type TwilioErrorResponse = z.infer<typeof twilioErrorResponseSchema>;

/**
 * Creates a Twilio SMS provider instance
 */
export function getTwilioProvider(): SmsProvider {
  const accountSid = smsEnv.TWILIO_ACCOUNT_SID;
  const authToken = smsEnv.TWILIO_AUTH_TOKEN;
  const region = smsEnv.TWILIO_REGION;

  return {
    name: SmsProviders.TWILIO,

    async sendSms(
      params: SendSmsParams,
      logger: EndpointLogger,
      locale: CountryLanguage,
    ): Promise<ResponseType<SmsResult>> {
      const { t } = scopedTranslation.scopedT(locale);
      try {
        // Validate credentials
        if (!accountSid) {
          return fail({
            message: t("sms.error.missing_recipient"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        if (!authToken) {
          return fail({
            message: t("sms.error.missing_recipient"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        // Cache API base URL
        const baseUrl = region
          ? `https://api.${region}.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`
          : `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;

        // Create authorization header value
        // eslint-disable-next-line i18next/no-literal-string
        const authHeader = `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}`;

        // Type guard for params
        if (!params || typeof params !== "object") {
          return fail({
            message: t("sms.error.invalid_phone_format"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        logger.debug("Sending SMS via Twilio", { to: params.to });

        // Validate required parameters
        if (!params.to) {
          return fail({
            message: t("sms.error.invalid_phone_format"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        // From phone number fallback with nullish coalescing
        const fromNumber = params.from ?? smsEnv.SMS_FROM_NUMBER;
        if (!fromNumber) {
          return fail({
            message: t("sms.error.invalid_phone_format"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        if (
          !params.message ||
          typeof params.message !== "string" ||
          params.message.trim() === ""
        ) {
          return fail({
            message: t("sms.error.empty_message"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        // Prepare request body
        const formData = new URLSearchParams({
          To: params.to,
          From: fromNumber,
          Body: params.message,
        });

        // Add any extra parameters from options with type safety
        if (params.options && typeof params.options === "object") {
          // Type guard for options
          const optionsEntries = Object.entries(params.options);

          optionsEntries.forEach(([key, value]) => {
            if (
              !["headers", "extraFields", "provider"].includes(key) &&
              (typeof value === "string" ||
                typeof value === "number" ||
                typeof value === "boolean")
            ) {
              formData.append(key, String(value));
            }
          });
        }

        // Type-safe headers handling
        const headers: {
          "Content-Type": string;
          Authorization: string;
          [key: string]: string;
        } = {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: authHeader,
        };

        // Type-safe header merging
        if (
          params.options?.headers &&
          typeof params.options.headers === "object"
        ) {
          // Type guard for headers
          const headersObj = params.options.headers;
          Object.entries(headersObj).forEach(([key, value]) => {
            if (typeof value === "string") {
              headers[key] = value;
            }
          });
        }

        // Make the API request
        // oxlint-disable-next-line restricted/no-raw-fetch
        const response = await fetch(baseUrl, {
          method: "POST",
          headers,
          body: formData.toString(),
        });

        // Handle API errors
        if (!response.ok) {
          let errorData: TwilioErrorResponse = {};
          try {
            const parsedError = twilioErrorResponseSchema.safeParse(
              await response.json(),
            );
            if (parsedError.success) {
              errorData = parsedError.data;
            }
          } catch {
            // Error parsing response, will use default error
          }

          const errorMessage =
            errorData.message ??
            errorData.error_message ??
            // Brand name, not prose - the enum value is lowercase and would
            // read wrong inside a sentence.
            t("sms.error.unknown_provider_error", { provider: "Twilio" });

          const errorCode =
            errorData.code ?? errorData.error_code ?? response.status;

          return fail({
            message: t("sms.error.delivery_failed_code", {
              phoneNumber: params.to,
              error: errorMessage,
              code: errorCode,
            }),
            errorType: ErrorResponseTypes.SMS_ERROR,
          });
        }

        // Parse successful response
        const parsedData = twilioSuccessResponseSchema.safeParse(
          await response.json(),
        );
        if (!parsedData.success) {
          return fail({
            message: t("sms.error.delivery_failed", {
              phoneNumber: params.to,
              error: t("sms.error.unknown_provider_error", {
                provider: "Twilio",
              }),
            }),
            errorType: ErrorResponseTypes.SMS_ERROR,
          });
        }
        const data = parsedData.data;

        // Build the response object with optional properties correctly handled
        const responseData: SmsResult = {
          messageId: data.sid,
          provider: SmsProviders.TWILIO,
          timestamp: new Date().toISOString(),
          to: params.to,
          ...(data.status && { status: data.status }),
          segments: data.num_segments ? parseInt(data.num_segments, 10) : 1,
          metadata: {
            ...(data.direction && { direction: data.direction }),
            ...(data.uri && { uri: data.uri }),
            ...(data.account_sid && { accountSid: data.account_sid }),
          },
        };

        // Add cost information if available
        if (data.price && data.price_unit) {
          responseData.cost = {
            amount: parseFloat(data.price),
            currency: data.price_unit,
          };
        }

        return {
          success: true,
          data: responseData,
        };
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : t("sms.error.unknown_error");
        return fail({
          message: t("sms.error.delivery_failed", {
            phoneNumber: params.to,
            error: errorMessage,
          }),
          errorType: ErrorResponseTypes.SMS_ERROR,
        });
      }
    },
  };
}
