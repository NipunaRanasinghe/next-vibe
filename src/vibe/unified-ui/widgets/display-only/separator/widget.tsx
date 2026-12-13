"use client";
import { Div } from "next-vibe/ui/components/div";
import { Separator } from "next-vibe/ui/components/separator";
import { Span } from "next-vibe/ui/components/span";
import type { JSX } from "react";

import type { CreateApiEndpointAny } from "../../../../core/definition/endpoint-base";
import { SpacingSize } from "../../../../core/definition/enums";
import { cn } from "../../../_shared/cn";
import type { ReactStaticWidgetProps } from "../../../_shared/react-types";
import type { FieldUsageConfig } from "../../../_shared/types";
import { useWidgetTranslation } from "../../../_shared/use-widget-context";
import type { SeparatorWidgetConfig } from "./types";

/**
 * Separator Widget - Renders a horizontal line divider
 * Useful for visually separating sections of content
 */
export function SeparatorWidget<
  TEndpoint extends CreateApiEndpointAny,
  TKey extends (TEndpoint extends CreateApiEndpointAny
    ? TEndpoint["scopedTranslation"]["ScopedTranslationKey"]
    : never),
  TSchemaType extends "widget",
>({
  field,
}: ReactStaticWidgetProps<
  TEndpoint,
  FieldUsageConfig,
  SeparatorWidgetConfig<TKey, FieldUsageConfig, TSchemaType>
>): JSX.Element {
  const t = useWidgetTranslation<TEndpoint>();
  const {
    spacingTop = SpacingSize.NORMAL,
    spacingBottom = SpacingSize.NORMAL,
    label,
  } = field;

  const topSpacing =
    spacingTop === SpacingSize.COMPACT
      ? "mt-2"
      : spacingTop === SpacingSize.NORMAL
        ? "mt-4"
        : "mt-6";
  const bottomSpacing =
    spacingBottom === SpacingSize.COMPACT
      ? "mb-2"
      : spacingBottom === SpacingSize.NORMAL
        ? "mb-4"
        : "mb-6";

  const translatedLabel = label ? t(label) : undefined;

  if (translatedLabel) {
    return (
      <Div
        className={cn(
          "flex items-center gap-3",
          topSpacing,
          bottomSpacing,
          field.className,
        )}
      >
        <Separator className="flex-1" />
        <Span className="text-xs text-muted-foreground/70 uppercase tracking-wider font-medium">
          {translatedLabel}
        </Span>
        <Separator className="flex-1" />
      </Div>
    );
  }

  return (
    <Separator className={cn(topSpacing, bottomSpacing, field.className)} />
  );
}

SeparatorWidget.displayName = "SeparatorWidget";

export default SeparatorWidget;
