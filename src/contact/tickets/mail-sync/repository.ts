/**
 * Support ticket mail sync: files mails between support and a ticket's
 * customer that were written outside the ticket tools (see definition.ts).
 *
 * For every support mailbox it reads, read-only:
 * - Sent: mails to a ticket's customer. The ticket is the one the "[#T-n]"
 *   subject tag names, else the one the mail thread (In-Reply-To /
 *   References) already belongs to, else an exact subject match or the sole
 *   eligible ticket of the addressed customer. Every external recipient
 *   must belong to that customer.
 * - INBOX: mails from a ticket's customer that carry the tag or answer a
 *   mail of the ticket's thread.
 * Every mail is filed once (Message-ID). A Sent copy of a reply written in
 * the app only links that reply to its Message-ID.
 */

import "server-only";

import { and, eq, gte, inArray, isNotNull, or } from "drizzle-orm";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import { users } from "next-vibe/identity/user/db";
import type { EndpointLogger } from "next-vibe/logger/types";

import { scopedTranslation as mailboxScopedTranslation } from "@/messenger/system-mailbox/i18n";
import {
  describeInboxFailure,
  type MailHeaderInfo,
  visitMailSince,
} from "@/messenger/system-mailbox/imap-ops";
import { SystemMailboxRepository } from "@/messenger/system-mailbox/repository";

import { type Contact, contacts } from "../../db";
import {
  formatTicketRef,
  parseTicketSubjectTag,
  TICKET_MAIL_SYNC_GRACE_DAYS,
  TICKET_MAIL_SYNC_NOTIFY_HOURS,
} from "../constants";
import { contactTicketMessages } from "../db";
import {
  grantTicketFeedbackCredits,
  type TicketAnswerCall,
} from "../feedback-credits";
import type { SupportTicketsT } from "../i18n";
import { parseCustomerMail } from "../mail-intake/parse";
import { OPEN_TICKET_STATUSES, SupportTicketRepository } from "../repository";
import type {
  SupportTicketsMailSyncRequestOutput,
  SupportTicketsMailSyncResponseOutput,
} from "./definition";
import { ticketMailSyncEnv } from "./env";
import {
  resolveSupportMailbox,
  type SupportMailbox,
  supportMailboxes,
} from "./mailboxes";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Clock skew between mail servers and the database. */
const CLOCK_SKEW_MS = 5 * 60 * 1000;
/** Same cap as the title rendered from the opening ticket message. */
const TICKET_TITLE_MAX_CHARS = 120;

export interface MailSyncDeps {
  loadMailboxes: (logger: EndpointLogger) => Promise<SupportMailbox[]>;
  visit: typeof visitMailSince;
  now: () => Date;
}

export const defaultMailSyncDeps: MailSyncDeps = {
  loadMailboxes: async (logger) => {
    const { t } = mailboxScopedTranslation.scopedT("en-GLOBAL");
    const system = await SystemMailboxRepository.getConfig(logger, t);
    const systemConfig = system.success ? system.data : null;
    return supportMailboxes(
      systemConfig,
      resolveSupportMailbox(ticketMailSyncEnv, systemConfig?.imap.host),
    );
  },
  visit: visitMailSince,
  now: () => new Date(),
};

/** Tickets the sync can file on, with every address of their customer. */
class TicketIndex {
  private readonly byNumber = new Map<number, Contact>();
  private readonly byId = new Map<string, Contact>();
  private readonly addresses = new Map<string, Set<string>>();
  private readonly byAddress = new Map<string, Contact[]>();

  add(contact: Contact, accountEmail: string | null): void {
    if (this.byId.has(contact.id)) {
      return;
    }
    this.byNumber.set(contact.ticketNumber, contact);
    this.byId.set(contact.id, contact);
    const own = new Set(
      [contact.email, accountEmail]
        .map((address) => address?.trim().toLowerCase() ?? "")
        .filter((address) => address !== ""),
    );
    this.addresses.set(contact.id, own);
    for (const address of own) {
      const list = this.byAddress.get(address) ?? [];
      list.push(contact);
      this.byAddress.set(address, list);
    }
  }

  allAddresses(): string[] {
    return [...this.byAddress.keys()];
  }

  number(ticketNumber: number): Contact | undefined {
    return this.byNumber.get(ticketNumber);
  }

  id(contactId: string): Contact | undefined {
    return this.byId.get(contactId);
  }

  belongsTo(contact: Contact, address: string): boolean {
    return this.addresses.get(contact.id)?.has(address) ?? false;
  }

