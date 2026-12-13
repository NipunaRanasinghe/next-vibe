import "server-only";

import { and, eq, gte, lt, sql } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { db } from "next-vibe/database";
import { errorLogAlertState } from "next-vibe/logger/error-monitor/alert/db";
import type { EndpointLogger } from "next-vibe/logger/types";

import { renderBurstAlertEmailHtml } from "@/credits/anti-farming/burst-alert-mail-html";
import { emails } from "@/messenger/messages/db";
import { MessageStatus } from "@/messenger/messages/enum";
import { EmailSendingRepository } from "@/messenger/providers/email/smtp-client/email-sending/repository";

import type { SignupT } from "../i18n";
import { isMicrosoftConsumerMail } from "../microsoft-mail";
import type { FailedRecipient } from "./delivery-report";

const GROUP_WINDOW_MS = 60 * 60_000;
const ALERT_INTERVAL_MS = 6 * GROUP_WINDOW_MS;
const EXPLICIT_BLOCK_LOOKBACK_MS = 72 * GROUP_WINDOW_MS;
const RECIPIENT_THRESHOLD = 3;

interface DeliveryPolicy {
  provider: string;
  prefix: string;
  block: NonNullable<FailedRecipient["policy"]>["block"];
  reason: string;
}

export function deliveryPolicy(
  failure: FailedRecipient,
): DeliveryPolicy | null {
  if (!failure.policy) {
    return null;
  }
  const domain = failure.recipient.slice(
    failure.recipient.lastIndexOf("@") + 1,
  );
  if (!/^[a-z0-9][a-z0-9.-]{0,252}$/.test(domain)) {
    return null;
  }
  const provider = isMicrosoftConsumerMail(failure.recipient)
    ? "outlook.com"
    : domain;
  const { status, block } = failure.policy;
  const prefix = `SMTP policy rejection (${provider}): `;
  return {
    provider,
    prefix,
    block,
    reason: [status, block].filter(Boolean).join(" "),
  };
}

export async function alertOnDeliveryBlock(
  policy: DeliveryPolicy,
  recipients: { platform: string; ops: string | undefined },
  receivedAt: Date,
  locale: CountryLanguage,
  t: SignupT,
  logger: EndpointLogger,
): Promise<void> {
  const now = new Date();
  const floor = new Date(
    now.getTime() -
      (policy.block ? EXPLICIT_BLOCK_LOOKBACK_MS : GROUP_WINDOW_MS),
  );
  if (receivedAt < floor) {
    return;
  }
  const [matching] = await db
    .select({
      count: sql<number>`count(DISTINCT lower(${emails.recipientEmail}))::int`,
    })
    .from(emails)
    .where(
      and(
        eq(emails.status, MessageStatus.BOUNCED),
        gte(emails.bouncedAt, floor),
        sql`starts_with(${emails.error}, ${policy.prefix})`,
      ),
    );
  const affected = matching?.count ?? 0;
  if (!policy.block && affected < RECIPIENT_THRESHOLD) {
    return;
  }
  const id = `mail-delivery-policy:${policy.provider}`;
  const [claim] = await db
    .insert(errorLogAlertState)
    .values({ id, lastAttemptAt: now })
    .onConflictDoUpdate({
      target: errorLogAlertState.id,
      set: { lastAttemptAt: now },
      setWhere: lt(
        errorLogAlertState.lastAttemptAt,
        new Date(now.getTime() - ALERT_INTERVAL_MS),
      ),
    })
    .returning({ id: errorLogAlertState.id });
  if (!claim) {
    return;
  }
  logger.error(`Email delivery blocked by ${policy.provider}`, {
    reason: policy.reason,
  });
  const reason = t(
    policy.block ? "bounceSync.alertBlocklisted" : "bounceSync.alertPolicy",
    {
      code: policy.reason,
    },
  );
  const subject = t("bounceSync.alertSubject", { provider: policy.provider });
  const body = t("bounceSync.alertBody", {
    provider: policy.provider,
    reason,
    count: Math.max(affected, 1),
  });
  const sent = await EmailSendingRepository.sendEmail(
    {
      toEmail: recipients.platform,
      ccEmail:
        recipients.ops === recipients.platform ? undefined : recipients.ops,
      toName: "",
      locale,
      subject,
      text: body,
      html: renderBurstAlertEmailHtml({ subject, body }),
      skipRateLimitCheck: true,
      singleAttempt: { fromEmail: recipients.platform },
    },
    logger,
    locale,
  );
  if (!sent.success) {
    logger.error("Could not send grouped email delivery alert", {
      provider: policy.provider,
      errorType: sent.errorType.errorKey,
    });
  }
}
