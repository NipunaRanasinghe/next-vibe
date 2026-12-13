"use client";

import { Button } from "next-vibe/ui/components/button";
import { DetailField, DetailGrid } from "next-vibe/ui/components/detail-grid";
import { Div } from "next-vibe/ui/components/div";
import { ChevronLeft } from "next-vibe/ui/components/icons/ChevronLeft";
import { ListItem } from "next-vibe/ui/components/list-item";
import { RecordTable } from "next-vibe/ui/components/record-table";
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
import { StatusPill } from "next-vibe/ui/components/status-pill";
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
import { BooleanFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/boolean-field/widget";
import { NumberFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/number-field/widget";
import { SelectFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/select-field/widget";
import { TextFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/text-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import { type JSX, useEffect, useMemo } from "react";

import { useToolCompanyId } from "@/companies/_shared/workspace-company-context";
import { DocumentScopePicker } from "@/finance/document-list-ui";

import draftContextDef from "../../create/context/definition";
import accrualsListDef from "../list/definition";
import { buildInstallmentPlan, currentYearMonth, formatCents } from "../math";
import accrualsRunDef from "../run/definition";
import type definition from "./definition";

export function AccrualsCreateWidget({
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
  const debitAccountId = form.watch("debitAccountId");
  const creditAccountId = form.watch("creditAccountId");
  const totalAmount = form.watch("totalAmount");
  const startMonth = form.watch("startMonth");
  const installmentCount = form.watch("installmentCount");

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
    if (!form.getValues("startMonth")) {
      form.setValue("startMonth", currentYearMonth(), { shouldDirty: false });
    }
    if (!form.getValues("installmentCount")) {
      form.setValue("installmentCount", 12, { shouldDirty: false });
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

  const previewPlan = useMemo(() => {
    const amountNum = totalAmount;
    const countNum = installmentCount;
    if (
      !Number.isFinite(amountNum) ||
      amountNum <= 0 ||
      !Number.isInteger(countNum) ||
      countNum < 1 ||
      countNum > 120 ||
      !startMonth
    ) {
      return null;
    }
    return buildInstallmentPlan({
      totalAmount: amountNum,
      startMonth,
      installmentCount: countNum,
    });
  }, [installmentCount, startMonth, totalAmount]);

  const previewSumCents = useMemo(
    () =>
      previewPlan
        ? previewPlan.reduce((acc, item) => acc + item.amountCents, 0)
        : 0,
    [previewPlan],
  );

  const openList = (): void => {
    navigation.push(accrualsListDef.GET, {
      data: companyId ? { companyId } : undefined,
    });
  };

  const openRun = (scheduleId?: string): void => {
    navigation.push(accrualsRunDef.POST, {
      data: {
        ...(companyId ? { companyId } : {}),
        ...(scheduleId ? { scheduleId } : {}),
        dryRun: true,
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
                  {t("create.viewSchedules")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => openRun(data.id)}
                >
                  {t("create.runDueAction")}
                </Button>
              </Div>
            ) : undefined
          }
        />

        <ResultBanner
          variant="success"
          title={t("create.success")}
          message={t("create.createdNotice", {
            scheduleNumber: data.scheduleNumber,
            count: String(data.installmentCountOut),
          })}
        />

        <DetailGrid>
          <DetailField
            label={t("fields.scheduleNumber")}
            value={data.scheduleNumber}
          />
          <DetailField
            label={t("fields.kind")}
            value={t(`kind.${data.kindOut}`)}
          />
          <DetailField label={t("fields.name")} value={data.nameOut} />
          <DetailField
            label={t("fields.totalAmount")}
            value={formatMoney(data.totalAmountOut, data.currency, locale)}
          />
          <DetailField
            label={t("fields.startMonth")}
            value={data.startMonthOut}
          />
          <DetailField
            label={t("fields.autoPost")}
            value={
              data.autoPostOut ? t("list.autoPostOn") : t("list.autoPostOff")
            }
          />
        </DetailGrid>

        <RecordTable
          label={t("fields.installments")}
          columns={[
            { id: "installmentIndex", label: t("fields.installmentIndex") },
            { id: "periodMonth", label: t("fields.periodMonth") },
            { id: "postingDate", label: t("fields.postingDate") },
            { id: "amount", label: t("fields.amount") },
            { id: "status", label: t("fields.status") },
          ]}
          rows={data.installments.map((inst) => {
            const statusCell = (
              <StatusPill
                status={inst.status}
                variant="warning"
                label={t(`installmentStatus.${inst.status}`)}
              />
            );
            return {
              id: inst.id,
              cells: {
                installmentIndex: String(inst.installmentIndex),
                periodMonth: inst.periodMonth,
                postingDate: formatDocDate(inst.postingDate, locale),
                amount: formatMoney(inst.amount, data.currency, locale),
                status: statusCell,
              },
            };
          })}
          compact={
            <Div className="flex flex-col gap-2">
              {data.installments.map((inst) => (
                <ListItem
                  key={inst.id}
                  title={`#${inst.installmentIndex} · ${inst.periodMonth}`}
                  subtitle={formatDocDate(inst.postingDate, locale)}
                  meta={formatMoney(inst.amount, data.currency, locale)}
                />
              ))}
            </Div>
          }
        />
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
              <TextFieldWidget fieldName="name" field={children.name} />
              <TextFieldWidget
                fieldName="evidenceReference"
                field={children.evidenceReference}
              />
              <TextFieldWidget
                fieldName="description"
                field={children.description}
              />
              <NumberFieldWidget
                fieldName="totalAmount"
                field={children.totalAmount}
              />
              <TextFieldWidget
                fieldName="startMonth"
                field={children.startMonth}
              />
              <NumberFieldWidget
                fieldName="installmentCount"
                field={children.installmentCount}
              />
            </Div>
            <Div className="flex flex-col gap-1 pt-2">
              <BooleanFieldWidget
                fieldName="autoPost"
                field={children.autoPost}
              />
              <Span className="text-xs text-muted-foreground">
                {t("create.autoPostHint")}
              </Span>
            </Div>
          </SectionGroup>

          <SectionGroup title={t("create.accountsSection")}>
            <Div className="grid gap-3 @md:grid-cols-2">
              <Div className="flex flex-col gap-1">
                <Span className="text-sm font-medium">
                  {t("fields.debitAccountId")}
                </Span>
                <Select
                  value={debitAccountId ?? ""}
                  onValueChange={(value) =>
                    form.setValue("debitAccountId", value, {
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
                  {t("fields.creditAccountId")}
                </Span>
                <Select
                  value={creditAccountId ?? ""}
                  onValueChange={(value) =>
                    form.setValue("creditAccountId", value, {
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

          <SectionGroup title={t("create.previewSection")}>
            {previewPlan ? (
              <Div className="flex flex-col gap-3">
                <Span className="text-sm text-muted-foreground">
                  {t("create.previewTotal", {
                    count: String(previewPlan.length),
                    total: formatMoney(
                      formatCents(previewSumCents),
                      companyCurrency,
                      locale,
                    ),
                  })}
                </Span>
                <RecordTable
                  label={t("create.previewSection")}
                  columns={[
                    {
                      id: "installmentIndex",
                      label: t("fields.installmentIndex"),
                    },
                    { id: "periodMonth", label: t("fields.periodMonth") },
                    { id: "postingDate", label: t("fields.postingDate") },
                    { id: "amount", label: t("fields.amount") },
                  ]}
                  rows={previewPlan.map((item) => ({
                    id: `${item.installmentIndex}:${item.periodMonth}`,
                    cells: {
                      installmentIndex: String(item.installmentIndex),
                      periodMonth: item.periodMonth,
                      postingDate: formatDocDate(item.postingDate, locale),
                      amount: formatMoney(item.amount, companyCurrency, locale),
                    },
                  }))}
                  compact={
                    <Div className="flex flex-col gap-2">
                      {previewPlan.map((item) => (
                        <ListItem
                          key={`${item.installmentIndex}:${item.periodMonth}`}
                          title={`#${item.installmentIndex} · ${item.periodMonth}`}
                          subtitle={formatDocDate(item.postingDate, locale)}
                          meta={formatMoney(
                            item.amount,
                            companyCurrency,
                            locale,
                          )}
                        />
                      ))}
                    </Div>
                  }
                />
              </Div>
            ) : (
              <Span className="text-sm text-muted-foreground">
                {t("create.previewEmpty")}
              </Span>
            )}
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
