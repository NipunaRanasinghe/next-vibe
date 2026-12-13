/**
 * Staged Invoice Payment Reminder Email Template
 *
 * Neutral, configurable reminder notice containing invoice number, due date,
 * remaining open balance + currency, payment details (IBAN / BIC / reference /
 * variable symbol), optional company stage note, and public invoice/payment link.
 * Intentionally contains zero uncertified statutory penalty claims.
 */

import { Button } from "@react-email/button";
import { Hr } from "@react-email/hr";
import { Section } from "@react-email/section";
import { Text } from "@react-email/text";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { success } from "next-vibe/core/route/response.schema";
import type { UserRole } from "next-vibe/identity/roles/enum";
import type { ReactElement } from "react";
import { z } from "zod";

import { EmailTemplate } from "@/messenger/providers/email/smtp-client/components/template.email";
import {
  createTrackingContext,
  type TrackingContext,
} from "@/messenger/providers/email/smtp-client/components/tracking_context.email";
import type { EmailTemplateDefinition } from "@/messenger/registry/template";

import { REMINDER_STAGES, type ReminderStage } from "./enum";
import { type InvoiceRemindersT, scopedTranslation } from "./i18n";

const invoiceReminderEmailPropsSchema = z.object({
  companyName: z.string(),
  customerName: z.string(),
  invoiceNumber: z.string(),
  stage: z.enum(REMINDER_STAGES),
  openAmountFormatted: z.string(),
  dueDate: z.string(),
  paymentReference: z.string(),
  variableSymbol: z.string(),
  bankAccountHolder: z.string(),
  bankIban: z.string(),
  bankBic: z.string(),
  paymentUrl: z.string(),
  customText: z.string(),
});

export type InvoiceReminderEmailProps = z.infer<
  typeof invoiceReminderEmailPropsSchema
>;

const bodyTextStyle = {
  fontSize: "15px",
  lineHeight: "1.6",
  color: "#1f2937",
  margin: "0 0 14px 0",
} as const;

const detailBoxStyle = {
  backgroundColor: "#f9fafb",
  border: "1px solid #e5e7eb",
  borderRadius: "8px",
  padding: "16px",
  margin: "16px 0",
} as const;

const detailLineStyle = {
  fontSize: "14px",
  lineHeight: "1.5",
  color: "#111827",
  margin: "0 0 6px 0",
} as const;

const SUBJECT_KEYS: Record<
  ReminderStage,
  | "email.subject.pre_due"
  | "email.subject.stage_1"
  | "email.subject.stage_2"
  | "email.subject.stage_3"
> = {
  pre_due: "email.subject.pre_due",
  stage_1: "email.subject.stage_1",
  stage_2: "email.subject.stage_2",
  stage_3: "email.subject.stage_3",
};

function subjectKey(
  stage: ReminderStage,
):
  | "email.subject.pre_due"
  | "email.subject.stage_1"
  | "email.subject.stage_2"
  | "email.subject.stage_3" {
  return SUBJECT_KEYS[stage];
}

const HEADLINE_KEYS: Record<
  ReminderStage,
  | "email.headline.pre_due"
  | "email.headline.stage_1"
  | "email.headline.stage_2"
  | "email.headline.stage_3"
> = {
  pre_due: "email.headline.pre_due",
  stage_1: "email.headline.stage_1",
  stage_2: "email.headline.stage_2",
  stage_3: "email.headline.stage_3",
};

function headlineKey(
  stage: ReminderStage,
):
  | "email.headline.pre_due"
  | "email.headline.stage_1"
  | "email.headline.stage_2"
  | "email.headline.stage_3" {
  return HEADLINE_KEYS[stage];
}

const INTRO_KEYS: Record<
  ReminderStage,
  | "email.intro.pre_due"
  | "email.intro.stage_1"
  | "email.intro.stage_2"
  | "email.intro.stage_3"
> = {
  pre_due: "email.intro.pre_due",
  stage_1: "email.intro.stage_1",
  stage_2: "email.intro.stage_2",
  stage_3: "email.intro.stage_3",
};

function introKey(
  stage: ReminderStage,
):
  | "email.intro.pre_due"
  | "email.intro.stage_1"
  | "email.intro.stage_2"
  | "email.intro.stage_3" {
  return INTRO_KEYS[stage];
}

