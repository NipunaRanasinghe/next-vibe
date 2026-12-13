"use client";

import { toIntlLocale } from "next-vibe/core/i18n/core/language-utils";
import { formatCurrency } from "next-vibe/core/i18n/core/localization-utils";
import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { Link } from "next-vibe/ui/components/link";
import { ListItem } from "next-vibe/ui/components/list-item";
import { StatusPill } from "next-vibe/ui/components/status-pill";
import { P } from "next-vibe/ui/components/typography";
import { WidgetHeader } from "next-vibe/ui/components/widget-header";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import {
  useWidgetForm,
  useWidgetLocale,
  useWidgetNavigation,
  useWidgetTranslation,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { TextareaFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/textarea-field/widget";
import { UuidFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/uuid-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { NavigateButtonWidget } from "next-vibe/unified-ui/widgets/interactive/navigate-button/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import type { JSX } from "react";

import { API_KEYS_PAGE_PATH } from "@/api-keys/constants";

import type definitions from "./definition";
import { RefundAppealStatus, type RefundAppealStatusDB } from "./enum";

export function RefundAppealStatusPill({
  status,
  label,
}: {
  status: (typeof RefundAppealStatusDB)[number];
  label: string;
}): JSX.Element {
  return (
    <StatusPill
      status={status}
      label={label}
      variant={
        status === RefundAppealStatus.PENDING
          ? "warning"
          : status === RefundAppealStatus.APPROVED
            ? "success"
            : "danger"
      }
    />
  );
}

export function CustomerRefundAppealsWidget(): JSX.Element | null {
  const t = useWidgetTranslation<typeof definitions.GET>();
  const data = useWidgetValue<typeof definitions.GET>();
  const form = useWidgetForm<typeof definitions.GET>();
  const locale = useWidgetLocale();
  const navigation = useWidgetNavigation();
  if (!data || (data.payments.length === 0 && data.currentPage === 1)) {
    return null;
  }
  const date = new Intl.DateTimeFormat(toIntlLocale(locale), {
    dateStyle: "medium",
  });

  return (
    <WidgetShell scroll={false}>
      <WidgetHeader title={t("customer.title")} />
      {data.payments.map((payment) => (
        <ListItem
          key={payment.paymentTransactionId}
          title={formatCurrency(
            Number(payment.amount),
            payment.currency,
            locale,
          )}
          subtitle={date.format(new Date(payment.paymentCreatedAt))}
          badges={
            payment.appeal && (
              <RefundAppealStatusPill
                status={payment.appeal.status}
                label={t(payment.appeal.status)}
              />
            )
          }
          meta={
            payment.appeal?.decidedAt &&
            t("customer.decidedOn", {
              date: date.format(new Date(payment.appeal.decidedAt)),
            })
          }
          actions={
            !payment.appeal && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={async () => {
                  const { default: endpoints } = await import("./definition");
                  navigation.push(endpoints.POST, {
                    data: {
                      paymentTransactionId: payment.paymentTransactionId,
                    },
                  });
                }}
              >
                {t("customer.appeal")}
              </Button>
            )
          }
        />
      ))}
      {(data.currentPage > 1 || data.hasMore) && (
        <Div className="flex flex-row gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={data.currentPage === 1}
            onClick={() =>
              form?.setValue("page", data.currentPage - 1, {
                shouldDirty: true,
              })
            }
          >
            {t("paging.previous")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!data.hasMore}
            onClick={() =>
              form?.setValue("page", data.currentPage + 1, {
                shouldDirty: true,
              })
            }
          >
            {t("paging.next")}
          </Button>
        </Div>
      )}
      <Link
        href={`/${locale}/${API_KEYS_PAGE_PATH}`}
        className="text-sm text-primary hover:underline"
      >
        {t("customer.identity")}
      </Link>
    </WidgetShell>
  );
}

export function SubmitRefundAppealWidget({
  field,
}: {
  field: (typeof definitions.POST)["fields"];
}): JSX.Element {
  const data = useWidgetValue<typeof definitions.POST>();
  const t = useWidgetTranslation<typeof definitions.POST>();
  const { children } = field;
  return (
    <WidgetShell>
      <WidgetHeader title={t("submit.title")} />
      <NavigateButtonWidget field={children.back} />
      {data?.appeal ? (
        <Div className="flex flex-col items-start gap-2">
          <P className="m-0 text-sm">{t("submit.done")}</P>
          <RefundAppealStatusPill
            status={data.appeal.status}
            label={t(data.appeal.status)}
          />
        </Div>
      ) : (
        <>
          <FormAlertWidget field={{}} />
          <UuidFieldWidget
            fieldName="paymentTransactionId"
            field={children.paymentTransactionId}
          />
          <TextareaFieldWidget fieldName="message" field={children.message} />
          <SubmitButtonWidget<typeof definitions.POST>
            field={children.submit}
          />
        </>
      )}
    </WidgetShell>
  );
}
