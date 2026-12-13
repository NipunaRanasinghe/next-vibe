"use client";

import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { EmptyBlock } from "next-vibe/ui/components/empty-block";
import { Building } from "next-vibe/ui/components/icons/Building";
import { Calendar } from "next-vibe/ui/components/icons/Calendar";
import { ChevronLeft } from "next-vibe/ui/components/icons/ChevronLeft";
import { Plus } from "next-vibe/ui/components/icons/Plus";
import { ListItem } from "next-vibe/ui/components/list-item";
import { LoadingBlock } from "next-vibe/ui/components/loading-block";
import { MetricCard } from "next-vibe/ui/components/metric-card";
import { MetricGrid } from "next-vibe/ui/components/metric-grid";
import { RecordTable } from "next-vibe/ui/components/record-table";
import { ResultBanner } from "next-vibe/ui/components/result-banner";
import { SectionGroup } from "next-vibe/ui/components/section-group";
import { Span } from "next-vibe/ui/components/span";
import { StatusPill } from "next-vibe/ui/components/status-pill";
import { P } from "next-vibe/ui/components/typography";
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
import { EntityPickerFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/entity-picker-field/widget";
import { NumberFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/number-field/widget";
import { SelectFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/select-field/widget";
import { TextFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/text-field/widget";
import { TextareaFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/textarea-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import { type JSX, useEffect, useMemo } from "react";

import { useToolCompanyId } from "@/companies/_shared/workspace-company-context";
import { DocumentScopePicker } from "@/finance/document-list-ui";

import { buildInstalmentSchedule, parseMoneyToCents } from "../calculator";
import type { InstalmentItemStatus, InstalmentPlanStatus } from "../enum";
import definition from "./definition";

const PLAN_STATUS_VARIANTS: Record<
  InstalmentPlanStatus,
  "info" | "success" | "danger" | "muted"
> = {
  ACTIVE: "info",
  COMPLETED: "success",
  DEFAULTED: "danger",
  CANCELLED: "muted",
};

function planStatusVariant(
  status: InstalmentPlanStatus,
): "info" | "success" | "danger" | "muted" {
  return PLAN_STATUS_VARIANTS[status];
}

const ITEM_STATUS_VARIANTS: Record<
  InstalmentItemStatus,
  "info" | "success" | "danger"
> = {
  PENDING: "info",
  PAID: "success",
  OVERDUE: "danger",
};

function itemStatusVariant(
  status: InstalmentItemStatus,
): "info" | "success" | "danger" {
  return ITEM_STATUS_VARIANTS[status];
}

export function InstalmentPlansGetWidget(): JSX.Element {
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

  const openCreatePlan = (): void => {
    if (!companyId) {
      return;
    }
    const todayIso = new Date().toISOString().slice(0, 10);
    navigation.push(definition.POST, {
      data: {
        companyId,
        action: "create_plan",
        instalmentCount: 3,
        firstDueDate: todayIso,
        cadence: "MONTHLY",
        intervalDays: 30,
        instalmentIndex: null,
      },
      popNavigationOnSuccess: 1,
    });
  };

  const openRecordPayment = (
    planId: string,
    instalmentIndex?: number,
    suggestedAmount?: string,
  ): void => {
    if (!companyId) {
      return;
    }
    const todayIso = new Date().toISOString().slice(0, 10);
    navigation.push(definition.POST, {
      data: {
        companyId,
        action: "record_payment",
        planId,
        instalmentIndex: instalmentIndex ?? null,
        paymentAmount: suggestedAmount ?? "",
        paidAt: todayIso,
        instalmentCount: 3,
        cadence: "MONTHLY",
        intervalDays: 30,
      },
      popNavigationOnSuccess: 1,
    });
  };

  const openRenegotiate = (planId: string): void => {
    if (!companyId) {
      return;
    }
    const todayIso = new Date().toISOString().slice(0, 10);
    navigation.push(definition.POST, {
      data: {
        companyId,
        action: "renegotiate_plan",
        planId,
        instalmentCount: 3,
        firstDueDate: todayIso,
        cadence: "MONTHLY",
        intervalDays: 30,
        instalmentIndex: null,
      },
      popNavigationOnSuccess: 1,
    });
  };

  const markDefaultedNow = (planId: string): void => {
    if (!companyId) {
      return;
    }
    quickMutate.mutate({
      requestData: {
        companyId,
        action: "mark_defaulted",
        planId,
        instalmentCount: 3,
        cadence: "MONTHLY",
        intervalDays: 30,
        instalmentIndex: null,
      },
    });
  };

  const cancelPlanNow = (planId: string): void => {
    if (!companyId) {
      return;
    }
    quickMutate.mutate({
      requestData: {
        companyId,
        action: "cancel_plan",
        planId,
        instalmentCount: 3,
        cadence: "MONTHLY",
        intervalDays: 30,
        instalmentIndex: null,
      },
    });
  };

  const openLimits = (): void => {
    void import("../limits/definition").then((m) =>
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
        title={t("instalments.title")}
        subtitle={t("instalments.description")}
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
                onClick={openLimits}
              >
                {t("common.openLimits")}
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
                  onClick={openCreatePlan}
                  className="gap-1.5"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t("instalments.createAction")}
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
              label={t("instalments.summaryActive")}
              value={matchedData.summary.activeCount}
              icon={<Calendar className="h-4 w-4" />}
            />
            <MetricCard
              label={t("instalments.summaryCompleted")}
              value={matchedData.summary.completedCount}
              variant="success"
            />
            <MetricCard
              label={t("instalments.summaryOverdueItems")}
              value={matchedData.summary.overdueInstalmentsCount}
              variant={
                matchedData.summary.overdueInstalmentsCount > 0
                  ? "danger"
                  : "default"
              }
              colored={matchedData.summary.overdueInstalmentsCount > 0}
            />
            <MetricCard
              label={t("instalments.summaryDefaulted")}
              value={matchedData.summary.defaultedCount}
              variant={
                matchedData.summary.defaultedCount > 0 ? "danger" : "default"
              }
            />
          </MetricGrid>

          <SectionGroup title={t("instalments.plansSection")}>
            {matchedData.items.length === 0 ? (
              <P className="text-sm text-muted-foreground">
                {t("instalments.empty")}
              </P>
            ) : (
              <Div className="flex flex-col gap-4">
                {matchedData.items.map((plan) => (
                  <Div
                    key={plan.id}
                    className="flex flex-col gap-3 rounded-lg border bg-card p-4"
                  >
                    <Div className="flex flex-wrap items-center justify-between gap-2">
                      <Div className="flex flex-wrap items-center gap-2">
                        <Span className="font-semibold">{plan.planNumber}</Span>
                        <Span className="text-sm text-muted-foreground">
                          {plan.invoiceNumber}
                        </Span>
                        <StatusPill
                          status={plan.status}
                          variant={planStatusVariant(plan.status)}
                          label={t(`instalmentPlanStatus.${plan.status}`)}
                        />
                        <Span className="text-xs text-muted-foreground">
                          {t("instalments.progressLabel", {
                            paid: plan.paidCount,
                            total: plan.instalments.length,
                          })}
                        </Span>
                      </Div>
                      <Div className="flex flex-wrap items-center gap-2">
                        <Span className="text-sm font-medium">
                          {formatMoney(
                            plan.totalPaidAmount,
                            plan.currency,
                            locale,
                          )}{" "}
                          /{" "}
                          {formatMoney(
                            plan.totalAgreedAmount,
                            plan.currency,
                            locale,
                          )}
                        </Span>
                        {interactive &&
                          canManage &&
                          (plan.status === "ACTIVE" ||
                            plan.status === "DEFAULTED") && (
                            <Div className="flex flex-wrap gap-1.5">
                              {plan.status === "ACTIVE" && (
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => openRecordPayment(plan.id)}
                                >
                                  {t("instalments.recordPaymentAction")}
                                </Button>
                              )}
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => openRenegotiate(plan.id)}
                              >
                                {t("instalments.renegotiateAction")}
                              </Button>
                              {plan.status === "ACTIVE" && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={quickMutate.isPending}
                                  onClick={() => markDefaultedNow(plan.id)}
                                >
                                  {t("instalments.markDefaultedAction")}
                                </Button>
                              )}
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={quickMutate.isPending}
                                onClick={() => cancelPlanNow(plan.id)}
                              >
                                {t("instalments.cancelAction")}
                              </Button>
                            </Div>
                          )}
                      </Div>
                    </Div>

                    {plan.note && (
                      <P className="text-xs text-muted-foreground">
                        {plan.note}
                      </P>
                    )}

                    <RecordTable
                      label={`${plan.planNumber} ${t("instalments.scheduleSection")}`}
                      columns={[
                        { id: "index", label: t("fields.instalmentIndex") },
                        { id: "dueDate", label: t("fields.dueDate") },
                        { id: "amount", label: t("fields.amount") },
                        { id: "paidAmount", label: t("fields.paidAmount") },
                        { id: "status", label: t("fields.status") },
                        ...(interactive && canManage && plan.status === "ACTIVE"
                          ? [{ id: "actions", label: t("fields.action") }]
                          : []),
                      ]}
                      rows={plan.instalments.map((inst) => {
                        const statusPill = (
                          <StatusPill
                            status={inst.status}
                            variant={itemStatusVariant(inst.status)}
                            label={t(`instalmentItemStatus.${inst.status}`)}
                          />
                        );
                        const payButton =
                          inst.status !== "PAID" ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                openRecordPayment(
                                  plan.id,
                                  inst.index,
                                  inst.amount,
                                )
                              }
                            >
                              {t("instalments.recordPaymentAction")}
                            </Button>
                          ) : (
                            t("common.notAvailable")
                          );
                        return {
                          id: `${plan.id}:${inst.index}`,
                          cells: {
                            index: t("instalments.instalmentNumber", {
                              index: inst.index,
                            }),
                            dueDate: formatDocDate(inst.dueDate, locale),
                            amount: formatMoney(
                              inst.amount,
                              plan.currency,
                              locale,
                            ),
                            paidAmount: formatMoney(
                              inst.paidAmount,
                              plan.currency,
                              locale,
                            ),
                            status: statusPill,
                            ...(interactive &&
                            canManage &&
                            plan.status === "ACTIVE"
                              ? { actions: payButton }
                              : {}),
                          },
                        };
                      })}
                      compact={
                        <Div className="flex flex-col gap-1.5">
                          {plan.instalments.map((inst) => (
                            <ListItem
                              key={`${plan.id}:${inst.index}`}
                              title={`${t("instalments.instalmentNumber", { index: inst.index })} · ${formatDocDate(inst.dueDate, locale)}`}
                              subtitle={`${formatMoney(inst.paidAmount, plan.currency, locale)} / ${formatMoney(inst.amount, plan.currency, locale)}`}
                              meta={t(`instalmentItemStatus.${inst.status}`)}
                            />
                          ))}
                        </Div>
                      }
                    />
                  </Div>
                ))}
              </Div>
            )}
          </SectionGroup>
        </Div>
      )}
    </WidgetShell>
  );
}

