import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import { ErrorResponseTypes, fail } from "next-vibe/core/route/response.schema";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { smsEnv } from "../env";
import { scopedTranslation } from "../i18n";
import type {
  SendSmsParams,
  SmsProvider,
  SmsResult,
  SmsResultMetadata,
} from "../utils";
import { SmsProviders } from "../utils";

const messageBirdErrorResponseSchema = z.object({
  errors: z
    .array(
      z.object({
        description: z.string().optional(),
        message: z.string().optional(),
      }),
    )
    .optional(),
});

const messageBirdSuccessResponseSchema = z.object({
  id: z.string(),
  status: z.string().optional(),
  parts: z.number().optional(),
  price: z
    .object({
      amount: z.number().optional(),
      currency: z.string().optional(),
    })
    .optional(),
  reference: z.string().nullish(),
  createdDatetime: z.string().optional(),
  recipients: z
    .object({
      items: z
        .array(
          z.object({ recipient: z.union([z.string(), z.number()]).optional() }),
        )
        .optional(),
    })
    .optional(),
  gateway: z.union([z.string(), z.number()]).nullish(),
});

type MessageBirdErrorResponse = z.infer<typeof messageBirdErrorResponseSchema>;

/**
 * Creates a MessageBird provider for SMS sending
 */
export function getMessageBirdProvider(): SmsProvider {
  const accessKey = smsEnv.MESSAGEBIRD_ACCESS_KEY;

  // Cache API URL
  const apiUrl = "https://rest.messagebird.com/messages";

  return {
    name: SmsProviders.MESSAGEBIRD,

    async sendSms(
      params: SendSmsParams,
      logger: EndpointLogger,
      locale: CountryLanguage,
    ): Promise<ResponseType<SmsResult>> {
      const { t } = scopedTranslation.scopedT(locale);
      try {
        // Validate access key early
        if (!accessKey) {
          return fail({
            message: t("sms.error.missing_aws_access_key"),
            errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
          });
        }

        // Type guard for params
        if (!params || typeof params !== "object") {
          return fail({
            message: t("sms.error.invalid_phone_format"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        logger.debug("Sending SMS via MessageBird", { to: params.to });

        // Validate required parameters
        if (!params.to) {
          return fail({
            message: t("sms.error.invalid_phone_format"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        // From phone number fallback with nullish coalescing
        const originator = params.from ?? smsEnv.SMS_FROM_NUMBER;
        if (!originator) {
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

        // Build the request body
        interface MessageBirdRequestBody {
          recipients: string;
          originator: string;
          body: string;
          type?: string;
          datacoding?: string;
          reference?: string;
          validity?: number | string;
          gateway?: number | string;
        }

        // Create properly typed request body
        const requestData: MessageBirdRequestBody = {
          recipients: params.to,
          originator,
          body: params.message,
        };

        // Type guard for options
        const options = params.options;
        if (options && typeof options === "object") {
          // Add optional parameters with type checking
          if (typeof options.type === "string") {
            requestData.type = options.type;
          }

          if (typeof options.datacoding === "string") {
            requestData.datacoding = options.datacoding;
          }

          if (typeof options.reference === "string") {
            requestData.reference = options.reference;
          }

          if (
            typeof options.validity === "number" ||
            typeof options.validity === "string"
          ) {
            requestData.validity = options.validity;
          }

          if (
            typeof options.gateway === "number" ||
            typeof options.gateway === "string"
          ) {
            requestData.gateway = options.gateway;
          }
        }

        // Make the API request
        // eslint-disable-next-line i18next/no-literal-string
        const authValue = `AccessKey ${accessKey}`;
        // oxlint-disable-next-line restricted/no-raw-fetch
        const response = await fetch(apiUrl, {
          method: "POST",
          headers: {
            Authorization: authValue,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(requestData),
        });

        // Handle API errors
        if (!response.ok) {
          let errorData: MessageBirdErrorResponse = {};
          // eslint-disable-next-line i18next/no-literal-string
          const failedToParseMsg = "Failed to parse error response";
          try {
            const parsedError = messageBirdErrorResponseSchema.safeParse(
              await response.json(),
            );
            errorData = parsedError.success
              ? parsedError.data
              : { errors: [{ description: failedToParseMsg }] };
          } catch {
            errorData = {
              errors: [{ description: failedToParseMsg }],
            };
          }

          // eslint-disable-next-line i18next/no-literal-string
          const unknownApiErrorMsg = "Unknown MessageBird API error";
          let errorMessage = unknownApiErrorMsg;
          if (errorData.errors && Array.isArray(errorData.errors)) {
            // eslint-disable-next-line i18next/no-literal-string
            const unknownErrMsg = "Unknown error";
            errorMessage = errorData.errors
              .map((e) => e.description ?? e.message ?? unknownErrMsg)
              .join(", ");
          }

          return fail({
            message: t("sms.error.delivery_failed_http", {
              phoneNumber: params.to,
              error: errorMessage,
              status: response.status,
            }),
            errorType: ErrorResponseTypes.SMS_ERROR,
          });
        }

        // Parse successful response
        const parsedData = messageBirdSuccessResponseSchema.safeParse(
          await response.json(),
        );
        if (!parsedData.success) {
          return fail({
            message: t("sms.error.delivery_failed", {
              phoneNumber: params.to,
              error: t("sms.error.unknown_error"),
            }),
            errorType: ErrorResponseTypes.SMS_ERROR,
          });
        }
        const data = parsedData.data;

        // Extract cost information if available
        // Cost is calculated directly when needed in the response

        // Build metadata object with conditional properties to satisfy exactOptionalPropertyTypes
        const metadata: SmsResultMetadata = {
          // Only include properties that have values
          ...(data.reference && { reference: data.reference }),
          ...(data.createdDatetime && {
            createdDatetime: data.createdDatetime,
          }),
          ...(data.recipients?.items?.[0]?.recipient && {
            recipient: data.recipients.items[0].recipient,
          }),
          ...(data.gateway && { gateway: data.gateway }),
        };

        // Build the response object with proper conditional properties
        const responseObject: Omit<SmsResult, "cost"> = {
          messageId: data.id,
          provider: SmsProviders.MESSAGEBIRD,
          timestamp: new Date().toISOString(),
          to: params.to,
          ...(data.status && { status: data.status }),
          segments: data.parts ?? 1,
          metadata,
        };

        // Only conditionally add cost if it exists
        if (data.price?.amount !== undefined && data.price?.currency) {
          return {
            success: true,
            data: {
              ...responseObject,
              cost: {
                amount: parseFloat(String(data.price.amount)),
                currency: data.price.currency,
              },
            },
          };
        }

        return {
          success: true,
          data: responseObject,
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
