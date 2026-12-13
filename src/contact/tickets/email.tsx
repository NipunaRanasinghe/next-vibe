/**
 * Ticket mails. Every subject carries "[#T-n]" so an answer can be filed on
 * its ticket, and every mail links to the ticket page (never to /tools).
 * - ticket-reply: support's answer, to the user, in the ticket's locale.
 * - ticket-user-message: a new message from the user, to support.
 */

import { Button } from "@react-email/button";
import { Section } from "@react-email/section";
import { Text } from "@react-email/text";
import { coreClientEnv } from "next-vibe/core/env-client";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { success } from "next-vibe/core/route/response.schema";
import type { ReactElement } from "react";
import { z } from "zod";

import { configScopedTranslation } from "@/env/i18n";
import { EmailTemplate } from "@/messenger/providers/email/smtp-client/components/template.email";
import type { TrackingContext } from "@/messenger/providers/email/smtp-client/components/tracking_context.email";
import type { EmailTemplateDefinition } from "@/messenger/registry/template";

import { CONTACT_NOTIFICATION_RECIPIENTS } from "../constants";
import { contactClientRepository } from "../repository-client";
import {
  formatTicketRef,
  formatTicketSubjectTag,
  ticketPagePath,
} from "./constants";
import type { ticketAdminRoles, ticketOwnerRoles } from "./fields";
import { scopedTranslation, type SupportTicketsT } from "./i18n";

/** What both ticket mails need about the ticket and the new message. */
export interface TicketMailInput {
  ticketNumber: number;
  title: string;
  /** Requester's name as given on the contact form. */
  name: string;
  /** Requester's address; the reply mail is skipped without one. */
  email: string | null;
  /** The new message. */
  body: string;
  /** Locale the ticket page link opens in. */
  linkLocale: CountryLanguage;
  /** Requester's lead, for tracking the reply mail. */
  leadId: string | null;
  /**
   * Mails to the requester only: the ticket access token, so the link opens
   * the ticket in any browser (src/contact/tickets/access-token.ts).
   */
  accessToken?: string;
}

/**
 * Absolute ticket page URL in the given locale; with an access token the
 * link opens the ticket without the requester's session.
 */
export function ticketPageUrl(
  ticketNumber: number,
  locale: CountryLanguage,
  accessToken?: string,
): string {
  const url = `${coreClientEnv.NEXT_PUBLIC_APP_URL}/${locale}${ticketPagePath(ticketNumber)}`;
  return accessToken ? `${url}?token=${encodeURIComponent(accessToken)}` : url;
}

const ticketMailPropsSchema = z.object({
  name: z.string(),
  ticketRef: z.string(),
  title: z.string(),
  body: z.string(),
  ticketUrl: z.string(),
});
type TicketMailProps = z.infer<typeof ticketMailPropsSchema>;

function toProps(input: TicketMailInput): TicketMailProps {
  return {
    name: input.name,
    ticketRef: formatTicketRef(input.ticketNumber),
    title: input.title,
    body: input.body,
    ticketUrl: ticketPageUrl(
      input.ticketNumber,
      input.linkLocale,
      input.accessToken,
    ),
  };
}

function MessageBlock({ body }: { body: string }): ReactElement {
  return (
    <Section
      style={{
        backgroundColor: "#f9fafb",
        padding: "16px",
        borderRadius: "8px",
        margin: "16px 0",
      }}
    >
      <Text
        style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", margin: 0 }}
      >
        {body}
      </Text>
    </Section>
  );
}

function TicketButton({
  href,
  label,
}: {
  href: string;
  label: string;
}): ReactElement {
  return (
    <Button
      href={href}
      style={{
        backgroundColor: "#4f46e5",
        color: "#ffffff",
        padding: "10px 20px",
        borderRadius: "6px",
        fontWeight: 600,
      }}
    >
      {label}
    </Button>
  );
}

function TicketReplyEmail({
  props,
  t,
  locale,
  recipientEmail,
  tracking,
}: {
  props: TicketMailProps;
  t: SupportTicketsT;
  locale: CountryLanguage;
  recipientEmail: string;
  tracking: TrackingContext;
}): ReactElement {
  return (
    <EmailTemplate
      locale={locale}
      title={t("email.reply.title", { ticketRef: props.ticketRef })}
      previewText={t("email.reply.previewText", { title: props.title })}
      recipientEmail={recipientEmail}
      tracking={tracking}
      showFeedback={false}
    >
      <Text>{t("email.reply.greeting", { name: props.name })}</Text>
      <Text>
        {t("email.reply.intro", {
          ticketRef: props.ticketRef,
          title: props.title,
        })}
      </Text>
      <MessageBlock body={props.body} />
      <TicketButton href={props.ticketUrl} label={t("email.reply.cta")} />
      <Text style={{ color: "#6b7280", fontSize: "13px" }}>
        {t("email.reply.answerHint")}
      </Text>
    </EmailTemplate>
  );
}

