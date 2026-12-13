"use client";

import { toIntlLocale } from "next-vibe/core/i18n/core/language-utils";
import { formatCurrency } from "next-vibe/core/i18n/core/localization-utils";
import { Button } from "next-vibe/ui/components/button";
import { DetailField, DetailGrid } from "next-vibe/ui/components/detail-grid";
import { Div } from "next-vibe/ui/components/div";
import { EmptyBlock } from "next-vibe/ui/components/empty-block";
import { LoadingBlock } from "next-vibe/ui/components/loading-block";
import { P } from "next-vibe/ui/components/typography";
import { WidgetHeader } from "next-vibe/ui/components/widget-header";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import {
  useWidgetForm,
  useWidgetLocale,
  useWidgetNavigation,
  useWidgetTranslation,
  useWidgetUser,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { SelectFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/select-field/widget";
import { TextareaFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/textarea-field/widget";
import { UuidFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/uuid-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { NavigateButtonWidget } from "next-vibe/unified-ui/widgets/interactive/navigate-button/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import type { JSX } from "react";
import { useEffect } from "react";

import { scopedTranslation as identityTranslation } from "@/api-keys/unlock/i18n";

import { RefundAppealStatus } from "../enum";
import { RefundAppealStatusPill } from "../widget";
import type definitions from "./definition";

export function ReviewRefundAppealsWidget({
  field,
}: {
  field: (typeof definitions.GET)["fields"];
}): JSX.Element {
  const t = useWidgetTranslation<typeof definitions.GET>();
  const data = useWidgetValue<typeof definitions.GET>();
  const form = useWidgetForm<typeof definitions.GET>();
  const locale = useWidgetLocale();
  const navigation = useWidgetNavigation();
  const reviewer = useWidgetUser();
  const { t: identityT } = identityTranslation.scopedT(locale);
  const date = new Intl.DateTimeFormat(toIntlLocale(locale), {
    dateStyle: "medium",
    timeStyle: "short",
  });

  useEffect((): (() => void) | undefined => {
    if (!form) {
      return undefined;
    }
    const changes = form.watch((values, { name }) => {
      if (
        (name === "status" || name === "paymentTransactionId") &&
        values.page !== 1
      ) {
        form.setValue("page", 1, { shouldDirty: true });
      }
    });
    return (): void => changes.unsubscribe();
  }, [form]);

  return (
    <WidgetShell>
      <WidgetHeader title={t("review.title")} size="page" />
      <Div className="flex flex-col gap-3 @md:flex-row @md:items-end">
        <SelectFieldWidget fieldName="status" field={field.children.status} />
        <UuidFieldWidget
          fieldName="paymentTransactionId"
          field={field.children.paymentTransactionId}
        />
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            form?.reset({
              status: undefined,
              paymentTransactionId: undefined,
              page: 1,
            })
          }
        >
          {t("review.clearFilters")}
        </Button>
      </Div>
      <FormAlertWidget field={{}} />
      {!data && <LoadingBlock />}
      {data?.appeals.length === 0 && <EmptyBlock title={t("review.empty")} />}
      {data?.appeals.map((appeal) => (
        <Div
          key={appeal.id}
          className="flex flex-col gap-3 rounded-lg border p-3"
        >
          <Div className="flex flex-wrap items-center justify-between gap-2">
            <Div className="flex flex-wrap items-center gap-2">
              <P className="m-0 font-semibold">
                {formatCurrency(Number(appeal.amount), appeal.currency, locale)}
              </P>
              <RefundAppealStatusPill
                status={appeal.status}
                label={t(appeal.status)}
              />
            </Div>
            {appeal.status === RefundAppealStatus.PENDING &&
              appeal.userId !== null &&
              appeal.userId !== reviewer.id && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    const { default: endpoints } = await import("./definition");
                    navigation.push(endpoints.POST, {
                      data: { appealId: appeal.id },
                    });
                  }}
                >
                  {t("review.decide")}
                </Button>
              )}
          </Div>
          <DetailGrid columns={3}>
            <DetailField
              label={t("fields.transaction")}
              value={appeal.paymentTransactionId}
              mono
            />
            <DetailField
              label={t("review.customer")}
              value={appeal.userId ?? appeal.deletedUserRef ?? ""}
              mono
            />
            <DetailField
              label={t("review.identity")}
              value={
                appeal.identityStatus
                  ? identityT(appeal.identityStatus)
                  : t("review.noIdentity")
              }
            />
            <DetailField
              label={t("review.submittedAt")}
              value={date.format(new Date(appeal.createdAt))}
            />
            {appeal.decidedAt && (
              <DetailField
                label={t("review.decidedAt")}
                value={date.format(new Date(appeal.decidedAt))}
              />
            )}
            {appeal.decidedAt && (
              <DetailField
                label={t("review.reviewer")}
                value={appeal.decidedBy ?? t("review.deletedReviewer")}
                mono
              />
            )}
          </DetailGrid>
          <DetailField
            label={t("submit.message")}
            value={appeal.message}
            className="whitespace-pre-wrap"
          />
          {appeal.reviewNote && (
            <DetailField
              label={t("review.note")}
              value={appeal.reviewNote}
              className="whitespace-pre-wrap"
            />
          )}
        </Div>
      ))}
      {data && (data.currentPage > 1 || data.hasMore) && (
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
    </WidgetShell>
  );
}

export function DecideRefundAppealWidget({
  field,
}: {
  field: (typeof definitions.POST)["fields"];
}): JSX.Element {
  const data = useWidgetValue<typeof definitions.POST>();
  const t = useWidgetTranslation<typeof definitions.POST>();
  const locale = useWidgetLocale();
  const { children } = field;
  return (
    <WidgetShell>
      <WidgetHeader
        title={t("review.decide")}
        subtitle={t("review.decideDescription")}
        size="page"
      />
      <NavigateButtonWidget field={children.back} />
      {data?.appeal ? (
        <Div className="flex flex-col items-start gap-2">
          <P className="m-0 text-sm">{t("review.saved")}</P>
          <RefundAppealStatusPill
            status={data.appeal.status}
            label={t(data.appeal.status)}
          />
          <DetailGrid>
            <DetailField
              label={t("review.reviewer")}
              value={data.appeal.decidedBy ?? t("review.deletedReviewer")}
              mono
            />
            <DetailField
              label={t("review.decidedAt")}
              value={
                data.appeal.decidedAt
                  ? new Date(data.appeal.decidedAt).toLocaleString(
                      toIntlLocale(locale),
                      { dateStyle: "medium", timeStyle: "short" },
                    )
                  : undefined
              }
            />
          </DetailGrid>
        </Div>
      ) : (
        <>
          <FormAlertWidget field={{}} />
          <UuidFieldWidget fieldName="appealId" field={children.appealId} />
          <SelectFieldWidget fieldName="decision" field={children.decision} />
          <TextareaFieldWidget
            fieldName="reviewNote"
            field={children.reviewNote}
          />
          <SubmitButtonWidget<typeof definitions.POST>
            field={children.submit}
          />
        </>
      )}
    </WidgetShell>
  );
}
