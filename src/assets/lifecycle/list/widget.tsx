"use client";

import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { EmptyBlock } from "next-vibe/ui/components/empty-block";
import { ChevronLeft } from "next-vibe/ui/components/icons/ChevronLeft";
import { Layers } from "next-vibe/ui/components/icons/Layers";
import { Plus } from "next-vibe/ui/components/icons/Plus";
import { MetricCard } from "next-vibe/ui/components/metric-card";
import { RecordTable } from "next-vibe/ui/components/record-table";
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
  useWidgetNavigation,
  useWidgetResponseOnly,
  useWidgetTranslation,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { EntityPickerFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/entity-picker-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { type JSX, useEffect } from "react";

import journalEntryGetDef from "@/chart-of-accounts/journal/[entryId]/get/definition";
import { useToolCompanyId } from "@/companies/_shared/workspace-company-context";

import taxPlanListDef from "../../tax-plan/list/definition";
import {
  ASSET_LIFECYCLE_EVENT_TYPES,
  type AssetLifecycleEventType,
} from "../enum";
import postDef from "../post/definition";
import type definition from "./definition";

const ALL_FILTER = "__all__";

function isEventType(value: string): value is AssetLifecycleEventType {
  return ASSET_LIFECYCLE_EVENT_TYPES.some((item) => item === value);
}

const EVENT_PILL_VARIANT: Record<
  AssetLifecycleEventType,
  "info" | "success" | "warning" | "muted"
> = {
  ACQUISITION_POST: "info",
  TECHNICAL_IMPROVEMENT: "success",
  DISPOSAL_SALE: "warning",
  DISPOSAL_SCRAP: "muted",
  LOW_VALUE_EXPENSE: "muted",
};

function eventPillVariant(
  eventType: AssetLifecycleEventType,
): "info" | "success" | "warning" | "muted" {
  return EVENT_PILL_VARIANT[eventType];
}

export function AssetLifecycleListWidget({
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
  const eventType = form?.watch("eventType");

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
  const events = scoped?.events ?? [];
  const currency = scoped?.currency ?? "EUR";

  const capitalizedCents = events
    .filter(
      (ev) =>
        ev.eventType === "ACQUISITION_POST" ||
        ev.eventType === "TECHNICAL_IMPROVEMENT",
    )
    .reduce((sum, ev) => sum + ev.amountCents, 0);

  const disposalNetGainLossCents = events
    .filter(
      (ev) =>
        ev.eventType === "DISPOSAL_SALE" || ev.eventType === "DISPOSAL_SCRAP",
    )
    .reduce((sum, ev) => sum + ev.gainOrLossCents, 0);

  const rows = events.map((ev) => {
    const assetCell = (
      <Div className="flex flex-col">
        <Span className="font-mono text-xs text-muted-foreground">
          {ev.inventoryNumber}
        </Span>
        <Span className="font-medium">{ev.assetName}</Span>
      </Div>
    );
    const eventTypeCell = (
      <StatusPill
        status={ev.eventType}
        variant={eventPillVariant(ev.eventType)}
        label={t(`eventType.${ev.eventType}`)}
      />
    );
    const journalEntryCell = showActions ? (
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-auto px-0 font-mono"
        onClick={() =>
          navigation.push(journalEntryGetDef.GET, {
            urlPathParams: { entryId: ev.journalEntryId },
          })
        }
      >
        {ev.journalEntryNumber}
      </Button>
    ) : (
      <Span className="font-mono">{ev.journalEntryNumber}</Span>
    );

    return {
      id: ev.id,
      cells: {
        eventDate: formatDocDate(ev.eventDate, locale),
        asset: assetCell,
        eventType: eventTypeCell,
        amount: formatMoney(ev.amountCents / 100, ev.currency, locale),
        nbv: formatMoney(ev.netBookValueCents / 100, ev.currency, locale),
        gainLoss: formatMoney(ev.gainOrLossCents / 100, ev.currency, locale),
        journalEntry: journalEntryCell,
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
                  navigation.push(taxPlanListDef.GET, {
                    data: companyId ? { companyId } : undefined,
                  })
                }
              >
                {t("list.taxPlanAction")}
              </Button>
              {scoped?.canWrite !== false && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    navigation.push(postDef.POST, {
                      data: companyId ? { companyId } : undefined,
                    })
                  }
                >
                  <Plus className="mr-1 h-4 w-4" />
                  {t("list.postAction")}
                </Button>
              )}
            </Div>
          ) : undefined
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
          <Div className="min-w-56">
            <Select
              value={eventType ?? ALL_FILTER}
              onValueChange={(value) => {
                form.setValue(
                  "eventType",
                  value === ALL_FILTER || !isEventType(value)
                    ? undefined
                    : value,
                  { shouldDirty: true, shouldValidate: true },
                );
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder={t("list.allEvents")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_FILTER}>
                  {t("list.allEvents")}
                </SelectItem>
                {ASSET_LIFECYCLE_EVENT_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {t(`eventType.${type}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Div>
        </Div>
      )}

      <Div className="grid grid-cols-1 gap-3 @md:grid-cols-3">
        <MetricCard
          label={t("list.metrics.totalEvents")}
          value={String(scoped?.total ?? 0)}
        />
        <MetricCard
          label={t("list.metrics.capitalizedTotal")}
          value={formatMoney(capitalizedCents / 100, currency, locale)}
        />
        <MetricCard
          label={t("list.metrics.disposalNetGainLoss")}
          value={formatMoney(disposalNetGainLossCents / 100, currency, locale)}
        />
      </Div>

      <SectionGroup title={t("list.title")}>
        {rows.length === 0 ? (
          <EmptyBlock
            icon={<Layers className="h-6 w-6 text-muted-foreground" />}
            title={t("list.emptyTitle")}
            message={t("list.emptyDescription")}
          />
        ) : (
          <RecordTable
            label={t("list.title")}
            compact={null}
            columns={[
              { id: "eventDate", label: t("list.columns.eventDate") },
              { id: "asset", label: t("list.columns.asset") },
              { id: "eventType", label: t("list.columns.eventType") },
              { id: "amount", label: t("list.columns.amount"), numeric: true },
              { id: "nbv", label: t("list.columns.nbv"), numeric: true },
              {
                id: "gainLoss",
                label: t("list.columns.gainLoss"),
                numeric: true,
              },
              { id: "journalEntry", label: t("list.columns.journalEntry") },
            ]}
            rows={rows}
          />
        )}
      </SectionGroup>
    </WidgetShell>
  );
}
