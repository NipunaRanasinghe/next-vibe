"use client";

import { Button } from "next-vibe/ui/components/button";
import { ChevronLeft } from "next-vibe/ui/components/icons/ChevronLeft";
import { ResultBanner } from "next-vibe/ui/components/result-banner";
import { Span } from "next-vibe/ui/components/span";
import { withValue } from "next-vibe/unified-ui/_shared/field-helpers";
import { formatMoney } from "next-vibe/unified-ui/_shared/format-money";
import {
  useWidgetForm,
  useWidgetLocale,
  useWidgetNavigation,
  useWidgetTranslation,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import {
  AdminForm,
  AdminFormSection,
} from "next-vibe/unified-ui/widgets/containers/admin-form/widget";
import { EntityPickerFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/entity-picker-field/widget";
import { NumberFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/number-field/widget";
import { TextFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/text-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import type { JSX } from "react";

import { SalesOrderStatus } from "../../../../enum";
import { useSalesOrder } from "../../../action-confirm";
import type definition from "./definition";

export function SalesOrderLineAddWidget({
  field,
}: {
  field: (typeof definition.POST)["fields"];
}): JSX.Element {
  const data = useWidgetValue<typeof definition.POST>();
  const navigation = useWidgetNavigation();
  const locale = useWidgetLocale();
  const t = useWidgetTranslation<typeof definition.POST>();
  const form = useWidgetForm<typeof definition.POST>();
  const orderId = form?.watch("orderId") ?? "";
  const { order } = useSalesOrder(orderId);
  const quantity = form?.watch("quantity") ?? 0;
  const unitPrice = form?.watch("unitPrice") ?? 0;
  const discount = form?.watch("discountPercent") ?? 0;
  const preview =
    Number.isFinite(quantity * unitPrice * discount) && order
      ? formatMoney(
          Math.round(quantity * unitPrice * (100 - discount)) / 100,
          order.currency,
          locale,
        )
      : null;

  const back = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => navigation.canGoBack && navigation.pop()}
      className="-ml-1 gap-1.5 self-start"
    >
      <ChevronLeft className="h-4 w-4" />
      {t("orderLineAdd.widget.back")}
    </Button>
  );
  const subtitle = order
    ? [order.orderNumber, order.partnerName].filter(Boolean).join(" · ")
    : undefined;

  if (data?.order) {
    return (
      <AdminForm
        title={t("orderLineAdd.title")}
        description={subtitle}
        backButton={back}
      >
        <ResultBanner
          variant="success"
          title={t("orderLineAdd.success.title")}
          message={
            order
              ? `${t("response.total")}: ${formatMoney(data.order.total, order.currency, locale)}`
              : t("orderLineAdd.success.description")
          }
        />
      </AdminForm>
    );
  }
  const blocked =
    order !== undefined && order.status !== SalesOrderStatus.DRAFT;
  return (
    <AdminForm
      title={t("orderLineAdd.title")}
      description={subtitle}
      backButton={back}
      primaryAction={
        blocked ? null : (
          <SubmitButtonWidget<typeof definition.POST>
            field={{ text: "orderLineAdd.widget.submit" }}
          />
        )
      }
    >
      {blocked ? (
        <ResultBanner
          variant="warning"
          title={t("errors.conflict.title")}
          message={t("errors.notDraft")}
        />
      ) : (
        <>
          <FormAlertWidget field={{}} />
          <AdminFormSection title={t("fields.lines.label")} columns={2}>
            <EntityPickerFieldWidget
              fieldName="productId"
              field={field.children.productId}
              listData={order ? { companyId: order.companyId } : undefined}
            />
            <TextFieldWidget
              fieldName="description"
              field={withValue(field.children.description, undefined, null)}
            />
            <NumberFieldWidget
              fieldName="quantity"
              field={withValue(field.children.quantity, undefined, null)}
            />
            <NumberFieldWidget
              fieldName="unitPrice"
              field={withValue(field.children.unitPrice, undefined, null)}
            />
            <NumberFieldWidget
              fieldName="discountPercent"
              field={withValue(field.children.discountPercent, undefined, null)}
            />
            <NumberFieldWidget
              fieldName="taxRate"
              field={withValue(field.children.taxRate, undefined, null)}
            />
          </AdminFormSection>
          {preview && (
            <Span className="text-sm text-muted-foreground">
              {t("orderCreate.widget.lineTotal")}: {preview}
            </Span>
          )}
        </>
      )}
    </AdminForm>
  );
}
