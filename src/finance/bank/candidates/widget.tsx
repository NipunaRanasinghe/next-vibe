"use client";

import { Badge } from "next-vibe/ui/components/badge";
import { Button } from "next-vibe/ui/components/button";
import { Div, type DivRefObject } from "next-vibe/ui/components/div";
import { EmptyBlock } from "next-vibe/ui/components/empty-block";
import { Kbd } from "next-vibe/ui/components/kbd";
import { LoadingBlock } from "next-vibe/ui/components/loading-block";
import { ProgressBlock } from "next-vibe/ui/components/progress-block";
import { ResultBanner } from "next-vibe/ui/components/result-banner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "next-vibe/ui/components/select";
import { Span } from "next-vibe/ui/components/span";
import { P } from "next-vibe/ui/components/typography";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import { cn } from "next-vibe/unified-ui/_shared/cn";
import { formatDocDate } from "next-vibe/unified-ui/_shared/format-money";
import {
  useWidgetEndpointMutations,
  useWidgetForm,
  useWidgetIsInteractive,
  useWidgetLocale,
  useWidgetLogger,
  useWidgetNavigation,
  useWidgetOnSubmit,
  useWidgetResponseOnly,
  useWidgetTranslation,
  useWidgetUser,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { useApiMutation } from "next-vibe/unified-ui/hooks/use-api-mutation";
import { useEndpoint } from "next-vibe/unified-ui/hooks/use-endpoint";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { type JSX, useEffect, useMemo, useRef, useState } from "react";
import type { z } from "zod";

import accountsDefinition from "@/chart-of-accounts/account/list/definition";
import { AccountSubtype, AccountType } from "@/chart-of-accounts/enum";
import { pickOwnerDrawingAccount } from "@/chart-of-accounts/shared/owner-equity";

import listDefinition from "../list/definition";
import matchDefinition from "../match/definition";
import { BankPageHeader } from "../page-header";
import type { matchReasonSchema } from "../schemas";
import splitDefinition from "../split/definition";
import { formatStatementMoney } from "../statement-display";
import type definition from "./definition";
import type { BankCandidatesResponse } from "./definition";

type MatchReason = z.infer<typeof matchReasonSchema>;

export function BankCandidatesWidget(): JSX.Element {
  const data = useWidgetValue<typeof definition.GET>();
  const t = useWidgetTranslation<typeof definition.GET>();
  const { push } = useWidgetNavigation();
  const responseOnly = useWidgetResponseOnly();
  const interactive = useWidgetIsInteractive() && !responseOnly;
  const form = useWidgetForm<typeof definition.GET>();
  const companyId = form.watch("companyId");
  const lineId = form.watch("lineId");
  const read = useWidgetEndpointMutations()?.read;
  const loadingLine = Boolean(lineId && (read?.isLoading || read?.isFetching));

  const openBankLines = (): void => {
    void import("../list/definition").then(({ default: routes }) =>
      push(routes.GET, { data: { companyId } }),
    );
  };

  if (!data) {
    return (
      <WidgetShell layout="page">
        <BankPageHeader
          title={t("candidates.title")}
          subtitle={t("candidates.description")}
        />
        {loadingLine && <LoadingBlock message={t("ui.review")} />}
        {interactive && !loadingLine && (
          <EmptyBlock
            size="compact"
            className="rounded-lg border border-dashed"
            title={t("ui.pickLineTitle")}
            message={t("ui.pickLineHint")}
            action={{
              label: t("ui.listAction"),
              onClick: openBankLines,
              variant: "outline",
            }}
          />
        )}
        <FormAlertWidget field={{}} />
      </WidgetShell>
    );
  }

  return (
    <WidgetShell layout="page">
      <BankPageHeader
        title={t("candidates.title")}
        subtitle={t("candidates.description")}
      />
      <ReconcileLine data={data} interactive={interactive} />
    </WidgetShell>
  );
}

type Candidates = BankCandidatesResponse;
type Suggestion = {
  key: string;
  title: string;
  subtitle: string;
  amount?: string;
  reasons: readonly MatchReason[];
  confirm?:
    | { kind: "journal"; id: string }
    | { kind: "document"; type: "invoice" | "bill"; id: string };
};

/** The list filter of lines still waiting for a match. */
const openStatus: "open" | "matched" | "all" = "open";

/** One bank line at a time: the best match preselected with why, one key to confirm. */
function ReconcileLine({
  data,
  interactive,
}: {
  data: Candidates;
  interactive: boolean;
}): JSX.Element {
  const t = useWidgetTranslation<typeof definition.GET>();
  const locale = useWidgetLocale();
  const logger = useWidgetLogger();
  const user = useWidgetUser();
  const { push } = useWidgetNavigation();
  const form = useWidgetForm<typeof definition.GET>();
  const onSubmit = useWidgetOnSubmit();
  const { statementLine } = data;
  const companyId = data.selectedCompanyId;
  const accountId = statementLine.accountId;
  const matched = Boolean(data.matchedJournalLineId || data.matchedAt);
  const canAct = interactive && data.canMatch && !matched;
  const matchMutation = useApiMutation(matchDefinition.POST, logger, user);
  const splitMutation = useApiMutation(splitDefinition.POST, logger, user);
  const busy = matchMutation.isPending || splitMutation.isPending;
  const [error, setError] = useState<string>();
  const [skipped, setSkipped] = useState<string[]>([]);
  const [picked, setPicked] = useState<{ line: string; key: string }>();
  const [bookTo, setBookTo] = useState<string>();
  const queueOptions = useMemo(
    () => ({
      read: {
        initialState: {
          companyId,
          accountId,
          status: openStatus,
          page: 1,
        },
        queryOptions: { enabled: interactive && Boolean(accountId) },
        formOptions: { persistForm: false },
      },
    }),
    [companyId, accountId, interactive],
  );
  const queue = useEndpoint(listDefinition, queueOptions, logger, user).read;
  const accountOptions = useMemo(
    () => ({
      read: {
        initialState: { companyId, postableOnly: true, page: 1, pageSize: 200 },
        queryOptions: { enabled: canAct },
        formOptions: { persistForm: false },
      },
    }),
    [companyId, canAct],
  );
  const ledger = useEndpoint(
    accountsDefinition,
    accountOptions,
    logger,
    user,
  ).read;
  const bookable = (ledger?.data?.accounts ?? []).filter(
    (row) =>
      row.companyId === companyId &&
      row.isActive &&
      row.isPostable &&
      row.id !== accountId &&
      row.subtype !== AccountSubtype.BANK,
  );
  const drawing = pickOwnerDrawingAccount(bookable);
  const statementCounts = queue?.data?.statementCounts;
  const accountStatus = queue?.data?.reconciliationStatus;
  const total = statementCounts?.total ?? accountStatus?.totalLines ?? 0;
  const done = statementCounts?.matched ?? accountStatus?.matchedLines ?? 0;
  const next = (queue?.data?.lines ?? []).find(
    (line) => line.id !== statementLine.id && !skipped.includes(line.id),
  );
  const amount = formatStatementMoney(
    statementLine.amount,
    statementLine.currency,
    locale,
  );
  const outgoing = Number(statementLine.amount) < 0;
  const suggestions: Suggestion[] = [
    ...data.matches.map((row): Suggestion => ({
      key: `journal-${row.id}`,
      title: `${row.entryNumber} · ${row.description}`,
      subtitle: formatDocDate(row.journalDate, locale),
      reasons: row.reasons ?? (row.kind === "exact" ? ["amount"] : []),
      confirm: { kind: "journal", id: row.id },
    })),
    ...(data.documentCandidates ?? []).map((doc): Suggestion => ({
      key: `${doc.documentType}-${doc.id}`,
      title: `${t(`split.types.${doc.documentType}`)} ${doc.documentNumber}`,
      subtitle: doc.counterpartyName,
      amount: formatStatementMoney(doc.openAmount, doc.currency, locale),
      reasons: doc.reasons ?? [],
      confirm: (doc.reasons ?? []).includes("amount")
        ? {
            kind: "document",
            type: doc.documentType,
            id: doc.id,
          }
        : undefined,
    })),
  ];
  const selectedKey =
    picked?.line === statementLine.id ? picked.key : suggestions[0]?.key;
  const selected = suggestions.find(({ key }) => key === selectedKey);
  const card = useRef<DivRefObject>(null);
  const currentLineId = statementLine.id;
  // Each new line takes the keyboard, so Enter confirms without a click.
  useEffect(() => {
    if (currentLineId) {
      card.current?.focus?.();
    }
  }, [currentLineId]);

  const goTo = (lineId: string | undefined): void => {
    setError(undefined);
    if (!lineId) {
      return;
    }
    form.setValue("lineId", lineId, { shouldDirty: true });
    onSubmit?.();
  };
  const settle = async (
    result: { success: true } | { success: false; message: string },
  ): Promise<void> => {
    if (!result.success) {
      setError(result.message);
      return;
    }
    await queue?.refetch();
    if (next) {
      goTo(next.id);
    } else {
      onSubmit?.();
    }
  };
  const confirm = async (): Promise<void> => {
    if (!canAct || busy || !selected?.confirm) {
      return;
    }
    const target = selected.confirm;
    await settle(
      target.kind === "journal"
        ? await matchMutation.mutateAsync({
            requestData: {
              companyId,
              lineId: statementLine.id,
              journalLineId: target.id,
              confirm: true,
            },
          })
        : await splitMutation.mutateAsync({
            requestData: {
              companyId,
              lineId: statementLine.id,
              confirm: true,
              allocations: [
                {
                  targetType: target.type,
                  targetId: target.id,
                  amount: statementLine.amount,
                },
              ],
            },
          }),
    );
  };
  const book = async (
    targetId: string | undefined,
    privateUse: boolean,
  ): Promise<void> => {
    if (!canAct || busy || !targetId) {
      return;
    }
    await settle(
      await splitMutation.mutateAsync({
        requestData: {
          companyId,
          lineId: statementLine.id,
          confirm: true,
          allocations: [
            {
              targetType: "account",
              targetId,
              amount: statementLine.amount,
              description: privateUse
                ? t("reconcile.privateDescription")
                : (statementLine.counterparty ?? undefined),
            },
          ],
        },
      }),
    );
  };
  const openSplit = (): void => {
    void import("../split/definition").then(({ default: routes }) =>
      push(routes.POST, {
        renderInModal: false,
        popNavigationOnSuccess: 1,
        data: { companyId, lineId: statementLine.id },
      }),
    );
  };
  const draftBill = (): void => {
    void import("../followup/definition").then(({ default: routes }) =>
      push(routes.POST, {
        data: {
          companyId,
          lineId: statementLine.id,
          action: "draft",
        },
      }),
    );
  };
  const release = (): void => {
    void import("../followup/definition").then(({ default: routes }) =>
      push(routes.POST, {
        data: {
          companyId,
          lineId: statementLine.id,
          action: "release",
          expectedJournalLineId: data.matchedJournalLineId ?? undefined,
          expectedMatchedAt: data.matchedAt ?? undefined,
        },
      }),
    );
  };
  const createDrawingAccount = (): void => {
    void import("@/chart-of-accounts/account/create/definition").then((m) =>
      push(m.default.POST, {
        renderInModal: true,
        popNavigationOnSuccess: 1,
        onSuccessCallback: () => {
          void ledger?.refetch();
        },
        data: {
          companyId,
          type: AccountType.EQUITY,
          subtype: AccountSubtype.OTHER,
          name: t("reconcile.ownerDrawings"),
        },
      }),
    );
  };
  const skip = (): void => {
    setSkipped((ids) => [...ids, statementLine.id]);
    goTo(next?.id);
  };
  const move = (step: number): void => {
    const index = suggestions.findIndex(({ key }) => key === selectedKey);
    const target = suggestions[index + step];
    if (target) {
      setPicked({ line: statementLine.id, key: target.key });
    }
  };

  return (
    <Div className="flex min-w-0 flex-col gap-4">
      {accountId && total > 0 && (
        <Div className="flex flex-col gap-2">
          <Div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <Span className="tabular-nums">
              {t("reconcile.progress", { done, total })}
            </Span>
            {interactive && (
              <Button
                type="button"
                variant="link"
                className="h-auto px-0"
                onClick={() =>
                  push(listDefinition.GET, {
                    data: { companyId, accountId, status: "open" },
                  })
                }
              >
                {t("reconcile.list")}
              </Button>
            )}
          </Div>
          <ProgressBlock
            value={done}
            max={total}
            showPercentage={false}
            variant={done >= total ? "success" : "default"}
          />
        </Div>
      )}
      <Div
        ref={card}
        tabIndex={canAct ? 0 : undefined}
        data-reconcile-line={statementLine.id}
        aria-keyshortcuts={
          canAct ? "Enter ArrowUp ArrowDown A P S N" : undefined
        }
        onKeyDown={(event) => {
          if (
            !canAct ||
            event.target.closest?.(
              "input, textarea, select, button, [role='combobox'], [role='option']",
            ) ||
            event.ctrlKey ||
            event.metaKey ||
            event.altKey
          ) {
            return;
          }
          const key = event.key.toLowerCase();
          const actions: Record<string, () => void> = {
            enter: () => void confirm(),
            arrowdown: () => move(1),
            arrowup: () => move(-1),
            p: () => void book(drawing?.id, true),
            s: openSplit,
            n: skip,
          };
          const action = actions[key];
          if (action) {
            event.preventDefault();
            action();
          }
        }}
        className="flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring @md:p-6"
      >
        <Div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
          <Div className="min-w-0 space-y-1">
            <P className="text-lg font-semibold break-words">
              {statementLine.counterparty ||
                statementLine.description ||
                t("fields.line")}
            </P>
            {statementLine.description &&
              statementLine.description !== statementLine.counterparty && (
                <P className="break-words text-sm text-muted-foreground">
                  {statementLine.description}
                </P>
              )}
            <P className="text-xs text-muted-foreground">
              {formatDocDate(statementLine.bookedDate, locale)}
            </P>
          </Div>
          <P
            className={cn(
              "text-2xl font-semibold tabular-nums",
              !outgoing && "text-success",
            )}
          >
            {amount}
          </P>
        </Div>
        {matched ? (
          <Div className="flex flex-col gap-3">
            <ResultBanner variant="success" title={t("ui.alreadyMatched")} />
            {data.splits && data.splits.length > 0 && (
              <Div className="flex flex-col gap-1">
                {data.splits.map((split) => (
                  <Div
                    key={split.id}
                    className="flex justify-between gap-3 text-sm"
                  >
                    <Span className="min-w-0 truncate">
                      {`${t(`split.types.${split.targetType}`)} · ${split.description ?? ""}`}
                    </Span>
                    <Span className="tabular-nums">
                      {formatStatementMoney(
                        split.amount,
                        statementLine.currency,
                        locale,
                      )}
                    </Span>
                  </Div>
                ))}
              </Div>
            )}
            {interactive && (
              <Div className="flex flex-wrap gap-2">
                {next ? (
                  <Button type="button" onClick={() => goTo(next.id)}>
                    {t("reconcile.nextLine")}
                  </Button>
                ) : (
                  total > 0 &&
                  done >= total && (
                    <P className="text-sm text-success">
                      {t("reconcile.allDone")}
                    </P>
                  )
                )}
                {data.canMatch && (
                  <Button type="button" variant="outline" onClick={release}>
                    {t("adjustment.release")}
                  </Button>
                )}
              </Div>
            )}
          </Div>
        ) : (
          <>
            <Div className="flex flex-col gap-2">
              <P
                className={cn(
                  "text-sm",
                  suggestions.length
                    ? "font-medium"
                    : "rounded-lg border border-dashed p-3 text-muted-foreground",
                )}
              >
                {suggestions.length
                  ? t("reconcile.suggested")
                  : t("reconcile.noSuggestionHint")}
              </P>
              <Div className="flex flex-col gap-2">
                {suggestions.slice(0, 6).map((row) => {
                  const active = row.key === selectedKey;
                  return (
                    <Button
                      key={row.key}
                      type="button"
                      aria-pressed={active}
                      variant="outline"
                      disabled={!canAct}
                      className={cn(
                        "h-auto min-h-11 flex-col items-stretch gap-1 whitespace-normal p-3 text-start",
                        active &&
                          "border-primary bg-primary/5 ring-1 ring-primary",
                      )}
                      onClick={() =>
                        setPicked({ line: statementLine.id, key: row.key })
                      }
                    >
                      <Span className="flex min-w-0 justify-between gap-3">
                        <Span className="min-w-0 font-medium break-words">
                          {row.title}
                        </Span>
                        {row.amount && (
                          <Span className="shrink-0 tabular-nums">
                            {row.amount}
                          </Span>
                        )}
                      </Span>
                      <Span className="text-xs text-muted-foreground">
                        {row.subtitle}
                      </Span>
                      {row.reasons.length > 0 && (
                        <Span className="flex flex-wrap gap-1">
                          {row.reasons.map((reason) => (
                            <Badge key={reason} variant="success">
                              {t(`reconcile.reasons.${reason}`)}
                            </Badge>
                          ))}
                        </Span>
                      )}
                    </Button>
                  );
                })}
              </Div>
            </Div>
            {error && <P className="text-sm text-destructive">{error}</P>}
            {canAct && (
              <Div className="flex flex-col gap-3">
                <Div className="flex flex-wrap gap-2">
                  {suggestions.length > 0 && (
                    <Button
                      type="button"
                      className="min-h-11"
                      disabled={busy || !selected?.confirm}
                      onClick={() => void confirm()}
                    >
                      {t("reconcile.confirm")}
                      <Kbd className="ms-2 rounded border border-current/30 px-1.5 text-xs">
                        {t("reconcile.enterKey")}
                      </Kbd>
                    </Button>
                  )}
                  {selected && !selected.confirm && (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      onClick={openSplit}
                    >
                      {t("split.openAction")}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    className="min-h-11"
                    disabled={busy || !next}
                    onClick={skip}
                  >
                    {t("reconcile.skip")}
                    <Kbd className="ms-2 rounded border px-1.5 text-xs">N</Kbd>
                  </Button>
                </Div>
                <Div className="flex flex-col gap-2 border-t pt-3">
                  <P className="text-sm font-medium">
                    {t("reconcile.otherwise")}
                  </P>
                  <Div className="flex flex-wrap items-center gap-2">
                    <Select value={bookTo ?? ""} onValueChange={setBookTo}>
                      <SelectTrigger
                        aria-label={t("reconcile.bookTo")}
                        className="min-h-11 w-full @md:w-72"
                      >
                        <SelectValue placeholder={t("reconcile.bookTo")} />
                      </SelectTrigger>
                      <SelectContent>
                        {bookable.map((row) => (
                          <SelectItem key={row.id} value={row.id}>
                            {`${row.code} · ${row.name}`}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      disabled={busy || !bookTo}
                      onClick={() => void book(bookTo, false)}
                    >
                      {t("reconcile.book")}
                    </Button>
                  </Div>
                  <Div className="flex flex-wrap gap-2">
                    {drawing ? (
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-11"
                        disabled={busy}
                        onClick={() => void book(drawing.id, true)}
                      >
                        {t("reconcile.private", { account: drawing.name })}
                        <Kbd className="ms-2 rounded border px-1.5 text-xs">
                          P
                        </Kbd>
                      </Button>
                    ) : (
                      ledger?.data && (
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11"
                          onClick={createDrawingAccount}
                        >
                          {t("reconcile.createDrawing")}
                        </Button>
                      )
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      onClick={openSplit}
                    >
                      {t("split.openAction")}
                      <Kbd className="ms-2 rounded border px-1.5 text-xs">
                        S
                      </Kbd>
                    </Button>
                    {outgoing && !statementLine.supplierBillId && (
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-11"
                        onClick={draftBill}
                      >
                        {t("adjustment.draft")}
                      </Button>
                    )}
                  </Div>
                </Div>
                <P className="text-xs text-muted-foreground">
                  {t("reconcile.keys")}
                </P>
              </Div>
            )}
          </>
        )}
      </Div>
      <FormAlertWidget field={{}} />
    </Div>
  );
}
