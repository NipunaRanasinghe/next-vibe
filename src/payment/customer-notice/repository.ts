/**
 * Billing notices we send ourselves (system sender hi@), for providers whose
 * own customer mails are switched off (Whop: account preferences
 * cancellation / failed payment / renewal reminder / review request off).
 * Server-only.
 *
 * - receipt / refund: when the provider payment's invoice or credit note is
 *   issued (accounting capture, webhook or retry task), with a link to the
 *   issued. Claimed once per document in its metadata
 *   (`customerNoticeSentAt`), released when the send fails. Documents for
 *   payments older than NOTICE_MAX_AGE_MS (backfills, late retries) are not
 *   mailed.
 * - paymentFailed: first failed renewal charge of a plan (grace end date).
 * - cancelScheduled / planEnded: once per cancellation, from the churn alert
 *   claim; not for disputed payments (the dispute notice covers those).
 *
 * Never throws; failures are logged.
 */

import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { coreClientEnv as envClient } from "next-vibe/core/env-client";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { toIntlLocale } from "next-vibe/core/i18n/core/language-utils";
import { formatDate } from "next-vibe/core/i18n/core/localization-utils";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import { users } from "next-vibe/identity/user/db";
import type { EndpointLogger } from "next-vibe/logger/types";
import { formatMoney } from "next-vibe/unified-ui/_shared/format-money";
import { z } from "zod";

import { configScopedTranslation } from "@/env/i18n";
import type { Subscription } from "@/subscription/db";
import {
  DISPUTE_CANCELLATION_TRIGGERS,
  SubscriptionStatus,
} from "@/subscription/enum";
import { scopedTranslation as subscriptionScopedTranslation } from "@/subscription/i18n";

import { createTrackingContext } from "../../messenger/providers/email/smtp-client/components/tracking_context.email";
import { EmailSendingRepository } from "../../messenger/providers/email/smtp-client/email-sending/repository";
import {
  accountingDocumentId,
  ProviderDocumentIssuer,
} from "../accounting/sale-document";
import { paymentInvoiceLines, paymentInvoices } from "../db";
import { PaymentProvider, type PaymentProviderValue } from "../enum";
import { buildInvoiceViewUrl } from "../invoice/token";
import {
  canClaimProviderDocumentNotice,
  suppressProtectiveMembershipNotice,
} from "../risk/protective-refund/notice-guard";
import {
  customerNoticeEmailTemplate,
  CustomerNoticeKind,
  type CustomerNoticeKindValue,
  type CustomerNoticeProps,
  customerNoticeSubject,
} from "./email";

/** Providers whose customers get our billing notices (name on the statement). */
const NOTICE_PROVIDERS: Partial<Record<typeof PaymentProviderValue, string>> = {
  [PaymentProvider.WHOP]: "Whop",
};

/** Receipts and refunds older than this are never mailed (backfills). */
export const NOTICE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const SENT_KEY = "customerNoticeSentAt";

const issuedLive = z.object({
  issuedBy: z.literal(ProviderDocumentIssuer.LIVE),
});

export function sendsCustomerNotices(
  provider: typeof PaymentProviderValue,
): boolean {
  return NOTICE_PROVIDERS[provider] !== undefined;
}

interface NoticeContent {
  kind: CustomerNoticeKindValue;
  itemName: string;
  amount: string;
  date: string;
  documentUrl: string;
}

export class CustomerNoticeRepository {
  /** Notice kind for a plan whose cancellation was just claimed. */
  static cancellationKind(
    subscription: Pick<
      Subscription,
      "status" | "cancelAtPeriodEnd" | "cancelAt" | "currentPeriodEnd"
    >,
    now: Date,
  ): {
    kind:
      | typeof CustomerNoticeKind.CANCEL_SCHEDULED
      | typeof CustomerNoticeKind.PLAN_ENDED;
    date: Date;
  } {
    const accessEnd = subscription.cancelAt ?? subscription.currentPeriodEnd;
    if (
      subscription.status !== SubscriptionStatus.CANCELED &&
      subscription.cancelAtPeriodEnd &&
      accessEnd &&
      accessEnd.getTime() > now.getTime()
    ) {
      return { kind: CustomerNoticeKind.CANCEL_SCHEDULED, date: accessEnd };
    }
    return { kind: CustomerNoticeKind.PLAN_ENDED, date: now };
  }

