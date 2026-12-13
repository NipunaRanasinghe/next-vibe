/**
 * Send the ops conversion mail (subscription, credit pack) to every ops
 * inbox (./recipients.ts). Never fails the caller: errors are logged.
 * Sent as SYSTEM mail (prod sender hi@). Signups use the route email
 * pipeline instead (./email.tsx).
 */

import "server-only";

import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { parseError } from "next-vibe/core/utils/parse-error";
import type { EndpointLogger } from "next-vibe/logger/types";

import { CampaignType } from "@/messenger/accounts/enum";
import { createTrackingContext } from "@/messenger/providers/email/smtp-client/components/tracking_context.email";

import { type ConversionMailInput, loadConversionContext } from "./context";
import {
  composeConversionSubject,
  ConversionAdminMail,
} from "./conversion.email";
import { scopedTranslation } from "./i18n";
import { conversionMailRecipients } from "./recipients";

export async function sendConversionAdminMail(
  input: ConversionMailInput,
  logger: EndpointLogger,
): Promise<void> {
  try {
    const props = await loadConversionContext(input, logger, defaultLocale);
    if (!props) {
      logger.warn("Conversion mail skipped: user not found", {
        userId: input.userId,
        kind: input.kind,
      });
      return;
    }
    const { t } = scopedTranslation.scopedT(defaultLocale);
    const subject = composeConversionSubject(props, t, defaultLocale);
    const { EmailSendingRepository } =
      await import("@/messenger/providers/email/smtp-client/email-sending/repository");
    for (const to of conversionMailRecipients()) {
      const result = await EmailSendingRepository.sendEmail(
        {
          jsx: ConversionAdminMail({
            props,
            t,
            locale: defaultLocale,
            recipientEmail: to,
            tracking: createTrackingContext(defaultLocale),
          }),
          subject,
          toEmail: to,
          toName: to,
          locale: defaultLocale,
          campaignType: CampaignType.SYSTEM,
          skipRateLimitCheck: true,
        },
        logger,
        defaultLocale,
      );
      if (!result.success) {
        logger.error("Conversion mail failed", {
          to,
          kind: input.kind,
          userId: input.userId,
          error: result.message,
        });
      }
    }
  } catch (error) {
    logger.error("Conversion mail failed", {
      error: parseError(error),
      kind: input.kind,
      userId: input.userId,
    });
  }
}
