/**
 * Support ticket mail intake: files customers' mail answers from the support
 * mailbox on their tickets (see definition.ts). A mail is filed and marked
 * read only when its subject carries "[#T-n]", it is not an automatic reply,
 * its sender is that ticket's requester and it has new text. Every other
 * mail stays unread and untouched. Filing is idempotent per Message-ID, so a
 * mail that was filed but not marked read is only marked read next time.
 */

import "server-only";

import type { ResponseType } from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";

import type { SystemMailboxConfig } from "@/messenger/system-mailbox/config";
import { scopedTranslation as mailboxScopedTranslation } from "@/messenger/system-mailbox/i18n";
import {
  describeInboxFailure,
  visitUnseenMailBySubject,
} from "@/messenger/system-mailbox/imap-ops";
import { SystemMailboxRepository } from "@/messenger/system-mailbox/repository";

import { formatTicketRef, parseTicketSubjectTag } from "../constants";
import type { SupportTicketsT } from "../i18n";
import { SupportTicketRepository } from "../repository";
import type {
  SupportTicketsMailIntakeRequestOutput,
  SupportTicketsMailIntakeResponseOutput,
} from "./definition";
import { parseCustomerMail } from "./parse";

/** Subject fragment every ticket mail carries ("[#T-42]"). */
const SUBJECT_TAG_PREFIX = "[#T-";

export interface MailIntakeDeps {
  loadConfig: (logger: EndpointLogger) => Promise<SystemMailboxConfig | null>;
  visit: typeof visitUnseenMailBySubject;
}

export const defaultMailIntakeDeps: MailIntakeDeps = {
  loadConfig: async (logger) => {
    const { t } = mailboxScopedTranslation.scopedT("en-GLOBAL");
    const config = await SystemMailboxRepository.getConfig(logger, t);
    return config.success ? config.data : null;
  },
  visit: visitUnseenMailBySubject,
};

export class SupportTicketMailIntakeRepository {
  /** Replaceable in tests (no real IMAP). */
  static deps: MailIntakeDeps = defaultMailIntakeDeps;

  static async run(
    data: SupportTicketsMailIntakeRequestOutput,
    user: JwtPayloadType,
    logger: EndpointLogger,
    t: SupportTicketsT,
  ): Promise<ResponseType<SupportTicketsMailIntakeResponseOutput>> {
    const deps = SupportTicketMailIntakeRepository.deps;
    const config = await deps.loadConfig(logger);
    if (!config) {
      return fail({
        message: t("mailIntake.errors.notConfigured"),
        errorType: ErrorResponseTypes.NOT_FOUND,
      });
    }
    let filed = 0;
    let skipped = 0;
    const ticketRefs: string[] = [];
    // Set inside the visitor; an object so the check after the scan sees it.
    const run: { failure: Error | null } = { failure: null };

    type Visit = { markSeen: boolean; stop: boolean };
    const leave: Visit = { markSeen: false, stop: false };
    const visitMail = async (raw: Buffer): Promise<Visit> => {
      const mail = await parseCustomerMail(raw).catch((error: Error) => {
        logger.warn("Support ticket mail intake: unreadable mail left unread", {
          error: error.message,
        });
        return null;
      });
      const ticketNumber = mail
        ? parseTicketSubjectTag(mail.subject)
        : undefined;
      if (
        !mail ||
        ticketNumber === undefined ||
        mail.automated ||
        mail.fromAddress === null ||
        mail.body === ""
      ) {
        skipped++;
        return leave;
      }
      try {
        const outcome =
          await SupportTicketRepository.recordMailboxCustomerAnswer(
            {
              ticketNumber,
              fromAddress: mail.fromAddress,
              body: mail.body,
              messageId: mail.messageId,
              mailbox: config.address.toLowerCase(),
            },
            { dryRun: data.dryRun },
            user,
            logger,
            t,
          );
        switch (outcome) {
          case "filed":
          case "wouldFile":
            filed++;
            ticketRefs.push(formatTicketRef(ticketNumber));
            return { markSeen: outcome === "filed", stop: false };
          case "duplicate":
            // Filed by an earlier run that could not mark it read.
            return { markSeen: !data.dryRun, stop: false };
          case "unknownTicket":
          case "senderMismatch":
          default:
            skipped++;
            return leave;
        }
      } catch (error) {
        // The database failed: stop, the mail stays unread for the next run.
        run.failure = parseError(error);
        return { markSeen: false, stop: true };
      }
    };

    let scanned = 0;
    try {
      scanned = await deps.visit(
        config.imap,
        {
          subjectIncludes: SUBJECT_TAG_PREFIX,
          limit: data.limit,
          readOnly: data.dryRun,
        },
        visitMail,
      );
    } catch (error) {
      logger.error("Support ticket mail intake: mailbox failed", {
        ...describeInboxFailure(config.imap, parseError(error)),
        filed,
      });
      return fail({
        message: t("mailIntake.errors.mailbox"),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }
    if (run.failure) {
      logger.error("Support ticket mail intake: filing failed", run.failure, {
        filed,
      });
      return fail({
        message: t("errors.database", { error: run.failure.message }),
        errorType: ErrorResponseTypes.DATABASE_ERROR,
      });
    }
    if (filed > 0 || skipped > 0) {
      logger.info("Support ticket mail intake", {
        scanned,
        filed,
        skipped,
        dryRun: data.dryRun,
      });
    }
    return success({ scanned, filed, skipped, ticketRefs });
  }
}
