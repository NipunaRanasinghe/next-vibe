import type { CreateApiEndpointAny } from "next-vibe/core/definition/endpoint-base";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { TranslatedKeyType } from "next-vibe/core/i18n/core/scoped-translation";
import type { TParams } from "next-vibe/core/i18n/core/static-types";
import type {
  ErrorResponseType,
  ResponseType,
  SuccessResponseType,
} from "next-vibe/core/route/response.schema";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { smsEnv } from "./env";
// Import and re-export enum from separate file to avoid circular dependency
import { SmsProviders } from "./utils-enum";

export { SmsProviders };

/**
 * SendSmsParams defines the parameters needed to send an SMS
 */
export interface SendSmsParams {
  to: string;
  message: string;
  from?: string;
  /**
   * Optional provider-specific options
   */
  options?: ProviderBaseOptions;
  /**
   * Retry configuration
   */
  retry?: {
    attempts?: number;
    delayMs?: number;
  };
}

export interface ProviderBaseOptions {
  provider?: SmsProviders;
  // These are common options that might be used across providers
  type?: string;
  datacoding?: string;
  reference?: string;
  validity?: number | string;
  gateway?: number | string;
  smsType?: string;
  headers?: HeadersOptions;
  extraFields?: ExtraFieldsOptions;
  attributes?: AttributesOptions;
}

// Type-safe options objects
export interface HeadersOptions {
  [key: string]: string;
}

export interface ExtraFieldsOptions {
  [key: string]: string | number | boolean;
}

export interface AttributesOptions {
  [key: string]: string | number | boolean;
}

/**
 * Strongly typed metadata interface for SMS results
 */
export interface SmsResultMetadata {
  // Common metadata fields used by various providers
  direction?: string;
  uri?: string;
  accountSid?: string;
  reference?: string;
  createdDatetime?: string;
  recipient?: string | number;
  gateway?: string | number;
  requestId?: string;
  region?: string;
  responseStatus?: number;
  responseData?: SmsResponseData;
}

/** JSON returned by a generic SMS provider. */
export type SmsResponseData = z.infer<ReturnType<typeof z.json>>;

/**
 * Result information from sending an SMS
 */
export interface SmsResult {
  messageId: string;
  provider: SmsProviders;
  timestamp: string;
  to: string;
  cost?: {
    amount?: number;
    currency?: string;
  };
  segments?: number;
  status?: string;
  metadata?: SmsResultMetadata;
}

/**
 * Provider interface for SMS services
 */
export interface SmsProvider {
  name: SmsProviders;
  sendSms(
    params: SendSmsParams,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<SmsResult>>;
  validatePhoneNumber?(
    phoneNumber: string,
    logger: EndpointLogger,
  ): {
    valid: boolean;
    reason?: string;
  };
}

export interface SmsRenderProps<
  TRequest,
  TResponse,
  TUrlVariables,
  TScopedTranslationKey extends string,
> {
  requestData: TRequest;
  urlPathParams: TUrlVariables;
  responseData: TResponse;
  user: JwtPayloadType;
  t: (key: TScopedTranslationKey, params?: TParams) => TranslatedKeyType;
  locale: CountryLanguage;
  logger: EndpointLogger;
}

export type SmsFunctionType<
  TRequest,
  TResponse,
  TUrlVariables,
  TScopedTranslationKey extends string,
> = (
  props: SmsRenderProps<
    TRequest,
    TResponse,
    TUrlVariables,
    TScopedTranslationKey
  >,
) =>
  | Promise<
      | SuccessResponseType<SmsTemplateReturnType | SmsTemplateReturnType[]>
      | ErrorResponseType
    >
  | SuccessResponseType<SmsTemplateReturnType | SmsTemplateReturnType[]>
  | ErrorResponseType;

export interface SmsTemplateReturnType {
  to: string;
  message: string;
  from?: string;
  options?: ProviderBaseOptions;
}

export interface SmsHandlerOptions {
  /**
   * Whether to log performance metrics
   */
  logPerformance?: boolean;

  /**
   * Maximum character length for SMS messages (provider dependent)
   */
  maxMessageLength?: number;

  /**
   * Whether to enable message truncation if exceeding maxMessageLength
   */
  enableTruncation?: boolean;
}

/**
 * Explicit interface for SMS handler configuration
 */
export interface SmsHandler<TEndpoint extends CreateApiEndpointAny> {
  readonly ignoreErrors?: boolean;
  readonly render: SmsFunctionType<
    TEndpoint["types"]["RequestOutput"],
    TEndpoint["types"]["ResponseOutput"],
    TEndpoint["types"]["UrlVariablesOutput"],
    TEndpoint["types"]["ScopedTranslationKey"]
  >;
}

/**
 * Explicit interface for SMS configuration
 */
export interface SmsConfig<TEndpoint extends CreateApiEndpointAny> {
  afterHandlerSms?: ReadonlyArray<SmsHandler<TEndpoint>>;
}

/**
 * Zod schema for E.164 phone number validation
 * Shared across all SMS providers for consistency
 */
export const phoneNumberSchema = z
  .string()
  .refine((value) => /^\+[1-9]\d{1,14}$/.test(value), {
    message: "errors.sms_phone_number_format",
  });

/**
 * Validates a phone number for a specific provider
 * Uses the standard E.164 validation with provider-specific error messages
 */
export function validateE164PhoneNumber(
  phoneNumber: string,
  providerName: SmsProviders,
): { valid: boolean; reason?: string } {
  // Special case for HTTP provider with custom regex
  if (providerName === SmsProviders.HTTP) {
    try {
      if (smsEnv.SMS_HTTP_PHONE_REGEX) {
        const pattern = new RegExp(smsEnv.SMS_HTTP_PHONE_REGEX);
        if (!pattern.test(phoneNumber)) {
          return {
            valid: false,
            reason: "errors.sms_invalid_http_phone_format",
          };
        }
        return { valid: true };
      }
    } catch {
      // Fall back to standard validation if regex is invalid
    }
  }

  const result = phoneNumberSchema.safeParse(phoneNumber);
  if (!result.success) {
    return {
      valid: false,
      reason: "errors.sms_e164_format_required",
    };
  }
  return { valid: true };
}
