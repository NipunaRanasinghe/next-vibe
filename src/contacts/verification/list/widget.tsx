"use client";

import { toIntlLocale } from "next-vibe/core/i18n/core/language-utils";
import { Button } from "next-vibe/ui/components/button";
import { DetailField, DetailGrid } from "next-vibe/ui/components/detail-grid";
import { Div } from "next-vibe/ui/components/div";
import { EmptyBlock } from "next-vibe/ui/components/empty-block";
import { RefreshCw } from "next-vibe/ui/components/icons/RefreshCw";
import { UserCheck } from "next-vibe/ui/components/icons/UserCheck";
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
import {
  StatusPill,
  type StatusPillVariant,
} from "next-vibe/ui/components/status-pill";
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

import checkDef from "../check/definition";
import {
  VerificationCheckKindDB,
  type VerificationCheckKindValue,
  VerificationStatus,
  VerificationStatusDB,
  type VerificationStatusValue,
} from "../enum";
import recheckDef from "../recheck/definition";
import type { VerificationResultDto } from "../schema";
import type definition from "./definition";

const ALL_FILTER = "__all__";

function statusVariant(
  status: typeof VerificationStatusValue,
): StatusPillVariant {
  switch (status) {
    case VerificationStatus.VERIFIED:
      return "success";
    case VerificationStatus.WARNING:
    case VerificationStatus.NOT_REGISTERED:
      return "danger";
    case VerificationStatus.UNAVAILABLE:
      return "warning";
    case VerificationStatus.MISSING_IDENTIFIER:
      return "info";
    case VerificationStatus.NOT_CONFIGURED:
    default:
      return "muted";
  }
}

function isStatus(value: string): value is typeof VerificationStatusValue {
  return VerificationStatusDB.some((item) => item === value);
}

function isCheckKind(
  value: string,
): value is typeof VerificationCheckKindValue {
  return VerificationCheckKindDB.some((item) => item === value);
}

/** Detail rows of one result, only the facts the register returned. */
function useDetailRows(): (
  result: VerificationResultDto,
) => { key: string; label: string; value: string }[] {
  const t = useWidgetTranslation<typeof definition.GET>();
  const locale = useWidgetLocale();
  const intlLocale = toIntlLocale(locale);
  const day = (value: string | null | undefined): string | null =>
    value ? formatDocDate(value, locale) : null;
  const yesNo = (value: boolean | null | undefined): string | null =>
    typeof value === "boolean"
      ? value
        ? t("details.yes")
        : t("details.no")
      : null;
  return (result) => {
    const d = result.details;
    const rows: { key: string; label: string; value: string }[] = [];
    const add = (
      key: string,
      label: string,
      value: string | null | undefined,
    ): void => {
      if (value !== null && value !== undefined && value !== "") {
        rows.push({ key, label, value });
      }
    };

    add("subject", t("fields.subject"), result.subject);
    add("registryName", t("details.registryName"), d.registryName);
    add("registryAddress", t("details.registryAddress"), d.registryAddress);
    add("nameMatches", t("details.nameMatches"), yesNo(d.nameMatches));
    add("legalForm", t("details.legalForm"), d.legalForm);
    add(
      "registeredSince",
      t("details.registeredSince"),
      day(d.registeredSince),
    );
    add("terminatedOn", t("details.terminatedOn"), day(d.terminatedOn));
    add(
      "unreliablePayer",
      t("details.unreliablePayer"),
      yesNo(d.unreliablePayer),
    );
    add("partnerIban", t("details.partnerIban"), d.partnerIban);
    if (d.publishedIbans) {
      add(
        "publishedIbans",
        t("details.publishedIbans"),
        d.publishedIbans.length > 0
          ? d.publishedIbans.join(", ")
          : t("details.none"),
      );
    }
    add(
      "debtAmount",
      t("details.debtAmount"),
      typeof d.debtAmount === "number"
        ? formatMoney(d.debtAmount, d.debtCurrency ?? "EUR", intlLocale)
        : null,
    );
    add(
      "lastStatementPeriodEnd",
      t("details.lastStatementPeriodEnd"),
      day(d.lastStatementPeriodEnd),
    );
    add(
      "lastStatementFiledOn",
      t("details.lastStatementFiledOn"),
      day(d.lastStatementFiledOn),
    );
    add(
      "statementCount",
      t("details.statementCount"),
      typeof d.statementCount === "number" ? String(d.statementCount) : null,
    );
    add(
      "activeProceedings",
      t("details.activeProceedings"),
      typeof d.activeProceedings === "number"
        ? String(d.activeProceedings)
        : null,
    );
    if (d.proceedings && d.proceedings.length > 0) {
      add(
        "proceedings",
        t("details.proceedings"),
        d.proceedings
          .map((proceeding) =>
            [
              proceeding.reference,
              proceeding.state,
              proceeding.startedOn ? day(proceeding.startedOn) : null,
            ]
              .filter((part) => part)
              .join(", "),
          )
          .join("; "),
      );
    }
    add(
      "consultationNumber",
      t("details.consultationNumber"),
      d.consultationNumber,
    );
    add(
      "notConfiguredReason",
      t("details.notConfiguredReason"),
      d.notConfiguredReason ? t(d.notConfiguredReason) : null,
    );
    add("errorCode", t("details.errorCode"), d.errorCode);
    add("sourceDate", t("fields.sourceDate"), day(result.sourceDate));
    add("checkedAt", t("fields.checkedAt"), day(result.checkedAt));
    add("attribution", t("details.attribution"), d.attribution);
    return rows;
  };
}

