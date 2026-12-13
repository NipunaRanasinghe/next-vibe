/**
 * Contact Form SMS Templates
 * SMS notifications for contact form submissions
 */

import "server-only";

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";

import { CampaignType } from "../messenger/accounts/enum";
import { scopedTranslation as sendScopedTranslation } from "../messenger/send/i18n";
import { SmsServiceRepository } from "../messenger/sms-service/repository";
import type { ContactRequest } from "./definition";
import type { scopedTranslation } from "./i18n";

type ModuleT = ReturnType<typeof scopedTranslation.scopedT>["t"];

/**
 * SMS Service Repository Interface for Contact Forms
 */
export interface ContactSmsService {
  sendAdminNotificationSms(
    contactData: ContactRequest,
    user: JwtPayloadType,
    locale: CountryLanguage,
    logger: EndpointLogger,
    t: ModuleT,
  ): Promise<ResponseType<{ messageId: string; sent: boolean }>>;
}

/**
 * SMS Service Repository Implementation for Contact Forms
 */
export class ContactSmsServiceImpl implements ContactSmsService {
  /**
   * Send SMS notification to admin about new contact form submission
   */
  async sendAdminNotificationSms(
    contactData: ContactRequest,
    user: JwtPayloadType,
    locale: CountryLanguage,
    logger: EndpointLogger,
    t: ModuleT,
  ): Promise<ResponseType<{ messageId: string; sent: boolean }>> {
    try {
      // Get admin phone number from environment or config
      // Note: ADMIN_NOTIFICATION_PHONE not configured in env, SMS notifications disabled
      const adminPhone: string | undefined = undefined;

      if (!adminPhone) {
        logger.debug("Admin phone not configured, skipping SMS notification", {
          contactEmail: contactData.email,
        });
        return success({
          messageId: "",
          sent: false,
        });
      }

      logger.debug("Sending admin SMS notification for contact submission", {
        contactEmail: contactData.email,
        contactName: contactData.name,
        adminPhone,
      });

      const message = this.generateAdminNotificationMessage(contactData, t);
      const { t: sendT } = sendScopedTranslation.scopedT(locale);

      const smsResult = await SmsServiceRepository.sendSms(
        {
          to: adminPhone,
          message,
          campaignType: CampaignType.NOTIFICATION,
        },
        user,
        logger,
        sendT,
        locale,
      );

      if (!smsResult.success) {
        return fail({
          message: t("error.general.internal_server_error"),
          errorType: ErrorResponseTypes.INTERNAL_ERROR,
          cause: smsResult,
        });
      }

      return success({
        messageId: smsResult.data.result.messageId,
        sent: true,
      });
    } catch (error) {
      logger.error("Failed to send admin SMS notification", parseError(error));
      return fail({
        message: t("error.general.internal_server_error"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Generate admin notification message for contact form submission
   */
  private generateAdminNotificationMessage(
    contactData: ContactRequest,
    t: ModuleT,
  ): string {
    const { name, email, subject } = contactData;

    // Use i18n translations: sms.admin.notification
    return t("sms.admin.notification", {
      name,
      email: email ?? "",
      subject,
    });
  }
}

/**
 * SMS Service Singleton Instance
 */
export const contactSmsService = new ContactSmsServiceImpl();

/**
 * Helper functions for easy integration in routes
 */
export const sendAdminNotificationSms = async (
  contactData: ContactRequest,
  user: JwtPayloadType,
  locale: CountryLanguage,
  logger: EndpointLogger,
  t: ModuleT,
): Promise<ResponseType<{ messageId: string; sent: boolean }>> => {
  return await contactSmsService.sendAdminNotificationSms(
    contactData,
    user,
    locale,
    logger,
    t,
  );
};
