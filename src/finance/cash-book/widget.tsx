"use client";

import { toIntlLocale } from "next-vibe/core/i18n/core/language-utils";
import { permissionsRegistry } from "next-vibe/core/permissions/registry";
import { Button } from "next-vibe/ui/components/button";
import { DetailField, DetailGrid } from "next-vibe/ui/components/detail-grid";
import { Div } from "next-vibe/ui/components/div";
import { EmptyBlock } from "next-vibe/ui/components/empty-block";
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
import { WidgetHeader } from "next-vibe/ui/components/widget-header";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import { formatDocDate } from "next-vibe/unified-ui/_shared/format-money";
import {
  useWidgetForm,
  useWidgetIsInteractive,
  useWidgetLocale,
  useWidgetLogger,
  useWidgetNavigation,
  useWidgetOnSubmit,
  useWidgetPlatform,
  useWidgetResponseOnly,
  useWidgetTranslation,
  useWidgetUser,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { useApiQuery } from "next-vibe/unified-ui/hooks/use-api-query";
import { BooleanFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/boolean-field/widget";
import { DateFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/date-field/widget";
import { EntityPickerFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/entity-picker-field/widget";
import { SelectFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/select-field/widget";
import { TextFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/text-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import { type JSX, useEffect, useRef, useState } from "react";

import journalDetail from "@/chart-of-accounts/journal/[entryId]/get/definition";
import { formatJournalUnits } from "@/chart-of-accounts/shared/journal-validation";
import { useToolCompanyId } from "@/companies/_shared/workspace-company-context";

import definition, {
  type CashDeskView,
  type CashVoucherView,
} from "./definition";
import { CashAction } from "./enum";
import { scopedTranslation } from "./i18n";
import { cashUnits } from "./model";

function formatCash(amount: string, currency: string, locale: string): string {
  return `${formatJournalUnits(cashUnits(amount), new Intl.NumberFormat(locale, { maximumFractionDigits: 4, minimumFractionDigits: 2 }))} ${currency}`;
}

function Opening({ desk }: { desk: CashDeskView }): JSX.Element {
  const locale = useWidgetLocale();
  const { t } = scopedTranslation.scopedT(locale);
  const numberLocale = toIntlLocale(locale);
  return (
    <SectionGroup title={t("acceptanceTitle")} collapsible>
      <DetailGrid>
        <DetailField
          label={t("openedOn")}
          value={formatDocDate(desk.openedOn, locale)}
        />
        <DetailField
          label={t("openingAmount")}
          value={formatCash(desk.openingAmount, desk.currency, numberLocale)}
        />
        <DetailField label={t("cashAccount")} value={desk.accountCode} />
        <DetailField label={t("evidence")} value={desk.evidence} />
        <DetailField label={t("accountant")} value={desk.accountant} />
        <DetailField
          label={t("acceptedOn")}
          value={formatDocDate(desk.acceptedOn, locale)}
        />
        <DetailField label={t("acceptance")} value={desk.acceptanceReference} />
      </DetailGrid>
    </SectionGroup>
  );
}

function Voucher({
  voucher,
  desk,
}: {
  voucher: CashVoucherView;
  desk: CashDeskView;
}): JSX.Element {
  const locale = useWidgetLocale();
  const { t } = scopedTranslation.scopedT(locale);
  const numberLocale = toIntlLocale(locale);
  const responseOnly = useWidgetResponseOnly();
  const interactive = useWidgetIsInteractive() && !responseOnly;
  const { push } = useWidgetNavigation();
  const user = useWidgetUser();
  const platform = useWidgetPlatform();
  const canOpenJournal =
    interactive &&
    permissionsRegistry.validateEndpointAccess(
      journalDetail.GET,
      user,
      platform,
    ).allowed;
  const journal = canOpenJournal ? (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() =>
        push(journalDetail.GET, {
          urlPathParams: { entryId: voucher.journalEntryId },
        })
      }
    >
      {voucher.journalNumber}
    </Button>
  ) : (
    voucher.journalNumber
  );
  return (
    <SectionGroup title={voucher.number} subtitle={t(voucher.direction)}>
      <DetailGrid>
        <DetailField label={t("company")} value={voucher.companyName} />
        <DetailField
          label={t("date")}
          value={formatDocDate(voucher.bookedOn, locale)}
        />
        <DetailField
          label={t("amount")}
          value={formatCash(voucher.amount, desk.currency, numberLocale)}
        />
        <DetailField
          label={t("balanceAfter")}
          value={formatCash(voucher.balanceAfter, desk.currency, numberLocale)}
        />
        <DetailField label={t("cashAccount")} value={desk.accountCode} />
        <DetailField
          label={t("counterAccount")}
          value={voucher.counterAccountCode}
        />
        <DetailField label={t("counterparty")} value={voucher.counterparty} />
        <DetailField label={t("reason")} value={voucher.reason} />
        <DetailField label={t("evidence")} value={voucher.evidence} />
        <DetailField label={t("journal")} value={journal} />
        {voucher.documentNumber && (
          <DetailField label={t("document")} value={voucher.documentNumber} />
        )}
        {voucher.fiscalReceipt && (
          <DetailField
            label={t("fiscalReceipt")}
            value={voucher.fiscalReceipt}
          />
        )}
        <DetailField label={t("relationship")} value={voucher.relationship} />
        <DetailField
          label={t("relationshipTotal")}
          value={formatCash(voucher.relationshipTotalEur, "EUR", numberLocale)}
        />
        <DetailField
          label={t("statutoryAmount")}
          value={formatCash(voucher.statutoryAmountEur, "EUR", numberLocale)}
        />
        <DetailField label={t("statutoryRule")} value={voucher.statutoryRule} />
        {voucher.statutoryRateDate && (
          <DetailField
            label={t("statutoryRateDate")}
            value={formatDocDate(voucher.statutoryRateDate, locale)}
          />
        )}
        {voucher.statutoryQuotePerEuro && (
          <DetailField
            label={t("statutoryQuote")}
            value={voucher.statutoryQuotePerEuro}
          />
        )}
        <DetailField label={t("recordedAt")} value={voucher.recordedAt} />
        <DetailField label={t("postedBy")} value={voucher.postedBy} />
      </DetailGrid>
    </SectionGroup>
  );
}

export function CashBookWidget({
  field: { children },
}: {
  field: typeof definition.GET.fields;
}): JSX.Element {
  const t = useWidgetTranslation<typeof definition.GET>();
  const locale = useWidgetLocale();
  const form = useWidgetForm<typeof definition.GET>();
  const submit = useWidgetOnSubmit();
  const { push } = useWidgetNavigation();
  const user = useWidgetUser();
  const platform = useWidgetPlatform();
  const responseOnly = useWidgetResponseOnly();
  const interactive = useWidgetIsInteractive() && !responseOnly;
  const workspaceCompany = useToolCompanyId();
  const scope = form?.watch("companyId");
  const page = form?.watch("page") ?? 1;
  const selectedDesk = form?.watch("deskId");
  const companyId = workspaceCompany ?? scope;
  const result = useWidgetValue<typeof definition.GET>();
  const data =
    result && (!interactive || result.scopeCompanyId === companyId)
      ? result
      : undefined;
  const desk = data?.desks.find(({ id }) => id === data.selectedDeskId);
  const [detail, setDetail] = useState<string>();
  const priorCompany = useRef(companyId);
  const numberLocale = toIntlLocale(locale);

  useEffect(() => {
    if (!interactive || !form) {
      return;
    }
    const changed = priorCompany.current !== companyId;
    priorCompany.current = companyId;
    if (changed) {
      form.setValue("deskId", undefined);
      form.setValue("page", 1);
      setDetail(undefined);
    }
    if (workspaceCompany && workspaceCompany !== scope) {
      form.setValue("companyId", workspaceCompany);
    }
    if (changed || (workspaceCompany && workspaceCompany !== scope)) {
      submit?.();
    }
  }, [companyId, form, interactive, scope, submit, workspaceCompany]);

  const recordable =
    interactive &&
    data &&
    permissionsRegistry.validateEndpointAccess(definition.POST, user, platform)
      .allowed;
  const openAction = (
    action: (typeof CashAction)[keyof typeof CashAction],
  ): void => {
    push(definition.POST, {
      data: {
        companyId,
        action,
        code: action === CashAction.OPEN ? undefined : desk?.code,
        currency: action === CashAction.OPEN ? undefined : desk?.currency,
      },
    });
  };
  const pageTo = (nextPage: number, deskId = selectedDesk): void => {
    setDetail(undefined);
    form?.setValue("deskId", deskId);
    form?.setValue("page", nextPage);
    submit?.();
  };
  const entries = desk
    ? (data?.vouchers ?? []).map((voucher) => ({
        voucher,
        date: formatDocDate(voucher.bookedOn, locale),
        amount: `${voucher.direction === CashAction.OUT ? "−" : "+"}${formatCash(voucher.amount, desk.currency, numberLocale)}`,
        balance: formatCash(voucher.balanceAfter, desk.currency, numberLocale),
      }))
    : [];
  const toggleVoucher = (id: string): void => {
    setDetail((previous) => (previous === id ? undefined : id));
  };

  return (
    <WidgetShell layout="page">
      <WidgetHeader
        size="page"
        title={t("title")}
        subtitle={t("description")}
        actions={
          recordable ? (
            <Div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => openAction(CashAction.OPEN)}
              >
                {t("actions.open")}
              </Button>
              {desk && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => openAction(CashAction.IN)}
                >
                  {t("actions.in")}
                </Button>
              )}
              {desk && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => openAction(CashAction.OUT)}
                >
                  {t("actions.out")}
                </Button>
              )}
            </Div>
          ) : undefined
        }
      />
      <FormAlertWidget field={{}} />
      {interactive && !workspaceCompany && (
        <EntityPickerFieldWidget
          fieldName="companyId"
          field={children.companyId}
        />
      )}
      {data && !desk && <EmptyBlock title={t("emptyDesks")} />}
      {interactive && desk && data && data.desks.length > 1 && (
        <Select value={desk.id} onValueChange={(id) => pageTo(1, id)}>
          <SelectTrigger aria-label={t("desks")}>
            <SelectValue placeholder={t("desks")} />
          </SelectTrigger>
          <SelectContent>
            {data.desks.map((item) => (
              <SelectItem
                key={item.id}
                value={item.id}
              >{`${item.code} · ${item.currency}`}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {desk && (
        <>
          <MetricCard
            label={t("balance")}
            value={formatCash(desk.balance, desk.currency, numberLocale)}
            description={`${desk.code} · ${desk.currency}`}
          />
          <Opening desk={desk} />
          <RecordTable
            label={t("vouchers")}
            columns={[
              { id: "number", label: t("number") },
              { id: "date", label: t("date") },
              { id: "reason", label: t("reason") },
              { id: "amount", label: t("amount"), numeric: true },
              { id: "balance", label: t("balanceAfter"), numeric: true },
            ]}
            rows={entries.map(({ voucher, ...row }) => ({
              id: voucher.id,
              cells: {
                number: interactive ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={`${t("review")} ${voucher.number}`}
                    aria-expanded={detail === voucher.id}
                    onClick={() => toggleVoucher(voucher.id)}
                  >
                    {voucher.number}
                  </Button>
                ) : (
                  voucher.number
                ),
                ...row,
                reason: voucher.reason,
              },
              expanded:
                detail === voucher.id ? (
                  <Voucher voucher={voucher} desk={desk} />
                ) : undefined,
            }))}
            compact={
              <Div className="flex flex-col gap-2">
                {entries.map(({ voucher, date, amount }) => (
                  <Div key={voucher.id} className="flex flex-col gap-2">
                    <ListItem
                      title={voucher.number}
                      subtitle={`${date} · ${voucher.reason}`}
                      meta={amount}
                      selected={detail === voucher.id}
                      onClick={
                        interactive
                          ? () => toggleVoucher(voucher.id)
                          : undefined
                      }
                    />
                    {detail === voucher.id && (
                      <Voucher voucher={voucher} desk={desk} />
                    )}
                  </Div>
                ))}
              </Div>
            }
            empty={{ title: t("emptyVouchers") }}
          />
          {data && interactive && data.total > data.pageSize && (
            <Div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={page <= 1}
                onClick={() => pageTo(page - 1)}
              >
                {t("previous")}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={page * data.pageSize >= data.total}
                onClick={() => pageTo(page + 1)}
              >
                {t("next")}
              </Button>
            </Div>
          )}
        </>
      )}
    </WidgetShell>
  );
}

export function CashBookRecordWidget({
  field: { children },
}: {
  field: typeof definition.POST.fields;
}): JSX.Element {
  const t = useWidgetTranslation<typeof definition.POST>();
  const form = useWidgetForm<typeof definition.POST>();
  const user = useWidgetUser();
  const logger = useWidgetLogger();
  const { push } = useWidgetNavigation();
  const responseOnly = useWidgetResponseOnly();
  const interactive = useWidgetIsInteractive() && !responseOnly;
  const workspaceCompany = useToolCompanyId();
  const scope = form?.watch("companyId");
  const companyId = workspaceCompany ?? scope;
  const action = form?.watch("action");
  const opening = action === CashAction.OPEN;
  const accountCode = form?.watch("accountCode");
  const result = useWidgetValue<typeof definition.POST>();
  const receipt =
    result && (!interactive || result.scopeCompanyId === companyId)
      ? result
      : undefined;
  const priorScope = useRef(companyId);
  const priorAction = useRef(action);
  const query = useApiQuery({
    endpoint: definition.GET,
    requestData: { companyId: companyId ?? "" },
    options: {
      enabled: interactive && Boolean(companyId) && !receipt,
      queryKey: `cash-book-accounts:${companyId ?? ""}`,
    },
    user,
    logger,
  });
  const accounts =
    query.data?.scopeCompanyId === companyId
      ? query.data?.accounts.filter((account) =>
          opening
            ? account.cash &&
              !query.data?.desks.some(
                (desk) => desk.accountCode === account.code,
              )
            : !account.cash,
        )
      : undefined;

  useEffect(() => {
    if (!interactive || !form || receipt) {
      return;
    }
    if (priorScope.current !== companyId) {
      priorScope.current = companyId;
      form.reset({ companyId, action });
    }
    if (workspaceCompany && scope !== workspaceCompany) {
      form.setValue("companyId", workspaceCompany);
    }
    if (priorAction.current !== action) {
      priorAction.current = action;
      form.setValue("confirmed", false);
      form.resetField("accountCode");
    }
  }, [action, companyId, form, interactive, receipt, scope, workspaceCompany]);

  return (
    <WidgetShell layout="page">
      <WidgetHeader
        title={t("record")}
        subtitle={opening ? t("openHelp") : t("recordDescription")}
      />
      <FormAlertWidget field={{}} />
      {receipt && (
        <>
          <ResultBanner
            variant="success"
            title={t(receipt.replayed ? "replayed" : "saved")}
          />
          {receipt.voucher ? (
            <Voucher voucher={receipt.voucher} desk={receipt.desk} />
          ) : (
            <Opening desk={receipt.desk} />
          )}
          {interactive && (
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                push(definition.GET, {
                  data: {
                    companyId: receipt.scopeCompanyId,
                    deskId: receipt.desk.id,
                  },
                })
              }
            >
              {t("title")}
            </Button>
          )}
        </>
      )}
      {interactive && !receipt && (
        <Div className="grid gap-3 rounded-xl border bg-card p-4 @lg:grid-cols-3 @lg:items-end">
          {!workspaceCompany && (
            <EntityPickerFieldWidget
              fieldName="companyId"
              field={children.companyId}
            />
          )}
          <SelectFieldWidget fieldName="action" field={children.action} />
          {action && (
            <>
              <TextFieldWidget fieldName="code" field={children.code} />
              <TextFieldWidget fieldName="currency" field={children.currency} />
              <DateFieldWidget
                fieldName="day"
                field={children.day}
                utcCalendarDay
              />
              <TextFieldWidget
                fieldName="amount"
                field={
                  opening
                    ? { ...children.amount, label: "openingAmount" }
                    : children.amount
                }
              />
              <TextFieldWidget
                fieldName="accountCode"
                field={{
                  ...children.accountCode,
                  label: opening ? "cashAccount" : "counterAccount",
                }}
              />
              {accounts && accounts.length > 0 && (
                <Select
                  value={accountCode || undefined}
                  onValueChange={(code) =>
                    form?.setValue("accountCode", code, { shouldDirty: true })
                  }
                >
                  <SelectTrigger aria-label={t("chooseAccount")}>
                    <SelectValue placeholder={t("chooseAccount")} />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.map((account) => (
                      <SelectItem
                        key={account.id}
                        value={account.code}
                      >{`${account.code} · ${account.name}`}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <TextFieldWidget fieldName="evidence" field={children.evidence} />
              {opening ? (
                <SectionGroup title={t("acceptanceTitle")}>
                  <TextFieldWidget
                    fieldName="accountant"
                    field={children.accountant}
                  />
                  <DateFieldWidget
                    fieldName="acceptedOn"
                    field={children.acceptedOn}
                    utcCalendarDay
                  />
                  <TextFieldWidget
                    fieldName="acceptanceReference"
                    field={children.acceptanceReference}
                  />
                </SectionGroup>
              ) : (
                <>
                  <TextFieldWidget fieldName="reason" field={children.reason} />
                  <TextFieldWidget
                    fieldName="counterparty"
                    field={children.counterparty}
                  />
                  <TextFieldWidget
                    fieldName="relationship"
                    field={children.relationship}
                  />
                  <TextFieldWidget
                    fieldName="relationshipTotalEur"
                    field={children.relationshipTotalEur}
                  />
                  <TextFieldWidget
                    fieldName="documentNumber"
                    field={children.documentNumber}
                  />
                  {action === CashAction.IN && (
                    <TextFieldWidget
                      fieldName="fiscalReceipt"
                      field={children.fiscalReceipt}
                    />
                  )}
                </>
              )}
              <BooleanFieldWidget
                fieldName="confirmed"
                field={
                  opening
                    ? children.confirmed
                    : { ...children.confirmed, label: "confirmVoucher" }
                }
              />
              <SubmitButtonWidget<typeof definition.POST>
                field={{ text: "submit" }}
              />
            </>
          )}
        </Div>
      )}
    </WidgetShell>
  );
}
