/**
 * Select Field Widget - Platform-agnostic React implementation
 * Dropdown selection from predefined options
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "next-vibe/ui/components/select";
import { Span } from "next-vibe/ui/components/span";
import type { JSX } from "react";
import { useMemo } from "react";

import type { CreateApiEndpointAny } from "../../../../core/definition/endpoint-base";
import { getLanguageFromLocale } from "../../../../core/i18n/core/language-utils";
import { isCountryOptionSet } from "../../../../core/i18n/core/regions";
import { cn } from "../../../_shared/cn";
import type { ReactFormFieldProps } from "../../../_shared/react-types";
import type { EnumWidgetSchema } from "../../../_shared/schema-constraints";
import type { FieldUsageConfig } from "../../../_shared/types";
import {
  useWidgetContext,
  useWidgetDisabled,
  useWidgetForm,
  useWidgetLocale,
} from "../../../_shared/use-widget-context";
import { scopedTranslation as unifiedInterfaceScopedTranslation } from "../../../hooks/i18n";
import { getTheme } from "../_shared/constants";
import {
  CountryCombobox,
  sortCountrySelectOptions,
} from "../_shared/country-combobox";
import { useFormFieldDescriptionStyle } from "../_shared/description-style";
import { FieldInfoTooltip } from "../_shared/field-info-tooltip";
import { renderPrefillDisplay } from "../_shared/prefill";
import { getFieldStyleClassName } from "../_shared/styling";
import { getFieldValidationState } from "../_shared/validation";
import type { SelectFieldWidgetConfig } from "./types";

export function SelectFieldWidget<
  TEndpoint extends CreateApiEndpointAny,
  TKey extends (TEndpoint extends CreateApiEndpointAny
    ? TEndpoint["scopedTranslation"]["ScopedTranslationKey"]
    : never),
  TSchema extends EnumWidgetSchema,
  TUsage extends FieldUsageConfig,
>({
  field,

  fieldName,
}: ReactFormFieldProps<
  TEndpoint,
  TUsage,
  SelectFieldWidgetConfig<TKey, TSchema, TUsage>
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
  const countryComboboxOptions = useMemo(() => {
    if (!isCountrySelect) {
      return [];
    }
    return sortCountrySelectOptions(
      field.options
        .filter(
          (option) =>
            option.value !== null &&
            option.value !== undefined &&
            option.value !== "",
        )
        .map((option) => ({
          value: String(option.value),
          label:
            option.translateLabel?.(locale) ??
            tField(option.label, option.labelParams),
          disabled: option.disabled,
        })),
      language,
    );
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
        // Server HTML has no mounted items, so Radix cannot show the value
        // text before hydration; pass the selected label explicitly.
        const selectedOption = field.options.find(
          (option) =>
            formField.value !== undefined &&
            formField.value !== null &&
            String(option.value) === String(formField.value),
        );
        const selectedLabel = selectedOption
          ? (selectedOption.translateLabel?.(locale) ??
            tField(selectedOption.label, selectedOption.labelParams))
          : undefined;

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

            {field.prefillDisplay && formField.value && !fieldState.isDirty ? (
              <FormControl>
                {renderPrefillDisplay(
                  formField.value,
                  field.label,
                  field.prefillDisplay,
                  tField,
                )}
              </FormControl>
            ) : isCountrySelect ? (
              <CountryCombobox
                locale={locale}
                options={countryComboboxOptions}
                value={
                  formField.value !== undefined && formField.value !== null
                    ? String(formField.value)
                    : undefined
                }
                onChange={(value) => formField.onChange(value)}
                placeholder={
                  field.placeholder
                    ? tField(field.placeholder)
                    : widgetT("widgets.formFields.entityPicker.select")
                }
                disabled={isDisabled || field.disabled || field.readonly}
                name={formField.name}
                triggerRef={formField.ref}
                className={styleClassName.inputClassName}
                useFormControl
              />
            ) : (
              <Select
                onValueChange={(value) => formField.onChange(value)}
                value={
                  formField.value !== undefined && formField.value !== null
                    ? String(formField.value)
                    : ""
                }
                disabled={isDisabled || field.disabled || field.readonly}
                name={formField.name}
              >
                <FormControl>
                  <SelectTrigger
                    ref={formField.ref}
                    className={cn(styleClassName.inputClassName, "h-10")}
                  >
                    <SelectValue
                      placeholder={
                        field.placeholder
                          ? tField(field.placeholder)
                          : widgetT("widgets.formFields.entityPicker.select")
                      }
                    >
                      {selectedLabel}
                    </SelectValue>
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {field.options
                    .filter(
                      (option) =>
                        option.value !== null &&
                        option.value !== undefined &&
                        option.value !== "",
                    )
                    .map((option) => (
                      <SelectItem
                        key={option.value}
                        value={String(option.value)}
                        disabled={option.disabled}
                      >
                        {option.translateLabel?.(locale) ??
                          tField(option.label, option.labelParams)}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            )}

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

export default SelectFieldWidget;
