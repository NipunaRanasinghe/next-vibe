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

import getDefinition, {
  type VendorCreditGetResponseOutput,
} from "./[creditNoteId]/get/definition";
import { scopedTranslation } from "./i18n";
import { vendorCreditStatus } from "./status";

/** Read the credit note an action page works on. */
export function useVendorCredit(creditNoteId: string): {
  note: VendorCreditGetResponseOutput | undefined;
  loading: boolean;
} {
  const logger = useWidgetLogger();
  const user = useWidgetUser();
  const options = useMemo(
    () => ({
      read: {
        urlPathParams: { creditNoteId },
        queryOptions: { enabled: creditNoteId !== "" },
      },
    }),
    [creditNoteId],
  );
  const read = useEndpoint(getDefinition, options, logger, user).read;
  const note = read?.data;
  return {
    note: note?.id === creditNoteId ? note : undefined,
    loading: read?.isLoading,
  };
}

/**
 * Shared page for credit note actions: names the note, supplier, total,
 * remaining credit and status, explains the consequence, offers the action.
 */
export function VendorCreditActionPage({
  creditNoteId,
  title,
  consequence,
  tone = "info",
  allowed,
  blockedMessage,
  primaryAction,
  done,
  doneTitle,
  doneMessage,
  children,
}: {
  creditNoteId: string;
  title: string;
  consequence?: string;
  tone?: ResultBannerVariant;
  allowed: (note: VendorCreditGetResponseOutput) => boolean;
  blockedMessage: string;
  primaryAction: ReactNode;
  done: boolean;
  doneTitle: string;
  doneMessage: string;
  children?: (note: VendorCreditGetResponseOutput) => ReactNode;
}): JSX.Element {
  const navigation = useWidgetNavigation();
  const locale = useWidgetLocale();
  const { t } = scopedTranslation.scopedT(locale);
  const { note, loading } = useVendorCredit(creditNoteId);

  const backToNote = (): void => {
    if (navigation.canGoBack) {
      navigation.pop();
      return;
    }
    if (creditNoteId) {
      navigation.push(getDefinition.GET, { urlPathParams: { creditNoteId } });
    }
  };
  const status = note ? vendorCreditStatus(note.status, t) : null;
  const isAllowed = note ? allowed(note) : true;

  return (
    <AdminForm
      title={title}
      description={
        note
          ? [note.creditNoteNumber, note.supplierName].join(" · ")
          : undefined
      }
      backButton={
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={backToNote}
          className="-ml-1 gap-1.5 self-start"
        >
          <ChevronLeft className="h-4 w-4" />
          {t("get.widget.back")}
        </Button>
      }
      primaryAction={
        done || !isAllowed ? (
          <Button type="button" onClick={backToNote}>
            {t("get.widget.select")}
          </Button>
        ) : (
          primaryAction
        )
      }
    >
      {!note && loading ? <LoadingBlock /> : null}
      {note && status ? (
        <Div className="grid gap-4 rounded-sm border bg-card p-4 @md:grid-cols-[minmax(0,1fr)_auto_auto]">
          <Div className="flex min-w-0 flex-wrap items-center gap-2">
            <Span className="font-semibold">{note.creditNoteNumber}</Span>
            <StatusPill
              status={note.status}
              label={status.label}
              variant={status.variant}
            />
            <Span className="text-sm text-muted-foreground">
              {note.supplierName}
            </Span>
          </Div>
          <Div className="flex flex-col @md:items-end">
            <Span className="text-xs text-muted-foreground">
              {t("response.total")}
            </Span>
            <Span className="text-lg font-semibold tabular-nums">
              {formatMoney(note.total, note.currency, locale)}
            </Span>
          </Div>
          <Div className="flex flex-col @md:items-end">
            <Span className="text-xs text-muted-foreground">
              {t("response.remaining")}
            </Span>
            <Span className="text-lg font-semibold tabular-nums">
              {formatMoney(note.remaining, note.currency, locale)}
            </Span>
          </Div>
        </Div>
      ) : null}
      {note && isAllowed && !done && children ? children(note) : null}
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
