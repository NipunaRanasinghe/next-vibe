"use client";

import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "next-vibe/ui/components/alert";
import { Button } from "next-vibe/ui/components/button";
import { DatePicker } from "next-vibe/ui/components/date-picker";
import { Div } from "next-vibe/ui/components/div";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "next-vibe/ui/components/dropdown-menu";
import { ChevronLeft } from "next-vibe/ui/components/icons/ChevronLeft";
import { Label } from "next-vibe/ui/components/label";
import { MetricCard } from "next-vibe/ui/components/metric-card";
import { Span } from "next-vibe/ui/components/span";
import {
  StatusPill,
  type StatusPillVariant,
} from "next-vibe/ui/components/status-pill";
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
import {
  pickerDateFromUtcDay,
  utcDayFromPickerDate,
} from "next-vibe/unified-ui/widgets/form-fields/date-field/calendar-date";
import { TextFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/text-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { type JSX, useId, useMemo } from "react";

import { DocumentTextExportButton } from "@/finance/document-text-export";
import { ReportRangeControl } from "@/finance/report-period-control";

import { formatAccountingDateInput } from "../../shared/calendar-date";
import {
  ReportCompanyPicker,
  ReportReadState,
} from "../balance-sheet/report-controls";
import { reportAmountClass } from "../report-amount-class";
import type definition from "./definition";
import type { FinancialAnalysisResponseOutput } from "./definition";
import {
  buildFinancialAnalysisCsv,
  type DuPontPrimaryDriver,
  type RiskMissingInput,
  type RiskScoreModelResult,
  type RiskScoreZone,
  type VerticalBsGroup,
  type VerticalLine,
  type VerticalPnlGroup,
} from "./model";

interface FinancialAnalysisWidgetProps {
  field: (typeof definition.GET)["fields"];
}

type MetricDisplayKind = "ratio" | "percent" | "currency" | "days";

interface MetricRowSpec {
  id: string;
  label: string;
  formula: string;
  kind: MetricDisplayKind;
  current: number | null;
  prior: number | null;
  delta: number | null;
  alert?: boolean;
}

function formatNumberLocale(value: number, locale: string, digits = 2): string {
  return new Intl.NumberFormat(locale.replace(/-GLOBAL$/u, ""), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

function formatMetricValue(
  value: number | null,
  kind: MetricDisplayKind,
  locale: string,
  formatAmount: (amount: number) => string,
  naLabel: string,
  formatRatio: (formatted: string) => string,
  formatDays: (formatted: string) => string,
): string {
  if (value === null || !Number.isFinite(value)) {
    return naLabel;
  }
  switch (kind) {
    case "currency":
      return formatAmount(value);
    case "percent":
      return `${formatNumberLocale(value * 100, locale, 1)}%`;
    case "ratio":
      return formatRatio(formatNumberLocale(value, locale, 2));
    case "days":
      return formatDays(formatNumberLocale(value, locale, 1));
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

function formatDeltaValue(
  delta: number | null,
  kind: MetricDisplayKind,
  locale: string,
  formatAmount: (amount: number) => string,
  naLabel: string,
  formatDays: (formatted: string) => string,
): string {
  if (delta === null || !Number.isFinite(delta)) {
    return naLabel;
  }
  const sign = delta > 0 ? "+" : "";
  switch (kind) {
    case "currency":
      return `${delta > 0 ? "+" : ""}${formatAmount(delta)}`;
    case "percent":
      return `${sign}${formatNumberLocale(delta * 100, locale, 1)} pp`;
    case "ratio":
      return `${sign}${formatNumberLocale(delta, locale, 2)}x`;
    case "days":
      return `${sign}${formatDays(formatNumberLocale(delta, locale, 1))}`;
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

function deltaToneClass(delta: number | null): string {
  if (delta === null || Math.abs(delta) < 1e-6) {
    return "tabular-nums text-muted-foreground";
  }
  return delta > 0
    ? "tabular-nums text-success"
    : "tabular-nums text-destructive";
}

function metricDeltaTone(
  delta: number | null,
): "positive" | "negative" | "neutral" {
  if (delta === null || Math.abs(delta) < 1e-6) {
    return "neutral";
  }
  return delta > 0 ? "positive" : "negative";
}

function zoneToVariant(zone: RiskScoreZone): StatusPillVariant {
  switch (zone) {
    case "safe":
      return "success";
    case "grey":
      return "warning";
    case "distress":
      return "danger";
    case "unavailable":
      return "muted";
    default: {
      const exhaustive: never = zone;
      return exhaustive;
    }
  }
}

function MetricGroupTable({
  title,
  rows,
  colLabels,
  locale,
  formatAmount,
  naLabel,
  formatRatio,
  formatDays,
}: {
  title: string;
  rows: readonly MetricRowSpec[];
  colLabels: {
    metric: string;
    formula: string;
    current: string;
    prior: string;
    delta: string;
  };
  locale: string;
  formatAmount: (amount: number) => string;
  naLabel: string;
  formatRatio: (formatted: string) => string;
  formatDays: (formatted: string) => string;
}): JSX.Element {
  return (
    <Div className="rounded-md border overflow-hidden">
      <Div className="px-4 py-2.5 bg-muted/50 border-b">
        <Span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {title}
        </Span>
      </Div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{colLabels.metric}</TableHead>
            <TableHead className="hidden @lg:table-cell">
              {colLabels.formula}
            </TableHead>
            <TableHead className="text-right">{colLabels.current}</TableHead>
            <TableHead className="hidden text-right @md:table-cell">
              {colLabels.prior}
            </TableHead>
            <TableHead className="text-right">{colLabels.delta}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow
              key={row.id}
              className={
                row.alert
                  ? "bg-destructive/5 hover:bg-destructive/10"
                  : "hover:bg-muted/20"
              }
            >
              <TableCell className="py-2 font-medium">
                <Span className={row.alert ? "text-destructive" : undefined}>
                  {row.label}
                </Span>
              </TableCell>
              <TableCell className="hidden py-2 text-xs text-muted-foreground @lg:table-cell">
                {row.formula}
              </TableCell>
              <TableCell
                className={`py-2 text-right font-semibold tabular-nums ${
                  row.alert ? "text-destructive" : ""
                }`}
              >
                {formatMetricValue(
                  row.current,
                  row.kind,
                  locale,
                  formatAmount,
                  naLabel,
                  formatRatio,
                  formatDays,
                )}
              </TableCell>
              <TableCell className="hidden py-2 text-right text-xs text-muted-foreground tabular-nums @md:table-cell">
                {formatMetricValue(
                  row.prior,
                  row.kind,
                  locale,
                  formatAmount,
                  naLabel,
                  formatRatio,
                  formatDays,
                )}
              </TableCell>
              <TableCell
                className={`py-2 text-right text-xs ${deltaToneClass(row.delta)}`}
              >
                {formatDeltaValue(
                  row.delta,
                  row.kind,
                  locale,
                  formatAmount,
                  naLabel,
                  formatDays,
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Div>
  );
}

function VerticalAccountRow({
  item,
  groupLabel,
  locale,
  formatAmount,
  naLabel,
  onDrill,
}: {
  item: VerticalLine;
  groupLabel: string;
  locale: string;
  formatAmount: (value: number) => string;
  naLabel: string;
  onDrill: (accountId: string) => () => void;
}): JSX.Element {
  return (
    <TableRow className="hover:bg-muted/20">
      <TableCell className="py-1.5">
        <Div className="flex items-center gap-2 min-w-0">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onDrill(item.accountId)}
            className="h-auto w-16 shrink-0 justify-start p-0 text-left font-mono text-xs text-muted-foreground hover:underline cursor-pointer"
          >
            {item.code}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onDrill(item.accountId)}
            className="h-auto min-w-0 flex-1 justify-start truncate p-0 text-left font-normal hover:underline cursor-pointer"
            title={item.name}
          >
            {item.name}
          </Button>
        </Div>
      </TableCell>
      <TableCell className="hidden py-1.5 text-xs text-muted-foreground @md:table-cell">
        {groupLabel}
      </TableCell>
      <TableCell
        className={`py-1.5 text-right text-xs ${reportAmountClass(item.amount)}`}
      >
        {formatAmount(item.amount)}
      </TableCell>
      <TableCell className="py-1.5 text-right font-medium tabular-nums">
        {item.percentOfBase === null
          ? naLabel
          : `${formatNumberLocale(item.percentOfBase, locale, 1)}%`}
      </TableCell>
      <TableCell
        className={`hidden py-1.5 text-right text-xs @lg:table-cell ${reportAmountClass(item.priorAmount)}`}
      >
        {formatAmount(item.priorAmount)}
      </TableCell>
      <TableCell className="hidden py-1.5 text-right text-xs text-muted-foreground tabular-nums @lg:table-cell">
        {item.priorPercentOfBase === null
          ? naLabel
          : `${formatNumberLocale(item.priorPercentOfBase, locale, 1)}%`}
      </TableCell>
    </TableRow>
  );
}

function RiskScoreCard({
  title,
  formula,
  thresholds,
  result,
  zoneLabel,
  draftBadgeLabel,
  priorLabel,
  naLabel,
  missingText,
  locale,
}: {
  title: string;
  formula: string;
  thresholds: string;
  result: RiskScoreModelResult;
  zoneLabel: string;
  draftBadgeLabel: string;
  priorLabel: string;
  naLabel: string;
  missingText: string | null;
  locale: string;
}): JSX.Element {
  return (
    <Div className="rounded-md border bg-card p-4 flex flex-col gap-3">
      <Div className="flex flex-wrap items-start justify-between gap-2">
        <Div className="flex flex-col gap-0.5">
          <Span className="text-sm font-semibold text-foreground">{title}</Span>
          <Span className="font-mono text-xs text-muted-foreground">
            {formula}
          </Span>
        </Div>
        <StatusPill status="draft" variant="warning" label={draftBadgeLabel} />
      </Div>

      <Div className="flex items-baseline justify-between gap-2">
        <Span className="text-2xl font-bold tabular-nums text-foreground">
          {result.score === null
            ? naLabel
            : formatNumberLocale(result.score, locale, 2)}
        </Span>
        <StatusPill
          status={result.zone}
          variant={zoneToVariant(result.zone)}
          label={zoneLabel}
        />
      </Div>

      <Div className="flex items-center justify-between text-xs text-muted-foreground">
        <Span>
          {priorLabel}:{" "}
          {result.priorScore === null
            ? naLabel
            : formatNumberLocale(result.priorScore, locale, 2)}
        </Span>
        {result.delta !== null && (
          <Span className={deltaToneClass(result.delta)}>
            {result.delta > 0 ? "+" : ""}
            {formatNumberLocale(result.delta, locale, 2)}
          </Span>
        )}
      </Div>

      <Span className="text-xs text-muted-foreground">{thresholds}</Span>

      {missingText && (
        <Span className="text-xs text-destructive">{missingText}</Span>
      )}

      {result.components.length > 0 && (
        <Div className="border-t pt-2 flex flex-col gap-1">
          {result.components.map((component) => (
            <Div
              key={component.key}
              className="flex items-center justify-between text-xs text-muted-foreground"
            >
              <Span className="font-mono">
                {`${component.weight} × ${component.key}`}
              </Span>
              <Span className="tabular-nums">
                {component.value === null || component.contribution === null
                  ? naLabel
                  : `${formatNumberLocale(component.value, locale, 2)} → ${formatNumberLocale(component.contribution, locale, 2)}`}
              </Span>
            </Div>
          ))}
        </Div>
      )}
    </Div>
  );
}

export function FinancialAnalysisWidget({
  field: { children },
}: FinancialAnalysisWidgetProps): JSX.Element {
  const data = useWidgetValue<typeof definition.GET>();
  const t = useWidgetTranslation<typeof definition.GET>();
  const navigation = useWidgetNavigation();
  const form = useWidgetForm<typeof definition.GET>();
  const locale = useWidgetLocale();
  const response = useWidgetResponse();
  const interactive = useWidgetIsInteractive();
  const responseOnly = useWidgetResponseOnly();
  const showInputs = interactive && !responseOnly;

  const compareFromId = useId();
  const compareToId = useId();

  const companyId = form.watch("companyId");
  const hasCompany = Boolean(companyId || data?.reportCompanyId);
  const requestedCurrency = form.watch("currency")?.trim().toUpperCase();
  const from = formatAccountingDateInput(form.watch("from"));
  const to = formatAccountingDateInput(form.watch("to"));
  const compareFrom = formatAccountingDateInput(form.watch("compareFrom"));
  const compareTo = formatAccountingDateInput(form.watch("compareTo"));

  const ready =
    response?.success !== false &&
    (!showInputs ||
      ((!companyId || data?.reportCompanyId === companyId) &&
        (!from || from === formatAccountingDateInput(data?.fromResponse)) &&
        (!to || to === formatAccountingDateInput(data?.toResponse)) &&
        (!compareFrom ||
          compareFrom ===
            formatAccountingDateInput(data?.compareFromResponse)) &&
        (!compareTo ||
          compareTo === formatAccountingDateInput(data?.compareToResponse)) &&
        (!requestedCurrency || data?.reportCurrency === requestedCurrency)));

  const formatAmount = (value: number): string =>
    formatMoney(value, data?.reportCurrency, locale);

  const naLabel = t("widget.notAvailable");
  const formatRatio = (formatted: string): string =>
    t("widget.ratioUnit", { value: formatted });
  const formatDays = (formatted: string): string =>
    t("widget.daysUnit", { days: formatted });

  const activeCompanyId = companyId || data?.reportCompanyId;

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

  const handleOpenBalanceSheet = (): void => {
    void import("../balance-sheet/definition").then((mod) =>
      navigation.push(mod.default.GET, {
        data: { companyId: activeCompanyId },
      }),
    );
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

  const handleOpenTrialBalance = (): void => {
    void import("../trial-balance/definition").then((mod) =>
      navigation.push(mod.default.GET, {
        data: { companyId: activeCompanyId },
      }),
    );
  };

  const handleOpenPostingReview = (): void => {
    void import("../posting-review/definition").then((mod) =>
      navigation.push(mod.default.GET, {
        data: { companyId: activeCompanyId },
      }),
    );
  };

  const csvExport = useMemo(() => {
    if (!ready || !data || !data.liquidity) {
      return null;
    }
    const reportData: FinancialAnalysisResponseOutput = data;
    const fromDay =
      formatAccountingDateInput(reportData.fromResponse) ?? "start";
    const toDay = formatAccountingDateInput(reportData.toResponse) ?? "end";
    const compareFromDay =
      formatAccountingDateInput(reportData.compareFromResponse) ??
      "prior-start";
    const compareToDay =
      formatAccountingDateInput(reportData.compareToResponse) ?? "prior-end";

    return buildFinancialAnalysisCsv({
      companyName: reportData.reportCompanyName,
      fromDate: fromDay,
      toDate: toDay,
      compareFromDate: compareFromDay,
      compareToDate: compareToDay,
      currency: reportData.reportCurrency,
      headers: {
        company: t("companyId.label"),
        from: t("from.label"),
        to: t("to.label"),
        compareFrom: t("compareFrom.label"),
        compareTo: t("compareTo.label"),
        currency: t("currency.label"),
        section: t("widget.sectionCol"),
        metric: t("widget.colMetric"),
        unit: t("widget.csvUnitCol"),
        current: t("widget.colCurrent"),
        prior: t("widget.colPrior"),
        delta: t("widget.colDelta"),
      },
      units: {
        ratio: t("widget.csvUnitRatio"),
        percent: t("widget.csvUnitPercent"),
        currency: t("widget.csvUnitCurrency"),
        days: t("widget.csvUnitDays"),
        score: t("widget.csvUnitScore"),
      },
      sections: {
        liquidity: t("widget.sectionLiquidity"),
        profitability: t("widget.sectionProfitability"),
        debt: t("widget.sectionDebt"),
        efficiency: t("widget.sectionEfficiency"),
        dupont: t("widget.sectionDupont"),
        verticalPnl: t("widget.sectionVerticalPnl"),
        verticalBs: t("widget.sectionVerticalBs"),
        riskScores: t("widget.sectionRiskScores"),
      },
      metrics: {
        cashRatio: t("response.cashRatio"),
        quickRatio: t("response.quickRatio"),
        currentRatio: t("response.currentRatio"),
        netWorkingCapital: t("response.netWorkingCapital"),
        operatingWorkingCapital: t("response.operatingWorkingCapital"),
        grossMargin: t("response.grossMargin"),
        operatingMargin: t("response.operatingMargin"),
        ebit: t("response.ebit"),
        ebitda: t("response.ebitda"),
        ebitdaMargin: t("response.ebitdaMargin"),
        netMargin: t("response.netMargin"),
        roa: t("response.roa"),
        roe: t("response.roe"),
        roce: t("response.roce"),
        debtRatio: t("response.debtRatio"),
        equityRatio: t("response.equityRatio"),
        debtToEquity: t("response.debtToEquity"),
        netDebt: t("response.netDebt"),
        debtToEbitda: t("response.debtToEbitda"),
        interestCoverage: t("response.interestCoverage"),
        assetTurnover: t("response.assetTurnover"),
        inventoryTurnover: t("response.inventoryTurnover"),
        receivablesTurnover: t("response.receivablesTurnover"),
        payablesTurnover: t("response.payablesTurnover"),
        dso: t("response.dso"),
        dio: t("response.dio"),
        dpo: t("response.dpo"),
        cashConversionCycle: t("response.cashConversionCycle"),
        netProfitMargin: t("response.netProfitMargin"),
        equityMultiplier: t("response.equityMultiplier"),
        reconstructedRoe: t("response.reconstructedRoe"),
        altmanZPrime: t("response.altmanZPrime"),
        in05: t("response.in05"),
        taffler: t("response.taffler"),
      },
      report: reportData,
    });
  }, [data, ready, t]);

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
          <DropdownMenuItem onSelect={handleOpenProfitLoss}>
            {t("widget.navProfitLoss")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={handleOpenBalanceSheet}>
            {t("widget.navBalanceSheet")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={handleOpenCashFlow}>
            {t("widget.navCashFlow")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={handleOpenTrialBalance}>
            {t("widget.navTrialBalance")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={handleOpenPostingReview}>
            {t("widget.navPostingReview")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </Div>
  ) : undefined;

  const metricColLabels = {
    metric: t("widget.colMetric"),
    formula: t("widget.colFormula"),
    current: t("widget.colCurrent"),
    prior: t("widget.colPrior"),
    delta: t("widget.colDelta"),
  };

  const driverLabel = (driver: DuPontPrimaryDriver): string => {
    switch (driver) {
      case "margin":
        return t("widget.driverMargin");
      case "efficiency":
        return t("widget.driverEfficiency");
      case "leverage":
        return t("widget.driverLeverage");
      case "none":
        return t("widget.driverNone");
      default: {
        const exhaustive: never = driver;
        return exhaustive;
      }
    }
  };

  const verticalGroupLabel = (
    group: VerticalPnlGroup | VerticalBsGroup,
  ): string => {
    switch (group) {
      case "revenue":
        return t("widget.groupRevenue");
      case "cogs":
        return t("widget.groupCogs");
      case "operatingExpenses":
        return t("widget.groupOperatingExpenses");
      case "financialExpense":
        return t("widget.groupFinancialExpense");
      case "taxExpense":
        return t("widget.groupTaxExpense");
      case "currentAssets":
        return t("widget.groupCurrentAssets");
      case "nonCurrentAssets":
        return t("widget.groupNonCurrentAssets");
      case "shortTermLiabilities":
        return t("widget.groupShortTermLiabilities");
      case "longTermLiabilities":
        return t("widget.groupLongTermLiabilities");
      case "equity":
        return t("widget.groupEquity");
      default: {
        const exhaustive: never = group;
        return exhaustive;
      }
    }
  };

  const formatMissingInputs = (
    inputs: readonly RiskMissingInput[],
  ): string | null => {
    if (inputs.length === 0) {
      return null;
    }
    const labelMap: Record<RiskMissingInput, string> = {
      totalAssets: t("widget.inputTotalAssets"),
      totalLiabilities: t("widget.inputTotalLiabilities"),
      shortTermLiabilities: t("widget.inputShortTermLiabilities"),
      interestExpense: t("widget.inputInterestExpense"),
    };
    const labels = inputs.map((item) => labelMap[item]);
    return t("widget.riskMissingInputs", { inputs: labels.join(", ") });
  };

  const riskZoneLabel = (
    zone: RiskScoreZone,
    safeKind: "safe" | "healthy" | "lowRisk",
  ): string => {
    switch (zone) {
      case "safe":
        if (safeKind === "healthy") {
          return t("widget.riskZoneHealthy");
        }
        if (safeKind === "lowRisk") {
          return t("widget.riskZoneLowRisk");
        }
        return t("widget.riskZoneSafe");
      case "grey":
        return t("widget.riskZoneGrey");
      case "distress":
        return t("widget.riskZoneDistress");
      case "unavailable":
        return t("widget.riskZoneUnavailable");
      default: {
        const exhaustive: never = zone;
        return exhaustive;
      }
    }
  };

  const liquidityRows: MetricRowSpec[] = data?.liquidity
    ? [
        {
          id: "cashRatio",
          label: t("response.cashRatio"),
          formula: t("widget.formulaCashRatio"),
          kind: "ratio",
          ...data.liquidity.cashRatio,
        },
        {
          id: "quickRatio",
          label: t("response.quickRatio"),
          formula: t("widget.formulaQuickRatio"),
          kind: "ratio",
          ...data.liquidity.quickRatio,
          alert: data.liquidity.quickRatioAlert,
        },
        {
          id: "currentRatio",
          label: t("response.currentRatio"),
          formula: t("widget.formulaCurrentRatio"),
          kind: "ratio",
          ...data.liquidity.currentRatio,
        },
        {
          id: "netWorkingCapital",
          label: t("response.netWorkingCapital"),
          formula: t("widget.formulaNetWorkingCapital"),
          kind: "currency",
          ...data.liquidity.netWorkingCapital,
        },
        {
          id: "operatingWorkingCapital",
          label: t("response.operatingWorkingCapital"),
          formula: t("widget.formulaOperatingWorkingCapital"),
          kind: "currency",
          ...data.liquidity.operatingWorkingCapital,
        },
      ]
    : [];

  const profitabilityRows: MetricRowSpec[] = data?.profitability
    ? [
        {
          id: "grossMargin",
          label: t("response.grossMargin"),
          formula: t("widget.formulaGrossMargin"),
          kind: "percent",
          ...data.profitability.grossMargin,
        },
        {
          id: "operatingMargin",
          label: t("response.operatingMargin"),
          formula: t("widget.formulaOperatingMargin"),
          kind: "percent",
          ...data.profitability.operatingMargin,
        },
        {
          id: "ebit",
          label: t("response.ebit"),
          formula: t("widget.formulaEbit"),
          kind: "currency",
          ...data.profitability.ebit,
        },
        {
          id: "ebitda",
          label: t("response.ebitda"),
          formula: t("widget.formulaEbitda"),
          kind: "currency",
          ...data.profitability.ebitda,
        },
        {
          id: "ebitdaMargin",
          label: t("response.ebitdaMargin"),
          formula: t("widget.formulaEbitdaMargin"),
          kind: "percent",
          ...data.profitability.ebitdaMargin,
        },
        {
          id: "netMargin",
          label: t("response.netMargin"),
          formula: t("widget.formulaNetMargin"),
          kind: "percent",
          ...data.profitability.netMargin,
        },
        {
          id: "roa",
          label: t("response.roa"),
          formula: t("widget.formulaRoa"),
          kind: "percent",
          ...data.profitability.roa,
        },
        {
          id: "roe",
          label: t("response.roe"),
          formula: t("widget.formulaRoe"),
          kind: "percent",
          ...data.profitability.roe,
        },
        {
          id: "roce",
          label: t("response.roce"),
          formula: t("widget.formulaRoce"),
          kind: "percent",
          ...data.profitability.roce,
        },
      ]
    : [];

  const debtRows: MetricRowSpec[] = data?.debt
    ? [
        {
          id: "debtRatio",
          label: t("response.debtRatio"),
          formula: t("widget.formulaDebtRatio"),
          kind: "percent",
          ...data.debt.debtRatio,
        },
        {
          id: "equityRatio",
          label: t("response.equityRatio"),
          formula: t("widget.formulaEquityRatio"),
          kind: "percent",
          ...data.debt.equityRatio,
        },
        {
          id: "debtToEquity",
          label: t("response.debtToEquity"),
          formula: t("widget.formulaDebtToEquity"),
          kind: "ratio",
          ...data.debt.debtToEquity,
        },
        {
          id: "netDebt",
          label: t("response.netDebt"),
          formula: t("widget.formulaNetDebt"),
          kind: "currency",
          ...data.debt.netDebt,
        },
        {
          id: "debtToEbitda",
          label: t("response.debtToEbitda"),
          formula: t("widget.formulaDebtToEbitda"),
          kind: "ratio",
          ...data.debt.debtToEbitda,
        },
        {
          id: "interestCoverage",
          label: t("response.interestCoverage"),
          formula: t("widget.formulaInterestCoverage"),
          kind: "ratio",
          ...data.debt.interestCoverage,
        },
      ]
    : [];

  const efficiencyRows: MetricRowSpec[] = data?.efficiency
    ? [
        {
          id: "assetTurnover",
          label: t("response.assetTurnover"),
          formula: t("widget.formulaAssetTurnover"),
          kind: "ratio",
          ...data.efficiency.assetTurnover,
        },
        {
          id: "inventoryTurnover",
          label: t("response.inventoryTurnover"),
          formula: t("widget.formulaInventoryTurnover"),
          kind: "ratio",
          ...data.efficiency.inventoryTurnover,
        },
        {
          id: "receivablesTurnover",
          label: t("response.receivablesTurnover"),
          formula: t("widget.formulaReceivablesTurnover"),
          kind: "ratio",
          ...data.efficiency.receivablesTurnover,
        },
        {
          id: "payablesTurnover",
          label: t("response.payablesTurnover"),
          formula: t("widget.formulaPayablesTurnover"),
          kind: "ratio",
          ...data.efficiency.payablesTurnover,
        },
        {
          id: "dso",
          label: t("response.dso"),
          formula: t("widget.formulaDso"),
          kind: "days",
          ...data.efficiency.dso,
        },
        {
          id: "dio",
          label: t("response.dio"),
          formula: t("widget.formulaDio"),
          kind: "days",
          ...data.efficiency.dio,
        },
        {
          id: "dpo",
          label: t("response.dpo"),
          formula: t("widget.formulaDpo"),
          kind: "days",
          ...data.efficiency.dpo,
        },
        {
          id: "cashConversionCycle",
          label: t("response.cashConversionCycle"),
          formula: t("widget.formulaCcc"),
          kind: "days",
          ...data.efficiency.cashConversionCycle,
        },
      ]
    : [];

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
          <Div className="flex flex-wrap items-end gap-2">
            <Div className="flex min-w-0 flex-col gap-1.5 @sm:w-44">
              <Label htmlFor={compareFromId}>{t("compareFrom.label")}</Label>
              <DatePicker
                id={compareFromId}
                locale={locale}
                value={pickerDateFromUtcDay(
                  compareFrom ??
                    formatAccountingDateInput(data?.compareFromResponse),
                )}
                onChange={(date) =>
                  form.setValue("compareFrom", utcDayFromPickerDate(date), {
                    shouldDirty: true,
                  })
                }
              />
            </Div>
            <Div className="flex min-w-0 flex-col gap-1.5 @sm:w-44">
              <Label htmlFor={compareToId}>{t("compareTo.label")}</Label>
              <DatePicker
                id={compareToId}
                locale={locale}
                value={pickerDateFromUtcDay(
                  compareTo ??
                    formatAccountingDateInput(data?.compareToResponse),
                )}
                onChange={(date) =>
                  form.setValue("compareTo", utcDayFromPickerDate(date), {
                    shouldDirty: true,
                  })
                }
              />
            </Div>
          </Div>
        </ReportControls>
      )}

      {hasCompany && response?.success !== false && (
        <FormAlertWidget field={{}} />
      )}

      {ready && data && data.liquidity ? (
        <Div className="flex flex-col gap-5">
          {/* Period metadata banner */}
          <Div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
            <Div className="flex flex-wrap items-center gap-3">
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
              {data.compareFromResponse && data.compareToResponse && (
                <Span className="text-xs">
                  {t("widget.comparePeriodRange", {
                    from: formatDocDate(data.compareFromResponse, locale),
                    to: formatDocDate(data.compareToResponse, locale),
                  })}
                </Span>
              )}
              {data.reportCurrency && (
                <Span className="font-mono text-xs">{data.reportCurrency}</Span>
              )}
            </Div>
          </Div>

          {/* Quick ratio alert banner (L2 < 1.0) */}
          {data.liquidity.quickRatioAlert &&
            data.liquidity.quickRatio.current !== null && (
              <Alert variant="destructive">
                <AlertTitle>{t("widget.quickRatioAlertTitle")}</AlertTitle>
                <AlertDescription>
                  {t("widget.quickRatioAlertBody", {
                    value: formatNumberLocale(
                      data.liquidity.quickRatio.current,
                      locale,
                      2,
                    ),
                  })}
                </AlertDescription>
              </Alert>
            )}

          {/* Executive KPI Summary Strip */}
          <Div className="grid grid-cols-2 gap-3 @lg:grid-cols-3 @2xl:grid-cols-6">
            <MetricCard
              label={t("response.currentRatio")}
              value={formatMetricValue(
                data.liquidity.currentRatio.current,
                "ratio",
                locale,
                formatAmount,
                naLabel,
                formatRatio,
                formatDays,
              )}
              delta={{
                label: formatDeltaValue(
                  data.liquidity.currentRatio.delta,
                  "ratio",
                  locale,
                  formatAmount,
                  naLabel,
                  formatDays,
                ),
                tone: metricDeltaTone(data.liquidity.currentRatio.delta),
              }}
            />
            <MetricCard
              label={t("response.quickRatio")}
              value={formatMetricValue(
                data.liquidity.quickRatio.current,
                "ratio",
                locale,
                formatAmount,
                naLabel,
                formatRatio,
                formatDays,
              )}
              delta={{
                label: formatDeltaValue(
                  data.liquidity.quickRatio.delta,
                  "ratio",
                  locale,
                  formatAmount,
                  naLabel,
                  formatDays,
                ),
                tone: metricDeltaTone(data.liquidity.quickRatio.delta),
              }}
              variant={data.liquidity.quickRatioAlert ? "danger" : "default"}
            />
            <MetricCard
              label={t("response.grossMargin")}
              value={formatMetricValue(
                data.profitability.grossMargin.current,
                "percent",
                locale,
                formatAmount,
                naLabel,
                formatRatio,
                formatDays,
              )}
              delta={{
                label: formatDeltaValue(
                  data.profitability.grossMargin.delta,
                  "percent",
                  locale,
                  formatAmount,
                  naLabel,
                  formatDays,
                ),
                tone: metricDeltaTone(data.profitability.grossMargin.delta),
              }}
            />
            <MetricCard
              label={t("response.ebitda")}
              value={formatMetricValue(
                data.profitability.ebitda.current,
                "currency",
                locale,
                formatAmount,
                naLabel,
                formatRatio,
                formatDays,
              )}
              delta={{
                label: formatDeltaValue(
                  data.profitability.ebitda.delta,
                  "currency",
                  locale,
                  formatAmount,
                  naLabel,
                  formatDays,
                ),
                tone: metricDeltaTone(data.profitability.ebitda.delta),
              }}
            />
            <MetricCard
              label={t("response.roe")}
              value={formatMetricValue(
                data.profitability.roe.current,
                "percent",
                locale,
                formatAmount,
                naLabel,
                formatRatio,
                formatDays,
              )}
              delta={{
                label: formatDeltaValue(
                  data.profitability.roe.delta,
                  "percent",
                  locale,
                  formatAmount,
                  naLabel,
                  formatDays,
                ),
                tone: metricDeltaTone(data.profitability.roe.delta),
              }}
            />
            <MetricCard
              label={t("response.cashConversionCycle")}
              value={formatMetricValue(
                data.efficiency.cashConversionCycle.current,
                "days",
                locale,
                formatAmount,
                naLabel,
                formatRatio,
                formatDays,
              )}
              delta={{
                label: formatDeltaValue(
                  data.efficiency.cashConversionCycle.delta,
                  "days",
                  locale,
                  formatAmount,
                  naLabel,
                  formatDays,
                ),
                tone: metricDeltaTone(
                  data.efficiency.cashConversionCycle.delta === null
                    ? null
                    : -data.efficiency.cashConversionCycle.delta,
                ),
              }}
            />
          </Div>

          {/* 1. Liquidity & Working Capital */}
          <MetricGroupTable
            title={t("widget.sectionLiquidity")}
            rows={liquidityRows}
            colLabels={metricColLabels}
            locale={locale}
            formatAmount={formatAmount}
            naLabel={naLabel}
            formatRatio={formatRatio}
            formatDays={formatDays}
          />

          {/* 2. Profitability & Margins */}
          <MetricGroupTable
            title={t("widget.sectionProfitability")}
            rows={profitabilityRows}
            colLabels={metricColLabels}
            locale={locale}
            formatAmount={formatAmount}
            naLabel={naLabel}
            formatRatio={formatRatio}
            formatDays={formatDays}
          />

          {/* 3. Debt & Coverage */}
          <MetricGroupTable
            title={t("widget.sectionDebt")}
            rows={debtRows}
            colLabels={metricColLabels}
            locale={locale}
            formatAmount={formatAmount}
            naLabel={naLabel}
            formatRatio={formatRatio}
            formatDays={formatDays}
          />

          {/* 4. Efficiency & Cash Conversion Cycle */}
          <MetricGroupTable
            title={t("widget.sectionEfficiency")}
            rows={efficiencyRows}
            colLabels={metricColLabels}
            locale={locale}
            formatAmount={formatAmount}
            naLabel={naLabel}
            formatRatio={formatRatio}
            formatDays={formatDays}
          />

          {/* 5. DuPont 3-Factor ROE Decomposition Tree */}
          <Div className="rounded-md border overflow-hidden">
            <Div className="px-4 py-2.5 bg-muted/50 border-b flex flex-wrap items-center justify-between gap-2">
              <Div className="flex flex-col gap-0.5">
                <Span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t("widget.sectionDupont")}
                </Span>
                <Span className="text-xs text-muted-foreground">
                  {t("widget.dupontIdentityHint")}
                </Span>
              </Div>
              <Div className="flex items-center gap-2">
                <Span className="text-xs text-muted-foreground">
                  {t("widget.dupontPrimaryDriverLabel")}:
                </Span>
                <StatusPill
                  status={data.dupont.primaryDriver}
                  variant={
                    data.dupont.primaryDriver === "none" ? "muted" : "info"
                  }
                  label={driverLabel(data.dupont.primaryDriver)}
                />
              </Div>
            </Div>
            <Div className="p-4 grid grid-cols-1 gap-3 @md:grid-cols-2 @2xl:grid-cols-4">
              <Div className="rounded-md border bg-card p-3 flex flex-col gap-1">
                <Span className="text-xs text-muted-foreground">
                  {t("response.netProfitMargin")}
                </Span>
                <Span className="text-lg font-semibold tabular-nums">
                  {formatMetricValue(
                    data.dupont.netProfitMargin.current,
                    "percent",
                    locale,
                    formatAmount,
                    naLabel,
                    formatRatio,
                    formatDays,
                  )}
                </Span>
                <Span
                  className={`text-xs ${deltaToneClass(data.dupont.netProfitMargin.delta)}`}
                >
                  {t("widget.colPrior")}:{" "}
                  {formatMetricValue(
                    data.dupont.netProfitMargin.prior,
                    "percent",
                    locale,
                    formatAmount,
                    naLabel,
                    formatRatio,
                    formatDays,
                  )}{" "}
                  (
                  {formatDeltaValue(
                    data.dupont.netProfitMargin.delta,
                    "percent",
                    locale,
                    formatAmount,
                    naLabel,
                    formatDays,
                  )}
                  )
                </Span>
                {data.dupont.marginImpact !== null && (
                  <Span className="text-xs text-muted-foreground tabular-nums">
                    {t("widget.dupontImpactLabel")}:{" "}
                    {formatDeltaValue(
                      data.dupont.marginImpact,
                      "percent",
                      locale,
                      formatAmount,
                      naLabel,
                      formatDays,
                    )}
                  </Span>
                )}
              </Div>

              <Div className="rounded-md border bg-card p-3 flex flex-col gap-1">
                <Span className="text-xs text-muted-foreground">
                  {t("response.assetTurnover")}
                </Span>
                <Span className="text-lg font-semibold tabular-nums">
                  {formatMetricValue(
                    data.dupont.assetTurnover.current,
                    "ratio",
                    locale,
                    formatAmount,
                    naLabel,
                    formatRatio,
                    formatDays,
                  )}
                </Span>
                <Span
                  className={`text-xs ${deltaToneClass(data.dupont.assetTurnover.delta)}`}
                >
                  {t("widget.colPrior")}:{" "}
                  {formatMetricValue(
                    data.dupont.assetTurnover.prior,
                    "ratio",
                    locale,
                    formatAmount,
                    naLabel,
                    formatRatio,
                    formatDays,
                  )}{" "}
                  (
                  {formatDeltaValue(
                    data.dupont.assetTurnover.delta,
                    "ratio",
                    locale,
                    formatAmount,
                    naLabel,
                    formatDays,
                  )}
                  )
                </Span>
                {data.dupont.efficiencyImpact !== null && (
                  <Span className="text-xs text-muted-foreground tabular-nums">
                    {t("widget.dupontImpactLabel")}:{" "}
                    {formatDeltaValue(
                      data.dupont.efficiencyImpact,
                      "percent",
                      locale,
                      formatAmount,
                      naLabel,
                      formatDays,
                    )}
                  </Span>
                )}
              </Div>

              <Div className="rounded-md border bg-card p-3 flex flex-col gap-1">
                <Span className="text-xs text-muted-foreground">
                  {t("response.equityMultiplier")}
                </Span>
                <Span className="text-lg font-semibold tabular-nums">
                  {formatMetricValue(
                    data.dupont.equityMultiplier.current,
                    "ratio",
                    locale,
                    formatAmount,
                    naLabel,
                    formatRatio,
                    formatDays,
                  )}
                </Span>
                <Span
                  className={`text-xs ${deltaToneClass(data.dupont.equityMultiplier.delta)}`}
                >
                  {t("widget.colPrior")}:{" "}
                  {formatMetricValue(
                    data.dupont.equityMultiplier.prior,
                    "ratio",
                    locale,
                    formatAmount,
                    naLabel,
                    formatRatio,
                    formatDays,
                  )}{" "}
                  (
                  {formatDeltaValue(
                    data.dupont.equityMultiplier.delta,
                    "ratio",
                    locale,
                    formatAmount,
                    naLabel,
                    formatDays,
                  )}
                  )
                </Span>
                {data.dupont.leverageImpact !== null && (
                  <Span className="text-xs text-muted-foreground tabular-nums">
                    {t("widget.dupontImpactLabel")}:{" "}
                    {formatDeltaValue(
                      data.dupont.leverageImpact,
                      "percent",
                      locale,
                      formatAmount,
                      naLabel,
                      formatDays,
                    )}
                  </Span>
                )}
              </Div>

              <Div className="rounded-md border border-primary/40 bg-primary/5 p-3 flex flex-col gap-1">
                <Span className="text-xs font-medium text-primary">
                  {t("response.reconstructedRoe")}
                </Span>
                <Span className="text-lg font-bold tabular-nums text-foreground">
                  {formatMetricValue(
                    data.dupont.reconstructedRoe.current,
                    "percent",
                    locale,
                    formatAmount,
                    naLabel,
                    formatRatio,
                    formatDays,
                  )}
                </Span>
                <Span
                  className={`text-xs ${deltaToneClass(data.dupont.reconstructedRoe.delta)}`}
                >
                  {t("widget.colPrior")}:{" "}
                  {formatMetricValue(
                    data.dupont.reconstructedRoe.prior,
                    "percent",
                    locale,
                    formatAmount,
                    naLabel,
                    formatRatio,
                    formatDays,
                  )}{" "}
                  (
                  {formatDeltaValue(
                    data.dupont.reconstructedRoe.delta,
                    "percent",
                    locale,
                    formatAmount,
                    naLabel,
                    formatDays,
                  )}
                  )
                </Span>
              </Div>
            </Div>
          </Div>

          {/* 6. Vertical (Common-Size) Financial Analysis */}
          <Span className="text-xs text-muted-foreground">
            {t("widget.drillHint")}
          </Span>

          {/* Vertical P&L */}
          <Div className="rounded-md border overflow-hidden">
            <Div className="px-4 py-2.5 bg-muted/50 border-b">
              <Span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("widget.sectionVerticalPnl")}
              </Span>
            </Div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("widget.colAccount")}</TableHead>
                  <TableHead className="hidden @md:table-cell">
                    {t("widget.colGroup")}
                  </TableHead>
                  <TableHead className="text-right">
                    {t("widget.colAmount")}
                  </TableHead>
                  <TableHead className="text-right">
                    {t("widget.colShare")}
                  </TableHead>
                  <TableHead className="hidden text-right @lg:table-cell">
                    {t("widget.colPriorAmount")}
                  </TableHead>
                  <TableHead className="hidden text-right @lg:table-cell">
                    {t("widget.colPriorShare")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.vertical.incomeStatement.lines.length > 0 ? (
                  data.vertical.incomeStatement.lines.map((line) => (
                    <VerticalAccountRow
                      key={line.accountId}
                      item={line}
                      groupLabel={verticalGroupLabel(line.group)}
                      locale={locale}
                      formatAmount={formatAmount}
                      naLabel={naLabel}
                      onDrill={handleAccountDrill}
                    />
                  ))
                ) : (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="py-3 text-sm text-muted-foreground italic"
                    >
                      {t("widget.verticalEmpty")}
                    </TableCell>
                  </TableRow>
                )}
                <TableRow className="bg-muted/30 font-semibold">
                  <TableCell colSpan={2}>
                    {t("widget.verticalTotalRevenue")}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatAmount(data.vertical.incomeStatement.baseRevenue)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {data.vertical.incomeStatement.baseRevenue === 0
                      ? naLabel
                      : `${formatNumberLocale(100, locale, 1)}%`}
                  </TableCell>
                  <TableCell className="hidden text-right tabular-nums @lg:table-cell">
                    {formatAmount(
                      data.vertical.incomeStatement.priorBaseRevenue,
                    )}
                  </TableCell>
                  <TableCell className="hidden text-right tabular-nums @lg:table-cell">
                    {data.vertical.incomeStatement.priorBaseRevenue === 0
                      ? naLabel
                      : `${formatNumberLocale(100, locale, 1)}%`}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </Div>

          {/* Vertical Balance Sheet */}
          <Div className="rounded-md border overflow-hidden">
            <Div className="px-4 py-2.5 bg-muted/50 border-b">
              <Span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("widget.sectionVerticalBs")}
              </Span>
            </Div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("widget.colAccount")}</TableHead>
                  <TableHead className="hidden @md:table-cell">
                    {t("widget.colGroup")}
                  </TableHead>
                  <TableHead className="text-right">
                    {t("widget.colAmount")}
                  </TableHead>
                  <TableHead className="text-right">
                    {t("widget.colShare")}
                  </TableHead>
                  <TableHead className="hidden text-right @lg:table-cell">
                    {t("widget.colPriorAmount")}
                  </TableHead>
                  <TableHead className="hidden text-right @lg:table-cell">
                    {t("widget.colPriorShare")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow className="bg-muted/25">
                  <TableCell
                    colSpan={6}
                    className="py-1.5 text-xs font-semibold text-muted-foreground"
                  >
                    {t("widget.verticalAssetsSubheading")}
                  </TableCell>
                </TableRow>
                {data.vertical.balanceSheet.assetLines.length > 0 ? (
                  data.vertical.balanceSheet.assetLines.map((line) => (
                    <VerticalAccountRow
                      key={line.accountId}
                      item={line}
                      groupLabel={verticalGroupLabel(line.group)}
                      locale={locale}
                      formatAmount={formatAmount}
                      naLabel={naLabel}
                      onDrill={handleAccountDrill}
                    />
                  ))
                ) : (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="py-3 text-sm text-muted-foreground italic"
                    >
                      {t("widget.verticalEmpty")}
                    </TableCell>
                  </TableRow>
                )}
                <TableRow className="bg-muted/20 font-semibold">
                  <TableCell colSpan={2}>
                    {t("widget.verticalTotalAssets")}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatAmount(data.vertical.balanceSheet.baseTotalAssets)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {data.vertical.balanceSheet.baseTotalAssets === 0
                      ? naLabel
                      : `${formatNumberLocale(100, locale, 1)}%`}
                  </TableCell>
                  <TableCell className="hidden text-right tabular-nums @lg:table-cell">
                    {formatAmount(
                      data.vertical.balanceSheet.priorBaseTotalAssets,
                    )}
                  </TableCell>
                  <TableCell className="hidden text-right tabular-nums @lg:table-cell">
                    {data.vertical.balanceSheet.priorBaseTotalAssets === 0
                      ? naLabel
                      : `${formatNumberLocale(100, locale, 1)}%`}
                  </TableCell>
                </TableRow>

                <TableRow className="bg-muted/25">
                  <TableCell
                    colSpan={6}
                    className="py-1.5 text-xs font-semibold text-muted-foreground"
                  >
                    {t("widget.verticalLiabEqSubheading")}
                  </TableCell>
                </TableRow>
                {data.vertical.balanceSheet.liabilityAndEquityLines.map(
                  (line) => (
                    <VerticalAccountRow
                      key={line.accountId}
                      item={line}
                      groupLabel={verticalGroupLabel(line.group)}
                      locale={locale}
                      formatAmount={formatAmount}
                      naLabel={naLabel}
                      onDrill={handleAccountDrill}
                    />
                  ),
                )}
                {(Math.abs(
                  data.vertical.balanceSheet.unclosedEarnings.amount,
                ) >= 0.0001 ||
                  Math.abs(
                    data.vertical.balanceSheet.unclosedEarnings.priorAmount,
                  ) >= 0.0001) && (
                  <TableRow className="bg-muted/10 italic">
                    <TableCell colSpan={2}>
                      {t("widget.verticalUnclosedEarnings")}
                    </TableCell>
                    <TableCell
                      className={`text-right text-xs ${reportAmountClass(data.vertical.balanceSheet.unclosedEarnings.amount)}`}
                    >
                      {formatAmount(
                        data.vertical.balanceSheet.unclosedEarnings.amount,
                      )}
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {data.vertical.balanceSheet.unclosedEarnings
                        .percentOfBase === null
                        ? naLabel
                        : `${formatNumberLocale(data.vertical.balanceSheet.unclosedEarnings.percentOfBase, locale, 1)}%`}
                    </TableCell>
                    <TableCell
                      className={`hidden text-right text-xs @lg:table-cell ${reportAmountClass(data.vertical.balanceSheet.unclosedEarnings.priorAmount)}`}
                    >
                      {formatAmount(
                        data.vertical.balanceSheet.unclosedEarnings.priorAmount,
                      )}
                    </TableCell>
                    <TableCell className="hidden text-right text-xs text-muted-foreground tabular-nums @lg:table-cell">
                      {data.vertical.balanceSheet.unclosedEarnings
                        .priorPercentOfBase === null
                        ? naLabel
                        : `${formatNumberLocale(data.vertical.balanceSheet.unclosedEarnings.priorPercentOfBase, locale, 1)}%`}
                    </TableCell>
                  </TableRow>
                )}
                <TableRow className="bg-muted/30 font-semibold">
                  <TableCell colSpan={2}>
                    {t("widget.verticalTotalLiabEq")}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatAmount(
                      data.baseTotals.current.totalLiabilities +
                        data.baseTotals.current.totalEquity,
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {data.vertical.balanceSheet.baseTotalAssets === 0
                      ? naLabel
                      : `${formatNumberLocale(
                          ((data.baseTotals.current.totalLiabilities +
                            data.baseTotals.current.totalEquity) /
                            data.vertical.balanceSheet.baseTotalAssets) *
                            100,
                          locale,
                          1,
                        )}%`}
                  </TableCell>
                  <TableCell className="hidden text-right tabular-nums @lg:table-cell">
                    {formatAmount(
                      data.baseTotals.prior.totalLiabilities +
                        data.baseTotals.prior.totalEquity,
                    )}
                  </TableCell>
                  <TableCell className="hidden text-right tabular-nums @lg:table-cell">
                    {data.vertical.balanceSheet.priorBaseTotalAssets === 0
                      ? naLabel
                      : `${formatNumberLocale(
                          ((data.baseTotals.prior.totalLiabilities +
                            data.baseTotals.prior.totalEquity) /
                            data.vertical.balanceSheet.priorBaseTotalAssets) *
                            100,
                          locale,
                          1,
                        )}%`}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </Div>

          {/* 7. Draft Financial Health / Risk Scores */}
          <Div className="flex flex-col gap-3">
            <Div className="flex flex-wrap items-center justify-between gap-2">
              <Span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("widget.sectionRiskScores")}
              </Span>
              <StatusPill
                status="draft-model"
                variant="warning"
                label={t("widget.riskDraftBadge")}
              />
            </Div>

            <Alert variant="destructive">
              <AlertTitle>{t("widget.riskDisclaimerTitle")}</AlertTitle>
              <AlertDescription>{data.riskScores.disclaimer}</AlertDescription>
            </Alert>

            <Div className="grid grid-cols-1 gap-3 @xl:grid-cols-3">
              <RiskScoreCard
                title={t("response.altmanZPrime")}
                formula={t("widget.riskFormulaAltman")}
                thresholds={t("widget.riskThresholdsAltman")}
                result={data.riskScores.altmanZPrime}
                zoneLabel={riskZoneLabel(
                  data.riskScores.altmanZPrime.zone,
                  "safe",
                )}
                draftBadgeLabel={t("widget.riskDraftBadge")}
                priorLabel={t("widget.colPrior")}
                naLabel={naLabel}
                missingText={formatMissingInputs(
                  data.riskScores.altmanZPrime.missingInputs,
                )}
                locale={locale}
              />
              <RiskScoreCard
                title={t("response.in05")}
                formula={t("widget.riskFormulaIn05")}
                thresholds={t("widget.riskThresholdsIn05")}
                result={data.riskScores.in05}
                zoneLabel={riskZoneLabel(data.riskScores.in05.zone, "healthy")}
                draftBadgeLabel={t("widget.riskDraftBadge")}
                priorLabel={t("widget.colPrior")}
                naLabel={naLabel}
                missingText={formatMissingInputs(
                  data.riskScores.in05.missingInputs,
                )}
                locale={locale}
              />
              <RiskScoreCard
                title={t("response.taffler")}
                formula={t("widget.riskFormulaTaffler")}
                thresholds={t("widget.riskThresholdsTaffler")}
                result={data.riskScores.taffler}
                zoneLabel={riskZoneLabel(
                  data.riskScores.taffler.zone,
                  "lowRisk",
                )}
                draftBadgeLabel={t("widget.riskDraftBadge")}
                priorLabel={t("widget.colPrior")}
                naLabel={naLabel}
                missingText={formatMissingInputs(
                  data.riskScores.taffler.missingInputs,
                )}
                locale={locale}
              />
            </Div>
          </Div>

          {/* Management report notice */}
          <Alert>
            <AlertTitle>{t("widget.managementNoticeTitle")}</AlertTitle>
            <AlertDescription>
              {t("widget.managementNoticeBody")}
            </AlertDescription>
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
