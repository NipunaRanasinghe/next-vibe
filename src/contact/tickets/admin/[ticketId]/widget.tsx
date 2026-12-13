/**
 * Support record of one ticket. In /tools it is an Odoo form view: status
 * bar, sheet with requester and triage fields, and the conversation as the
 * chatter (reply to the customer, log an internal note, or file a mail the
 * customer sent). Elsewhere (CLI, MCP, AI cards, ticket page) the same parts
 * stack in one column.
 */

"use client";

import { formatSimpleDate } from "next-vibe/core/i18n/core/localization-utils";
import { Badge } from "next-vibe/ui/components/badge";
import { Button } from "next-vibe/ui/components/button";
import { Checkbox } from "next-vibe/ui/components/checkbox";
import { Div } from "next-vibe/ui/components/div";
import { Label } from "next-vibe/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "next-vibe/ui/components/select";
import { Span } from "next-vibe/ui/components/span";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import { cn } from "next-vibe/unified-ui/_shared/cn";
import { isValidEnumValue } from "next-vibe/unified-ui/_shared/enum";
import {
  useWidgetEndpointMutations,
  useWidgetIsInteractive,
  useWidgetLocale,
  useWidgetLogger,
  useWidgetPlatform,
  useWidgetResponseOnly,
  useWidgetTranslation,
  useWidgetUser,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { apiClient } from "next-vibe/unified-ui/hooks/store";
import {
  RecordFieldGroup,
  RecordFieldGroups,
  RecordFormView,
  RecordSheet,
  RecordSheetTitle,
} from "next-vibe/unified-ui/templates/record/form-view";
import { useRecordPage } from "next-vibe/unified-ui/templates/record/page-context";
import { RecordStatusbar } from "next-vibe/unified-ui/templates/record/statusbar";
import { SelectFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/select-field/widget";
import { TextFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/text-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import { type JSX, useState } from "react";

import {
  type ContactPriority,
  ContactPriorityDB,
  ContactStatus,
  ContactStatusDB,
} from "../../../enum";
import {
  isCliPlatform,
  TicketComposer,
  TicketConversation,
  TicketStatusPill,
} from "../../[ticketId]/widget";
import {
  TicketAuthorType,
  TicketCategory,
  TicketCategoryDB,
  TicketReplyKind,
} from "../../enum";
import type { SupportTicketsT } from "../../i18n";
import type definitions from "./definition";
import replyDefinitions from "./reply/definition";

type TicketStatusValue = (typeof ContactStatus)[keyof typeof ContactStatus];
type PriorityValue = (typeof ContactPriority)[keyof typeof ContactPriority];
type CategoryValue = (typeof TicketCategory)[keyof typeof TicketCategory];
type ReplyKindValue = (typeof TicketReplyKind)[keyof typeof TicketReplyKind];

/** Select value for "nobody owns this ticket". */
const UNASSIGNED_VALUE = "unassigned";

const REPLY_KINDS: readonly ReplyKindValue[] = [
  TicketReplyKind.REPLY,
  TicketReplyKind.NOTE,
  TicketReplyKind.USER_EMAIL,
];

/** Plain select bound to an enum, labels from the ticket scope. */
function EnumSelect<TValue extends string>({
  value,
  options,
  placeholder,
  t,
  onChange,
  disabled,
}: {
  value: TValue | null;
  options: readonly TValue[];
  placeholder: string;
  t: (key: TValue) => string;
  onChange: (value: TValue) => void;
  disabled?: boolean;
}): JSX.Element {
  return (
    <Select
      value={value ?? undefined}
      disabled={disabled}
      onValueChange={(next) => {
        const match = options.find((option) => option === next);
        if (match) {
          onChange(match);
        }
      }}
    >
      <SelectTrigger className="h-8 w-full min-w-40 text-sm">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option} value={option}>
            {t(option)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function SupportTicketAdminWidget(): JSX.Element {
  const value = useWidgetValue<typeof definitions.GET>();
  const t = useWidgetTranslation<typeof definitions.GET>();
  const locale = useWidgetLocale();
  const user = useWidgetUser();
  const logger = useWidgetLogger();
  const platform = useWidgetPlatform();
  const interactive = useWidgetIsInteractive();
  const responseOnly = useWidgetResponseOnly();
  const recordPage = useRecordPage();
  const read = useWidgetEndpointMutations()?.read;
  const [replyKind, setReplyKind] = useState<ReplyKindValue>(
    TicketReplyKind.REPLY,
  );
  const [pendingStatus, setPendingStatus] = useState<string | undefined>();
  const [skipFeedbackCredits, setSkipFeedbackCredits] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);

  if (!value) {
    return (
      <WidgetShell>
        <Span className="text-sm text-muted-foreground">
          {t("widget.loading")}
        </Span>
      </WidgetShell>
    );
  }
  const { ticket, requester, messages, supportAgents } = value;
  const isCli = isCliPlatform(platform);
  const editable = interactive && !responseOnly && !isCli;

  const refreshQueue = async (): Promise<void> => {
    await read?.refetch();
    const { default: list } = await import("../list/definition");
    await apiClient.refetchEndpointVariants(list.GET, logger);
  };

  const update = async (patch: {
    status?: TicketStatusValue;
    priority?: PriorityValue;
    category?: CategoryValue;
    assignedToUserId?: string | null;
  }): Promise<void> => {
    setUpdateError(null);
    setPendingStatus(patch.status);
    const { default: adminDefinitions } = await import("./definition");
    const response = await apiClient.mutate(
      adminDefinitions.PATCH,
      logger,
      user,
      patch,
      { ticketId: ticket.id },
      locale,
    );
    setPendingStatus(undefined);
    if (!response.success) {
      setUpdateError(response.message);
      return;
    }
    await refreshQueue();
  };

  const sendMessage = async (body: string): Promise<string | null> => {
    const response = await apiClient.mutate(
      replyDefinitions.POST,
      logger,
      user,
      {
        body,
        kind: replyKind,
        skipFeedbackCredits:
          replyKind === TicketReplyKind.REPLY && skipFeedbackCredits,
      },
      { ticketId: ticket.id },
      locale,
    );
    if (!response.success) {
      return response.message;
    }
    await refreshQueue();
    return null;
  };

  /** Under a message: where its mail came from, or whether it was mailed. */
  const messageNote = (message: {
    authorType: (typeof TicketAuthorType)[keyof typeof TicketAuthorType];
    emailDelivered: boolean | null;
    sourceMailbox: string | null;
  }): JSX.Element | null => {
    if (message.sourceMailbox) {
      return (
        <Span className="text-xs text-muted-foreground">
          {message.authorType === TicketAuthorType.USER
            ? t("widget.receivedByMail", { mailbox: message.sourceMailbox })
            : t("widget.sentByMail", { mailbox: message.sourceMailbox })}
        </Span>
      );
    }
    if (message.emailDelivered === null) {
      return null;
    }
    return (
      <Span
        className={cn(
          "text-xs",
          message.emailDelivered ? "text-muted-foreground" : "text-destructive",
        )}
      >
        {message.emailDelivered
          ? t("widget.mailDelivered")
          : t("widget.mailFailed")}
      </Span>
    );
  };

  if (isCli) {
    return (
      <Div className="flex flex-col gap-2">
        <Span className="font-semibold">
          {`${ticket.ticketRef} · ${ticket.title}`}
        </Span>
        <Span>
          {`${t(ticket.status)} · ${t(ticket.category)}`}
          {ticket.priority ? ` · ${t(ticket.priority)}` : ""}
        </Span>
        <Span>
          {requester.name}
          {requester.email ? ` <${requester.email}>` : ""}
          {requester.isGuest ? ` · ${t("widget.guest")}` : ""}
          {requester.locale ? ` · ${requester.locale}` : ""}
        </Span>
        <Span>
          {`${t("fields.assignee")}: ${ticket.assignee?.name ?? t("widget.unassigned")}`}
        </Span>
        <TicketConversation
          messages={messages}
          t={t}
          audience="support"
          footer={messageNote}
        />
      </Div>
    );
  }

  const statusOptions = ContactStatusDB.map((status) => ({
    value: status,
    label: t(status),
  }));
  const requesterFields = [
    { id: "name", label: t("fields.requesterName"), value: requester.name },
    {
      id: "email",
      label: t("fields.requesterEmail"),
      value: requester.email ?? t("widget.noEmail"),
    },
    {
      id: "account",
      label: t("widget.account"),
      value: requester.isGuest ? t("widget.guest") : (requester.userId ?? "-"),
    },
    { id: "locale", label: t("fields.locale"), value: requester.locale ?? "-" },
    { id: "page", label: t("fields.page"), value: requester.page ?? "-" },
  ];
  const triageFields = [
    {
      id: "category",
      label: t("fields.category"),
      value: editable ? (
        <EnumSelect<CategoryValue>
          value={ticket.category}
          options={TicketCategoryDB}
          placeholder={t("fields.category")}
          t={(key) => t(key)}
          onChange={(category) => void update({ category })}
        />
      ) : (
        t(ticket.category)
      ),
    },
    {
      id: "priority",
      label: t("fields.priority"),
      value: editable ? (
        <EnumSelect<PriorityValue>
          value={ticket.priority}
          options={ContactPriorityDB}
          placeholder={t("widget.noPriority")}
          t={(key) => t(key)}
          onChange={(priority) => void update({ priority })}
        />
      ) : ticket.priority ? (
        t(ticket.priority)
      ) : (
        "-"
      ),
    },
    {
      id: "assignee",
      label: t("fields.assignee"),
      value: editable ? (
        <Select
          value={ticket.assignee?.userId ?? UNASSIGNED_VALUE}
          onValueChange={(next) =>
            void update({
              assignedToUserId: next === UNASSIGNED_VALUE ? null : next,
            })
          }
        >
          <SelectTrigger className="h-8 w-full min-w-40 text-sm">
            <SelectValue placeholder={t("widget.unassigned")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={UNASSIGNED_VALUE}>
              {t("widget.unassigned")}
            </SelectItem>
            {supportAgents.map((agent) => (
              <SelectItem key={agent.userId} value={agent.userId}>
                {!user.isPublic && agent.userId === user.id
                  ? t("widget.assigneeMe", { name: agent.name })
                  : agent.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        (ticket.assignee?.name ?? t("widget.unassigned"))
      ),
    },
    {
      id: "subject",
      label: t("fields.subject"),
      value: t(ticket.subject),
    },
    {
      id: "opened",
      label: t("fields.createdAt"),
      value: formatSimpleDate(ticket.createdAt, locale),
    },
  ];

  // A signed-in user's bug report or feature request earns feedback credits
  // with the first reply; support can opt spam or duplicates out here.
  const earnsFeedbackCredits =
    replyKind === TicketReplyKind.REPLY &&
    !requester.isGuest &&
    (ticket.category === TicketCategory.BUG ||
      ticket.category === TicketCategory.FEATURE_REQUEST);

  const composer = editable ? (
    <TicketComposer
      placeholder={t(`widget.composer.${replyKindKey(replyKind)}.placeholder`)}
      sendLabel={t(`widget.composer.${replyKindKey(replyKind)}.send`)}
      hint={
        replyKind === TicketReplyKind.REPLY
          ? requester.email
            ? t("widget.composer.reply.hint", { email: requester.email })
            : t("widget.composer.reply.noEmail")
          : undefined
      }
      onSend={sendMessage}
      extra={
        <Div className="flex flex-row flex-wrap gap-1">
          {REPLY_KINDS.map((kind) => (
            <Button
              key={kind}
              type="button"
              size="sm"
              variant={kind === replyKind ? "secondary" : "ghost"}
              aria-pressed={kind === replyKind}
              className="h-7 px-2.5 text-xs"
              onClick={() => setReplyKind(kind)}
            >
              {t(kind)}
            </Button>
          ))}
          {earnsFeedbackCredits && (
            <Div className="ml-auto flex flex-row items-center gap-2">
              <Checkbox
                id={`ticket-${ticket.id}-skip-feedback-credits`}
                checked={skipFeedbackCredits}
                onCheckedChange={(checked) => setSkipFeedbackCredits(checked)}
              />
              <Label
                htmlFor={`ticket-${ticket.id}-skip-feedback-credits`}
                className="text-xs text-muted-foreground"
              >
                {t("admin.reply.skipFeedbackCredits.label")}
              </Label>
            </Div>
          )}
        </Div>
      }
    />
  ) : null;

  const conversation = (
    <Div className="flex flex-col gap-3">
      {composer}
      <TicketConversation
        messages={messages}
        t={t}
        audience="support"
        footer={messageNote}
      />
    </Div>
  );

  const sheet = (
    <RecordSheet>
      <RecordSheetTitle
        title={ticket.title}
        subtitle={`${ticket.ticketRef} · ${t("widget.openedOn", {
          date: formatSimpleDate(ticket.createdAt, locale),
        })}`}
        badges={
          <>
            <Badge variant="outline">{t(ticket.category)}</Badge>
            {ticket.priority && (
              <Badge variant="outline">{t(ticket.priority)}</Badge>
            )}
          </>
        }
      />
      {updateError && (
        <Span role="alert" className="text-sm text-destructive">
          {updateError}
        </Span>
      )}
      <RecordFieldGroups>
        <RecordFieldGroup
          title={t("widget.requester")}
          fields={requesterFields}
        />
        <RecordFieldGroup title={t("widget.triage")} fields={triageFields} />
      </RecordFieldGroups>
    </RecordSheet>
  );

  if (recordPage) {
    return (
      <RecordFormView
        locale={locale}
        title={`${ticket.ticketRef} · ${ticket.title}`}
        statusbar={
          <RecordStatusbar
            locale={locale}
            options={statusOptions}
            value={ticket.status}
            onSelect={
              editable
                ? (status) => {
                    if (isValidEnumValue(ContactStatus, status)) {
                      void update({ status });
                    }
                  }
                : undefined
            }
            pendingValue={pendingStatus}
            error={Boolean(updateError)}
          />
        }
        chatter={conversation}
      >
        {sheet}
      </RecordFormView>
    );
  }

  return (
    <WidgetShell className="gap-4">
      <Div className="flex flex-row flex-wrap items-center gap-2">
        <TicketStatusPill status={ticket.status} t={t} audience="support" />
        {editable && (
          <EnumSelect<TicketStatusValue>
            value={ticket.status}
            options={ContactStatusDB}
            placeholder={t("fields.status")}
            t={(key) => t(key)}
            onChange={(status) => void update({ status })}
            disabled={pendingStatus !== undefined}
          />
        )}
      </Div>
      {sheet}
      {conversation}
    </WidgetShell>
  );
}

function replyKindKey(kind: ReplyKindValue): "reply" | "note" | "userEmail" {
  if (kind === TicketReplyKind.NOTE) {
    return "note";
  }
  if (kind === TicketReplyKind.USER_EMAIL) {
    return "userEmail";
  }
  return "reply";
}

/** Standalone status/priority/category form (CLI, MCP, AI cards). */
export function SupportTicketAdminUpdateWidget({
  field,
}: {
  field: (typeof definitions.PATCH)["fields"];
}): JSX.Element {
  const value = useWidgetValue<typeof definitions.PATCH>();
  const t: SupportTicketsT = useWidgetTranslation<typeof definitions.PATCH>();
  if (value?.ticket) {
    const { ticket } = value;
    return (
      <WidgetShell className="gap-2">
        <Span className="font-semibold">
          {`${ticket.ticketRef} · ${ticket.title}`}
        </Span>
        <Div className="flex flex-row flex-wrap items-center gap-2">
          <TicketStatusPill status={ticket.status} t={t} audience="support" />
          <Span className="text-sm text-muted-foreground">
            {t(ticket.category)}
            {ticket.priority ? ` · ${t(ticket.priority)}` : ""}
          </Span>
        </Div>
      </WidgetShell>
    );
  }
  return (
    <WidgetShell className="gap-3">
      <FormAlertWidget field={{}} />
      <TextFieldWidget fieldName="ticketId" field={field.children.ticketId} />
      <Div className="grid gap-3 sm:grid-cols-3">
        <SelectFieldWidget fieldName="status" field={field.children.status} />
        <SelectFieldWidget
          fieldName="priority"
          field={field.children.priority}
        />
        <SelectFieldWidget
          fieldName="category"
          field={field.children.category}
        />
      </Div>
      <SubmitButtonWidget<typeof definitions.PATCH>
        field={{
          text: "widget.save",
          loadingText: "widget.saving",
          icon: "save",
          variant: "primary",
        }}
      />
    </WidgetShell>
  );
}
