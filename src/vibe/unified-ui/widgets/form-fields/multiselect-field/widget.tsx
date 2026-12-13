/**
 * MultiSelect Field Widget - Platform-agnostic React implementation
 * Multiple selection from predefined options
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
import { AlertCircle } from "next-vibe/ui/components/icons/AlertCircle";
import { Info } from "next-vibe/ui/components/icons/Info";
import { MultiSelect } from "next-vibe/ui/components/multi-select";
import { Span } from "next-vibe/ui/components/span";
import type { JSX } from "react";
import { useMemo } from "react";
import { z } from "zod";

import type { CreateApiEndpointAny } from "../../../../core/definition/endpoint-base";
import { getLanguageFromLocale } from "../../../../core/i18n/core/language-utils";
import { isCountryOptionSet } from "../../../../core/i18n/core/regions";
import { cn } from "../../../_shared/cn";
import type { ReactFormFieldProps } from "../../../_shared/react-types";
import type { ArrayWidgetSchema } from "../../../_shared/schema-constraints";
import type { FieldUsageConfig } from "../../../_shared/types";
import {
  useWidgetContext,
  useWidgetDisabled,
  useWidgetForm,
  useWidgetLocale,
} from "../../../_shared/use-widget-context";
import { scopedTranslation as unifiedInterfaceScopedTranslation } from "../../../hooks/i18n";
import { getTheme } from "../_shared/constants";
import { sortCountrySelectOptions } from "../_shared/country-combobox";
import { useFormFieldDescriptionStyle } from "../_shared/description-style";
import { FieldInfoTooltip } from "../_shared/field-info-tooltip";
import { getFieldStyleClassName } from "../_shared/styling";
import { getFieldValidationState } from "../_shared/validation";
import type { MultiSelectFieldWidgetConfig } from "./types";

const stringArraySchema = z.array(z.coerce.string());

export function MultiSelectFieldWidget<
  TEndpoint extends CreateApiEndpointAny,
  TKey extends (TEndpoint extends CreateApiEndpointAny
    ? TEndpoint["scopedTranslation"]["ScopedTranslationKey"]
    : never),
  TSchema extends ArrayWidgetSchema,
  TUsage extends FieldUsageConfig,
>({
  field,

  fieldName,
}: ReactFormFieldProps<
  TEndpoint,
  TUsage,
  MultiSelectFieldWidgetConfig<TKey, TSchema, TUsage>
>): JSX.Element {
  const { t: tField } = useWidgetContext();
  const locale = useWidgetLocale();
  const form = useWidgetForm();
  const isDisabled = useWidgetDisabled();

  const { t: widgetT } = unifiedInterfaceScopedTranslation.scopedT(locale);

  const theme = getTheme(field.theme);
  const descriptionStyle = useFormFieldDescriptionStyle(theme.descriptionStyle);
  const isCountrySelect = isCountryOptionSet(field.options);
  const language = getLanguageFromLocale(locale);
  const resolvedOptions = useMemo(() => {
    const mapped = field.options.map((option) => ({
      value: String(option.value),
      label:
        option.translateLabel?.(locale) ??
        tField(option.label, option.labelParams),
      disabled: option.disabled,
    }));
    if (!isCountrySelect) {
      return mapped;
    }
    return sortCountrySelectOptions(mapped, language).map((option) => ({
      value: option.value,
      label: option.flag ? `${option.flag} ${option.label}` : option.label,
      disabled: option.disabled,
    }));
  }, [field.options, isCountrySelect, language, locale, tField]);
  if (!form || !fieldName) {
    return <Div>{widgetT("widgets.formField.requiresContext")}</Div>;
  }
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

        const parsedMultiselect = stringArraySchema.safeParse(formField.value);
        const multiselectValue: string[] = parsedMultiselect.success
          ? parsedMultiselect.data
          : [];

        return (
          <FormItem
            className={cn(styleClassName.containerClassName, field.className)}
          >
            <Div className="flex flex-col gap-1">
              <Div className="flex flex-row items-center gap-1.5">
                <FormLabel
                  className={cn(
                    styleClassName.labelClassName,
                    "flex items-center gap-1.5",
                  )}
                >
                  <Span>{field.label && tField(field.label)}</Span>
                  {field.label && style === "asterisk" && isRequired && (
                    <Span className="text-info font-bold">*</Span>
                  )}
                </FormLabel>
                {field.description && descriptionStyle === "tooltip" && (
                  <FieldInfoTooltip
                    text={tField(field.description)}
                    label={field.label ? tField(field.label) : undefined}
                  />
                )}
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

            <FormControl>
              <MultiSelect
                aria-label={field.label ? tField(field.label) : undefined}
                options={resolvedOptions}
                value={multiselectValue}
                onChange={(newValue) => {
                  const hasNumericOptions = field.options.some(
                    (opt) => typeof opt.value === "number",
                  );
                  formField.onChange(
                    hasNumericOptions ? newValue.map(Number) : newValue,
                  );
                }}
                placeholder={
                  field.placeholder ? tField(field.placeholder) : undefined
                }
                disabled={isDisabled || field.disabled || field.readonly}
                maxSelections={field.maxSelections}
                searchable={field.searchable}
                className={styleClassName.inputClassName}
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

export default MultiSelectFieldWidget;
