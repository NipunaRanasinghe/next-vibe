"use client";

import { DetailField, DetailGrid } from "next-vibe/ui/components/detail-grid";
import { WidgetHeader } from "next-vibe/ui/components/widget-header";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import {
  useWidgetTranslation,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { TextareaFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/textarea-field/widget";
import { UuidFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/uuid-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import type { JSX } from "react";

import type endpoint from "./definition";

export function ProtectiveRefundWidget({
  field,
}: {
  field: (typeof endpoint.POST)["fields"];
}): JSX.Element {
  const t = useWidgetTranslation<typeof endpoint.POST>();
  const result = useWidgetValue<typeof endpoint.POST>();
  return (
    <WidgetShell>
      <WidgetHeader title={t("title")} subtitle={t("description")} />
      <FormAlertWidget field={{}} />
      {result ? (
        <DetailGrid>
          <DetailField label={t("case")} value={result.refundCaseId} mono />
          <DetailField
            label={t(result.complete ? "complete" : "pending")}
            value={t(
              result.notice === "sent"
                ? "mailSent"
                : result.notice === "unconfirmed"
                  ? "mailUnconfirmed"
                  : "mailPending",
            )}
          />
        </DetailGrid>
      ) : (
        <>
          <UuidFieldWidget fieldName="userId" field={field.children.userId} />
          <TextareaFieldWidget
            fieldName="paymentIds"
            field={field.children.paymentIds}
          />
          <UuidFieldWidget fieldName="caseId" field={field.children.caseId} />
          <SubmitButtonWidget field={field.children.submit} />
        </>
      )}
    </WidgetShell>
  );
}
