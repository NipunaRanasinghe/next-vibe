"use client";

import { toIntlLocale } from "next-vibe/core/i18n/core/language-utils";
import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { Input } from "next-vibe/ui/components/input";
import { Label } from "next-vibe/ui/components/label";
import { ExternalLink } from "next-vibe/ui/components/link";
import { ResultBanner } from "next-vibe/ui/components/result-banner";
import { Span } from "next-vibe/ui/components/span";
import { H2, P } from "next-vibe/ui/components/typography";
import { WidgetHeader } from "next-vibe/ui/components/widget-header";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import { formatDocDate } from "next-vibe/unified-ui/_shared/format-money";
import {
  useWidgetEndpointMutations,
  useWidgetForm,
  useWidgetIsInteractive,
  useWidgetLocale,
  useWidgetLogger,
  useWidgetNavigation,
  useWidgetTranslation,
  useWidgetUser,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { useApiQuery } from "next-vibe/unified-ui/hooks/use-api-query";
import {
  CollectionWorkspace,
  formatCollectionAmount,
} from "next-vibe/unified-ui/templates/collection/workspace";
import {
  AdminForm,
  AdminFormSection,
} from "next-vibe/unified-ui/widgets/containers/admin-form/widget";
import { DateFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/date-field/widget";
import { EntityPickerFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/entity-picker-field/widget";
import { SelectFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/select-field/widget";
import { TextFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/text-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import { type JSX, useState } from "react";

import { ReportCompanyPicker } from "@/chart-of-accounts/reports/balance-sheet/report-controls";
import { formatAccountingDateInput } from "@/chart-of-accounts/shared/calendar-date";

import definition from "./definition";
import { RecordClass, RecordMethod } from "./enum";
import { exampleCompany } from "./fields";
import { recordYearSchema } from "./period";
import { permitsClassification } from "./profile";

export function TaxRecordsWidget(): JSX.Element {
  const t = useWidgetTranslation<typeof definition.GET>();
  const form = useWidgetForm<typeof definition.GET>();
  const locale = useWidgetLocale();
  const result = useWidgetValue<typeof definition.GET>();
  const interactive = useWidgetIsInteractive();
  const navigation = useWidgetNavigation();
  const read = useWidgetEndpointMutations()?.read;
  const [companyId, year, month] = form.watch(["companyId", "year", "month"]);
  const [yearText, setYearText] = useState<string>();
  const [currentYear] = useState(() => new Date().getUTCFullYear());
  const appliedYear = year ?? currentYear;
  const appliedMonth = month ?? null;
  const data =
    result?.company &&
    (!interactive ||
      (result.company.id === companyId &&
        result.period.year === appliedYear &&
        result.period.month === appliedMonth))
      ? result
      : undefined;
  const numbers = new Intl.NumberFormat(toIntlLocale(locale), {
    useGrouping: false,
  });

  return (
    <WidgetShell layout="page">
      <WidgetHeader
        size="page"
        title={t("list.title")}
        subtitle={t("list.description")}
        backButton={
          navigation.canGoBack && (
            <Button variant="ghost" onClick={() => navigation.pop()}>
              {t("back")}
            </Button>
          )
        }
        actions={
          interactive &&
          data && (
            <Div className="flex flex-row flex-wrap gap-2">
              {data.canChooseMethod && (
                <Button
                  onClick={() => {
                    void import("./method/definition").then(
                      ({ default: methods }) =>
                        navigation.push(methods.POST, {
                          data: {
                            companyId: data.company.id,
                            year: data.period.year,
                          },
                        }),
                    );
                  }}
                >
                  {t("method.title")}
                </Button>
              )}
              {data.canAddRecord && (
                <Button
                  onClick={() =>
                    navigation.push(definition.POST, {
                      data: { companyId: data.company.id },
                    })
                  }
                >
                  {t("entry.title")}
                </Button>
              )}
            </Div>
          )
        }
      />
      {interactive && (
        <Div className="flex flex-row flex-wrap items-start gap-3">
          <ReportCompanyPicker
            label={t("fields.company")}
            selectedId={companyId}
            reportId={data?.company.id}
            reportName={data?.company.name}
            onChange={(id) => {
              form.setValue("companyId", id, { shouldDirty: true });
              form.setValue("page", 1, { shouldDirty: true });
            }}
          />
          <Div className="flex flex-col gap-1">
            <Label htmlFor="tax-record-year">{t("fields.year")}</Label>
            <Input
              id="tax-record-year"
              keyboardType="numeric"
              maxLength={4}
              value={yearText ?? String(appliedYear)}
              onBlur={() => setYearText(undefined)}
              onChange={(event) => {
                const text = event.target.value;
                if (!/^\d{0,4}$/u.test(text)) {
                  return;
                }
                const parsed = recordYearSchema.safeParse(text);
                if (!parsed.success) {
                  setYearText(text);
                  return;
                }
                setYearText(undefined);
                if (parsed.data !== appliedYear) {
                  form.setValue("year", parsed.data, { shouldDirty: true });
                  form.setValue("page", 1, { shouldDirty: true });
                }
              }}
            />
          </Div>
          <Div className="flex flex-col gap-1">
            <Label htmlFor="tax-record-month">{t("fields.month")}</Label>
            <Input
              id="tax-record-month"
              aria-describedby="tax-record-month-help"
              keyboardType="numeric"
              maxLength={2}
              value={String(month ?? "")}
              onChange={(event) => {
                const typed = event.target.value;
                form.setValue(
                  "month",
                  /^\d+$/u.test(typed) ? Number(typed) : undefined,
                  {
                    shouldDirty: true,
                  },
                );
                form.setValue("page", 1, { shouldDirty: true });
              }}
            />
            <Span
              id="tax-record-month-help"
              className="text-xs text-muted-foreground"
            >
              {t("fields.monthHelp")}
            </Span>
          </Div>
        </Div>
      )}
      <FormAlertWidget field={{}} />
      {interactive && !companyId && <P>{t("list.chooseCompany")}</P>}
      {data && (
        <>
          <Div className="flex flex-col gap-2 rounded-lg border p-4">
            <P className="font-semibold">
              {data.workspaceMethod
                ? t(data.workspaceMethod)
                : t("list.noMethod")}
            </P>
            <P className="text-sm text-muted-foreground">{t("list.ledger")}</P>
            <P className="text-sm text-muted-foreground">
              {t(
                data.flatRateSources.length
                  ? "list.flatRateConditional"
                  : "list.flatRateUnverified",
              )}
            </P>
            {data.flatRateSources.map((href, index) => (
              <ExternalLink
                key={href}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm underline"
              >
                {t("list.sourceLink", { version: numbers.format(index + 1) })}
              </ExternalLink>
            ))}
            {data.workspaceMethod === RecordMethod.FLAT_RATE &&
              !data.estimate && (
                <P className="text-sm">
                  {t(
                    data.estimateBlocked
                      ? "list.estimateBlocked"
                      : "list.annualOnly",
                  )}
                </P>
              )}
          </Div>
          {(data.totals.length > 0 || data.estimate) && (
            <Div className="flex flex-col gap-3">
              {data.totals.length > 0 && (
                <H2 className="border-0 pb-0 text-base">{t("list.summary")}</H2>
              )}
              <Div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {data.totals.map(
                  ({
                    currency,
                    income,
                    taxableIncome,
                    deductible,
                    nonDeductible,
                    contributions,
                  }) => (
                    <Div
                      key={currency}
                      className="flex flex-col gap-1 rounded-lg border p-4"
                    >
                      <P className="font-semibold">{currency}</P>
                      <Total
                        label={t("list.income")}
                        value={formatCollectionAmount(
                          { currency, amount: income },
                          locale,
                        )}
                      />
                      <Total
                        label={t("list.taxableIncome")}
                        value={formatCollectionAmount(
                          { currency, amount: taxableIncome },
                          locale,
                        )}
                      />
                      {data.workspaceMethod === RecordMethod.FLAT_RATE ? (
                        <Total
                          label={t("classes.paidContribution")}
                          value={formatCollectionAmount(
                            { currency, amount: contributions },
                            locale,
                          )}
                        />
                      ) : (
                        <>
                          <Total
                            label={t("classes.deductible")}
                            value={formatCollectionAmount(
                              { currency, amount: deductible },
                              locale,
                            )}
                          />
                          <Total
                            label={t("classes.nonDeductible")}
                            value={formatCollectionAmount(
                              { currency, amount: nonDeductible },
                              locale,
                            )}
                          />
                        </>
                      )}
                    </Div>
                  ),
                )}
              </Div>
              {data.estimate && (
                <Div className="flex flex-col gap-1 rounded-lg border p-4">
                  <H2 className="border-0 pb-0 text-base">
                    {t("list.estimate")}
                  </H2>
                  <P className="text-sm text-muted-foreground">
                    {t("list.estimateScope")}
                  </P>
                  <Total
                    label={t("list.allowance")}
                    value={formatCollectionAmount(
                      {
                        currency: data.estimate.currency,
                        amount: data.estimate.allowance,
                      },
                      locale,
                    )}
                  />
                  <Total
                    label={t("classes.paidContribution")}
                    value={formatCollectionAmount(
                      {
                        currency: data.estimate.currency,
                        amount: data.estimate.contributions,
                      },
                      locale,
                    )}
                  />
                  <Total
                    label={t("list.deduction")}
                    value={formatCollectionAmount(
                      {
                        currency: data.estimate.currency,
                        amount: data.estimate.deduction,
                      },
                      locale,
                    )}
                  />
                </Div>
              )}
            </Div>
          )}
          {data.workspaceMethod && (
            <CollectionWorkspace
              viewId="tax-records"
              companyId={data.company.id}
              scopeKey={JSON.stringify([
                data.company.id,
                data.period.from,
                data.period.until,
              ])}
              locale={locale}
              question={t("list.transactions")}
              summary={t("list.recordCount", {
                count: numbers.format(data.total),
              })}
              scope={[
                data.company.name,
                data.period.month
                  ? `${data.period.year}-${String(data.period.month).padStart(2, "0")}`
                  : numbers.format(data.period.year),
              ]}
              views={[]}
              searchField={false}
              capabilities={{ sort: false, columns: false, export: false }}
              rows={data.entries.map((entry) => {
                const shownDate = formatDocDate(entry.cashDate, locale);
                const shownAmount = formatCollectionAmount(entry, locale);
                const shownClass = t(entry.classification);
                return {
                  record: { recordOf: "tax-record", id: entry.id },
                  title: entry.reference,
                  detail: shownAmount,
                  facts: [
                    { label: t("fields.cashDate"), value: shownDate },
                    { label: t("fields.classification"), value: shownClass },
                    { label: t("fields.amount"), value: shownAmount },
                  ],
                  table: {
                    key: entry.id,
                    cells: {
                      reference: entry.reference,
                      cashDate: shownDate,
                      classification: shownClass,
                      amount: shownAmount,
                    },
                  },
                };
              })}
              columns={[
                {
                  id: "reference",
                  label: t("fields.reference"),
                  sortable: false,
                },
                {
                  id: "cashDate",
                  label: t("fields.cashDate"),
                  sortable: false,
                },
                {
                  id: "classification",
                  label: t("fields.classification"),
                  sortable: false,
                },
                {
                  id: "amount",
                  label: t("fields.amount"),
                  numeric: true,
                  sortable: false,
                },
              ]}
              result={{ total: data.total }}
              query={{ page: data.pageApplied }}
              pageSize={data.pageSize}
              onQueryChange={(query) =>
                form.setValue("page", query.page ?? 1, { shouldDirty: true })
              }
              loading={read?.isFetching}
              empty={{
                filtered: false,
                title: t("list.empty"),
                hint: t("list.emptyHint"),
                action: interactive && data.canAddRecord && (
                  <Button
                    onClick={() =>
                      navigation.push(definition.POST, {
                        data: { companyId: data.company.id },
                      })
                    }
                  >
                    {t("entry.title")}
                  </Button>
                ),
              }}
            />
          )}
        </>
      )}
    </WidgetShell>
  );
}

function Total({
  label,
  value,
}: {
  label: string;
  value: string;
}): JSX.Element {
  return (
    <Div className="flex flex-row flex-wrap items-baseline justify-between gap-2 text-sm">
      <Span>{label}</Span>
      <Span className="font-medium tabular-nums">{value}</Span>
    </Div>
  );
}

export function TaxRecordForm({
  field,
}: {
  field: typeof definition.POST.fields;
}): JSX.Element {
  const t = useWidgetTranslation<typeof definition.POST>();
  const result = useWidgetValue<typeof definition.POST>();
  const form = useWidgetForm<typeof definition.POST>();
  const interactive = useWidgetIsInteractive();
  const navigation = useWidgetNavigation();
  const logger = useWidgetLogger();
  const user = useWidgetUser();
  const locale = useWidgetLocale();
  const [currentYear] = useState(() => new Date().getUTCFullYear());
  const [companyId, cashDate, classification] = form.watch([
    "companyId",
    "cashDate",
    "classification",
  ]);
  const day = formatAccountingDateInput(cashDate);
  const year = day ? Number(day.slice(0, 4)) : undefined;
  const { data: lookup } = useApiQuery({
    endpoint: definition.GET,
    requestData: {
      companyId: companyId ?? exampleCompany,
      year: year ?? currentYear,
      page: 1,
    },
    options: {
      enabled: interactive && Boolean(companyId && year) && !result?.savedEntry,
    },
    logger,
    user,
  });
  const current =
    lookup && lookup.company.id === companyId && lookup.period.year === year
      ? lookup.workspaceMethod
      : undefined;
  const options = current
    ? field.children.classification.options.filter((option) =>
        permitsClassification(current, option.value),
      )
    : field.children.classification.options;

  if (result?.savedEntry) {
    return (
      <WidgetShell layout="page">
        <WidgetHeader title={t("entry.title")} />
        <ResultBanner variant="success" title={t("entry.saved")}>
          <P>{result.savedEntry.reference}</P>
          <P>{formatCollectionAmount(result.savedEntry, locale)}</P>
        </ResultBanner>
        {navigation.canGoBack && (
          <Button onClick={() => navigation.pop()}>{t("back")}</Button>
        )}
      </WidgetShell>
    );
  }
  return (
    <AdminForm
      title={t("entry.title")}
      description={t("entry.description")}
      backButton={
        navigation.canGoBack && (
          <Button variant="ghost" onClick={() => navigation.pop()}>
            {t("back")}
          </Button>
        )
      }
      primaryAction={
        <SubmitButtonWidget<typeof definition.POST> field={{ text: "save" }} />
      }
    >
      <AdminFormSection title={t("entry.title")} columns={2}>
        <EntityPickerFieldWidget
          fieldName="companyId"
          field={field.children.companyId}
        />
        <DateFieldWidget
          utcCalendarDay
          fieldName="cashDate"
          field={field.children.cashDate}
        />
        <SelectFieldWidget
          fieldName="classification"
          field={{ ...field.children.classification, options }}
        />
        <TextFieldWidget fieldName="amount" field={field.children.amount} />
        <TextFieldWidget fieldName="currency" field={field.children.currency} />
        <TextFieldWidget
          fieldName="reference"
          field={field.children.reference}
        />
      </AdminFormSection>
      {current === null && <P>{t("errors.methodRequired")}</P>}
      {current === RecordMethod.FLAT_RATE &&
        classification === RecordClass.TAXABLE_INCOME && (
          <P>{t("entry.eligibleIncomeHelp")}</P>
        )}
      {classification === RecordClass.PAID_CONTRIBUTION && (
        <P>{t("entry.contributionHelp")}</P>
      )}
      <FormAlertWidget field={{}} />
    </AdminForm>
  );
}
