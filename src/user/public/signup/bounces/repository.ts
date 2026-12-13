import "server-only";

import {
  and,
  desc,
  eq,
  exists,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { coreEnv } from "next-vibe/core/env";
import {
  type CountryLanguage,
  LanguagesArr,
} from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import { Environment } from "next-vibe/env/env-util";
import type { EndpointLogger } from "next-vibe/logger/types";

import { ticketMailSyncEnv } from "@/contact/tickets/mail-sync/env";
import { resolveSupportMailbox } from "@/contact/tickets/mail-sync/mailboxes";
import { configScopedTranslation } from "@/env/i18n";
import { messengerAccounts } from "@/messenger/accounts/db";
import {
  CampaignType,
  MessageChannel,
  MessengerAccountStatus,
  MessengerProvider,
} from "@/messenger/accounts/enum";
import { messengerEnv } from "@/messenger/env";
import { emails } from "@/messenger/messages/db";
import { MessageStatus } from "@/messenger/messages/enum";
import { imapClientEnv } from "@/messenger/providers/email/imap-client/env";
import type { SystemMailboxConfig } from "@/messenger/system-mailbox/config";
import { systemMailboxEnv } from "@/messenger/system-mailbox/env";
import {
  describeImapFailure,
  visitDeliveryReports,
} from "@/messenger/system-mailbox/imap-ops";

import { accountEmailChallenges } from "../../verify-email/db";
import { scopedTranslation as verifyTranslation } from "../../verify-email/i18n";
import { SignupBounceReason } from "../bounce-reason";
import { pendingSignups, signupEvents } from "../db";
import { SignupEventType } from "../event-type";
import { bounceDedupeKey, recordExpiredSignups } from "../events";
import { scopedTranslation, type SignupT } from "../i18n";
import type { SignupBounceSyncResponse } from "./definition";
import type { DeliveryReport } from "./delivery-report";
import { DeliveryReportParser } from "./delivery-report-parser";
import { signupMailboxConfigs } from "./mailbox";
import { alertOnDeliveryBlock, deliveryPolicy } from "./provider-block";

const MINUTE = 60_000;
const LOOKBACK = 7 * 24 * 60 * MINUTE;

export const isSignupBounceProductionInstance =
  coreEnv.NODE_ENV === Environment.PRODUCTION && !coreEnv.IS_PREVIEW_MODE;

// Once per process: the task runs every minute.
const warnedHostSources = new Set<string>();

interface DeliveryMailbox {
  address: string;
  configs: SystemMailboxConfig["imap"][];
}

async function loadMailboxes(
  logger: EndpointLogger,
): Promise<DeliveryMailbox[]> {
  // Signup uses the SMTP sender selected for CampaignType.SYSTEM. The
  // ops mailbox row (isSystem) is a separate sender with separate credentials.
  const [account] = await db
    .select()
    .from(messengerAccounts)
    .where(
      and(
        eq(messengerAccounts.channel, MessageChannel.EMAIL),
        eq(messengerAccounts.provider, MessengerProvider.SMTP),
        eq(messengerAccounts.status, MessengerAccountStatus.ACTIVE),
        eq(messengerAccounts.isSystem, false),
        sql`${messengerAccounts.campaignTypes} @> ${JSON.stringify([CampaignType.SYSTEM])}`,
        isNotNull(messengerAccounts.smtpFromEmail),
      ),
    )
    .orderBy(desc(messengerAccounts.priority))
    .limit(1);

  const address = (
    account?.smtpFromEmail ?? messengerEnv.EMAIL_FROM_EMAIL
  )?.toLowerCase();
  const opsAddress = systemMailboxEnv.THEA_MAIL_ADDRESS?.toLowerCase();
  const support = resolveSupportMailbox(
    ticketMailSyncEnv,
    systemMailboxEnv.THEA_MAIL_HOST,
  );
  const envMatches =
    address !== undefined &&
    (!messengerEnv.EMAIL_FROM_EMAIL ||
      address === messengerEnv.EMAIL_FROM_EMAIL.toLowerCase());
  const legacyMatches = imapClientEnv.IMAP_SEED_EMAIL
    ? address === imapClientEnv.IMAP_SEED_EMAIL.toLowerCase()
    : envMatches;

  const mailboxes = new Map<
    string,
    Parameters<typeof signupMailboxConfigs>[0][number][]
  >();
  const add = (
    mailboxAddress: string | undefined,
    ...candidates: Parameters<typeof signupMailboxConfigs>[0]
  ): void => {
    if (mailboxAddress) {
      mailboxes.set(mailboxAddress, [
        ...(mailboxes.get(mailboxAddress) ?? []),
        ...candidates,
      ]);
    }
  };
  if (support) {
    add(support.address, { source: "support mailbox", ...support.imap });
  }
  add(
    address,
    {
      source: "messenger_accounts.imap_host",
      host: account?.imapHost,
      username: account?.imapUsername,
      password: account?.imapPassword,
      port: account?.imapPort,
      secure: account?.imapSecure,
    },
    {
      source: "IMAP_HOST",
      host: envMatches ? messengerEnv.IMAP_HOST : undefined,
      username: messengerEnv.IMAP_USER,
      password: messengerEnv.IMAP_PASS,
      port: messengerEnv.IMAP_PORT,
      secure: messengerEnv.IMAP_SECURE,
    },
    {
      source: "IMAP_SEED_HOST",
      host: legacyMatches ? imapClientEnv.IMAP_SEED_HOST : undefined,
      username: imapClientEnv.IMAP_SEED_USERNAME,
      password: imapClientEnv.IMAP_SEED_PASSWORD,
      port: imapClientEnv.IMAP_SEED_PORT,
      secure: imapClientEnv.IMAP_SEED_SECURE,
    },
    {
      source: "messenger_accounts.smtp_host",
      host: account?.smtpHost,
      username: account?.smtpUsername,
      password: account?.smtpPassword,
    },
    {
      source: "EMAIL_HOST",
      host: envMatches ? messengerEnv.EMAIL_HOST : undefined,
      username: messengerEnv.EMAIL_USER,
      password: messengerEnv.EMAIL_PASS,
    },
  );
  add(opsAddress, {
    source: "THEA_MAIL_HOST",
    host: systemMailboxEnv.THEA_MAIL_HOST,
    username: systemMailboxEnv.THEA_MAIL_ADDRESS,
    password: systemMailboxEnv.THEA_MAIL_PASSWORD,
  });
  return [...mailboxes].map(([mailboxAddress, candidates]) => ({
    address: mailboxAddress,
    configs: signupMailboxConfigs(candidates, (source) => {
      if (!warnedHostSources.has(source)) {
        warnedHostSources.add(source);
        logger.warn("Delivery report sync skipped an invalid IMAP hostname", {
          source,
        });
      }
    }),
  }));
}

const BOUNCED_ROW = {
  id: pendingSignups.id,
  leadId: pendingSignups.leadId,
  sentAt: pendingSignups.sentAt,
};

/** One BOUNCED funnel event per dispatch (a refined reason never re-counts). */
async function recordBounces(
  rows: ReadonlyArray<{ id: string; leadId: string; sentAt: Date }>,
  receivedAt: Date,
): Promise<void> {
  if (rows.length === 0) {
    return;
  }
  await db
    .insert(signupEvents)
    .values(
      rows.map((row) => ({
        leadId: row.leadId,
        pendingId: row.id,
        type: SignupEventType.BOUNCED,
        occurredAt: receivedAt,
        dedupeKey: bounceDedupeKey(row.id, row.sentAt),
      })),
    )
    .onConflictDoNothing();
}

/**
 * Whether a returned subject is a signup challenge in this locale. The
 * current subject carries the six-digit code; the plain "confirm" subject is
 * what every challenge used before 2026-11-27 (DSNs can arrive days later).
 */
function isSignupChallengeSubject(
  subject: string,
  locale: CountryLanguage,
): boolean {
  const { t } = scopedTranslation.scopedT(locale);
  if (t("confirmation.link") === subject) {
    return true;
  }
  const marker = "\u0000";
  const [prefix, suffix] = t("confirmation.subject", {
    code: marker,
    appName: configScopedTranslation.scopedT(locale).t("appName"),
  }).split(marker);
  if (prefix === undefined || suffix === undefined) {
    return false;
  }
  return (
    subject.length === prefix.length + 6 + suffix.length &&
    subject.startsWith(prefix) &&
    subject.endsWith(suffix) &&
    /^\d{6}$/.test(subject.slice(prefix.length, prefix.length + 6))
  );
}

export async function recordSignupDeliveryReport(
  report: DeliveryReport,
  receivedAt: Date,
  mailboxAddress: string,
): Promise<number> {
  let marked = 0;
  const { messageId, sentAt, sender, subject } = report;
  const accountSubjects = LanguagesArr.map((language) =>
    verifyTranslation.scopedT(`${language}-GLOBAL`).t("title"),
  );
  for (const { recipient, reason, temporary } of report.failures) {
    const soft = temporary || reason === SignupBounceReason.MAILBOX_FULL;
    const deliveryStatus = soft ? { deliveryFailed: true } : { bounced: true };
    const accountAddress = eq(
      sql`lower(${accountEmailChallenges.email})`,
      recipient,
    );
    const recipientAndTime = and(
      eq(pendingSignups.email, recipient),
      lte(pendingSignups.sentAt, new Date(receivedAt.getTime() + 999)),
    );
    const needsReason = or(
      isNull(pendingSignups.bounceReason),
      reason === SignupBounceReason.OTHER
        ? undefined
        : eq(pendingSignups.bounceReason, SignupBounceReason.OTHER),
    );
    if (messageId) {
      const ids = [messageId, messageId.slice(1, -1)];
      // A permanent DSN can arrive after a resend has replaced the current ID.
      const previousDispatch = soft
        ? undefined
        : exists(
            db
              .select({ id: emails.id })
              .from(emails)
              .where(
                and(
                  inArray(emails.messageId, ids),
                  eq(sql`lower(${emails.recipientEmail})`, recipient),
                  inArray(emails.subject, accountSubjects),
                ),
              ),
          );
      const bounced = await db
        .update(accountEmailChallenges)
        .set(deliveryStatus)
        .where(
          and(
            accountAddress,
            eq(accountEmailChallenges.bounced, false),
            soft ? eq(accountEmailChallenges.deliveryFailed, false) : undefined,
            or(
              inArray(accountEmailChallenges.messageId, ids),
              previousDispatch,
            ),
          ),
        )
        .returning({ id: accountEmailChallenges.userId });
      marked += bounced.length;
      const matched = await db
        .update(pendingSignups)
        .set({ bounced: true, bounceReason: reason })
        .where(
          and(
            recipientAndTime,
            inArray(pendingSignups.messageId, [
              messageId,
              messageId.slice(1, -1),
            ]),
            needsReason,
          ),
        )
        .returning(BOUNCED_ROW);
      await recordBounces(matched, receivedAt);
      marked += matched.length;
      continue;
    }
    if (
      !sentAt ||
      sentAt > receivedAt ||
      sender !== mailboxAddress ||
      !subject
    ) {
      continue;
    }
    if (accountSubjects.some((translated) => translated === subject)) {
      const bounced = await db
        .update(accountEmailChallenges)
        .set(deliveryStatus)
        .where(
          and(
            accountAddress,
            eq(accountEmailChallenges.bounced, false),
            soft ? eq(accountEmailChallenges.deliveryFailed, false) : undefined,
            isNotNull(accountEmailChallenges.messageId),
            gte(
              accountEmailChallenges.sentAt,
              new Date(sentAt.getTime() - 45_000),
            ),
            lte(
              accountEmailChallenges.sentAt,
              new Date(sentAt.getTime() + 999),
            ),
          ),
        )
        .returning({ id: accountEmailChallenges.userId });
      marked += bounced.length;
    }
    // A returned original Date can identify a dispatch when the DSN omitted
    // its ID. Keep the window shorter than the per-address resend cooldown.
    const matches = await db
      .select({
        id: pendingSignups.id,
        tokenHash: pendingSignups.tokenHash,
        locale: pendingSignups.locale,
      })
      .from(pendingSignups)
      .where(
        and(
          recipientAndTime,
          isNotNull(pendingSignups.messageId),
          gte(pendingSignups.sentAt, new Date(sentAt.getTime() - 45_000)),
          lte(pendingSignups.sentAt, new Date(sentAt.getTime() + 999)),
        ),
      )
      .limit(2);
    const [match] = matches;
    if (
      matches.length !== 1 ||
      !isSignupChallengeSubject(subject, match.locale)
    ) {
      continue;
    }
    const updated = await db
      .update(pendingSignups)
      .set({ bounced: true, bounceReason: reason })
      .where(
        and(
          eq(pendingSignups.id, match.id),
          eq(pendingSignups.tokenHash, match.tokenHash),
          needsReason,
        ),
      )
      .returning(BOUNCED_ROW);
    await recordBounces(updated, receivedAt);
    marked += updated.length;
  }
  return marked;
}

async function recordOutgoingDeliveryFailures(
  report: DeliveryReport,
  receivedAt: Date,
  mailboxAddress: string,
  alerts: { platform: string; ops: string | undefined } | null,
  locale: CountryLanguage,
  t: SignupT,
  logger: EndpointLogger,
): Promise<number> {
  let marked = 0;
  for (const failure of report.failures) {
    if (failure.temporary) {
      continue;
    }
    const { messageId, sentAt, subject, sender } = report;
    const match = and(
      eq(emails.channel, MessageChannel.EMAIL),
      eq(sql`lower(${emails.senderEmail})`, mailboxAddress),
      eq(sql`lower(${emails.recipientEmail})`, failure.recipient),
      lte(emails.sentAt, new Date(receivedAt.getTime() + 999)),
    );
    let identity;
    if (messageId) {
      identity = inArray(emails.messageId, [messageId, messageId.slice(1, -1)]);
    } else {
      if (!sentAt || !subject || sender !== mailboxAddress) {
        continue;
      }
      const candidates = await db
        .select({ id: emails.id })
        .from(emails)
        .where(
          and(
            match,
            eq(emails.subject, subject),
            gte(emails.sentAt, new Date(sentAt.getTime() - 45_000)),
            lte(emails.sentAt, new Date(sentAt.getTime() + 999)),
          ),
        )
        .limit(2);
      if (candidates.length !== 1) {
        continue;
      }
      identity = eq(emails.id, candidates[0].id);
    }

    const policy = deliveryPolicy(failure);
    const reason = policy
      ? `${policy.prefix}${policy.reason}`
      : (failure.reason.split(".").at(-1) ?? failure.reason);
    const updated = await db
      .update(emails)
      .set({
        status: MessageStatus.BOUNCED,
        bouncedAt: sql`coalesce(${emails.bouncedAt}, ${receivedAt.toISOString()}::timestamp)`,
        error: reason,
      })
      .where(and(match, identity))
      .returning({ id: emails.id });
    if (updated.length && policy && alerts) {
      await alertOnDeliveryBlock(policy, alerts, receivedAt, locale, t, logger);
    }
    marked += updated.length;
  }
  return marked;
}

export async function syncSignupBounces(
  logger: EndpointLogger,
  locale: CountryLanguage,
  t: SignupT,
): Promise<ResponseType<SignupBounceSyncResponse>> {
  if (!isSignupBounceProductionInstance) {
    return fail({
      message: t("bounceSync.productionOnly"),
      errorType: ErrorResponseTypes.FORBIDDEN,
    });
  }
  await recordExpiredSignups(logger);
  try {
    const mailboxes = await loadMailboxes(logger);
    const ops = systemMailboxEnv.THEA_MAIL_ADDRESS?.toLowerCase();
    const platform = mailboxes.find(
      (mailbox) => mailbox.address !== ops,
    )?.address;
    const alerts = platform ? { platform, ops } : null;
    const now = Date.now();
    const since = new Date(now - LOOKBACK);
    const outcomes = await Promise.all(
      mailboxes.map(async (mailbox) => {
        let marked = 0;
        const parser = new DeliveryReportParser();
        const connectionFailures: Array<
          ReturnType<typeof describeImapFailure> & {
            attempt: number;
            elapsedMs: number;
            budgetMs: number;
          }
        > = [];
        const scanned = await visitDeliveryReports(
          mailbox.configs,
          (config, error, timing) => {
            connectionFailures.push({
              ...describeImapFailure(config, error),
              ...timing,
            });
          },
          since,
          async ({ uid, raw, receivedAt }) => {
            const report = await parser.parse(raw).catch((error: Error) => {
              logger.error("Could not parse a delivery report", {
                uid,
                errorType: parseError(error).name,
              });
              return undefined;
            });
            if (report === undefined) {
              return null;
            }
            if (!report) {
              return { markSeen: false };
            }
            const challenges = await recordSignupDeliveryReport(
              report,
              receivedAt,
              mailbox.address,
            );
            const messages = await recordOutgoingDeliveryFailures(
              report,
              receivedAt,
              mailbox.address,
              alerts,
              locale,
              t,
              logger,
            );
            marked += challenges + messages;
            // SMTP can deliver a DSN before the originating write commits.
            if (
              !challenges &&
              !messages &&
              now - receivedAt.getTime() < 2 * MINUTE
            ) {
              return null;
            }
            return { markSeen: true };
          },
        ).catch((error: Error) => {
          logger.error(
            "Delivery report mailbox scan failed",
            parseError(error),
            {
              mailboxRole: mailbox.address === ops ? "ops" : "platform",
            },
          );
          return false;
        });
        await parser.close();
        if (!scanned) {
          logger.error("Delivery report sync could not scan a mailbox", {
            mailboxRole: mailbox.address === ops ? "ops" : "platform",
            configuredLogins: mailbox.configs.length,
            connectionFailures,
          });
        }
        return { scanned, marked };
      }),
    );
    if (!outcomes.length || outcomes.some((outcome) => !outcome.scanned)) {
      if (!outcomes.length) {
        logger.error("Delivery report sync has no mailbox configuration");
      }
      return fail({
        message: t("bounceSync.mailboxUnavailable"),
        errorType: ErrorResponseTypes.EMAIL_ERROR,
      });
    }
    const marked = outcomes.reduce((total, result) => total + result.marked, 0);
    if (marked) {
      logger.info("Recorded email delivery failures", { marked });
    }
    return success({ marked });
  } catch (error) {
    logger.error("Delivery report sync failed", parseError(error));
    return fail({
      message: t("bounceSync.mailboxUnavailable"),
      errorType: ErrorResponseTypes.EMAIL_ERROR,
    });
  }
}
