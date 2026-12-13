"use client";

/**
 * Acquisition report widget ("Answer, Why, Act" composition for web, CLI, MCP).
 */

import { formatDate } from "next-vibe/core/i18n/core/localization-utils";
import { SENSE_TABLE_PAGE_SIZE } from "next-vibe/dataflow/views/table/schema";
import {
  AnalyticsToolbar,
  BreakdownTable,
  KpiGrid,
  KpiTile,
  TimeSeriesChart,
} from "next-vibe/ui/components/analytics";
import { Badge } from "next-vibe/ui/components/badge";
import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { EmptyBlock } from "next-vibe/ui/components/empty-block";
import { ChevronDown } from "next-vibe/ui/components/icons/ChevronDown";
import { ChevronRight } from "next-vibe/ui/components/icons/ChevronRight";
import { LoadingBlock } from "next-vibe/ui/components/loading-block";
import { Nav } from "next-vibe/ui/components/nav";
import { Progress, ProgressIndicator } from "next-vibe/ui/components/progress";
import { SectionGroup } from "next-vibe/ui/components/section-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "next-vibe/ui/components/select";
import { Span } from "next-vibe/ui/components/span";
import { H2, P } from "next-vibe/ui/components/typography";
import { WidgetHeader } from "next-vibe/ui/components/widget-header";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import { cn } from "next-vibe/unified-ui/_shared/cn";
import { useRelatedEntityNavigation } from "next-vibe/unified-ui/_shared/related-entities";
import {
  useWidgetContext,
  useWidgetForm,
  useWidgetLocale,
  useWidgetLogger,
  useWidgetOnSubmit,
  useWidgetResponse,
  useWidgetTranslation,
  useWidgetUser,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import {
  ANALYTICS_BUCKET_KEY,
  AnalyticsRange,
} from "next-vibe/unified-ui/analytics/enum";
import {
  formatAnalyticsValue,
  formatBucketLabel,
} from "next-vibe/unified-ui/analytics/format";
import { scopedTranslation as chartTranslation } from "next-vibe/unified-ui/analytics/i18n";
import { toDayKey } from "next-vibe/unified-ui/analytics/window";
import { useEndpoint } from "next-vibe/unified-ui/hooks/use-endpoint";
import {
  type BridgeStep,
  DashboardBridgeList,
  DashboardPaceCard,
  DashboardSignalGrid,
  type DashboardSignalItem,
} from "next-vibe/unified-ui/templates/dashboard/blocks";
import { useDashboardTemplate } from "next-vibe/unified-ui/templates/dashboard/context";
import {
  AnalyticsEvidenceRows,
  AnalyticsEvidenceSheet,
} from "next-vibe/unified-ui/templates/dashboard/evidence";
import { DashboardLayout } from "next-vibe/unified-ui/templates/dashboard/layout";
import { scopedTranslation as analyticsTemplateTranslation } from "next-vibe/unified-ui/templates/states/i18n";
import { type JSX, useId, useState } from "react";

import { FunnelReach, LeadDimension, TrafficFilter } from "../enum";
import {
  DIMENSION_LABEL,
  type LeadDrillFilters,
  type LeadSegmentFilters,
  pickSegmentFilters,
  SEGMENT_KEYS,
  type SegmentFilterKey,
} from "../filters";
import {
  bucketDays,
  dimensionFilter,
  dimensionValueLabel,
  noneRowHint,
  segmentChips,
  SegmentFilterPanel,
  useLeadAnalyticsT,
  useLeadDrill,
} from "../widget-parts";
import {
  computeTrafficConversionBridge,
  evaluateAcquisitionSignals,
  rankSourceContributions,
  windowLengthDays,
} from "./analysis";
import definition, {
  type AcquisitionReportRequestOutput,
  type AcquisitionReportResponseOutput,
} from "./definition";

type AcquisitionMetric = "signups" | "payers";
type LeadDimensionValue = (typeof LeadDimension)[keyof typeof LeadDimension];

interface AcquisitionEvidenceTarget {
  metric: AcquisitionMetric;
  source?: string | null;
  sourceLabel?: string;
  bucket?: string;
}

const PRIMARY_DIMENSIONS: readonly LeadDimensionValue[] = [
  LeadDimension.CHANNEL,
  LeadDimension.CHANNEL_TYPE,
  LeadDimension.CAMPAIGN,
  LeadDimension.COUNTRY,
];

const MORE_DIMENSIONS: readonly LeadDimensionValue[] = [
  LeadDimension.SOURCE,
  LeadDimension.REFERRER_HOST,
  LeadDimension.LANDING_PATH,
  LeadDimension.REF_CODE,
  LeadDimension.LOCALE_COUNTRY,
  LeadDimension.DEVICE,
  LeadDimension.BROWSER,
  LeadDimension.OS,
  LeadDimension.BROWSER_LANGUAGE,
  LeadDimension.MEDIUM,
];

function isPrimaryDimension(value: LeadDimensionValue): boolean {
  return PRIMARY_DIMENSIONS.includes(value);
}

function appliedSegment(
  report: AcquisitionReportResponseOutput,
): LeadSegmentFilters | undefined {
  const filters = report.sense?.context.filters;
  if (!filters || filters.some((filter) => filter.operator !== "equals")) {
    return undefined;
  }
  const parsed = definition.GET.requestSchema.safeParse(
    Object.fromEntries(
      filters.flatMap((filter) =>
        filter.operator === "equals" ? [[filter.column, filter.value]] : [],
      ),
    ),
  );
  return parsed.success ? pickSegmentFilters(parsed.data) : undefined;
}

function AcquisitionEvidence({
  report,
  target,
  applied,
  title,
  scope,
  onClose,
}: {
  report: AcquisitionReportResponseOutput;
  target: AcquisitionEvidenceTarget;
  applied: LeadSegmentFilters;
  title: string;
  scope: string;
  onClose: () => void;
}): JSX.Element {
  const logger = useWidgetLogger();
  const user = useWidgetUser();
  const locale = useWidgetLocale();
  const related = useRelatedEntityNavigation();
  const { t } = analyticsTemplateTranslation.scopedT(locale);
  const [page, onPage] = useState(1);
  const period = report.window;
  const evidence: AcquisitionReportRequestOutput["evidence"] = {
    metric: target.metric,
    page,
    bucket: target.bucket,
    breakdown:
      target.source !== undefined &&
      (target.metric === "payers" || !report.sourceTable),
    sourceKey: target.source ?? undefined,
    sourceMissing: target.source === null,
  };
  const key = JSON.stringify([
    "acquisition-evidence",
    user.id,
    period,
    report.dimensionUsed,
    applied,
    evidence,
  ]);
  const { read } = useEndpoint(
    definition,
    {
      read: {
        formOptions: {
          persistForm: false,
          persistenceKey: key,
          autoSubmit: false,
        },
        queryOptions: { queryKey: key, gcTime: 0 },
        initialState: {
          ...applied,
          granularity: ANALYTICS_BUCKET_KEY[period.bucket],
          range: AnalyticsRange.CUSTOM,
          from: period.from,
          to: period.to,
          compare: "none",
          dimension: report.dimensionUsed,
          evidence,
        },
      },
    },
    logger,
    user,
  );
  const response = read?.response;
  const result = response?.success ? response.data.signupEvidence : undefined;
  const code =
    response?.success === false ? response.errorType.errorCode : undefined;

  return (
    <AnalyticsEvidenceSheet title={title} scope={scope} onClose={onClose}>
      <AnalyticsEvidenceRows
        locale={locale}
        pending={read?.isFetching ?? false}
        failed={read?.isError ?? false}
        denied={code === 401 || code === 403 || code === 404}
        result={
          result
            ? {
                page: result.page,
                pageSize: SENSE_TABLE_PAGE_SIZE,
                total: result.result.total,
              }
            : undefined
        }
        onRetry={() => void read?.refetch()}
        onPage={onPage}
      >
        {result?.result.rows.map((row) => {
          const occurredAt =
            row.cells[
              target.metric === "signups" ? "signedUpAt" : "firstPaidAt"
            ];
          const accountId = row.key;
          return (
            <Div
              key={accountId}
              className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 last:border-b-0"
            >
              <Button
                type="button"
                variant="link"
                className="h-auto min-h-11 min-w-0 flex-col items-start p-0 text-left"
                onClick={() => {
                  onClose();
                  related(
                    () =>
                      import("@/users/user/[id]/definition").then(
                        ({ default: detail }) => detail.GET,
                      ),
                    { urlPathParams: { id: accountId } },
                  );
                }}
              >
                {t("evidence.account", { id: accountId.slice(0, 8) })}
              </Button>
              {typeof occurredAt === "string" && (
                <Span className="text-sm text-muted-foreground">
                  {formatDate(new Date(occurredAt), locale, "PP")}
                </Span>
              )}
            </Div>
          );
        })}
      </AnalyticsEvidenceRows>
    </AnalyticsEvidenceSheet>
  );
}

export function AcquisitionReportWidget(): JSX.Element {
  const value = useWidgetValue<typeof definition.GET>();
  const response = useWidgetResponse();
  const form = useWidgetForm<typeof definition.GET>();
  const locale = useWidgetLocale();
  const t = useWidgetTranslation<typeof definition.GET>();
  const st = useLeadAnalyticsT(locale);
  const onSubmit = useWidgetOnSubmit();
  const { endpointMutations } = useWidgetContext();
  const drill = useLeadDrill();
  const isLoading = endpointMutations?.read?.isFetching ?? false;
  const dashboard = useDashboardTemplate();
  const { t: dashboardT } = analyticsTemplateTranslation.scopedT(locale);
  const [evidenceSelection, setEvidenceSelection] = useState<{
    target: AcquisitionEvidenceTarget;
    report: AcquisitionReportResponseOutput;
    applied: LeadSegmentFilters;
  }>();
  const [expandedSources, setExpandedSources] = useState(false);
  const [segmentOpen, setSegmentOpen] = useState(false);
  const segmentPanelId = useId();
  const [openedDay] = useState(() => toDayKey(new Date()));
  const { t: chartT } = chartTranslation.scopedT(locale);

  const filters: LeadSegmentFilters = {
    traffic: form.watch("traffic"),
    botFamily: form.watch("botFamily"),
    channelType: form.watch("channelType"),
    channel: form.watch("channel"),
    source: form.watch("source"),
    medium: form.watch("medium"),
    campaign: form.watch("campaign"),
    referrerHost: form.watch("referrerHost"),
    landingPath: form.watch("landingPath"),
    refCode: form.watch("refCode"),
    country: form.watch("country"),
    localeCountry: form.watch("localeCountry"),
    device: form.watch("device"),
    browser: form.watch("browser"),
    os: form.watch("os"),
    browserLanguage: form.watch("browserLanguage"),
    ipPrefix: form.watch("ipPrefix"),
    uaFingerprint: form.watch("uaFingerprint"),
  };
  const dimension: LeadDimensionValue =
    form.watch("dimension") ?? value?.dimensionUsed ?? LeadDimension.CHANNEL;

  const submit = (): void => {
    onSubmit?.();
  };
  const removeFilter = (key: SegmentFilterKey): void => {
    form.setValue(key, undefined, { shouldDirty: true });
    submit();
  };
  const clearFilters = (): void => {
    for (const key of SEGMENT_KEYS) {
      form.setValue(key, undefined, { shouldDirty: true });
    }
    submit();
  };
  const selectDimension = (next: LeadDimensionValue): void => {
    form.setValue("dimension", next, { shouldDirty: true });
    submit();
  };

  const period = value?.window;
  const inWindow: LeadDrillFilters = period
    ? { createdFrom: period.from, createdTo: period.to }
    : {};
  const stepInWindow = (
    reached: (typeof FunnelReach)[keyof typeof FunnelReach],
  ): LeadDrillFilters =>
    period
      ? { reached, reachedFrom: period.from, reachedTo: period.to }
      : { reached };

  const chips = segmentChips(filters, st, removeFilter);
  const segmentToggle = (
    <Button
      type="button"
      variant={segmentOpen || chips.length > 0 ? "secondary" : "outline"}
      size="sm"
      className="h-9 gap-1 text-xs"
      aria-controls={segmentPanelId}
      aria-expanded={segmentOpen}
      onClick={() => setSegmentOpen((open) => !open)}
    >
      {t("widget.filtersTitle")}
      {chips.length > 0
        ? ` (${formatAnalyticsValue(chips.length, { locale })})`
        : ""}
      <ChevronDown
        className={cn("size-3.5", segmentOpen && "rotate-180")}
        aria-hidden="true"
      />
    </Button>
  );
  const toolbar = (
    <AnalyticsToolbar
      locale={locale}
      period={dashboard ? undefined : period}
      isLoading={isLoading}
      onRefresh={() => {
        void endpointMutations?.read?.refetch?.();
      }}
      value={{
        range: form.watch("range") ?? AnalyticsRange.LAST_7_DAYS,
        granularity: form.watch("granularity"),
        from: form.watch("from"),
        to: form.watch("to"),
      }}
      onChange={(patch) => {
        if (patch.range !== undefined) {
          form.setValue("range", patch.range, { shouldDirty: true });
        }
        if (patch.granularity !== undefined) {
          form.setValue("granularity", patch.granularity, {
            shouldDirty: true,
          });
        }
        if (patch.from !== undefined) {
          form.setValue("from", patch.from, { shouldDirty: true });
        }
        if (patch.to !== undefined) {
          form.setValue("to", patch.to, { shouldDirty: true });
        }
        submit();
      }}
      filters={chips}
      onClearFilters={clearFilters}
    >
      {segmentToggle}
    </AnalyticsToolbar>
  );

  if (!value) {
    return (
      <WidgetShell layout="page">
        <WidgetHeader
          size="page"
          title={t("get.title")}
          subtitle={t("widget.pageSubtitle")}
        />
        {toolbar}
        {response?.success === false ? (
          <EmptyBlock
            title={t("get.errors.server.title")}
            message={t("get.errors.server.description")}
            action={{
              label: t("widget.retry"),
              onClick: (): void => {
                void endpointMutations?.read?.refetch();
              },
            }}
          />
        ) : (
          <LoadingBlock message={t("widget.loading")} />
        )}
      </WidgetShell>
    );
  }

  const { kpis, trend, coverage, todayPace, attributionCoverage } = value;
  const humanVisitMetric = value.sense?.metrics.find(
    ({ key }) => key === "humanVisits",
  );
  const series = (key: string): number[] =>
    trend.series.find((entry) => entry.key === key)?.values ?? [];
  const leadsTotal =
    kpis.humanLeads.value + kpis.botLeads.value + kpis.unknownLeads.value;
  const botShare = leadsTotal > 0 ? kpis.botLeads.value / leadsTotal : 0;

  const metricLabel = {
    visits: t("widget.humanVisits"),
    visitors: st("leadAnalytics.metrics.visitors"),
    leads: st("leadAnalytics.metrics.leads"),
    humanLeads: st("leadAnalytics.metrics.humanLeads"),
    botLeads: st("leadAnalytics.metrics.botLeads"),
    botShare: st("leadAnalytics.metrics.botShare"),
    signups: st("leadAnalytics.metrics.signups"),
    firstChats: st("leadAnalytics.metrics.firstChats"),
    payers: t("widget.firstPayments"),
  };

  const breakdownColumns = [
    { key: "payers", label: metricLabel.payers },
    { key: "signups", label: metricLabel.signups },
    { key: "leads", label: metricLabel.leads },
    {
      key: "botShare",
      label: metricLabel.botShare,
      format: "percent" as const,
      secondary: true,
    },
    {
      key: "visits",
      label: st("leadAnalytics.metrics.visits"),
      secondary: true,
    },
    {
      key: "revenueUsd",
      label: t("widget.revenue"),
      format: "currency" as const,
      currency: "USD",
      secondary: true,
    },
  ];

  const segmentControls = segmentOpen ? (
    <Div id={segmentPanelId} className="rounded-lg border bg-card p-3">
      <SegmentFilterPanel onApply={submit} applyLabel={t("widget.apply")} />
    </Div>
  ) : null;

  const visibleCoverage = coverage.visitsSince ? (
    <Span className="text-xs text-muted-foreground">
      {t("widget.coverage", {
        date: formatDate(
          new Date(`${coverage.visitsSince}T12:00:00`),
          locale,
          "PP",
        ),
      })}
    </Span>
  ) : null;

  const applied = appliedSegment(value);
  const evidenceEnabled = dashboard && !!applied && !isLoading;
  const openEvidence = (target: AcquisitionEvidenceTarget): void => {
    if (evidenceEnabled && applied) {
      setEvidenceSelection({ target, applied, report: value });
    }
  };
  const evidenceWindow = evidenceSelection?.report.window;
  const evidenceBucket = evidenceSelection?.target.bucket;
  const evidenceDays =
    evidenceWindow && evidenceBucket
      ? bucketDays(evidenceBucket, evidenceWindow.bucket)
      : undefined;

  const hasActivity =
    leadsTotal > 0 ||
    kpis.visits.value > 0 ||
    kpis.signups.value > 0 ||
    kpis.firstChats.value > 0 ||
    kpis.payers.value > 0;

  const visitCoverage = humanVisitMetric
    ? value.sense?.context.coverage[humanVisitMetric.id]
    : undefined;
  const priorVisits = kpis.humanVisits.previous;
  const priorSignups = kpis.signups.previous;
  const comparableVisits = Boolean(
    visitCoverage?.state === "ready" &&
    coverage.visitsSince &&
    value.window.previousFrom &&
    coverage.visitsSince <= value.window.previousFrom,
  );
  const visitsAvailable =
    visitCoverage === undefined ||
    visitCoverage.state === "ready" ||
    visitCoverage.state === "partial";
  const currentConversionRate =
    visitsAvailable && kpis.humanVisits.value > 0
      ? kpis.signups.value / kpis.humanVisits.value
      : null;
  const priorConversionRate =
    comparableVisits &&
    typeof priorVisits === "number" &&
    priorVisits > 0 &&
    typeof priorSignups === "number"
      ? priorSignups / priorVisits
      : null;

  const signedCount = new Intl.NumberFormat(locale, {
    signDisplay: "exceptZero",
  });
  const formatCount = (n: number): string =>
    formatAnalyticsValue(n, { locale });
  const formatRate = (rate: number): string =>
    formatAnalyticsValue(rate, { format: "percent", locale });
  const formatDateRange = (fromDay: string, toDay: string): string => {
    const fromText = formatDate(new Date(`${fromDay}T12:00:00Z`), locale, "PP");
    if (fromDay === toDay) {
      return fromText;
    }
    const toText = formatDate(new Date(`${toDay}T12:00:00Z`), locale, "PP");
    return dashboardT("scope.range", { from: fromText, to: toText });
  };

  // Deterministic answer sentence leading with signups, first payers, and change
  const answerSentence = ((): string => {
    const curSignups = kpis.signups.value;
    const curPayers = kpis.payers.value;
    const prevSignups = kpis.signups.previous;
    const prevPayers = kpis.payers.previous;

    if (prevSignups === null) {
      if (curSignups === 0 && curPayers === 0) {
        return t("widget.answerZeroNoPrior");
      }
      return t("widget.answerCurrent", {
        signups: formatCount(curSignups),
        payers: formatCount(curPayers),
      });
    }
    if (curSignups === 0 && prevSignups === 0 && curPayers === 0) {
      return t("widget.answerZero");
    }
    if (prevSignups === 0 && curSignups > 0) {
      return t("widget.answerFromZero", {
        signups: formatCount(curSignups),
        payers: formatCount(curPayers),
      });
    }
    const delta = curSignups - prevSignups;
    const params = {
      signups: formatCount(curSignups),
      change: formatCount(Math.abs(delta)),
      prior: formatCount(prevSignups),
      payers: formatCount(curPayers),
      priorPayers: formatCount(prevPayers ?? 0),
    };
    if (delta > 0) {
      return t("widget.answerUp", params);
    }
    if (delta < 0) {
      return t("widget.answerDown", params);
    }
    return t("widget.answerSteady", params);
  })();

  // Exact traffic vs conversion bridge (DESIGN.md §3)
  const bridge = computeTrafficConversionBridge({
    currentVisits: kpis.humanVisits.value,
    priorVisits,
    currentSignups: kpis.signups.value,
    priorSignups,
    comparableVisits,
  });

  const bridgeSteps: BridgeStep[] =
    bridge.kind === "ready"
      ? [
          {
            id: "prior",
            label: t("widget.bridgePrior"),
            sublabel:
              value.window.previousFrom && value.window.previousTo
                ? formatDateRange(
                    value.window.previousFrom,
                    value.window.previousTo,
                  )
                : undefined,
            valueLabel: formatCount(bridge.priorSignups),
            start: 0,
            end: bridge.priorSignups,
            kind: "base",
          },
          {
            id: "traffic",
            label: t("widget.bridgeTraffic"),
            sublabel: t("widget.bridgeTrafficDetail", {
              visitDelta: signedCount.format(bridge.visitDelta),
              rate: formatRate(bridge.priorRate),
            }),
            valueLabel: signedCount.format(bridge.trafficEffect),
            start: bridge.priorSignups,
            end: bridge.priorSignups + bridge.trafficEffect,
            kind: bridge.trafficEffect >= 0 ? "positive" : "negative",
          },
          {
            id: "conversion",
            label: t("widget.bridgeConversion"),
            sublabel: t("widget.bridgeConversionDetail", {
              rate: formatRate(bridge.currentRate),
              visits: formatCount(bridge.currentVisits),
            }),
            valueLabel: signedCount.format(bridge.conversionEffect),
            start: bridge.priorSignups + bridge.trafficEffect,
            end: bridge.currentSignups,
            kind: bridge.conversionEffect >= 0 ? "positive" : "negative",
          },
          {
            id: "current",
            label: t("widget.bridgeCurrent"),
            sublabel: formatDateRange(value.window.from, value.window.to),
            valueLabel: formatCount(bridge.currentSignups),
            start: 0,
            end: bridge.currentSignups,
            kind: "total",
          },
        ]
      : [];

  // Source contribution ranking + deterministic signals
  const sourceComparisonRows = value.sourceComparison ?? [];
  const rankedContributions = rankSourceContributions(sourceComparisonRows);
  const topContributions = rankedContributions.slice(0, 8);
  const maxAbsDelta = Math.max(
    1,
    ...topContributions.map((row) => Math.abs(row.delta)),
  );

  const windowDays = windowLengthDays(value.window.from, value.window.to);
  const signalEvaluation = evaluateAcquisitionSignals({
    sources: sourceComparisonRows,
    attributionCoverage,
    windowDays,
  });

  const signalItems: DashboardSignalItem[] = signalEvaluation.signals.map(
    (signal) => {
      const sourceLabel = dimensionValueLabel(signal.sourceKey, st);
      switch (signal.kind) {
        case "creator_no_payers":
          return {
            id: signal.id,
            tone: "warning",
            title: t("widget.signalCreatorTitle", {
              source: sourceLabel,
              signups: formatCount(signal.signups),
            }),
            detail: t("widget.signalCreatorDetail", {
              visits: formatCount(signal.humanVisits),
              signups: formatCount(signal.signups),
            }),
            rule: t("widget.signalCreatorRule"),
            actionLabel: t("widget.signalOpenSignups", {
              count: formatCount(signal.signups),
            }),
            onAction: evidenceEnabled
              ? () =>
                  openEvidence({
                    metric: "signups",
                    source: signal.sourceKey,
                    sourceLabel,
                  })
              : undefined,
          };
        case "source_surge":
          return {
            id: signal.id,
            tone: "positive",
            title: t("widget.signalSurgeTitle", {
              source: sourceLabel,
              percent: formatRate(Math.abs(signal.percentChange ?? 0)),
            }),
            detail: t("widget.signalSurgeDetail", {
              signups: formatCount(signal.signups),
              prior: formatCount(signal.previousSignups),
              payers: formatCount(signal.payers),
            }),
            rule: t("widget.signalSurgeRule"),
            actionLabel:
              signal.payers > 0
                ? t("widget.signalOpenPayers", {
                    count: formatCount(signal.payers),
                  })
                : t("widget.signalOpenSignups", {
                    count: formatCount(signal.signups),
                  }),
            onAction: evidenceEnabled
              ? () =>
                  openEvidence({
                    metric: signal.payers > 0 ? "payers" : "signups",
                    source: signal.sourceKey,
                    sourceLabel,
                  })
              : undefined,
            secondaryLabel:
              signal.payers > 0
                ? t("widget.signalOpenSignups", {
                    count: formatCount(signal.signups),
                  })
                : undefined,
            onSecondary:
              signal.payers > 0 && evidenceEnabled
                ? () =>
                    openEvidence({
                      metric: "signups",
                      source: signal.sourceKey,
                      sourceLabel,
                    })
                : undefined,
          };
        case "source_drop":
          return {
            id: signal.id,
            tone: "negative",
            title: t("widget.signalDropTitle", {
              source: sourceLabel,
              percent: formatRate(Math.abs(signal.percentChange ?? 0)),
            }),
            detail: t("widget.signalDropDetail", {
              signups: formatCount(signal.signups),
              prior: formatCount(signal.previousSignups),
              payers: formatCount(signal.payers),
            }),
            rule: t("widget.signalDropRule"),
            actionLabel: t("widget.signalOpenSignups", {
              count: formatCount(signal.signups),
            }),
            onAction: evidenceEnabled
              ? () =>
                  openEvidence({
                    metric: "signups",
                    source: signal.sourceKey,
                    sourceLabel,
                  })
              : undefined,
          };
        case "low_coverage":
          return {
            id: signal.id,
            tone: "info",
            title: t("widget.signalCoverageTitle", {
              percent: formatRate(signal.unknownShare ?? 0),
            }),
            detail: t("widget.signalCoverageDetail", {
              unknown: formatCount(signal.unknownSignups),
              total: formatCount(signal.totalSignups),
            }),
            rule: t("widget.signalCoverageRule"),
            actionLabel: t("widget.signalOpenSignups", {
              count: formatCount(signal.unknownSignups),
            }),
            onAction: evidenceEnabled
              ? () =>
                  openEvidence({
                    metric: "signups",
                    source: null,
                    sourceLabel: dimensionValueLabel(null, st),
                  })
              : undefined,
          };
        default:
          return {
            id: signal.id,
            tone: "positive",
            title: t("widget.signalNewTitle", {
              source: sourceLabel,
              signups: formatCount(signal.signups),
            }),
            detail: t("widget.signalNewDetail", {
              signups: formatCount(signal.signups),
              payers: formatCount(signal.payers),
            }),
            rule: t("widget.signalNewRule"),
            actionLabel: t("widget.signalOpenSignups", {
              count: formatCount(signal.signups),
            }),
            onAction: evidenceEnabled
              ? () =>
                  openEvidence({
                    metric: "signups",
                    source: signal.sourceKey,
                    sourceLabel,
                  })
              : undefined,
          };
      }
    },
  );

  // 4 drillable KPI tiles (clean 2x2 on 390px, 4-up row on 1440px)
  const summary = (
    <KpiGrid columns={4}>
      <KpiTile
        wrapLabel
        label={metricLabel.visits}
        value={visitsAvailable ? kpis.humanVisits.value : null}
        previous={comparableVisits ? priorVisits : undefined}
        hint={t("widget.botsExcludedChip", {
          count: formatCount(kpis.botVisits.value),
        })}
        sparkline={series("humanVisits")}
        sparklineWideOnly
        locale={locale}
        onClick={() =>
          drill({
            ...filters,
            traffic: TrafficFilter.HUMANS,
            ...stepInWindow(FunnelReach.VISITED),
          })
        }
      />
      <KpiTile
        wrapLabel
        label={metricLabel.signups}
        value={kpis.signups.value}
        previous={kpis.signups.previous}
        sparkline={series("signups")}
        sparklineWideOnly
        locale={locale}
        onClick={
          dashboard
            ? evidenceEnabled
              ? (): void => openEvidence({ metric: "signups" })
              : undefined
            : (): void =>
                drill({ ...filters, ...stepInWindow(FunnelReach.SIGNED_UP) })
        }
      />
      <KpiTile
        wrapLabel
        label={metricLabel.payers}
        value={kpis.payers.value}
        previous={kpis.payers.previous}
        tone="positive"
        sparkline={series("payers")}
        sparklineWideOnly
        locale={locale}
        onClick={
          dashboard
            ? evidenceEnabled
              ? (): void => openEvidence({ metric: "payers" })
              : undefined
            : (): void =>
                drill({ ...filters, ...stepInWindow(FunnelReach.PAID) })
        }
      />
      <KpiTile
        wrapLabel
        label={t("widget.visitorToSignup")}
        value={currentConversionRate}
        previous={priorConversionRate}
        format="percent"
        hint={
          currentConversionRate === null
            ? t("widget.visitorToSignupNoVisits")
            : t("widget.visitorToSignupHint")
        }
        locale={locale}
        onClick={
          dashboard
            ? evidenceEnabled
              ? (): void => openEvidence({ metric: "signups" })
              : undefined
            : (): void =>
                drill({ ...filters, ...stepInWindow(FunnelReach.SIGNED_UP) })
        }
      />
    </KpiGrid>
  );

  // Coverage & bots-excluded chips inside the answer strip
  const coverageStrip = (
    <Div className="flex flex-wrap items-center gap-2">
      {attributionCoverage && attributionCoverage.totalSignups > 0 ? (
        attributionCoverage.unknownSignups > 0 ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-auto min-h-8 gap-1.5 rounded-full border-warning/40 bg-warning/10 px-2.5 py-1 text-xs font-medium text-foreground hover:bg-warning/15"
            disabled={!evidenceEnabled}
            onClick={() =>
              openEvidence({
                metric: "signups",
                source: null,
                sourceLabel: dimensionValueLabel(null, st),
              })
            }
          >
            <Span>
              {t("widget.coverageUnknownChip", {
                percent: formatRate(attributionCoverage.unknownShare ?? 0),
                unknown: formatCount(attributionCoverage.unknownSignups),
                total: formatCount(attributionCoverage.totalSignups),
              })}
            </Span>
          </Button>
        ) : (
          <Badge variant="outline" className="rounded-full px-2.5 py-1 text-xs">
            {t("widget.coverageFullChip")}
          </Badge>
        )
      ) : (
        <Badge variant="outline" className="rounded-full px-2.5 py-1 text-xs">
          {t("widget.coverageNoSignupsChip")}
        </Badge>
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-auto min-h-8 rounded-full border px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground"
        onClick={() =>
          drill({ ...filters, ...inWindow, traffic: TrafficFilter.BOTS })
        }
      >
        {t("widget.botsExcludedChip", {
          count: formatCount(kpis.botVisits.value),
        })}
      </Button>
    </Div>
  );

  // Separate Today so far pace strip (never mixed into the 7 complete days comparison)
  const paceCard = todayPace ? (
    <DashboardPaceCard
      label={t("widget.todayPaceLabel", {
        day: formatDate(new Date(`${todayPace.day}T12:00:00Z`), locale, "PP"),
        time: todayPace.asOfUtc,
      })}
      headline={t("widget.todayPaceHeadline", {
        signups: formatCount(todayPace.signups),
        payers: formatCount(todayPace.payers),
      })}
      detail={t("widget.todayPaceDetail", {
        signups: formatCount(todayPace.yesterdaySameHoursSignups),
        payers: formatCount(todayPace.yesterdaySameHoursPayers),
      })}
      action={
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-auto p-0 text-xs"
          onClick={() => {
            form.setValue("range", AnalyticsRange.CUSTOM, {
              shouldDirty: true,
            });
            form.setValue("from", todayPace.day, { shouldDirty: true });
            form.setValue("to", todayPace.day, { shouldDirty: true });
            submit();
          }}
        >
          {t("widget.todayPaceOpen")}
          <ChevronRight className="ml-0.5 size-3.5" aria-hidden="true" />
        </Button>
      }
    />
  ) : undefined;

  // "Why it changed" block: Traffic vs Conversion bridge + Source contribution ranking
  const whyBlock = (
    <Div className="flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-4">
      <Div className="space-y-0.5">
        <H2 className="text-sm font-semibold">{t("widget.whyTitle")}</H2>
        <Span className="block text-xs text-muted-foreground">
          {t("widget.whySubtitle")}
        </Span>
      </Div>
      <Div className="grid min-w-0 gap-5 lg:grid-cols-2">
        <Div className="flex min-w-0 flex-col gap-3 rounded-lg border bg-background/50 p-3.5">
          <Span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("widget.bridgeTitle")}
          </Span>
          {bridge.kind === "ready" ? (
            <>
              <DashboardBridgeList steps={bridgeSteps} />
              <P className="border-t pt-2 text-xs tabular-nums text-muted-foreground">
                {t("widget.bridgeFormula", {
                  prior: formatCount(bridge.priorSignups),
                  traffic: signedCount.format(bridge.trafficEffect),
                  conversion: signedCount.format(bridge.conversionEffect),
                  current: formatCount(bridge.currentSignups),
                })}
              </P>
            </>
          ) : (
            <P className="text-xs leading-relaxed text-muted-foreground">
              {bridge.reason === "coverage" && coverage.visitsSince
                ? t("widget.bridgeUnavailableCoverage", {
                    date: formatDate(
                      new Date(`${coverage.visitsSince}T12:00:00`),
                      locale,
                      "PP",
                    ),
                  })
                : bridge.reason === "zeroVisits"
                  ? t("widget.bridgeUnavailableZero")
                  : t("widget.bridgeUnavailableNoPrior")}
            </P>
          )}
        </Div>

        <Div className="flex min-w-0 flex-col gap-2.5 rounded-lg border bg-background/50 p-3.5">
          <Div className="flex flex-wrap items-baseline justify-between gap-2">
            <Span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t("widget.contributionTitle")}
            </Span>
            <Span className="text-xs text-muted-foreground">
              {t("widget.contributionSubtitle")}
            </Span>
          </Div>
          {topContributions.length === 0 ? (
            <P className="text-xs text-muted-foreground">
              {t("widget.contributionEmpty")}
            </P>
          ) : (
            <Div className="flex min-w-0 flex-col divide-y">
              {topContributions.map((row) => {
                const label = dimensionValueLabel(row.key, st);
                const widthPct = Math.max(
                  row.delta === 0 ? 0 : 4,
                  Math.min(100, (Math.abs(row.delta) / maxAbsDelta) * 100),
                );
                return (
                  <Button
                    key={row.key ?? "(none)"}
                    type="button"
                    variant="ghost"
                    disabled={!evidenceEnabled}
                    onClick={() =>
                      openEvidence({
                        metric: "signups",
                        source: row.key,
                        sourceLabel: label,
                      })
                    }
                    className="grid h-auto min-h-10 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-none px-1 py-2 text-left font-normal sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto]"
                  >
                    <Span className="truncate text-xs font-medium text-foreground">
                      {label}
                    </Span>
                    <Div className="col-span-2 order-3 w-full sm:col-span-1 sm:order-2">
                      <Progress
                        value={widthPct}
                        className="h-2 rounded bg-muted/60"
                      >
                        <ProgressIndicator
                          value={widthPct}
                          className={
                            row.delta >= 0 ? "bg-success" : "bg-destructive"
                          }
                        />
                      </Progress>
                    </Div>
                    <Div className="order-2 flex items-center gap-2 text-right tabular-nums sm:order-3">
                      {row.conversionRate !== null && (
                        <Span className="text-xs text-muted-foreground">
                          {t("widget.contributionRate", {
                            rate: formatRate(row.conversionRate),
                          })}
                        </Span>
                      )}
                      <Span
                        className={cn(
                          "min-w-9 text-xs font-semibold",
                          row.delta > 0
                            ? "text-success"
                            : row.delta < 0
                              ? "text-destructive"
                              : "text-muted-foreground",
                        )}
                      >
                        {signedCount.format(row.delta)}
                      </Span>
                    </Div>
                  </Button>
                );
              })}
            </Div>
          )}
        </Div>
      </Div>
    </Div>
  );

  // "What to do" deterministic signals block
  const attentionBlock = (
    <DashboardSignalGrid
      title={t("widget.signalsTitle")}
      subtitle={t("widget.signalsSubtitle", {
        matched: formatCount(signalItems.length),
        checked: formatCount(signalEvaluation.rulesChecked),
      })}
      signals={signalItems}
      emptyTitle={t("widget.signalsEmptyTitle", {
        checked: formatCount(signalEvaluation.rulesChecked),
      })}
      emptyDetail={t("widget.signalsEmptyDetail")}
    />
  );

  const sources = value.breakdown.toSorted(
    (left, right) =>
      (right.metrics.payers ?? 0) - (left.metrics.payers ?? 0) ||
      (right.metrics.signups ?? 0) - (left.metrics.signups ?? 0),
  );

  const moreSelectedLabel = !isPrimaryDimension(dimension)
    ? st(DIMENSION_LABEL[dimension])
    : undefined;

  const breakdownSelector = (
    <Div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <Nav
        aria-label={st("leadAnalytics.dimension.label")}
        className="flex min-w-0 flex-wrap items-center gap-1"
      >
        {PRIMARY_DIMENSIONS.map((item) => (
          <Button
            key={item}
            type="button"
            aria-pressed={dimension === item}
            variant={dimension === item ? "secondary" : "ghost"}
            size="sm"
            className="min-h-9 shrink-0 px-2.5 text-xs"
            onClick={() => selectDimension(item)}
          >
            {st(DIMENSION_LABEL[item])}
          </Button>
        ))}
      </Nav>
      <Select<LeadDimensionValue>
        value={isPrimaryDimension(dimension) ? undefined : dimension}
        onValueChange={(next) => {
          selectDimension(next);
        }}
      >
        <SelectTrigger
          aria-label={t("widget.moreBreakdowns")}
          className={cn(
            "h-9 w-auto min-w-36 gap-1.5 text-xs",
            !isPrimaryDimension(dimension) && "border-primary/40 bg-secondary",
          )}
        >
          <SelectValue placeholder={t("widget.moreBreakdowns")}>
            {moreSelectedLabel ?? t("widget.moreBreakdowns")}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {MORE_DIMENSIONS.map((item) => {
            const label = st(DIMENSION_LABEL[item]);
            return (
              <SelectItem key={item} value={item} label={label}>
                {label}
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
    </Div>
  );

  const sourceDetails = (
    <BreakdownTable
      title={t("widget.breakdownTitle")}
      footer={t("widget.breakdownSubtitle")}
      fitOnNarrow
      dimensionLabel={st(DIMENSION_LABEL[value.dimensionUsed])}
      columns={breakdownColumns}
      locale={locale}
      emptyLabel={t("widget.empty")}
      rows={value.breakdown.map((row) => ({
        id: row.key ?? "(none)",
        label: dimensionValueLabel(row.key, st),
        sublabel: noneRowHint(row.key, st),
        values: row.metrics,
        onClick: dashboard
          ? undefined
          : (): void =>
              drill({
                ...filters,
                ...dimensionFilter(value.dimensionUsed, row.key),
                ...inWindow,
              }),
      }))}
    />
  );

  const signupSeries = series("signups");
  const peakSignupIndex = signupSeries.reduce(
    (bestIndex, count, index) =>
      count > (signupSeries[bestIndex] ?? 0) ? index : bestIndex,
    0,
  );
  const peakSignupCount = signupSeries[peakSignupIndex] ?? 0;
  const peakSignupBucket =
    peakSignupCount > 0 ? trend.buckets[peakSignupIndex] : undefined;

  const dailyTrendChart = (
    <TimeSeriesChart
      title={t("widget.conversionsTitle")}
      subtitle={t("widget.conversionsSubtitle")}
      buckets={trend.buckets}
      bucket={value.window.bucket}
      variant="line"
      locale={locale}
      height={190}
      actions={
        peakSignupBucket ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 rounded-full px-2.5 text-xs tabular-nums"
            disabled={dashboard && !evidenceEnabled}
            onClick={() => {
              if (dashboard) {
                openEvidence({ metric: "signups", bucket: peakSignupBucket });
                return;
              }
              const days = bucketDays(peakSignupBucket, value.window.bucket);
              drill({
                ...filters,
                reached: FunnelReach.SIGNED_UP,
                reachedFrom: days.from,
                reachedTo: days.to,
              });
            }}
          >
            {t("widget.peakDayChip", {
              date: formatBucketLabel(
                peakSignupBucket,
                value.window.bucket,
                locale,
              ),
              count: formatCount(peakSignupCount),
            })}
          </Button>
        ) : undefined
      }
      series={[
        {
          key: "signups",
          label: metricLabel.signups,
          values: signupSeries,
          color: 2,
        },
        {
          key: "payers",
          label: metricLabel.payers,
          values: series("payers"),
          color: 5,
        },
      ]}
      onBucketClick={
        dashboard
          ? evidenceEnabled
            ? (bucket: string): void =>
                openEvidence({ metric: "signups", bucket })
            : undefined
          : (bucketKey: string): void => {
              const days = bucketDays(bucketKey, value.window.bucket);
              drill({
                ...filters,
                reached: FunnelReach.SIGNED_UP,
                reachedFrom: days.from,
                reachedTo: days.to,
              });
            }
      }
    />
  );

  const body = (
    <>
      {dashboard && evidenceSelection && evidenceWindow && (
        <AcquisitionEvidence
          {...evidenceSelection}
          title={
            evidenceSelection.target.metric === "signups"
              ? metricLabel.signups
              : metricLabel.payers
          }
          scope={[
            formatDateRange(
              evidenceDays && evidenceDays.from > evidenceWindow.from
                ? evidenceDays.from
                : evidenceWindow.from,
              evidenceDays && evidenceDays.to < evidenceWindow.to
                ? evidenceDays.to
                : evidenceWindow.to,
            ),
            evidenceSelection.report.sense?.context.timezone,
            evidenceSelection.target.sourceLabel,
            ...segmentChips(evidenceSelection.applied, st, removeFilter).map(
              ({ label, value: filterValue }) => `${label}: ${filterValue}`,
            ),
          ]
            .filter(Boolean)
            .join(" · ")}
          onClose={() => setEvidenceSelection(undefined)}
        />
      )}
      {!hasActivity && (
        <EmptyBlock
          title={t("widget.noActivity")}
          message={t("widget.emptyHint")}
          action={
            chips.length
              ? { label: t("widget.clearFilters"), onClick: clearFilters }
              : form.watch("range") !== AnalyticsRange.LAST_90_DAYS
                ? {
                    label: t("widget.showLast90Days"),
                    onClick: (): void => {
                      form.setValue("range", AnalyticsRange.LAST_90_DAYS, {
                        shouldDirty: true,
                      });
                      submit();
                    },
                  }
                : undefined
          }
        />
      )}

      {(!dashboard || hasActivity) && (
        <>
          {dailyTrendChart}
          <Div className="flex min-w-0 flex-col gap-2">
            {breakdownSelector}
            {dashboard ? (
              <Div className="min-w-0 overflow-hidden rounded-xl border bg-card">
                <H2 className="border-b px-4 py-3 text-sm font-semibold">
                  {t("widget.breakdownTitle")}
                </H2>
                {value.breakdown.length === 0 && (
                  <Span className="block p-4 text-sm text-muted-foreground">
                    {t("widget.empty")}
                  </Span>
                )}
                {(expandedSources ? sources : sources.slice(0, 8)).map(
                  (row) => {
                    const sourceLabel = dimensionValueLabel(row.key, st);
                    const signupCount = formatAnalyticsValue(
                      row.metrics.signups,
                      { locale },
                    );
                    const payerCount = formatAnalyticsValue(
                      row.metrics.payers,
                      { locale },
                    );
                    return (
                      <Div
                        key={row.key ?? "(none)"}
                        className="grid min-w-0 gap-x-3 border-b px-4 py-2 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                      >
                        <Span className="break-words text-sm font-medium">
                          {sourceLabel}
                        </Span>
                        <Div className="flex min-w-0 flex-wrap gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            className="min-h-11 min-w-0 whitespace-normal px-2 text-left tabular-nums"
                            disabled={!evidenceEnabled}
                            onClick={() =>
                              openEvidence({
                                metric: "payers",
                                source: row.key,
                                sourceLabel,
                              })
                            }
                          >
                            {dashboardT("evidence.payerCount", {
                              count: payerCount,
                            })}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            className="min-h-11 min-w-0 whitespace-normal px-2 text-left tabular-nums"
                            disabled={!evidenceEnabled}
                            onClick={() =>
                              openEvidence({
                                metric: "signups",
                                source: row.key,
                                sourceLabel,
                              })
                            }
                          >
                            {dashboardT("evidence.signupCount", {
                              count: signupCount,
                            })}
                          </Button>
                        </Div>
                      </Div>
                    );
                  },
                )}
                {sources.length > 8 && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="min-h-11 w-full rounded-none border-t"
                    aria-expanded={expandedSources}
                    onClick={() => setExpandedSources(!expandedSources)}
                  >
                    {chartT(
                      expandedSources
                        ? "analytics.chart.showLess"
                        : "analytics.chart.showAll",
                    )}
                  </Button>
                )}
              </Div>
            ) : null}
            {dashboard ? (
              <SectionGroup
                title={dashboardT("evidence.sourceDetails")}
                collapsible
                defaultOpen={false}
              >
                {sourceDetails}
              </SectionGroup>
            ) : (
              sourceDetails
            )}
          </Div>

          <KpiGrid columns={3}>
            <KpiTile
              label={metricLabel.humanLeads}
              value={kpis.humanLeads.value}
              previous={kpis.humanLeads.previous}
              hint={
                kpis.unknownLeads.value > 0
                  ? t("widget.unknownLeadsHint", {
                      count: formatAnalyticsValue(kpis.unknownLeads.value, {
                        locale,
                      }),
                    })
                  : undefined
              }
              sparkline={series("humanLeads")}
              locale={locale}
              onClick={() =>
                drill({
                  ...filters,
                  ...inWindow,
                  traffic: TrafficFilter.HUMANS,
                })
              }
            />
            <KpiTile
              label={metricLabel.botLeads}
              value={kpis.botLeads.value}
              previous={kpis.botLeads.previous}
              invertDelta
              tone={botShare > 0.5 ? "warning" : undefined}
              hint={t("widget.botShareHint", {
                percent: formatAnalyticsValue(botShare, {
                  format: "percent",
                  locale,
                }),
              })}
              sparkline={series("botLeads")}
              locale={locale}
              onClick={() =>
                drill({ ...filters, ...inWindow, traffic: TrafficFilter.BOTS })
              }
            />
            <KpiTile
              label={metricLabel.firstChats}
              value={kpis.firstChats.value}
              previous={kpis.firstChats.previous}
              sparkline={series("firstChats")}
              locale={locale}
              onClick={() =>
                drill({ ...filters, ...stepInWindow(FunnelReach.FIRST_CHAT) })
              }
            />
          </KpiGrid>

          <Div className="grid min-w-0 grid-cols-1 gap-4 @3xl:grid-cols-2">
            <TimeSeriesChart
              title={t("widget.leadsTitle")}
              subtitle={t("widget.leadsSubtitle")}
              buckets={trend.buckets}
              bucket={value.window.bucket}
              variant="bar"
              locale={locale}
              height={200}
              series={[
                {
                  key: "humanLeads",
                  label: metricLabel.humanLeads,
                  values: series("humanLeads"),
                  color: 1,
                },
              ]}
              onBucketClick={(bucketKey) => {
                const days = bucketDays(bucketKey, value.window.bucket);
                drill({
                  ...filters,
                  traffic: TrafficFilter.HUMANS,
                  createdFrom: days.from,
                  createdTo: days.to,
                });
              }}
            />
            <TimeSeriesChart
              title={t("widget.visitsTitle")}
              subtitle={t("widget.visitsSubtitle")}
              buckets={trend.buckets}
              bucket={value.window.bucket}
              variant="line"
              locale={locale}
              height={180}
              series={[
                {
                  key: "humanVisits",
                  label: metricLabel.visits,
                  values: series("humanVisits"),
                  color: 1,
                },
                {
                  key: "botVisits",
                  label: t("widget.botVisits"),
                  values: series("botVisits"),
                  color: "muted",
                },
              ]}
              onBucketClick={(bucketKey) => {
                const days = bucketDays(bucketKey, value.window.bucket);
                drill({
                  ...filters,
                  reached: FunnelReach.VISITED,
                  reachedFrom: days.from,
                  reachedTo: days.to,
                });
              }}
            />
            <TimeSeriesChart
              title={t("widget.botsTitle")}
              subtitle={t("widget.botsSubtitle")}
              buckets={trend.buckets}
              bucket={value.window.bucket}
              variant="bar"
              locale={locale}
              height={180}
              series={[
                {
                  key: "botLeads",
                  label: metricLabel.botLeads,
                  values: series("botLeads"),
                  color: "muted",
                },
              ]}
              onBucketClick={(bucketKey) => {
                const days = bucketDays(bucketKey, value.window.bucket);
                drill({
                  ...filters,
                  traffic: TrafficFilter.BOTS,
                  createdFrom: days.from,
                  createdTo: days.to,
                });
              }}
            />
          </Div>

          <Div className="grid min-w-0 grid-cols-1 gap-4 @3xl:grid-cols-2">
            <BreakdownTable
              title={t("widget.agentsTitle")}
              subtitle={t("widget.agentsSubtitle")}
              dimensionLabel={st("leadAnalytics.dimension.botFamily")}
              columns={[
                { key: "leads", label: metricLabel.leads },
                { key: "signups", label: metricLabel.signups },
              ]}
              locale={locale}
              emptyLabel={t("widget.empty")}
              rows={value.agents.map((row) => ({
                id: row.key ?? "(none)",
                label: dimensionValueLabel(row.key, st),
                sublabel: noneRowHint(row.key, st),
                values: row.metrics,
                onClick: (): void =>
                  drill({
                    ...filters,
                    ...dimensionFilter(LeadDimension.BOT_FAMILY, row.key),
                    ...inWindow,
                  }),
              }))}
            />
            <BreakdownTable
              title={t("widget.browserLanguagesTitle")}
              subtitle={t("widget.browserLanguagesSubtitle")}
              dimensionLabel={st("leadAnalytics.dimension.browserLanguage")}
              columns={[{ key: "leads", label: metricLabel.leads }]}
              locale={locale}
              emptyLabel={t("widget.empty")}
              rows={value.browserLanguagesLast30Days.map((row) => ({
                id: row.language,
                label: row.language,
                values: { leads: row.count },
                onClick: (): void => {
                  const today = new Date();
                  const from = new Date(
                    today.getTime() - 30 * 24 * 60 * 60 * 1000,
                  );
                  drill({
                    traffic: TrafficFilter.NOT_BOTS,
                    browserLanguage: row.language,
                    createdFrom: toDayKey(from),
                    createdTo: toDayKey(today),
                  });
                },
              }))}
            />
          </Div>
        </>
      )}
    </>
  );

  const scopeDetail =
    value.window.to >= openedDay
      ? dashboardT("scope.openDay")
      : windowDays > 0 && windowDays % 7 === 0
        ? t("widget.completeDaysCaption", { days: formatCount(windowDays) })
        : undefined;

  if (dashboard) {
    return (
      <DashboardLayout
        title={t("get.title")}
        answer={answerSentence}
        pace={paceCard}
        measures={summary}
        lead={coverageStrip}
        scopeDetail={scopeDetail}
        controls={
          <Div className="flex min-w-0 flex-col gap-2">
            {toolbar}
            {segmentControls}
            {visibleCoverage}
          </Div>
        }
        why={whyBlock}
        attention={attentionBlock}
      >
        {body}
      </DashboardLayout>
    );
  }
  return (
    <WidgetShell layout="page">
      <WidgetHeader
        size="page"
        title={t("get.title")}
        subtitle={answerSentence}
      />
      {paceCard}
      {toolbar}
      {segmentControls}
      {visibleCoverage}
      {summary}
      {coverageStrip}
      {whyBlock}
      {attentionBlock}
      {body}
    </WidgetShell>
  );
}
