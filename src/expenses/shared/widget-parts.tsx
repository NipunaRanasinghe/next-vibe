"use client";

import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { ChevronLeft } from "next-vibe/ui/components/icons/ChevronLeft";
import { LoadingBlock } from "next-vibe/ui/components/loading-block";
import {
  ResultBanner,
  type ResultBannerVariant,
} from "next-vibe/ui/components/result-banner";
import { Span } from "next-vibe/ui/components/span";
import {
  StatusPill,
  type StatusPillVariant,
} from "next-vibe/ui/components/status-pill";
import { formatMoney } from "next-vibe/unified-ui/_shared/format-money";
import {
  useWidgetLocale,
  useWidgetLogger,
  useWidgetNavigation,
  useWidgetUser,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { useEndpoint } from "next-vibe/unified-ui/hooks/use-endpoint";
import { AdminForm } from "next-vibe/unified-ui/widgets/containers/admin-form/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { type JSX, type ReactNode, useMemo } from "react";

import type { ExpenseReportStatusDB } from "../enum";
import { ExpenseReportStatus } from "../enum";
import { scopedTranslation } from "../i18n";
import getDefinition, {
  type ExpenseReportGetResponseOutput,
} from "../report/[reportId]/get/definition";

const STATUS_VARIANT = {
  [ExpenseReportStatus.DRAFT]: "muted",
  [ExpenseReportStatus.SUBMITTED]: "warning",
  [ExpenseReportStatus.APPROVED]: "info",
  [ExpenseReportStatus.REFUSED]: "danger",
  [ExpenseReportStatus.POSTED]: "warning",
  [ExpenseReportStatus.PAID]: "success",
  [ExpenseReportStatus.CANCELLED]: "muted",
} satisfies Record<(typeof ExpenseReportStatusDB)[number], StatusPillVariant>;

export function ExpenseStatusPill({
  status,
}: {
  status: (typeof ExpenseReportStatusDB)[number];
}): JSX.Element {
  const locale = useWidgetLocale();
  const { t } = scopedTranslation.scopedT(locale);
  return (
    <StatusPill
      status={status}
      label={t(status)}
      variant={STATUS_VARIANT[status]}
    />
  );
}

/** Back to the previous page, when there is one. */
export function ExpensesBackButton(): JSX.Element | null {
  const navigation = useWidgetNavigation();
  const locale = useWidgetLocale();
  const { t } = scopedTranslation.scopedT(locale);
  if (!navigation.canGoBack) {
    return null;
  }
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => navigation.pop()}
      className="-ml-1 gap-1.5 self-start"
    >
      <ChevronLeft className="h-4 w-4" />
      {t("widget.back")}
    </Button>
  );
}

/** Read the report an action page works on. */
export function useExpenseReport(reportId: string): {
  report: ExpenseReportGetResponseOutput | undefined;
  loading: boolean;
} {
  const logger = useWidgetLogger();
  const user = useWidgetUser();
  const options = useMemo(
    () => ({
      read: {
        urlPathParams: { reportId },
        queryOptions: { enabled: reportId !== "" },
      },
    }),
    [reportId],
  );
  const read = useEndpoint(getDefinition, options, logger, user).read;
  const report = read?.data;
  return {
    report: report?.id === reportId ? report : undefined,
    loading: read.isLoading,
  };
}

/**
 * Shared page for report actions: names the report, employee, total and
 * status, explains the consequence, offers the action and shows the result.
 */
export function ExpenseActionPage({
  reportId,
  title,
  consequence,
  tone = "info",
  allowed,
  primaryAction,
  done,
  doneTitle,
  doneMessage,
  children,
}: {
  reportId: string;
  title: string;
  consequence?: string;
  tone?: ResultBannerVariant;
  allowed: (report: ExpenseReportGetResponseOutput) => boolean;
  primaryAction: ReactNode;
  done: boolean;
  doneTitle: string;
  doneMessage: string;
  children?: (report: ExpenseReportGetResponseOutput) => ReactNode;
}): JSX.Element {
  const navigation = useWidgetNavigation();
  const locale = useWidgetLocale();
  const { t } = scopedTranslation.scopedT(locale);
  const { report, loading } = useExpenseReport(reportId);

  const backToReport = (): void => {
    if (navigation.canGoBack) {
      navigation.pop();
      return;
    }
    if (reportId) {
      navigation.push(getDefinition.GET, { urlPathParams: { reportId } });
    }
  };
  const isAllowed = report ? allowed(report) : true;

  return (
    <AdminForm
      title={title}
      description={
        report ? [report.reportNumber, report.title].join(" · ") : undefined
      }
      backButton={
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={backToReport}
          className="-ml-1 gap-1.5 self-start"
        >
          <ChevronLeft className="h-4 w-4" />
          {t("widget.back")}
        </Button>
      }
      primaryAction={
        done || !isAllowed ? (
          <Button type="button" onClick={backToReport}>
            {t("widget.openReport")}
          </Button>
        ) : (
          primaryAction
        )
      }
    >
      {!report && loading ? <LoadingBlock /> : null}
      {report ? (
        <Div className="grid gap-4 rounded-sm border bg-card p-4 @md:grid-cols-[minmax(0,1fr)_auto_auto]">
          <Div className="flex min-w-0 flex-wrap items-center gap-2">
            <Span className="font-semibold">{report.reportNumber}</Span>
            <ExpenseStatusPill status={report.status} />
            <Span className="text-sm text-muted-foreground">
              {report.employeeName}
            </Span>
          </Div>
          <Div className="flex flex-col @md:items-end">
            <Span className="text-xs text-muted-foreground">
              {t("response.total")}
            </Span>
            <Span className="text-lg font-semibold tabular-nums">
              {formatMoney(report.total, report.currency, locale)}
            </Span>
          </Div>
          <Div className="flex flex-col @md:items-end">
            <Span className="text-xs text-muted-foreground">
              {t("response.reimbursableTotal")}
            </Span>
            <Span className="text-lg font-semibold tabular-nums">
              {formatMoney(report.reimbursableTotal, report.currency, locale)}
            </Span>
          </Div>
        </Div>
      ) : null}
      {report && isAllowed && !done && children ? children(report) : null}
      <FormAlertWidget field={{}} />
      {done ? (
        <ResultBanner
          variant="success"
          title={doneTitle}
          message={doneMessage}
        />
      ) : !isAllowed ? (
        <ResultBanner
          variant="warning"
          title={t("errors.conflict.title")}
          message={t("widget.blocked")}
        />
      ) : consequence ? (
        <ResultBanner variant={tone} title={title} message={consequence} />
      ) : null}
    </AdminForm>
  );
}
