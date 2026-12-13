import "server-only";

import { and, eq, isNull } from "drizzle-orm";
import { coreClientEnv as envClient } from "next-vibe/core/env-client";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import { users } from "next-vibe/identity/user/db";
import type { EndpointLogger } from "next-vibe/logger/types";

import { createTrackingContext } from "@/messenger/providers/email/smtp-client/components/tracking_context.email";
import {
  PLATFORM_SENDER,
  sendViaPlatformMailer,
} from "@/messenger/system-mailbox/platform-send";

import { protectiveRefundCases } from "./db";
import { ProtectiveRefundEmail, type RefundMailAmount } from "./email";
import type { ProtectiveRefundResult } from "./engine";
import { scopedTranslation } from "./i18n";

export type RefundNotice = "pending" | "sent" | "unconfirmed";

/** An uncertain SMTP attempt keeps its claim so another request cannot send a duplicate. */
export async function sendProtectiveRefundNotice(
  caseId: string,
  userId: string,
  refunds: readonly RefundMailAmount[],
  logger: EndpointLogger,
): Promise<RefundNotice> {
  if (refunds.length === 0) {
    return "pending";
  }
  try {
    const [buyer] = await db
      .select({ locale: users.locale, email: users.email })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!buyer?.email) {
      return "pending";
    }
    const [claimed] = await db
      .update(protectiveRefundCases)
      .set({ mailClaimedAt: new Date() })
      .where(
        and(
          eq(protectiveRefundCases.id, caseId),
          eq(protectiveRefundCases.userId, userId),
          isNull(protectiveRefundCases.mailClaimedAt),
          isNull(protectiveRefundCases.mailSentAt),
        ),
      )
      .returning({ id: protectiveRefundCases.id });
    if (!claimed) {
      const [prior] = await db
        .select({ sentAt: protectiveRefundCases.mailSentAt })
        .from(protectiveRefundCases)
        .where(
          and(
            eq(protectiveRefundCases.id, caseId),
            eq(protectiveRefundCases.userId, userId),
          ),
        )
        .limit(1);
      return prior?.sentAt ? "sent" : "unconfirmed";
    }
    const { locale, email } = buyer;
    const { t } = scopedTranslation.scopedT(locale);
    const result = await sendViaPlatformMailer(
      {
        to: email,
        subject: t("email.subject"),
        replyToEmail: PLATFORM_SENDER,
        jsx: ProtectiveRefundEmail({
          locale,
          recipientEmail: email,
          tracking: createTrackingContext(locale),
          cryptoUrl: new URL(
            `/${locale}/subscription/buy`,
            envClient.NEXT_PUBLIC_APP_URL,
          ).href,
          refunds,
        }),
      },
      logger,
      locale,
    );
    if (!result.ok) {
      logger.error("Protective refund notice could not be confirmed", {
        caseId,
      });
      return "unconfirmed";
    }
    await db
      .update(protectiveRefundCases)
      .set({ mailSentAt: new Date() })
      .where(eq(protectiveRefundCases.id, caseId));
    return "sent";
  } catch (error) {
    logger.error("Protective refund notice failed", {
      caseId,
      error: parseError(error),
    });
    return "unconfirmed";
  }
}

export async function maybeSendCompletedProtectiveRefund(
  result: ProtectiveRefundResult,
  logger: EndpointLogger,
): Promise<RefundNotice> {
  const { caseId, userId, payments, complete } = result;
  const amounts = payments.flatMap(({ amountMinor, currency }) =>
    amountMinor && currency ? [{ amountMinor, currency }] : [],
  );
  return complete && amounts.length === payments.length
    ? await sendProtectiveRefundNotice(caseId, userId, amounts, logger)
    : "pending";
}
