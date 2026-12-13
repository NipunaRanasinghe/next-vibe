"use client";

import { Button } from "next-vibe/ui/components/button";
import { Checkbox } from "next-vibe/ui/components/checkbox";
import { Div, type DivRefObject } from "next-vibe/ui/components/div";
import { EmptyBlock } from "next-vibe/ui/components/empty-block";
import { Input } from "next-vibe/ui/components/input";
import { Kbd } from "next-vibe/ui/components/kbd";
import { Label } from "next-vibe/ui/components/label";
import { ProgressBlock } from "next-vibe/ui/components/progress-block";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "next-vibe/ui/components/select";
import { Span } from "next-vibe/ui/components/span";
import { P } from "next-vibe/ui/components/typography";
import { WidgetHeader } from "next-vibe/ui/components/widget-header";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import { cn } from "next-vibe/unified-ui/_shared/cn";
import {
  formatDocDate,
  formatMoney,
} from "next-vibe/unified-ui/_shared/format-money";
import {
  useWidgetEndpointMutations,
  useWidgetForm,
  useWidgetIsInteractive,
  useWidgetLocale,
  useWidgetLogger,
  useWidgetNavigation,
  useWidgetTranslation,
  useWidgetUser,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { useApiMutation } from "next-vibe/unified-ui/hooks/use-api-mutation";
import { useEndpoint } from "next-vibe/unified-ui/hooks/use-endpoint";
import { BooleanFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/boolean-field/widget";
import { NumberFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/number-field/widget";
import { SelectFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/select-field/widget";
import { TextFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/text-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import {
  type JSX,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { z } from "zod";

import { scopedTranslation as feedTranslation } from "../i18n";
import definitions from "./definition";
import { MAX_PRIVACY_RULES } from "./rules";

const policyOnly = { PATCH: definitions.PATCH };
const RULES_PER_PAGE = 25;
const pickedSupplierNames = new Map<string, string>();

type Review = (typeof definitions.GET.types.ResponseOutput)["reviews"][number];

/** Text fields keep their letters; shortcuts only apply on the card itself. */
/** Keys of the review card, as aria-keyshortcuts names them. */
const reviewKeys = ["B", "P", "L"].join(" ");

const textFields =
  "input, textarea, select, [role='combobox'], [contenteditable='true']";

/**
 * One movement at a time, like a reconciliation screen: the owner decides business or private
 * (or later) with one key, and can remember a shorter descriptor (e.g. "UAI") for a supplier so
 * the next statement sorts and matches itself.
 */
function ReviewQueue({
  connectionId,
  companyId,
  reviews,
  pendingCount,
  onDecided,
}: {
  connectionId: string;
  companyId?: string;
  reviews: Review[];
  pendingCount: number;
  onDecided: () => Promise<void>;
}): JSX.Element {
  const t = useWidgetTranslation<typeof definitions.GET>();
  const locale = useWidgetLocale();
  const logger = useWidgetLogger();
  const user = useWidgetUser();
  const { push } = useWidgetNavigation();
  const decide = useApiMutation(definitions.POST, logger, user);
  const rememberId = useId();
  const [later, setLater] = useState<string[]>([]);
  const [decided, setDecided] = useState(0);
  const [last, setLast] = useState<{
    name: string;
    result: "business" | "private";
    ruleSaved?: boolean;
    autoMatched?: boolean;
  }>();
  const [error, setError] = useState<string>();
  const queue = useMemo(() => {
    const open = reviews.filter(({ state }) => state === "review");
    return [
      ...open.filter(({ identity }) => !later.includes(identity)),
      ...open.filter(({ identity }) => later.includes(identity)),
    ];
  }, [reviews, later]);
  const current = queue[0];
  const [draft, setDraft] = useState<{
    identity: string;
    remember: boolean;
    literal: string;
    supplier?: { id: string; name: string };
  }>();
  const defaults = current
    ? {
        identity: current.identity,
        remember: Boolean(current.supplier),
        literal: (current.counterparty || current.description || "").slice(
          0,
          200,
        ),
        supplier: current.supplier,
      }
    : undefined;
  const choice = draft?.identity === current?.identity ? draft : defaults;
  const card = useRef<DivRefObject>(null);
  const currentIdentity = current?.identity;
  // The next transaction takes the keyboard as soon as it appears.
  useEffect(() => {
    if (currentIdentity) {
      card.current?.focus?.();
    }
  }, [currentIdentity]);
  const total = decided + pendingCount;
  const run = async (disposition: "business" | "private"): Promise<void> => {
    if (!current || !choice || decide.isPending) {
      return;
    }
    setError(undefined);
    const literal = choice.literal.trim();
    const remember = choice.remember && literal.length >= 3;
    const whole = literal === (current.counterparty ?? "").trim();
    const result = await decide.mutateAsync({
      requestData: {
        connectionId,
        identity: current.identity,
        disposition,
        always: remember,
        ruleLiteral: remember && !whole ? literal : undefined,
        supplierId:
          disposition === "business" && remember
            ? choice.supplier?.id
            : undefined,
      },
    });
    if (!result.success) {
      setError(result.message);
      return;
    }
    setDecided((count) => count + 1);
    setLast({
      name: current.counterparty || current.description || "",
      result: result.data.result,
      ruleSaved: remember ? result.data.ruleSaved : undefined,
      autoMatched: result.data.autoMatched,
    });
    await onDecided();
  };
  const skip = (): void => {
    if (current) {
      setLater((ids) => [
        ...ids.filter((id) => id !== current.identity),
        current.identity,
      ]);
    }
  };
  const pickSupplier = (): void => {
    if (!companyId || !choice) {
      return;
    }
    void import("@/purchasing/vendor/list/definition").then(
      ({ default: vendor }) =>
        push(vendor.GET, {
          data: { companyId },
          renderInModal: true,
          pickerCallback: (picked) => {
            const selection = z
              .object({ id: z.uuid(), name: z.string() })
              .safeParse(picked);
            if (selection.success) {
              setDraft({ ...choice, remember: true, supplier: selection.data });
            }
          },
        }),
    );
  };
  return (
    <Div className="flex min-w-0 flex-col gap-3">
      <Div className="flex flex-wrap items-end justify-between gap-2">
        <WidgetHeader size="section" title={t("inbox")} />
        <P className="text-sm tabular-nums text-muted-foreground">
          {t("progress", { done: decided, total })}
        </P>
      </Div>
      <ProgressBlock
        value={decided}
        max={Math.max(total, 1)}
        showPercentage={false}
        variant={queue.length ? "default" : "success"}
      />
      {last && (
        <Div
          aria-live="polite"
          data-review-status
          className="text-sm text-success"
        >
          {[
            t(last.result === "business" ? "sentToBooks" : "keptPrivate", {
              name: last.name,
            }),
            last.ruleSaved === true
              ? t("ruleSaved")
              : last.ruleSaved === false
                ? t("ruleFailed")
                : undefined,
            last.autoMatched ? t("matchedBill") : undefined,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Div>
      )}
      {!current || !choice ? (
        <EmptyBlock
          size="compact"
          className="rounded-xl border bg-card"
          title={t("inboxDone")}
          message={t("inboxDoneHint")}
        />
      ) : (
        <Div
          ref={card}
          tabIndex={0}
          data-review-card={current.identity}
          aria-keyshortcuts={reviewKeys}
          onKeyDown={(event) => {
            if (
              event.target.closest?.(textFields) ||
              event.ctrlKey ||
              event.metaKey ||
              event.altKey
            ) {
              return;
            }
            const key = event.key.toLowerCase();
            if (key === "b" || key === "p" || key === "l") {
              event.preventDefault();
              if (key === "l") {
                skip();
              } else {
                void run(key === "b" ? "business" : "private");
              }
            }
          }}
          className="flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring @md:p-6"
        >
          <Div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
            <Div className="min-w-0 space-y-1">
              <P className="text-lg font-semibold break-words">
                {current.counterparty || current.description || t("unnamed")}
              </P>
              {current.description &&
                current.description !== current.counterparty && (
                  <P className="break-words text-sm text-muted-foreground">
                    {current.description}
                  </P>
                )}
              <P className="text-xs text-muted-foreground">
                {`${formatDocDate(current.date, locale)} · ${t("expires", {
                  date: formatDocDate(current.expires.slice(0, 10), locale),
                })}`}
              </P>
            </Div>
            <P
              className={cn(
                "text-2xl font-semibold tabular-nums",
                Number(current.amount) > 0 && "text-success",
              )}
            >
              {formatMoney(current.amount, current.currency, locale)}
            </P>
          </Div>
          <Div className="flex flex-col gap-3 rounded-lg bg-muted/40 p-3">
            <Div className="flex items-center gap-2">
              <Checkbox
                id={rememberId}
                checked={choice.remember}
                onCheckedChange={(remember) =>
                  setDraft({ ...choice, remember })
                }
              />
              <Label htmlFor={rememberId}>{t("remember")}</Label>
            </Div>
            {choice.remember && (
              <Div className="grid gap-3 @md:grid-cols-2">
                <Div className="space-y-1">
                  <Label htmlFor={`${rememberId}-literal`}>
                    {t("ruleLiteral")}
                  </Label>
                  <Input
                    id={`${rememberId}-literal`}
                    className="min-h-11"
                    value={choice.literal}
                    onChangeText={(literal) => setDraft({ ...choice, literal })}
                  />
                  <P className="text-xs text-muted-foreground">
                    {t("ruleLiteralHint")}
                  </P>
                </Div>
                <Div className="space-y-1">
                  <P className="text-sm font-medium">{t("ruleSupplier")}</P>
                  <Div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      disabled={!companyId}
                      onClick={pickSupplier}
                    >
                      {choice.supplier?.name ?? t("chooseSupplier")}
                    </Button>
                    {choice.supplier && (
                      <Button
                        type="button"
                        variant="ghost"
                        className="min-h-11"
                        onClick={() =>
                          setDraft({ ...choice, supplier: undefined })
                        }
                      >
                        {t("clearSupplier")}
                      </Button>
                    )}
                  </Div>
                  {current.supplier?.id === choice.supplier?.id &&
                    choice.supplier && (
                      <P className="text-xs text-muted-foreground">
                        {t("supplierSuggested")}
                      </P>
                    )}
                </Div>
              </Div>
            )}
          </Div>
          {error && <P className="text-sm text-destructive">{error}</P>}
          <Div className="grid grid-cols-1 gap-2 @sm:grid-cols-3">
            <Button
              type="button"
              className="min-h-11 justify-between"
              disabled={decide.isPending}
              onClick={() => void run("business")}
            >
              {t("businessAction")}
              <Kbd className="ms-2 rounded border border-current/30 px-1.5 text-xs">
                B
              </Kbd>
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 justify-between"
              disabled={decide.isPending}
              onClick={() => void run("private")}
            >
              {t("privateAction")}
              <Kbd className="ms-2 rounded border px-1.5 text-xs">P</Kbd>
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="min-h-11 justify-between"
              disabled={decide.isPending || queue.length < 2}
              onClick={skip}
            >
              {t("laterAction")}
              <Kbd className="ms-2 rounded border px-1.5 text-xs">L</Kbd>
            </Button>
          </Div>
        </Div>
      )}
      {queue.length > 1 && (
        <Div className="flex min-w-0 flex-col gap-1">
          <P className="text-sm font-medium">
            {t("upNext", { count: queue.length - 1 })}
          </P>
          {queue.slice(1, 6).map((row) => (
            <Button
              key={row.identity}
              type="button"
              variant="ghost"
              className="h-auto min-h-11 justify-between gap-3 whitespace-normal text-start"
              onClick={() =>
                setLater((ids) => [
                  ...ids.filter((id) => id !== row.identity),
                  ...queue
                    .slice(0, queue.indexOf(row))
                    .map(({ identity }) => identity),
                ])
              }
            >
              <Span className="min-w-0 truncate">
                {row.counterparty || row.description || t("unnamed")}
              </Span>
              <Span className="shrink-0 tabular-nums">
                {formatMoney(row.amount, row.currency, locale)}
              </Span>
            </Button>
          ))}
        </Div>
      )}
      {reviews.some(({ state }) => state === "approving") && (
        <P className="text-sm text-muted-foreground">{t("approving")}</P>
      )}
    </Div>
  );
}

export function PrivacyInbox(): JSX.Element {
  const t = useWidgetTranslation<typeof definitions.GET>();
  const locale = useWidgetLocale();
  const logger = useWidgetLogger();
  const user = useWidgetUser();
  const data = useWidgetValue<typeof definitions.GET>();
  const form = useWidgetForm<typeof definitions.GET>();
  const mutations = useWidgetEndpointMutations();
  const { push } = useWidgetNavigation();
  const interactive = useWidgetIsInteractive();
  const { update } = useEndpoint(
    policyOnly,
    {
      update: {
        formOptions: { persistForm: false },
        mutationOptions: {
          onSuccess: () => {
            void mutations?.read?.refetch();
          },
        },
      },
    },
    logger,
    user,
  );
  const scope = data?.connectionIdSelected;
  const feedT = feedTranslation.scopedT(locale).t;
  const [ruleQuery, setRuleQuery] = useState("");
  const [rulePage, setRulePage] = useState(0);
  const rules = data?.rules;
  const matchingRules = useMemo(() => {
    const query = ruleQuery.trim().toLowerCase();
    return (rules ?? []).filter(
      (rule) => !query || rule.literal.toLowerCase().includes(query),
    );
  }, [rules, ruleQuery]);
  const rulePages = Math.max(
    1,
    Math.ceil(matchingRules.length / RULES_PER_PAGE),
  );
  const shownRulePage = Math.min(rulePage, rulePages - 1);
  const shownRules = matchingRules.slice(
    shownRulePage * RULES_PER_PAGE,
    (shownRulePage + 1) * RULES_PER_PAGE,
  );
  const mode = data?.mode ?? "mixed";
  const refetch = useCallback(async (): Promise<void> => {
    await mutations?.read?.refetch();
  }, [mutations]);
  return (
    <WidgetShell layout="page">
      <WidgetHeader
        size="page"
        title={t("title")}
        subtitle={t("description")}
      />
      <FormAlertWidget field={{}} />
      {interactive && (data?.connections.length ?? 0) > 1 && (
        <Div className="max-w-md">
          <Select<string>
            value={form?.watch("connectionId") ?? scope}
            onValueChange={(connectionId) =>
              form?.setValue("connectionId", connectionId, {
                shouldDirty: true,
              })
            }
          >
            <SelectTrigger aria-label={t("connection")}>
              <SelectValue placeholder={t("connection")} />
            </SelectTrigger>
            <SelectContent>
              {data?.connections.map(({ id, bank }) => (
                <SelectItem key={id} value={id}>
                  {bank}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Div>
      )}
      {!scope ? (
        <EmptyBlock title={t("selectConnection")} />
      ) : (
        <Div className="grid min-w-0 max-w-3xl gap-6">
          {interactive ? (
            <ReviewQueue
              connectionId={scope}
              companyId={data?.companyId}
              reviews={data?.reviews ?? []}
              pendingCount={
                data?.pendingCount ??
                (data?.reviews ?? []).filter(({ state }) => state === "review")
                  .length
              }
              onDecided={refetch}
            />
          ) : (
            data?.reviews.map((row) => (
              <P key={row.identity}>
                {`${formatDocDate(row.date, locale)} · ${row.counterparty ?? ""} · ${formatMoney(row.amount, row.currency, locale)}`}
              </P>
            ))
          )}
          <Div className="min-w-0 space-y-3 rounded-xl border bg-card p-4">
            <WidgetHeader size="section" title={t("policy")} />
            <P className="text-sm text-muted-foreground">
              {t(`modes.${mode}`)}
            </P>
            {interactive && (
              <Div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    push(definitions.PATCH, {
                      renderInModal: true,
                      popNavigationOnSuccess: 1,
                      onSuccessCallback: () => {
                        void mutations?.read?.refetch();
                      },
                      data: {
                        connectionId: scope,
                        operation: "policy",
                        mode,
                        retentionDays: data?.retentionDays ?? 30,
                      },
                    })
                  }
                >
                  {t("editPolicy")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    push(definitions.PATCH, {
                      renderInModal: true,
                      popNavigationOnSuccess: 1,
                      onSuccessCallback: () => {
                        void mutations?.read?.refetch();
                      },
                      data: {
                        connectionId: scope,
                        companyId: data?.companyId,
                        operation: "set",
                        field: "counterparty",
                        match: "equals",
                        result: "business",
                      },
                    })
                  }
                >
                  {t("editRule")}
                </Button>
              </Div>
            )}
            {!!data?.rules.length && (
              <Div className="space-y-2 border-t pt-3">
                <Div className="flex flex-wrap items-center justify-between gap-2">
                  <P className="font-semibold">{t("rules")}</P>
                  <P className="text-sm text-muted-foreground">
                    {t("rulesUsed", {
                      count: data.rules.length,
                      max: MAX_PRIVACY_RULES,
                    })}
                  </P>
                </Div>
                {data.rules.length > RULES_PER_PAGE && (
                  <Input
                    value={ruleQuery}
                    placeholder={t("rulesSearch")}
                    aria-label={t("rulesSearch")}
                    onChange={(event) => {
                      setRuleQuery(event.target.value);
                      setRulePage(0);
                    }}
                  />
                )}
                {shownRules.map((rule) => {
                  const supplier = data.ruleSuppliers?.find(
                    ({ id }) => id === rule.supplierId,
                  );
                  return (
                    <Div
                      key={JSON.stringify(rule)}
                      className="flex flex-wrap items-center justify-between gap-2 text-sm"
                    >
                      <P className="break-all">
                        {`${t(`ruleFields.${rule.field}`)} · ${t(`matches.${rule.match}`)} ${rule.literal} · ${t(`outcomes.${rule.result}`)}`}
                      </P>
                      {supplier && supplier.name !== rule.literal && (
                        <P className="text-muted-foreground">{supplier.name}</P>
                      )}
                      {interactive && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={update.isSubmitting}
                          onClick={() =>
                            void update.submit({
                              connectionId: scope,
                              operation: "remove",
                              ...rule,
                            })
                          }
                        >
                          {t("operations.remove")}
                        </Button>
                      )}
                    </Div>
                  );
                })}
                {rulePages > 1 && (
                  <Div className="flex flex-wrap items-center justify-between gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={shownRulePage === 0}
                      onClick={() => setRulePage(shownRulePage - 1)}
                    >
                      {t("rulesPrevious")}
                    </Button>
                    <P className="text-sm text-muted-foreground">
                      {t("rulesPage", {
                        page: shownRulePage + 1,
                        pages: rulePages,
                      })}
                    </P>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={shownRulePage >= rulePages - 1}
                      onClick={() => setRulePage(shownRulePage + 1)}
                    >
                      {t("rulesNext")}
                    </Button>
                  </Div>
                )}
              </Div>
            )}
            {interactive && !!data?.suggestions.length && (
              <Div className="space-y-2 border-t pt-3">
                <P className="font-semibold">{t("suggestions")}</P>
                {data.suggestions.map((literal) => (
                  <Div
                    key={literal}
                    className="flex flex-wrap items-center justify-between gap-2"
                  >
                    <P className="break-words text-sm">{literal}</P>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={update.isSubmitting}
                      onClick={() =>
                        void update.submit({
                          connectionId: scope,
                          operation: "set",
                          field: "counterparty",
                          match: "equals",
                          literal,
                          supplierId: data.suggestedSuppliers?.find(
                            ({ name }) => name === literal,
                          )?.id,
                          result: "business",
                        })
                      }
                    >
                      {t("addSuggestion")}
                    </Button>
                  </Div>
                ))}
              </Div>
            )}
            {interactive && data?.companyId && data.ledgerAccountId && (
              <Button
                type="button"
                disabled={update.isSubmitting}
                onClick={() =>
                  void import("../definition").then((m) =>
                    push(m.default.POST, {
                      data: {
                        companyId: data.companyId,
                        accountId: data.ledgerAccountId,
                        feedId: scope,
                        dryRun: true,
                        matchedOnly: false,
                      },
                    }),
                  )
                }
              >
                {feedT("previewAction")}
              </Button>
            )}
            {update.response?.success === false && (
              <P className="text-sm text-destructive">
                {update.response.message}
              </P>
            )}
          </Div>
        </Div>
      )}
    </WidgetShell>
  );
}

export function PrivacyPolicy({
  field: { children },
}: {
  field: typeof definitions.PATCH.fields;
}): JSX.Element {
  const t = useWidgetTranslation<typeof definitions.PATCH>();
  const value = useWidgetValue<typeof definitions.PATCH>();
  const form = useWidgetForm<typeof definitions.PATCH>();
  const { push } = useWidgetNavigation();
  const operation = form?.watch("operation") ?? "policy";
  const updatePolicy = operation === "policy";
  const firstSetup = form.watch("firstSetup") === true;
  const result = form?.watch("result");
  const companyId = form?.watch("companyId");
  const supplierId = form?.watch("supplierId");
  const supplierName = supplierId
    ? pickedSupplierNames.get(supplierId)
    : undefined;
  const interactive = useWidgetIsInteractive();
  useEffect(() => {
    if (result === "private" && form?.getValues("supplierId")) {
      form.setValue("supplierId", undefined);
    }
  }, [form, result]);
  return (
    <WidgetShell layout="page">
      <WidgetHeader
        size="page"
        title={t("policy")}
        subtitle={t("policyDescription")}
      />
      <FormAlertWidget field={{}} />
      {value?.saved ? (
        <Div className="flex max-w-xl flex-col gap-3 rounded-xl border bg-card p-4">
          <P>{t("saved")}</P>
          <Button
            type="button"
            className="self-start"
            onClick={() =>
              push(definitions.GET, {
                data: { connectionId: form.getValues("connectionId") },
              })
            }
          >
            {t("rules")}
          </Button>
        </Div>
      ) : (
        interactive && (
          <Div className="flex max-w-xl flex-col gap-4">
            {!form?.watch("connectionId") && (
              <TextFieldWidget
                field={children.connectionId}
                fieldName="connectionId"
              />
            )}
            {!firstSetup && (
              <SelectFieldWidget
                field={children.operation}
                fieldName="operation"
              />
            )}
            {firstSetup ? (
              <P className="rounded-xl border bg-card p-4">
                {t("firstSetupHint")}
              </P>
            ) : updatePolicy ? (
              <>
                <SelectFieldWidget field={children.mode} fieldName="mode" />
                <NumberFieldWidget
                  field={children.retentionDays}
                  fieldName="retentionDays"
                />
                {form?.watch("mode") === "business" && (
                  <P className="text-sm text-muted-foreground">
                    {t("businessExplanation")}
                  </P>
                )}
                {form?.watch("mode") === "private" && (
                  <P className="text-sm text-muted-foreground">
                    {t("privateExplanation")}
                  </P>
                )}
              </>
            ) : (
              <>
                <SelectFieldWidget field={children.field} fieldName="field" />
                <SelectFieldWidget field={children.match} fieldName="match" />
                <TextFieldWidget field={children.literal} fieldName="literal" />
                <SelectFieldWidget field={children.result} fieldName="result" />
                {operation === "set" && result === "business" && companyId && (
                  <Div className="flex flex-col items-start gap-2">
                    <P className="text-sm font-medium">{t("ruleSupplier")}</P>
                    <Div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          void import("@/purchasing/vendor/list/definition").then(
                            ({ default: vendor }) =>
                              push(vendor.GET, {
                                data: { companyId },
                                renderInModal: true,
                                pickerCallback: (pickedSupplier) => {
                                  const selection = z
                                    .object({ id: z.uuid(), name: z.string() })
                                    .safeParse(pickedSupplier);
                                  if (selection.success) {
                                    pickedSupplierNames.set(
                                      selection.data.id,
                                      selection.data.name,
                                    );
                                    form?.setValue(
                                      "supplierId",
                                      selection.data.id,
                                      {
                                        shouldDirty: true,
                                        shouldValidate: true,
                                      },
                                    );
                                  }
                                },
                              }),
                          );
                        }}
                      >
                        {(supplierId && supplierName) || t("chooseSupplier")}
                      </Button>
                      {supplierId && (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() =>
                            form?.setValue("supplierId", undefined, {
                              shouldDirty: true,
                            })
                          }
                        >
                          {t("clearSupplier")}
                        </Button>
                      )}
                    </Div>
                  </Div>
                )}
              </>
            )}
            <SubmitButtonWidget<typeof definitions.PATCH>
              field={{ text: "apply", className: "self-end min-h-11" }}
            />
          </Div>
        )
      )}
    </WidgetShell>
  );
}

export function PrivacyDecision({
  field: { children },
}: {
  field: typeof definitions.POST.fields;
}): JSX.Element {
  const t = useWidgetTranslation<typeof definitions.POST>();
  const value = useWidgetValue<typeof definitions.POST>();
  const form = useWidgetForm<typeof definitions.POST>();
  const { pop, canGoBack } = useWidgetNavigation();
  const interactive = useWidgetIsInteractive();
  return (
    <WidgetShell layout="page">
      <WidgetHeader
        size="page"
        title={t("decision")}
        subtitle={t("decisionDescription")}
      />
      <FormAlertWidget field={{}} />
      {value?.result ? (
        <Div className="space-y-3">
          <P>{t(`outcomes.${value.result}`)}</P>
          {form?.watch("always") && (
            <P>{t(value.ruleSaved ? "ruleSaved" : "ruleFailed")}</P>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={!canGoBack}
            onClick={() => pop()}
          >
            {t("inbox")}
          </Button>
        </Div>
      ) : (
        interactive && (
          <Div className="flex max-w-xl flex-col gap-4">
            {!form?.watch("connectionId") && (
              <TextFieldWidget
                field={children.connectionId}
                fieldName="connectionId"
              />
            )}
            {!form?.watch("identity") && (
              <TextFieldWidget field={children.identity} fieldName="identity" />
            )}
            <SelectFieldWidget
              field={children.disposition}
              fieldName="disposition"
            />
            <BooleanFieldWidget field={children.always} fieldName="always" />
            {form?.watch("always") && (
              <TextFieldWidget
                field={children.ruleLiteral}
                fieldName="ruleLiteral"
              />
            )}
            <SubmitButtonWidget<typeof definitions.POST>
              field={{ text: "apply", className: "self-end min-h-11" }}
            />
          </Div>
        )
      )}
    </WidgetShell>
  );
}
