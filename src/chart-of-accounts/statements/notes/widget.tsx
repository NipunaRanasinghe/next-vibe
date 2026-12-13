"use client";

import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "next-vibe/ui/components/alert";
import { Button } from "next-vibe/ui/components/button";
import { DetailField, DetailGrid } from "next-vibe/ui/components/detail-grid";
import { Div } from "next-vibe/ui/components/div";
import { ChevronLeft } from "next-vibe/ui/components/icons/ChevronLeft";
import { Input } from "next-vibe/ui/components/input";
import { Label } from "next-vibe/ui/components/label";
import { Pre } from "next-vibe/ui/components/pre";
import { SectionGroup } from "next-vibe/ui/components/section-group";
import { Span } from "next-vibe/ui/components/span";
import { StatusPill } from "next-vibe/ui/components/status-pill";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "next-vibe/ui/components/table";
import { Textarea } from "next-vibe/ui/components/textarea";
import { P } from "next-vibe/ui/components/typography";
import { WidgetHeader } from "next-vibe/ui/components/widget-header";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import { formatMoney } from "next-vibe/unified-ui/_shared/format-money";
import {
  useWidgetForm,
  useWidgetIsInteractive,
  useWidgetLocale,
  useWidgetNavigation,
  useWidgetResponse,
  useWidgetResponseOnly,
  useWidgetTranslation,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { ReportControls } from "next-vibe/unified-ui/templates/report/controls";
import { EntityPickerFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/entity-picker-field/widget";
import { IntFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/int-field/widget";
import { SelectFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/select-field/widget";
import { TextFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/text-field/widget";
import { TextareaFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/textarea-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import { type JSX, useEffect, useState } from "react";

import { useToolCompanyId } from "@/companies/_shared/workspace-company-context";
import { DocumentTextExportButton } from "@/finance/document-text-export";

import {
  ReportCompanyPicker,
  ReportReadState,
} from "../../reports/balance-sheet/report-controls";
import { slugifyReportCompany } from "../../reports/report-csv";
import definition from "./definition";
import { StatementNoteStatus } from "./enum";
import {
  type ProfitDispositionResolution,
  validateProfitDisposition,
} from "./model";

interface StatementNotesWidgetProps {
  field: (typeof definition.GET)["fields"];
}

interface StatementNotesEditWidgetProps {
  field: (typeof definition.POST)["fields"];
}

export function StatementNotesWidget({
  field: { children },
}: StatementNotesWidgetProps): JSX.Element {
  const data = useWidgetValue<typeof definition.GET>();
  const t = useWidgetTranslation<typeof definition.GET>();
  const navigation = useWidgetNavigation();
  const form = useWidgetForm<typeof definition.GET>();
  const locale = useWidgetLocale();
  const response = useWidgetResponse();
  const interactive = useWidgetIsInteractive();
  const responseOnly = useWidgetResponseOnly();
  const showInputs = interactive && !responseOnly;

  const companyId = form.watch("companyId");
  const fiscalYear = form.watch("fiscalYear");
  const requestedCurrency = form.watch("currency")?.trim().toUpperCase();
  const hasCompany = Boolean(companyId || data?.entity?.companyId);

  const ready =
    response?.success !== false &&
    data !== undefined &&
    data.entity !== undefined &&
    (!showInputs ||
      ((!companyId || data.entity.companyId === companyId) &&
        (!fiscalYear || data.entity.fiscalYear === fiscalYear) &&
        (!requestedCurrency || data.entity.currency === requestedCurrency)));

  const formatAmount = (value: number): string =>
    formatMoney(value, data?.entity?.currency, locale);

  const activeCompanyId = companyId || data?.entity?.companyId;

  const handleOpenEdit = (): void => {
    if (!data?.entity) {
      return;
    }
    const existing = data.persistedNote;
    navigation.push(definition.POST, {
      data: {
        companyId: data.entity.companyId,
        fiscalYear: data.entity.fiscalYear,
        expectedRevision: existing?.revision ?? 0,
        status: existing?.status ?? StatementNoteStatus.DRAFT,
        accountingPoliciesSummary: existing?.accountingPoliciesSummary ?? "",
        goingConcernNote: existing?.goingConcernNote ?? "",
        subsequentEventsNote: existing?.subsequentEventsNote ?? undefined,
        contingentLiabilitiesNote:
          existing?.contingentLiabilitiesNote ?? undefined,
        profitDispositionResolution: existing?.profitDispositionResolution ?? {
          netResult: data.keyBalances.netIncome,
          toLegalReserve: 0,
          toRetainedEarnings: data.keyBalances.netIncome,
          toDividends: 0,
          toLossCoverage: 0,
        },
      },
    });
  };

  const handleOpenEquityChanges = (): void => {
    if (!data?.entity) {
      return;
    }
    void import("../../reports/equity-changes/definition").then((mod) =>
      navigation.push(mod.default.GET, {
        data: {
          companyId: activeCompanyId,
          from: new Date(`${data.entity.periodFrom}T00:00:00.000Z`),
          to: new Date(`${data.entity.periodThrough}T00:00:00.000Z`),
          currency: requestedCurrency || undefined,
        },
      }),
    );
  };

  const handleOpenStatements = (): void => {
    void import("../definition").then((mod) =>
      navigation.push(mod.default.GET, {
        data: {
          companyId: activeCompanyId,
          year: data?.entity?.fiscalYear ?? new Date().getUTCFullYear(),
        },
      }),
    );
  };

  const baseFileSlug = data?.entity
    ? `statement-notes-${slugifyReportCompany(data.entity.companyName)}-fy${data.entity.fiscalYear}`
    : "statement-notes-draft";

  const headerActions = interactive ? (
    <Div className="flex flex-wrap items-center gap-2">
      {ready && data && (
        <>
          <Button type="button" size="sm" onClick={handleOpenEdit}>
            {t("widget.editNotes")}
          </Button>
          <DocumentTextExportButton
            variant="outline"
            filename={`${baseFileSlug}.md`}
            content={data.markdownExport}
            mimeType="text/markdown;charset=utf-8"
            downloadLabel={t("widget.downloadMarkdown")}
            copyLabel={t("widget.copyMarkdown")}
            copiedLabel={t("widget.copiedMarkdown")}
            copyErrorLabel={t("widget.copyFailed")}
          />
          <DocumentTextExportButton
            variant="outline"
            filename={`${baseFileSlug}.json`}
            content={data.jsonExport}
            mimeType="application/json;charset=utf-8"
            downloadLabel={t("widget.downloadJson")}
            copyLabel={t("widget.copyJson")}
            copiedLabel={t("widget.copiedJson")}
            copyErrorLabel={t("widget.copyFailed")}
          />
        </>
      )}
    </Div>
  ) : undefined;

  return (
    <WidgetShell layout="page">
      <WidgetHeader
        size="page"
        title={t("title")}
        subtitle={t("description")}
        backButton={
          interactive && navigation.canGoBack ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => navigation.pop()}
            >
              <ChevronLeft className="h-4 w-4" />
              {t("widget.back")}
            </Button>
          ) : undefined
        }
        actions={headerActions}
      />

      {/* Mandatory statutory draft disclaimer */}
      <Alert>
        <AlertTitle>{t("widget.disclaimerTitle")}</AlertTitle>
        <AlertDescription>
          {data?.disclaimer ?? t("widget.disclaimerBody")}
        </AlertDescription>
      </Alert>

      {showInputs && (
        <ReportControls collapsible={false}>
          <ReportCompanyPicker
            selectedId={companyId}
            reportId={data?.entity?.companyId}
            reportName={data?.entity?.companyName}
            onChange={(id) =>
              form.setValue("companyId", id, { shouldDirty: true })
            }
          />
          <Div className="w-36">
            <IntFieldWidget
              fieldName="fiscalYear"
              field={{
                ...children.fiscalYear,
                description: undefined,
              }}
            />
          </Div>
          <Div className="w-36">
            <TextFieldWidget
              fieldName="currency"
              field={{
                ...children.currency,
                description: undefined,
              }}
            />
          </Div>
        </ReportControls>
      )}

      {hasCompany && response?.success !== false && (
        <FormAlertWidget field={{}} />
      )}

      {ready && data ? (
        <Div className="flex flex-col gap-4">
          <Div className="flex flex-wrap items-center justify-between gap-2">
            <Div className="flex flex-wrap items-center gap-2">
              <StatusPill
                status={data.persistedNote?.status ?? StatementNoteStatus.DRAFT}
                variant={
                  data.persistedNote?.status === StatementNoteStatus.REVIEWED
                    ? "success"
                    : "warning"
                }
                label={
                  data.persistedNote
                    ? t(data.persistedNote.status)
                    : t("widget.unsavedDraft")
                }
              />
              {data.persistedNote && (
                <Span className="text-xs text-muted-foreground font-mono">
                  {t("widget.revisionLabel", {
                    revision: data.persistedNote.revision,
                  })}
                </Span>
              )}
            </Div>
            {interactive && (
              <Div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleOpenEquityChanges}
                >
                  {t("widget.openEquityChanges")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleOpenStatements}
                >
                  {t("widget.openStatements")}
                </Button>
              </Div>
            )}
          </Div>

          {(data.governance.hasOpenDrafts ||
            data.governance.hasUnclosedPeriods) && (
            <Alert variant="destructive">
              <AlertDescription>
                {t("widget.governanceWarning", {
                  openPeriods: data.governance.openPeriods,
                  drafts: data.governance.draftEntryCount,
                })}
              </AlertDescription>
            </Alert>
          )}

          {/* 1. Entity Metadata & Governance */}
          <SectionGroup title={t("widget.sectionEntity")}>
            <DetailGrid>
              <DetailField
                label={t("widget.companyName")}
                value={data.entity.companyName}
              />
              <DetailField
                label={t("widget.countryProfile")}
                value={data.entity.countryProfile}
              />
              <DetailField
                label={t("widget.framework")}
                value={data.entity.statementFramework}
              />
              <DetailField
                label={t("widget.currency")}
                value={data.entity.currency}
              />
              <DetailField
                label={t("widget.fiscalWindow")}
                value={`${data.entity.periodFrom} – ${data.entity.periodThrough}`}
              />
              <DetailField
                label={t("widget.taxRegime")}
                value={data.entity.taxRegime ?? t("widget.notRecorded")}
              />
              <DetailField
                label={t("widget.registrationNumber")}
                value={
                  data.entity.registrationNumber ?? t("widget.notRecorded")
                }
              />
              <DetailField
                label={t("widget.taxId")}
                value={data.entity.taxId ?? t("widget.notRecorded")}
              />
              <DetailField
                label={t("widget.vatNumber")}
                value={data.entity.vatNumber ?? t("widget.notRecorded")}
              />
              <DetailField
                label={t("widget.address")}
                value={data.entity.addressSummary ?? t("widget.notRecorded")}
              />
              <DetailField
                label={t("widget.periodsSummary")}
                value={t("widget.periodsValue", {
                  closed: data.governance.closedPeriods,
                  locked: data.governance.lockedPeriods,
                  open: data.governance.openPeriods,
                  total: data.governance.totalPeriods,
                })}
              />
              <DetailField
                label={t("widget.draftEntries")}
                value={String(data.governance.draftEntryCount)}
              />
            </DetailGrid>
          </SectionGroup>

          {/* 2. Significant Accounting Policies & Going Concern */}
          <SectionGroup title={t("widget.sectionPolicies")}>
            <Div className="flex flex-col gap-3">
              <Div>
                <Span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t("fields.accountingPoliciesSummary.label")}
                </Span>
                <P className="mt-1 text-sm whitespace-pre-wrap">
                  {data.persistedNote?.accountingPoliciesSummary.trim() ||
                    t("widget.noPolicyRecorded")}
                </P>
              </Div>
              <Div>
                <Span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t("fields.goingConcernNote.label")}
                </Span>
                <P className="mt-1 text-sm whitespace-pre-wrap">
                  {data.persistedNote?.goingConcernNote.trim() ||
                    t("widget.noGoingConcernRecorded")}
                </P>
              </Div>
            </Div>
          </SectionGroup>

          {/* 3. Key Financial Position Balances */}
          <SectionGroup title={t("widget.sectionBalances")}>
            <DetailGrid>
              <DetailField
                label={t("widget.cashAndBank")}
                value={formatAmount(data.keyBalances.cashAndBank)}
              />
              <DetailField
                label={t("widget.accountsReceivable")}
                value={formatAmount(data.keyBalances.accountsReceivable)}
              />
              <DetailField
                label={t("widget.inventory")}
                value={formatAmount(data.keyBalances.inventory)}
              />
              <DetailField
                label={t("widget.fixedAssetsNet")}
                value={formatAmount(data.keyBalances.fixedAssetsNet)}
              />
              <DetailField
                label={t("widget.totalAssets")}
                value={formatAmount(data.keyBalances.totalAssets)}
              />
              <DetailField
                label={t("widget.accountsPayable")}
                value={formatAmount(data.keyBalances.accountsPayable)}
              />
              <DetailField
                label={t("widget.totalDebt")}
                value={formatAmount(data.keyBalances.totalDebt)}
              />
              <DetailField
                label={t("widget.totalLiabilities")}
                value={formatAmount(data.keyBalances.totalLiabilities)}
              />
              <DetailField
                label={t("widget.totalEquity")}
                value={formatAmount(data.keyBalances.totalEquity)}
              />
              <DetailField
                label={t("widget.totalRevenue")}
                value={formatAmount(data.keyBalances.totalRevenue)}
              />
              <DetailField
                label={t("widget.totalExpenses")}
                value={formatAmount(data.keyBalances.totalExpenses)}
              />
              <DetailField
                label={t("widget.netIncome")}
                value={formatAmount(data.keyBalances.netIncome)}
              />
            </DetailGrid>
          </SectionGroup>

          {/* 4. Fixed Assets Schedule */}
          <SectionGroup title={t("widget.sectionFixedAssets")}>
            <DetailGrid>
              <DetailField
                label={t("widget.assetRegisterCount")}
                value={`${data.fixedAssets.assetCount} (${data.fixedAssets.activeCount} / ${data.fixedAssets.retiredCount})`}
              />
              <DetailField
                label={t("widget.registerGross")}
                value={formatAmount(data.fixedAssets.registerGrossCost)}
              />
              <DetailField
                label={t("widget.registerAccumDepr")}
                value={formatAmount(
                  data.fixedAssets.registerAccumulatedDepreciation,
                )}
              />
              <DetailField
                label={t("widget.registerNetBook")}
                value={formatAmount(data.fixedAssets.registerNetBookValue)}
              />
              <DetailField
                label={t("widget.glGross")}
                value={formatAmount(data.fixedAssets.glFixedAssetsGross)}
              />
              <DetailField
                label={t("widget.glAccumDepr")}
                value={formatAmount(data.fixedAssets.glAccumulatedDepreciation)}
              />
              <DetailField
                label={t("widget.glNetBook")}
                value={formatAmount(data.fixedAssets.glFixedAssetsNet)}
              />
            </DetailGrid>
          </SectionGroup>

          {/* 5. Equity Roll-Forward Summary */}
          <SectionGroup title={t("widget.sectionEquity")}>
            <DetailGrid>
              <DetailField
                label={t("widget.openingEquity")}
                value={formatAmount(data.equitySummary.openingEquity)}
              />
              <DetailField
                label={t("widget.netIncome")}
                value={formatAmount(data.equitySummary.netIncome)}
              />
              <DetailField
                label={t("widget.capitalMovements")}
                value={formatAmount(data.equitySummary.capitalMovements)}
              />
              <DetailField
                label={t("widget.dividendsDistributions")}
                value={formatAmount(data.equitySummary.dividendsDistributions)}
              />
              <DetailField
                label={t("widget.reserveMovements")}
                value={formatAmount(
                  data.equitySummary.priorPeriodAndReserveAdjustments,
                )}
              />
              <DetailField
                label={t("widget.closingEquity")}
                value={formatAmount(data.equitySummary.closingEquity)}
              />
            </DetailGrid>
          </SectionGroup>

          {/* 6. Profit / Loss Disposition Proposal (Account 431) */}
          <SectionGroup title={t("widget.sectionDisposition")}>
            {data.persistedNote?.profitDispositionResolution ? (
              <Div className="flex flex-col gap-3">
                <DetailGrid>
                  <DetailField
                    label={t("widget.competentBody")}
                    value={
                      data.persistedNote.profitDispositionResolution
                        .competentBody ?? t("widget.notRecorded")
                    }
                  />
                  <DetailField
                    label={t("widget.resolutionDate")}
                    value={
                      data.persistedNote.profitDispositionResolution
                        .resolutionDate ?? t("widget.notRecorded")
                    }
                  />
                </DetailGrid>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>
                        {t("fields.profitDispositionResolution.label")}
                      </TableHead>
                      <TableHead className="text-right">
                        {data.entity.currency}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow className="bg-muted/20 font-medium">
                      <TableCell>{t("widget.netResult")}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatAmount(
                          data.persistedNote.profitDispositionResolution
                            .netResult,
                        )}
                      </TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell>{t("widget.toLegalReserve")}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatAmount(
                          data.persistedNote.profitDispositionResolution
                            .toLegalReserve,
                        )}
                      </TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell>{t("widget.toRetainedEarnings")}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatAmount(
                          data.persistedNote.profitDispositionResolution
                            .toRetainedEarnings,
                        )}
                      </TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell>{t("widget.toDividends")}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatAmount(
                          data.persistedNote.profitDispositionResolution
                            .toDividends,
                        )}
                      </TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell>{t("widget.toLossCoverage")}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatAmount(
                          data.persistedNote.profitDispositionResolution
                            .toLossCoverage,
                        )}
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
                {data.persistedNote.profitDispositionResolution.notes && (
                  <P className="text-sm text-muted-foreground whitespace-pre-wrap">
                    {data.persistedNote.profitDispositionResolution.notes}
                  </P>
                )}
              </Div>
            ) : (
              <P className="text-sm text-muted-foreground italic">
                {t("widget.noDispositionYet")}
              </P>
            )}
          </SectionGroup>

          {/* 7. Subsequent Events & Contingencies */}
          <SectionGroup title={t("widget.sectionContingencies")}>
            <Div className="flex flex-col gap-3">
              <Div>
                <Span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t("fields.subsequentEventsNote.label")}
                </Span>
                <P className="mt-1 text-sm whitespace-pre-wrap">
                  {data.persistedNote?.subsequentEventsNote?.trim() ||
                    t("widget.noSubsequentEvents")}
                </P>
              </Div>
              <Div>
                <Span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t("fields.contingentLiabilitiesNote.label")}
                </Span>
                <P className="mt-1 text-sm whitespace-pre-wrap">
                  {data.persistedNote?.contingentLiabilitiesNote?.trim() ||
                    t("widget.noContingentLiabilities")}
                </P>
              </Div>
            </Div>
          </SectionGroup>

          {/* Markdown Preview */}
          <SectionGroup title={t("widget.sectionMarkdownPreview")} collapsible>
            <Pre className="max-h-96 overflow-auto rounded-md bg-muted/40 p-3 text-xs font-mono whitespace-pre-wrap">
              {data.markdownExport}
            </Pre>
          </SectionGroup>
        </Div>
      ) : (
        <ReportReadState
          hasCompany={hasCompany}
          companyPrompt={t("widget.selectCompany")}
        />
      )}
    </WidgetShell>
  );
}

