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

import draftContextDef from "@/chart-of-accounts/journal/create/context/definition";
import { useToolCompanyId } from "@/companies/_shared/workspace-company-context";
import { DocumentScopePicker } from "@/finance/document-list-ui";

import postInstalmentDef from "../[facilityId]/post-instalment/definition";
import debtListDef from "../list/definition";
import { generateAmortizationSchedule } from "../schedule";
import type definition from "./definition";

const NO_ACCOUNT = "__none__";

export function DebtCreateWidget({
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
  const hasPersisted = Boolean(data?.id && !data.dryRunOut);
  const editing = interactive && !responseOnly && !hasPersisted;
  const toolCompanyId = useToolCompanyId();
  const companyId = form.watch("companyId") ?? toolCompanyId;
  const facilityType = form.watch("facilityType") ?? "BANK_LOAN";
  const amortizationMethod = form.watch("amortizationMethod") ?? "ANNUITY";
  const dayCountBasis = form.watch("dayCountBasis") ?? "30_360";
  const currencyInput = form.watch("currency");
  const principalAmount = form.watch("principalAmount");
  const annualInterestRatePercent =
    form.watch("annualInterestRatePercent") ?? 0;
  const startDate = form.watch("startDate");
  const termMonths = form.watch("termMonths");
  const residualValue = form.watch("residualValue") ?? 0;
  const liabilityAccountId = form.watch("liabilityAccountId");
  const interestExpenseAccountId = form.watch("interestExpenseAccountId");
  const cashAccountId = form.watch("cashAccountId");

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
    if (!form.getValues("startDate")) {
      form.setValue("startDate", new Date().toISOString().slice(0, 10), {
        shouldDirty: false,
      });
    }
    if (!form.getValues("termMonths")) {
      form.setValue("termMonths", 12, { shouldDirty: false });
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
  const effectiveCurrency = (
    currencyInput?.trim() ||
    companyScope?.currency ||
    "EUR"
  ).toUpperCase();
  const canWrite = companyScope ? companyScope.canWrite : true;

  const previewSchedule = useMemo(() => {
    const principalNum = principalAmount;
    const rateNum = annualInterestRatePercent;
    const termNum = termMonths;
    const residualNum = residualValue;
    if (
      !Number.isFinite(principalNum) ||
      principalNum <= 0 ||
      !Number.isFinite(rateNum) ||
      rateNum < 0 ||
      !Number.isInteger(termNum) ||
      termNum < 1 ||
      termNum > 360 ||
      !Number.isFinite(residualNum) ||
      residualNum < 0 ||
      !startDate
    ) {
      return null;
    }
    return generateAmortizationSchedule({
      facilityType,
      amortizationMethod,
      dayCountBasis,
      principalAmount: principalNum,
      annualInterestRatePercent: rateNum,
      startDate,
      termMonths: termNum,
      residualValue: residualNum,
    });
  }, [
    amortizationMethod,
    annualInterestRatePercent,
    dayCountBasis,
    facilityType,
    principalAmount,
    residualValue,
    startDate,
    termMonths,
  ]);

  const openList = (): void => {
    navigation.push(debtListDef.GET, {
      data: companyId ? { companyId } : undefined,
    });
  };

  const openPostFirst = (
    facilityId: string,
    instalmentId: string,
    dueDate: string,
  ): void => {
    if (!companyId) {
      return;
    }
    navigation.push(postInstalmentDef.POST, {
      urlPathParams: { facilityId },
      data: {
        companyId,
        instalmentId,
        postingDate: dueDate,
      },
    });
  };

  if (data && hasPersisted && data.id) {
    const firstInstalment = data.instalments[0];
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
                  {t("create.viewFacilities")}
                </Button>
                {firstInstalment?.id && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      if (data.id && firstInstalment.id) {
                        openPostFirst(
                          data.id,
                          firstInstalment.id,
                          firstInstalment.dueDate,
                        );
                      }
                    }}
                  >
                    {t("create.postFirstAction")}
                  </Button>
                )}
              </Div>
            ) : undefined
          }
        />

        <ResultBanner
          variant="success"
          title={t("create.success")}
          message={t("create.createdNotice", {
            facilityNumber: data.facilityNumber,
            count: String(data.instalments.length),
          })}
        />

        <DetailGrid>
          <DetailField
            label={t("fields.facilityNumber")}
            value={data.facilityNumber}
          />
          <DetailField
            label={t("fields.facilityType")}
            value={t(`facilityType.${data.facilityTypeOut}`)}
          />
          <DetailField label={t("fields.name")} value={data.nameOut} />
          <DetailField
            label={t("fields.lenderName")}
            value={data.lenderNameOut}
          />
          <DetailField
            label={t("fields.principalAmount")}
            value={formatMoney(
              data.principalAmountOut,
              data.currencyOut,
              locale,
            )}
          />
          <DetailField
            label={t("fields.totalInterest")}
            value={formatMoney(data.totalInterest, data.currencyOut, locale)}
          />
          <DetailField
            label={t("fields.totalPayments")}
            value={formatMoney(data.totalPayments, data.currencyOut, locale)}
          />
        </DetailGrid>

        {data.leaseSummary && (
          <Div className="flex flex-col gap-3">
            <ResultBanner
              variant="warning"
              title={t("list.leaseSectionTitle")}
              message={t("list.leaseDraftNotice")}
            />
            <DetailGrid>
              <DetailField
                label={t("fields.presentValue")}
                value={formatMoney(
                  data.leaseSummary.presentValue,
                  data.currencyOut,
                  locale,
                )}
              />
              <DetailField
                label={t("fields.initialRouAsset")}
                value={formatMoney(
                  data.leaseSummary.initialRouAsset,
                  data.currencyOut,
                  locale,
                )}
              />
              <DetailField
                label={t("fields.monthlyRouAmortization")}
                value={formatMoney(
                  data.leaseSummary.monthlyRouAmortization,
                  data.currencyOut,
                  locale,
                )}
              />
            </DetailGrid>
          </Div>
        )}

        <RecordTable
          label={t("fields.instalments")}
          columns={[
            { id: "instalmentNumber", label: t("fields.instalmentNumber") },
            { id: "dueDate", label: t("fields.dueDate") },
            { id: "openingBalance", label: t("fields.openingBalance") },
            { id: "principalPayment", label: t("fields.principalPayment") },
            { id: "interestPayment", label: t("fields.interestPayment") },
            { id: "totalPayment", label: t("fields.totalPayment") },
            { id: "closingBalance", label: t("fields.closingBalance") },
            { id: "status", label: t("fields.status") },
          ]}
          rows={data.instalments.map((inst) => {
            const statusCell = (
              <StatusPill
                status={inst.status}
                variant="warning"
                label={t(`instalmentStatus.${inst.status}`)}
              />
            );
            return {
              id: inst.id ?? String(inst.instalmentNumber),
              cells: {
                instalmentNumber: String(inst.instalmentNumber),
                dueDate: formatDocDate(inst.dueDate, locale),
                openingBalance: formatMoney(
                  inst.openingBalance,
                  data.currencyOut,
                  locale,
                ),
                principalPayment: formatMoney(
                  inst.principalPayment,
                  data.currencyOut,
                  locale,
                ),
                interestPayment: formatMoney(
                  inst.interestPayment,
                  data.currencyOut,
                  locale,
                ),
                totalPayment: formatMoney(
                  inst.totalPayment,
                  data.currencyOut,
                  locale,
                ),
                closingBalance: formatMoney(
                  inst.closingBalance,
                  data.currencyOut,
                  locale,
                ),
                status: statusCell,
              },
            };
          })}
          compact={
            <Div className="flex flex-col gap-2">
              {data.instalments.map((inst) => (
                <ListItem
                  key={inst.id ?? String(inst.instalmentNumber)}
                  title={`#${inst.instalmentNumber} · ${formatDocDate(inst.dueDate, locale)}`}
                  subtitle={`${t("fields.principalPayment")}: ${formatMoney(inst.principalPayment, data.currencyOut, locale)}`}
                  meta={formatMoney(
                    inst.totalPayment,
                    data.currencyOut,
                    locale,
                  )}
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

      {data?.dryRunOut && (
        <ResultBanner
          variant="info"
          title={t("create.previewSuccess")}
          message={t("create.previewNotice", {
            count: String(data.instalments.length),
          })}
        />
      )}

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
              <SelectFieldWidget
                fieldName="facilityType"
                field={children.facilityType}
              />
              <SelectFieldWidget
                fieldName="amortizationMethod"
                field={children.amortizationMethod}
              />
              <SelectFieldWidget
                fieldName="dayCountBasis"
                field={children.dayCountBasis}
              />
              <TextFieldWidget fieldName="name" field={children.name} />
              <TextFieldWidget
                fieldName="lenderName"
                field={children.lenderName}
              />
              <TextFieldWidget fieldName="currency" field={children.currency} />
              <NumberFieldWidget
                fieldName="principalAmount"
                field={children.principalAmount}
              />
              <NumberFieldWidget
                fieldName="annualInterestRatePercent"
                field={children.annualInterestRatePercent}
              />
              <TextFieldWidget
                fieldName="startDate"
                field={children.startDate}
              />
              <NumberFieldWidget
                fieldName="termMonths"
                field={children.termMonths}
              />
              <NumberFieldWidget
                fieldName="residualValue"
                field={children.residualValue}
              />
            </Div>
            <Div className="pt-2">
              <BooleanFieldWidget fieldName="dryRun" field={children.dryRun} />
            </Div>
          </SectionGroup>

          <SectionGroup
            title={t("create.accountsSection")}
            subtitle={t("create.accountsHint")}
          >
            <Div className="grid gap-3 @md:grid-cols-3">
              <Div className="flex flex-col gap-1">
                <Span className="text-sm font-medium">
                  {t("fields.liabilityAccountId")}
                </Span>
                <Select
                  value={liabilityAccountId ?? NO_ACCOUNT}
                  onValueChange={(value) =>
                    form.setValue(
                      "liabilityAccountId",
                      value === NO_ACCOUNT ? undefined : value,
                      { shouldDirty: true, shouldValidate: true },
                    )
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("create.selectAccount")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_ACCOUNT}>
                      {t("create.noAccountSelected")}
                    </SelectItem>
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
                  {t("fields.interestExpenseAccountId")}
                </Span>
                <Select
                  value={interestExpenseAccountId ?? NO_ACCOUNT}
                  onValueChange={(value) =>
                    form.setValue(
                      "interestExpenseAccountId",
                      value === NO_ACCOUNT ? undefined : value,
                      { shouldDirty: true, shouldValidate: true },
                    )
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("create.selectAccount")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_ACCOUNT}>
                      {t("create.noAccountSelected")}
                    </SelectItem>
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
                  {t("fields.cashAccountId")}
                </Span>
                <Select
                  value={cashAccountId ?? NO_ACCOUNT}
                  onValueChange={(value) =>
                    form.setValue(
                      "cashAccountId",
                      value === NO_ACCOUNT ? undefined : value,
                      { shouldDirty: true, shouldValidate: true },
                    )
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("create.selectAccount")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_ACCOUNT}>
                      {t("create.noAccountSelected")}
                    </SelectItem>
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
            {previewSchedule ? (
              <Div className="flex flex-col gap-3">
                <Span className="text-sm text-muted-foreground">
                  {t("create.previewSummary", {
                    count: String(previewSchedule.instalments.length),
                    principal: formatMoney(
                      previewSchedule.totalPrincipal,
                      effectiveCurrency,
                      locale,
                    ),
                    interest: formatMoney(
                      previewSchedule.totalInterest,
                      effectiveCurrency,
                      locale,
                    ),
                    total: formatMoney(
                      previewSchedule.totalPayments,
                      effectiveCurrency,
                      locale,
                    ),
                  })}
                </Span>

                {previewSchedule.leaseSummary && (
                  <ResultBanner
                    variant="warning"
                    title={t("list.leaseSectionTitle")}
                    message={t("list.leaseDraftNotice")}
                  />
                )}

                <RecordTable
                  label={t("create.previewSection")}
                  columns={[
                    {
                      id: "instalmentNumber",
                      label: t("fields.instalmentNumber"),
                    },
                    { id: "dueDate", label: t("fields.dueDate") },
                    { id: "openingBalance", label: t("fields.openingBalance") },
                    {
                      id: "principalPayment",
                      label: t("fields.principalPayment"),
                    },
                    {
                      id: "interestPayment",
                      label: t("fields.interestPayment"),
                    },
                    { id: "totalPayment", label: t("fields.totalPayment") },
                    { id: "closingBalance", label: t("fields.closingBalance") },
                  ]}
                  rows={previewSchedule.instalments.map((item) => ({
                    id: `${item.instalmentNumber}:${item.dueDate}`,
                    cells: {
                      instalmentNumber: String(item.instalmentNumber),
                      dueDate: formatDocDate(item.dueDate, locale),
                      openingBalance: formatMoney(
                        item.openingBalance,
                        effectiveCurrency,
                        locale,
                      ),
                      principalPayment: formatMoney(
                        item.principalPayment,
                        effectiveCurrency,
                        locale,
                      ),
                      interestPayment: formatMoney(
                        item.interestPayment,
                        effectiveCurrency,
                        locale,
                      ),
                      totalPayment: formatMoney(
                        item.totalPayment,
                        effectiveCurrency,
                        locale,
                      ),
                      closingBalance: formatMoney(
                        item.closingBalance,
                        effectiveCurrency,
                        locale,
                      ),
                    },
                  }))}
                  compact={
                    <Div className="flex flex-col gap-2">
                      {previewSchedule.instalments.map((item) => (
                        <ListItem
                          key={`${item.instalmentNumber}:${item.dueDate}`}
                          title={`#${item.instalmentNumber} · ${formatDocDate(item.dueDate, locale)}`}
                          subtitle={`${t("fields.principalPayment")}: ${formatMoney(item.principalPayment, effectiveCurrency, locale)}`}
                          meta={formatMoney(
                            item.totalPayment,
                            effectiveCurrency,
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
