/**
 * Subscription cancellations: store why (provider webhooks + in-app cancel)
 * and mail ONE churn alert per cancellation to the ops inboxes.
 *
 * - Provider data only fills fields it carries; an in-app reason is never
 *   wiped by a webhook without one.
 * - The alert is claimed atomically (cancellation_alerted_at IS NULL), so
 *   webhook retries, the at-period-end -> ended transition and the
 *   in-app/webhook race all send it once. Reactivation clears the claim.
 * - A plan ended because the card issuer flagged the payment (dispute or
 *   issuer-alert refund) keeps that trigger and says so in the alert, so
 *   nobody treats it as a normal churn. When the provider's cancel webhook
 *   beat the refund webhook (Whop does), the dispute handling releases the
 *   claim and a corrected alert follows.
 * - Never fails the caller.
 */

import "server-only";

import { and, desc, eq, gte, isNotNull, isNull, sql } from "drizzle-orm";
import { coreEnv } from "next-vibe/core/env";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import { Environment } from "next-vibe/env/env-util";
import type { EndpointLogger } from "next-vibe/logger/types";

import { paymentRefunds, paymentTransactions } from "../payment/db";
import { PaymentStatus } from "../payment/enum";
import type { WebhookCancellationDetails } from "../payment/providers/types";
import {
  hasCancellationData,
  normalizeCancellation,
  type NormalizedCancellation,
} from "./cancellation-details";
import { type Subscription, subscriptions } from "./db";
import {
  CancellationSource,
  CancellationTrigger,
  type CancellationTriggerValue,
  DISPUTE_CANCELLATION_TRIGGERS,
  SubscriptionStatus,
} from "./enum";
import { scopedTranslation, type SubscriptionTranslationKey } from "./i18n";

/** Ops inboxes only (platform system mail). Never a personal address. */
export const CANCELLATION_ALERT_RECIPIENTS = [
  "hi@unbottled.ai",
  "thea@unbottled.ai",
] as const;

/**
 * Mail goes out on the production instance only: Atlas/Hermes dev, tests
 * and previews claim the alert (same state) but only log it.
 */
export const cancellationAlertConfig = {
  mailEnabled: (): boolean =>
    coreEnv.NODE_ENV === Environment.PRODUCTION && !coreEnv.IS_PREVIEW_MODE,
};

const DAY_MS = 86_400_000;

/** Ended because the card issuer flagged or disputed the payment. */
export function isDisputeTrigger(
  trigger: typeof CancellationTriggerValue | null,
): boolean {
  return trigger !== null && DISPUTE_CANCELLATION_TRIGGERS.includes(trigger);
}

/**
 * The stored trigger after a merge: a dispute trigger is never replaced by a
 * later non-dispute one (the provider's own cancel webhook says nothing about
 * the dispute).
 */
export function mergeTrigger(
  stored: typeof CancellationTriggerValue | null,
  incoming: typeof CancellationTriggerValue | null,
): typeof CancellationTriggerValue | null {
  if (!incoming) {
    return stored;
  }
  if (isDisputeTrigger(stored) && !isDisputeTrigger(incoming)) {
    return stored;
  }
  return incoming;
}

/**
 * Merge provider-reported details into the row (only non-null fields), then
 * send the churn alert once.
 */
export async function recordProviderCancellation(
  subscriptionId: string,
  details: WebhookCancellationDetails | undefined,
  logger: EndpointLogger,
): Promise<void> {
  try {
    const normalized = normalizeCancellation(details);
    if (hasCancellationData(normalized)) {
      await storeCancellation(
        subscriptionId,
        normalized,
        CancellationSource.PROVIDER,
      );
    }
    await sendCancellationAlertOnce(subscriptionId, logger);
  } catch (error) {
    logger.error("Failed to record provider cancellation", {
      error: parseError(error),
      subscriptionId,
    });
  }
}

/**
 * In-app reason, stored before the provider call so a webhook that races
 * the cancel request already finds it.
 */
export async function storeCancellation(
  subscriptionId: string,
  value: NormalizedCancellation,
  source: typeof CancellationSource.PROVIDER | typeof CancellationSource.IN_APP,
): Promise<void> {
  const [row] = await db
    .select({
      reason: subscriptions.cancellationReason,
      feedback: subscriptions.cancellationFeedback,
      comment: subscriptions.cancellationComment,
      trigger: subscriptions.cancellationTrigger,
      source: subscriptions.cancellationSource,
    })
    .from(subscriptions)
    .where(eq(subscriptions.id, subscriptionId))
    .limit(1);
  if (!row) {
    return;
  }
  await db
    .update(subscriptions)
    .set({
      cancellationReason: value.reason ?? row.reason,
      cancellationFeedback: value.feedback ?? row.feedback,
      cancellationComment: value.comment ?? row.comment,
      cancellationTrigger: mergeTrigger(row.trigger, value.trigger),
      // In-app stays in-app: Stripe echoes the reason we sent it.
      cancellationSource:
        source === CancellationSource.IN_APP ? source : (row.source ?? source),
    })
    .where(eq(subscriptions.id, subscriptionId));
}

