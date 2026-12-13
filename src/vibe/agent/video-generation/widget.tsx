"use client";
import { Badge } from "next-vibe/ui/components/badge";
import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { ArrowLeft } from "next-vibe/ui/components/icons/ArrowLeft";
import { Download } from "next-vibe/ui/components/icons/Download";
import { Loader2 } from "next-vibe/ui/components/icons/Loader2";
import { Video as VideoIcon } from "next-vibe/ui/components/icons/Video";
import { Input } from "next-vibe/ui/components/input";
import { ExternalLink } from "next-vibe/ui/components/link";
import { Span } from "next-vibe/ui/components/span";
import { H2 } from "next-vibe/ui/components/typography";
import { Video } from "next-vibe/ui/components/video";
import {
  useWidgetDisabled,
  useWidgetForm,
  useWidgetIsSubmitting,
  useWidgetLocale,
  useWidgetUser,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { TextareaFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/textarea-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { NavigateButtonWidget } from "next-vibe/unified-ui/widgets/interactive/navigate-button/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import type { JSX } from "react";
import { useEffect, useMemo, useState } from "react";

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
import { DEFAULT_VIDEO_GEN_MODEL_SELECTION } from "./constants";
import type definition from "./definition";
import type { VideoGenerationPostRequestOutput } from "./definition";
import { scopedTranslation } from "./i18n";
import type { VideoGenModelSelection } from "./models";
import {
  getBestVideoGenModel,
  getVideoGenModelById,
  resolveVideoGenRouteForImageInput,
  resolveVideoRequest,
  VideoGenModelId,
} from "./models";
import { getVideoPromptLimit } from "./prompt-limits";

type AspectRatioValue = NonNullable<
  VideoGenerationPostRequestOutput["aspectRatio"]
>;
const ASPECT_RATIO_VALUES: AspectRatioValue[] = [
  "16:9",
  "9:16",
  "1:1",
  "4:3",
  "3:4",
  "3:2",
  "2:3",
  "21:9",
  "9:21",
];
function toAspectRatio(v: string): AspectRatioValue | undefined {
  return ASPECT_RATIO_VALUES.find((r) => r === v);
}

function modelAspectRatios(
  ratios: readonly string[] | undefined,
): AspectRatioValue[] {
  return (ratios ?? []).flatMap((ratio) => toAspectRatio(ratio) ?? []);
}

interface CustomWidgetProps {
  field: (typeof definition.POST)["fields"];
}

/** Default duration presets when model has no supportedDurations */
const DEFAULT_DURATION_PRESETS = [
  { label: "Short", sublabel: "~5s", seconds: 5 },
  { label: "Medium", sublabel: "~10s", seconds: 10 },
  { label: "Long", sublabel: "~15s", seconds: 15 },
] as const;

const STYLE_CHIPS = [
  "Cinematic",
  "Aerial drone",
  "Slow motion",
  "Time-lapse",
  "Anime style",
  "Photorealistic",
  "Abstract",
  "Documentary",
];

/** Build duration presets from model's supportedDurations (seconds as strings) */
function buildDurationPresets(
  supportedDurations: readonly string[] | undefined,
): Array<{ label: string; sublabel: string; seconds: number }> {
  if (!supportedDurations || supportedDurations.length === 0) {
    return [...DEFAULT_DURATION_PRESETS];
  }
  const sorted = [...supportedDurations]
    .map((s) => parseInt(s, 10))
    .filter((n) => !isNaN(n) && n > 0)
    .toSorted((a, b) => a - b);

  if (sorted.length === 0) {
    return [...DEFAULT_DURATION_PRESETS];
  }

  // Label: Short = first, Long = last, Medium = middle (if 3+), otherwise numbered
  return sorted.map((seconds, i) => {
    let label: string;
    if (sorted.length === 1) {
      label = `${String(seconds)}s`;
    } else if (sorted.length === 2) {
      label = i === 0 ? "Short" : "Long";
    } else if (sorted.length === 3) {
      label = i === 0 ? "Short" : i === 1 ? "Medium" : "Long";
    } else {
      // 4+ options: label first/last specially, number the rest
      if (i === 0) {
        label = "Short";
      } else if (i === sorted.length - 1) {
        label = "Long";
      } else {
        label = `${String(seconds)}s`;
      }
    }
    return { label, sublabel: `~${String(seconds)}s`, seconds };
  });
}

export function VideoGenerationContainer({
  field,
}: CustomWidgetProps): JSX.Element {
  const isSubmitting = useWidgetIsSubmitting();
  const isDisabled = useWidgetDisabled();
  const form = useWidgetForm<typeof definition.POST>();
  const result = useWidgetValue<typeof definition.POST>();
  const children = field.children;
  const user = useWidgetUser();
  const locale = useWidgetLocale();
  const availability = useProviderAvailability();
  const { t } = scopedTranslation.scopedT(locale);
  const [showModelSelector, setShowModelSelector] = useState(false);
  const [workingSelection, setWorkingSelection] = useState<
    AnyRoleModelSelection | undefined
  >(undefined);

  const currentModelId = form?.watch("model");
  const requestedDuration = form?.watch("duration");
  const currentAspectRatio = form?.watch("aspectRatio");
  const requestedResolution = form?.watch("resolution");
  const currentFrameImages = form?.watch("frameReferences") ?? [];

  const firstFrameEntry = currentFrameImages.find((f) => f.role === "first");
  const lastFrameEntry = currentFrameImages.find((f) => f.role === "last");
  const currentFirstFrameUrl = firstFrameEntry?.url ?? "";
  const currentLastFrameUrl = lastFrameEntry?.url ?? "";

  const setFrameByRole = (role: "first" | "last", url: string): void => {
    const rest = currentFrameImages.filter((f) => f.role !== role);
    const next = url ? [...rest, { url, role }] : rest;
    form?.setValue("frameReferences", next.length > 0 ? next : undefined);
  };

  const modelSelection = useMemo((): VideoGenModelSelection | undefined => {
    if (!currentModelId) {
      return undefined;
    }
    return {
      selectionType: ModelSelectionType.MANUAL,
      manualModelId: currentModelId,
    };
  }, [currentModelId]);

  const defaultModelSelection = useMemo(():
    | VideoGenModelSelection
    | undefined => {
    const m = getBestVideoGenModel(
      DEFAULT_VIDEO_GEN_MODEL_SELECTION,
      user,
      availability,
    );
    if (!m) {
      return undefined;
    }
    const modelId = Object.values(VideoGenModelId).includes(m.id)
      ? m.id
      : undefined;
    if (!modelId) {
      return undefined;
    }
    return { selectionType: ModelSelectionType.MANUAL, manualModelId: modelId };
  }, [user, availability]);

  const resolvedModelId: VideoGenModelId | undefined =
    currentModelId ??
    (defaultModelSelection?.selectionType === ModelSelectionType.MANUAL
      ? defaultModelSelection.manualModelId
      : undefined);
  const resolvedModel = resolvedModelId
    ? getVideoGenModelById(resolvedModelId)
    : undefined;
  const resolvedVideoBased = resolvedModel;
  const requestRoute =
    resolvedModel && currentFrameImages.length > 0
      ? resolveVideoGenRouteForImageInput(resolvedModel)
      : resolvedModel;
  const videoRequest = requestRoute
    ? resolveVideoRequest(requestRoute, {
        duration: requestedDuration,
        resolution: requestedResolution,
        frameReferences: currentFrameImages,
      })
    : undefined;
  const currentDuration = videoRequest?.durationSeconds ?? requestedDuration;
  const currentResolution = videoRequest?.resolution ?? requestedResolution;
  const isI2VModel = resolvedModel?.inputs.includes("image") ?? false;
  const supportsLastFrame =
    resolvedVideoBased?.supportedFrameImages?.includes("last_frame") ?? false;
  const passthrough = resolvedVideoBased?.allowedPassthroughParameters ?? [];
  const supportsNegativePrompt =
    passthrough.includes("negative_prompt") ||
    passthrough.includes("negativePrompt");

  const durationPresets = buildDurationPresets(
    resolvedVideoBased?.supportedDurations,
  );
  const aspectRatioOptions = modelAspectRatios(
    resolvedVideoBased?.supportedAspectRatios,
  );
  const resolutionOptions = resolvedVideoBased?.supportedResolutions ?? [];

  // When model changes, reset duration/aspectRatio/resolution to valid defaults
  useEffect(() => {
    if (!resolvedModel || isDisabled) {
      return;
    }
    const supportedRatios = modelAspectRatios(
      resolvedModel.supportedAspectRatios,
    );
    const supportedResolutions = resolvedModel.supportedResolutions ?? [];
    if (
      supportedRatios.length > 0 &&
      currentAspectRatio &&
      !supportedRatios.includes(currentAspectRatio)
    ) {
      form?.setValue("aspectRatio", supportedRatios[0]);
    }
    if (
      supportedResolutions.length > 0 &&
      currentResolution &&
      !supportedResolutions.includes(currentResolution)
    ) {
      form?.setValue("resolution", supportedResolutions[0]);
    }
  }, [currentAspectRatio, currentResolution, form, resolvedModel, isDisabled]);

  const appendStyle = (style: string): void => {
    const current = form?.getValues("prompt") ?? "";
    const sep = current.trim().length > 0 ? ", " : "";
    form?.setValue("prompt", `${current}${sep}${style}`);
  };

  if (showModelSelector) {
    return (
      <Div className="flex flex-col gap-4 p-4">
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
          allowedRoles={["video-gen"]}
          modelSelection={workingSelection ?? modelSelection}
          onChange={(sel) => setWorkingSelection(sel ?? undefined)}
          onSelect={(sel) => {
            if (sel !== null) {
              // A filter pick used to be dropped silently, so the default
              // model generated instead of the one the selector showed.
              const pickedId =
                sel.selectionType === ModelSelectionType.MANUAL
                  ? sel.manualModelId
                  : getBestVideoGenModel(sel, user, availability)?.id;
              const modelId = Object.values(VideoGenModelId).find(
                (id) => id === pickedId,
              );
              if (modelId !== undefined) {
                form?.setValue("model", modelId);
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
    <Div className="flex flex-col gap-0">
      {/* Header */}
      <Div className="flex items-center gap-2 px-4 pt-4 pb-3">
        <Div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
          <VideoIcon className="h-3.5 w-3.5 text-primary" />
        </Div>
        <H2 className="border-0 pb-0 text-sm font-semibold">
          {t("post.title")}
        </H2>
      </Div>

      <Div className="flex flex-col gap-4 px-4 pb-4">
        {isDisabled && !result?.videoUrl && (
          <Div className="flex flex-col gap-2 text-sm">
            {form?.watch("prompt") && <Span>{form.watch("prompt")}</Span>}
            <Div className="flex flex-wrap gap-2">
              {currentDuration !== undefined && (
                <Badge variant="outline">
                  {t("post.duration.label")}{" "}
                  {requestedDuration !== undefined &&
                  requestedDuration !== currentDuration
                    ? `${requestedDuration} s → ${currentDuration} s`
                    : `${currentDuration} s`}
                </Badge>
              )}
              {currentResolution && (
                <Badge variant="outline">
                  {t("post.resolution.label")} {currentResolution}
                </Badge>
              )}
            </Div>
          </Div>
        )}
        {!isDisabled && (
          <>
            <FormAlertWidget field={{}} />

            {/* Frame images - only for I2V models */}
            {isI2VModel && (
              <Div className="flex flex-col gap-1.5">
                <Span className="text-xs font-medium text-muted-foreground">
                  {t("post.frameReferences.label")}
                </Span>
                <Input
                  type="url"
                  placeholder={t("post.frameReferences.placeholder")}
                  value={currentFirstFrameUrl}
                  disabled={isDisabled}
                  onChange={(e) => setFrameByRole("first", e.target.value)}
                />
                {supportsLastFrame && (
                  <Input
                    type="url"
                    placeholder={t("post.frameReferences.placeholder")}
                    value={currentLastFrameUrl}
                    disabled={isDisabled}
                    onChange={(e) => setFrameByRole("last", e.target.value)}
                  />
                )}
                <Span className="text-xs text-muted-foreground/70">
                  {t("post.frameReferences.description")}
                </Span>
              </Div>
            )}

            {/* Negative prompt - only when model supports it */}
            {supportsNegativePrompt && (
              <TextareaFieldWidget
                fieldName="negativePrompt"
                field={children.negativePrompt}
              />
            )}

            {/* Prompt */}
            <Div className="flex flex-col gap-1.5">
              <TextareaFieldWidget
                fieldName="prompt"
                field={{
                  ...children.prompt,
                  softMaxLength: getVideoPromptLimit(currentModelId),
                }}
              />
              {/* Style chips */}
              <Div className="flex flex-wrap gap-1.5">
                {STYLE_CHIPS.map((style) => (
                  <Button
                    key={style}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-6 px-2 text-xs rounded-full"
                    disabled={isDisabled}
                    onClick={() => appendStyle(style)}
                  >
                    {style}
                  </Button>
                ))}
              </Div>
            </Div>

            {/* Duration presets - dynamic per model */}
            <Div className="flex flex-col gap-1.5">
              <Span className="text-xs font-medium text-muted-foreground">
                {t("post.duration.label")}
              </Span>
              <Div className="flex gap-2">
                {durationPresets.map((preset) => (
                  <Button
                    key={preset.seconds}
                    type="button"
                    variant={
                      currentDuration === preset.seconds ? "default" : "outline"
                    }
                    size="sm"
                    className="flex-1 h-auto py-2 flex flex-col gap-0.5"
                    disabled={isDisabled}
                    onClick={() => form?.setValue("duration", preset.seconds)}
                  >
                    <Span className="text-xs font-medium">{preset.label}</Span>
                    <Span className="text-xs opacity-70">
                      {preset.sublabel}
                    </Span>
                  </Button>
                ))}
              </Div>
            </Div>

            {/* Aspect ratio - only shown when model supports multiple ratios */}
            {aspectRatioOptions.length > 1 && (
              <Div className="flex flex-col gap-1.5">
                <Span className="text-xs font-medium text-muted-foreground">
                  {t("post.aspectRatio.label")}
                </Span>
                <Div className="flex flex-wrap gap-1.5">
                  {aspectRatioOptions.map((ratio) => (
                    <Button
                      key={ratio}
                      type="button"
                      variant={
                        currentAspectRatio === ratio ? "default" : "outline"
                      }
                      size="sm"
                      className="h-7 px-3 text-xs"
                      disabled={isDisabled}
                      onClick={() => form?.setValue("aspectRatio", ratio)}
                    >
                      {ratio}
                    </Button>
                  ))}
                </Div>
              </Div>
            )}

            {/* Resolution - only shown when model supports multiple resolutions */}
            {resolutionOptions.length > 1 && (
              <Div className="flex flex-col gap-1.5">
                <Span className="text-xs font-medium text-muted-foreground">
                  {t("post.resolution.label")}
                </Span>
                <Div className="flex flex-wrap gap-1.5">
                  {resolutionOptions.map((res) => (
                    <Button
                      key={res}
                      type="button"
                      variant={
                        currentResolution === res ? "default" : "outline"
                      }
                      size="sm"
                      className="h-7 px-3 text-xs"
                      disabled={isDisabled}
                      onClick={() => form?.setValue("resolution", res)}
                    >
                      {res}
                    </Button>
                  ))}
                </Div>
              </Div>
            )}

            {/* Model selector */}
            <Div className="flex flex-col gap-1.5">
              <Div className="flex items-center justify-between">
                <Div className="flex items-center gap-1.5">
                  <Span className="text-xs font-medium text-muted-foreground">
                    {t("post.model.label")}
                  </Span>
                  {isI2VModel && (
                    <Badge variant="secondary" className="text-xs h-4 px-1.5">
                      Image-to-Video
                    </Badge>
                  )}
                </Div>
                {resolvedModelId && (
                  <ModelCreditDisplay
                    modelId={resolvedModelId}
                    variant="badge"
                    badgeVariant="secondary"
                    className="text-xs h-5"
                    locale={locale}
                  />
                )}
              </Div>
              <ModelSelectorTrigger
                modelSelection={modelSelection ?? null}
                allowedRoles={["video-gen"]}
                defaultModelSelection={defaultModelSelection}
                placeholder={t("post.model.label")}
                onClick={
                  isDisabled ? undefined : () => setShowModelSelector(true)
                }
                locale={locale}
                user={user}
              />
            </Div>

            {/* Generate button */}
            <MediaRefusalWarning
              quote={
                requestRoute && videoRequest
                  ? mediaRefusalQuote(
                      requestRoute,
                      videoRequest.catalogProviderCredits,
                    )
                  : undefined
              }
              locale={locale}
            />
            <Div className="flex gap-2">
              <NavigateButtonWidget field={children.backButton} />
              <SubmitButtonWidget<typeof definition.POST>
                field={{
                  text: "post.submitButton.text",
                  loadingText: "post.submitButton.loadingText",
                  icon: "video",
                  variant: "primary",
                }}
              />
            </Div>
          </>
        )}

        {/* Generating state */}
        {isSubmitting && (
          <Div className="flex flex-col items-center justify-center gap-3 py-12 rounded-xl border bg-muted/30">
            <Div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
              <Loader2 className="h-6 w-6 text-primary animate-spin" />
            </Div>
            <Span className="text-sm text-muted-foreground">
              {t("post.submitButton.loadingText")}
            </Span>
            <Span className="text-xs text-muted-foreground/70">
              {t("post.generatingNote")}
            </Span>
          </Div>
        )}

        {/* Result */}
        {!isSubmitting && result?.videoUrl && (
          <Div className="flex flex-col gap-3">
            {/* Video player */}
            <Div className="relative rounded-xl overflow-hidden border bg-black group">
              <Video
                src={resolveMediaSrc(result.videoUrl)}
                controls
                className="w-full max-h-[400px] object-contain"
              />
              {/* Download overlay */}
              <Div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity">
                <ExternalLink
                  href={resolveMediaSrc(result.videoUrl)}
                  download="generated-video.mp4"
                  target="_blank"
                  rel="noreferrer"
                >
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="gap-1.5 shadow-lg"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t("post.download")}
                  </Button>
                </ExternalLink>
              </Div>
            </Div>

            {/* Meta row */}
            <Div className="flex items-center gap-2 flex-wrap">
              {resolvedModel && (
                <Badge variant="secondary" className="text-xs">
                  {resolvedModel.name}
                </Badge>
              )}
              {result.durationSeconds !== undefined && (
                <Badge variant="outline" className="text-xs">
                  {result.durationSeconds}s
                </Badge>
              )}
              {currentAspectRatio && (
                <Badge variant="outline" className="text-xs">
                  {currentAspectRatio}
                </Badge>
              )}
              {(result.outputResolution ?? requestedResolution) && (
                <Badge variant="outline" className="text-xs">
                  {result.outputResolution ?? requestedResolution}
                </Badge>
              )}
              {result.creditCost !== undefined && (
                <Badge variant="outline" className="text-xs">
                  {t("post.response.creditCost")}:{" "}
                  {result.creditCost.toLocaleString(locale, {
                    maximumFractionDigits: 20,
                  })}
                </Badge>
              )}
            </Div>
          </Div>
        )}
      </Div>
    </Div>
  );
}
