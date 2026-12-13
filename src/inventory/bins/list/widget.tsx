"use client";

import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { EmptyBlock } from "next-vibe/ui/components/empty-block";
import { Archive } from "next-vibe/ui/components/icons/Archive";
import { ChevronLeft } from "next-vibe/ui/components/icons/ChevronLeft";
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
import { usePickerCallback } from "next-vibe/unified-ui/_shared/picker-context";
import {
  useWidgetForm,
  useWidgetIsInteractive,
  useWidgetNavigation,
  useWidgetResponseOnly,
  useWidgetTranslation,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { type JSX, useEffect } from "react";

import { useToolCompanyId } from "@/companies/_shared/workspace-company-context";
import { DocumentScopePicker } from "@/finance/document-list-ui";

import type definitions from "./definition";
import type { InventoryBinsListResponse } from "./definition";

type BinRow = InventoryBinsListResponse["bins"][number];

const ALL_STATUS = "__all__";

function formatLocation(bin: BinRow): string {
  const parts = [bin.zone, bin.aisle, bin.shelf].filter(
    (part): part is string => Boolean(part && part.trim().length > 0),
  );
  return parts.length > 0 ? parts.join(" / ") : "-";
}

export function InventoryBinsListWidget(): JSX.Element {
  const data = useWidgetValue<typeof definitions.GET>();
  const form = useWidgetForm<typeof definitions.GET>();
  const navigation = useWidgetNavigation();
  const t = useWidgetTranslation<typeof definitions.GET>();
  const interactive = useWidgetIsInteractive();
  const responseOnly = useWidgetResponseOnly();
  const onPick = usePickerCallback<BinRow>();
  const showActions = interactive && !responseOnly && !onPick;
  const toolCompanyId = useToolCompanyId();
  const companyId = form.watch("companyId") ?? toolCompanyId;
  const isActiveFilter = form.watch("isActive");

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

  const openCreate = (): void => {
    void (async (): Promise<void> => {
      const { default: createDef } = await import("../create/definition");
      const warehouseId = form.getValues("warehouseId");
      navigation.push(createDef.POST, {
        data: warehouseId ? { warehouseId } : undefined,
      });
    })();
  };

  const bins = data?.bins ?? [];
  const activeCount = bins.filter((bin) => bin.isActive).length;
  const zoneCount = new Set(
    bins
      .map((bin) => bin.zone?.trim())
      .filter((zone): zone is string => Boolean(zone)),
  ).size;

  const statusSelectValue =
    isActiveFilter === undefined
      ? ALL_STATUS
      : isActiveFilter
        ? "active"
        : "inactive";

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
            <Button type="button" size="sm" onClick={openCreate}>
              <Plus className="mr-1 h-4 w-4" />
              {t("list.createAction")}
            </Button>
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
              value={statusSelectValue}
              onValueChange={(value) => {
                form.setValue(
                  "isActive",
                  value === ALL_STATUS ? undefined : value === "active",
                  { shouldDirty: true },
                );
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder={t("list.allStatuses")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_STATUS}>
                  {t("list.allStatuses")}
                </SelectItem>
                <SelectItem value="active">{t("list.activeOnly")}</SelectItem>
                <SelectItem value="inactive">
                  {t("list.inactiveOnly")}
                </SelectItem>
              </SelectContent>
            </Select>
          </Div>
        </Div>
      )}

      {data && (
        <>
          <MetricGrid columns={3}>
            <MetricCard label={t("list.totalLabel")} value={data.total} />
            <MetricCard
              label={t("list.activeLabel")}
              value={activeCount}
              variant="success"
            />
            <MetricCard label={t("list.zonesLabel")} value={zoneCount} />
          </MetricGrid>

          {bins.length > 0 ? (
            <RecordTable
              label={t("fields.bins")}
              columns={[
                { id: "code", label: t("fields.code") },
                { id: "warehouse", label: t("fields.warehouseName") },
                { id: "location", label: t("fields.location") },
                { id: "status", label: t("fields.status") },
              ]}
              rows={bins.map((bin) => {
                const codeCell = onPick ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="link"
                    className="h-auto px-0 font-mono font-semibold"
                    onClick={() => {
                      onPick(bin);
                      navigation.pop();
                    }}
                  >
                    {bin.code}
                  </Button>
                ) : (
                  <Span className="font-mono font-semibold">{bin.code}</Span>
                );
                const statusCell = (
                  <StatusPill
                    status={bin.isActive ? "ACTIVE" : "INACTIVE"}
                    variant={bin.isActive ? "success" : "muted"}
                    label={
                      bin.isActive
                        ? t("list.statusActive")
                        : t("list.statusInactive")
                    }
                  />
                );
                return {
                  id: bin.id,
                  cells: {
                    code: codeCell,
                    warehouse: `${bin.warehouseName} (${bin.warehouseCode})`,
                    location: formatLocation(bin),
                    status: statusCell,
                  },
                };
              })}
              compact={
                <Div className="flex flex-col gap-2">
                  {bins.map((bin) => (
                    <ListItem
                      key={bin.id}
                      title={`${bin.code} · ${bin.warehouseName}`}
                      subtitle={formatLocation(bin)}
                      badges={
                        <StatusPill
                          status={bin.isActive ? "ACTIVE" : "INACTIVE"}
                          variant={bin.isActive ? "success" : "muted"}
                          label={
                            bin.isActive
                              ? t("list.statusActive")
                              : t("list.statusInactive")
                          }
                        />
                      }
                      onClick={
                        onPick
                          ? () => {
                              onPick(bin);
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
                icon={<Archive className="h-5 w-5" />}
                title={t("list.empty")}
                action={
                  showActions && data.canWrite
                    ? {
                        label: t("list.createAction"),
                        onClick: openCreate,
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