/** Subscription is running again: forget the old reason and alert claim. */
export async function clearCancellation(subscriptionId: string): Promise<void> {
  await db
    .update(subscriptions)
    .set({
      cancellationReason: null,
      cancellationFeedback: null,
      cancellationComment: null,
      cancellationTrigger: null,
      cancellationSource: null,
      cancellationAlertedAt: null,
    })
    .where(
      and(
        eq(subscriptions.id, subscriptionId),
        sql`(${subscriptions.cancellationAlertedAt} is not null or ${subscriptions.cancellationSource} is not null)`,
      ),
    );
}

interface RevenueLine {
  currency: string;
  amount: string;
}

async function revenueToDate(userId: string): Promise<RevenueLine[]> {
  const rows = await db
    .select({
      currency: paymentTransactions.currency,
      amount: sql<string>`coalesce(sum(${paymentTransactions.amount}), 0)::text`,
    })
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.userId, userId),
        eq(paymentTransactions.status, PaymentStatus.SUCCEEDED),
      ),
    )
    .groupBy(paymentTransactions.currency);
  return rows.map((row) => ({ currency: row.currency, amount: row.amount }));
}

/** A refund the provider made because the card issuer raised a dispute alert. */
export interface IssuerAlertRefund {
  providerRefundId: string;
  amount: string;
  currency: string;
  refundedAt: Date;
}

/** Newest issuer-alert refund of this user's payments since the plan started. */
async function latestIssuerAlertRefund(
  userId: string,
  since: Date,
): Promise<IssuerAlertRefund | null> {
  const [row] = await db
    .select({
      providerRefundId: paymentRefunds.providerRefundId,
      amount: paymentRefunds.amount,
      currency: paymentRefunds.currency,
      createdAt: paymentRefunds.createdAt,
    })
    .from(paymentRefunds)
    .where(
      and(
        eq(paymentRefunds.userId, userId),
        gte(paymentRefunds.createdAt, since),
        sql`(${paymentRefunds.metadata}->>'issuerAlert')::boolean is true`,
      ),
    )
    .orderBy(desc(paymentRefunds.createdAt))
    .limit(1);
  return row
    ? {
        providerRefundId: row.providerRefundId,
        amount: row.amount,
        currency: row.currency,
        refundedAt: row.createdAt,
      }
    : null;
}

export interface CancellationAlert {
  subject: string;
  body: string;
}

/** Pure: subject + plain-text body (internal ops mail, English). */
export function composeCancellationAlert(
  subscription: Subscription,
  revenue: RevenueLine[],
  now: Date,
  issuerRefund: IssuerAlertRefund | null = null,
): CancellationAlert {
  const { t } = scopedTranslation.scopedT(defaultLocale);
  const label = (value: SubscriptionTranslationKey | null): string =>
    value ? t(value) : "-";
  const ended =
    subscription.status === SubscriptionStatus.CANCELED ||
    (!subscription.cancelAtPeriodEnd && !subscription.cancelAt);
  const accessEnds = ended
    ? (subscription.endedAt ?? now)
    : (subscription.cancelAt ?? subscription.currentPeriodEnd);
  const tenureDays = Math.max(
    0,
    Math.round((now.getTime() - subscription.createdAt.getTime()) / DAY_MS),
  );
  const plan = `${label(subscription.planId)} ${label(subscription.billingInterval).toLowerCase()}`;
  const provider = label(subscription.provider);
  const disputed = isDisputeTrigger(subscription.cancellationTrigger);
  const refundText = issuerRefund
    ? `${issuerRefund.amount} ${issuerRefund.currency}, ${issuerRefund.providerRefundId}`
    : null;
  // The issuer's dispute is the cause; a reason the customer picked earlier
  // (cancel at period end, then a dispute) comes second.
  const why = disputed
    ? `${label(subscription.cancellationTrigger)}${refundText ? ` (${refundText})` : ""}`
    : subscription.cancellationReason
      ? label(subscription.cancellationReason)
      : subscription.cancellationTrigger
        ? label(subscription.cancellationTrigger)
        : "no reason given";
  const subject = `[unbottled churn] ${plan} (${provider}) ${ended ? "canceled" : "cancels at period end"}: ${why}`;
  const revenueText = revenue.length
    ? revenue.map((line) => `${line.amount} ${line.currency}`).join(" + ")
    : "0";
  const body = [
    `A subscription was ${ended ? "canceled" : "set to cancel at period end"}.`,
    ...(disputed
      ? [
          "",
          "NOT A NORMAL CHURN: the card issuer flagged or disputed the payment, the money went back and the plan ended. Do not send a feedback or win-back mail. If an earlier churn alert for this subscription said no reason given, this one replaces it.",
        ]
      : []),
    "",
    `Plan:          ${plan}`,
    `Provider:      ${provider} (${subscription.providerSubscriptionId ?? "-"})`,
    `Status:        ${label(subscription.status)}${ended ? "" : " until access ends"}`,
    `Access ends:   ${accessEnds ? accessEnds.toISOString() : "-"}`,
    `Subscribed:    ${subscription.createdAt.toISOString()} (${String(tenureDays)} days)`,
    `Revenue to date (gross, all payments): ${revenueText}`,
    "",
    `Trigger:       ${label(subscription.cancellationTrigger)}`,
    `Reason:        ${label(subscription.cancellationReason)}`,
    `Feedback:      ${subscription.cancellationFeedback ?? "-"}`,
    `Comment:       ${subscription.cancellationComment ?? "-"}`,
    `Reported via:  ${label(subscription.cancellationSource)}`,
    ...(issuerRefund
      ? [
          `Refund:        ${issuerRefund.amount} ${issuerRefund.currency} (${issuerRefund.providerRefundId}) on ${issuerRefund.refundedAt.toISOString()}, card issuer dispute alert`,
        ]
      : []),
    "",
    `User id:         ${subscription.userId}`,
    `Subscription id: ${subscription.id}`,
  ].join("\n");
  return { subject, body };
}