  /**
   * Receipt (invoice) or refund (credit note) for the document issued from
   * an accounting evidence row. Idempotent per issued.
   */
  static async sendDocumentNotice(
    evidenceId: string,
    provider: typeof PaymentProviderValue,
    logger: EndpointLogger,
    now: Date = new Date(),
  ): Promise<boolean> {
    const processorName = NOTICE_PROVIDERS[provider];
    if (processorName === undefined) {
      return false;
    }
    try {
      const [issued] = await db
        .select({
          id: paymentInvoices.id,
          userId: paymentInvoices.userId,
          amount: paymentInvoices.amount,
          currency: paymentInvoices.currency,
          paidAt: paymentInvoices.paidAt,
          metadata: paymentInvoices.metadata,
        })
        .from(paymentInvoices)
        .where(
          eq(
            paymentInvoices.providerInvoiceId,
            accountingDocumentId(evidenceId),
          ),
        )
        .limit(1);
      if (!issued?.userId || !issued.paidAt) {
        return false;
      }
      // Only documents the live payment/refund path issued: backfilled
      // ones (--redate-invoices) belong to payments Whop already mailed.
      if (!issuedLive.safeParse(issued.metadata).success) {
        logger.info("Billing notice skipped: document was not issued live", {
          invoiceId: issued.id,
        });
        return false;
      }
      if (now.getTime() - issued.paidAt.getTime() > NOTICE_MAX_AGE_MS) {
        logger.info("Billing notice skipped: payment is older than a week", {
          invoiceId: issued.id,
        });
        return false;
      }
      const [line] = await db
        .select({ description: paymentInvoiceLines.description })
        .from(paymentInvoiceLines)
        .where(eq(paymentInvoiceLines.invoiceId, issued.id))
        .limit(1);
      const [claimed] = await db
        .update(paymentInvoices)
        .set({
          metadata: sql`coalesce(${paymentInvoices.metadata}, '{}'::jsonb) || jsonb_build_object(${SENT_KEY}::text, ${now.toISOString()}::text)`,
        })
        .where(
          and(
            eq(paymentInvoices.id, issued.id),
            canClaimProviderDocumentNotice(evidenceId, provider),
            sql`not (coalesce(${paymentInvoices.metadata}, '{}'::jsonb) ? ${SENT_KEY}::text)`,
          ),
        )
        .returning({ id: paymentInvoices.id });
      if (!claimed) {
        return false;
      }
      const amount = Math.abs(Number(issued.amount));
      const paidAt = issued.paidAt;
      const sent = await CustomerNoticeRepository.send(
        issued.userId,
        processorName,
        (locale) => ({
          kind:
            Number(issued.amount) < 0
              ? CustomerNoticeKind.REFUND
              : CustomerNoticeKind.RECEIPT,
          itemName: line?.description ?? "",
          amount: formatMoney(amount, issued.currency, toIntlLocale(locale)),
          date: formatDate(paidAt, locale),
          documentUrl: buildInvoiceViewUrl(issued.id),
        }),
        logger,
        async () => {
          const [current] = await db
            .select({ id: paymentInvoices.id })
            .from(paymentInvoices)
            .where(
              and(
                eq(paymentInvoices.id, issued.id),
                canClaimProviderDocumentNotice(evidenceId, provider),
              ),
            )
            .limit(1);
          return current !== undefined;
        },
      );
      if (!sent) {
        await db
          .update(paymentInvoices)
          .set({
            metadata: sql`${paymentInvoices.metadata} - ${SENT_KEY}::text`,
          })
          .where(eq(paymentInvoices.id, issued.id));
      }
      return sent;
    } catch (error) {
      logger.error("Billing notice for a document could not be sent", {
        evidenceId,
        error: parseError(error),
      });
      return false;
    }
  }

