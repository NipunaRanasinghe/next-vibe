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
import { StatusPill } from "next-vibe/ui/components/status-pill";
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

import { scopedTranslation } from "../i18n";
import getDefinition, {
  type SalesOrderGetResponseOutput,
} from "./[orderId]/get/definition";
import { salesOrderStatus } from "./status";

/** Read the order an action page works on. */
export function useSalesOrder(orderId: string): {
  order: SalesOrderGetResponseOutput | undefined;
  loading: boolean;
} {
  const logger = useWidgetLogger();
  const user = useWidgetUser();
  const options = useMemo(
    () => ({
      read: {
        urlPathParams: { orderId },
        queryOptions: { enabled: orderId !== "" },
      },
    }),
    [orderId],
  );
  const read = useEndpoint(getDefinition, options, logger, user).read;
  const order = read?.data;
  return {
    order: order?.id === orderId ? order : undefined,
    loading: read.isLoading,
  };
}

/**
 * Shared page for sales order actions: names the order, its customer, total
 * and status, explains the consequence and offers the action.
 */
export function SalesOrderActionPage({
  orderId,
  title,
  consequence,
  tone = "info",
  allowed,
  blockedMessage,
  primaryAction,
  done,
  doneTitle,
  doneMessage,
  doneActions,
  children,
}: {
  orderId: string;
  title: string;
  consequence?: string;
  tone?: ResultBannerVariant;
  allowed: (order: SalesOrderGetResponseOutput) => boolean;
  blockedMessage: string;
  primaryAction: ReactNode;
  done: boolean;
  doneTitle: string;
  doneMessage: string;
  doneActions?: ReactNode;
  children?: (order: SalesOrderGetResponseOutput) => ReactNode;
}): JSX.Element {
  const navigation = useWidgetNavigation();
  const locale = useWidgetLocale();
  const { t } = scopedTranslation.scopedT(locale);
  const { order, loading } = useSalesOrder(orderId);

  const backToOrder = (): void => {
    if (navigation.canGoBack) {
      navigation.pop();
      return;
    }
    if (orderId) {
      navigation.push(getDefinition.GET, { urlPathParams: { orderId } });
    }
  };
  const status = order ? salesOrderStatus(order.status, t) : null;
  const isAllowed = order ? allowed(order) : true;

  return (
    <AdminForm
      title={title}
      description={
        order
          ? [order.orderNumber, order.partnerName].filter(Boolean).join(" · ")
          : undefined
      }
      backButton={
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={backToOrder}
          className="-ml-1 gap-1.5 self-start"
        >
          <ChevronLeft className="h-4 w-4" />
          {t("orderUpdate.widget.back")}
        </Button>
      }
      secondaryActions={done || !isAllowed ? doneActions : undefined}
      primaryAction={
        done || !isAllowed ? (
          <Button type="button" onClick={backToOrder}>
            {t("orderGet.widget.select")}
          </Button>
        ) : (
          primaryAction
        )
      }
    >
      {!order && loading ? <LoadingBlock /> : null}
      {order && status ? (
        <Div className="grid gap-4 rounded-sm border bg-card p-4 @md:grid-cols-[minmax(0,1fr)_auto]">
          <Div className="flex min-w-0 flex-wrap items-center gap-2">
            <Span className="font-semibold">{order.orderNumber}</Span>
            <StatusPill
              status={order.status}
              label={status.label}
              variant={status.variant}
            />
            <Span className="text-sm text-muted-foreground">
              {order.partnerName}
            </Span>
          </Div>
          <Div className="flex flex-col @md:items-end">
            <Span className="text-xs text-muted-foreground">
              {t("response.total")}
            </Span>
            <Span className="text-lg font-semibold tabular-nums">
              {formatMoney(order.total, order.currency, locale)}
            </Span>
          </Div>
        </Div>
      ) : null}
      {order && isAllowed && !done && children ? children(order) : null}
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
          message={blockedMessage}
        />
      ) : consequence ? (
        <ResultBanner variant={tone} title={title} message={consequence} />
      ) : null}
    </AdminForm>
  );
}
