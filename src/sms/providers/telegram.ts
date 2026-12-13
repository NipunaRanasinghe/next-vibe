/**
 * Telegram Bot API Provider
 * Uses Telegram's Bot API to send messages to a chat
 */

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

const telegramResponseSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(false),
    description: z.string().optional(),
    error_code: z.number().optional(),
  }),
  z.object({
    ok: z.literal(true),
    result: z.object({
      message_id: z.number(),
    }),
  }),
]);

/**
 * Creates a Telegram Bot API provider instance.
 * The `to` field in SendSmsParams is used as the Telegram chat_id.
 */
export function getTelegramProvider(botToken?: string): SmsProvider {
  return {
    name: SmsProviders.TELEGRAM,

    async sendSms(
      params: SendSmsParams,
      logger: EndpointLogger,
      locale: CountryLanguage,
    ): Promise<ResponseType<SmsResult>> {
      const { t } = scopedTranslation.scopedT(locale);
      const token = botToken ?? smsEnv.TELEGRAM_BOT_TOKEN;

      if (!token) {
        return fail({
          message: t("sms.error.missing_recipient"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }

      if (!params.to) {
        return fail({
          message: t("sms.error.invalid_phone_format"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }

      if (!params.message?.trim()) {
        return fail({
          message: t("sms.error.empty_message"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }

      logger.debug("Sending message via Telegram Bot API", {
        chatId: params.to,
      });

      try {
        const url = `https://api.telegram.org/bot${token}/sendMessage`;

        const body = JSON.stringify({
          chat_id: params.to,
          text: params.message,
          parse_mode: "HTML",
        });

        // oxlint-disable-next-line restricted/no-raw-fetch
        const response = await fetch(url, {
          method: "POST",
          headers: {
            // eslint-disable-next-line i18next/no-literal-string
            "Content-Type": "application/json",
          },
          body,
        });

        const parsed = telegramResponseSchema.safeParse(await response.json());
        if (!parsed.success) {
          return fail({
            message: t("sms.error.delivery_failed", {
              phoneNumber: params.to,
              error: t("sms.error.unknown_error"),
            }),
            errorType: ErrorResponseTypes.SMS_ERROR,
          });
        }

        const data = parsed.data;

        if (!data.ok) {
          return fail({
            message: t("sms.error.delivery_failed", {
              phoneNumber: params.to,
              error:
                data.description ??
                t("sms.error.error_code", {
                  code: data.error_code ?? t("sms.error.unknown_code"),
                }),
            }),
            errorType: ErrorResponseTypes.SMS_ERROR,
          });
        }

        return {
          success: true,
          data: {
            messageId: String(data.result.message_id),
            provider: SmsProviders.TELEGRAM,
            timestamp: new Date().toISOString(),
            to: params.to,
          },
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