function InvoiceReminderEmail({
  props,
  t,
  locale,
  recipientEmail,
  tracking,
}: {
  props: InvoiceReminderEmailProps;
  t: InvoiceRemindersT;
  locale: CountryLanguage;
  recipientEmail: string;
  tracking: TrackingContext;
}): ReactElement {
  const params = {
    companyName: props.companyName,
    customerName: props.customerName,
    invoiceNumber: props.invoiceNumber,
    amount: props.openAmountFormatted,
    dueDate: props.dueDate,
    reference: props.paymentReference,
    variableSymbol: props.variableSymbol,
    accountHolder: props.bankAccountHolder,
    iban: props.bankIban,
    bic: props.bankBic,
    paymentUrl: props.paymentUrl,
  };

  return (
    <EmailTemplate
      locale={locale}
      title={t(headlineKey(props.stage))}
      previewText={t("email.previewText", params)}
      recipientEmail={recipientEmail}
      tracking={tracking}
      showFeedback={false}
    >
      <Text style={bodyTextStyle}>
        {props.customerName.trim().length > 0
          ? t("email.greeting", params)
          : t("email.greetingFallback")}
      </Text>

      <Text style={bodyTextStyle}>{t(introKey(props.stage), params)}</Text>

      {props.customText.trim().length > 0 && (
        <Text style={{ ...bodyTextStyle, whiteSpace: "pre-line" }}>
          {props.customText.trim()}
        </Text>
      )}

      <Section style={detailBoxStyle}>
        <Text
          style={{
            ...detailLineStyle,
            fontWeight: "700",
            marginBottom: "10px",
          }}
        >
          {t("email.detailsHeading")}
        </Text>
        <Text style={detailLineStyle}>{t("email.invoiceLabel", params)}</Text>
        <Text style={detailLineStyle}>{t("email.dueDateLabel", params)}</Text>
        <Text style={{ ...detailLineStyle, fontWeight: "700" }}>
          {t("email.openAmountLabel", params)}
        </Text>
        {props.paymentReference.trim().length > 0 && (
          <Text style={detailLineStyle}>
            {t("email.referenceLabel", params)}
          </Text>
        )}
        {props.variableSymbol.trim().length > 0 && (
          <Text style={detailLineStyle}>
            {t("email.variableSymbolLabel", params)}
          </Text>
        )}
        {props.bankAccountHolder.trim().length > 0 && (
          <Text style={detailLineStyle}>
            {t("email.accountHolderLabel", params)}
          </Text>
        )}
        {props.bankIban.trim().length > 0 && (
          <Text style={{ ...detailLineStyle, fontFamily: "monospace" }}>
            {t("email.ibanLabel", params)}
          </Text>
        )}
        {props.bankBic.trim().length > 0 && (
          <Text style={{ ...detailLineStyle, fontFamily: "monospace" }}>
            {t("email.bicLabel", params)}
          </Text>
        )}
      </Section>

      {props.paymentUrl.trim().length > 0 && (
        <Section style={{ margin: "16px 0" }}>
          <Button
            href={props.paymentUrl}
            style={{
              backgroundColor: "#111827",
              color: "#ffffff",
              borderRadius: "6px",
              padding: "12px 20px",
              fontSize: "14px",
              fontWeight: "600",
            }}
          >
            {t("email.viewInvoiceCta")}
          </Button>
        </Section>
      )}

      <Hr style={{ borderColor: "#e5e7eb", margin: "16px 0" }} />

      <Text style={{ ...bodyTextStyle, fontSize: "13px", color: "#6b7280" }}>
        {t("email.alreadyPaidNote")}
      </Text>

      <Text style={{ ...bodyTextStyle, whiteSpace: "pre-line" }}>
        {t("email.signoff", params)}
      </Text>
    </EmailTemplate>
  );
}

/**
 * Build subject, plain-text body, and React Email element for a staged
 * payment reminder dispatched by the dunning runner.
 */
