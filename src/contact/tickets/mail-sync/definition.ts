/**
 * Support ticket mail sync: support answers customers from a mail client
 * (the human support mailbox) and from Thea's mailbox, outside the ticket
 * tools. This reads the Sent folder and INBOX of both (read-only) and files
 * every mail between support and a ticket's customer on that ticket: matched
 * by the "[#T-n]" tag or the mail thread first, else by the customer's
 * address while the ticket is open. Runs every 5 minutes as a cron task on
 * the production instance; admins run it by hand with more days to backfill.
 */

import { createEndpoint } from "next-vibe/core/definition/create-i18n";
import {
  FieldDataType,
  LayoutType,
  Methods,
  WidgetType,
} from "next-vibe/core/definition/enums";
import {
  objectField,
  requestField,
  responseField,
} from "next-vibe/unified-ui/_shared/utils-i18n";
import { z } from "zod";

import {
  SUPPORT_TICKETS_MAIL_SYNC_ALIAS,
  TICKET_MAIL_SYNC_DEFAULT_DAYS,
  TICKET_MAIL_SYNC_MAX_DAYS,
} from "../constants";
import { ticketAdminRoles, ticketErrorTypes } from "../fields";
import { scopedTranslation } from "../i18n";

const { POST } = createEndpoint({
  scopedTranslation,
  method: Methods.POST,
  path: ["contact", "tickets", "mail-sync"],
  aliases: [SUPPORT_TICKETS_MAIL_SYNC_ALIAS],
  title: "mailSync.title",
  titleShort: "mailSync.titleShort",
  description: "mailSync.description",
  category: "devTools",
  subCategory: "tasksCron",
  icon: "mail",
  tags: ["tags.supportQueue"],
  allowedRoles: ticketAdminRoles,
  fields: objectField(scopedTranslation, {
    type: WidgetType.CONTAINER,
    title: "mailSync.title",
    description: "mailSync.description",
    layoutType: LayoutType.GRID,
    columns: 12,
    usage: { request: "data", response: true },
    children: {
      dryRun: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.BOOLEAN,
        label: "mailSync.dryRun.label",
        description: "mailSync.dryRun.description",
        columns: 6,
        schema: z.boolean().optional().default(false),
      }),
      days: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.NUMBER,
        label: "mailSync.days.label",
        description: "mailSync.days.description",
        columns: 6,
        schema: z
          .number()
          .int()
          .min(1)
          .max(TICKET_MAIL_SYNC_MAX_DAYS)
          .optional()
          .default(TICKET_MAIL_SYNC_DEFAULT_DAYS),
      }),
      reviewedMatches: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXTAREA,
        label: "mailSync.reviewedMatches",
        columns: 12,
        schema: z
          .string()
          .trim()
          .max(50000)
          .regex(
            /^T-[1-9]\d{0,8} <[^<>\s]+>(?:\r?\nT-[1-9]\d{0,8} <[^<>\s]+>)*$/u,
          )
          .optional(),
      }),
      mailboxes: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "mailSync.mailboxes",
        schema: z.number().int(),
      }),
      listed: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "mailSync.listed",
        schema: z.number().int(),
      }),
      repliesFiled: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "mailSync.repliesFiled",
        schema: z.number().int(),
      }),
      answersFiled: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "mailSync.answersFiled",
        schema: z.number().int(),
      }),
      alreadyOnTicket: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "mailSync.alreadyOnTicket",
        schema: z.number().int(),
      }),
      ticketRefs: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "mailSync.ticketRefs",
        schema: z.array(z.string()),
      }),
      feedbackCreditsGranted: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "mailSync.feedbackCreditsGranted",
        schema: z.number().int(),
      }),
      failedMailboxes: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "mailSync.failedMailboxes",
        schema: z.number().int(),
      }),
    },
  }),
  errorTypes: ticketErrorTypes,
  successTypes: {
    title: "mailSync.success.title",
    description: "mailSync.success.description",
  },
  examples: {
    requests: {
      default: { dryRun: false, days: TICKET_MAIL_SYNC_DEFAULT_DAYS },
      backfill: { dryRun: true, days: 400 },
    },
    responses: {
      default: {
        mailboxes: 2,
        listed: 14,
        repliesFiled: 2,
        answersFiled: 1,
        alreadyOnTicket: 3,
        feedbackCreditsGranted: 1,
        ticketRefs: ["T-10", "T-14"],
        failedMailboxes: 0,
      },
      backfill: {
        mailboxes: 2,
        listed: 120,
        repliesFiled: 31,
        answersFiled: 9,
        alreadyOnTicket: 38,
        feedbackCreditsGranted: 6,
        ticketRefs: ["T-10", "T-14", "T-29"],
        failedMailboxes: 0,
      },
    },
  },
});

export type SupportTicketsMailSyncRequestOutput =
  typeof POST.types.RequestOutput;
export type SupportTicketsMailSyncResponseOutput =
  typeof POST.types.ResponseOutput;

const definitions = { POST } as const;
export default definitions;
