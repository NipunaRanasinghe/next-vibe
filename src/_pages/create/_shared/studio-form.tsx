"use client";

import { OutOfCreditsCard } from "next-vibe/agent/ai-stream/stream/widget/out-of-credits-card";
import { toStudioSettings } from "next-vibe/agent/media-studio/settings";
import {
  CommercialUse,
  type CommercialUseInfo,
  needsCommercialUseNotice,
} from "next-vibe/agent/models/commercial-use/enum";
import {
  CommercialUseNotice,
  commercialUseText,
} from "next-vibe/agent/models/commercial-use/widget/commercial-use-label";
import { scopedTranslation as modelsScopedTranslation } from "next-vibe/agent/models/i18n";
import type { MediaRefusalQuote } from "next-vibe/agent/models/media-refusal";
import { useUncensoredConsent } from "next-vibe/agent/models/uncensored-consent/hooks";
import { UncensoredConsentDialog } from "next-vibe/agent/models/uncensored-consent/widget/consent-dialog";
import { MediaRefusalWarning } from "next-vibe/agent/models/widget/media-refusal-warning";
import { ModelPicker } from "next-vibe/agent/models/widget/model-picker";
import { hasVariableSttPrice } from "next-vibe/agent/speech-to-text/models";
import { ErrorResponseTypes } from "next-vibe/core/route/response.schema";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "next-vibe/ui/components/alert-dialog";
import { Button, buttonVariants } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { Gift } from "next-vibe/ui/components/icons/Gift";
import { Loader2 } from "next-vibe/ui/components/icons/Loader2";
import { Label } from "next-vibe/ui/components/label";
import { ExternalLink, Link } from "next-vibe/ui/components/link";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "next-vibe/ui/components/select";
import { Span } from "next-vibe/ui/components/span";
import { P } from "next-vibe/ui/components/typography";
import { cn } from "next-vibe/unified-ui/_shared/cn";
import {
  useWidgetForm,
  useWidgetIsSubmitting,
  useWidgetLocale,
  useWidgetLogger,
  useWidgetOnSubmit,
  useWidgetResponse,
  useWidgetUser,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { type JSX, type ReactNode, useEffect, useId, useState } from "react";

import { creditPolicyReason } from "@/credits/anti-farming/reason";
import { useCreditsBalance } from "@/credits/hooks";
import {
  formatCreditAmount,
  formatCreditsAsMoney,
} from "@/products/credit-money";
import { getPricingParams } from "@/products/repository-client";
import { authPageHref } from "@/user/public/login/callback-url";

import { scopedTranslation } from "../i18n";
import { createHref, type CreateKind, rerunHref } from "./create-kinds";
import {
  findLighterStudioModel,
  isStudioRefusalBlocked,
} from "./studio-allowance";
import { refreshStudioHistory } from "./studio-history";
import { STUDIO_ICONS } from "./studio-shell";
import type { StudioModel } from "./studio-types";

export function StudioSelect<T extends string>({
  label,
  name,
  value,
  options,
  onChange,
}: {
  label: string;
  name: string;
  value: T | undefined;
  options: { value: T; label: string; price?: string; note?: string }[];
  onChange: (value: T) => void;
}): JSX.Element | null {
  const id = useId();
  const submitting = useWidgetIsSubmitting();
  const { t } = scopedTranslation.scopedT(useWidgetLocale());
  const selected = options.find((item) => item.value === value);
  if (!options.length) {
    return null;
  }
  return (
    <Div className="flex min-w-0 flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Select
        name={name}
        value={value}
        onValueChange={onChange}
        disabled={submitting}
      >
        <SelectTrigger
          id={id}
          className="h-auto min-h-11 w-full gap-2 rounded-lg text-left"
        >
          <Div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <Span className="whitespace-normal font-medium">
              {selected?.label ?? t("modelDefault")}
            </Span>
            {selected?.price && (
              <Span className="whitespace-normal text-xs text-muted-foreground">
                {selected.price}
              </Span>
            )}
          </Div>
        </SelectTrigger>
        <SelectContent
          position="popper"
          className="max-h-72 max-w-[calc(100vw-2rem)]"
        >
          {options.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {[item.label, item.price, item.note]
                .filter((part) => part)
                .join(" · ")}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Div>
  );
}

/**
 * Guest without enough free credits: what a free account gives, then sign up
 * or log in and land back here with the same settings.
 */
function GuestCredits({
  kind,
  cost,
}: {
  kind: CreateKind;
  cost: number | undefined;
}): JSX.Element {
  const locale = useWidgetLocale();
  const form = useWidgetForm();
  const { t } = scopedTranslation.scopedT(locale);
  const pricing = getPricingParams(locale);
  const back =
    kind === "transcribe" || !form
      ? createHref(locale, kind)
      : rerunHref(locale, kind, toStudioSettings(form.getValues()));
  return (
    <Div
      data-testid="out-of-credits-card"
      className="flex flex-col gap-3 rounded-xl border bg-muted/40 p-4"
    >
      <Div className="flex items-start gap-3">
        <Span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Gift className="size-4" />
        </Span>
        <Div className="flex min-w-0 flex-col gap-1">
          <P className="m-0 text-sm font-semibold">{t("ooc.title")}</P>
          <P className="m-0 text-sm leading-relaxed text-muted-foreground">
            {cost !== undefined
              ? t("ooc.need", { amount: formatCreditAmount(cost, locale) })
              : null}{" "}
            {t("ooc.description", {
              signedIn: pricing.freeCreditsSignedIn,
              max: pricing.freeCreditsMax,
            })}
          </P>
        </Div>
      </Div>
      <Div className="flex flex-col gap-2 sm:ml-11 sm:flex-row sm:items-center sm:gap-4">
        <Link
          href={authPageHref(locale, "signup", back)}
          className={cn(buttonVariants({ size: "sm" }), "gap-1.5")}
        >
          <Gift className="size-4" />
          {t("ooc.signUp")}
        </Link>
        <Link
          href={createHref(locale, kind)}
          className={cn(buttonVariants({ size: "sm", variant: "outline" }))}
        >
          {t("ooc.defaults")}
        </Link>
        <P className="m-0 text-center text-xs text-muted-foreground sm:text-left">
          {t("ooc.haveAccount")}{" "}
          <Link
            href={authPageHref(locale, "login", back)}
            className="font-medium text-primary underline-offset-2 hover:underline"
          >
            {t("ooc.logIn")}
          </Link>
        </P>
      </Div>
    </Div>
  );
}

/**
 * License of the chosen model right under the picker: the full notice when
 * restricted or unclear, a one-line status when allowed, and a jump to the
 * license table of every model.
 */
function CommercialUseLine({
  info,
}: {
  info: CommercialUseInfo | undefined;
}): JSX.Element | null {
  const locale = useWidgetLocale();
  const { t } = scopedTranslation.scopedT(locale);
  if (!info) {
    return null;
  }
  const text = commercialUseText(info, locale);
  return (
    <Div className="-mt-3 flex flex-col gap-1">
      {needsCommercialUseNotice(info) ? (
        <CommercialUseNotice info={info} locale={locale} />
      ) : (
        <Span
          data-testid="commercial-use-notice"
          data-commercial-use={CommercialUse.ALLOWED}
          className="flex items-baseline gap-1.5 text-xs leading-relaxed text-muted-foreground"
        >
          <Span
            aria-hidden={true}
            className="size-1.5 shrink-0 translate-y-[-1px] rounded-full bg-emerald-500"
          />
          <Span>
            <Span className="font-medium text-foreground">{text.status}.</Span>{" "}
            {text.reason}
          </Span>
        </Span>
      )}
      <ExternalLink
        href="#commercial-use"
        className="w-fit text-xs font-medium text-primary underline-offset-4 hover:underline"
      >
        {t("commercialUse.compare")}
      </ExternalLink>
    </Div>
  );
}

const SUBMIT = {
  image: "submitImage",
  video: "submitVideo",
  music: "submitMusic",
  sound: "submitSound",
  speech: "submitSpeech",
  transcribe: "submitTranscribe",
} as const;

function RunningTime(): JSX.Element {
  const locale = useWidgetLocale();
  const { t } = scopedTranslation.scopedT(locale);
  const [start] = useState(Date.now);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(
      () => setSeconds(Math.floor((Date.now() - start) / 1000)),
      1000,
    );
    return (): void => clearInterval(timer);
  }, [start]);
  return <Span>{t("creating", { seconds })}</Span>;
}

