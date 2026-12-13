"use client";

import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "next-vibe/ui/components/alert";
import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "next-vibe/ui/components/dropdown-menu";
import { ChevronLeft } from "next-vibe/ui/components/icons/ChevronLeft";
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
  useWidgetResponse,
  useWidgetResponseOnly,
  useWidgetTranslation,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { ReportControls } from "next-vibe/unified-ui/templates/report/controls";
import { TextFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/text-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { type JSX, useMemo } from "react";

import { DocumentTextExportButton } from "@/finance/document-text-export";
import { ReportRangeControl } from "@/finance/report-period-control";

import { formatAccountingDateInput } from "../../shared/calendar-date";
import {
  ReportCompanyPicker,
  ReportReadState,
} from "../balance-sheet/report-controls";
import { reportAmountClass } from "../report-amount-class";
import type definition from "./definition";
import type { EquityChangesResponseOutput } from "./definition";
import {
  buildEquityChangesCsv,
  type EquityColumn,
  type EquityMatrixRowKey,
} from "./model";

interface EquityChangesWidgetProps {
  field: (typeof definition.GET)["fields"];
}

function signedAmountClass(value: number, emphasize = false): string {
  if (Math.abs(value) < 0.005) {
    return "tabular-nums text-muted-foreground";
  }
  if (!emphasize) {
    return reportAmountClass(value);
  }
  return value > 0
    ? "tabular-nums text-success"
    : "tabular-nums text-destructive";
}

function SummaryMetricCard({
  label,
  amount,
  formatAmount,
  emphasize = false,
}: {
  label: string;
  amount: number;
  formatAmount: (value: number) => string;
  emphasize?: boolean;
}): JSX.Element {
  return (
    <Div className="rounded-md border bg-card px-3.5 py-2.5 flex flex-col gap-1">
      <Span className="text-xs text-muted-foreground">{label}</Span>
      <Span
        className={`text-base font-semibold ${signedAmountClass(amount, emphasize)}`}
      >
        {formatAmount(amount)}
      </Span>
    </Div>
  );
}

export function EquityChangesWidget({
  field: { children },
}: EquityChangesWidgetProps): JSX.Element {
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
  const hasCompany = Boolean(companyId || data?.reportCompanyId);
  const requestedCurrency = form.watch("currency")?.trim().toUpperCase();
  const from = formatAccountingDateInput(form.watch("from"));
  const to = formatAccountingDateInput(form.watch("to"));

  const ready =
    response?.success !== false &&
    (!showInputs ||
      ((!companyId || data?.reportCompanyId === companyId) &&
        (!from || from === formatAccountingDateInput(data?.fromResponse)) &&
        (!to || to === formatAccountingDateInput(data?.toResponse)) &&
        (!requestedCurrency || data?.reportCurrency === requestedCurrency)));

  const formatAmount = (value: number): string =>
    formatMoney(value, data?.reportCurrency, locale);

  const activeCompanyId = companyId || data?.reportCompanyId;

  const rowLabels: Record<EquityMatrixRowKey, string> = useMemo(
    () => ({
      openingBalance: t("widget.rowOpeningBalance"),
      netIncome: t("widget.rowNetIncome"),
      capitalContributions: t("widget.rowCapitalContributions"),
      dividendsDistributions: t("widget.rowDividendsDistributions"),
      priorPeriodAndReserves: t("widget.rowPriorPeriodAndReserves"),
      closingBalance: t("widget.rowClosingBalance"),
    }),
    [t],
  );

  const columnLabel = (col: EquityColumn): string => {
    switch (col) {
      case "shareCapital":
        return t("widget.colShareCapital");
      case "reserves":
        return t("widget.colReserves");
      case "retainedEarnings":
        return t("widget.colRetainedEarnings");
      case "currentPeriodResult":
        return t("widget.colCurrentResult");
      default: {
        const exhaustive: never = col;
        return exhaustive;
      }
    }
  };

  const handleAccountDrill = (accountId: string): (() => void) => {
    return (): void => {
      void (async (): Promise<void> => {
        const def =
          await import("@/chart-of-accounts/ledger/[accountId]/definition");
        const startDay = formatAccountingDateInput(data?.fromResponse) ?? from;
        const endDay = formatAccountingDateInput(data?.toResponse) ?? to;
        navigation.push(def.default.GET, {
          urlPathParams: { accountId },
          data:
            startDay && endDay
              ? {
                  dateFrom: new Date(`${startDay}T00:00:00.000Z`),
                  dateTo: new Date(`${endDay}T00:00:00.000Z`),
                }
              : undefined,
        });
      })();
    };
  };

  const handleOpenBalanceSheet = (): void => {
    void import("../balance-sheet/definition").then((mod) =>
      navigation.push(mod.default.GET, {
        data: { companyId: activeCompanyId },
      }),
    );
  };

  const handleOpenProfitLoss = (): void => {
    void (async (): Promise<void> => {
      const def = await import("../profit-loss/definition");
      const startDay = formatAccountingDateInput(data?.fromResponse) ?? from;
      const endDay = formatAccountingDateInput(data?.toResponse) ?? to;
      navigation.push(def.default.GET, {
        data: {
          companyId: activeCompanyId,
          currency: requestedCurrency || undefined,
          from: startDay ? new Date(`${startDay}T00:00:00.000Z`) : undefined,
          to: endDay ? new Date(`${endDay}T00:00:00.000Z`) : undefined,
        },
      });
    })();
  };

  const handleOpenCashFlow = (): void => {
    void (async (): Promise<void> => {
      const def = await import("../cash-flow/definition");
      const startDay = formatAccountingDateInput(data?.fromResponse) ?? from;
      const endDay = formatAccountingDateInput(data?.toResponse) ?? to;
      navigation.push(def.default.GET, {
        data: {
          companyId: activeCompanyId,
          currency: requestedCurrency || undefined,
          from: startDay ? new Date(`${startDay}T00:00:00.000Z`) : undefined,
          to: endDay ? new Date(`${endDay}T00:00:00.000Z`) : undefined,
        },
      });
    })();
  };

  const handleOpenStatementNotes = (): void => {
    void (async (): Promise<void> => {
      const def = await import("../../statements/notes/definition");
      const endDay = formatAccountingDateInput(data?.toResponse) ?? to;
      const parsedYear = endDay ? Number(endDay.slice(0, 4)) : undefined;
      navigation.push(def.default.GET, {
        data: {
          companyId: activeCompanyId,
          fiscalYear:
            parsedYear && Number.isInteger(parsedYear) ? parsedYear : undefined,
          currency: requestedCurrency || undefined,
        },
      });
    })();
  };

  const handleOpenPostingReview = (): void => {
    void import("../posting-review/definition").then((mod) =>
      navigation.push(mod.default.GET, {
        data: { companyId: activeCompanyId },
      }),
    );
  };

  const csvExport = useMemo(() => {
    if (!ready || !data || data.closingEquity === undefined) {
      return null;
    }
    const reportData: EquityChangesResponseOutput = data;
    const fromDay =
      formatAccountingDateInput(reportData.fromResponse) ?? "start";
    const toDay = formatAccountingDateInput(reportData.toResponse) ?? "end";
    return buildEquityChangesCsv({
      companyName: reportData.reportCompanyName,
      fromDate: fromDay,
      toDate: toDay,
      currency: reportData.reportCurrency,
      headers: {
        company: t("companyId.label"),
        from: t("from.label"),
        to: t("to.label"),
        currency: t("currency.label"),
        row: t("widget.colMovement"),
        shareCapital: t("response.shareCapital"),
        reserves: t("response.reserves"),
        retainedEarnings: t("response.retainedEarnings"),
        currentPeriodResult: t("response.currentPeriodResult"),
        total: t("response.total"),
      },
      rowLabels,
      report: reportData,
    });
  }, [data, ready, rowLabels, t]);

  const reportActions = interactive ? (
    <Div className="flex flex-wrap items-center gap-2">
      {csvExport && (
        <DocumentTextExportButton
          variant="outline"
          filename={csvExport.filename}
          content={csvExport.content}
          mimeType="text/csv;charset=utf-8"
          downloadLabel={t("widget.downloadCsv")}
          copyLabel={t("widget.copyCsv")}
          copiedLabel={t("widget.copiedCsv")}
          copyErrorLabel={t("widget.copyFailed")}
        />
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="sm">
            {t("widget.switchReport")}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={handleOpenBalanceSheet}>
            {t("widget.navBalanceSheet")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={handleOpenProfitLoss}>
            {t("widget.navProfitLoss")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={handleOpenCashFlow}>
            {t("widget.navCashFlow")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={handleOpenStatementNotes}>
            {t("widget.navStatementNotes")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={handleOpenPostingReview}>
            {t("widget.navPostingReview")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </Div>
  ) : undefined;

  const isReconciled =
    data !== undefined &&
    data.reconciles &&
    Math.abs((data.computedClosingEquity ?? 0) - (data.closingEquity ?? 0)) <
      0.005;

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
        actions={reportActions}
      />

      {showInputs && (
        <ReportControls collapsible={false}>
          <ReportCompanyPicker
            selectedId={companyId}
            reportId={data?.reportCompanyId}
            reportName={data?.reportCompanyName}
            onChange={(id) =>
              form.setValue("companyId", id, { shouldDirty: true })
            }
          />
          <Div className="w-40">
            <TextFieldWidget
              fieldName="currency"
              field={{
                ...children.currency,
                description: undefined,
                placeholder: "currency.placeholder",
              }}
            />
          </Div>
          <ReportRangeControl
            fromLabel={t("from.label")}
            toLabel={t("to.label")}
            from={from ?? formatAccountingDateInput(data?.fromResponse)}
            to={to ?? formatAccountingDateInput(data?.toResponse)}
            defaultPreset="yearToDate"
            onChange={({ from: start, to: end }) => {
              form.setValue("from", start, { shouldDirty: true });
              form.setValue("to", end, { shouldDirty: true });
            }}
          />
        </ReportControls>
      )}

      {hasCompany && response?.success !== false && (
        <FormAlertWidget field={{}} />
      )}

      {ready && data && data.closingEquity !== undefined ? (
        <Div className="flex flex-col gap-4">
          <Div className="flex flex-wrap items-center justify-between gap-2">
            <Div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              {data.reportCompanyName && (
                <Span className="font-medium text-foreground">
                  {data.reportCompanyName}
                </Span>
              )}
              {data.fromResponse && data.toResponse && (
                <Span>
                  {t("widget.periodRange", {
                    from: formatDocDate(data.fromResponse, locale),
                    to: formatDocDate(data.toResponse, locale),
                  })}
                </Span>
              )}
              {data.reportCurrency && (
                <Span className="font-mono text-xs">{data.reportCurrency}</Span>
              )}
            </Div>
            <Div className="flex flex-wrap items-center gap-2">
              <StatusPill
                status={isReconciled ? "reconciled" : "discrepancy"}
                variant={isReconciled ? "success" : "danger"}
                label={
                  isReconciled
                    ? t("widget.reconciled")
                    : t("widget.discrepancy", {
                        amount: formatAmount(data.difference ?? 0),
                      })
                }
              />
              {!isReconciled && showInputs && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleOpenPostingReview}
                >
                  {t("widget.navPostingReview")}
                </Button>
              )}
            </Div>
          </Div>

          {!isReconciled && (
            <Alert variant="destructive">
              <AlertTitle>
                {t("widget.discrepancy", {
                  amount: formatAmount(data.difference ?? 0),
                })}
              </AlertTitle>
              <AlertDescription>
                {t("widget.discrepancyDetail", {
                  amount: formatAmount(data.difference ?? 0),
                })}
              </AlertDescription>
            </Alert>
          )}

          {/* Summary Strip */}
          <Div className="grid grid-cols-2 gap-3 @2xl:grid-cols-5">
            <SummaryMetricCard
              label={t("response.openingEquity")}
              amount={data.openingEquity}
              formatAmount={formatAmount}
            />
            <SummaryMetricCard
              label={t("response.netIncome")}
              amount={data.netIncome}
              formatAmount={formatAmount}
              emphasize
            />
            <SummaryMetricCard
              label={t("response.capitalMovements")}
              amount={data.capitalMovements}
              formatAmount={formatAmount}
              emphasize
            />
            <SummaryMetricCard
              label={t("response.dividendsDistributions")}
              amount={data.dividendsDistributions}
              formatAmount={formatAmount}
              emphasize
            />
            <SummaryMetricCard
              label={t("response.closingEquity")}
              amount={data.closingEquity}
              formatAmount={formatAmount}
            />
          </Div>

          {/* Columnar Equity Roll-Forward Matrix */}
          <Div className="rounded-md border overflow-hidden">
            <Div className="px-4 py-2.5 bg-muted/50 border-b">
              <Span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("widget.matrixSection")}
              </Span>
            </Div>
            <Div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("widget.colMovement")}</TableHead>
                    <TableHead className="text-right">
                      {t("widget.colShareCapital")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t("widget.colReserves")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t("widget.colRetainedEarnings")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t("widget.colCurrentResult")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t("widget.colTotal")}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.matrix.map((row) => {
                    const isTotalRow =
                      row.rowKey === "openingBalance" ||
                      row.rowKey === "closingBalance";
                    const rowClass =
                      row.rowKey === "closingBalance"
                        ? "bg-primary/10 font-semibold"
                        : row.rowKey === "openingBalance"
                          ? "bg-muted/20 font-medium"
                          : "";
                    return (
                      <TableRow key={row.rowKey} className={rowClass}>
                        <TableCell>
                          {row.rowKey === "netIncome" && interactive ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={handleOpenProfitLoss}
                              className="h-auto p-0 font-normal hover:underline cursor-pointer"
                            >
                              {rowLabels[row.rowKey]}
                            </Button>
                          ) : (
                            rowLabels[row.rowKey]
                          )}
                        </TableCell>
                        <TableCell
                          className={`text-right ${reportAmountClass(row.shareCapital)}`}
                        >
                          {formatAmount(row.shareCapital)}
                        </TableCell>
                        <TableCell
                          className={`text-right ${reportAmountClass(row.reserves)}`}
                        >
                          {formatAmount(row.reserves)}
                        </TableCell>
                        <TableCell
                          className={`text-right ${reportAmountClass(row.retainedEarnings)}`}
                        >
                          {formatAmount(row.retainedEarnings)}
                        </TableCell>
                        <TableCell
                          className={`text-right ${reportAmountClass(row.currentPeriodResult)}`}
                        >
                          {formatAmount(row.currentPeriodResult)}
                        </TableCell>
                        <TableCell
                          className={`text-right ${isTotalRow ? "font-semibold" : ""} ${reportAmountClass(row.total)}`}
                        >
                          {formatAmount(row.total)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </Div>
          </Div>

          {/* Posted Equity Accounts Breakdown (Clickable Ledger Drill-Down) */}
          <Div className="rounded-md border overflow-hidden">
            <Div className="px-4 py-2.5 bg-muted/50 border-b flex flex-col gap-0.5">
              <Span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("widget.accountsSection")}
              </Span>
              <Span className="text-xs text-muted-foreground">
                {t("widget.drillHint")}
              </Span>
            </Div>
            <Div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("widget.colAccount")}</TableHead>
                    <TableHead className="hidden @md:table-cell">
                      {t("widget.colComponent")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t("widget.colOpening")}
                    </TableHead>
                    <TableHead className="hidden text-right @lg:table-cell">
                      {t("widget.colAdditions")}
                    </TableHead>
                    <TableHead className="hidden text-right @lg:table-cell">
                      {t("widget.colReductions")}
                    </TableHead>
                    <TableHead className="hidden text-right @lg:table-cell">
                      {t("widget.colTransfers")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t("widget.colClosing")}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.accounts.length > 0 ? (
                    data.accounts.map((acct) => (
                      <TableRow
                        key={acct.accountId}
                        className="hover:bg-muted/20"
                      >
                        <TableCell className="py-1.5">
                          <Div className="flex items-center gap-2 min-w-0">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={handleAccountDrill(acct.accountId)}
                              className="h-auto w-16 shrink-0 justify-start p-0 text-left font-mono text-xs text-muted-foreground hover:underline cursor-pointer"
                            >
                              {acct.code}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={handleAccountDrill(acct.accountId)}
                              className="h-auto min-w-0 flex-1 justify-start truncate p-0 text-left font-normal hover:underline cursor-pointer"
                              title={acct.name}
                            >
                              {acct.name}
                            </Button>
                          </Div>
                        </TableCell>
                        <TableCell className="hidden py-1.5 text-xs text-muted-foreground @md:table-cell">
                          {columnLabel(acct.column)}
                        </TableCell>
                        <TableCell
                          className={`py-1.5 text-right ${reportAmountClass(acct.openingBalance)}`}
                        >
                          {formatAmount(acct.openingBalance)}
                        </TableCell>
                        <TableCell
                          className={`hidden py-1.5 text-right @lg:table-cell ${reportAmountClass(acct.additions)}`}
                        >
                          {formatAmount(acct.additions)}
                        </TableCell>
                        <TableCell
                          className={`hidden py-1.5 text-right @lg:table-cell ${reportAmountClass(acct.reductions)}`}
                        >
                          {formatAmount(acct.reductions)}
                        </TableCell>
                        <TableCell
                          className={`hidden py-1.5 text-right @lg:table-cell ${reportAmountClass(acct.transfers)}`}
                        >
                          {formatAmount(acct.transfers)}
                        </TableCell>
                        <TableCell
                          className={`py-1.5 text-right font-medium ${reportAmountClass(acct.closingBalance)}`}
                        >
                          {formatAmount(acct.closingBalance)}
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell
                        colSpan={7}
                        className="py-3 text-sm text-muted-foreground italic"
                      >
                        {t("widget.noAccounts")}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </Div>
          </Div>

          <Alert>
            <AlertTitle>{t("widget.noticeTitle")}</AlertTitle>
            <AlertDescription>{t("widget.noticeBody")}</AlertDescription>
          </Alert>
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