export function StatementNotesEditWidget({
  field: { children },
}: StatementNotesEditWidgetProps): JSX.Element {
  const t = useWidgetTranslation<typeof definition.POST>();
  const form = useWidgetForm<typeof definition.POST>();
  const saved = useWidgetValue<typeof definition.POST>();
  const navigation = useWidgetNavigation();
  const interactive = useWidgetIsInteractive();
  const responseOnly = useWidgetResponseOnly();
  const activeCompany = useToolCompanyId();
  const showForm = interactive && !responseOnly;

  useEffect(() => {
    if (showForm && activeCompany && !form.getValues("companyId")) {
      form.setValue("companyId", activeCompany);
    }
  }, [activeCompany, form, showForm]);

  const currentDisposition = form.watch("profitDispositionResolution");
  const [includeDisposition, setIncludeDisposition] = useState<boolean>(
    Boolean(currentDisposition),
  );

  const updateDispositionField = <K extends keyof ProfitDispositionResolution>(
    key: K,
    value: ProfitDispositionResolution[K],
  ): void => {
    const base: ProfitDispositionResolution = currentDisposition ?? {
      netResult: 0,
      toLegalReserve: 0,
      toRetainedEarnings: 0,
      toDividends: 0,
      toLossCoverage: 0,
    };
    form.setValue(
      "profitDispositionResolution",
      {
        ...base,
        [key]: value,
      },
      { shouldDirty: true },
    );
  };

  const handleToggleDisposition = (): void => {
    if (includeDisposition) {
      setIncludeDisposition(false);
      form.setValue("profitDispositionResolution", undefined, {
        shouldDirty: true,
      });
    } else {
      setIncludeDisposition(true);
      if (!currentDisposition) {
        form.setValue(
          "profitDispositionResolution",
          {
            netResult: 0,
            toLegalReserve: 0,
            toRetainedEarnings: 0,
            toDividends: 0,
            toLossCoverage: 0,
          },
          { shouldDirty: true },
        );
      }
    }
  };

  const dispositionCheck =
    includeDisposition && currentDisposition
      ? validateProfitDisposition(currentDisposition)
      : null;

  return (
    <WidgetShell layout="page">
      <WidgetHeader
        size="page"
        title={t("saveTitle")}
        subtitle={t("saveDescription")}
        backButton={
          interactive && navigation.canGoBack ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => navigation.pop()}
            >
              <ChevronLeft className="h-4 w-4" />
              {t("widget.back")}
            </Button>
          ) : undefined
        }
      />

      <Alert>
        <AlertTitle>{t("widget.disclaimerTitle")}</AlertTitle>
        <AlertDescription>{t("widget.disclaimerBody")}</AlertDescription>
      </Alert>

      <FormAlertWidget field={{}} />

      {saved && (
        <Alert>
          <AlertTitle>{t("success.savedTitle")}</AlertTitle>
          <AlertDescription>
            {t("widget.savedBanner", { revision: saved.revision })}
          </AlertDescription>
        </Alert>
      )}

      {showForm && (
        <Div className="flex max-w-3xl flex-col gap-4">
          {!activeCompany && (
            <EntityPickerFieldWidget
              fieldName="companyId"
              field={children.companyId}
            />
          )}
          <Div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <IntFieldWidget
              fieldName="fiscalYear"
              field={children.fiscalYear}
            />
            <SelectFieldWidget fieldName="status" field={children.status} />
          </Div>

          <TextareaFieldWidget
            fieldName="accountingPoliciesSummary"
            field={children.accountingPoliciesSummary}
          />
          <TextareaFieldWidget
            fieldName="goingConcernNote"
            field={children.goingConcernNote}
          />
          <TextareaFieldWidget
            fieldName="subsequentEventsNote"
            field={children.subsequentEventsNote}
          />
          <TextareaFieldWidget
            fieldName="contingentLiabilitiesNote"
            field={children.contingentLiabilitiesNote}
          />

          <SectionGroup title={t("fields.profitDispositionResolution.label")}>
            <Div className="flex flex-col gap-3">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="self-start"
                onClick={handleToggleDisposition}
              >
                {t("widget.includeDisposition")}
              </Button>

              {includeDisposition && (
                <Div className="flex flex-col gap-3">
                  <Div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Div className="flex flex-col gap-1">
                      <Label>{t("widget.competentBody")}</Label>
                      <Input
                        value={currentDisposition?.competentBody ?? ""}
                        onChange={(e) =>
                          updateDispositionField(
                            "competentBody",
                            e.target.value || undefined,
                          )
                        }
                      />
                    </Div>
                    <Div className="flex flex-col gap-1">
                      <Label>{t("widget.resolutionDate")}</Label>
                      <Input
                        placeholder="YYYY-MM-DD"
                        value={currentDisposition?.resolutionDate ?? ""}
                        onChange={(e) =>
                          updateDispositionField(
                            "resolutionDate",
                            e.target.value || undefined,
                          )
                        }
                      />
                    </Div>
                  </Div>

                  <Div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Div className="flex flex-col gap-1">
                      <Label>{t("widget.netResult")}</Label>
                      <Input
                        type="number"
                        step={0.01}
                        value={currentDisposition?.netResult ?? 0}
                        onChange={(e) =>
                          updateDispositionField(
                            "netResult",
                            e.target.value || 0,
                          )
                        }
                      />
                    </Div>
                    <Div className="flex flex-col gap-1">
                      <Label>{t("widget.toLegalReserve")}</Label>
                      <Input
                        type="number"
                        step={0.01}
                        value={currentDisposition?.toLegalReserve ?? 0}
                        onChange={(e) =>
                          updateDispositionField(
                            "toLegalReserve",
                            e.target.value || 0,
                          )
                        }
                      />
                    </Div>
                    <Div className="flex flex-col gap-1">
                      <Label>{t("widget.toRetainedEarnings")}</Label>
                      <Input
                        type="number"
                        step={0.01}
                        value={currentDisposition?.toRetainedEarnings ?? 0}
                        onChange={(e) =>
                          updateDispositionField(
                            "toRetainedEarnings",
                            e.target.value || 0,
                          )
                        }
                      />
                    </Div>
                    <Div className="flex flex-col gap-1">
                      <Label>{t("widget.toDividends")}</Label>
                      <Input
                        type="number"
                        step={0.01}
                        value={currentDisposition?.toDividends ?? 0}
                        onChange={(e) =>
                          updateDispositionField(
                            "toDividends",
                            e.target.value || 0,
                          )
                        }
                      />
                    </Div>
                    <Div className="flex flex-col gap-1">
                      <Label>{t("widget.toLossCoverage")}</Label>
                      <Input
                        type="number"
                        step={0.01}
                        value={currentDisposition?.toLossCoverage ?? 0}
                        onChange={(e) =>
                          updateDispositionField(
                            "toLossCoverage",
                            e.target.value || 0,
                          )
                        }
                      />
                    </Div>
                  </Div>

                  {dispositionCheck && (
                    <Div className="flex flex-wrap items-center gap-3 text-sm">
                      <StatusPill
                        status={
                          dispositionCheck.valid ? "balanced" : "unbalanced"
                        }
                        variant={dispositionCheck.valid ? "success" : "danger"}
                        label={
                          dispositionCheck.valid
                            ? t("widget.allocationBalanced")
                            : t("widget.allocationUnbalanced")
                        }
                      />
                      <Span className="tabular-nums text-muted-foreground">
                        {`${t("widget.allocatedTotal")}: ${dispositionCheck.allocatedTotal.toFixed(2)}`}
                      </Span>
                    </Div>
                  )}

                  <Div className="flex flex-col gap-1">
                    <Label>{t("widget.dispositionNotes")}</Label>
                    <Textarea
                      value={currentDisposition?.notes ?? ""}
                      onChange={(e) =>
                        updateDispositionField(
                          "notes",
                          e.target.value || undefined,
                        )
                      }
                    />
                  </Div>
                </Div>
              )}
            </Div>
          </SectionGroup>

          <SubmitButtonWidget<typeof definition.POST>
            field={{ text: "widget.saveDraft" }}
          />
        </Div>
      )}
    </WidgetShell>
  );
}
