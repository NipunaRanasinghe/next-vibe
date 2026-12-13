"use client";

import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { EmptyBlock } from "next-vibe/ui/components/empty-block";
import { Building } from "next-vibe/ui/components/icons/Building";
import { ChevronLeft } from "next-vibe/ui/components/icons/ChevronLeft";
import { Plus } from "next-vibe/ui/components/icons/Plus";
import { Shield } from "next-vibe/ui/components/icons/Shield";
import { ListItem } from "next-vibe/ui/components/list-item";
import { LoadingBlock } from "next-vibe/ui/components/loading-block";
import { MetricCard } from "next-vibe/ui/components/metric-card";
import { MetricGrid } from "next-vibe/ui/components/metric-grid";
import { Progress, ProgressIndicator } from "next-vibe/ui/components/progress";
import { RecordTable } from "next-vibe/ui/components/record-table";
import { ResultBanner } from "next-vibe/ui/components/result-banner";
import { SectionGroup } from "next-vibe/ui/components/section-group";
import { Span } from "next-vibe/ui/components/span";
import { StatusPill } from "next-vibe/ui/components/status-pill";
import { P } from "next-vibe/ui/components/typography";
import { WidgetHeader } from "next-vibe/ui/components/widget-header";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import { formatMoney } from "next-vibe/unified-ui/_shared/format-money";
import {
  useWidgetForm,
  useWidgetIsInteractive,
  useWidgetLocale,
  useWidgetLogger,
  useWidgetNavigation,
  useWidgetOnSubmit,
  useWidgetResponseOnly,
  useWidgetTranslation,
  useWidgetUser,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { useApiMutation } from "next-vibe/unified-ui/hooks/use-api-mutation";
import {
  AdminForm,
  AdminFormSection,
} from "next-vibe/unified-ui/widgets/containers/admin-form/widget";
import { BooleanFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/boolean-field/widget";
import { EntityPickerFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/entity-picker-field/widget";
import { NumberFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/number-field/widget";
import { SelectFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/select-field/widget";
import { TextFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/text-field/widget";
import { TextareaFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/textarea-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import { type JSX, useEffect } from "react";

import { useToolCompanyId } from "@/companies/_shared/workspace-company-context";
import { DocumentScopePicker } from "@/finance/document-list-ui";

import type { CreditLimitAlertStatus } from "../enum";
import definition from "./definition";

const ALERT_PILL_VARIANTS: Record<
  CreditLimitAlertStatus,
  "success" | "warning" | "danger" | "info"
> = {
  OK: "success",
  WARNING: "warning",
  BREACHED: "danger",
  HOLD: "danger",
};

function alertPillVariant(
  status: CreditLimitAlertStatus,
): "success" | "warning" | "danger" | "info" {
  return ALERT_PILL_VARIANTS[status];
}

const PROGRESS_BAR_COLORS: Record<CreditLimitAlertStatus, string> = {
  OK: "bg-success",
  WARNING: "bg-warning",
  BREACHED: "bg-destructive",
  HOLD: "bg-destructive",
};

function progressBarColor(status: CreditLimitAlertStatus): string {
  return PROGRESS_BAR_COLORS[status];
}

export function CreditLimitsGetWidget(): JSX.Element {
  const t = useWidgetTranslation<typeof definition.GET>();
  const locale = useWidgetLocale();
  const data = useWidgetValue<typeof definition.GET>();
  const form = useWidgetForm<typeof definition.GET>();
  const onSubmit = useWidgetOnSubmit();
  const navigation = useWidgetNavigation();
  const logger = useWidgetLogger();
  const user = useWidgetUser();
  const responseOnly = useWidgetResponseOnly();
  const interactive = useWidgetIsInteractive() && !responseOnly;
  const toolCompanyId = useToolCompanyId();
  const companyId = form?.watch("companyId") ?? toolCompanyId;

  const quickMutate = useApiMutation(definition.POST, logger, user);

  useEffect(() => {
    if (!interactive || !form || !toolCompanyId) {
      return;
    }
    if (form.getValues("companyId") !== toolCompanyId) {
      form.setValue("companyId", toolCompanyId, { shouldDirty: false });
      onSubmit?.();
    }
  }, [form, interactive, onSubmit, toolCompanyId]);

  const matchedData =
    data && (!companyId || data.selectedCompanyId === companyId)
      ? data
      : undefined;

  const canManage = Boolean(matchedData?.canManage);

  const openUpsertLimit = (preset?: {
    customerEmail: string;
    customerName: string | null;
    currency: string;
    creditLimit: string;
    warningThresholdPercent: number;
    creditHold: boolean;
    holdReason: string | null;
  }): void => {
    if (!companyId) {
      return;
    }
    navigation.push(definition.POST, {
      data: {
        companyId,
        action: "upsert_limit",
        customerEmail: preset?.customerEmail ?? "",
        customerName: preset?.customerName ?? "",
        currency: preset?.currency ?? "EUR",
        creditLimit: preset?.creditLimit ?? "5000.00",
        warningThresholdPercent: preset?.warningThresholdPercent ?? 80,
        creditHold: preset?.creditHold ?? false,
        holdReason: preset?.holdReason ?? "",
      },
      popNavigationOnSuccess: 1,
    });
  };

  const openPlaceHold = (customerEmail: string): void => {
    if (!companyId) {
      return;
    }
    navigation.push(definition.POST, {
      data: {
        companyId,
        action: "set_credit_hold",
        customerEmail,
        creditHold: true,
        holdReason: "",
      },
      popNavigationOnSuccess: 1,
    });
  };

  const releaseHoldNow = (customerEmail: string): void => {
    if (!companyId) {
      return;
    }
    quickMutate.mutate({
      requestData: {
        companyId,
        action: "release_credit_hold",
        customerEmail,
        currency: "EUR",
        creditLimit: "0.00",
        warningThresholdPercent: 80,
        creditHold: false,
      },
    });
  };

  const openInstalments = (): void => {
    void import("../instalments/definition").then((m) =>
      navigation.push(m.default.GET, {
        data: companyId ? { companyId } : undefined,
      }),
    );
  };

  const openLateCharges = (): void => {
    void import("../late-charges/definition").then((m) =>
      navigation.push(m.default.GET, {
        data: companyId ? { companyId } : undefined,
      }),
    );
  };

  return (
    <WidgetShell layout="page">
      <WidgetHeader
        size="page"
        title={t("limits.title")}
        subtitle={t("limits.description")}
        backButton={
          interactive && navigation.canGoBack ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => navigation.pop()}
            >
              <ChevronLeft className="h-4 w-4" />
              {t("common.back")}
            </Button>
          ) : undefined
        }
        actions={
          interactive && companyId ? (
            <Div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={openInstalments}
              >
                {t("common.openInstalments")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={openLateCharges}
              >
                {t("common.openLateCharges")}
              </Button>
              {canManage && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => openUpsertLimit()}
                  className="gap-1.5"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t("limits.addAction")}
                </Button>
              )}
            </Div>
          ) : undefined
        }
      />

      {interactive && !toolCompanyId && (
        <Div className="flex flex-wrap items-start gap-2 rounded-lg border bg-card p-3">
          <DocumentScopePicker
            kind="company"
            required
            value={companyId}
            onSelect={(id) => {
              form.setValue("companyId", id, { shouldDirty: true });
              onSubmit?.();
            }}
          />
        </Div>
      )}

      <FormAlertWidget field={{}} />

      {!companyId && interactive ? (
        <Div className="rounded-lg border border-dashed bg-card">
          <EmptyBlock
            size="page"
            icon={<Building className="h-6 w-6" />}
            title={t("common.pickCompany")}
          />
        </Div>
      ) : !matchedData ? (
        <LoadingBlock />
      ) : (
        <Div className="flex flex-col gap-4">
          <MetricGrid columns={4}>
            <MetricCard
              label={t("limits.summaryTotal")}
              value={matchedData.summary.totalCustomers}
              icon={<Shield className="h-4 w-4" />}
            />
            <MetricCard
              label={t("limits.summaryBreached")}
              value={matchedData.summary.breachedCount}
              variant={
                matchedData.summary.breachedCount > 0 ? "danger" : "default"
              }
              colored={matchedData.summary.breachedCount > 0}
            />
            <MetricCard
              label={t("limits.summaryWarning")}
              value={matchedData.summary.warningCount}
              variant={
                matchedData.summary.warningCount > 0 ? "warning" : "default"
              }
              colored={matchedData.summary.warningCount > 0}
            />
            <MetricCard
              label={t("limits.summaryOnHold")}
              value={matchedData.summary.onHoldCount}
              variant={
                matchedData.summary.onHoldCount > 0 ? "danger" : "default"
              }
              colored={matchedData.summary.onHoldCount > 0}
            />
          </MetricGrid>

          <SectionGroup title={t("limits.tableSection")}>
            {matchedData.items.length === 0 ? (
              <P className="text-sm text-muted-foreground">
                {t("limits.empty")}
              </P>
            ) : (
              <RecordTable
                label={t("limits.tableSection")}
                columns={[
                  { id: "customer", label: t("fields.customerEmail") },
                  { id: "limit", label: t("fields.creditLimit") },
                  { id: "exposure", label: t("fields.openExposure") },
                  { id: "utilization", label: t("fields.utilizationPercent") },
                  { id: "status", label: t("fields.alertStatus") },
                  { id: "holdReason", label: t("fields.holdReason") },
                  ...(interactive && canManage
                    ? [{ id: "actions", label: t("fields.action") }]
                    : []),
                ]}
                rows={matchedData.items.map((item) => {
                  const clampedPct = Math.min(
                    100,
                    Math.max(0, item.utilizationPercent),
                  );
                  const customerCell = (
                    <Div className="flex flex-col gap-0.5">
                      <Span className="font-medium">
                        {item.customerName || item.customerEmail}
                      </Span>
                      {item.customerName && (
                        <Span className="text-xs text-muted-foreground">
                          {item.customerEmail}
                        </Span>
                      )}
                      {item.otherCurrencyOpenCount > 0 && (
                        <Span className="text-xs text-warning">
                          {t("common.otherCurrenciesNote", {
                            count: item.otherCurrencyOpenCount,
                          })}
                        </Span>
                      )}
                    </Div>
                  );
                  const utilizationCell = (
                    <Div className="flex min-w-[130px] flex-col gap-1">
                      <Progress value={clampedPct} max={100}>
                        <ProgressIndicator
                          value={clampedPct}
                          className={progressBarColor(item.alertStatus)}
                        />
                      </Progress>
                      <Span className="text-xs text-muted-foreground">
                        {t("limits.utilizationLabel", {
                          percent: item.utilizationPercent.toFixed(1),
                        })}
                      </Span>
                    </Div>
                  );
                  const statusCell = (
                    <StatusPill
                      status={item.alertStatus}
                      variant={alertPillVariant(item.alertStatus)}
                      label={t(`alertStatus.${item.alertStatus}`)}
                    />
                  );
                  const actionButtons = (
                    <Div className="flex flex-wrap gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openUpsertLimit(item)}
                      >
                        {t("limits.editAction")}
                      </Button>
                      {item.creditHold ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={quickMutate.isPending}
                          onClick={() => releaseHoldNow(item.customerEmail)}
                        >
                          {t("limits.releaseHoldAction")}
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openPlaceHold(item.customerEmail)}
                        >
                          {t("limits.placeHoldAction")}
                        </Button>
                      )}
                    </Div>
                  );
                  return {
                    id: item.id,
                    cells: {
                      customer: customerCell,
                      limit: formatMoney(
                        item.creditLimit,
                        item.currency,
                        locale,
                      ),
                      exposure: formatMoney(
                        item.openExposure,
                        item.currency,
                        locale,
                      ),
                      utilization: utilizationCell,
                      status: statusCell,
                      holdReason: item.holdReason ?? t("common.notAvailable"),
                      ...(interactive && canManage
                        ? { actions: actionButtons }
                        : {}),
                    },
                  };
                })}
                compact={
                  <Div className="flex flex-col gap-2">
                    {matchedData.items.map((item) => (
                      <ListItem
                        key={item.id}
                        title={item.customerName || item.customerEmail}
                        subtitle={`${formatMoney(item.openExposure, item.currency, locale)} / ${formatMoney(item.creditLimit, item.currency, locale)} (${item.utilizationPercent.toFixed(1)}%)`}
                        meta={t(`alertStatus.${item.alertStatus}`)}
                      />
                    ))}
                  </Div>
                }
              />
            )}
          </SectionGroup>
        </Div>
      )}
    </WidgetShell>
  );
}

export function CreditLimitsPostWidget({
  field,
}: {
  field: (typeof definition.POST)["fields"];
}): JSX.Element {
  const t = useWidgetTranslation<typeof definition.POST>();
  const data = useWidgetValue<typeof definition.POST>();
  const form = useWidgetForm<typeof definition.POST>();
  const navigation = useWidgetNavigation();
  const interactive = useWidgetIsInteractive();
  const toolCompanyId = useToolCompanyId();
  const action = form?.watch("action") ?? "upsert_limit";

  useEffect(() => {
    if (!interactive || !form || !toolCompanyId) {
      return;
    }
    if (form.getValues("companyId") !== toolCompanyId) {
      form.setValue("companyId", toolCompanyId, { shouldDirty: false });
    }
  }, [form, interactive, toolCompanyId]);

  const backButton = navigation.canGoBack ? (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => navigation.pop()}
    >
      <ChevronLeft className="h-4 w-4" />
      {t("common.back")}
    </Button>
  ) : undefined;

  return (
    <AdminForm
      title={t("limits.saveTitle")}
      description={t("limits.saveDescription")}
      backButton={backButton}
      primaryAction={
        <SubmitButtonWidget<typeof definition.POST>
          field={{ text: "common.saveAction" }}
        />
      }
    >
      {data?.saved && (
        <ResultBanner variant="success" title={t("limits.saveSuccess")} />
      )}

      <AdminFormSection title={t("fields.action")} columns={2}>
        {!toolCompanyId && (
          <EntityPickerFieldWidget
            fieldName="companyId"
            field={field.children.companyId}
          />
        )}
        <SelectFieldWidget fieldName="action" field={field.children.action} />
        <TextFieldWidget
          fieldName="customerEmail"
          field={field.children.customerEmail}
        />
      </AdminFormSection>

      {action === "upsert_limit" && (
        <>
          <AdminFormSection title={t("limits.formSection")} columns={2}>
            <TextFieldWidget
              fieldName="customerName"
              field={field.children.customerName}
            />
            <TextFieldWidget
              fieldName="currency"
              field={field.children.currency}
            />
            <TextFieldWidget
              fieldName="creditLimit"
              field={field.children.creditLimit}
            />
            <NumberFieldWidget
              fieldName="warningThresholdPercent"
              field={field.children.warningThresholdPercent}
            />
          </AdminFormSection>
          <AdminFormSection title={t("limits.holdSection")} columns={2}>
            <BooleanFieldWidget
              fieldName="creditHold"
              field={field.children.creditHold}
            />
            <TextareaFieldWidget
              fieldName="holdReason"
              field={field.children.holdReason}
            />
          </AdminFormSection>
        </>
      )}

      {(action === "set_credit_hold" || action === "release_credit_hold") && (
        <AdminFormSection title={t("limits.holdSection")} columns={1}>
          <TextareaFieldWidget
            fieldName="holdReason"
            field={field.children.holdReason}
          />
        </AdminFormSection>
      )}
    </AdminForm>
  );
}