function TicketUserMessageEmail({
  props,
  t,
  locale,
  recipientEmail,
  tracking,
}: {
  props: TicketMailProps;
  t: SupportTicketsT;
  locale: CountryLanguage;
  recipientEmail: string;
  tracking: TrackingContext;
}): ReactElement {
  return (
    <EmailTemplate
      locale={locale}
      title={t("email.userMessage.title", { ticketRef: props.ticketRef })}
      previewText={t("email.userMessage.previewText", { name: props.name })}
      recipientEmail={recipientEmail}
      tracking={tracking}
      showFeedback={false}
    >
      <Text>
        {t("email.userMessage.intro", {
          name: props.name,
          ticketRef: props.ticketRef,
          title: props.title,
        })}
      </Text>
      <MessageBlock body={props.body} />
      <TicketButton href={props.ticketUrl} label={t("email.userMessage.cta")} />
    </EmailTemplate>
  );
}

const exampleProps: TicketMailProps = {
  name: "Flow",
  ticketRef: "T-42",
  title: "Image generation stops halfway in long chats",
  body: "Fixed in today's release. Does it work for you now?",
  ticketUrl: "https://example.com/en-US/user/support/T-42",
};

export const ticketReplyEmailTemplate: EmailTemplateDefinition<
  TicketMailProps,
  typeof scopedTranslation,
  TicketMailInput,
  undefined,
  undefined,
  typeof ticketAdminRoles
> = {
  scopedTranslation,
  meta: {
    id: "support-ticket-reply",
    version: "1.0.0",
    name: "emailTemplates.reply.name",
    description: "emailTemplates.reply.description",
    category: "emailTemplates.category",
    path: "/contact/tickets/email.tsx",
    defaultSubject: "email.reply.subject",
    previewFields: {
      name: { type: "text", label: "fields.requesterName", required: true },
      ticketRef: { type: "text", label: "fields.ticketRef", required: true },
      title: { type: "text", label: "fields.title", required: true },
      body: { type: "textarea", label: "fields.body", required: true, rows: 5 },
      ticketUrl: { type: "text", label: "fields.ticketUrl", required: true },
    },
  },
  schema: ticketMailPropsSchema,
  component: TicketReplyEmail,
  exampleProps,
  render: (params) => {
    const { requestData, locale, user, tracking } = params;
    const t: typeof params.t = (key, values) => params.t(key, values);
    const { email } = requestData;
    if (!email) {
      return success({
        skip: true as const,
        reason: "ticket has no reply address",
      });
    }
    const props = toProps(requestData);
    return success({
      toEmail: email,
      toName: requestData.name,
      subject: t("email.reply.subject", {
        tag: formatTicketSubjectTag(requestData.ticketNumber),
        title: requestData.title,
      }),
      replyToEmail: contactClientRepository.getSupportEmail(locale),
      leadId: requestData.leadId ?? user.leadId,
      jsx: TicketReplyEmail({
        props,
        t,
        locale,
        recipientEmail: email,
        tracking,
      }),
    });
  },
};

export const ticketUserMessageEmailTemplate: EmailTemplateDefinition<
  TicketMailProps,
  typeof scopedTranslation,
  TicketMailInput,
  undefined,
  undefined,
  typeof ticketOwnerRoles
> = {
  scopedTranslation,
  meta: {
    id: "support-ticket-user-message",
    version: "1.0.0",
    name: "emailTemplates.userMessage.name",
    description: "emailTemplates.userMessage.description",
    category: "emailTemplates.category",
    path: "/contact/tickets/email.tsx",
    defaultSubject: "email.userMessage.subject",
    previewFields: {
      name: { type: "text", label: "fields.requesterName", required: true },
      ticketRef: { type: "text", label: "fields.ticketRef", required: true },
      title: { type: "text", label: "fields.title", required: true },
      body: { type: "textarea", label: "fields.body", required: true, rows: 5 },
      ticketUrl: { type: "text", label: "fields.ticketUrl", required: true },
    },
  },
  schema: ticketMailPropsSchema,
  component: TicketUserMessageEmail,
  exampleProps,
  render: (params) => {
    const { requestData, locale, user, tracking } = params;
    const t: typeof params.t = (key, values) => params.t(key, values);
    const toEmail = CONTACT_NOTIFICATION_RECIPIENTS[0];
    const { t: configT } = configScopedTranslation.scopedT(locale);
    return success({
      toEmail,
      toName: configT("appName"),
      subject: t("email.userMessage.subject", {
        tag: formatTicketSubjectTag(requestData.ticketNumber),
        name: requestData.name,
        title: requestData.title,
      }),
      replyToEmail: requestData.email ?? undefined,
      leadId: user.leadId,
      jsx: TicketUserMessageEmail({
        props: toProps(requestData),
        t,
        locale,
        recipientEmail: toEmail,
        tracking,
      }),
    });
  },
};