/**
 * The customer's own cancellation mail, sent with the kept alert claim so it
 * goes out once per cancellation (providers whose own mails are off).
 */
async function sendCustomerCancellationNotice(
  subscription: Subscription,
  logger: EndpointLogger,
  now: Date,
): Promise<void> {
  const { CustomerNoticeRepository } =
    await import("../payment/customer-notice/repository");
  await CustomerNoticeRepository.sendCancellation(subscription, logger, now);
}

/**
 * Claim + send. On total send failure the claim is released, so the next
 * webhook for this subscription retries.
 * @returns true when the alert went out now
 */
export async function sendCancellationAlertOnce(
  subscriptionId: string,
  logger: EndpointLogger,
  now: Date = new Date(),
): Promise<boolean> {
  try {
    const [firstClaim] = await db
      .update(subscriptions)
      .set({ cancellationAlertedAt: now })
      .where(
        and(
          eq(subscriptions.id, subscriptionId),
          isNotNull(subscriptions.userId),
          isNull(subscriptions.cancellationAlertedAt),
        ),
      )
      .returning();
    if (!firstClaim?.userId) {
      return false;
    }
    // An issuer-alert refund already on file names the cause, even when the
    // provider's cancel webhook carried no reason.
    const issuerRefund = await latestIssuerAlertRefund(
      firstClaim.userId,
      firstClaim.createdAt,
    );
    let claimed = firstClaim;
    if (issuerRefund && !isDisputeTrigger(firstClaim.cancellationTrigger)) {
      const [marked] = await db
        .update(subscriptions)
        .set({ cancellationTrigger: CancellationTrigger.ISSUER_ALERT_REFUND })
        .where(eq(subscriptions.id, subscriptionId))
        .returning();
      claimed = marked ?? firstClaim;
    }
    const alert = composeCancellationAlert(
      claimed,
      await revenueToDate(firstClaim.userId),
      now,
      issuerRefund,
    );
    if (!cancellationAlertConfig.mailEnabled()) {
      logger.info("Cancellation alert (mail only on production)", {
        subscriptionId,
        subject: alert.subject,
      });
      await sendCustomerCancellationNotice(claimed, logger, now);
      return true;
    }

    const { EmailSendingRepository } =
      await import("@/messenger/providers/email/smtp-client/email-sending/repository");
    const { CampaignType } = await import("@/messenger/accounts/enum");
    const { CancellationAlertMail } = await import("./cancellation-alert-mail");
    let sent = false;
    for (const to of CANCELLATION_ALERT_RECIPIENTS) {
      const result = await EmailSendingRepository.sendEmail(
        {
          jsx: CancellationAlertMail(alert),
          subject: alert.subject,
          text: alert.body,
          toEmail: to,
          toName: to,
          locale: defaultLocale,
          campaignType: CampaignType.SYSTEM,
          skipRateLimitCheck: true,
        },
        logger,
        defaultLocale,
      );
      if (result.success) {
        sent = true;
      } else {
        logger.error("Cancellation alert mail failed", {
          to,
          subscriptionId,
          error: result.message,
        });
      }
    }
    if (!sent) {
      await db
        .update(subscriptions)
        .set({ cancellationAlertedAt: null })
        .where(eq(subscriptions.id, subscriptionId));
      return false;
    }
    logger.info("Cancellation alert sent", {
      subscriptionId,
      userId: claimed.userId,
      provider: claimed.provider,
      reason: claimed.cancellationReason,
      trigger: claimed.cancellationTrigger,
    });
    await sendCustomerCancellationNotice(claimed, logger, now);
    return true;
  } catch (error) {
    logger.error("Cancellation alert failed", {
      error: parseError(error),
      subscriptionId,
    });
    return false;
  }
}
