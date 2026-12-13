"use client";

import { toIntlLocale } from "next-vibe/core/i18n/core/language-utils";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "next-vibe/ui/components/accordion";
import { Badge } from "next-vibe/ui/components/badge";
import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { ArrowLeft } from "next-vibe/ui/components/icons/ArrowLeft";
import { Download } from "next-vibe/ui/components/icons/Download";
import { Loader2 } from "next-vibe/ui/components/icons/Loader2";
import { Sparkles } from "next-vibe/ui/components/icons/Sparkles";
import { Image } from "next-vibe/ui/components/image";
import { ExternalLink } from "next-vibe/ui/components/link";
import { Span } from "next-vibe/ui/components/span";
import { H2 } from "next-vibe/ui/components/typography";
import { WidgetHeader } from "next-vibe/ui/components/widget-header";
import { AdminRecordContext } from "next-vibe/unified-ui/_shared/admin-record-context";
import { cn } from "next-vibe/unified-ui/_shared/cn";
import { usePickerCallback } from "next-vibe/unified-ui/_shared/picker-context";
import {
  useWidgetDisabled,
  useWidgetForm,
  useWidgetIsSubmitting,
  useWidgetLocale,
  useWidgetLogger,
  useWidgetUser,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { useEndpoint } from "next-vibe/unified-ui/hooks/use-endpoint";
import { scopedTranslation as actionTranslation } from "next-vibe/unified-ui/templates/action/i18n";
import { useActionPage } from "next-vibe/unified-ui/templates/action/preview-context";
import {
  RunWorkspace,
  useLastCompletedRun,
} from "next-vibe/unified-ui/templates/action/run-workspace";
import { TextareaFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/textarea-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { NavigateButtonWidget } from "next-vibe/unified-ui/widgets/interactive/navigate-button/widget";
import type { JSX } from "react";
import { useContext, useMemo, useState } from "react";

import creditsDefinitions from "@/credits/definition";

import { resolveMediaSrc } from "../chat/storage/media-src";
import { useProviderAvailability } from "../env-availability-store";
import { mediaRefusalQuote } from "../models/media-refusal";
import type { AnyRoleModelSelection } from "../models/selection";
import { MediaRefusalWarning } from "../models/widget/media-refusal-warning";
import { ModelCreditDisplay } from "../models/widget/model-credit-display";
import {
  ModelSelector,
  ModelSelectorTrigger,
} from "../models/widget/model-selector";
import { ModelSelectionType } from "../skills/enum";
import {
  aspectRatioToImageSize,
  describeAspectRatio,
  type ImageAspectRatio,
  isImageAspectRatio,
} from "./aspect-ratio";
import { DEFAULT_IMAGE_GEN_MODEL_SELECTION } from "./constants";
import type definition from "./definition";
import { ImageSize } from "./enum";
import { scopedTranslation } from "./i18n";
import type { ImageGenModelSelection } from "./models";
import {
  getBestImageGenModel,
  getImageGenModelById,
  ImageGenModelId,
} from "./models";
import { priceImageGeneration } from "./pricing";
import { getImagePromptLimit } from "./prompt-limits";

interface CustomWidgetProps {
  field: (typeof definition.POST)["fields"];
}

type FormatLabelKey =
  | "post.format.square"
  | "post.format.landscape"
  | "post.format.portrait"
  | "post.format.wide";

interface FormatPreset {
  ratio: ImageAspectRatio;
  labelKey: FormatLabelKey;
  size: (typeof ImageSize)[keyof typeof ImageSize];
}

const PRIMARY_FORMATS: readonly FormatPreset[] = [
  { ratio: "1:1", labelKey: "post.format.square", size: ImageSize.SQUARE_1024 },
  {
    ratio: "3:2",
    labelKey: "post.format.landscape",
    size: ImageSize.LANDSCAPE_1792,
  },
  {
    ratio: "2:3",
    labelKey: "post.format.portrait",
    size: ImageSize.PORTRAIT_1792,
  },
  {
    ratio: "16:9",
    labelKey: "post.format.wide",
    size: ImageSize.LANDSCAPE_1792,
  },
];

const SIZE_ONLY_FORMATS: readonly FormatPreset[] = [
  { ratio: "1:1", labelKey: "post.format.square", size: ImageSize.SQUARE_1024 },
  {
    ratio: "16:9",
    labelKey: "post.format.landscape",
    size: ImageSize.LANDSCAPE_1792,
  },
  {
    ratio: "9:16",
    labelKey: "post.format.portrait",
    size: ImageSize.PORTRAIT_1792,
  },
];

const SEPARATOR = "·";

const QUALITY_OPTIONS = [
  {
    labelKey: "post.quality.standard" as const,
    value: "post.quality.standard" as const,
  },
  { labelKey: "post.quality.hd" as const, value: "post.quality.hd" as const },
] as const;

export function ImageGenerationContainer({
  field,
}: CustomWidgetProps): JSX.Element {
  const isSubmitting = useWidgetIsSubmitting();
  const isDisabled = useWidgetDisabled();
  const form = useWidgetForm<typeof definition.POST>();
  const result = useWidgetValue<typeof definition.POST>();
  const picker = usePickerCallback();
  const inTools = useActionPage();
  const adminRecord = useContext(AdminRecordContext);
  const fullPage = (inTools || adminRecord !== null) && picker === undefined;
  const children = field.children;
  const user = useWidgetUser();
  const logger = useWidgetLogger();
  const locale = useWidgetLocale();
  const { t } = scopedTranslation.scopedT(locale);
  const { t: actionT } = actionTranslation.scopedT(locale);
  const [showModelSelector, setShowModelSelector] = useState(false);
  const [workingSelection, setWorkingSelection] = useState<
    AnyRoleModelSelection | undefined
  >(undefined);
  const availability = useProviderAvailability();
  const balanceOptions = useMemo(
    () => ({
      read: {
        queryOptions: {
          enabled: !user.isPublic,
          staleTime: 10 * 1000,
        },
      },
    }),
    [user.isPublic],
  );
  const balanceEndpoint = useEndpoint(
    creditsDefinitions,
    balanceOptions,
    logger,
    user,
  );
  const balanceResponse = balanceEndpoint.read?.response;
  const viewerBalance = balanceResponse?.success
    ? balanceResponse.data.total
    : undefined;
  const balancePending =
    !user.isPublic &&
    viewerBalance === undefined &&
    balanceResponse?.success !== false;
  const balanceReadyProps = { "data-balance-ready": "true" as const };
  const balanceLoadingProps = { "data-balance-ready": "false" as const };

  const promptValue = form?.watch("prompt") ?? "";
  const currentModelId = form?.watch("model");
  // An over-limit prompt is refused by the model: keep the button off while
  // the counter under the prompt shows the overrun.
  const hasPrompt = promptValue.trim().length > 0;
  const promptFits =
    promptValue.length <=
    getImagePromptLimit(currentModelId, Boolean(form?.watch("inputMediaUrl")));
  const currentSize = form?.watch("size") ?? ImageSize.SQUARE_1024;
  const currentQuality = form?.watch("quality") ?? "post.quality.standard";
  const currentAspectRatio = form?.watch("aspectRatio");
  const { result: latest, previous } = useLastCompletedRun(
    result?.imageUrl ? result : undefined,
    isSubmitting === true,
    JSON.stringify([
      promptValue,
      currentModelId,
      currentSize,
      currentQuality,
      currentAspectRatio,
      form?.watch("inputMediaUrl"),
      form?.watch("saveToStudio"),
    ]),
  );
  const resultTitle = actionT(previous ? "previousResult" : "latestResult");

  const modelSelection: ImageGenModelSelection | undefined = currentModelId
    ? {
        selectionType: ModelSelectionType.MANUAL,
        manualModelId: currentModelId,
      }
    : undefined;

  const bestDefaultModel = getBestImageGenModel(
    DEFAULT_IMAGE_GEN_MODEL_SELECTION,
    user,
    availability,
  );
  const defaultModelSelection: ImageGenModelSelection | undefined =
    bestDefaultModel
      ? {
          selectionType: ModelSelectionType.MANUAL,
          manualModelId: bestDefaultModel.id,
        }
      : undefined;

  const resolvedModelId =
    currentModelId ??
    (defaultModelSelection?.selectionType === ModelSelectionType.MANUAL
      ? defaultModelSelection.manualModelId
      : undefined);
  const resolvedModel = resolvedModelId
    ? getImageGenModelById(resolvedModelId)
    : undefined;

  const supportedSizes =
    resolvedModel && "supportedSizes" in resolvedModel
      ? resolvedModel.supportedSizes
      : undefined;
  const supportedQualities =
    resolvedModel && "supportedQualities" in resolvedModel
      ? resolvedModel.supportedQualities
      : undefined;
  const supportedAspectRatios =
    resolvedModel && "supportedAspectRatios" in resolvedModel
      ? resolvedModel.supportedAspectRatios?.filter(isImageAspectRatio)
      : undefined;

  const usesAspectRatios =
    supportedAspectRatios !== undefined && supportedAspectRatios.length > 0;

  // One unified format selector combining aspect ratio and size cleanly.
  const primaryFormats: readonly FormatPreset[] = usesAspectRatios
    ? PRIMARY_FORMATS.filter((preset) =>
        supportedAspectRatios.includes(preset.ratio),
      )
    : SIZE_ONLY_FORMATS.filter(
        (preset) =>
          supportedSizes === undefined || supportedSizes.includes(preset.size),
      );

  const extraAspectRatios: readonly ImageAspectRatio[] = usesAspectRatios
    ? supportedAspectRatios.filter(
        (ratio) => !primaryFormats.some((preset) => preset.ratio === ratio),
      )
    : [];

  const availableQualityOptions =
    supportedQualities !== undefined && supportedQualities.length > 0
      ? QUALITY_OPTIONS.filter((q) => supportedQualities.includes(q.value))
      : [];

  // "auto" (no ratio) shows the shape the size gives.
  const activeRatio: ImageAspectRatio =
    (currentAspectRatio === "auto" ? undefined : currentAspectRatio) ??
    (currentSize === ImageSize.LANDSCAPE_1792
      ? primaryFormats.some((p) => p.ratio === "3:2")
        ? "3:2"
        : "16:9"
      : currentSize === ImageSize.PORTRAIT_1792
        ? primaryFormats.some((p) => p.ratio === "2:3")
          ? "2:3"
          : "9:16"
        : "1:1");

  const selectFormat = (ratio: ImageAspectRatio): void => {
    form?.setValue("size", aspectRatioToImageSize(ratio, supportedSizes));
    if (usesAspectRatios) {
      form?.setValue("aspectRatio", ratio);
    }
  };

  const imageQuote =
    resolvedModel && !("inputTokenCost" in resolvedModel)
      ? priceImageGeneration(
          resolvedModel,
          currentSize,
          currentQuality,
          Boolean(form?.watch("inputMediaUrl")),
        )
      : undefined;
  const creditCost = imageQuote?.creditCost;
  const intlLocale = toIntlLocale(locale);
  const creditNumber = new Intl.NumberFormat(intlLocale, {
    maximumFractionDigits: 1,
  });
  const costLabel =
    creditCost !== undefined
      ? creditCost === 1
        ? t("models.selector.creditsSingle")
        : t("models.selector.creditsExact", {
            cost: creditNumber.format(creditCost),
          })
      : undefined;
  const submitLabel = isSubmitting
    ? t("post.submitButton.loadingText")
    : costLabel
      ? t("post.submitButton.withCost", { cost: costLabel })
      : t("post.submitButton.text");

  // The delivered file's real size wins over what was requested: providers
  // snap ratios, and a 16:9 request must not show the "Square" default.
  const resultWidth = latest?.width;
  const resultHeight = latest?.height;
  const realSize =
    resultWidth !== undefined &&
    resultHeight !== undefined &&
    resultWidth > 0 &&
    resultHeight > 0
      ? { w: resultWidth, h: resultHeight }
      : undefined;
  const resultSizeLabel = realSize
    ? `${latest?.outputAspectRatio ?? describeAspectRatio(realSize.w, realSize.h)} · ${String(realSize.w)}×${String(realSize.h)}`
    : latest?.outputAspectRatio;

  if (showModelSelector) {
    return (
      <Div className="flex flex-col gap-4 p-4 pb-24 @lg:pb-4">
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => {
            setShowModelSelector(false);
            setWorkingSelection(undefined);
          }}
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <ModelSelector
          allowedRoles={["image-gen"]}
          modelSelection={workingSelection ?? modelSelection}
          onChange={(sel) => setWorkingSelection(sel ?? undefined)}
          onSelect={(sel) => {
            if (sel !== null) {
              const pickedId =
                sel.selectionType === ModelSelectionType.MANUAL
                  ? sel.manualModelId
                  : getBestImageGenModel(sel, user, availability)?.id;
              const selectedId = Object.values(ImageGenModelId).find(
                (id) => id === pickedId,
              );
              if (selectedId !== undefined) {
                form?.setValue("model", selectedId);
              }
            }
            setShowModelSelector(false);
            setWorkingSelection(undefined);
          }}
          locale={locale}
          user={user}
        />
      </Div>
    );
  }

  return (
    <Div className={cn("min-w-0", !fullPage && "pt-4")}>
      <RunWorkspace
        split={fullPage}
        resultTitle={resultTitle}
        resultStatus={
          !isSubmitting && result?.imageUrl ? actionT("resultReady") : undefined
        }
        pendingLabel={
          isSubmitting ? t("post.submitButton.loadingText") : undefined
        }
        editor={
          <Div className="flex min-w-0 flex-col gap-3 @lg:gap-4">
            {fullPage ? (
              <WidgetHeader
                size="page"
                border={false}
                title={t("post.title")}
                className="[&_h1]:text-xl @lg:[&_h1]:text-2xl"
              />
            ) : (
              <Div className="flex items-center gap-2">
                <Div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                  <Sparkles className="size-3.5 text-primary" />
                </Div>
                <H2 className="border-0 pb-0 text-sm font-semibold">
                  {t("post.title")}
                </H2>
              </Div>
            )}
            <FormAlertWidget field={{}} />

            {/* Prompt first, compact height on phone so CTA stays above the fold */}
            <Div className="[&_textarea]:min-h-[72px] @lg:[&_textarea]:min-h-[104px]">
              <TextareaFieldWidget
                fieldName="prompt"
                field={{
                  ...children.prompt,
                  softMaxLength: getImagePromptLimit(
                    currentModelId,
                    Boolean(form?.watch("inputMediaUrl")),
                  ),
                }}
              />
            </Div>

            {/* Single unified Format selector (replaces duplicate Size + Aspect Ratio) */}
            {primaryFormats.length > 0 && (
              <Div className="flex flex-col gap-1.5">
                <Span className="text-xs font-medium text-muted-foreground">
                  {t("post.format.label")}
                </Span>
                <Div className="grid grid-cols-2 gap-1.5 @md:grid-cols-4">
                  {primaryFormats.map((preset) => {
                    const selected = activeRatio === preset.ratio;
                    return (
                      <Button
                        key={preset.ratio}
                        type="button"
                        variant={selected ? "default" : "outline"}
                        size="sm"
                        aria-pressed={selected}
                        className="h-auto min-h-10 justify-center gap-1.5 px-2.5 py-2 text-xs"
                        disabled={isDisabled}
                        onClick={() => selectFormat(preset.ratio)}
                      >
                        <Span>{t(preset.labelKey)}</Span>
                        <Span
                          className={cn(
                            "tabular-nums text-xs",
                            selected
                              ? "text-primary-foreground/80"
                              : "text-muted-foreground",
                          )}
                        >
                          {preset.ratio}
                        </Span>
                      </Button>
                    );
                  })}
                </Div>
              </Div>
            )}

            {/* Transparent cost + available balance */}
            {(resolvedModelId || !user.isPublic) && (
              <Div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border bg-muted/20 px-3 py-2 text-xs">
                {resolvedModelId && (
                  <ModelCreditDisplay
                    modelId={resolvedModelId}
                    variant="text"
                    className="text-xs font-medium text-foreground"
                    locale={locale}
                  />
                )}
                {viewerBalance !== undefined ? (
                  <Span
                    {...balanceReadyProps}
                    className="tabular-nums text-muted-foreground"
                  >
                    {t("post.availableBalance", {
                      count: creditNumber.format(viewerBalance),
                    })}
                  </Span>
                ) : (
                  balancePending && (
                    <Span
                      {...balanceLoadingProps}
                      aria-hidden="true"
                      className="inline-block h-3.5 w-24 animate-pulse rounded bg-muted"
                    />
                  )
                )}
              </Div>
            )}

            {/* Primary CTA with repeated cost and crisp inline disabled reason */}
            <MediaRefusalWarning
              quote={
                resolvedModel && imageQuote
                  ? mediaRefusalQuote(
                      resolvedModel,
                      imageQuote.catalogProviderCredits,
                    )
                  : undefined
              }
              locale={locale}
            />
            <Div className="flex flex-col gap-1.5">
              <Div className="flex flex-col gap-2 @md:flex-row @md:items-center">
                {!fullPage && (
                  <NavigateButtonWidget field={children.backButton} />
                )}
                <Button
                  type="submit"
                  data-testid="endpoint-submit"
                  disabled={
                    isDisabled || isSubmitting || !hasPrompt || !promptFits
                  }
                  className="min-h-11 w-full gap-2 @md:w-auto"
                >
                  {isSubmitting ? (
                    <Loader2
                      className="size-4 shrink-0 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Sparkles className="size-4 shrink-0" aria-hidden="true" />
                  )}
                  <Span className="tabular-nums">{submitLabel}</Span>
                </Button>
                {!hasPrompt && !isSubmitting && (
                  <Span
                    aria-live="polite"
                    className="text-xs text-muted-foreground"
                  >
                    {t("post.enterPromptReason")}
                  </Span>
                )}
              </Div>
            </Div>

            {/* Collapsed secondary options: model, quality, extra aspect ratios */}
            <Accordion
              collapsible
              className="rounded-lg border bg-muted/15 px-3"
            >
              <AccordionItem value="more-options" className="border-0">
                <AccordionTrigger className="py-2.5 text-start text-xs font-medium text-muted-foreground hover:text-foreground">
                  <Div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                    <Span>{t("post.moreOptions")}</Span>
                    {resolvedModel?.name && (
                      <Span className="font-normal text-muted-foreground/80">
                        {`${SEPARATOR} ${resolvedModel.name}`}
                      </Span>
                    )}
                  </Div>
                </AccordionTrigger>
                <AccordionContent className="flex flex-col gap-3 pb-3">
                  <Div className="flex flex-col gap-1.5">
                    <Span className="text-xs font-medium text-muted-foreground">
                      {t("post.model.label")}
                    </Span>
                    <ModelSelectorTrigger
                      modelSelection={modelSelection ?? null}
                      allowedRoles={["image-gen"]}
                      defaultModelSelection={defaultModelSelection}
                      placeholder={t("post.model.label")}
                      onClick={
                        isDisabled
                          ? undefined
                          : () => setShowModelSelector(true)
                      }
                      locale={locale}
                      user={user}
                    />
                  </Div>

                  {availableQualityOptions.length > 0 && (
                    <Div className="flex flex-col gap-1.5">
                      <Span className="text-xs font-medium text-muted-foreground">
                        {t("post.quality.label")}
                      </Span>
                      <Div className="flex gap-1.5">
                        {availableQualityOptions.map((q) => (
                          <Button
                            key={q.value}
                            type="button"
                            variant={
                              currentQuality === q.value ? "default" : "outline"
                            }
                            size="sm"
                            className="h-9 flex-1 text-xs"
                            disabled={isDisabled}
                            onClick={() => form?.setValue("quality", q.value)}
                          >
                            {t(q.labelKey)}
                          </Button>
                        ))}
                      </Div>
                    </Div>
                  )}

                  {extraAspectRatios.length > 0 && (
                    <Div className="flex flex-col gap-1.5">
                      <Span className="text-xs font-medium text-muted-foreground">
                        {t("post.aspectRatio.label")}
                      </Span>
                      <Div className="flex flex-wrap gap-1.5">
                        {extraAspectRatios.map((ratio) => (
                          <Button
                            key={ratio}
                            type="button"
                            variant={
                              activeRatio === ratio ? "default" : "outline"
                            }
                            size="sm"
                            aria-pressed={activeRatio === ratio}
                            className="h-8 px-3 text-xs tabular-nums"
                            disabled={isDisabled}
                            onClick={() => selectFormat(ratio)}
                          >
                            {ratio}
                          </Button>
                        ))}
                      </Div>
                    </Div>
                  )}
                </AccordionContent>
              </AccordionItem>
            </Accordion>

            {!isSubmitting && result?.refusal && (
              <Div role="alert" className="text-sm text-destructive">
                {result.refusal.message}
              </Div>
            )}
          </Div>
        }
        result={
          latest?.imageUrl && (
            <Div className="flex flex-col gap-3">
              <Div className="overflow-hidden rounded-lg border bg-muted/20">
                <Image
                  src={resolveMediaSrc(latest.imageUrl)}
                  alt={resultTitle}
                  unoptimized
                  width={realSize?.w ?? 1024}
                  height={realSize?.h ?? 1024}
                  className="w-full object-contain"
                />
              </Div>
              <Div className="flex flex-wrap items-center gap-2">
                <Button
                  asChild
                  size="sm"
                  variant="outline"
                  className="min-h-11"
                >
                  <ExternalLink
                    href={resolveMediaSrc(latest.imageUrl)}
                    download="generated-image.png"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Download className="size-4" aria-hidden="true" />
                    {t("post.download")}
                  </ExternalLink>
                </Button>
                {resultSizeLabel && (
                  <Badge variant="outline">{resultSizeLabel}</Badge>
                )}
                {latest.creditCost !== undefined && (
                  <Badge variant="outline">
                    {t("post.response.creditCost")}:{" "}
                    {latest.creditCost.toLocaleString(locale, {
                      maximumFractionDigits: 20,
                    })}
                  </Badge>
                )}
              </Div>
            </Div>
          )
        }
      />
    </Div>
  );
}
