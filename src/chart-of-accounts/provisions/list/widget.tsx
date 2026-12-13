"use client";

import { Button } from "next-vibe/ui/components/button";
import { DetailField, DetailGrid } from "next-vibe/ui/components/detail-grid";
import { Div } from "next-vibe/ui/components/div";
import { EmptyBlock } from "next-vibe/ui/components/empty-block";
import { ChevronLeft } from "next-vibe/ui/components/icons/ChevronLeft";
import { Plus } from "next-vibe/ui/components/icons/Plus";
import { Shield } from "next-vibe/ui/components/icons/Shield";
import { ListItem } from "next-vibe/ui/components/list-item";
import { MetricCard } from "next-vibe/ui/components/metric-card";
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
  useWidgetNavigation,
  useWidgetResponseOnly,
  useWidgetTranslation,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { type JSX, useEffect } from "react";

import { useToolCompanyId } from "@/companies/_shared/workspace-company-context";
import { DocumentScopePicker } from "@/finance/document-list-ui";

import journalEntryGetDef from "../../journal/[entryId]/get/definition";
import provisionActionDef from "../[provisionId]/action/definition";
import provisionsCreateDef from "../create/definition";
import {
  PROVISION_KINDS,
  PROVISION_STATUSES,
  type ProvisionEventType,
  type ProvisionKind,
  type ProvisionStatus,
} from "../enum";
import { formatCents, todayIsoDate } from "../model";
import type definition from "./definition";

const ALL_FILTER = "__all__";

function isProvisionKind(value: string): value is ProvisionKind {
  return PROVISION_KINDS.some((item) => item === value);
}

function isProvisionStatus(value: string): value is ProvisionStatus {
  return PROVISION_STATUSES.some((item) => item === value);
}

function statusVariant(
  status: ProvisionStatus,
): "info" | "success" | "warning" | "muted" {
  switch (status) {
    case "DRAFT":
      return "warning";
    case "POSTED":
      return "info";
    case "PARTIALLY_RELEASED":
      return "info";
    case "RELEASED":
    case "UTILIZED":
      return "success";
    default: {
      const exhaustive: never = status;
      return exhaustive;
    }
  }
}