export function buildInvoiceReminderEmail(
  props: InvoiceReminderEmailProps,
  recipientEmail: string,
  locale: CountryLanguage,
): { subject: string; text: string; jsx: ReactElement } {
  const { t } = scopedTranslation.scopedT(locale);
  const params = {
    companyName: props.companyName,
    customerName: props.customerName,
    invoiceNumber: props.invoiceNumber,
    amount: props.openAmountFormatted,
    dueDate: props.dueDate,
    reference: props.paymentReference,
    variableSymbol: props.variableSymbol,
    accountHolder: props.bankAccountHolder,
    iban: props.bankIban,
    bic: props.bankBic,
    paymentUrl: props.paymentUrl,
  };

  const subject = t(subjectKey(props.stage), params);
  const textLines: string[] = [
    props.customerName.trim().length > 0
      ? t("email.greeting", params)
      : t("email.greetingFallback"),
    "",
    t(introKey(props.stage), params),
  ];

  if (props.customText.trim().length > 0) {
    textLines.push("", props.customText.trim());
  }

  textLines.push(
    "",
    t("email.detailsHeading"),
    t("email.invoiceLabel", params),
    t("email.dueDateLabel", params),
    t("email.openAmountLabel", params),
  );

  if (props.paymentReference.trim().length > 0) {
    textLines.push(t("email.referenceLabel", params));
  }
  if (props.variableSymbol.trim().length > 0) {
    textLines.push(t("email.variableSymbolLabel", params));
  }
  if (props.bankAccountHolder.trim().length > 0) {
    textLines.push(t("email.accountHolderLabel", params));
  }
  if (props.bankIban.trim().length > 0) {
    textLines.push(t("email.ibanLabel", params));
  }
  if (props.bankBic.trim().length > 0) {
    textLines.push(t("email.bicLabel", params));
  }
  if (props.paymentUrl.trim().length > 0) {
    textLines.push("", t("email.viewInvoiceLinkLine", params));
  }

  textLines.push(
    "",
    t("email.alreadyPaidNote"),
    "",
    t("email.signoff", params),
  );

  const tracking = createTrackingContext(locale);
  const jsx = (
    <InvoiceReminderEmail
      props={props}
      t={t}
      locale={locale}
      recipientEmail={recipientEmail}
      tracking={tracking}
    />
  );

  return {
    subject,
    text: textLines.join("\n"),
    jsx,
  };
}

export const invoiceReminderEmailTemplate: EmailTemplateDefinition<
  InvoiceReminderEmailProps,
  typeof scopedTranslation,
  never,
  never,
  never,
  readonly [typeof UserRole.ADMIN]
> = {
  scopedTranslation,
  meta: {
    id: "payment-invoice-reminder",
    version: "1.0.0",
    name: "email.templateName",
    description: "email.templateDescription",
    category: "email.templateCategory",
    path: "/payment/invoice/reminders/email.tsx",
    defaultSubject: "email.subject.stage_1",
    previewFields: {
      companyName: {
        type: "text",
        label: "email.preview.companyName.label",
        description: "email.preview.companyName.description",
        defaultValue: "Example Billing GmbH",
        required: true,
      },
      invoiceNumber: {
        type: "text",
        label: "email.preview.invoiceNumber.label",
        description: "email.preview.invoiceNumber.description",
        defaultValue: "INV-2026-1042",
        required: true,
      },
      stage: {
        type: "text",
        label: "email.preview.stage.label",
        description: "email.preview.stage.description",
        defaultValue: "stage_1",
        required: true,
      },
      openAmountFormatted: {
        type: "text",
        label: "email.preview.openAmountFormatted.label",
        description: "email.preview.openAmountFormatted.description",
        defaultValue: "325.50 EUR",
        required: true,
      },
      dueDate: {
        type: "text",
        label: "email.preview.dueDate.label",
        description: "email.preview.dueDate.description",
        defaultValue: "2026-10-15",
        required: true,
      },
    },
  },
  schema: invoiceReminderEmailPropsSchema,
  component: InvoiceReminderEmail,
  exampleProps: {
    companyName: "Example Billing GmbH",
    customerName: "Example Customer",
    invoiceNumber: "INV-2026-1042",
    stage: "stage_1",
    openAmountFormatted: "325.50 EUR",
    dueDate: "2026-10-15",
    paymentReference: "INV-2026-1042",
    variableSymbol: "20261042",
    bankAccountHolder: "Example Billing GmbH",
    bankIban: "DE89370400440532013000",
    bankBic: "COBADEFFXXX",
    paymentUrl:
      "https://example.invalid/invoice/00000000-0000-4000-8000-000000000001?token=example",
    customText: "",
  },
  render: () =>
    success({
      skip: true as const,
      reason: "dispatched by payment-invoice-reminders-run",
    }),
};