/**
 * One card per check with its warnings and the register facts. Shared by the
 * check and recheck widgets (this list widget owns the result rendering).
 */
export function VerificationResultCards({
  results,
  showPartner,
}: {
  results: readonly VerificationResultDto[];
  showPartner: boolean;
}): JSX.Element {
  const t = useWidgetTranslation<typeof definition.GET>();
  const detailRows = useDetailRows();
  if (results.length === 0) {
    return (
      <Div className="rounded-lg border border-dashed bg-card">
        <EmptyBlock
          size="compact"
          icon={<UserCheck className="h-5 w-5" />}
          title={t("check.empty")}
        />
      </Div>
    );
  }
  return (
    <Div className="flex flex-col gap-4">
      {results.map((result) => (
        <SectionGroup
          key={result.id ?? `${result.partnerId}-${result.checkKind}`}
          title={
            showPartner
              ? `${result.partnerName} · ${t(result.checkKind)}`
              : t(result.checkKind)
          }
        >
          <Div className="flex flex-wrap items-center gap-2 pb-2">
            <StatusPill
              status={result.status}
              variant={statusVariant(result.status)}
              label={t(result.status)}
            />
            <StatusPill
              status={result.provider}
              variant="muted"
              label={t(result.provider)}
            />
            {result.stale && (
              <StatusPill
                status="stale"
                variant="warning"
                label={t("fields.stale")}
              />
            )}
          </Div>
          {(result.details.warnings ?? []).map((warning) => (
            <ResultBanner
              key={warning}
              variant="danger"
              title={t(`warnings.${warning}`)}
            />
          ))}
          <DetailGrid>
            {detailRows(result).map((row) => (
              <DetailField key={row.key} label={row.label} value={row.value} />
            ))}
          </DetailGrid>
        </SectionGroup>
      ))}
    </Div>
  );
}

