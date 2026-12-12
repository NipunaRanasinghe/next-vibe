"use client";

import { Badge } from "next-vibe/ui/components/badge";
import { Div } from "next-vibe/ui/components/div";
import { Download } from "next-vibe/ui/components/icons/Download";
import { Film } from "next-vibe/ui/components/icons/Film";
import { Loader2 } from "next-vibe/ui/components/icons/Loader2";
import { ExternalLink } from "next-vibe/ui/components/link";
import { Span } from "next-vibe/ui/components/span";
import { H2 } from "next-vibe/ui/components/typography";
import { Video } from "next-vibe/ui/components/video";
import {
  useWidgetForm,
  useWidgetIsSubmitting,
  useWidgetLocale,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { BooleanFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/boolean-field/widget";
import { NumberFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/number-field/widget";
import { TextArrayFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/text-array-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { NavigateButtonWidget } from "next-vibe/unified-ui/widgets/interactive/navigate-button/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import type { JSX } from "react";

import { resolveMediaSrc } from "../chat/storage/media-src";
import { formatClipLength } from "../shared/clip-length";
import type definition from "./definition";
import { scopedTranslation } from "./i18n";

interface CustomWidgetProps {
  field: (typeof definition.POST)["fields"];
}

export function VideoConcatContainer({
  field,
}: CustomWidgetProps): JSX.Element {
  const locale = useWidgetLocale();
  const { t } = scopedTranslation.scopedT(locale);
  const form = useWidgetForm<typeof definition.POST>();
  const result = useWidgetValue<typeof definition.POST>();
  const isSubmitting = useWidgetIsSubmitting();
  const children = field.children;
  const src = result?.videoUrl ? resolveMediaSrc(result.videoUrl) : undefined;

  return (
    <Div className="flex flex-col gap-0">
      <Div className="flex items-center gap-2 px-4 pb-3 pt-4">
        <Div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10">
          <Film className="h-3.5 w-3.5 text-primary" />
        </Div>
        <H2 className="border-0 pb-0 text-sm font-semibold">
          {t("post.title")}
        </H2>
      </Div>

      <Div className="flex flex-col gap-4 px-4 pb-4">
        <FormAlertWidget field={{}} />
        {form && (
          <>
            <TextArrayFieldWidget
              fieldName="videoUrls"
              field={children.videoUrls}
            />
            <BooleanFieldWidget
              fieldName="reencode"
              field={children.reencode}
            />
            <NumberFieldWidget fieldName="crf" field={children.crf} />
            <Div className="flex items-center gap-2">
              <NavigateButtonWidget field={children.backButton} />
              <SubmitButtonWidget<typeof definition.POST>
                field={{
                  text: "post.submitButton.label",
                  loadingText: "post.submitButton.loadingText",
                  icon: "film",
                  variant: "primary",
                }}
              />
              <Span className="ml-auto text-xs font-medium text-muted-foreground">
                {t("widget.free")}
              </Span>
            </Div>
          </>
        )}

        {isSubmitting && (
          <Div className="flex items-center gap-3 rounded-xl border bg-muted/30 p-4">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <Span className="text-sm text-muted-foreground">
              {t("widget.joining")}
            </Span>
          </Div>
        )}

        {!isSubmitting && src && result && (
          <Div className="flex flex-col gap-3 rounded-xl border bg-gradient-to-br from-primary/5 via-background to-muted/30 p-4">
            <Div className="flex items-center gap-3">
              <Div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/15">
                <Film className="h-5 w-5 text-primary" />
              </Div>
              <Div className="min-w-0 flex-1">
                <Span className="block truncate text-sm font-medium">
                  {t("post.success.description")}
                </Span>
                <Span className="block text-xs tabular-nums text-muted-foreground">
                  {t(
                    "widget.duration",
                    formatClipLength(result.durationSeconds),
                  )}
                </Span>
              </Div>
              <ExternalLink
                href={src}
                download={true}
                title={t("widget.download")}
                aria-label={t("widget.download")}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md hover:bg-muted"
              >
                <Download className="h-4 w-4" />
              </ExternalLink>
            </Div>
            <Video
              controls
              playsInline
              preload="metadata"
              src={src}
              className="w-full max-h-[420px] rounded-lg border bg-black"
            />
            <Div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary" className="text-xs">
                {t("widget.clips", { count: result.clipCount })}
              </Badge>
              <Badge variant="outline" className="text-xs">
                {result.reencoded ? t("widget.reencoded") : t("widget.copied")}
              </Badge>
              <Badge variant="outline" className="text-xs">
                {t("widget.free")}
              </Badge>
            </Div>
          </Div>
        )}
      </Div>
    </Div>
  );
}
