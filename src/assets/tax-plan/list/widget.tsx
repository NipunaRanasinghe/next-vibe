"use client";

import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { EmptyBlock } from "next-vibe/ui/components/empty-block";
import { ChevronLeft } from "next-vibe/ui/components/icons/ChevronLeft";
import { Scale } from "next-vibe/ui/components/icons/Scale";
import { Settings } from "next-vibe/ui/components/icons/Settings";
import { MetricCard } from "next-vibe/ui/components/metric-card";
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
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { type JSX, useEffect, useState } from "react";

import { useToolCompanyId } from "@/companies/_shared/workspace-company-context";

import lifecycleListDef from "../../lifecycle/list/definition";
import configureDef from "../configure/definition";
import type { TaxAdjustmentType } from "../enum";
import type definition from "./definition";

const ADJUSTMENT_VARIANT: Record<
  TaxAdjustmentType,
  "warning" | "success" | "muted"
> = {
  ADD_BACK: "warning",
  DEDUCTION: "success",
  NEUTRAL: "muted",
};

function adjustmentVariant(
  type: TaxAdjustmentType,
): "warning" | "success" | "muted" {
  return ADJUSTMENT_VARIANT[type];
}

export function AssetTaxPlanListWidget({
  field: { children },
}: {
  field: typeof definition.GET.fields;
}): JSX.Element {
  const data = useWidgetValue<typeof definition.GET>();
  const form = useWidgetForm<typeof definition.GET>();
  const navigation = useWidgetNavigation();
  const t = useWidgetTranslation<typeof definition.GET>();
  const locale = useWidgetLocale();
  const interactive = useWidgetIsInteractive();
  const responseOnly = useWidgetResponseOnly();
  const showActions = interactive && !responseOnly;
  const toolCompanyId = useToolCompanyId();
  const companyId = form?.watch("companyId") ?? toolCompanyId;
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);

  useEffect(() => {
    if (!showActions || !form || !toolCompanyId) {
      return;
    }
    if (form.getValues("companyId") !== toolCompanyId) {
      form.setValue("companyId", toolCompanyId, {
        shouldDirty: false,
        shouldValidate: true,
      });
    }
  }, [form, showActions, toolCompanyId]);

  const scoped =
    data && (companyId ?? data.scopeCompanyId) === data.scopeCompanyId
      ? data
      : undefined;
  const assets = scoped?.assets ?? [];
  const currency = scoped?.currency ?? "EUR";
  const summary = scoped?.reconciliationSummary;

  const activeAsset =
    assets.find((item) => item.assetId === selectedAssetId) ??
    assets.find((item) => item.profile !== null) ??
    assets[0] ??
    null;

  const reconciliationRows = assets.map((item) => {
    const assetCell = (
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-auto flex-col items-start px-0 text-left"
        onClick={() => setSelectedAssetId(item.assetId)}
      >
        <Span className="font-mono text-xs text-muted-foreground">
          {item.inventoryNumber}
        </Span>
        <Span className="font-medium">{item.assetName}</Span>
      </Button>
    );
    const profileCell = item.profile ? (
      <Div className="flex flex-col gap-0.5">
        <Span className="text-sm font-medium">
          {t(`group.${item.profile.taxGroup}`)}
        </Span>
        <Span className="text-xs text-muted-foreground">
          {`${t(`method.${item.profile.taxMethod}`)} · ${item.profile.countryProfile}`}
        </Span>
      </Div>
    ) : (
      <StatusPill
        status="UNCONFIGURED"
        variant="muted"
        label={t("status.UNCONFIGURED")}
      />
    );
    const bookChargeCell = (
      <Div className="flex flex-col items-end">
        <Span>
          {formatMoney(
            item.reconciliation.annualBookDepreciationCents / 100,
            item.currency,
            locale,
          )}
        </Span>
        <Span className="text-xs text-muted-foreground">
          {t(`bookSource.${item.reconciliation.bookSource}`)}
        </Span>
      </Div>
    );
    const adjustmentCell = (
      <StatusPill
        status={item.reconciliation.adjustmentType}
        variant={adjustmentVariant(item.reconciliation.adjustmentType)}
        label={t(`adjustment.${item.reconciliation.adjustmentType}`)}
      />
    );
    const actionsCell =
      showActions && scoped?.canWrite !== false ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            navigation.push(configureDef.POST, {
              data: {
                companyId: scoped?.scopeCompanyId ?? companyId,
                assetId: item.assetId,
                countryProfile:
                  item.profile?.countryProfile ??
                  scoped?.companyCountryProfile ??
                  "SK",
                taxGroup: item.profile?.taxGroup ?? "GROUP_1",
                usefulLifeYears: item.profile?.usefulLifeYears,
                taxMethod: item.profile?.taxMethod ?? "STRAIGHT_LINE",
                taxCostBasisCents:
                  item.profile?.taxCostBasisCents ?? item.acquisitionCostCents,
                taxStartYear:
                  item.profile?.taxStartYear ??
                  Number(item.acquiredOn.slice(0, 4)),
                taxStartMonth:
                  item.profile?.taxStartMonth ??
                  Number(item.acquiredOn.slice(5, 7)),
                interruptedYears: item.profile?.interruptedYears ?? [],
                notes: item.profile?.notes ?? undefined,
              },
            })
          }
        >
          <Settings className="mr-1 h-3.5 w-3.5" />
          {t("list.configureAction")}
        </Button>
      ) : (
        <Span className="text-xs text-muted-foreground">—</Span>
      );

    return {
      id: item.assetId,
      cells: {
        asset: assetCell,
        profile: profileCell,
        bookCharge: bookChargeCell,
        taxCharge: formatMoney(
          item.reconciliation.annualTaxDepreciationCents / 100,
          item.currency,
          locale,
        ),
        delta: formatMoney(
          item.reconciliation.bookMinusTaxDeltaCents / 100,
          item.currency,
          locale,
        ),
        adjustment: adjustmentCell,
        actions: actionsCell,
      },
    };
  });

  const scheduleRows = (activeAsset?.schedule ?? []).map((row) => {
    const yearCell = (
      <Span className="font-mono font-medium">{row.calendarYear}</Span>
    );
    const statusCell = (
      <StatusPill
        status={row.isInterrupted ? "INTERRUPTED" : "ACTIVE"}
        variant={row.isInterrupted ? "warning" : "success"}
        label={t(row.isInterrupted ? "status.INTERRUPTED" : "status.ACTIVE")}
      />
    );
    const assetCurrency = activeAsset?.currency ?? currency;

    return {
      id: `${activeAsset?.assetId ?? "asset"}-${row.calendarYear}`,
      cells: {
        year: yearCell,
        activeYear:
          row.activeYearNumber === null ? "—" : String(row.activeYearNumber),
        openingValue: formatMoney(
          row.openingTaxValueCents / 100,
          assetCurrency,
          locale,
        ),
        improvement: formatMoney(
          row.improvementCents / 100,
          assetCurrency,
          locale,
        ),
        taxCharge: formatMoney(row.taxChargeCents / 100, assetCurrency, locale),
        accumulated: formatMoney(
          row.accumulatedTaxDepreciationCents / 100,
          assetCurrency,
          locale,
        ),
        closingValue: formatMoney(
          row.closingTaxValueCents / 100,
          assetCurrency,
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
        title={t("list.title")}
        subtitle={t("list.description")}
        backButton={
          showActions && navigation.canGoBack ? (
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
          showActions ? (
            <Div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  navigation.push(lifecycleListDef.GET, {
                    data: companyId ? { companyId } : undefined,
                  })
                }
              >
                {t("list.lifecycleAction")}
              </Button>
              {scoped?.canWrite !== false && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    navigation.push(configureDef.POST, {
                      data: companyId ? { companyId } : undefined,
                    })
                  }
                >
                  <Settings className="mr-1 h-4 w-4" />
                  {t("list.configureAction")}
                </Button>
              )}
            </Div>
          ) : undefined
        }
      />

      <ResultBanner
        variant="warning"
        title={t("list.disclaimerTitle")}
        message={
          scoped?.disclaimer ?? t("status.DRAFT_NEEDS_ACCOUNTANT_REVIEW")
        }
      />

      <FormAlertWidget field={{}} />

      {showActions && form && (
        <Div className="flex flex-wrap items-end gap-3">
          {!toolCompanyId && (
            <Div className="min-w-60">
              <EntityPickerFieldWidget
                fieldName="companyId"
                field={children.companyId}
              />
            </Div>
          )}
          <Div className="w-36">
            <NumberFieldWidget
              fieldName="fiscalYear"
              field={children.fiscalYear}
            />
          </Div>
        </Div>
      )}

      <Div className="grid grid-cols-1 gap-3 @md:grid-cols-4">
        <MetricCard
          label={t("list.metrics.totalBook")}
          value={formatMoney(
            (summary?.totalBookDepreciationCents ?? 0) / 100,
            currency,
            locale,
          )}
        />
        <MetricCard
          label={t("list.metrics.totalTax")}
          value={formatMoney(
            (summary?.totalTaxDepreciationCents ?? 0) / 100,
            currency,
            locale,
          )}
        />
        <MetricCard
          label={t("list.metrics.netDelta")}
          value={formatMoney(
            (summary?.totalBookMinusTaxDeltaCents ?? 0) / 100,
            currency,
            locale,
          )}
        />
        <MetricCard
          label={t("list.metrics.configured")}
          value={`${summary?.configuredAssets ?? 0} / ${summary?.totalAssets ?? 0}`}
        />
      </Div>

      <SectionGroup title={t("list.reconciliationTitle")}>
        {reconciliationRows.length === 0 ? (
          <EmptyBlock
            icon={<Scale className="h-6 w-6 text-muted-foreground" />}
            title={t("list.emptyTitle")}
            message={t("list.emptyDescription")}
          />
        ) : (
          <RecordTable
            label={t("list.reconciliationTitle")}
            compact={null}
            columns={[
              { id: "asset", label: t("list.columns.asset") },
              { id: "profile", label: t("list.columns.profile") },
              {
                id: "bookCharge",
                label: t("list.columns.bookCharge"),
                numeric: true,
              },
              {
                id: "taxCharge",
                label: t("list.columns.taxCharge"),
                numeric: true,
              },
              { id: "delta", label: t("list.columns.delta"), numeric: true },
              { id: "adjustment", label: t("list.columns.adjustment") },
              { id: "actions", label: t("list.columns.actions") },
            ]}
            rows={reconciliationRows}
          />
        )}
      </SectionGroup>

      {activeAsset && (
        <SectionGroup
          title={`${t("list.scheduleTitle")} · ${activeAsset.inventoryNumber} ${activeAsset.assetName}`}
        >
          {scheduleRows.length === 0 ? (
            <ResultBanner
              variant="info"
              title={t("status.UNCONFIGURED")}
              message={t("list.noProfileYet")}
            />
          ) : (
            <RecordTable
              label={t("list.scheduleTitle")}
              compact={null}
              columns={[
                { id: "year", label: t("list.scheduleColumns.year") },
                {
                  id: "activeYear",
                  label: t("list.scheduleColumns.activeYear"),
                },
                {
                  id: "openingValue",
                  label: t("list.scheduleColumns.openingValue"),
                  numeric: true,
                },
                {
                  id: "improvement",
                  label: t("list.scheduleColumns.improvement"),
                  numeric: true,
                },
                {
                  id: "taxCharge",
                  label: t("list.scheduleColumns.taxCharge"),
                  numeric: true,
                },
                {
                  id: "accumulated",
                  label: t("list.scheduleColumns.accumulated"),
                  numeric: true,
                },
                {
                  id: "closingValue",
                  label: t("list.scheduleColumns.closingValue"),
                  numeric: true,
                },
                { id: "status", label: t("list.scheduleColumns.status") },
              ]}
              rows={scheduleRows}
            />
          )}
        </SectionGroup>
      )}
    </WidgetShell>
  );
}