export function VerificationListWidget(): JSX.Element {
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
  const status = form.watch("status");
  const checkKind = form.watch("checkKind");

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
  const items = scoped?.items ?? [];

  const openCheck = (partnerId?: string): void => {
    navigation.push(checkDef.POST, {
      data: {
        ...(companyId ? { companyId } : {}),
        ...(partnerId ? { partnerId } : {}),
      },
    });
  };

  const openRecheck = (): void => {
    navigation.push(recheckDef.POST, {
      data: companyId ? { companyId } : {},
    });
  };

  const statusPill = (item: VerificationResultDto): JSX.Element => (
    <StatusPill
      status={item.status}
      variant={statusVariant(item.status)}
      label={t(item.status)}
    />
  );

  const firstWarning = (item: VerificationResultDto): string => {
    const warning = item.details.warnings?.[0];
    if (warning) {
      return t(`warnings.${warning}`);
    }
    if (item.details.notConfiguredReason) {
      return t(item.details.notConfiguredReason);
    }
    return item.details.registryName ?? item.subject ?? "";
  };

  return (
    <WidgetShell layout="page">
      <WidgetHeader
        size="page"
        title={t("list.title")}
        subtitle={t("list.description")}
        actions={
          showActions ? (
            <Div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={openRecheck}
              >
                <RefreshCw className="mr-1 h-4 w-4" />
                {t("list.recheckAction")}
              </Button>
              <Button type="button" size="sm" onClick={() => openCheck()}>
                <UserCheck className="mr-1 h-4 w-4" />
                {t("list.verifyAction")}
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
          <Div className="min-w-44">
            <Select
              value={status ?? ALL_FILTER}
              onValueChange={(value) => {
                form.setValue(
                  "status",
                  value === ALL_FILTER || !isStatus(value) ? undefined : value,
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
                {VerificationStatusDB.map((item) => (
                  <SelectItem key={item} value={item}>
                    {t(item)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Div>
          <Div className="min-w-56">
            <Select
              value={checkKind ?? ALL_FILTER}
              onValueChange={(value) => {
                form.setValue(
                  "checkKind",
                  value === ALL_FILTER || !isCheckKind(value)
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
                {VerificationCheckKindDB.map((item) => (
                  <SelectItem key={item} value={item}>
                    {t(item)}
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
            icon={<UserCheck className="h-5 w-5" />}
            title={t("list.pickCompany")}
          />
        </Div>
      ) : scoped ? (
        <>
          <Div className="grid gap-3 @sm:grid-cols-3">
            <MetricCard label={t("fields.total")} value={scoped.total} />
            <MetricCard
              label={t("fields.warnings")}
              value={scoped.warnings}
              variant={scoped.warnings > 0 ? "danger" : "default"}
            />
            <MetricCard
              label={t("fields.stale")}
              value={scoped.stale}
              variant={scoped.stale > 0 ? "warning" : "default"}
            />
          </Div>
          <RecordTable
            label={t("fields.items")}
            columns={[
              { id: "partner", label: t("fields.partnerName") },
              { id: "check", label: t("fields.checkKind") },
              { id: "status", label: t("fields.status") },
              { id: "note", label: t("fields.warnings") },
              { id: "checkedAt", label: t("fields.checkedAt") },
            ]}
            rows={items.map((item) => ({
              id: item.id ?? `${item.partnerId}-${item.checkKind}`,
              onOpen: showActions ? () => openCheck(item.partnerId) : undefined,
              cells: {
                partner: item.partnerName,
                check: t(item.checkKind),
                status: statusPill(item),
                note: firstWarning(item),
                checkedAt: `${formatDocDate(item.checkedAt, locale)}${item.stale ? ` · ${t("fields.stale")}` : ""}`,
              },
            }))}
            empty={items.length === 0 ? { title: t("list.empty") } : undefined}
            compact={
              <Div className="flex flex-col gap-2">
                {items.map((item) => (
                  <ListItem
                    key={item.id ?? `${item.partnerId}-${item.checkKind}`}
                    title={item.partnerName}
                    subtitle={`${t(item.checkKind)} · ${firstWarning(item)}`}
                    meta={
                      <StatusPill
                        status={item.status}
                        variant={statusVariant(item.status)}
                        label={t(item.status)}
                      />
                    }
                    onClick={
                      showActions ? () => openCheck(item.partnerId) : undefined
                    }
                  />
                ))}
                {items.length === 0 && (
                  <Span className="text-sm text-muted-foreground">
                    {t("list.empty")}
                  </Span>
                )}
              </Div>
            }
          />
        </>
      ) : undefined}
    </WidgetShell>
  );
}