  /** Tickets of the address that were open or within the grace period. */
  openAt(address: string, sentAt: Date): Contact[] {
    const time = sentAt.getTime();
    return (this.byAddress.get(address) ?? []).filter((contact) => {
      if (contact.createdAt.getTime() - CLOCK_SKEW_MS > time) {
        return false;
      }
      if (OPEN_TICKET_STATUSES.includes(contact.status)) {
        return true;
      }
      const lastChange = Math.max(
        contact.updatedAt.getTime(),
        contact.lastActivityAt.getTime(),
      );
      return time <= lastChange + TICKET_MAIL_SYNC_GRACE_DAYS * DAY_MS;
    });
  }
}

function ticketSubjectNumbers(subject: string): number[] {
  const numbers = new Set<number>();
  for (const part of subject.split(/(?=\[#)/u)) {
    const number = parseTicketSubjectTag(part);
    if (number !== undefined) {
      numbers.add(number);
    }
  }
  return [...numbers];
}

function comparableSubject(subject: string): string {
  return subject
    .normalize("NFC")
    .replaceAll(/\s+/gu, " ")
    .trim()
    .replace(/^(?:(?:re|aw|sv|odp)\s*:\s*)+/iu, "")
    .toLowerCase();
}

function matchesTicketTitle(contact: Contact, subject: string): boolean {
  const openingLine = contact.message.split("\n").find((line) => line.trim());
  if (!openingLine || subject === "") {
    return false;
  }
  const title = openingLine.replaceAll(/\s+/gu, " ").trim();
  return (
    comparableSubject(title) === subject ||
    (title.length > TICKET_TITLE_MAX_CHARS &&
      comparableSubject(
        `${title.slice(0, TICKET_TITLE_MAX_CHARS - 1).trimEnd()}…`,
      ) === subject)
  );
}

async function loadTicketIndex(since: Date): Promise<TicketIndex> {
  const changedAfter = new Date(
    since.getTime() - TICKET_MAIL_SYNC_GRACE_DAYS * DAY_MS,
  );
  const rows = await db
    .select({ contact: contacts, accountEmail: users.email })
    .from(contacts)
    .leftJoin(users, eq(users.id, contacts.userId))
    .where(
      or(
        inArray(contacts.status, [...OPEN_TICKET_STATUSES]),
        gte(contacts.updatedAt, changedAfter),
        gte(contacts.lastActivityAt, changedAfter),
      ),
    );
  const index = new TicketIndex();
  for (const row of rows) {
    index.add(row.contact, row.accountEmail);
  }
  return index;
}

/** Adds tickets the mails name by tag or thread that the index lacks. */
async function extendTicketIndex(
  index: TicketIndex,
  headers: readonly MailHeaderInfo[],
): Promise<Map<string, string>> {
  const references = [...new Set(headers.flatMap((h) => h.references))];
  const threads = new Map<string, string>();
  if (references.length > 0) {
    const rows = await db
      .select({
        messageId: contactTicketMessages.sourceMessageId,
        contactId: contactTicketMessages.contactId,
      })
      .from(contactTicketMessages)
      .where(
        and(
          isNotNull(contactTicketMessages.sourceMessageId),
          inArray(contactTicketMessages.sourceMessageId, references),
        ),
      );
    for (const row of rows) {
      if (row.messageId) {
        threads.set(row.messageId, row.contactId);
      }
    }
  }
  const missingNumbers = [
    ...new Set(
      headers
        .flatMap((h) => ticketSubjectNumbers(h.subject))
        .filter((n) => !index.number(n)),
    ),
  ];
  const missingIds = [...new Set(threads.values())].filter(
    (id) => !index.id(id),
  );
  if (missingNumbers.length > 0 || missingIds.length > 0) {
    const rows = await db
      .select({ contact: contacts, accountEmail: users.email })
      .from(contacts)
      .leftJoin(users, eq(users.id, contacts.userId))
      .where(
        or(
          missingNumbers.length > 0
            ? inArray(contacts.ticketNumber, missingNumbers)
            : undefined,
          missingIds.length > 0 ? inArray(contacts.id, missingIds) : undefined,
        ),
      );
    for (const row of rows) {
      index.add(row.contact, row.accountEmail);
    }
  }
  return threads;
}

/**
 * The ticket a mail belongs to, or undefined. `customer` is the address
 * that must be the ticket's customer: the recipient of a sent mail, the
 * sender of a received one.
 */
function ticketFor(
  header: MailHeaderInfo,
  folder: "sent" | "inbox",
  index: TicketIndex,
  threads: ReadonlyMap<string, string>,
  ownAddresses: ReadonlySet<string>,
): Contact | undefined {
  const customers =
    folder === "sent"
      ? header.recipientAddresses.filter((a) => !ownAddresses.has(a))
      : header.fromAddresses.length === 1
        ? header.fromAddresses.filter((a) => !ownAddresses.has(a))
        : [];
  const [customer] = customers;
  if (!customer) {
    return undefined;
  }
  const isCustomer = (contact: Contact): boolean =>
    customers.every((address) => index.belongsTo(contact, address));

  const taggedNumbers = ticketSubjectNumbers(header.subject);
  const [taggedNumber] = taggedNumbers;
  const referencedIds = new Set<string>();
  for (const reference of header.references) {
    const contactId = threads.get(reference);
    if (contactId) {
      referencedIds.add(contactId);
    }
  }
  if (taggedNumbers.length > 1 || referencedIds.size > 1) {
    return undefined;
  }
  const [referencedId] = referencedIds;
  if (taggedNumber !== undefined) {
    const contact = index.number(taggedNumber);
    return contact &&
      isCustomer(contact) &&
      (referencedId === undefined || referencedId === contact.id)
      ? contact
      : undefined;
  }
  if (referencedId !== undefined) {
    const contact = index.id(referencedId);
    return contact && isCustomer(contact) ? contact : undefined;
  }
  if (folder === "inbox") {
    // A new mail from a customer is a new conversation, not an answer.
    return undefined;
  }
  const candidates = index.openAt(customer, header.date).filter(isCustomer);
  if (candidates.length === 1) {
    return candidates[0];
  }
  const subject = comparableSubject(header.subject);
  const matches = candidates.filter((contact) =>
    matchesTicketTitle(contact, subject),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

export class SupportTicketMailSyncRepository {
  /** Replaceable in tests (no real IMAP). */
  static deps: MailSyncDeps = defaultMailSyncDeps;

  static async run(
    data: SupportTicketsMailSyncRequestOutput,
    call: TicketAnswerCall,
    logger: EndpointLogger,
    t: SupportTicketsT,
  ): Promise<ResponseType<SupportTicketsMailSyncResponseOutput>> {
    const deps = SupportTicketMailSyncRepository.deps;
    const mailboxes = await deps.loadMailboxes(logger);
    if (mailboxes.length === 0) {
      return fail({
        message: t("mailSync.errors.notConfigured"),
        errorType: ErrorResponseTypes.NOT_FOUND,
      });
    }
    const now = deps.now();
    const since = new Date(now.getTime() - data.days * DAY_MS);
    const reviewedMatches = data.reviewedMatches
      ? new Set(data.reviewedMatches.split(/\r?\n/u))
      : null;
    const ownAddresses = new Set(mailboxes.map((m) => m.address));
    const counts = {
      listed: 0,
      repliesFiled: 0,
      answersFiled: 0,
      alreadyOnTicket: 0,
      feedbackCreditsGranted: 0,
      failedMailboxes: 0,
    };
    const ticketRefs = new Set<string>();
    // Set inside the IMAP callbacks; an object so the check after a scan sees it.
    const run: { failure: Error | null } = { failure: null };

    let index: TicketIndex;
    try {
      index = await loadTicketIndex(since);
    } catch (error) {
      return SupportTicketMailSyncRepository.dbFailure(
        t,
        logger,
        parseError(error),
      );
    }
    // Mail between our own mailboxes (reports, forwards) is never a ticket's.
    const addresses = index
      .allAddresses()
      .filter((address) => !ownAddresses.has(address));
    if (addresses.length === 0) {
      return success({
        mailboxes: mailboxes.length,
        ...counts,
        ticketRefs: [],
      });
    }

    for (const mailbox of mailboxes) {
      for (const folder of ["sent", "inbox"] as const) {
        const picked = new Map<number, Contact>();
        const pickMails = async (
          headers: MailHeaderInfo[],
        ): Promise<number[]> => {
          const threads = await extendTicketIndex(index, headers);
          const ids = headers.map((h) => h.messageId).filter((id) => id !== "");
          const filed = new Set<string>();
          if (ids.length > 0) {
            const rows = await db
              .select({ id: contactTicketMessages.sourceMessageId })
              .from(contactTicketMessages)
              .where(inArray(contactTicketMessages.sourceMessageId, ids));
            for (const row of rows) {
              if (row.id) {
                filed.add(row.id);
              }
            }
          }
          for (const header of headers) {
            if (header.messageId === "" || filed.has(header.messageId)) {
              continue;
            }
            const contact = ticketFor(
              header,
              folder,
              index,
              threads,
              ownAddresses,
            );
            if (
              contact &&
              (!reviewedMatches ||
                reviewedMatches.has(
                  `${formatTicketRef(contact.ticketNumber)} ${header.messageId}`,
                ))
            ) {
              picked.set(header.uid, contact);
            }
          }
          return [...picked.keys()];
        };
        const pick = (headers: MailHeaderInfo[]): Promise<number[]> =>
          pickMails(headers).catch((error) => {
            run.failure = parseError(error);
            return [];
          });
        const fileMail = async (
          header: MailHeaderInfo,
          raw: Buffer,
        ): Promise<void> => {
          const contact = picked.get(header.uid);
          if (!contact) {
            return;
          }
          const mail = await parseCustomerMail(raw).catch((error: Error) => {
            logger.warn("Support ticket mail sync: unreadable mail skipped", {
              error: error.message,
            });
            return null;
          });
          if (!mail || mail.automated || mail.body === "") {
            return;
          }
          const outcome = await SupportTicketRepository.fileSyncedMail(
            contact,
            {
              direction: folder === "sent" ? "outbound" : "inbound",
              messageId: header.messageId,
              body: mail.body,
              sentAt: header.date,
              authorName: header.fromName ?? header.fromAddresses[0] ?? null,
              mailbox: mailbox.address,
            },
            {
              dryRun: data.dryRun,
              recent:
                now.getTime() - header.date.getTime() <=
                TICKET_MAIL_SYNC_NOTIFY_HOURS * 60 * 60 * 1000,
            },
            call.user,
            logger,
            t,
          );
          if (outcome === "alreadyOnTicket") {
            counts.alreadyOnTicket++;
          } else if (outcome !== "duplicate") {
            ticketRefs.add(formatTicketRef(contact.ticketNumber));
            if (folder === "sent") {
              counts.repliesFiled++;
            } else {
              counts.answersFiled++;
            }
          }
          if (
            folder === "sent" &&
            (outcome === "filed" || outcome === "alreadyOnTicket") &&
            !data.dryRun
          ) {
            // A bug, feature or feedback ticket earns its credits once,
            // whatever channel support answered on (idempotent per ticket;
            // grants given by hand count).
            const granted = await grantTicketFeedbackCredits(
              contact,
              call,
              logger,
              "mailClient",
            );
            if (granted !== null) {
              counts.feedbackCreditsGranted++;
            }
          }
        };
        const visit = async (
          header: MailHeaderInfo,
          raw: Buffer,
        ): Promise<void> => {
          if (run.failure) {
            return;
          }
          await fileMail(header, raw).catch((error) => {
            // The database failed: the rest waits for the next run.
            run.failure = parseError(error);
          });
        };
        try {
          const scan = await deps.visit(
            mailbox.imap,
            {
              folder,
              since,
              match: folder === "sent" ? "recipient" : "sender",
              addresses,
            },
            pick,
            visit,
          );
          counts.listed += scan.listed;
        } catch (error) {
          counts.failedMailboxes++;
          logger.error("Support ticket mail sync: mailbox failed", {
            ...describeInboxFailure(mailbox.imap, parseError(error)),
            folder,
          });
          break;
        }
        if (run.failure) {
          return SupportTicketMailSyncRepository.dbFailure(
            t,
            logger,
            run.failure,
          );
        }
      }
    }
    if (counts.failedMailboxes === mailboxes.length) {
      return fail({
        message: t("mailSync.errors.mailbox"),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }
    const filed =
      counts.repliesFiled + counts.answersFiled + counts.alreadyOnTicket;
    if (filed > 0) {
      logger.info("Support ticket mail sync", {
        ...counts,
        dryRun: data.dryRun,
        days: data.days,
      });
    }
    return success({
      mailboxes: mailboxes.length,
      ...counts,
      ticketRefs: [...ticketRefs],
    });
  }

  private static dbFailure(
    t: SupportTicketsT,
    logger: EndpointLogger,
    failure: Error,
  ): ResponseType<never> {
    logger.error("Support ticket mail sync: filing failed", failure);
    return fail({
      message: t("errors.database", { error: failure.message }),
      errorType: ErrorResponseTypes.DATABASE_ERROR,
    });
  }
}
