"use client";

import { Button } from "next-vibe/ui/components/button";
import { DetailField, DetailGrid } from "next-vibe/ui/components/detail-grid";
import { Div } from "next-vibe/ui/components/div";
import { ChevronLeft } from "next-vibe/ui/components/icons/ChevronLeft";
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
  useWidgetLogger,
  useWidgetNavigation,
  useWidgetResponseOnly,
  useWidgetTranslation,
  useWidgetUser,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { useEndpoint } from "next-vibe/unified-ui/hooks/use-endpoint";
import { EntityPickerFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/entity-picker-field/widget";
import { NumberFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/number-field/widget";
import { SelectFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/select-field/widget";
import { TextFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/text-field/widget";
import { TextareaFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/textarea-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import { type JSX, useEffect, useMemo } from "react";

import journalEntryGetDef from "@/chart-of-accounts/journal/[entryId]/get/definition";
import draftContextDef from "@/chart-of-accounts/journal/create/context/definition";
import { useToolCompanyId } from "@/companies/_shared/workspace-company-context";

import { buildLifecyclePostingPlan } from "../accounting";
import listDef from "../list/definition";
import type definition from "./definition";

interface AccountOption {
  id: string;
  code: string;
  name: string;
}

function AccountSelector({
  label,
  placeholder,
  value,
  accounts,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string | undefined;
  accounts: AccountOption[];
  onChange: (accountId: string) => void;
}): JSX.Element {
  return (
    <Div className="flex flex-col gap-1.5">
      <Span className="text-sm font-medium">{label}</Span>
      <Select value={value ?? ""} onValueChange={onChange}>
        <SelectTrigger>
          <SelectValue placeholder={placeholder} />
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
  );
}

export function AssetLifecyclePostWidget({
  field: { children },
}: {
  field: typeof definition.POST.fields;
}): JSX.Element {
  const data = useWidgetValue<typeof definition.POST>();
  const form = useWidgetForm<typeof definition.POST>();
  const navigation = useWidgetNavigation();
  const t = useWidgetTranslation<typeof definition.POST>();
  const locale = useWidgetLocale();
  const logger = useWidgetLogger();
  const user = useWidgetUser();
  const interactive = useWidgetIsInteractive();
  const responseOnly = useWidgetResponseOnly();
  const editing = interactive && !responseOnly && !data?.id;
  const toolCompanyId = useToolCompanyId();

  const companyId = form?.watch("companyId") ?? toolCompanyId;
  const eventType = form?.watch("eventType") ?? "ACQUISITION_POST";
  const amountCents = form?.watch("amountCents") ?? 0;
  const accumulatedDepreciationCents =
    form?.watch("accumulatedDepreciationCents") ?? 0;
  const proceedsCents = form?.watch("proceedsCents") ?? 0;
  const assetAccountId = form?.watch("assetAccountId");
  const clearingAccountId = form?.watch("clearingAccountId");
  const accumulatedDepAccountId = form?.watch("accumulatedDepAccountId");
  const receivableOrClearingAccountId = form?.watch(
    "receivableOrClearingAccountId",
  );
  const disposalGainAccountId = form?.watch("disposalGainAccountId");
  const disposalLossAccountId = form?.watch("disposalLossAccountId");

  useEffect(() => {
    if (!editing || !form || !toolCompanyId) {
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
    if (!editing || !form) {
      return;
    }
    if (!form.getValues("eventDate")) {
      form.setValue("eventDate", new Date().toISOString().slice(0, 10), {
        shouldDirty: false,
      });
    }
    if (!form.getValues("idempotencyKey")) {
      form.setValue("idempotencyKey", `asset-lc-${crypto.randomUUID()}`, {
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
  const accounts: AccountOption[] = useMemo(
    () =>
      (contextData?.accounts ?? []).map((acc) => ({
        id: acc.id,
        code: acc.code,
        name: acc.name,
      })),
    [contextData],
  );
  const accountLabelById = useMemo(
    () => new Map(accounts.map((acc) => [acc.id, `${acc.code} · ${acc.name}`])),
    [accounts],
  );
  const currency = contextData?.currency ?? "EUR";

  const previewPlan = useMemo(() => {
    if (!assetAccountId || amountCents <= 0) {
      return null;
    }
    const result = buildLifecyclePostingPlan({
      eventType,
      amountCents,
      accumulatedDepreciationCents,
      proceedsCents,
      accounts: {
        assetAccountId,
        clearingAccountId,
        accumulatedDepAccountId,
        receivableOrClearingAccountId,
        disposalGainAccountId,
        disposalLossAccountId,
      },
    });
    return result.valid ? result.plan : null;
  }, [
    accumulatedDepAccountId,
    accumulatedDepreciationCents,
    amountCents,
    assetAccountId,
    clearingAccountId,
    disposalGainAccountId,
    disposalLossAccountId,
    eventType,
    proceedsCents,
    receivableOrClearingAccountId,
  ]);

  const needsClearing =
    eventType === "ACQUISITION_POST" || eventType === "TECHNICAL_IMPROVEMENT";
  const needsDisposal =
    eventType === "DISPOSAL_SCRAP" || eventType === "DISPOSAL_SALE";
  const isSale = eventType === "DISPOSAL_SALE";

  const postedLineRows = (data?.postedLines ?? []).map((line, idx) => {
    const sideCell = (
      <StatusPill
        status={line.side}
        variant={line.side === "DEBIT" ? "info" : "success"}
        label={t(`lineSide.${line.side}`)}
      />
    );
    return {
      id: `${line.accountId}-${idx}`,
      cells: {
        account: `${line.accountCode} · ${line.accountName}`,
        side: sideCell,
        amount: formatMoney(line.amountCents / 100, line.currency, locale),
      },
    };
  });

  const previewRows = (previewPlan?.lines ?? []).map((line, idx) => {
    const sideCell = (
      <StatusPill
        status={line.side}
        variant={line.side === "DEBIT" ? "info" : "success"}
        label={t(`lineSide.${line.side}`)}
      />
    );
    return {
      id: `${line.role}-${idx}`,
      cells: {
        role: t(`lineRole.${line.role}`),
        account: accountLabelById.get(line.accountId) ?? line.accountId,
        side: sideCell,
        amount: formatMoney(line.amountCents / 100, currency, locale),
      },
    };
  });

  return (
    <WidgetShell layout="page">
      <WidgetHeader
        size="page"
        title={t("post.title")}
        subtitle={t("post.description")}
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
          interactive && !responseOnly ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                navigation.push(listDef.GET, {
                  data: companyId ? { companyId } : undefined,
                })
              }
            >
              {t("post.viewListAction")}
            </Button>
          ) : undefined
        }
      />

      <FormAlertWidget field={{}} />

      {data?.id && (
        <SectionGroup title={t("post.receiptTitle")}>
          {data.idempotentReplay && (
            <ResultBanner
              variant="info"
              title={t("fields.idempotentReplay")}
              message={t("post.replayNotice")}
            />
          )}
          <DetailGrid>
            <DetailField
              label={t("fields.assetId")}
              value={`${data.inventoryNumber} · ${data.assetName}`}
            />
            <DetailField
              label={t("fields.eventType")}
              value={t(`eventType.${data.eventTypeOut}`)}
            />
            <DetailField
              label={t("fields.eventDate")}
              value={formatDocDate(data.eventDateOut, locale)}
            />
            <DetailField
              label={t("fields.amountCents")}
              value={formatMoney(
                data.amountCentsOut / 100,
                data.currency,
                locale,
              )}
            />
            <DetailField
              label={t("fields.netBookValueCents")}
              value={formatMoney(
                data.netBookValueCents / 100,
                data.currency,
                locale,
              )}
            />
            <DetailField
              label={t("fields.gainOrLossCents")}
              value={formatMoney(
                data.gainOrLossCents / 100,
                data.currency,
                locale,
              )}
            />
            <DetailField
              label={t("fields.journalEntry")}
              value={
                interactive && !responseOnly ? (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto px-0 font-mono"
                    onClick={() =>
                      navigation.push(journalEntryGetDef.GET, {
                        urlPathParams: { entryId: data.journalEntryId },
                      })
                    }
                  >
                    {data.journalEntryNumber}
                  </Button>
                ) : (
                  <Span className="font-mono">{data.journalEntryNumber}</Span>
                )
              }
            />
          </DetailGrid>

          <RecordTable
            label={t("post.receiptTitle")}
            compact={null}
            columns={[
              { id: "account", label: t("post.columns.account") },
              { id: "side", label: t("post.columns.side") },
              { id: "amount", label: t("post.columns.amount"), numeric: true },
            ]}
            rows={postedLineRows}
          />
        </SectionGroup>
      )}

      {editing && form && (
        <Div className="flex flex-col gap-4 @lg:max-w-2xl">
          {!toolCompanyId && (
            <EntityPickerFieldWidget
              fieldName="companyId"
              field={children.companyId}
            />
          )}

          {companyId && (
            <EntityPickerFieldWidget
              fieldName="assetId"
              field={children.assetId}
              listData={{ companyId }}
            />
          )}

          <Div className="grid grid-cols-1 gap-3 @md:grid-cols-2">
            <SelectFieldWidget
              fieldName="eventType"
              field={children.eventType}
            />
            <TextFieldWidget fieldName="eventDate" field={children.eventDate} />
          </Div>

          <Div className="grid grid-cols-1 gap-3 @md:grid-cols-3">
            <NumberFieldWidget
              fieldName="amountCents"
              field={children.amountCents}
            />
            {needsDisposal && (
              <NumberFieldWidget
                fieldName="accumulatedDepreciationCents"
                field={children.accumulatedDepreciationCents}
              />
            )}
            {isSale && (
              <NumberFieldWidget
                fieldName="proceedsCents"
                field={children.proceedsCents}
              />
            )}
          </Div>

          <Div className="grid grid-cols-1 gap-3 @md:grid-cols-2">
            {accounts.length > 0 ? (
              <>
                <AccountSelector
                  label={t("fields.assetAccountId")}
                  placeholder={t("placeholders.selectAccount")}
                  value={assetAccountId}
                  accounts={accounts}
                  onChange={(value) =>
                    form.setValue("assetAccountId", value, {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                />
                {needsClearing && (
                  <AccountSelector
                    label={t("fields.clearingAccountId")}
                    placeholder={t("placeholders.selectAccount")}
                    value={clearingAccountId}
                    accounts={accounts}
                    onChange={(value) =>
                      form.setValue("clearingAccountId", value, {
                        shouldDirty: true,
                        shouldValidate: true,
                      })
                    }
                  />
                )}
                {needsDisposal && (
                  <AccountSelector
                    label={t("fields.accumulatedDepAccountId")}
                    placeholder={t("placeholders.selectAccount")}
                    value={accumulatedDepAccountId}
                    accounts={accounts}
                    onChange={(value) =>
                      form.setValue("accumulatedDepAccountId", value, {
                        shouldDirty: true,
                        shouldValidate: true,
                      })
                    }
                  />
                )}
                {isSale && (
                  <AccountSelector
                    label={t("fields.receivableOrClearingAccountId")}
                    placeholder={t("placeholders.selectAccount")}
                    value={receivableOrClearingAccountId}
                    accounts={accounts}
                    onChange={(value) =>
                      form.setValue("receivableOrClearingAccountId", value, {
                        shouldDirty: true,
                        shouldValidate: true,
                      })
                    }
                  />
                )}
                {isSale && (
                  <AccountSelector
                    label={t("fields.disposalGainAccountId")}
                    placeholder={t("placeholders.selectAccount")}
                    value={disposalGainAccountId}
                    accounts={accounts}
                    onChange={(value) =>
                      form.setValue("disposalGainAccountId", value, {
                        shouldDirty: true,
                        shouldValidate: true,
                      })
                    }
                  />
                )}
                {needsDisposal && (
                  <AccountSelector
                    label={t("fields.disposalLossAccountId")}
                    placeholder={t("placeholders.selectAccount")}
                    value={disposalLossAccountId}
                    accounts={accounts}
                    onChange={(value) =>
                      form.setValue("disposalLossAccountId", value, {
                        shouldDirty: true,
                        shouldValidate: true,
                      })
                    }
                  />
                )}
              </>
            ) : (
              <>
                <TextFieldWidget
                  fieldName="assetAccountId"
                  field={children.assetAccountId}
                />
                {needsClearing && (
                  <TextFieldWidget
                    fieldName="clearingAccountId"
                    field={children.clearingAccountId}
                  />
                )}
                {needsDisposal && (
                  <TextFieldWidget
                    fieldName="accumulatedDepAccountId"
                    field={children.accumulatedDepAccountId}
                  />
                )}
                {isSale && (
                  <TextFieldWidget
                    fieldName="receivableOrClearingAccountId"
                    field={children.receivableOrClearingAccountId}
                  />
                )}
                {isSale && (
                  <TextFieldWidget
                    fieldName="disposalGainAccountId"
                    field={children.disposalGainAccountId}
                  />
                )}
                {needsDisposal && (
                  <TextFieldWidget
                    fieldName="disposalLossAccountId"
                    field={children.disposalLossAccountId}
                  />
                )}
              </>
            )}
          </Div>

          <TextFieldWidget
            fieldName="idempotencyKey"
            field={children.idempotencyKey}
          />
          <TextareaFieldWidget fieldName="notes" field={children.notes} />

          {previewRows.length > 0 && (
            <SectionGroup title={t("post.previewTitle")}>
              <RecordTable
                label={t("post.previewTitle")}
                compact={null}
                columns={[
                  { id: "role", label: t("post.columns.role") },
                  { id: "account", label: t("post.columns.account") },
                  { id: "side", label: t("post.columns.side") },
                  {
                    id: "amount",
                    label: t("post.columns.amount"),
                    numeric: true,
                  },
                ]}
                rows={previewRows}
              />
            </SectionGroup>
          )}

          <SubmitButtonWidget<typeof definition.POST>
            field={{ text: "post.submitAction" }}
          />
        </Div>
      )}
    </WidgetShell>
  );
}
