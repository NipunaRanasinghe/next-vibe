"use client";

import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { EmptyBlock } from "next-vibe/ui/components/empty-block";
import { ChevronLeft } from "next-vibe/ui/components/icons/ChevronLeft";
import { Layers } from "next-vibe/ui/components/icons/Layers";
import { Plus } from "next-vibe/ui/components/icons/Plus";
import { ListItem } from "next-vibe/ui/components/list-item";
import { MetricCard } from "next-vibe/ui/components/metric-card";
import { MetricGrid } from "next-vibe/ui/components/metric-grid";
import { RecordTable } from "next-vibe/ui/components/record-table";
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
import { usePickerCallback } from "next-vibe/unified-ui/_shared/picker-context";
import {
  useWidgetForm,
  useWidgetIsInteractive,
  useWidgetLocale,
  useWidgetNavigation,
  useWidgetResponseOnly,
  useWidgetTranslation,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { type JSX, useEffect } from "react";

import { useToolCompanyId } from "@/companies/_shared/workspace-company-context";
import { DocumentScopePicker } from "@/finance/document-list-ui";

import {
  type ExpiryStatus,
  LOT_STATUSES,
  LOT_TRACKING_TYPES,
  type LotStatus,
  type LotTrackingType,
} from "../enum";
import type definitions from "./definition";
import type { InventoryLotsListResponse } from "./definition";

type LotRow = InventoryLotsListResponse["lots"][number];

const ALL_FILTER = "__all__";

function isLotStatus(value: string): value is LotStatus {
  return LOT_STATUSES.some((item) => item === value);
}

function isTrackingType(value: string): value is LotTrackingType {
  return LOT_TRACKING_TYPES.some((item) => item === value);
}

function lotStatusVariant(
  status: LotStatus,
): "success" | "warning" | "danger" | "muted" {
  if (status === "OPEN") {
    return "success";
  }
  if (status === "QUARANTINED") {
    return "warning";
  }
  if (status === "EXPIRED") {
    return "danger";
  }
  return "muted";
}

function expiryVariant(
  status: ExpiryStatus,
): "success" | "warning" | "danger" | "muted" {
  if (status === "EXPIRED") {
    return "danger";
  }
  if (status === "EXPIRING_SOON") {
    return "warning";
  }
  if (status === "OK") {
    return "success";
  }
  return "muted";
}

export function InventoryLotsListWidget(): JSX.Element {
  const data = useWidgetValue<typeof definitions.GET>();
  const form = useWidgetForm<typeof definitions.GET>();
  const navigation = useWidgetNavigation();
  const t = useWidgetTranslation<typeof definitions.GET>();
  const locale = useWidgetLocale();
  const interactive = useWidgetIsInteractive();
  const responseOnly = useWidgetResponseOnly();
  const onPick = usePickerCallback<LotRow>();
  const showActions = interactive && !responseOnly && !onPick;
  const toolCompanyId = useToolCompanyId();
  const companyId = form.watch("companyId") ?? toolCompanyId;
  const statusFilter = form.watch("status");
  const trackingFilter = form.watch("trackingType");

  useEffect(() => {
    if (!showActions || !toolCompanyId) {
      return;
    }
    if (form.getValues("companyId") !== toolCompanyId) {
      form.setValue("companyId", toolCompanyId, {
        shouldDirty: false,
        shouldValidate: true,
      });
    }
  }, [form, showActions, toolCompanyId]);

  const openReceive = (): void => {
    void (async (): Promise<void> => {
      const { default: receiveDef } = await import("../receive/definition");
      const warehouseId = form.getValues("warehouseId");
      const productId = form.getValues("productId");
      navigation.push(receiveDef.POST, {
        data: {
          ...(warehouseId ? { warehouseId } : {}),
          ...(productId ? { productId } : {}),
        },
      });
    })();
  };

  const openConsume = (): void => {
    void (async (): Promise<void> => {
      const { default: consumeDef } =
        await import("../consume-fifo/definition");
      const warehouseId = form.getValues("warehouseId");
      const productId = form.getValues("productId");
      navigation.push(consumeDef.POST, {
        data: {
          ...(warehouseId ? { warehouseId } : {}),
          ...(productId ? { productId } : {}),
        },
      });
    })();
  };

  const lots = data?.lots ?? [];
  const openCount = lots.filter((lot) => lot.status === "OPEN").length;
  const expiringCount = lots.filter(
    (lot) => lot.expiryStatus === "EXPIRING_SOON" && lot.remainingQty > 0,
  ).length;
  const expiredCount = lots.filter(
    (lot) => lot.expiryStatus === "EXPIRED" && lot.remainingQty > 0,
  ).length;
  const numberFormat = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 4,
  });

  return (
    <WidgetShell layout="page">
      <WidgetHeader
        size="page"
        title={t("list.title")}
        subtitle={t("list.description")}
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
          showActions && data?.canWrite !== false ? (
            <Div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={openConsume}
              >
                {t("list.consumeAction")}
              </Button>
              <Button type="button" size="sm" onClick={openReceive}>
                <Plus className="mr-1 h-4 w-4" />
                {t("list.receiveAction")}
              </Button>
            </Div>
          ) : undefined
        }
      />

      <FormAlertWidget field={{}} />

      {showActions && (
        <Div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
          {!toolCompanyId && (
            <DocumentScopePicker
              kind="company"
              value={companyId}
              onSelect={(next) => {
                form.setValue("companyId", next, {
                  shouldDirty: true,
                  shouldValidate: true,
                });
              }}
            />
          )}
          <Div className="min-w-44">
            <Select
              value={statusFilter ?? ALL_FILTER}
              onValueChange={(value) => {
                form.setValue(
                  "status",
                  value === ALL_FILTER || !isLotStatus(value)
                    ? undefined
                    : value,
                  { shouldDirty: true },
                );
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder={t("list.allStatuses")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_FILTER}>
                  {t("list.allStatuses")}
                </SelectItem>
                {LOT_STATUSES.map((item) => (
                  <SelectItem key={item} value={item}>
                    {t(`status.${item}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Div>
          <Div className="min-w-44">
            <Select
              value={trackingFilter ?? ALL_FILTER}
              onValueChange={(value) => {
                form.setValue(
                  "trackingType",
                  value === ALL_FILTER || !isTrackingType(value)
                    ? undefined
                    : value,
                  { shouldDirty: true },
                );
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder={t("list.allTrackingTypes")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_FILTER}>
                  {t("list.allTrackingTypes")}
                </SelectItem>
                {LOT_TRACKING_TYPES.map((item) => (
                  <SelectItem key={item} value={item}>
                    {t(`trackingType.${item}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Div>
        </Div>
      )}

      {data && (
        <>
          <MetricGrid columns={4}>
            <MetricCard label={t("list.totalLabel")} value={data.total} />
            <MetricCard
              label={t("list.openLabel")}
              value={openCount}
              variant="success"
            />
            <MetricCard
              label={t("list.expiringLabel")}
              value={expiringCount}
              variant={expiringCount > 0 ? "warning" : "default"}
            />
            <MetricCard
              label={t("list.expiredLabel")}
              value={expiredCount}
              variant={expiredCount > 0 ? "danger" : "default"}
            />
          </MetricGrid>

          {lots.length > 0 ? (
            <RecordTable
              label={t("fields.lots")}
              columns={[
                { id: "lot", label: t("fields.lotNumber") },
                { id: "product", label: t("fields.productName") },
                { id: "location", label: t("fields.warehouseName") },
                {
                  id: "remaining",
                  label: t("fields.remainingQty"),
                  numeric: true,
                },
                { id: "unitCost", label: t("fields.unitCost"), numeric: true },
                { id: "value", label: t("fields.totalValue"), numeric: true },
                { id: "expiry", label: t("fields.expiryStatus") },
                { id: "status", label: t("fields.status") },
              ]}
              rows={lots.map((lot) => {
                const lotCell = (
                  <Div className="flex flex-col">
                    {onPick ? (
                      <Button
                        type="button"
                        variant="link"
                        size="sm"
                        className="h-auto justify-start px-0 font-mono font-medium"
                        onClick={() => {
                          onPick(lot);
                          navigation.pop();
                        }}
                      >
                        {lot.lotNumber}
                      </Button>
                    ) : (
                      <Span className="font-mono font-medium">
                        {lot.lotNumber}
                      </Span>
                    )}
                    {lot.serialNumber && (
                      <Span className="font-mono text-xs text-muted-foreground">
                        {lot.serialNumber}
                      </Span>
                    )}
                  </Div>
                );
                const productCell = (
                  <Div className="flex flex-col">
                    <Span className="font-medium">{lot.productName}</Span>
                    {lot.productSku && (
                      <Span className="font-mono text-xs text-muted-foreground">
                        {lot.productSku}
                      </Span>
                    )}
                  </Div>
                );
                const expiryCell = (
                  <Div className="flex flex-col gap-1">
                    <StatusPill
                      status={lot.expiryStatus}
                      variant={expiryVariant(lot.expiryStatus)}
                      label={t(`expiryStatus.${lot.expiryStatus}`)}
                    />
                    {lot.expiresAt && (
                      <Span className="text-xs text-muted-foreground">
                        {formatDocDate(lot.expiresAt, locale)}
                      </Span>
                    )}
                  </Div>
                );
                const statusCell = (
                  <StatusPill
                    status={lot.status}
                    variant={lotStatusVariant(lot.status)}
                    label={t(`status.${lot.status}`)}
                  />
                );
                return {
                  id: lot.id,
                  cells: {
                    lot: lotCell,
                    product: productCell,
                    location: lot.binCode
                      ? `${lot.warehouseName} / ${lot.binCode}`
                      : lot.warehouseName,
                    remaining: `${numberFormat.format(lot.remainingQty)} / ${numberFormat.format(lot.initialQty)}`,
                    unitCost: formatMoney(
                      lot.unitCostCents / 100,
                      lot.currency,
                      locale,
                    ),
                    value: formatMoney(
                      lot.totalValueCents / 100,
                      lot.currency,
                      locale,
                    ),
                    expiry: expiryCell,
                    status: statusCell,
                  },
                };
              })}
              compact={
                <Div className="flex flex-col gap-2">
                  {lots.map((lot) => (
                    <ListItem
                      key={lot.id}
                      title={`${lot.lotNumber} · ${lot.productName}`}
                      subtitle={`${lot.warehouseName}${lot.binCode ? ` / ${lot.binCode}` : ""} · ${numberFormat.format(lot.remainingQty)} / ${numberFormat.format(lot.initialQty)}`}
                      meta={formatMoney(
                        lot.totalValueCents / 100,
                        lot.currency,
                        locale,
                      )}
                      badges={
                        <StatusPill
                          status={lot.status}
                          variant={lotStatusVariant(lot.status)}
                          label={t(`status.${lot.status}`)}
                        />
                      }
                      onClick={
                        onPick
                          ? () => {
                              onPick(lot);
                              navigation.pop();
                            }
                          : undefined
                      }
                    />
                  ))}
                </Div>
              }
            />
          ) : (
            <Div className="rounded-lg border border-dashed bg-card">
              <EmptyBlock
                size="compact"
                icon={<Layers className="h-5 w-5" />}
                title={t("list.empty")}
                action={
                  showActions && data.canWrite
                    ? {
                        label: t("list.receiveAction"),
                        onClick: openReceive,
                      }
                    : undefined
                }
              />
            </Div>
          )}
        </>
      )}
    </WidgetShell>
  );
}
