import { Link } from "@react-email/link";
import { Text } from "@react-email/text";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { toIntlLocale } from "next-vibe/core/i18n/core/language-utils";
import { success } from "next-vibe/core/route/response.schema";
import type { UserRole } from "next-vibe/identity/roles/enum";
import type { ReactElement } from "react";
import { z } from "zod";

import { EmailTemplate } from "@/messenger/providers/email/smtp-client/components/template.email";
import type { TrackingContext } from "@/messenger/providers/email/smtp-client/components/tracking_context.email";
import type { EmailTemplateDefinition } from "@/messenger/registry/template";

import { scopedTranslation } from "./i18n";

export interface RefundMailAmount {
  amountMinor: number;
  currency: string;
}

export function formatProtectiveRefundAmount(
  amount: RefundMailAmount,
  locale: CountryLanguage,
): string {
  const formatter = new Intl.NumberFormat(toIntlLocale(locale), {
    style: "currency",
    currency: amount.currency,
  });
  const minorDigits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  return formatter.format(amount.amountMinor / 10 ** minorDigits);
}

export function ProtectiveRefundEmail({
  locale,
  tracking,
  recipientEmail,
  cryptoUrl,
  refunds,
}: {
  locale: CountryLanguage;
  tracking: TrackingContext;
  recipientEmail: string;
  cryptoUrl: string;
  refunds: readonly RefundMailAmount[];
}): ReactElement {
  const { t } = scopedTranslation.scopedT(locale);
  const amount = new Intl.ListFormat(toIntlLocale(locale), {
    type: "conjunction",
  }).format(
    refunds.map((refund) => formatProtectiveRefundAmount(refund, locale)),
  );
  return (
    <EmailTemplate
      locale={locale}
      title={t("email.subject")}
      previewText={t("email.subject")}
      recipientEmail={recipientEmail}
      tracking={tracking}
    >
      <Text>{t("email.refunded", { amount })}</Text>
      <Text>{t("email.free")}</Text>
      <Text>
        <Link href={cryptoUrl}>{t("email.crypto")}</Link>
      </Text>
      <Text>{t("email.reply")}</Text>
    </EmailTemplate>
  );
}

const previewPropsSchema = z.object({
  cryptoUrl: z.url(),
  refundAmountMinor: z.number().int().positive(),
  refundCurrency: z.string().regex(/^[A-Z]{3}$/u),
});

export const protectiveRefundEmailTemplate: EmailTemplateDefinition<
  z.infer<typeof previewPropsSchema>,
  typeof scopedTranslation,
  never,
  never,
  never,
  readonly [typeof UserRole.ADMIN]
> = {
  scopedTranslation,
  meta: {
    id: "payment-protective-refund",
    version: "1.0.0",
    name: "title",
    description: "description",
    category: "title",
    path: "/payment/risk/protective-refund/email.tsx",
    defaultSubject: "email.subject",
  },
  schema: previewPropsSchema,
  component: ({ props, locale, recipientEmail, tracking }) =>
    ProtectiveRefundEmail({
      cryptoUrl: props.cryptoUrl,
      refunds: [
        {
          amountMinor: props.refundAmountMinor,
          currency: props.refundCurrency,
        },
      ],
      locale,
      recipientEmail,
      tracking,
    }),
  exampleProps: {
    cryptoUrl: "https://example.test/en-GB/subscription/buy",
    refundAmountMinor: 1250,
    refundCurrency: "GBP",
  },
  render: () =>
    success({
      skip: true as const,
      reason: "Sent by the protective refund case",
    }),
};