  /** First failed renewal charge: plan stays active until the grace end. */
  static async sendPaymentFailed(
    subscription: Pick<Subscription, "userId" | "provider" | "planId">,
    graceEndsAt: Date,
    logger: EndpointLogger,
  ): Promise<boolean> {
    const processorName = NOTICE_PROVIDERS[subscription.provider];
    if (processorName === undefined || !subscription.userId) {
      return false;
    }
    return await CustomerNoticeRepository.send(
      subscription.userId,
      "",
      (locale) => ({
        kind: CustomerNoticeKind.PAYMENT_FAILED,
        itemName: subscriptionScopedTranslation
          .scopedT(locale)
          .t(subscription.planId),
        amount: "",
        date: formatDate(graceEndsAt, locale),
        documentUrl: "",
      }),
      logger,
    );
  }

  /**
   * Plan canceled (at period end or now). Called once per cancellation
   * claim; disputed payments get the dispute notice instead.
   */
  static async sendCancellation(
    subscription: Pick<
      Subscription,
      | "userId"
      | "provider"
      | "providerSubscriptionId"
      | "id"
      | "currentPeriodStart"
      | "planId"
      | "status"
      | "cancelAtPeriodEnd"
      | "cancelAt"
      | "currentPeriodEnd"
      | "cancellationTrigger"
    >,
    logger: EndpointLogger,
    now: Date = new Date(),
  ): Promise<boolean> {
    if (
      !subscription.userId ||
      NOTICE_PROVIDERS[subscription.provider] === undefined ||
      (subscription.cancellationTrigger !== null &&
        DISPUTE_CANCELLATION_TRIGGERS.includes(
          subscription.cancellationTrigger,
        ))
    ) {
      return false;
    }
    const membership = { ...subscription, userId: subscription.userId };
    if (await suppressProtectiveMembershipNotice(membership)) {
      return false;
    }
    const { kind, date } = CustomerNoticeRepository.cancellationKind(
      subscription,
      now,
    );
    return await CustomerNoticeRepository.send(
      subscription.userId,
      "",
      (locale) => ({
        kind,
        itemName: subscriptionScopedTranslation
          .scopedT(locale)
          .t(subscription.planId),
        amount: "",
        date: formatDate(date, locale),
        documentUrl: "",
      }),
      logger,
      async () => !(await suppressProtectiveMembershipNotice(membership)),
    );
  }

  /** Props for one notice in the recipient's locale. */
  static buildProps(
    content: NoticeContent,
    privateName: string,
    processorName: string,
    locale: CountryLanguage,
    appUrl: string,
  ): CustomerNoticeProps {
    return {
      ...content,
      privateName,
      processorName,
      accountUrl: `${appUrl}/${locale}/subscription`,
    };
  }

  private static async send(
    userId: string,
    processorName: string,
    content: (locale: CountryLanguage) => NoticeContent,
    logger: EndpointLogger,
    canSend?: () => Promise<boolean>,
  ): Promise<boolean> {
    try {
      const [user] = await db
        .select({
          email: users.email,
          privateName: users.privateName,
          locale: users.locale,
        })
        .from(users)
        .where(eq(users.id, userId));
      if (!user?.email) {
        return false;
      }
      const locale = user.locale;
      const props = CustomerNoticeRepository.buildProps(
        content(locale),
        user.privateName,
        processorName,
        locale,
        envClient.NEXT_PUBLIC_APP_URL,
      );
      const { t } =
        customerNoticeEmailTemplate.scopedTranslation.scopedT(locale);
      const appName = configScopedTranslation.scopedT(locale).t("appName");
      if (canSend && !(await canSend())) {
        return false;
      }
      const result = await EmailSendingRepository.sendEmail(
        {
          jsx: customerNoticeEmailTemplate.component({
            props,
            t,
            locale,
            recipientEmail: user.email,
            tracking: createTrackingContext(locale, undefined, userId),
          }),
          subject: customerNoticeSubject(props.kind, t, appName),
          toEmail: user.email,
          toName: user.privateName,
          locale,
        },
        logger,
        locale,
      );
      if (!result.success) {
        logger.error("Billing notice could not be sent", {
          userId,
          kind: props.kind,
          error: result.message,
        });
        return false;
      }
      logger.info("Billing notice sent", { userId, kind: props.kind });
      return true;
    } catch (error) {
      logger.error("Billing notice could not be sent", {
        userId,
        error: parseError(error),
      });
      return false;
    }
  }
}
