/**
 * Badge Widget - Platform-agnostic React implementation
 * Displays badges with variant-based styling
 */

"use client";
import { Badge } from "next-vibe/ui/components/badge";
import type { JSX } from "react";
import { z } from "zod";

import type { CreateApiEndpointAny } from "../../../../core/definition/endpoint-base";
import { cn } from "../../../_shared/cn";
import type {
  ReactRequestResponseWidgetProps,
  ReactStaticWidgetProps,
  ReactWidgetPropsNoValue,
} from "../../../_shared/react-types";
import type { FieldUsageConfig } from "../../../_shared/types";
import {
  useWidgetContext,
  useWidgetForm,
} from "../../../_shared/use-widget-context";
import { type BadgeValue, findEnumLabel, findEnumToneClass } from "./shared";
import type { BadgeWidgetConfig, BadgeWidgetSchema } from "./types";

const badgeValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.undefined(),
]);

/**
 * Badge Widget - Displays badges with variant-based styling
 *
 * Renders a badge with color-coded styling based on semantic meaning or custom variants.
 * Supports multiple data sources with consistent rendering across platforms.
 *
 * UI Config Options:
 * - text: Static translation key for fixed badge text
 * - enumOptions: Array of { value, label } for enum value mapping (labels are translation keys)
 * - variant: "default" | "success" | "warning" | "error" | "info" (semantic styling)
 *
 * Data Sources (priority order):
 * 1. Static text from field.text
 * 2. Enum label from field.enumOptions matched by value
 * 3. Badge data from value (string, number, or { text, variant, icon })
 *
 * Variant Mapping:
 * - error → destructive (red)
 * - info → secondary (blue/gray)
 * - success → success (green)
 * - warning → outline (bordered yellow)
 * - default → default (standard badge)
 *
 * Data Formats Supported:
 * - string: Direct text (translated if translation key exists)
 * - number: Numeric display (converted to string)
 * - { text: string, variant?: string, icon?: string }: Full badge object
 * - null/undefined: Shows "—" placeholder
 */
/**
 * Get size className for badge
 */
function getBadgeSizeClass(size?: string): string {
  switch (size) {
    case "xs":
      return "text-xs px-1.5 py-0";
    case "sm":
      return "text-xs px-2 py-0.5";
    case "lg":
      return "text-sm px-3 py-1";
    case "base":
    default:
      return ""; // Use default badge styling
  }
}

export function BadgeWidget<
  TEndpoint extends CreateApiEndpointAny,
  TKey extends (TEndpoint extends CreateApiEndpointAny
    ? TEndpoint["scopedTranslation"]["ScopedTranslationKey"]
    : never),
  TUsage extends FieldUsageConfig,
>(
  props: TUsage extends { response: true }
    ? ReactRequestResponseWidgetProps<
        TEndpoint,
        TUsage,
        BadgeWidgetConfig<TKey, BadgeWidgetSchema, TUsage, "primitive">
      >
    : TUsage extends { request?: never; response?: never }
      ? ReactStaticWidgetProps<
          TEndpoint,
          TUsage,
          BadgeWidgetConfig<TKey, never, TUsage, "widget">
        >
      : ReactWidgetPropsNoValue<
          TEndpoint,
          TUsage,
          BadgeWidgetConfig<TKey, BadgeWidgetSchema, TUsage, "primitive">
        >,
): JSX.Element {
  const { field } = props;
  const fieldName = "fieldName" in props ? props.fieldName : undefined;
  const { t: tField } = useWidgetContext();
  const form = useWidgetForm();
  const {
    text: staticText,
    enumOptions: declaredEnumOptions,
    options: declaredOptions,
    variant: declaredVariant,
    size,
    className,
  } = field;
  const usage = "usage" in field ? field.usage : undefined;

  const enumOptions = declaredEnumOptions ?? declaredOptions;
  const badgeVariant = declaredVariant ?? "outline";
  const sizeClass = getBadgeSizeClass(size);

  // Get value from form for request fields, otherwise from value
  let value: BadgeValue = undefined;
  if (usage?.request && fieldName && form) {
    const watched = badgeValueSchema.safeParse(form.watch(fieldName));
    if (watched.success) {
      value = watched.data;
    }
    if (!value && "value" in field) {
      const parsed = badgeValueSchema.safeParse(field.value);
      if (parsed.success) {
        value = parsed.data;
      }
    }
  } else if ("value" in field) {
    const parsed = badgeValueSchema.safeParse(field.value);
    if (parsed.success) {
      value = parsed.data;
    }
  }

  // Per-value tone from the definition (e.g. a status colour per enum value).
  const getToneClass: ((value: BadgeValue) => string) | undefined =
    field.getClassName;
  // Otherwise the enum's semantic colour (explicit option tone, or derived
  // from the value: draft grey, paid green, overdue red, ...). A definition
  // that sets its own variant keeps it.
  const toneClass =
    value !== undefined && getToneClass
      ? getToneClass(value)
      : declaredVariant === undefined
        ? findEnumToneClass(value, enumOptions)
        : undefined;

  // Boolean flag with a static label ("Enabled", "2FA Required"): the label
  // states the flag, so it shows only when the flag is true.
  if (typeof value === "boolean") {
    return value && staticText ? (
      <Badge
        variant={badgeVariant}
        className={cn("w-fit", sizeClass, className, toneClass)}
      >
        {tField(staticText)}
      </Badge>
    ) : (
      <></>
    );
  }

  // value is properly typed from schema - no assertions needed
  // Handle enum options - find matching label for value
  if (enumOptions) {
    const enumLabel = findEnumLabel(value, enumOptions, tField);
    if (enumLabel) {
      return (
        <Badge
          variant={badgeVariant}
          className={cn("w-fit", sizeClass, className, toneClass)}
        >
          {enumLabel}
        </Badge>
      );
    }
  }

  // Handle null/empty case
  if (!value) {
    // Handle static text from UI config
    if (staticText) {
      const translatedText = tField(staticText);

      return (
        <Badge
          variant={badgeVariant}
          className={cn("w-fit", sizeClass, className, toneClass)}
        >
          {translatedText}
        </Badge>
      );
    }
    return <></>;
  }

  // Handle string value as translation key
  if (typeof value === "string") {
    const translatedText = tField(value);

    return (
      <Badge
        variant={badgeVariant}
        className={cn("w-fit", sizeClass, className, toneClass)}
      >
        {translatedText}
      </Badge>
    );
  }

  return (
    <Badge
      variant={badgeVariant}
      className={cn("w-fit", sizeClass, className, toneClass)}
    >
      {value}
    </Badge>
  );
}

BadgeWidget.displayName = "BadgeWidget";

export default BadgeWidget;
