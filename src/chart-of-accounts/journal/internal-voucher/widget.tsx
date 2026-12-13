"use client";

import { Button } from "next-vibe/ui/components/button";
import { DetailField, DetailGrid } from "next-vibe/ui/components/detail-grid";
import { Div } from "next-vibe/ui/components/div";
import { EmptyBlock } from "next-vibe/ui/components/empty-block";
import { ChevronLeft } from "next-vibe/ui/components/icons/ChevronLeft";
import { FileText } from "next-vibe/ui/components/icons/FileText";
import { Plus } from "next-vibe/ui/components/icons/Plus";
import { Trash2 } from "next-vibe/ui/components/icons/Trash2";
import { Input } from "next-vibe/ui/components/input";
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
  useWidgetDisabled,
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
import { SelectFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/select-field/widget";
import { TextFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/text-field/widget";
import { TextareaFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/textarea-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import { type JSX, useEffect, useMemo, useRef, useState } from "react";
import { useFieldArray } from "react-hook-form";

import { useToolCompanyId } from "@/companies/_shared/workspace-company-context";
import { DocumentScopePicker } from "@/finance/document-list-ui";

import { LineType } from "../../enum";
import { journalLineType } from "../../shared/journal-validation";
import journalEntryGetDef from "../[entryId]/get/definition";
import draftContextDef from "../create/context/definition";
import templateDetailDef from "../templates/[templateId]/definition";
import journalTemplatesDef from "../templates/definition";
import definitions from "./definition";
import {
  INTERNAL_VOUCHER_STATUSES,
  INTERNAL_VOUCHER_TYPES,
  type InternalVoucherStatus,
  type InternalVoucherType,
} from "./enum";

const ALL_FILTER = "__all__";
const NO_TEMPLATE = "__none__";

function isVoucherType(value: string): value is InternalVoucherType {
  return INTERNAL_VOUCHER_TYPES.some((item) => item === value);
}

function isVoucherStatus(value: string): value is InternalVoucherStatus {
  return INTERNAL_VOUCHER_STATUSES.some((item) => item === value);
}

export function InternalVoucherListWidget(): JSX.Element {
  const data = useWidgetValue<typeof definitions.GET>();
  const form = useWidgetForm<typeof definitions.GET>();
  const navigation = useWidgetNavigation();
  const t = useWidgetTranslation<typeof definitions.GET>();
  const locale = useWidgetLocale();
  const disabled = useWidgetDisabled();
  const interactive = useWidgetIsInteractive();
  const responseOnly = useWidgetResponseOnly();
  const showActions = interactive && !responseOnly;
  const toolCompanyId = useToolCompanyId();
  const companyId = form.watch("companyId") ?? toolCompanyId;
  const voucherType = form.watch("voucherType");
  const status = form.watch("status");
  const page = form.watch("page") ?? 1;
  const pageSize = form.watch("pageSize") ?? 25;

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

  const openJournalEntry = (entryId: string): void => {
    navigation.push(journalEntryGetDef.GET, {
      urlPathParams: { entryId },
    });
  };

  const openCreate = (): void => {
    navigation.push(definitions.POST, {
      data: companyId ? { companyId } : undefined,
    });
  };

  const postedCount = (scoped?.vouchers ?? []).filter(
    (item) => item.status === "POSTED",
  ).length;

  const rows = (scoped?.vouchers ?? []).map((voucher) => {
    const voucherNumberCell = (
      <Span className="font-mono font-medium">{voucher.voucherNumber}</Span>
    );
    const voucherTypeCell = (
      <StatusPill
        status={voucher.voucherType}
        variant="info"
        label={t(`voucherType.${voucher.voucherType}`)}
      />
    );
    const journalEntryCell = showActions ? (
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-auto px-0 font-mono"
        onClick={() => openJournalEntry(voucher.journalEntryId)}
      >
        {voucher.journalEntryNumber}
      </Button>
    ) : (
      <Span className="font-mono">{voucher.journalEntryNumber}</Span>
    );
    const statusCell = (
      <StatusPill
        status={voucher.status}
        variant={voucher.status === "POSTED" ? "success" : "muted"}
        label={t(`voucherStatus.${voucher.status}`)}
      />
    );
    return {
      id: voucher.id,
      voucher,
      cells: {
        voucherNumber: voucherNumberCell,
        accountingDate: formatDocDate(voucher.accountingDate, locale),
        voucherType: voucherTypeCell,
        evidenceReference: voucher.evidenceReference,
        description: voucher.description,
        amount: formatMoney(voucher.totalDebit, voucher.currency, locale),
        journalEntry: journalEntryCell,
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
          showActions && scoped?.canWrite !== false ? (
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
              required
              value={companyId}
              onSelect={(next) => {
                form.setValue("page", 1, { shouldDirty: true });
                form.setValue("companyId", next, {
                  shouldDirty: true,
                  shouldValidate: true,
                });
              }}
            />
          )}
          <Div className="min-w-44">
            <Select
              value={voucherType ?? ALL_FILTER}
              onValueChange={(value) => {
                form.setValue("page", 1, { shouldDirty: true });
                form.setValue(
                  "voucherType",
                  value === ALL_FILTER || !isVoucherType(value)
                    ? undefined
                    : value,
                  { shouldDirty: true },
                );
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder={t("list.allTypes")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_FILTER}>{t("list.allTypes")}</SelectItem>
                {INTERNAL_VOUCHER_TYPES.map((item) => (
                  <SelectItem key={item} value={item}>
                    {t(`voucherType.${item}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Div>
          <Div className="min-w-40">
            <Select
              value={status ?? ALL_FILTER}
              onValueChange={(value) => {
                form.setValue("page", 1, { shouldDirty: true });
                form.setValue(
                  "status",
                  value === ALL_FILTER || !isVoucherStatus(value)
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
                {INTERNAL_VOUCHER_STATUSES.map((item) => (
                  <SelectItem key={item} value={item}>
                    {t(`voucherStatus.${item}`)}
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
            icon={<FileText className="h-5 w-5" />}
            title={t("list.pickCompany")}
          />
        </Div>
      ) : scoped ? (
        <>
          <Div className="grid gap-3 @sm:grid-cols-2">
            <MetricCard label={t("list.totalLabel")} value={scoped.total} />
            <MetricCard label={t("list.postedLabel")} value={postedCount} />
          </Div>
          {rows.length > 0 ? (
            <RecordTable
              label={t("fields.vouchers")}
              columns={[
                { id: "voucherNumber", label: t("fields.voucherNumber") },
                { id: "accountingDate", label: t("fields.accountingDate") },
                { id: "voucherType", label: t("fields.voucherType") },
                {
                  id: "evidenceReference",
                  label: t("fields.evidenceReference"),
                },
                { id: "description", label: t("fields.description") },
                { id: "amount", label: t("fields.totalDebit") },
                {
                  id: "journalEntry",
                  label: t("fields.journalEntryNumber"),
                },
                { id: "status", label: t("fields.status") },
              ]}
              rows={rows.map(({ id, cells }) => ({ id, cells }))}
              compact={
                <Div className="flex flex-col gap-2">
                  {rows.map(({ id, voucher }) => (
                    <ListItem
                      key={id}
                      title={`${voucher.voucherNumber} · ${voucher.description}`}
                      subtitle={`${voucher.evidenceReference} · ${formatDocDate(voucher.accountingDate, locale)} · ${formatMoney(voucher.totalDebit, voucher.currency, locale)}`}
                      meta={voucher.journalEntryNumber}
                      onClick={
                        showActions
                          ? () => openJournalEntry(voucher.journalEntryId)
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
                icon={<FileText className="h-5 w-5" />}
                title={t("list.empty")}
              />
            </Div>
          )}
          {showActions && scoped.total > pageSize && (
            <Div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={disabled || page <= 1}
                onClick={() =>
                  form.setValue("page", page - 1, { shouldDirty: true })
                }
              >
                {t("list.previous")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={disabled || page * pageSize >= scoped.total}
                onClick={() =>
                  form.setValue("page", page + 1, { shouldDirty: true })
                }
              >
                {t("list.next")}
              </Button>
            </Div>
          )}
        </>
      ) : null}
    </WidgetShell>
  );
}

export function InternalVoucherCreateWidget({
  field: { children },
}: {
  field: typeof definitions.POST.fields;
}): JSX.Element {
  const data = useWidgetValue<typeof definitions.POST>();
  const form = useWidgetForm<typeof definitions.POST>();
  const navigation = useWidgetNavigation();
  const t = useWidgetTranslation<typeof definitions.POST>();
  const locale = useWidgetLocale();
  const logger = useWidgetLogger();
  const user = useWidgetUser();
  const disabled = useWidgetDisabled();
  const interactive = useWidgetIsInteractive();
  const responseOnly = useWidgetResponseOnly();
  const editing = interactive && !responseOnly && !data?.id;
  const toolCompanyId = useToolCompanyId();
  const companyId = form.watch("companyId") ?? toolCompanyId;
  const selectedTemplateId = form.watch("templateId");
  const watchedLines = form.watch("lines");
  const lines = useMemo(() => watchedLines ?? [], [watchedLines]);
  const appliedTemplateRef = useRef<string | undefined>(undefined);
  const [amountDrafts, setAmountDrafts] = useState<Record<string, string>>({});

  const lineArray = useFieldArray({
    control: form.control,
    name: "lines",
  });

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
    if (!form.getValues("accountingDate")) {
      form.setValue("accountingDate", new Date().toISOString().slice(0, 10), {
        shouldDirty: false,
      });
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
  const accounts = useMemo(
    () => companyScope?.accounts ?? [],
    [companyScope?.accounts],
  );
  const companyCurrency = companyScope?.currency ?? "EUR";
  const canWrite = companyScope ? companyScope.canWrite : true;

  const templatesOptions = useMemo(
    () => ({
      read: {
        initialState: { companyId, pageSize: 100 },
        queryOptions: { enabled: editing && Boolean(companyId) },
      },
    }),
    [companyId, editing],
  );
  const templatesRead = useEndpoint(
    journalTemplatesDef,
    templatesOptions,
    logger,
    user,
  ).read;
  const templatesList = templatesRead?.response?.success
    ? templatesRead.response.data.templates
    : [];

  const templateDetailOptions = useMemo(
    () => ({
      read: {
        initialState: { companyId },
        urlPathParams: { templateId: selectedTemplateId ?? "" },
        queryOptions: {
          enabled: editing && Boolean(companyId) && Boolean(selectedTemplateId),
        },
      },
    }),
    [companyId, editing, selectedTemplateId],
  );
  const templateDetailRead = useEndpoint(
    templateDetailDef,
    templateDetailOptions,
    logger,
    user,
  ).read;
  const templateDetail = templateDetailRead?.response?.success
    ? templateDetailRead.response.data
    : undefined;

  useEffect(() => {
    if (
      !editing ||
      !selectedTemplateId ||
      !templateDetail ||
      templateDetail.id !== selectedTemplateId ||
      appliedTemplateRef.current === selectedTemplateId
    ) {
      return;
    }
    appliedTemplateRef.current = selectedTemplateId;
    if (!form.getValues("description")) {
      form.setValue("description", templateDetail.description, {
        shouldDirty: true,
      });
    }
    form.setValue(
      "lines",
      templateDetail.lines.map((line) => ({
        accountId: line.accountId,
        type:
          journalLineType(line.type) === LineType.DEBIT ? "DEBIT" : "CREDIT",
        amount: line.amount,
        currency: templateDetail.currency,
        description: line.description ?? undefined,
      })),
      { shouldDirty: true, shouldValidate: true },
    );
    setAmountDrafts({});
  }, [editing, form, selectedTemplateId, templateDetail]);

  useEffect(() => {
    if (
      !editing ||
      accounts.length < 2 ||
      lines.length > 0 ||
      selectedTemplateId
    ) {
      return;
    }
    const first = accounts[0];
    const second = accounts[1];
    if (first && second) {
      form.setValue(
        "lines",
        [
          {
            accountId: first.id,
            type: "DEBIT",
            amount: 0,
            currency: companyCurrency,
            description: undefined,
          },
          {
            accountId: second.id,
            type: "CREDIT",
            amount: 0,
            currency: companyCurrency,
            description: undefined,
          },
        ],
        { shouldDirty: false },
      );
    }
  }, [
    accounts,
    companyCurrency,
    editing,
    form,
    lines.length,
    selectedTemplateId,
  ]);

  const balance = useMemo(() => {
    let debit = 0;
    let credit = 0;
    for (const line of lines) {
      const value = line.amount;
      if (!Number.isFinite(value) || value <= 0) {
        continue;
      }
      if (journalLineType(line.type) === LineType.DEBIT) {
        debit += Math.round(value * 100);
      } else {
        credit += Math.round(value * 100);
      }
    }
    const diff = Math.abs(debit - credit);
    return {
      debit: debit / 100,
      credit: credit / 100,
      diff: diff / 100,
      isBalanced: debit > 0 && diff === 0,
    };
  }, [lines]);

  const openJournalEntry = (entryId: string): void => {
    navigation.push(journalEntryGetDef.GET, {
      urlPathParams: { entryId },
    });
  };

  const openList = (): void => {
    navigation.push(definitions.GET, {
      data: companyId ? { companyId } : undefined,
    });
  };

  if (data?.id) {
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
                  {t("create.backToList")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => openJournalEntry(data.journalEntryId)}
                >
                  {t("create.openJournal")}
                </Button>
              </Div>
            ) : undefined
          }
        />
        <ResultBanner
          variant={data.idempotentReplay ? "info" : "success"}
          title={t("create.success")}
          message={
            data.idempotentReplay
              ? t("create.replayNotice", { voucherNumber: data.voucherNumber })
              : t("create.postedNotice", {
                  voucherNumber: data.voucherNumber,
                  entryNumber: data.journalEntryNumber,
                })
          }
        />
        <DetailGrid>
          <DetailField
            label={t("fields.voucherNumber")}
            value={data.voucherNumber}
          />
          <DetailField
            label={t("fields.journalEntryNumber")}
            value={data.journalEntryNumber}
          />
          <DetailField
            label={t("fields.voucherType")}
            value={t(`voucherType.${data.voucherTypeOut}`)}
          />
          <DetailField
            label={t("fields.accountingDate")}
            value={formatDocDate(data.accountingDateOut, locale)}
          />
          <DetailField
            label={t("fields.evidenceReference")}
            value={data.evidenceReferenceOut}
          />
          <DetailField
            label={t("fields.totalDebit")}
            value={formatMoney(data.totalDebit, data.currency, locale)}
          />
        </DetailGrid>
        <RecordTable
          label={t("fields.lines")}
          columns={[
            { id: "account", label: t("fields.accountId") },
            { id: "side", label: t("fields.side") },
            { id: "amount", label: t("fields.amount") },
            { id: "description", label: t("fields.lineDescription") },
          ]}
          rows={data.postedLines.map((line, index) => ({
            id: `${line.accountId}:${index}`,
            cells: {
              account: `${line.accountCode} · ${line.accountName}`,
              side:
                line.type === "DEBIT"
                  ? t("create.debitSide")
                  : t("create.creditSide"),
              amount: formatMoney(line.amount, line.currency, locale),
              description: line.description ?? "-",
            },
          }))}
          compact={
            <Div className="flex flex-col gap-2">
              {data.postedLines.map((line, index) => (
                <ListItem
                  key={`${line.accountId}:${index}`}
                  title={`${line.accountCode} · ${line.accountName}`}
                  subtitle={line.description ?? "-"}
                  meta={`${line.type === "DEBIT" ? t("create.debitSide") : t("create.creditSide")} ${formatMoney(line.amount, line.currency, locale)}`}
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
              {t("list.back")}
            </Button>
          ) : undefined
        }
      />

      <FormAlertWidget field={{}} />

      {editing && !canWrite && (
        <ResultBanner variant="warning" title={t("create.readOnlyNotice")} />
      )}

      {editing && canWrite && (
        <Div className="flex flex-col gap-5">
          <SectionGroup title={t("create.voucherSection")}>
            <Div className="grid gap-3 @md:grid-cols-2">
              {!toolCompanyId && (
                <DocumentScopePicker
                  kind="company"
                  required
                  value={companyId}
                  onSelect={(next) => {
                    appliedTemplateRef.current = undefined;
                    form.setValue("templateId", undefined, {
                      shouldDirty: true,
                    });
                    form.setValue("companyId", next, {
                      shouldDirty: true,
                      shouldValidate: true,
                    });
                  }}
                />
              )}
              <SelectFieldWidget
                fieldName="voucherType"
                field={children.voucherType}
              />
              <TextFieldWidget
                fieldName="accountingDate"
                field={children.accountingDate}
              />
              <TextFieldWidget
                fieldName="evidenceReference"
                field={children.evidenceReference}
              />
              <TextFieldWidget
                fieldName="description"
                field={children.description}
              />
              <TextFieldWidget
                fieldName="idempotencyKey"
                field={children.idempotencyKey}
              />
            </Div>
            <TextareaFieldWidget fieldName="memo" field={children.memo} />
          </SectionGroup>

          {templatesList.length > 0 && (
            <SectionGroup title={t("create.templateSection")}>
              <Div className="flex flex-wrap items-center gap-3">
                <Div className="min-w-64 flex-1">
                  <Select
                    value={selectedTemplateId ?? NO_TEMPLATE}
                    onValueChange={(value) => {
                      appliedTemplateRef.current = undefined;
                      form.setValue(
                        "templateId",
                        value === NO_TEMPLATE ? undefined : value,
                        { shouldDirty: true },
                      );
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t("create.selectTemplate")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_TEMPLATE}>
                        {t("create.noTemplate")}
                      </SelectItem>
                      {templatesList.map((tpl) => (
                        <SelectItem key={tpl.id} value={tpl.id}>
                          {tpl.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Div>
              </Div>
            </SectionGroup>
          )}

          <SectionGroup title={t("create.linesSection")}>
            <Div className="flex flex-col gap-3">
              {lineArray.fields.map((row, index) => {
                const current = lines[index];
                const currentSide =
                  current && journalLineType(current.type) === LineType.DEBIT
                    ? "DEBIT"
                    : "CREDIT";
                const draftValue =
                  amountDrafts[row.id] ??
                  (current && current.amount > 0 ? String(current.amount) : "");

                return (
                  <Div
                    key={row.id}
                    className="grid items-center gap-2 rounded-md border p-2 @md:grid-cols-12"
                  >
                    <Div className="@md:col-span-5">
                      <Select
                        value={current?.accountId ?? ""}
                        onValueChange={(value) =>
                          form.setValue(`lines.${index}.accountId`, value, {
                            shouldDirty: true,
                            shouldValidate: true,
                          })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue
                            placeholder={t("create.selectAccount")}
                          />
                        </SelectTrigger>
                        <SelectContent>
                          {accounts.map((acc) => (
                            <SelectItem key={acc.id} value={acc.id}>
                              {`${acc.code} · ${acc.name}`}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Div>
                    <Div className="@md:col-span-2">
                      <Select
                        value={currentSide}
                        onValueChange={(value) =>
                          form.setValue(
                            `lines.${index}.type`,
                            value === "DEBIT" ? "DEBIT" : "CREDIT",
                            { shouldDirty: true, shouldValidate: true },
                          )
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="DEBIT">
                            {t("create.debitSide")}
                          </SelectItem>
                          <SelectItem value="CREDIT">
                            {t("create.creditSide")}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </Div>
                    <Div className="@md:col-span-2">
                      <Input
                        keyboardType="decimal-pad"
                        value={draftValue}
                        onChangeText={(raw) => {
                          setAmountDrafts((prev) => ({
                            ...prev,
                            [row.id]: raw,
                          }));
                          const parsed = Number(raw);
                          if (Number.isFinite(parsed) && parsed > 0) {
                            form.setValue(`lines.${index}.amount`, parsed, {
                              shouldDirty: true,
                              shouldValidate: true,
                            });
                          }
                        }}
                      />
                    </Div>
                    <Div className="@md:col-span-2">
                      <Input
                        value={current?.description ?? ""}
                        placeholder={t("placeholders.lineDescription")}
                        onChangeText={(value) =>
                          form.setValue(
                            `lines.${index}.description`,
                            value || undefined,
                            { shouldDirty: true },
                          )
                        }
                      />
                    </Div>
                    <Div className="flex justify-end @md:col-span-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={disabled || lineArray.fields.length <= 2}
                        onClick={() => lineArray.remove(index)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </Div>
                  </Div>
                );
              })}

              <Div className="flex flex-wrap items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={disabled || accounts.length === 0}
                  onClick={() => {
                    const fallbackAccount = accounts[0]?.id ?? "";
                    lineArray.append({
                      accountId: fallbackAccount,
                      type: "DEBIT",
                      amount: 0,
                      currency: companyCurrency,
                      description: undefined,
                    });
                  }}
                >
                  <Plus className="mr-1 h-4 w-4" />
                  {t("create.addLine")}
                </Button>

                <Div className="flex flex-wrap items-center gap-3">
                  <Span className="text-sm text-muted-foreground">
                    {`${t("create.totalDebit")}: ${formatMoney(balance.debit, companyCurrency, locale)}`}
                  </Span>
                  <Span className="text-sm text-muted-foreground">
                    {`${t("create.totalCredit")}: ${formatMoney(balance.credit, companyCurrency, locale)}`}
                  </Span>
                  <StatusPill
                    status={balance.isBalanced ? "balanced" : "unbalanced"}
                    variant={balance.isBalanced ? "success" : "warning"}
                    label={
                      balance.isBalanced
                        ? t("create.balanced")
                        : t("create.unbalanced", {
                            diff: formatMoney(
                              balance.diff,
                              companyCurrency,
                              locale,
                            ),
                          })
                    }
                  />
                </Div>
              </Div>
            </Div>
          </SectionGroup>

          <Div className="flex justify-end">
            <SubmitButtonWidget<typeof definitions.POST>
              field={{ text: "create.submitAction" }}
            />
          </Div>
        </Div>
      )}
    </WidgetShell>
  );
}
