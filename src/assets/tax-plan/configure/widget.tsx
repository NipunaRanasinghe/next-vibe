"use client";

import { Button } from "next-vibe/ui/components/button";
import { DetailField, DetailGrid } from "next-vibe/ui/components/detail-grid";
import { Div } from "next-vibe/ui/components/div";
import { ChevronLeft } from "next-vibe/ui/components/icons/ChevronLeft";
import { Input } from "next-vibe/ui/components/input";
import { RecordTable } from "next-vibe/ui/components/record-table";
import { ResultBanner } from "next-vibe/ui/components/result-banner";
import { SectionGroup } from "next-vibe/ui/components/section-group";
import { Span } from "next-vibe/ui/components/span";
import { StatusPill } from "next-vibe/ui/components/status-pill";
import { WidgetHeader } from "next-vibe/ui/components/widget-header";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import { formatMoney } from "next-vibe/unified-ui/_shared/format-money";
import {
  useWidgetForm,
  useWidgetIsInteractive,
  useWidgetLocale,
  useWidgetNavigation,
  useWidgetResponseOnly,
  useWidgetTranslation,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { EntityPickerFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/entity-picker-field/widget";
import { NumberFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/number-field/widget";
import { SelectFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/select-field/widget";
import { TextareaFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/textarea-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import { type JSX, useEffect, useMemo, useState } from "react";

import { useToolCompanyId } from "@/companies/_shared/workspace-company-context";

import {
  computeTaxDepreciationSchedule,
  defaultUsefulLifeForGroup,
  validateTaxProfileConfig,
} from "../calculator";
import { TAX_DEPRECIATION_DISCLAIMER } from "../enum";
import listDef from "../list/definition";
import type definition from "./definition";

function parseInterruptedYearsText(raw: string): number[] {
  const years: number[] = [];
  for (const part of raw.split(/[,\s]+/u)) {
    const trimmed = part.trim();
    if (!trimmed) {
      continue;
    }
    const parsed = Number.parseInt(trimmed, 10);
    if (Number.isSafeInteger(parsed)) {
      years.push(parsed);
    }
  }
  return years;
}

export function AssetTaxPlanConfigureWidget({
  field: { children },
}: {
  field: typeof definition.POST.fields;
}): JSX.Element {
  const data = useWidgetValue<typeof definition.POST>();
  const form = useWidgetForm<typeof definition.POST>();
  const navigation = useWidgetNavigation();
  const t = useWidgetTranslation<typeof definition.POST>();
  const locale = useWidgetLocale();
  const interactive = useWidgetIsInteractive();
  const responseOnly = useWidgetResponseOnly();
  const editing = interactive && !responseOnly && !data?.id;
  const toolCompanyId = useToolCompanyId();

  const [defaultStartYear] = useState<number>(() =>
    new Date().getUTCFullYear(),
  );

  const companyId = form?.watch("companyId") ?? toolCompanyId;
  const countryProfile = form?.watch("countryProfile") ?? "SK";
  const taxGroup = form?.watch("taxGroup") ?? "GROUP_1";
  const usefulLifeYears = form?.watch("usefulLifeYears");
  const taxMethod = form?.watch("taxMethod") ?? "STRAIGHT_LINE";
  const taxCostBasisCents = form?.watch("taxCostBasisCents") ?? 0;
  const taxStartYear = form?.watch("taxStartYear") ?? defaultStartYear;
  const taxStartMonth = form?.watch("taxStartMonth") ?? 1;
  const watchedInterruptedYears = form?.watch("interruptedYears");
  const interruptedYears = useMemo(
    () =>
      Array.isArray(watchedInterruptedYears)
        ? watchedInterruptedYears
        : typeof watchedInterruptedYears === "string"
          ? parseInterruptedYearsText(watchedInterruptedYears)
          : [],
    [watchedInterruptedYears],
  );

  const [interruptedText, setInterruptedText] = useState<string>(() =>
    interruptedYears.join(", "),
  );

  useEffect(() => {
    if (!editing || !form || !toolCompanyId) {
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
    if (!editing || !form) {
      return;
    }
    const groupDefault = defaultUsefulLifeForGroup(taxGroup);
    if (groupDefault !== null && countryProfile === "SK") {
      if (form.getValues("usefulLifeYears") !== groupDefault) {
        form.setValue("usefulLifeYears", groupDefault, { shouldDirty: false });
      }
    }
  }, [countryProfile, editing, form, taxGroup]);

  const previewSchedule = useMemo(() => {
    if (taxCostBasisCents <= 0) {
      return null;
    }
    const validation = validateTaxProfileConfig({
      countryProfile,
      taxGroup,
      usefulLifeYears:
        typeof usefulLifeYears === "number" ? usefulLifeYears : undefined,
      taxMethod,
      taxCostBasisCents,
      taxStartYear,
      taxStartMonth,
      interruptedYears,
    });
    if (!validation.valid) {
      return null;
    }
    return computeTaxDepreciationSchedule({
      countryProfile,
      taxGroup,
      usefulLifeYears: validation.resolvedUsefulLifeYears,
      taxMethod,
      taxCostBasisCents,
      taxStartYear,
      taxStartMonth,
      interruptedYears: validation.normalizedInterruptedYears,
    });
  }, [
    countryProfile,
    interruptedYears,
    taxCostBasisCents,
    taxGroup,
    taxMethod,
    taxStartMonth,
    taxStartYear,
    usefulLifeYears,
  ]);

  const savedRows = (data?.schedule ?? []).map((row) => {
    const yearCell = <Span className="font-mono">{row.calendarYear}</Span>;
    const statusCell = (
      <StatusPill
        status={row.isInterrupted ? "INTERRUPTED" : "ACTIVE"}
        variant={row.isInterrupted ? "warning" : "success"}
        label={t(row.isInterrupted ? "status.INTERRUPTED" : "status.ACTIVE")}
      />
    );
    const savedCurrency = data?.currency ?? "EUR";
    return {
      id: `saved-${row.calendarYear}`,
      cells: {
        year: yearCell,
        openingValue: formatMoney(
          row.openingTaxValueCents / 100,
          savedCurrency,
          locale,
        ),
        taxCharge: formatMoney(row.taxChargeCents / 100, savedCurrency, locale),
        closingValue: formatMoney(
          row.closingTaxValueCents / 100,
          savedCurrency,
          locale,
        ),
        status: statusCell,
      },
    };
  });

  const previewRows = (previewSchedule?.rows ?? []).map((row) => {
    const yearCell = <Span className="font-mono">{row.calendarYear}</Span>;
    const statusCell = (
      <StatusPill
        status={row.isInterrupted ? "INTERRUPTED" : "ACTIVE"}
        variant={row.isInterrupted ? "warning" : "success"}
        label={t(row.isInterrupted ? "status.INTERRUPTED" : "status.ACTIVE")}
      />
    );
    return {
      id: `preview-${row.calendarYear}`,
      cells: {
        year: yearCell,
        openingValue: formatMoney(
          row.openingTaxValueCents / 100,
          "EUR",
          locale,
        ),
        taxCharge: formatMoney(row.taxChargeCents / 100, "EUR", locale),
        closingValue: formatMoney(
          row.closingTaxValueCents / 100,
          "EUR",
          locale,
        ),
        status: statusCell,
      },
    };
  });

  return (
    <WidgetShell layout="page">
      <WidgetHeader
        size="page"
        title={t("configure.title")}
        subtitle={t("configure.description")}
        backButton={
          interactive && !responseOnly && navigation.canGoBack ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => navigation.pop()}
            >
              <ChevronLeft className="h-4 w-4" />
              {t("list.back")}
            </Button>
          ) : undefined
        }
        actions={
          interactive && !responseOnly ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                navigation.push(listDef.GET, {
                  data: companyId ? { companyId } : undefined,
                })
              }
            >
              {t("configure.viewListAction")}
            </Button>
          ) : undefined
        }
      />

      <ResultBanner
        variant="warning"
        title={t("list.disclaimerTitle")}
        message={data?.disclaimer ?? TAX_DEPRECIATION_DISCLAIMER}
      />

      <FormAlertWidget field={{}} />

      {data?.id && (
        <SectionGroup title={t("configure.savedTitle")}>
          <DetailGrid>
            <DetailField
              label={t("fields.assetId")}
              value={`${data.inventoryNumber} · ${data.assetName}`}
            />
            <DetailField
              label={t("fields.countryProfile")}
              value={t(`country.${data.countryProfileOut}`)}
            />
            <DetailField
              label={t("fields.taxGroup")}
              value={t(`group.${data.taxGroupOut}`)}
            />
            <DetailField
              label={t("fields.taxMethod")}
              value={t(`method.${data.taxMethodOut}`)}
            />
            <DetailField
              label={t("fields.usefulLifeYears")}
              value={String(data.usefulLifeYearsOut)}
            />
            <DetailField
              label={t("fields.taxCostBasisCents")}
              value={formatMoney(
                data.taxCostBasisCentsOut / 100,
                data.currency,
                locale,
              )}
            />
          </DetailGrid>

          <RecordTable
            label={t("configure.savedTitle")}
            compact={null}
            columns={[
              { id: "year", label: t("list.scheduleColumns.year") },
              {
                id: "openingValue",
                label: t("list.scheduleColumns.openingValue"),
                numeric: true,
              },
              {
                id: "taxCharge",
                label: t("list.scheduleColumns.taxCharge"),
                numeric: true,
              },
              {
                id: "closingValue",
                label: t("list.scheduleColumns.closingValue"),
                numeric: true,
              },
              { id: "status", label: t("list.scheduleColumns.status") },
            ]}
            rows={savedRows}
          />
        </SectionGroup>
      )}

      {editing && form && (
        <Div className="flex flex-col gap-4 @lg:max-w-2xl">
          {!toolCompanyId && (
            <EntityPickerFieldWidget
              fieldName="companyId"
              field={children.companyId}
            />
          )}

          {companyId && (
            <EntityPickerFieldWidget
              fieldName="assetId"
              field={children.assetId}
              listData={{ companyId }}
            />
          )}

          <Div className="grid grid-cols-1 gap-3 @md:grid-cols-2">
            <SelectFieldWidget
              fieldName="countryProfile"
              field={children.countryProfile}
            />
            <SelectFieldWidget fieldName="taxGroup" field={children.taxGroup} />
          </Div>

          <Div className="grid grid-cols-1 gap-3 @md:grid-cols-2">
            <SelectFieldWidget
              fieldName="taxMethod"
              field={children.taxMethod}
            />
            <NumberFieldWidget
              fieldName="usefulLifeYears"
              field={children.usefulLifeYears}
            />
          </Div>

          <Div className="grid grid-cols-1 gap-3 @md:grid-cols-3">
            <NumberFieldWidget
              fieldName="taxCostBasisCents"
              field={children.taxCostBasisCents}
            />
            <NumberFieldWidget
              fieldName="taxStartYear"
              field={children.taxStartYear}
            />
            <NumberFieldWidget
              fieldName="taxStartMonth"
              field={children.taxStartMonth}
            />
          </Div>

          <Div className="flex flex-col gap-1.5">
            <Span className="text-sm font-medium">
              {t("fields.interruptedYears")}
            </Span>
            <Input
              value={interruptedText}
              placeholder={t("placeholders.interruptedYears")}
              onChange={(event) => {
                const raw = event.target.value;
                setInterruptedText(raw);
                form.setValue(
                  "interruptedYears",
                  parseInterruptedYearsText(raw),
                  { shouldDirty: true, shouldValidate: true },
                );
              }}
            />
            <Span className="text-xs text-muted-foreground">
              {t("configure.interruptedYearsHelp")}
            </Span>
          </Div>

          <TextareaFieldWidget fieldName="notes" field={children.notes} />

          {previewRows.length > 0 && (
            <SectionGroup title={t("configure.previewTitle")}>
              <RecordTable
                label={t("configure.previewTitle")}
                compact={null}
                columns={[
                  { id: "year", label: t("list.scheduleColumns.year") },
                  {
                    id: "openingValue",
                    label: t("list.scheduleColumns.openingValue"),
                    numeric: true,
                  },
                  {
                    id: "taxCharge",
                    label: t("list.scheduleColumns.taxCharge"),
                    numeric: true,
                  },
                  {
                    id: "closingValue",
                    label: t("list.scheduleColumns.closingValue"),
                    numeric: true,
                  },
                  { id: "status", label: t("list.scheduleColumns.status") },
                ]}
                rows={previewRows}
              />
            </SectionGroup>
          )}

          <SubmitButtonWidget<typeof definition.POST>
            field={{ text: "configure.submitAction" }}
          />
        </Div>
      )}
    </WidgetShell>
  );
}
