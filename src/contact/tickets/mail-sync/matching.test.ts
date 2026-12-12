import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, expect, it, mock } from "bun:test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { rootlessToolExecutionContext } from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import * as databaseModule from "next-vibe/database";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { createEndpointLogger } from "next-vibe/logger/server";
import { Platform } from "next-vibe/platforms/platforms";

import { parseMailHeaderInfo } from "@/messenger/system-mailbox/imap-ops";

import { contacts } from "../../db";
import { ContactStatus, ContactSubject } from "../../enum";
import { formatTicketRef, formatTicketSubjectTag } from "../constants";
import { contactTicketMessages } from "../db";
import { TicketAuthorType, TicketCategory } from "../enum";
import type { TicketAnswerCall } from "../feedback-credits";
import { scopedTranslation } from "../i18n";

const pg = new PGlite();
const db = drizzle(pg);
const database = { ...databaseModule };
mock.module("next-vibe/database", () => ({ ...database, db, isPglite: true }));
let SupportTicketMailSyncRepository: typeof import("./repository").SupportTicketMailSyncRepository;

const customer = "customer@example.com";
const otherCustomer = "other@example.com";
const support = "support@example.com";
const internal = "ops@example.com";
const now = new Date("2026-12-12T12:00:00Z");
const mailDate = new Date("2026-12-11T12:00:00Z");
const logger = createEndpointLogger(false, defaultLocale);
const { t } = scopedTranslation.scopedT(defaultLocale);
const call: TicketAnswerCall = {
  user: {
    isPublic: false,
    id: crypto.randomUUID(),
    leadId: crypto.randomUUID(),
    roles: [UserPermissionRole.ADMIN],
  },
  platform: Platform.CLI,
  request: undefined,
  toolExecutionContext: rootlessToolExecutionContext(),
};

beforeAll(async () => {
  ({ SupportTicketMailSyncRepository } = await import("./repository"));
  await pg.exec(`
    CREATE TABLE users (id uuid PRIMARY KEY, email text);
    CREATE TABLE contact (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ticket_number serial UNIQUE,
      name text, email text, company text, subject text, message text, priority text,
      status text, category text, user_id uuid, lead_id uuid, assigned_to_user_id uuid,
      locale text, page text, created_at timestamp, updated_at timestamp,
      last_activity_at timestamp
    );
    CREATE TABLE contact_ticket_messages (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contact_id uuid REFERENCES contact(id) ON DELETE CASCADE,
      author_type text, author_user_id uuid, author_name text, body text,
      email_delivered boolean, source_message_id text UNIQUE, source_mailbox text,
      created_at timestamp DEFAULT now()
    );
  `);
});
beforeEach(() =>
  pg.exec("TRUNCATE contact_ticket_messages, contact, users RESTART IDENTITY"),
);
afterAll(() => pg.close());

async function ticket(
  title: string,
  address = customer,
  minutesBeforeMail = 60,
) {
  const createdAt = new Date(mailDate.getTime() - minutesBeforeMail * 60_000);
  const [row] = await db
    .insert(contacts)
    .values({
      name: "Customer fixture",
      email: address,
      message: title,
      subject: ContactSubject.HELP_SUPPORT,
      category: TicketCategory.QUESTION,
      status: ContactStatus.NEW,
      createdAt,
      updatedAt: createdAt,
      lastActivityAt: createdAt,
    })
    .returning();
  return row;
}

interface MailFixture {
  id: string;
  subject: string;
  to?: string;
  from?: string;
  cc?: string;
  refs?: readonly string[];
}

function messageId(id: string): string {
  return `<${id}@example.com>`;
}

function rawMail(mail: MailFixture): Buffer {
  return Buffer.from(
    [
      `From: ${mail.from ?? support}`,
      `To: ${mail.to ?? customer}`,
      ...(mail.cc ? [`Cc: ${mail.cc}`] : []),
      `Subject: ${mail.subject}`,
      `Message-ID: ${messageId(mail.id)}`,
      ...(mail.refs
        ? [`References: ${mail.refs.map(messageId).join(" ")}`]
        : []),
      `Date: ${mailDate.toUTCString()}`,
      "Content-Type: text/plain; charset=utf-8",
      "",
      `Reply body for ${mail.id}.`,
    ].join("\r\n"),
  );
}

async function linkThread(contactId: string, id: string): Promise<void> {
  await db.insert(contactTicketMessages).values({
    contactId,
    authorType: TicketAuthorType.SUPPORT,
    sourceMessageId: messageId(id),
    body: "Prior reply.",
  });
}

