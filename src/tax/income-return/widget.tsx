"use client";

import { toIntlLocale } from "next-vibe/core/i18n/core/language-utils";
import { Button } from "next-vibe/ui/components/button";
import { DetailField, DetailGrid } from "next-vibe/ui/components/detail-grid";
import { Div } from "next-vibe/ui/components/div";
import { ExternalLink } from "next-vibe/ui/components/link";
import { SectionGroup } from "next-vibe/ui/components/section-group";
import { Span } from "next-vibe/ui/components/span";
import { P } from "next-vibe/ui/components/typography";
import { WidgetHeader } from "next-vibe/ui/components/widget-header";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import { formatDocDate } from "next-vibe/unified-ui/_shared/format-money";
import {
  useWidgetForm,
  useWidgetIsInteractive,
  useWidgetLocale,
  useWidgetResponseOnly,
  useWidgetTranslation,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { EntityPickerFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/entity-picker-field/widget";
import { IntFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/int-field/widget";
import { JsonFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/json-field/widget";
import { SelectFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/select-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import { type JSX, useEffect, useRef } from "react";

import { useToolCompanyId } from "@/companies/_shared/workspace-company-context";
import { DocumentTextExportButton } from "@/finance/document-text-export";

import type definition from "./definition";
import { ReturnKind, Taxpayer } from "./enum";
import type { Worksheet } from "./model";

function WorksheetResult({ worksheet }: { worksheet: Worksheet }): JSX.Element {
  const t = useWidgetTranslation<typeof definition.POST>();
  const locale = useWidgetLocale();
  return (
    <Div className="flex flex-col gap-4">
      <SectionGroup title={t("worksheet")}>
        <DetailGrid>
          <DetailField
            label={t("fields.company")}
            value={worksheet.companyName}
          />
          <DetailField
            label={t("fields.year")}
            value={`${formatDocDate(worksheet.from, locale)} – ${formatDocDate(worksheet.through, locale)}`}
          />
          <DetailField
            label={t("fields.taxpayer")}
            value={t(worksheet.taxpayer)}
          />
          <DetailField
            label={t("fields.kind")}
            value={t(worksheet.returnKind)}
          />
        </DetailGrid>
        <P>{t("xmlWithheld")}</P>
        {worksheet.form && worksheet.formUrl && worksheet.instructionsUrl && (
          <Div className="flex flex-wrap gap-3">
            <ExternalLink href={worksheet.formUrl}>
              {worksheet.form}
            </ExternalLink>
            <ExternalLink href={worksheet.instructionsUrl}>
              {t("instructions")}
            </ExternalLink>
          </Div>
        )}
        <DocumentTextExportButton
          filename={`income-return-${worksheet.year}.worksheet.json`}
          content={JSON.stringify(worksheet, null, 2)}
          mimeType="application/json"
          downloadLabel={t("download")}
          copyLabel={t("copy")}
          copiedLabel={t("copied")}
          copyErrorLabel={t("copyError")}
          variant="outline"
        />
      </SectionGroup>
      {worksheet.lines.length > 0 && (
        <SectionGroup title={t("trace")}>
          {worksheet.lines.map((line, index) => {
            const numeric = toIntlLocale(locale);
            const amount = new Intl.NumberFormat(numeric, {
              minimumFractionDigits: line.amount.includes(".") ? 2 : 0,
              maximumFractionDigits: 4,
            });
            // Display decimal text exactly. The worksheet export keeps raw decimals.
            const [whole = "0", fraction] = line.amount.split(".");
            const integer =
              /^-?\d+$/u.test(whole) && !line.amount.includes("/");
            const decimalMark =
              amount.formatToParts(1.1).find((part) => part.type === "decimal")
                ?.value ?? ".";
            const display = integer
              ? `${whole === "-0" ? "−0" : amount.format(BigInt(whole)).split(decimalMark)[0]}${fraction ? decimalMark + fraction : ""}`
              : line.amount;
            return (
              <Div
                key={`${line.key}-${line.line ?? line.unit}-${index}`}
                className="flex flex-col gap-1 border-b py-2 last:border-b-0"
              >
                <Div className="flex flex-wrap justify-between gap-2">
                  <Span className="font-medium">
                    {line.line ? `${line.line} · ` : ""}
                    {t(`lines.${line.key}`)}
                  </Span>
                  <Span className="font-mono tabular-nums">
                    {display} {line.unit}
                  </Span>
                </Div>
                <Span className="break-all text-sm text-muted-foreground">
                  {t(`sources.${line.source}`)}
                  {line.references.length > 0
                    ? ` · ${line.references.join(" · ")}`
                    : ""}
                </Span>
              </Div>
            );
          })}
        </SectionGroup>
      )}
      {worksheet.blockers.length > 0 && (
        <SectionGroup title={t("remaining")}>
          {worksheet.blockers.map((code) => (
            <P key={code}>{t(`blockers.${code}`)}</P>
          ))}
        </SectionGroup>
      )}
    </Div>
  );
}

export default function IncomeReturnWidget({
  field: { children },
}: {
  field: typeof definition.POST.fields;
}): JSX.Element {
  const form = useWidgetForm<typeof definition.POST>();
  const t = useWidgetTranslation<typeof definition.POST>();
  const data = useWidgetValue<typeof definition.POST>();
  const interactive = useWidgetIsInteractive();
  const responseOnly = useWidgetResponseOnly();
  const activeCompany = useToolCompanyId();
  const showForm = interactive && !responseOnly;
  const companyId = form?.watch("companyId");
  const year = form?.watch("year");
  const taxpayer = form?.watch("taxpayer");
  const returnKind = form?.watch("returnKind");
  const evidence = form?.watch("evidence");
  const currentScope = JSON.stringify([
    activeCompany ?? companyId,
    year,
    taxpayer,
    returnKind,
  ]);
  const lastScope = useRef(currentScope);
  useEffect(() => {
    if (
      showForm &&
      activeCompany &&
      form?.getValues("companyId") !== activeCompany
    ) {
      form?.setValue("companyId", activeCompany);
    }
    if (showForm && lastScope.current !== currentScope) {
      form?.setValue("evidence", undefined);
      lastScope.current = currentScope;
    }
  }, [activeCompany, currentScope, form, showForm]);
  const worksheet = data?.worksheet;
  const matches =
    worksheet &&
    (!showForm ||
      (worksheet.companyId === (activeCompany ?? companyId) &&
        worksheet.year === year &&
        worksheet.taxpayer === taxpayer &&
        worksheet.returnKind === (returnKind ?? ReturnKind.ORIGINAL)));

  function insertTemplate(): void {
    const shared = {
      priorLosses: { reference: "", entries: [] },
      taxAdvances: { reference: "", payments: [] },
      ...(returnKind && returnKind !== ReturnKind.ORIGINAL
        ? { previousReturn: { taxYear: year || 2025, reference: "" } }
        : {}),
    };
    const template =
      taxpayer === Taxpayer.SELF
        ? {
            business: {
              taxpayerIdentityReview: "",
              selfAndActiveIncomeReview: "",
              basisAndWithholdingReview: "",
              expenses: { method: "actual" },
            },
            ...shared,
          }
        : {
            corporate: {
              residentCorporation: "",
              legalFormCode: "",
              period: {
                from: `${year || 2025}-01-01`,
                through: `${year || 2025}-12-31`,
              },
              ledgerReview: "",
              reconciliation: "",
              adjustments: [],
              taxableRevenue: { amount: "", reference: "" },
              minimumTax: { treatment: "standard", reference: "" },
            },
            ...shared,
          };
    form?.setValue("evidence", JSON.stringify(template, null, 2), {
      shouldDirty: true,
    });
  }

  return (
    <WidgetShell layout="page">
      <WidgetHeader
        size="page"
        title={t("title")}
        subtitle={t("description")}
      />
      <FormAlertWidget field={{}} />
      {showForm && (
        <Div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
          {!activeCompany && (
            <EntityPickerFieldWidget
              fieldName="companyId"
              field={children.companyId}
            />
          )}
          <IntFieldWidget fieldName="year" field={children.year} />
          <SelectFieldWidget fieldName="taxpayer" field={children.taxpayer} />
          <SelectFieldWidget
            fieldName="returnKind"
            field={children.returnKind}
          />
          <SectionGroup title={t("fields.evidence")} collapsible>
            {taxpayer && !evidence && (
              <Button
                type="button"
                variant="outline"
                className="self-start"
                onClick={insertTemplate}
              >
                {t("template")}
              </Button>
            )}
            {taxpayer === Taxpayer.SELF && <P>{t("personalHelp")}</P>}
            <JsonFieldWidget fieldName="evidence" field={children.evidence} />
          </SectionGroup>
          <SubmitButtonWidget<typeof definition.POST>
            field={{ text: "prepare" }}
          />
        </Div>
      )}
      {matches && <WorksheetResult worksheet={worksheet} />}
    </WidgetShell>
  );
}
