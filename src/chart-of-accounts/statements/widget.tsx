"use client";

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { toIntlLocale } from "next-vibe/core/i18n/core/language-utils";
import { permissionsRegistry } from "next-vibe/core/permissions/registry";
import { Button } from "next-vibe/ui/components/button";
import { DetailField, DetailGrid } from "next-vibe/ui/components/detail-grid";
import { Div } from "next-vibe/ui/components/div";
import { ExternalLink } from "next-vibe/ui/components/link";
import { SectionGroup } from "next-vibe/ui/components/section-group";
import { Span } from "next-vibe/ui/components/span";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "next-vibe/ui/components/table";
import { P } from "next-vibe/ui/components/typography";
import { WidgetHeader } from "next-vibe/ui/components/widget-header";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import {
  useWidgetForm,
  useWidgetIsInteractive,
  useWidgetLocale,
  useWidgetNavigation,
  useWidgetPlatform,
  useWidgetResponseOnly,
  useWidgetTranslation,
  useWidgetUser,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { BooleanFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/boolean-field/widget";
import { DateFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/date-field/widget";
import { EntityPickerFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/entity-picker-field/widget";
import { IntFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/int-field/widget";
import { SelectFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/select-field/widget";
import { TextFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/text-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import { type JSX, useEffect } from "react";

import { useToolCompanyId } from "@/companies/_shared/workspace-company-context";
import { DocumentTextExportButton } from "@/finance/document-text-export";
import filingDefinition from "@/tax/filings/definition";
import { FilingKind, FilingMode } from "@/tax/filings/enum";

import { scopedTranslation as accountTranslation } from "../i18n";
import {
  scopedTranslation as lineTranslation,
  type StatutoryStatementsTranslationKey,
} from "../reports/statutory-statements/i18n";
import { templateAccountLabel } from "../templates/labels";
import definition, { type WorksheetOutput } from "./definition";
import { scopedTranslation, type StatementsT } from "./i18n";
import type { FormCode } from "./profile";

type Side = WorksheetOutput["rows"][number]["side"];

const microBalance = new Map<number, StatutoryStatementsTranslationKey>([
  [1, "lines.bs01"],
  [14, "lines.bs14"],
  [21, "lines.bs21"],
  [22, "lines.bs22"],
  [24, "lines.bs24"],
  [25, "lines.bs25"],
  [26, "lines.bs26"],
  [27, "lines.bs27"],
  [32, "lines.bs32"],
  [33, "lines.bs33"],
  [34, "lines.bs34"],
  [38, "lines.bs38"],
  [40, "lines.bs40"],
  [41, "lines.bs41"],
]);
const microIncome = new Map<number, StatutoryStatementsTranslationKey>([
  [1, "lines.pl01"],
  [2, "lines.pl02"],
  [3, "lines.pl03"],
  [8, "lines.pl08"],
  [9, "lines.pl09"],
  [10, "lines.pl10"],
  [11, "lines.pl11"],
  [12, "lines.pl12"],
  [13, "lines.pl13"],
  [18, "lines.pl18"],
  [19, "lines.pl19"],
  [35, "lines.pl35"],
  [36, "lines.pl36"],
  [38, "lines.pl38"],
]);
const ordinaryBalance = new Map<number, StatutoryStatementsTranslationKey>([
  [1, "lines.bs01"],
  [33, "lines.bs14"],
  [71, "lines.bs22"],
  [79, "lines.bs24"],
  [80, "lines.bs25"],
  [81, "lines.bs26"],
  [82, "lines.bs26"],
  [97, "lines.bs32"],
  [100, "lines.bs33"],
  [101, "lines.bs34"],
  [122, "lines.bs38"],
  [133, "lines.bs41"],
]);
const ordinaryIncome = new Map<number, StatutoryStatementsTranslationKey>([
  [2, "lines.pl01"],
  [3, "lines.pl02"],
  [10, "lines.pl08"],
  [11, "lines.pl09"],
  [12, "lines.pl10"],
  [14, "lines.pl11"],
  [15, "lines.pl12"],
  [20, "lines.pl13"],
  [27, "lines.pl18"],
  [28, "lines.pl19"],
  [56, "lines.pl35"],
  [57, "lines.pl36"],
  [61, "lines.pl38"],
]);

function labelMap(
  code: FormCode,
  side: Side,
): ReadonlyMap<number, StatutoryStatementsTranslationKey> {
  if (code === "UZMUJv14") {
    return side === "balance" ? microBalance : microIncome;
  }
  return side === "balance" ? ordinaryBalance : ordinaryIncome;
}

function TextExport({
  file,
  xml = false,
}: {
  file: WorksheetOutput["worksheet"];
  xml?: boolean;
}): JSX.Element {
  const { t } = scopedTranslation.scopedT(useWidgetLocale());
  return (
    <DocumentTextExportButton
      filename={file.name}
      content={file.content}
      mimeType={xml ? "application/xml" : "application/json"}
      downloadLabel={t(xml ? "downloadXml" : "downloadWorksheet")}
      copyLabel={t(xml ? "copyXml" : "copyWorksheet")}
      copiedLabel={t("copied")}
      copyErrorLabel={t("copyFailed")}
      variant={xml ? "default" : "outline"}
    />
  );
}

function Blockers({
  blockers,
}: {
  blockers: WorksheetOutput["blockers"];
}): JSX.Element | null {
  const { t } = scopedTranslation.scopedT(useWidgetLocale());
  if (blockers.length === 0) {
    return null;
  }
  return (
    <SectionGroup title={t("blockers")}>
      {blockers.map(({ code, reference }) => (
        <P key={`${code}/${reference}`} className="text-sm">
          {t(`blocker.${code}`)}
          {reference && (
            <Span className="ml-2 font-mono text-xs">{reference}</Span>
          )}
        </P>
      ))}
    </SectionGroup>
  );
}

function Sources({
  form,
}: {
  form: NonNullable<WorksheetOutput["form"]>;
}): JSX.Element {
  const { t } = scopedTranslation.scopedT(useWidgetLocale());
  return (
    <SectionGroup title={t("sources")} collapsible>
      <DetailGrid>
        <DetailField
          label={t("form")}
          value={
            <ExternalLink
              href={form.formUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {form.code}
            </ExternalLink>
          }
        />
        <DetailField label={t("effectiveFrom")} value={form.effectiveFrom} />
        <DetailField
          label={t("mappedDates")}
          value={`${form.mappedFrom} / ${form.mappedThrough}`}
        />
        <DetailField
          label={t("rules")}
          value={
            <ExternalLink
              href={form.legalUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("measure")}
            </ExternalLink>
          }
        />
        <DetailField
          label={t("classification")}
          value={
            <ExternalLink
              href={form.act}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("act")}
            </ExternalLink>
          }
        />
        <DetailField
          label={t("instructions")}
          value={
            <ExternalLink
              href={form.catalogue}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("instructions")}
            </ExternalLink>
          }
        />
        <DetailField
          label={t("schema")}
          value={
            <ExternalLink
              href={form.schemaUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {form.schemaSha256}
            </ExternalLink>
          }
        />
      </DetailGrid>
    </SectionGroup>
  );
}

function amountFormatter(
  locale: CountryLanguage,
  t: StatementsT,
): (value: string | null) => string {
  const format = new Intl.NumberFormat(toIntlLocale(locale), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
  return (value: string | null): string => {
    if (value === null) {
      return t("unavailable");
    }
    const [integer = "0", fraction = ""] = value.split(".");
    const displayed = fraction.replace(/0+$/u, "").padEnd(2, "0");
    const formatted = format.formatToParts(BigInt(integer));
    const decimal =
      format.formatToParts(0).find((part) => part.type === "decimal")?.value ??
      ".";
    const text = formatted
      .filter((part) => part.type !== "decimal" && part.type !== "fraction")
      .map((part) => part.value)
      .join("");
    return `${integer === "-0" ? "−" : ""}${text}${decimal}${displayed}`;
  };
}

function Figures({
  report,
  side,
}: {
  report: WorksheetOutput;
  side: Side;
}): JSX.Element | null {
  const locale = useWidgetLocale();
  const { t } = scopedTranslation.scopedT(locale);
  const local = lineTranslation.scopedT(locale).t;
  const code = report.form?.code;
  const rows = report.rows.filter((row) => row.side === side);
  if (!code || rows.length === 0) {
    return null;
  }
  const format = amountFormatter(locale, t);
  const wholeFormat = new Intl.NumberFormat(toIntlLocale(locale), {
    maximumFractionDigits: 0,
  });
  const showValue = (
    exact: string | null,
    whole: string | null,
  ): JSX.Element => (
    <>
      {format(exact)}
      {whole !== null && exact !== `${whole}.0000` && (
        <Span className="block text-xs text-muted-foreground">
          XML {wholeFormat.format(BigInt(whole))}
        </Span>
      )}
    </>
  );
  const names = new Map(report.accounts.map((item) => [item.id, item]));
  const labels = labelMap(code, side);
  return (
    <SectionGroup title={t(side)} collapsible>
      <Div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("lines")}</TableHead>
              <TableHead className="text-right">{t("current")}</TableHead>
              <TableHead className="text-right">{t("previous")}</TableHead>
              <TableHead>{t("trace")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const key = labels.get(row.row);
              const accounts = [
                ...new Set([...row.currentTrace, ...row.previousTrace]),
              ]
                .map((id) => names.get(id))
                .filter((account) => account !== undefined);
              const name = key
                ? local(key)
                : side === "income" && row.row === 1 && code === "UZPODv14"
                  ? t("turnover")
                  : accounts
                      .map((account) =>
                        templateAccountLabel(
                          report.country,
                          account.code,
                          account.name,
                          locale,
                        ),
                      )
                      .join(" / ");
              return (
                <TableRow key={row.row}>
                  <TableCell>{`${String(row.row).padStart(code === "UZPODv14" && side === "balance" ? 3 : 2, "0")} · ${name}`}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {showValue(row.current, row.currentWhole)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {showValue(row.previous, row.previousWhole)}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {accounts.map((account) => account.code).join(", ")}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Div>
    </SectionGroup>
  );
}

function WorksheetDetails({
  report,
}: {
  report: WorksheetOutput;
}): JSX.Element {
  const locale = useWidgetLocale();
  const { t } = scopedTranslation.scopedT(locale);
  const format = amountFormatter(locale, t);
  const accountT = accountTranslation.scopedT(locale).t;
  return (
    <Div className="flex flex-col gap-4">
      <DetailGrid>
        <DetailField label={t("company")} value={report.companyName} />
        <DetailField
          label={t("currency")}
          value={report.currency ?? t("unavailable")}
        />
        <DetailField
          label={t("current")}
          value={
            report.current
              ? `${report.current.from} / ${report.current.through}`
              : t("unavailable")
          }
        />
        <DetailField
          label={t("previous")}
          value={
            report.previous
              ? `${report.previous.from} / ${report.previous.through}`
              : t("unavailable")
          }
        />
        {report.reportSize && (
          <DetailField
            label={t("classification")}
            value={t(report.reportSize)}
          />
        )}
      </DetailGrid>
      <Blockers blockers={report.blockers} />
      {report.checks.length > 0 && (
        <SectionGroup title={t("checks")}>
          <DetailGrid>
            {report.checks.map(({ code, current, previous }) => (
              <DetailField
                key={code}
                label={t(`check.${code}`)}
                value={`${format(current)} / ${format(previous)}`}
              />
            ))}
          </DetailGrid>
        </SectionGroup>
      )}
      {report.rows.length === 0 && report.ledgerTotals.length > 0 && (
        <SectionGroup title={t("accounts")}>
          <DetailGrid>
            {report.ledgerTotals.map(({ type, current, previous }) => (
              <DetailField
                key={type}
                label={accountT(type)}
                value={`${format(current)} / ${format(previous)}`}
              />
            ))}
          </DetailGrid>
        </SectionGroup>
      )}
      <Figures report={report} side="balance" />
      <Figures report={report} side="income" />
      {report.accounts.length > 0 && (
        <SectionGroup title={t("accounts")} collapsible>
          <Div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("accounts")}</TableHead>
                  <TableHead className="text-right">{t("current")}</TableHead>
                  <TableHead className="text-right">{t("previous")}</TableHead>
                  <TableHead>{t("lines")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.accounts.map((account) => (
                  <TableRow key={account.id}>
                    <TableCell>{`${account.code} · ${templateAccountLabel(report.country, account.code, account.name, locale)}`}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {format(account.current)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {format(account.previous)}
                    </TableCell>
                    <TableCell>
                      {account.side && account.row
                        ? `${t(account.side)} ${account.row}`
                        : t("unavailable")}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Div>
        </SectionGroup>
      )}
      {report.form && <Sources form={report.form} />}
      <Div className="self-start">
        <TextExport file={report.worksheet} />
      </Div>
    </Div>
  );
}

export function WorksheetWidget({
  field: { children },
}: {
  field: typeof definition.GET.fields;
}): JSX.Element {
  const t = useWidgetTranslation<typeof definition.GET>();
  const form = useWidgetForm<typeof definition.GET>();
  const report = useWidgetValue<typeof definition.GET>();
  const navigation = useWidgetNavigation();
  const interactive = useWidgetIsInteractive();
  const responseOnly = useWidgetResponseOnly();
  const activeCompany = useToolCompanyId();
  const user = useWidgetUser();
  const platform = useWidgetPlatform();
  const companyId = form?.watch("companyId");
  const year = form?.watch("year");
  const size = form?.watch("size");
  const showForm = interactive && !responseOnly;
  useEffect(() => {
    if (showForm && activeCompany) {
      form?.setValue("companyId", activeCompany);
    }
  }, [activeCompany, form, showForm]);
  const matching =
    report &&
    (!showForm ||
      (report.reportCompany === (activeCompany ?? companyId) &&
        report.reportYear === year &&
        report.reportSize === (size ?? null)));
  const token = matching ? report.reviewToken : null;
  return (
    <WidgetShell>
      {!responseOnly && (
        <WidgetHeader
          size="page"
          title={t("title")}
          subtitle={t("description")}
        />
      )}
      <FormAlertWidget field={{}} />
      {showForm && (
        <Div className="grid gap-3 rounded-xl border bg-card p-4 @lg:grid-cols-3 @lg:items-end">
          {!activeCompany && (
            <EntityPickerFieldWidget
              fieldName="companyId"
              field={children.companyId}
            />
          )}
          <IntFieldWidget fieldName="year" field={children.year} />
          <SelectFieldWidget fieldName="size" field={children.size} />
          <SubmitButtonWidget<typeof definition.GET>
            field={{ text: "prepare" }}
          />
        </Div>
      )}
      {matching && <WorksheetDetails report={report} />}
      {showForm &&
        matching &&
        token &&
        permissionsRegistry.validateEndpointAccess(
          definition.POST,
          user,
          platform,
        ).allowed && (
          <Button
            type="button"
            className="self-start"
            onClick={() =>
              navigation.push(definition.POST, {
                data: {
                  companyId: report.reportCompany,
                  year: report.reportYear,
                  size: report.reportSize ?? undefined,
                  token,
                },
              })
            }
          >
            {t("export")}
          </Button>
        )}
    </WidgetShell>
  );
}

export function ExportWidget({
  field: { children },
}: {
  field: typeof definition.POST.fields;
}): JSX.Element {
  const t = useWidgetTranslation<typeof definition.POST>();
  const form = useWidgetForm<typeof definition.POST>();
  const result = useWidgetValue<typeof definition.POST>();
  const navigation = useWidgetNavigation();
  const user = useWidgetUser();
  const platform = useWidgetPlatform();
  const responseOnly = useWidgetResponseOnly();
  const interactive = useWidgetIsInteractive();
  const activeCompany = useToolCompanyId();
  const companyId = form?.watch("companyId");
  const matchesCompany =
    !activeCompany || !companyId || activeCompany === companyId;
  const output =
    matchesCompany &&
    (!activeCompany || result?.reportCompany === activeCompany)
      ? result
      : undefined;
  const canOperate =
    interactive &&
    !responseOnly &&
    !user.isPublic &&
    matchesCompany &&
    permissionsRegistry.validateEndpointAccess(definition.POST, user, platform)
      .allowed;
  const showForm = canOperate && !output?.xml;
  const token = form?.watch("token");
  const size = form?.watch("size");
  const canFile =
    canOperate &&
    permissionsRegistry.validateEndpointAccess(
      filingDefinition.POST,
      user,
      platform,
    ).allowed;

  const openRegister = (): void => {
    if (!canFile || !output?.xml || !output.current || !output.form) {
      return;
    }
    navigation.push(filingDefinition.POST, {
      data: {
        companyId: output.reportCompany,
        kind: FilingKind.STATEMENTS,
        mode: FilingMode.MANUAL,
        periodFrom: output.current.from,
        periodTo: output.current.through,
        formCode: output.form.code,
      },
    });
  };

  return (
    <WidgetShell>
      {!responseOnly && (
        <WidgetHeader
          size="page"
          title={t("export")}
          subtitle={t("exportDescription")}
        />
      )}
      <FormAlertWidget field={{}} />
      {output && <Blockers blockers={output.blockers} />}
      {showForm && !token && <P>{t("blocker.changed")}</P>}
      {showForm && token && (
        <Div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
          <P>{t("checklist")}</P>
          <TextFieldWidget fieldName="review" field={children.review} />
          <TextFieldWidget fieldName="notes" field={children.notes} />
          {size === "size.large" && (
            <TextFieldWidget
              fieldName="largeSchedules"
              field={children.largeSchedules}
            />
          )}
          <BooleanFieldWidget fieldName="reviewed" field={children.reviewed} />
          <TextFieldWidget fieldName="nace" field={children.nace} />
          <TextFieldWidget fieldName="street" field={children.street} />
          <TextFieldWidget
            fieldName="buildingNumber"
            field={children.buildingNumber}
          />
          <TextFieldWidget
            fieldName="registrationReference"
            field={children.registrationReference}
          />
          <DateFieldWidget
            fieldName="preparedOn"
            field={children.preparedOn}
            utcCalendarDay
          />
          <DateFieldWidget
            fieldName="approvedOn"
            field={children.approvedOn}
            utcCalendarDay
          />
          <SubmitButtonWidget<typeof definition.POST>
            field={{ text: "validate" }}
          />
        </Div>
      )}
      {output?.xml && (
        <SectionGroup title={t("validated")}>
          <DetailGrid>
            <DetailField label={t("downloadXml")} value={output.xml.name} />
            <DetailField label="SHA-256" value={output.xml.sha256} />
          </DetailGrid>
          <P>{t("attachNotes")}</P>
          <Div className="flex flex-row flex-wrap gap-2">
            <TextExport file={output.xml} xml />
            {output.worksheet && <TextExport file={output.worksheet} />}
            {canFile && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={openRegister}
              >
                {t("filing")}
              </Button>
            )}
          </Div>
        </SectionGroup>
      )}
    </WidgetShell>
  );
}