export function ProvisionsListWidget(): JSX.Element {
  const data = useWidgetValue<typeof definition.GET>();
  const form = useWidgetForm<typeof definition.GET>();
  const navigation = useWidgetNavigation();
  const t = useWidgetTranslation<typeof definition.GET>();
  const locale = useWidgetLocale();
  const interactive = useWidgetIsInteractive();
  const responseOnly = useWidgetResponseOnly();
  const showActions = interactive && !responseOnly;
  const toolCompanyId = useToolCompanyId();

  const companyId = form.watch("companyId") ?? toolCompanyId;
  const kind = form.watch("kind");
  const status = form.watch("status");
  const includeAgingPreview = Boolean(form.watch("includeAgingPreview"));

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

  const scoped =
    data && (companyId ?? data.scopeCompanyId) === data.scopeCompanyId
      ? data
      : undefined;

  const openJournal = (entryId: string): void => {
    navigation.push(journalEntryGetDef.GET, {
      urlPathParams: { entryId },
    });
  };

  const openCreate = (prefill?: {
    kind?: ProvisionKind;
    title?: string;
    basisSummary?: string;
    originalAmountCents?: number;
    currency?: string;
  }): void => {
    navigation.push(provisionsCreateDef.POST, {
      data: {
        ...(companyId ? { companyId } : {}),
        ...(prefill ?? {}),
      },
    });
  };

  const openAction = (
    provisionId: string,
    eventType: ProvisionEventType,
    amountCents: number,
  ): void => {
    navigation.push(provisionActionDef.POST, {
      urlPathParams: { provisionId },
      data: {
        ...(companyId ? { companyId } : {}),
        eventType,
        eventDate: todayIsoDate(),
        amountCents,
        idempotencyKey: `${eventType.toLowerCase()}-${provisionId}-${Date.now().toString(36)}`,
      },
    });
  };

  const provisions = scoped?.provisions ?? [];
  const reconciliation = scoped?.reconciliationByCurrency ?? [];
  const primaryRecon = reconciliation[0];
  const agingPreview = scoped?.agingPreview ?? null;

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
                onClick={() => {
                  form.setValue("includeAgingPreview", !includeAgingPreview, {
                    shouldDirty: true,
                  });
                }}
              >
                {includeAgingPreview
                  ? t("list.hideAgingPreview")
                  : t("list.showAgingPreview")}
              </Button>
              {scoped?.canWrite !== false && (
                <Button type="button" size="sm" onClick={() => openCreate()}>
                  <Plus className="mr-1 h-4 w-4" />
                  {t("list.createAction")}
                </Button>
              )}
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
          <Div className="min-w-48">
            <Select
              value={kind ?? ALL_FILTER}
              onValueChange={(value) => {
                form.setValue(
                  "kind",
                  value === ALL_FILTER || !isProvisionKind(value)
                    ? undefined
                    : value,
                  { shouldDirty: true },
                );
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder={t("list.allKinds")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_FILTER}>{t("list.allKinds")}</SelectItem>
                {PROVISION_KINDS.map((item) => (
                  <SelectItem key={item} value={item}>
                    {t(`kind.${item}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Div>
          <Div className="min-w-44">
            <Select
              value={status ?? ALL_FILTER}
              onValueChange={(value) => {
                form.setValue(
                  "status",
                  value === ALL_FILTER || !isProvisionStatus(value)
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
                {PROVISION_STATUSES.map((item) => (
                  <SelectItem key={item} value={item}>
                    {t(`status.${item}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Div>
        </Div>
      )}

      {!companyId && showActions ? (
        <Div className="rounded-lg border border-dashed bg-card">
          <EmptyBlock
            size="compact"
            icon={<Shield className="h-5 w-5" />}
            title={t("list.pickCompany")}
          />
        </Div>
      ) : scoped ? (
        <>
          <Div className="grid gap-3 @sm:grid-cols-2 @lg:grid-cols-4">
            <MetricCard
              label={t("list.totalProvisions")}
              value={scoped.total}
            />
            <MetricCard
              label={t("list.activeBalance")}
              value={
                primaryRecon
                  ? formatMoney(
                      formatCents(primaryRecon.totalRemainingCents),
                      primaryRecon.currency,
                      locale,
                    )
                  : "0.00"
              }
            />
            <MetricCard
              label={t("list.totalUtilized")}
              value={
                primaryRecon
                  ? formatMoney(
                      formatCents(primaryRecon.totalUtilizedCents),
                      primaryRecon.currency,
                      locale,
                    )
                  : "0.00"
              }
            />
            <MetricCard
              label={t("list.totalReleased")}
              value={
                primaryRecon
                  ? formatMoney(
                      formatCents(primaryRecon.totalReleasedCents),
                      primaryRecon.currency,
                      locale,
                    )
                  : "0.00"
              }
            />
          </Div>

          {reconciliation.length > 0 && (
            <SectionGroup title={t("list.reconciliationTitle")}>
              <RecordTable
                label={t("list.reconciliationTitle")}
                columns={[
                  { id: "currency", label: t("fields.currency") },
                  {
                    id: "registerRemaining",
                    label: t("list.registerRemaining"),
                  },
                  { id: "glNetCredit", label: t("list.glNetCredit") },
                  { id: "variance", label: t("list.variance") },
                ]}
                rows={reconciliation.map((row) => ({
                  id: row.currency,
                  cells: {
                    currency: row.currency,
                    registerRemaining: formatMoney(
                      formatCents(row.totalRemainingCents),
                      row.currency,
                      locale,
                    ),
                    glNetCredit: formatMoney(
                      formatCents(row.glPostedNetCreditCents),
                      row.currency,
                      locale,
                    ),
                    variance: formatMoney(
                      formatCents(row.varianceCents),
                      row.currency,
                      locale,
                    ),
                  },
                }))}
                compact={
                  <Div className="flex flex-col gap-2">
                    {reconciliation.map((row) => (
                      <ListItem
                        key={row.currency}
                        title={row.currency}
                        subtitle={`${t("list.registerRemaining")}: ${formatMoney(formatCents(row.totalRemainingCents), row.currency, locale)} · ${t("list.glNetCredit")}: ${formatMoney(formatCents(row.glPostedNetCreditCents), row.currency, locale)}`}
                        meta={formatMoney(
                          formatCents(row.varianceCents),
                          row.currency,
                          locale,
                        )}
                      />
                    ))}
                  </Div>
                }
              />
            </SectionGroup>
          )}

          {agingPreview && (
            <SectionGroup
              title={`${t("list.agingPreviewTitle")} (${agingPreview.currency})`}
            >
              <Div className="flex flex-col gap-3">
                <ResultBanner
                  variant="warning"
                  title={`${t("list.agingPreviewTitle")} · ${agingPreview.currency}`}
                  message={t("list.agingDisclaimer")}
                />

                {agingPreview.byCurrency.length > 0 &&
                  showActions &&
                  scoped.canWrite && (
                    <Div className="flex flex-wrap gap-2">
                      {agingPreview.byCurrency.map((curr) =>
                        curr.suggestedAllowanceCents > 0 ? (
                          <Button
                            key={curr.currency}
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              openCreate({
                                kind: "BAD_DEBT_ALLOWANCE",
                                title: `Bad-debt allowance (${agingPreview.asOfDate})`,
                                basisSummary: `AR aging preview (${curr.currency}) as of ${agingPreview.asOfDate} (${curr.overdueInvoiceCount} overdue invoices)`,
                                originalAmountCents:
                                  curr.suggestedAllowanceCents,
                                currency: curr.currency,
                              })
                            }
                          >
                            <Plus className="mr-1 h-4 w-4" />
                            {`${t("list.createFromAgingAction")} (${formatMoney(formatCents(curr.suggestedAllowanceCents), curr.currency, locale)})`}
                          </Button>
                        ) : null,
                      )}
                    </Div>
                  )}

                <RecordTable
                  label={`${t("list.agingTiersTitle")} (${agingPreview.currency})`}
                  columns={[
                    { id: "tier", label: t("fields.agingTier") },
                    { id: "currency", label: t("fields.currency") },
                    { id: "rate", label: t("fields.ratePercent") },
                    { id: "count", label: t("fields.invoiceCount") },
                    { id: "overdue", label: t("fields.overdueAmount") },
                    { id: "suggested", label: t("fields.suggestedAllowance") },
                  ]}
                  rows={agingPreview.tiers.map((tier) => ({
                    id: tier.label,
                    cells: {
                      tier: tier.label,
                      currency: agingPreview.currency,
                      rate: `${tier.ratePercent}%`,
                      count: String(tier.invoiceCount),
                      overdue: formatMoney(
                        formatCents(tier.overdueAmountCents),
                        agingPreview.currency,
                        locale,
                      ),
                      suggested: formatMoney(
                        formatCents(tier.suggestedAllowanceCents),
                        agingPreview.currency,
                        locale,
                      ),
                    },
                  }))}
                  compact={
                    <Div className="flex flex-col gap-2">
                      {agingPreview.tiers.map((tier) => (
                        <ListItem
                          key={tier.label}
                          title={`${tier.label} (${tier.ratePercent}% · ${agingPreview.currency})`}
                          subtitle={`${tier.invoiceCount} · ${formatMoney(formatCents(tier.overdueAmountCents), agingPreview.currency, locale)}`}
                          meta={formatMoney(
                            formatCents(tier.suggestedAllowanceCents),
                            agingPreview.currency,
                            locale,
                          )}
                        />
                      ))}
                    </Div>
                  }
                />

                {agingPreview.invoices.length === 0 ? (
                  <Span className="text-sm text-muted-foreground">
                    {t("list.agingEmpty")}
                  </Span>
                ) : (
                  <RecordTable
                    label={t("list.agingInvoicesTitle")}
                    columns={[
                      { id: "invoice", label: t("fields.invoiceNumber") },
                      {
                        id: "counterparty",
                        label: t("fields.counterpartyName"),
                      },
                      { id: "dueDate", label: t("fields.dueDate") },
                      { id: "days", label: t("fields.daysOverdue") },
                      { id: "tier", label: t("fields.agingTier") },
                      { id: "open", label: t("fields.overdueAmount") },
                      {
                        id: "suggested",
                        label: t("fields.suggestedAllowance"),
                      },
                    ]}
                    rows={agingPreview.invoices.map((inv) => ({
                      id: inv.invoiceId,
                      cells: {
                        invoice: inv.invoiceNumber ?? inv.invoiceId,
                        counterparty: inv.counterpartyName ?? "-",
                        dueDate: formatDocDate(inv.dueDate, locale),
                        days: String(inv.daysOverdue),
                        tier: `${inv.tierLabel} (${inv.ratePercent}%)`,
                        open: formatMoney(
                          formatCents(inv.openAmountCents),
                          inv.currency,
                          locale,
                        ),
                        suggested: formatMoney(
                          formatCents(inv.suggestedAllowanceCents),
                          inv.currency,
                          locale,
                        ),
                      },
                    }))}
                    compact={
                      <Div className="flex flex-col gap-2">
                        {agingPreview.invoices.map((inv) => (
                          <ListItem
                            key={inv.invoiceId}
                            title={inv.invoiceNumber ?? inv.invoiceId}
                            subtitle={`${inv.daysOverdue}d · ${inv.tierLabel}`}
                            meta={formatMoney(
                              formatCents(inv.suggestedAllowanceCents),
                              inv.currency,
                              locale,
                            )}
                          />
                        ))}
                      </Div>
                    }
                  />
                )}
              </Div>
            </SectionGroup>
          )}

          {provisions.length === 0 ? (
            <Div className="rounded-lg border border-dashed bg-card">
              <EmptyBlock
                size="compact"
                icon={<Shield className="h-5 w-5" />}
                title={t("list.empty")}
              />
            </Div>
          ) : (
            <Div className="flex flex-col gap-5">
              {provisions.map((item) => {
                const isActivePosted =
                  item.status === "POSTED" ||
                  item.status === "PARTIALLY_RELEASED";
                return (
                  <SectionGroup
                    key={item.id}
                    title={`${item.provisionNumber} · ${item.title}`}
                  >
                    <Div className="flex flex-wrap items-center justify-between gap-2 pb-2">
                      <Div className="flex flex-wrap items-center gap-2">
                        <StatusPill
                          status={item.kind}
                          variant="info"
                          label={t(`kind.${item.kind}`)}
                        />
                        <StatusPill
                          status={item.status}
                          variant={statusVariant(item.status)}
                          label={t(`status.${item.status}`)}
                        />
                      </Div>

                      {showActions && scoped.canWrite && (
                        <Div className="flex flex-wrap gap-2">
                          {item.status === "DRAFT" && (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() =>
                                openAction(
                                  item.id,
                                  "POST",
                                  item.originalAmountCents,
                                )
                              }
                            >
                              {t("list.actionPost")}
                            </Button>
                          )}
                          {isActivePosted && (
                            <>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  openAction(
                                    item.id,
                                    "INCREASE",
                                    item.remainingAmountCents,
                                  )
                                }
                              >
                                {t("list.actionIncrease")}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  openAction(
                                    item.id,
                                    "UTILIZE",
                                    item.remainingAmountCents,
                                  )
                                }
                              >
                                {t("list.actionUtilize")}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  openAction(
                                    item.id,
                                    "RELEASE",
                                    item.remainingAmountCents,
                                  )
                                }
                              >
                                {t("list.actionRelease")}
                              </Button>
                            </>
                          )}
                        </Div>
                      )}
                    </Div>

                    <DetailGrid>
                      <DetailField
                        label={t("fields.originalAmountCents")}
                        value={formatMoney(
                          formatCents(item.originalAmountCents),
                          item.currency,
                          locale,
                        )}
                      />
                      <DetailField
                        label={t("fields.remainingAmountCents")}
                        value={formatMoney(
                          formatCents(item.remainingAmountCents),
                          item.currency,
                          locale,
                        )}
                      />
                      <DetailField
                        label={t("fields.utilizedAmountCents")}
                        value={formatMoney(
                          formatCents(item.utilizedAmountCents),
                          item.currency,
                          locale,
                        )}
                      />
                      <DetailField
                        label={t("fields.releasedAmountCents")}
                        value={formatMoney(
                          formatCents(item.releasedAmountCents),
                          item.currency,
                          locale,
                        )}
                      />
                      <DetailField
                        label={t("fields.expenseAccountId")}
                        value={`${item.expenseAccountCode} · ${item.expenseAccountName}`}
                      />
                      <DetailField
                        label={t("fields.provisionAccountId")}
                        value={`${item.provisionAccountCode} · ${item.provisionAccountName}`}
                      />
                      <DetailField
                        label={t("list.basisLabel")}
                        value={item.basisSummary}
                      />
                      <DetailField
                        label={t("list.effectiveDateLabel")}
                        value={formatDocDate(item.effectiveDate, locale)}
                      />
                      {item.counterpartyName && (
                        <DetailField
                          label={t("list.counterpartyLabel")}
                          value={item.counterpartyName}
                        />
                      )}
                      {item.sourceDocumentRef && (
                        <DetailField
                          label={t("list.sourceDocLabel")}
                          value={item.sourceDocumentRef}
                        />
                      )}
                      {item.reviewDate && (
                        <DetailField
                          label={t("list.reviewDateLabel")}
                          value={formatDocDate(item.reviewDate, locale)}
                        />
                      )}
                    </DetailGrid>

                    {item.events.length === 0 ? (
                      <Span className="text-xs text-muted-foreground">
                        {t("list.noEvents")}
                      </Span>
                    ) : (
                      <RecordTable
                        label={t("list.eventsHistoryTitle")}
                        columns={[
                          { id: "eventType", label: t("fields.eventType") },
                          { id: "eventDate", label: t("fields.eventDate") },
                          { id: "amount", label: t("fields.amountCents") },
                          {
                            id: "counterAccount",
                            label: t("fields.counterAccountId"),
                          },
                          {
                            id: "journalEntry",
                            label: t("fields.journalEntryNumber"),
                          },
                          { id: "notes", label: t("fields.notes") },
                        ]}
                        rows={item.events.map((evt) => {
                          const journalCell = showActions ? (
                            <Button
                              type="button"
                              variant="link"
                              size="sm"
                              className="h-auto px-0 font-mono"
                              onClick={() => openJournal(evt.journalEntryId)}
                            >
                              {evt.journalEntryNumber}
                            </Button>
                          ) : (
                            <Span className="font-mono">
                              {evt.journalEntryNumber}
                            </Span>
                          );
                          return {
                            id: evt.id,
                            cells: {
                              eventType: t(`eventType.${evt.eventType}`),
                              eventDate: formatDocDate(evt.eventDate, locale),
                              amount: formatMoney(
                                formatCents(evt.amountCents),
                                item.currency,
                                locale,
                              ),
                              counterAccount: evt.counterAccountCode
                                ? `${evt.counterAccountCode} · ${evt.counterAccountName ?? ""}`
                                : "-",
                              journalEntry: journalCell,
                              notes: evt.notes ?? "-",
                            },
                          };
                        })}
                        compact={
                          <Div className="flex flex-col gap-2">
                            {item.events.map((evt) => (
                              <ListItem
                                key={evt.id}
                                title={t(`eventType.${evt.eventType}`)}
                                subtitle={`${formatDocDate(evt.eventDate, locale)} · ${formatMoney(formatCents(evt.amountCents), item.currency, locale)}`}
                                meta={evt.journalEntryNumber}
                                onClick={
                                  showActions
                                    ? () => openJournal(evt.journalEntryId)
                                    : undefined
                                }
                              />
                            ))}
                          </Div>
                        }
                      />
                    )}
                  </SectionGroup>
                );
              })}
            </Div>
          )}
        </>
      ) : null}
    </WidgetShell>
  );
}
