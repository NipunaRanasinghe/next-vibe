"use client";

import {
  aspectRatioToImageSize,
  IMAGE_ASPECT_RATIOS,
} from "next-vibe/agent/image-generation/aspect-ratio";
import imageDefinitions from "next-vibe/agent/image-generation/definition";
import { ImageQuality, ImageSize } from "next-vibe/agent/image-generation/enum";
import { scopedTranslation as imageTranslation } from "next-vibe/agent/image-generation/i18n";
import {
  getImageGenModelById,
  ImageGenModelId,
} from "next-vibe/agent/image-generation/models";
import { priceImageGeneration } from "next-vibe/agent/image-generation/pricing";
import { getImagePromptLimit } from "next-vibe/agent/image-generation/prompt-limits";
import {
  fitImageDefaults,
  fitVideoDefaults,
  imageRouteSupport,
  type StudioDefaults,
  videoRouteSupport,
} from "next-vibe/agent/media-studio/defaults/apply";
import { StudioMedia } from "next-vibe/agent/media-studio/history/widget";
import { mediaRefusalQuote } from "next-vibe/agent/models/media-refusal";
import { VIDEO_ASPECT_RATIOS } from "next-vibe/agent/video-generation/aspect-ratio";
import videoDefinitions from "next-vibe/agent/video-generation/definition";
import { scopedTranslation as videoTranslation } from "next-vibe/agent/video-generation/i18n";
import {
  cheapestVideoResolution,
  getVideoGenModelById,
  resolveVideoClipSeconds,
  resolveVideoGenRouteForImageInput,
  resolveVideoRequest,
  VideoGenModelId,
} from "next-vibe/agent/video-generation/models";
import { getVideoPromptLimit } from "next-vibe/agent/video-generation/prompt-limits";
import { Details } from "next-vibe/ui/components/details";
import { Div } from "next-vibe/ui/components/div";
import { Input } from "next-vibe/ui/components/input";
import { Label } from "next-vibe/ui/components/label";
import { Summary } from "next-vibe/ui/components/summary";
import { P } from "next-vibe/ui/components/typography";
import {
  useWidgetForm,
  useWidgetLocale,
  useWidgetOnSubmit,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { TextareaFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/textarea-field/widget";
import { type JSX, useId, useState } from "react";
import { useWatch } from "react-hook-form";

import { scopedTranslation } from "../i18n";
import type { ImageMode } from "./create-kinds";
import {
  ImageModeSwitch,
  isValidStudioMediaReference,
  SourceImageInput,
} from "./image-modes";
import { StudioDefaultsControl } from "./studio-defaults";
import { StudioForm, StudioSelect } from "./studio-form";
import {
  findStudioModel,
  matchEnumValue,
  type StudioModel,
} from "./studio-types";

const dirty = { shouldDirty: true };
const asOption = <T extends string>(value: T): { value: T; label: string } => ({
  value,
  label: value,
});

function ReferenceInput({
  label,
  value,
  onChange,
  requiredHint,
  invalidHint,
}: {
  label: string;
  value?: string;
  onChange: (url: string) => void;
  /** Shown while empty when the model cannot run without this image */
  requiredHint?: string;
  /** Shown when a non-empty URL does not match a supported reference format */
  invalidHint?: string;
}): JSX.Element {
  const id = useId();
  const hintId = useId();
  const trimmed = value?.trim() ?? "";
  const isInvalid = trimmed.length > 0 && !isValidStudioMediaReference(trimmed);
  const showRequiredHint = !!requiredHint && !trimmed;
  const showInvalidHint = isInvalid && !!invalidHint;
  return (
    <Div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="url"
        placeholder="https://"
        value={value ?? ""}
        onChangeText={(text) => onChange(text.trim())}
        required={!!requiredHint}
        aria-invalid={isInvalid || undefined}
        aria-describedby={showInvalidHint || showRequiredHint ? hintId : undefined}
        className="min-h-11"
      />
      {showInvalidHint ? (
        <P id={hintId} className="text-sm text-destructive">
          {invalidHint}
        </P>
      ) : showRequiredHint ? (
        <P id={hintId} className="text-sm text-muted-foreground">
          {requiredHint}
        </P>
      ) : null}
    </Div>
  );
}

export function StudioImage({
  models,
  mode = "generate",
  defaults,
}: {
  models: StudioModel[];
  /** "edit" offers only models that take an input image and requires one. */
  mode?: Exclude<ImageMode, "upscale">;
  /** The account's saved defaults; a model switch applies what fits. */
  defaults: StudioDefaults;
}): JSX.Element {
  const [saved, setSaved] = useState(defaults);
  const form = useWidgetForm<typeof imageDefinitions.POST>();
  const locale = useWidgetLocale();
  const result = useWidgetValue<typeof imageDefinitions.POST>();
  const { t } = scopedTranslation.scopedT(locale);
  const { t: imageT } = imageTranslation.scopedT(locale);
  const id = useWatch({ control: form?.control, name: "model" });
  const model = findStudioModel(models, id);
  const route = id ? getImageGenModelById(id) : undefined;
  const fixed = route?.creditCostPerImage !== undefined ? route : undefined;
  const size =
    useWatch({ control: form?.control, name: "size" }) ?? ImageSize.SQUARE_1024;
  const quality =
    useWatch({ control: form?.control, name: "quality" }) ??
    ImageQuality.STANDARD;
  const aspect = useWatch({ control: form?.control, name: "aspectRatio" });
  // "auto" (and unset) = no ratio goes to the model.
  const ratio = aspect === "auto" ? undefined : aspect;
  const prompt = useWatch({ control: form?.control, name: "prompt" }) ?? "";
  const ref = useWatch({ control: form?.control, name: "inputMediaUrl" });
  const quote = fixed
    ? priceImageGeneration(
        fixed,
        ratio && size === ImageSize.SQUARE_1024
          ? aspectRatioToImageSize(ratio, fixed.supportedSizes)
          : size,
        quality,
        Boolean(ref),
      )
    : undefined;
  const ratios = IMAGE_ASPECT_RATIOS.filter(
    (item) =>
      !fixed?.supportedAspectRatios ||
      fixed.supportedAspectRatios.includes(item),
  );
  const sizes = Object.values(ImageSize).filter(
    (item) => !fixed?.supportedSizes || fixed.supportedSizes.includes(item),
  );
  const qualities = Object.values(ImageQuality).filter((item) =>
    fixed?.supportedQualities?.includes(item),
  );
  return (
    <StudioForm
      kind="image"
      models={models}
      model={model}
      cost={quote?.creditCost ?? model?.rate}
      estimateModelCost={(candidate) => {
        const candidateId = matchEnumValue(
          Object.values(ImageGenModelId),
          candidate.id,
        );
        const candidateRoute = candidateId
          ? getImageGenModelById(candidateId)
          : undefined;
        if (
          !candidateRoute ||
          candidateRoute.creditCostPerImage === undefined
        ) {
          return candidate.rate;
        }
        return priceImageGeneration(
          candidateRoute,
          ratio && size === ImageSize.SQUARE_1024
            ? aspectRatioToImageSize(ratio, candidateRoute.supportedSizes)
            : size,
          quality,
          Boolean(ref),
        ).creditCost;
      }}
      refusalQuote={
        fixed && quote
          ? mediaRefusalQuote(fixed, quote.catalogProviderCredits)
          : undefined
      }
      ready={
        !!prompt.trim() &&
        // The counter under the prompt turns red; the model refuses longer.
        prompt.length <= getImagePromptLimit(id, Boolean(ref)) &&
        (mode === "edit" || model?.requiresImage
          ? isValidStudioMediaReference(ref)
          : !ref?.trim() || isValidStudioMediaReference(ref))
      }
      leading={<ImageModeSwitch mode={mode} />}
      submitLabel={mode === "edit" ? t("submitEdit") : undefined}
      onModel={(value) => {
        const next = matchEnumValue(Object.values(ImageGenModelId), value);
        if (!next) {
          return;
        }
        const option = getImageGenModelById(next);
        form?.setValue("model", next, dirty);
        const selectedSize = Object.values(ImageSize).find(
          (s) =>
            option?.creditCostPerImage !== undefined &&
            option.supportedSizes?.includes(s),
        );
        // The saved format, as far as the new model supports it.
        const fitted = fitImageDefaults(
          saved.image,
          imageRouteSupport(next),
          Boolean(ref),
        );
        form?.setValue(
          "size",
          fitted.size ?? selectedSize ?? ImageSize.SQUARE_1024,
          dirty,
        );
        form?.setValue(
          "quality",
          fitted.quality ?? ImageQuality.STANDARD,
          dirty,
        );
        form?.setValue("aspectRatio", fitted.aspectRatio ?? "auto", dirty);
        if (!option?.inputs.includes("image") && mode !== "edit") {
          form?.setValue("inputMediaUrl", undefined, dirty);
        }
      }}
      result={
        result?.refusal ? (
          <Div role="alert" className="text-sm text-destructive">
            {result.refusal.message}
          </Div>
        ) : (
          <StudioMedia
            kind="image"
            url={result?.imageUrl}
            title={prompt}
            model={id}
          />
        )
      }
    >
      {mode === "edit" && (
        <SourceImageInput
          label={t("editSource")}
          value={ref}
          onChange={(url) => form?.setValue("inputMediaUrl", url, dirty)}
        />
      )}
      <TextareaFieldWidget
        fieldName="prompt"
        field={{
          ...imageDefinitions.POST.fields.children.prompt,
          rows: 4,
          softMaxLength: getImagePromptLimit(id, Boolean(ref)),
        }}
      />
      {mode === "generate" && route?.inputs.includes("image") && (
        <ReferenceInput
          label={t("reference")}
          value={ref}
          onChange={(url) =>
            form?.setValue("inputMediaUrl", url || undefined, dirty)
          }
          invalidHint={t("sourceHint")}
        />
      )}
      <Div className="grid gap-4 sm:grid-cols-2">
        {sizes.length > 0 && (
          <StudioSelect
            label={t("size")}
            name="size"
            value={size}
            options={sizes.map((v) => ({ value: v, label: imageT(v) }))}
            onChange={(v) => {
              form?.setValue("size", v, dirty);
              form?.setValue("aspectRatio", "auto", dirty);
            }}
          />
        )}
        <StudioSelect
          label={t("ratio")}
          name="aspectRatio"
          value={
            ratio ??
            (size === ImageSize.PORTRAIT_1792
              ? "9:16"
              : size === ImageSize.LANDSCAPE_1792
                ? "16:9"
                : "auto")
          }
          options={[
            { value: "auto" as const, label: t("ratioAuto") },
            ...ratios.map(asOption),
          ]}
          onChange={(v) => {
            form?.setValue("aspectRatio", v, dirty);
            if (v !== "auto") {
              form?.setValue(
                "size",
                aspectRatioToImageSize(v, fixed?.supportedSizes),
                dirty,
              );
            }
          }}
        />
        <StudioSelect
          label={t("quality")}
          name="quality"
          value={quality}
          options={qualities.map((v) => ({ value: v, label: imageT(v) }))}
          onChange={(v) => form?.setValue("quality", v, dirty)}
        />
      </Div>
      <StudioDefaultsControl
        kind="image"
        current={{
          kind: "image",
          model: id,
          aspectRatio: ratio ?? "auto",
          size: sizes.length > 0 ? size : undefined,
          quality: qualities.length > 0 ? quality : undefined,
        }}
        saved={saved}
        onSaved={setSaved}
      />
    </StudioForm>
  );
}

export function StudioVideo({
  models,
  defaults,
}: {
  models: StudioModel[];
  /** The account's saved defaults; a model switch applies what fits. */
  defaults: StudioDefaults;
}): JSX.Element {
  const [saved, setSaved] = useState(defaults);
  const form = useWidgetForm<typeof videoDefinitions.POST>();
  const submit = useWidgetOnSubmit();
  const result = useWidgetValue<typeof videoDefinitions.POST>();
  const locale = useWidgetLocale();
  const { t } = scopedTranslation.scopedT(locale);
  const id = useWatch({ control: form?.control, name: "model" });
  const model = findStudioModel(models, id);
  const selectedRoute = id ? getVideoGenModelById(id) : undefined;
  const frames = useWatch({ control: form?.control, name: "frameReferences" });
  const route =
    selectedRoute && frames?.length
      ? resolveVideoGenRouteForImageInput(selectedRoute)
      : selectedRoute;
  const requested =
    useWatch({ control: form?.control, name: "duration" }) ??
    route?.defaultDurationSeconds ??
    5;
  const selectedResolution = useWatch({
    control: form?.control,
    name: "resolution",
  });
  const quote = route
    ? resolveVideoRequest(route, {
        saveToStudio: true,
        duration: requested,
        resolution:
          selectedResolution &&
          route.supportedResolutions?.includes(selectedResolution)
            ? selectedResolution
            : undefined,
        frameReferences: frames,
      })
    : undefined;
  const seconds = quote?.durationSeconds ?? requested;
  const durationOptions = [
    ...new Set(
      (route?.supportedDurations?.length
        ? route.supportedDurations.map(Number)
        : [seconds, 5, 10, 15]
      ).map((s) => (route ? resolveVideoClipSeconds(route, s) : s)),
    ),
  ].toSorted((a, b) => a - b);
  const resolution = quote?.resolution;
  const ratio = useWatch({ control: form?.control, name: "aspectRatio" });
  const ratios = VIDEO_ASPECT_RATIOS.filter(
    (v) =>
      !route?.supportedAspectRatios || route.supportedAspectRatios.includes(v),
  );
  const prompt = useWatch({ control: form?.control, name: "prompt" }) ?? "";
  const updateFrame = (role: "first" | "last", url: string): void => {
    const next = (frames ?? []).filter((frame) => frame.role !== role);
    if (url) {
      next.push({ role, url });
    }
    form?.setValue("frameReferences", next.length ? next : undefined, dirty);
  };
  const negativePrompt = route?.allowedPassthroughParameters?.some(
    (param) => param === "negativePrompt" || param === "negative_prompt",
  );
  const optionalFirstFrame =
    !model?.requiresImage && route?.inputs.includes("image");
  const lastFrame = route?.supportedFrameImages?.includes("last_frame");
  return (
    <StudioForm
      kind="video"
      models={models}
      model={model}
      cost={quote?.creditCost}
      estimateModelCost={(candidate) => {
        const candidateId = matchEnumValue(
          Object.values(VideoGenModelId),
          candidate.id,
        );
        const candidateRoute = candidateId
          ? getVideoGenModelById(candidateId)
          : undefined;
        if (!candidateRoute) {
          return undefined;
        }
        return resolveVideoRequest(candidateRoute, {
          saveToStudio: true,
          duration: requested,
          resolution:
            selectedResolution &&
            candidateRoute.supportedResolutions?.includes(selectedResolution)
              ? selectedResolution
              : undefined,
          frameReferences: frames,
        }).creditCost;
      }}
      refusalQuote={
        route && quote
          ? mediaRefusalQuote(route, quote.catalogProviderCredits)
          : undefined
      }
      videoQuote={
        quote && {
          seconds,
          resolution,
          onSubmit: () => {
            form?.setValue("resolution", resolution, dirty);
            form?.setValue("duration", seconds, dirty);
            form?.setValue("quotedCredits", quote.creditCost, dirty);
            submit?.();
          },
        }
      }
      ready={
        !!quote &&
        !!prompt.trim() &&
        prompt.length <= getVideoPromptLimit(id) &&
        (!model?.requiresImage ||
          Boolean(
            frames?.some(
              (f) => f.role === "first" && isValidStudioMediaReference(f.url),
            ),
          )) &&
        (!frames || frames.every((f) => isValidStudioMediaReference(f.url)))
      }
      onModel={(value) => {
        const next = matchEnumValue(Object.values(VideoGenModelId), value);
        if (!next) {
          return;
        }
        form?.setValue("model", next, dirty);
        const option = getVideoGenModelById(next);
        // The saved format, as far as the new model supports it.
        const fitted = fitVideoDefaults(
          saved.video,
          videoRouteSupport(next, false),
        );
        form?.setValue(
          "duration",
          fitted.duration ??
            (option ? resolveVideoClipSeconds(option, requested) : 5),
          dirty,
        );
        form?.setValue("aspectRatio", fitted.aspectRatio ?? "auto", dirty);
        form?.setValue(
          "resolution",
          fitted.resolution ?? cheapestVideoResolution(option),
          dirty,
        );
        form?.setValue("frameReferences", undefined, dirty);
        form?.setValue("negativePrompt", undefined, dirty);
      }}
      result={
        <StudioMedia
          kind="video"
          url={result?.videoUrl}
          title={prompt}
          model={id}
        />
      }
    >
      <TextareaFieldWidget
        fieldName="prompt"
        field={{
          ...videoDefinitions.POST.fields.children.prompt,
          rows: 4,
          softMaxLength: getVideoPromptLimit(id),
        }}
      />
      {model?.requiresImage ? (
        <ReferenceInput
          label={t("reference")}
          value={frames?.find((f) => f.role === "first")?.url}
          onChange={(url) => updateFrame("first", url)}
          requiredHint={t("startImageRequired")}
          invalidHint={t("sourceHint")}
        />
      ) : null}
      <Div className="grid grid-cols-3 gap-2 sm:gap-4">
        <StudioSelect
          label={t("duration")}
          name="duration"
          value={String(seconds)}
          options={durationOptions.map((s) => ({
            value: String(s),
            label: `${String(s)} s`,
          }))}
          onChange={(v) => form?.setValue("duration", Number(v), dirty)}
        />
        <StudioSelect
          label={t("ratio")}
          name="aspectRatio"
          value={ratio ?? "auto"}
          options={[
            { value: "auto" as const, label: t("ratioAuto") },
            ...ratios.map(asOption),
          ]}
          onChange={(v) => form?.setValue("aspectRatio", v, dirty)}
        />
        <StudioSelect
          label={videoTranslation.scopedT(locale).t("post.resolution.label")}
          name="resolution"
          value={resolution}
          options={(route?.supportedResolutions ?? []).map(asOption)}
          onChange={(v) => form?.setValue("resolution", v, dirty)}
        />
      </Div>
      <StudioDefaultsControl
        kind="video"
        current={{
          kind: "video",
          model: id,
          aspectRatio: ratio ?? "auto",
          duration: seconds,
          resolution,
        }}
        saved={saved}
        onSaved={setSaved}
      />
      {(optionalFirstFrame || lastFrame || negativePrompt) && (
        <Details className="rounded-lg border px-3">
          <Summary className="cursor-pointer py-3 text-sm font-medium">
            {t("moreOptions")}
          </Summary>
          <Div className="grid gap-4 pb-3">
            {optionalFirstFrame && (
              <ReferenceInput
                label={t("reference")}
                value={frames?.find((f) => f.role === "first")?.url}
                onChange={(url) => updateFrame("first", url)}
                invalidHint={t("sourceHint")}
              />
            )}
            {lastFrame && (
              <ReferenceInput
                label={t("lastFrame")}
                value={frames?.find((f) => f.role === "last")?.url}
                onChange={(url) => updateFrame("last", url)}
                invalidHint={t("sourceHint")}
              />
            )}
            {negativePrompt && (
              <TextareaFieldWidget
                fieldName="negativePrompt"
                field={videoDefinitions.POST.fields.children.negativePrompt}
              />
            )}
          </Div>
        </Details>
      )}
    </StudioForm>
  );
}
