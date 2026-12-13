/**
 * Icon Field Widget - Platform-agnostic React implementation
 * Icon picker/selector field
 */

"use client";

import { Badge } from "next-vibe/ui/components/badge";
import { Div } from "next-vibe/ui/components/div";
import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "next-vibe/ui/components/form/form";
import { IconPicker } from "next-vibe/ui/components/icon-picker";
import { AlertCircle } from "next-vibe/ui/components/icons/AlertCircle";
import { Info } from "next-vibe/ui/components/icons/Info";
import { Span } from "next-vibe/ui/components/span";
import type { JSX } from "react";

import type {
  IconSchemaNullishType,
  IconSchemaOptionalType,
  IconSchemaType,
} from "../../../../core/definition/common.schema";
import type { CreateApiEndpointAny } from "../../../../core/definition/endpoint-base";
import { cn } from "../../../_shared/cn";
import type { ReactFormFieldProps } from "../../../_shared/react-types";
import type { FieldUsageConfig } from "../../../_shared/types";
import {
  useWidgetDisabled,
  useWidgetForm,
  useWidgetLocale,
  useWidgetTranslation,
} from "../../../_shared/use-widget-context";
import { scopedTranslation as unifiedInterfaceScopedTranslation } from "../../../hooks/i18n";
import { getTheme } from "../_shared/constants";
import { FieldInfoTooltip } from "../_shared/field-info-tooltip";
import { getFieldStyleClassName } from "../_shared/styling";
import { getFieldValidationState } from "../_shared/validation";
import type { IconFieldWidgetConfig } from "./types";

export function IconFieldWidget<
  TEndpoint extends CreateApiEndpointAny,
  TKey extends (TEndpoint extends CreateApiEndpointAny
    ? TEndpoint["scopedTranslation"]["ScopedTranslationKey"]
    : never),
  TSchema extends
    | IconSchemaType
    | IconSchemaOptionalType
    | IconSchemaNullishType,
  TUsage extends FieldUsageConfig,
>({
  field,
  fieldName,
}: ReactFormFieldProps<
  TEndpoint,
  TUsage,
  IconFieldWidgetConfig<TKey, TSchema, TUsage>
>): JSX.Element {
  const tField = useWidgetTranslation<TEndpoint>();
  const locale = useWidgetLocale();
  const form = useWidgetForm();
  const isDisabled = useWidgetDisabled();

  const { t: widgetT } = unifiedInterfaceScopedTranslation.scopedT(locale);

  if (!form || !fieldName) {
    return <Div>{widgetT("widgets.formField.requiresContext")}</Div>;
  }
  const theme = getTheme(field.theme);
  const descriptionStyle = theme.descriptionStyle;
  const isRequired = !field.schema.isOptional();

  return (
    <FormField
      control={form.control}
      name={fieldName}
      render={({ field: formField, fieldState }) => {
        const validationState = getFieldValidationState(
          formField.value,
          fieldState.error,
          isRequired,
        );
        const styleClassName = getFieldStyleClassName(validationState, theme);
        const { style } = theme;

        return (
          <FormItem
            className={cn(styleClassName.containerClassName, field.className)}
          >
            {field.label && (
              <Div className="flex flex-col gap-1">
                <Div className="flex flex-row items-center gap-1.5">
                  <FormLabel
                    className={cn(
                      styleClassName.labelClassName,
                      "flex items-center gap-1.5",
                    )}
                  >
                    <Span>{tField(field.label)}</Span>
                    {field.label && style === "asterisk" && isRequired && (
                      <Span className="text-info font-bold">*</Span>
                    )}
                    {field.description && descriptionStyle === "tooltip" && (
                      <FieldInfoTooltip
                        text={tField(field.description)}
                        label={field.label ? tField(field.label) : undefined}
                      />
                    )}
                  </FormLabel>
                  {style === "badge" && isRequired && (
                    <Badge
                      variant="secondary"
                      className="text-xs px-2 py-0.5 bg-info/10 text-info border-info/20"
                    >
                      {widgetT("widgets.formFields.common.required")}
                    </Badge>
                  )}
                </Div>
                {field.description && descriptionStyle === "inline" && (
                  <Div className={styleClassName.inlineDescriptionClassName}>
                    <Info className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
                    <Span>{tField(field.description)}</Span>
                  </Div>
                )}
              </Div>
            )}

            <FormControl>
              <IconPicker
                value={formField.value}
                onChange={(iconKey) => formField.onChange(iconKey)}
                className={styleClassName.inputClassName}
                size={field.size || "default"}
                name={formField.name}
                disabled={isDisabled || field.disabled || field.readonly}
              />
            </FormControl>

            {fieldState.error && (
              <Div className={styleClassName.errorClassName}>
                <AlertCircle className="h-4 w-4" />
                <FormMessage t={tField} />
              </Div>
            )}
          </FormItem>
        );
      }}
    />
  );
}

export default IconFieldWidget;