async function sync(
  sent: MailFixture[],
  inbox: MailFixture[] = [],
  reviewedMatches?: string,
) {
  const imap = {
    host: "imap.example.com",
    port: 993,
    secure: true,
    username: support,
    password: "fixture",
  };
  const downloaded: string[] = [];
  SupportTicketMailSyncRepository.deps = {
    loadMailboxes: async () => [
      { address: support, imap },
      { address: internal, imap: { ...imap, username: internal } },
    ],
    now: () => now,
    visit: async (config, options, pick, visit) => {
      const mails =
        config.username === support
          ? options.folder === "sent"
            ? sent
            : inbox
          : [];
      const raws = mails.map(rawMail);
      const addresses = new Set(options.addresses);
      const headers = (
        await Promise.all(
          raws.map((raw, index) =>
            parseMailHeaderInfo(index + 1, raw, mailDate),
          ),
        )
      ).filter((header) =>
        (options.match === "recipient"
          ? header.recipientAddresses
          : header.fromAddresses
        ).some((address) => addresses.has(address)),
      );
      const selected = new Set(await pick(headers));
      for (const header of headers) {
        const raw = raws[header.uid - 1];
        if (selected.has(header.uid) && raw) {
          downloaded.push(header.messageId);
          await visit(header, raw);
        }
      }
      return { folder: options.folder, listed: headers.length };
    },
  };
  const result = await SupportTicketMailSyncRepository.run(
    { dryRun: false, days: 2, reviewedMatches },
    call,
    logger,
    t,
  );
  expect(result.success).toBe(true);
  return { data: result.success ? result.data : undefined, downloaded };
}

async function filedOn(id: string) {
  const [row] = await db
    .select({ contactId: contactTicketMessages.contactId })
    .from(contactTicketMessages)
    .where(eq(contactTicketMessages.sourceMessageId, messageId(id)));
  return row?.contactId;
}

it("files only reviewed message and ticket pairs in a backfill", async () => {
  const issue = await ticket("Payment question");
  const ref = formatTicketRef(issue.ticketNumber);
  const reviewedMatches = [
    `${ref} ${messageId("reviewed")}`,
    `T-${issue.ticketNumber + 1} ${messageId("changed-match")}`,
  ].join("\n");

  const result = await sync([
    { id: "reviewed", subject: "Re: Payment question" },
    { id: "changed-match", subject: "Re: Payment question" },
    { id: "unreviewed", subject: "Unrelated product update" },
  ], [], reviewedMatches);

  expect(result.data).toMatchObject({ listed: 3, repliesFiled: 1 });
  expect(result.downloaded).toEqual([messageId("reviewed")]);
  expect(await filedOn("reviewed")).toBe(issue.id);
  expect(await filedOn("changed-match")).toBeUndefined();
  expect(await filedOn("unreviewed")).toBeUndefined();
});

it("matches an older open ticket by normalized title when the mail thread is unknown", async () => {
  const issue = await ticket("\n  Missing   invoice download\nMore detail.");
  const newer = await ticket("Cannot sign in", customer, 30);
  const sent = [
    {
      id: "subject-match",
      subject: "Re: AW: Missing invoice DOWNLOAD",
      to: customer.toUpperCase(),
      cc: internal,
      refs: ["untracked-thread"],
    },
  ];
  expect((await sync(sent)).data?.ticketRefs).toEqual([
    formatTicketRef(issue.ticketNumber),
  ]);
  expect(await filedOn("subject-match")).toBe(issue.id);
  const [changed] = await db
    .select()
    .from(contacts)
    .where(eq(contacts.id, issue.id));
  const [unchanged] = await db
    .select()
    .from(contacts)
    .where(eq(contacts.id, newer.id));
  expect(changed?.status).toBe(ContactStatus.WAITING_FOR_USER);
  expect(unchanged?.status).toBe(ContactStatus.NEW);
  expect((await sync(sent)).downloaded).toEqual([]);
});

it("leaves unrecognized or duplicate titles off when the customer has several eligible tickets", async () => {
  await ticket("Invoice missing");
  await ticket("Invoice missing", customer, 30);
  const result = await sync([
    { id: "duplicate-title", subject: "Re: Invoice missing" },
    { id: "unknown-subject", subject: "Another issue", refs: ["unknown"] },
  ]);
  expect(result.data).toMatchObject({ listed: 2, repliesFiled: 0 });
  expect(result.downloaded).toEqual([]);
});