export function StudioForm({
  kind,
  models,
  model,
  onModel,
  cost,
  videoQuote,
  refusalQuote,
  rate,
  ready,
  children,
  result,
  submitLabel,
  showModelPicker = true,
  leading,
  estimateModelCost,
}: {
  kind: CreateKind;
  models: StudioModel[];
  model?: StudioModel;
  onModel: (id: string) => void;
  cost: number | undefined;
  videoQuote?: { seconds: number; resolution?: string; onSubmit: () => void };
  refusalQuote?: MediaRefusalQuote;
  /** Per-unit price shown next to the estimate when it differs from the model's (a cloned voice). */
  rate?: number;
  ready: boolean;
  children: ReactNode;
  result: ReactNode;
  /** Replaces the kind's default submit label (e.g. image edit/upscale). */
  submitLabel?: string;
  /** Single-route tools (upscale) have nothing to pick. */
  showModelPicker?: boolean;
  /** Rendered above the model picker (e.g. the image mode switch). */
  leading?: ReactNode;
  /** Exact credit quote for another Studio model under the current form settings. */
  estimateModelCost?: (candidate: StudioModel) => number | undefined;
}): JSX.Element {
  const locale = useWidgetLocale();
  const user = useWidgetUser();
  const logger = useWidgetLogger();
  const submitting = useWidgetIsSubmitting();
  const response = useWidgetResponse();
  const { t: modelsT } = modelsScopedTranslation.scopedT(locale);
  const variablePrice =
    model !== undefined &&
    hasVariableSttPrice(model.id, model.providerApi ?? undefined);
  const displayedCost = variablePrice ? undefined : cost;
  const isAsync = kind === "video" || kind === "music" || kind === "sound";
  useEffect(() => {
    if (!submitting || !isAsync) {
      return undefined;
    }
    // Pick up the newly created job. The history polls while it is active.
    const timer = setTimeout(() => {
      refreshStudioHistory(logger, kind);
    }, 1500);
    return (): void => clearTimeout(timer);
  }, [submitting, isAsync, kind, logger]);
  const outOfCredits =
    response?.success === false &&
    response.errorType.errorCode ===
      ErrorResponseTypes.PAYMENT_REQUIRED.errorCode;
  const allowance = outOfCredits ? response.allowance : undefined;
  const creditsBalance = useCreditsBalance(
    user,
    logger,
    outOfCredits && !user.isPublic,
  );
  const hasPaidCredits =
    creditsBalance !== undefined && creditsBalance.total > creditsBalance.free;
  // A guest refused for this cost cannot run it again; any cheaper setup can.
  // Recorded per refusal while rendering (no effect), compared on later edits.
  const [refusal, setRefusal] = useState<{
    response: typeof response;
    cost: number | undefined;
  } | null>(null);
  if (outOfCredits && user.isPublic && refusal?.response !== response) {
    setRefusal({ response, cost });
  }
  const refusedCost =
    outOfCredits && refusal?.response === response ? refusal.cost : undefined;
  const blocked = isStudioRefusalBlocked({
    outOfCredits,
    isGuest: user.isPublic,
    allowance,
    cost,
    refusedCost,
    hasPaidCredits,
  });
  const lighterStudioModel =
    allowance && allowance.scope !== "inFlight" && showModelPicker
      ? findLighterStudioModel({
          kind,
          models,
          currentModel: model,
          cost,
          remaining: allowance.remaining,
          estimateModelCost,
        })
      : null;
  const { t } = scopedTranslation.scopedT(locale);
  const submit = useWidgetOnSubmit();
  const consent = useUncensoredConsent(user, logger);
  const [open, setOpen] = useState(false);
  const [confirmVideo, setConfirmVideo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsConsent =
    model?.requiresConsent === true && consent.consented !== true;
  const Icon = STUDIO_ICONS[kind];
  const disabled = !!submitting || !ready || !model || blocked;
  const videoQuoteText =
    videoQuote && displayedCost !== undefined
      ? t("videoQuote", {
          resolution: videoQuote.resolution ?? t("modelDefault"),
          seconds: videoQuote.seconds,
          price: t("credits", {
            amount: formatCreditAmount(displayedCost, locale),
          }),
        })
      : undefined;
  const submitGeneration = (): void => {
    if (!videoQuote) {
      submit?.();
    } else if (displayedCost !== undefined && displayedCost > 100) {
      setConfirmVideo(true);
    } else {
      videoQuote.onSubmit();
    }
  };
  return (
    <Div className="flex min-w-0 flex-col gap-5 p-4 sm:gap-6 sm:p-6">
      {leading}
      {showModelPicker && (
        <ModelPicker
          label={t(kind === "speech" ? "voice" : "model")}
          locale={locale}
          value={model?.id}
          onChange={onModel}
          disabled={!!submitting}
          items={models.map((item) => ({
            id: item.id,
            name: item.name,
            icon: item.icon,
            provider: item.provider,
            content: item.content,
            intelligence: item.intelligence,
            fast: item.fast,
            addedAt: item.addedAt,
            price: item.rate,
            priceLabel: hasVariableSttPrice(
              item.id,
              item.providerApi ?? undefined,
            )
              ? modelsT("creditDisplay.badge.variablePrice")
              : t(`units.${item.isTokenPriced ? "tokenImage" : kind}`, {
                  amount: formatCreditAmount(item.rate, locale),
                }),
            commercialUse: item.commercialUse,
            note: item.requiresImage ? t("needsImage") : undefined,
            voice: item.voice,
            refusalQuote: item.refusalQuote,
          }))}
          footer={
            <ExternalLink
              href="#commercial-use"
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              {t("commercialUse.compare")}
            </ExternalLink>
          }
        />
      )}
      {showModelPicker && <CommercialUseLine info={model?.commercialUse} />}
      {children}
      <MediaRefusalWarning quote={refusalQuote} locale={locale} />
      {outOfCredits &&
      user.isPublic &&
      !response.allowance &&
      !creditPolicyReason(response.errorType.errorKey) ? (
        <GuestCredits kind={kind} cost={displayedCost} />
      ) : outOfCredits ? (
        <OutOfCreditsCard
          locale={locale}
          isGuest={user.isPublic}
          reason={creditPolicyReason(response.errorType.errorKey)}
          allowance={allowance}
          balance={creditsBalance?.total}
          lighterModel={
            lighterStudioModel
              ? {
                  name: lighterStudioModel.name,
                  onPick: () => onModel(lighterStudioModel.id),
                }
              : null
          }
          className="max-w-none"
        />
      ) : (
        <FormAlertWidget field={{}} />
      )}
      <Div
        className={cn(
          "flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center",
          videoQuoteText ? "sm:justify-end" : "sm:justify-between",
        )}
      >
        {!videoQuoteText && (
          <Div className="flex items-baseline justify-between gap-2 sm:flex-col sm:items-start sm:gap-1">
            <Span className="text-xs text-muted-foreground">
              {t("estimate")}
            </Span>
            <Span className="text-sm font-semibold tabular-nums">
              {variablePrice
                ? modelsT("creditDisplay.badge.variablePrice")
                : displayedCost !== undefined
                  ? t("credits", {
                      amount: formatCreditAmount(displayedCost, locale),
                    })
                  : kind === "speech" && model
                    ? t("units.speech", {
                        amount: formatCreditAmount(rate ?? model.rate, locale),
                      })
                    : t("estimatePending")}
              {displayedCost !== undefined &&
                formatCreditsAsMoney(displayedCost, locale) && (
                  <Span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    {formatCreditsAsMoney(displayedCost, locale)}
                  </Span>
                )}
              {kind === "speech" && model && cost !== undefined && (
                <Span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  {t("units.speech", {
                    amount: formatCreditAmount(rate ?? model.rate, locale),
                  })}
                </Span>
              )}
            </Span>
          </Div>
        )}
        <Button
          type={needsConsent || kind === "video" ? "button" : "submit"}
          data-testid="endpoint-submit"
          disabled={disabled}
          onClick={
            needsConsent
              ? () => setOpen(true)
              : videoQuote
                ? submitGeneration
                : undefined
          }
          variant={outOfCredits ? "outline" : "default"}
          className="min-h-11 gap-2 rounded-lg px-5"
        >
          {submitting ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              <RunningTime />
            </>
          ) : (
            <>
              <Icon className="size-4" />
              <Span className="flex flex-col items-center whitespace-normal">
                {blocked && displayedCost !== undefined
                  ? t("needsCredits", {
                      amount: formatCreditAmount(displayedCost, locale),
                    })
                  : (submitLabel ?? t(SUBMIT[kind]))}
                {videoQuoteText && !blocked && (
                  <Span className="text-xs font-normal tabular-nums">
                    {videoQuoteText}
                  </Span>
                )}
              </Span>
            </>
          )}
        </Button>
      </Div>
      {submitting && isAsync && (
        <Div
          aria-live="polite"
          className="flex items-start gap-3 rounded-lg border bg-muted/40 p-3 text-sm"
        >
          <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground" />
          <Span className="leading-relaxed text-muted-foreground">
            {t("asyncProgress")}
          </Span>
        </Div>
      )}
      {(kind === "transcribe" || model?.isTokenPriced) && (
        <Span className="text-xs leading-relaxed text-muted-foreground">
          {t("meteredCost")}
        </Span>
      )}
      {result}
      {videoQuote && (
        <AlertDialog open={confirmVideo} onOpenChange={setConfirmVideo}>
          <AlertDialogContent className="w-[calc(100%-2rem)] rounded-xl">
            <AlertDialogHeader>
              <AlertDialogTitle>{t("videoConfirmTitle")}</AlertDialogTitle>
              <AlertDialogDescription>{videoQuoteText}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="min-h-11">
                {t("cancel")}
              </AlertDialogCancel>
              <AlertDialogAction
                className="min-h-11"
                disabled={disabled}
                onClick={videoQuote.onSubmit}
              >
                {t("submitVideo")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      <UncensoredConsentDialog
        open={open}
        locale={locale}
        modelName={model?.name ?? null}
        error={error}
        isSaving={consent.isSaving}
        onDismiss={() => setOpen(false)}
        onPickAnother={() => setOpen(false)}
        onAgree={() => {
          void (async (): Promise<void> => {
            const res = await consent.agree();
            if (res.success) {
              setOpen(false);
              setError(null);
              submitGeneration();
            } else {
              setError(res.message);
            }
          })();
        }}
      />
    </Div>
  );
}