export function InstalmentPlansPostWidget({
  field,
}: {
  field: (typeof definition.POST)["fields"];
}): JSX.Element {
  const t = useWidgetTranslation<typeof definition.POST>();
  const locale = useWidgetLocale();
  const data = useWidgetValue<typeof definition.POST>();
  const form = useWidgetForm<typeof definition.POST>();
  const navigation = useWidgetNavigation();
  const interactive = useWidgetIsInteractive();
  const toolCompanyId = useToolCompanyId();

  const action = form?.watch("action") ?? "create_plan";
  const totalAgreedRaw = form?.watch("totalAgreedAmount");
  const instalmentCount = form?.watch("instalmentCount") ?? 3;
  const firstDueDate = form?.watch("firstDueDate");
  const cadence = form?.watch("cadence") ?? "MONTHLY";
  const intervalDays = form?.watch("intervalDays") ?? 30;

  useEffect(() => {
    if (!interactive || !form || !toolCompanyId) {
      return;
    }
    if (form.getValues("companyId") !== toolCompanyId) {
      form.setValue("companyId", toolCompanyId, { shouldDirty: false });
    }
  }, [form, interactive, toolCompanyId]);

  const previewSchedule = useMemo(() => {
    if (action !== "create_plan" && action !== "renegotiate_plan") {
      return null;
    }
    if (!totalAgreedRaw || !firstDueDate) {
      return null;
    }
    const cents = parseMoneyToCents(totalAgreedRaw);
    if (cents === null || cents <= BigInt(0)) {
      return null;
    }
    return buildInstalmentSchedule({
      totalCents: cents,
      instalmentCount: instalmentCount || 3,
      firstDueDate,
      cadence,
      intervalDays: intervalDays || 30,
    });
  }, [
    action,
    cadence,
    firstDueDate,
    instalmentCount,
    intervalDays,
    totalAgreedRaw,
  ]);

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
      title={t("instalments.saveTitle")}
      description={t("instalments.saveDescription")}
      backButton={backButton}
      primaryAction={
        <SubmitButtonWidget<typeof definition.POST>
          field={{ text: "common.saveAction" }}
        />
      }
    >
      {data?.saved && (
        <ResultBanner
          variant="success"
          title={t("instalments.saveSuccess")}
          message={`${data.planNumber} · ${formatMoney(data.agreedTotal, data.currency, locale)}`}
        />
      )}

      <AdminFormSection title={t("fields.action")} columns={2}>
        {!toolCompanyId && (
          <EntityPickerFieldWidget
            fieldName="companyId"
            field={field.children.companyId}
          />
        )}
        <SelectFieldWidget fieldName="action" field={field.children.action} />
      </AdminFormSection>

      {action === "create_plan" && (
        <AdminFormSection title={t("instalments.scheduleSection")} columns={2}>
          <EntityPickerFieldWidget
            fieldName="invoiceId"
            field={field.children.invoiceId}
          />
          <TextFieldWidget
            fieldName="totalAgreedAmount"
            field={field.children.totalAgreedAmount}
          />
          <NumberFieldWidget
            fieldName="instalmentCount"
            field={field.children.instalmentCount}
          />
          <TextFieldWidget
            fieldName="firstDueDate"
            field={field.children.firstDueDate}
          />
          <SelectFieldWidget
            fieldName="cadence"
            field={field.children.cadence}
          />
          {cadence === "CUSTOM_DAYS" && (
            <NumberFieldWidget
              fieldName="intervalDays"
              field={field.children.intervalDays}
            />
          )}
        </AdminFormSection>
      )}

      {action === "record_payment" && (
        <AdminFormSection
          title={t("instalments.recordPaymentAction")}
          columns={2}
        >
          <TextFieldWidget fieldName="planId" field={field.children.planId} />
          <NumberFieldWidget
            fieldName="instalmentIndex"
            field={field.children.instalmentIndex}
          />
          <TextFieldWidget
            fieldName="paymentAmount"
            field={field.children.paymentAmount}
          />
          <TextFieldWidget fieldName="paidAt" field={field.children.paidAt} />
        </AdminFormSection>
      )}

      {action === "renegotiate_plan" && (
        <AdminFormSection
          title={t("instalments.renegotiateAction")}
          columns={2}
        >
          <TextFieldWidget fieldName="planId" field={field.children.planId} />
          <TextFieldWidget
            fieldName="totalAgreedAmount"
            field={field.children.totalAgreedAmount}
          />
          <NumberFieldWidget
            fieldName="instalmentCount"
            field={field.children.instalmentCount}
          />
          <TextFieldWidget
            fieldName="firstDueDate"
            field={field.children.firstDueDate}
          />
          <SelectFieldWidget
            fieldName="cadence"
            field={field.children.cadence}
          />
          {cadence === "CUSTOM_DAYS" && (
            <NumberFieldWidget
              fieldName="intervalDays"
              field={field.children.intervalDays}
            />
          )}
        </AdminFormSection>
      )}

      {(action === "mark_defaulted" || action === "cancel_plan") && (
        <AdminFormSection title={t("fields.planId")} columns={1}>
          <TextFieldWidget fieldName="planId" field={field.children.planId} />
        </AdminFormSection>
      )}

      <AdminFormSection title={t("fields.note")} columns={1}>
        <TextareaFieldWidget fieldName="note" field={field.children.note} />
      </AdminFormSection>

      {previewSchedule && previewSchedule.length > 0 && (
        <SectionGroup title={t("instalments.previewSection")}>
          <RecordTable
            label={t("instalments.previewSection")}
            columns={[
              { id: "index", label: t("fields.instalmentIndex") },
              { id: "dueDate", label: t("fields.dueDate") },
              { id: "amount", label: t("fields.amount") },
            ]}
            rows={previewSchedule.map((item) => ({
              id: String(item.index),
              cells: {
                index: t("instalments.instalmentNumber", { index: item.index }),
                dueDate: formatDocDate(item.dueDate, locale),
                amount: item.amount,
              },
            }))}
            compact={
              <Div className="flex flex-col gap-1.5">
                {previewSchedule.map((item) => (
                  <ListItem
                    key={item.index}
                    title={t("instalments.instalmentNumber", {
                      index: item.index,
                    })}
                    subtitle={formatDocDate(item.dueDate, locale)}
                    meta={item.amount}
                  />
                ))}
              </Div>
            }
          />
        </SectionGroup>
      )}
    </AdminForm>
  );
}