it("keeps multi-customer and unknown-recipient mail off even with explicit matching evidence", async () => {
  const issue = await ticket("Invoice missing");
  await ticket("Password help", otherCustomer);
  await linkThread(issue.id, "known-thread");
  const tag = formatTicketSubjectTag(issue.ticketNumber);
  const result = await sync([
    {
      id: "two-customers",
      to: `${customer}, ${otherCustomer}`,
      subject: "Invoice missing",
    },
    {
      id: "unknown-cc",
      cc: "outsider@example.com",
      subject: `Re: ${tag} Invoice missing`,
    },
    {
      id: "thread-mixed",
      cc: otherCustomer,
      subject: "Invoice missing",
      refs: ["known-thread"],
    },
  ]);
  expect(result.data).toMatchObject({ listed: 3, repliesFiled: 0 });
  expect(result.downloaded).toEqual([]);
});

it("uses consistent references and tags and skips conflicting or foreign evidence", async () => {
  const invoice = await ticket("Invoice missing");
  const login = await ticket("Cannot sign in", customer, 30);
  const foreign = await ticket("Other customer issue", otherCustomer);
  await linkThread(invoice.id, "invoice-thread");
  await linkThread(login.id, "login-thread");
  await linkThread(foreign.id, "foreign-thread");
  const tag = formatTicketSubjectTag(invoice.ticketNumber);
  const secondTag = formatTicketSubjectTag(login.ticketNumber);
  const { data, downloaded } = await sync([
    {
      id: "consistent-tag",
      subject: `Re: ${tag} Old subject`,
      refs: ["invoice-thread"],
    },
    {
      id: "consistent-thread",
      subject: "Invoice missing",
      refs: ["login-thread"],
    },
    { id: "multiple-tags", subject: `Re: ${tag} ${secondTag}` },
    {
      id: "conflicting-tag",
      subject: `Re: ${tag} Invoice missing`,
      refs: ["login-thread"],
    },
    {
      id: "mixed-thread",
      subject: "Invoice missing",
      refs: ["invoice-thread", "login-thread"],
    },
    {
      id: "wrong-customer",
      subject: "Invoice missing",
      refs: ["foreign-thread"],
    },
  ]);
  expect(data?.repliesFiled).toBe(2);
  expect(downloaded).toEqual([
    messageId("consistent-tag"),
    messageId("consistent-thread"),
  ]);
  expect(await filedOn("consistent-tag")).toBe(invoice.id);
  expect(await filedOn("consistent-thread")).toBe(login.id);
});

it("keeps the single-ticket fallback for requester and account addresses and only files linked inbound mail", async () => {
  const issue = await ticket("Question from the support form");
  const userId = crypto.randomUUID();
  await pg.query("INSERT INTO users (id, email) VALUES ($1, $2)", [
    userId,
    "account@example.com",
  ]);
  await db.update(contacts).set({ userId }).where(eq(contacts.id, issue.id));
  const { data, downloaded } = await sync(
    [
      {
        id: "only-ticket",
        subject: "A reply",
        to: customer,
        cc: "account@example.com",
        refs: ["unknown"],
      },
    ],
    [
      {
        id: "new-topic",
        subject: "Question from the support form",
        from: customer,
        to: support,
      },
      {
        id: "inbound-reply",
        subject: "A reply",
        from: customer,
        to: support,
        refs: ["only-ticket"],
      },
    ],
  );
  expect(data).toMatchObject({ repliesFiled: 1, answersFiled: 1 });
  expect(downloaded).toEqual([
    messageId("only-ticket"),
    messageId("inbound-reply"),
  ]);
  expect(await filedOn("only-ticket")).toBe(issue.id);
  expect(await filedOn("inbound-reply")).toBe(issue.id);
});

it("keeps the existing sent-date and closed-ticket grace rules when deciding whether fallback is unique", async () => {
  const resolved = await ticket("A resolved issue", customer, 20 * 24 * 60);
  await db
    .update(contacts)
    .set({ status: ContactStatus.RESOLVED })
    .where(eq(contacts.id, resolved.id));
  const open = await ticket("The one eligible issue");
  await ticket("A ticket opened after the mail", customer, -30);
  const { data } = await sync([
    { id: "eligible-at-send-time", subject: "Reply from support" },
  ]);
  expect(data?.ticketRefs).toEqual([formatTicketRef(open.ticketNumber)]);
  expect(await filedOn("eligible-at-send-time")).toBe(open.id);
});
