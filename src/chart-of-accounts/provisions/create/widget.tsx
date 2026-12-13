"use client";

import { Button } from "next-vibe/ui/components/button";
import { DetailField, DetailGrid } from "next-vibe/ui/components/detail-grid";
import { Div } from "next-vibe/ui/components/div";
import { ChevronLeft } from "next-vibe/ui/components/icons/ChevronLeft";
import { ResultBanner } from "next-vibe/ui/components/result-banner";
import { SectionGroup } from "next-vibe/ui/components/section-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "next-vibe/ui/components/select";
import { Span } from "next-vibe/ui/components/span";
import { WidgetHeader } from "next-vibe/ui/components/widget-header";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import {
  formatDocDate,
  formatMoney,
} from "next-vibe/unified-ui/_shared/format-money";
import {
  useWidgetForm,
  useWidgetIsInteractive,
  useWidgetLocale,
  useWidgetLogger,
  useWidgetNavigation,
  useWidgetResponseOnly,
  useWidgetTranslation,
  useWidgetUser,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { useEndpoint } from "next-vibe/unified-ui/hooks/use-endpoint";
import { NumberFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/number-field/widget";
import { SelectFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/select-field/widget";
import { TextFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/text-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import { type JSX, useEffect, useMemo } from "react";

import { useToolCompanyId } from "@/companies/_shared/workspace-company-context";
import { DocumentScopePicker } from "@/finance/document-list-ui";

import draftContextDef from "../../journal/create/context/definition";
import provisionActionDef from "../[provisionId]/action/definition";
import provisionsListDef from "../list/definition";
import { formatCents, todayIsoDate } from "../model";
import type definition from "./definition";

export function ProvisionsCreateWidget({
  field: { children },
}: {
  field: typeof definition.POST.fields;
}): JSX.Element {
  const data = useWidgetValue<typeof definition.POST>();
  const form = useWidgetForm<typeof definition.POST>();
  const navigation = useWidgetNavigation();
  const t = useWidgetTranslation<typeof definition.POST>();
  const locale = useWidgetLocale();
  const logger = useWidgetLogger();
  const user = useWidgetUser();
  const interactive = useWidgetIsInteractive();
  const responseOnly = useWidgetResponseOnly();
  const editing = interactive && !responseOnly && !data?.id;
  const toolCompanyId = useToolCompanyId();
  const companyId = form.watch("companyId") ?? toolCompanyId;
  const expenseAccountId = form.watch("expenseAccountId");
  const provisionAccountId = form.watch("provisionAccountId");
  const originalAmountCents = form.watch("originalAmountCents");
  const watchedCurrency = form.watch("currency");

  useEffect(() => {
    if (!editing || !toolCompanyId) {
      return;
    }
    if (form.getValues("companyId") !== toolCompanyId) {
      form.setValue("companyId", toolCompanyId, {
        shouldDirty: false,
        shouldValidate: true,
      });
    }
  }, [editing, form, toolCompanyId]);

  useEffect(() => {
    if (!editing) {
      return;
    }
    if (!form.getValues("effectiveDate")) {
      form.setValue("effectiveDate", todayIsoDate(), { shouldDirty: false });
    }
  }, [editing, form]);

  const draftContextOptions = useMemo(
    () => ({
      read: {
        initialState: { companyId },
        queryOptions: { enabled: editing && Boolean(companyId) },
      },
    }),
    [companyId, editing],
  );
  const contextRead = useEndpoint(
    draftContextDef,
    draftContextOptions,
    logger,
    user,
  ).read;
  const contextData = contextRead?.response?.success
    ? contextRead.response.data
    : undefined;
  const companyScope =
    contextData?.scopeCompanyId === companyId ? contextData : undefined;
  const accounts = companyScope?.accounts ?? [];
  const companyCurrency = companyScope?.currency ?? "EUR";
  const canWrite = companyScope ? companyScope.canWrite : true;

  const previewCurrency = (watchedCurrency || companyCurrency).toUpperCase();
  const previewAmount =
    Number.isSafeInteger(originalAmountCents) && originalAmountCents > 0
      ? formatMoney(formatCents(originalAmountCents), previewCurrency, locale)
      : null;

  const openList = (): void => {
    navigation.push(provisionsListDef.GET, {
      data: companyId ? { companyId } : undefined,
    });
  };

  const openPostAction = (
    provisionId: string,
    targetCompanyId: string,
    effectiveDate: string,
    amountCents: number,
  ): void => {
    navigation.push(provisionActionDef.POST, {
      urlPathParams: { provisionId },
      data: {
        companyId: targetCompanyId,
        eventType: "POST",
        eventDate: effectiveDate,
        amountCents,
        idempotencyKey: `post-${provisionId}`,
      },
    });
  };

  if (data?.id) {
    return (
      <WidgetShell layout="page">
        <WidgetHeader
          size="page"
          title={t("create.title")}
          subtitle={t("create.description")}
          actions={
            interactive && !responseOnly ? (
              <Div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={openList}
                >
                  {t("create.viewProvisions")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    openPostAction(
                      data.id,
                      data.companyIdOut,
                      data.effectiveDateOut,
                      data.originalAmountCentsOut,
                    )
                  }
                >
                  {t("create.postNowAction")}
                </Button>
              </Div>
            ) : undefined
          }
        />

        <ResultBanner
          variant="success"
          title={t("create.success")}
          message={t("create.createdNotice", {
            provisionNumber: data.provisionNumber,
          })}
        />

        <DetailGrid>
          <DetailField
            label={t("fields.provisionNumber")}
            value={data.provisionNumber}
          />
          <DetailField
            label={t("fields.kind")}
            value={t(`kind.${data.kindOut}`)}
          />
          <DetailField
            label={t("fields.status")}
            value={t(`status.${data.status}`)}
          />
          <DetailField label={t("fields.title")} value={data.titleOut} />
          <DetailField
            label={t("fields.basisSummary")}
            value={data.basisSummaryOut}
          />
          <DetailField
            label={t("fields.originalAmountCents")}
            value={formatMoney(
              formatCents(data.originalAmountCentsOut),
              data.currencyOut,
              locale,
            )}
          />
          <DetailField
            label={t("fields.expenseAccountId")}
            value={`${data.expenseAccountCode} · ${data.expenseAccountName}`}
          />
          <DetailField
            label={t("fields.provisionAccountId")}
            value={`${data.provisionAccountCode} · ${data.provisionAccountName}`}
          />
          <DetailField
            label={t("fields.effectiveDate")}
            value={formatDocDate(data.effectiveDateOut, locale)}
          />
          {data.reviewDateOut && (
            <DetailField
              label={t("fields.reviewDate")}
              value={formatDocDate(data.reviewDateOut, locale)}
            />
          )}
        </DetailGrid>
      </WidgetShell>
    );
  }

  return (
    <WidgetShell layout="page">
      <WidgetHeader
        size="page"
        title={t("create.title")}
        subtitle={t("create.description")}
        backButton={
          interactive && !responseOnly && navigation.canGoBack ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => navigation.pop()}
            >
              <ChevronLeft className="h-4 w-4" />
              {t("create.back")}
            </Button>
          ) : undefined
        }
      />

      <FormAlertWidget field={{}} />

      {editing && !canWrite && (
        <ResultBanner variant="warning" title={t("create.readOnlyNotice")} />
      )}

      {editing && canWrite && (
        <Div className="flex flex-col gap-5">
          <SectionGroup title={t("create.detailsSection")}>
            <Div className="grid gap-3 @md:grid-cols-2">
              {!toolCompanyId && (
                <DocumentScopePicker
                  kind="company"
                  required
                  value={companyId}
                  onSelect={(next) => {
                    form.setValue("companyId", next, {
                      shouldDirty: true,
                      shouldValidate: true,
                    });
                  }}
                />
              )}
              <SelectFieldWidget fieldName="kind" field={children.kind} />
              <TextFieldWidget fieldName="title" field={children.title} />
              <TextFieldWidget
                fieldName="basisSummary"
                field={children.basisSummary}
              />
              <TextFieldWidget
                fieldName="counterpartyName"
                field={children.counterpartyName}
              />
              <TextFieldWidget
                fieldName="sourceDocumentRef"
                field={children.sourceDocumentRef}
              />
              <TextFieldWidget
                fieldName="description"
                field={children.description}
              />
            </Div>
          </SectionGroup>

          <SectionGroup title={t("create.datesSection")}>
            <Div className="grid gap-3 @md:grid-cols-2">
              <Div className="flex flex-col gap-1">
                <NumberFieldWidget
                  fieldName="originalAmountCents"
                  field={children.originalAmountCents}
                />
                <Span className="text-xs text-muted-foreground">
                  {previewAmount
                    ? `${t("create.amountHint")} (${previewAmount})`
                    : t("create.amountHint")}
                </Span>
              </Div>
              <TextFieldWidget fieldName="currency" field={children.currency} />
              <TextFieldWidget
                fieldName="effectiveDate"
                field={children.effectiveDate}
              />
              <TextFieldWidget
                fieldName="reviewDate"
                field={children.reviewDate}
              />
            </Div>
          </SectionGroup>

          <SectionGroup title={t("create.accountsSection")}>
            <Div className="grid gap-3 @md:grid-cols-2">
              <Div className="flex flex-col gap-1">
                <Span className="text-sm font-medium">
                  {t("fields.expenseAccountId")}
                </Span>
                <Select
                  value={expenseAccountId ?? ""}
                  onValueChange={(value) =>
                    form.setValue("expenseAccountId", value, {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("create.selectAccount")} />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.map((acc) => (
                      <SelectItem key={acc.id} value={acc.id}>
                        {`${acc.code} · ${acc.name}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Div>

              <Div className="flex flex-col gap-1">
                <Span className="text-sm font-medium">
                  {t("fields.provisionAccountId")}
                </Span>
                <Select
                  value={provisionAccountId ?? ""}
                  onValueChange={(value) =>
                    form.setValue("provisionAccountId", value, {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("create.selectAccount")} />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.map((acc) => (
                      <SelectItem key={acc.id} value={acc.id}>
                        {`${acc.code} · ${acc.name}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Div>
            </Div>
          </SectionGroup>

          <Div className="flex justify-end">
            <SubmitButtonWidget<typeof definition.POST>
              field={{ text: "create.submitAction" }}
            />
          </Div>
        </Div>
      )}
    </WidgetShell>
  );
}
