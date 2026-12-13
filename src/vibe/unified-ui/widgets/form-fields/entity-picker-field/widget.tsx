/**
 * Entity Picker Field Widget
 *
 * Renders a picker for fields that normally receive their value injected by
 * navigation context (e.g. an entity ID pre-filled when opened from a list).
 *
 * Visibility rules:
 *   - Field was filled on initial render → hidden. The injected value is used
 *     silently; no UI is shown and the user cannot change it here.
 *   - Field was empty on initial render → always visible, even after a value
 *     is picked (so the user can change their selection).
 *
 * Per platform:
 *   - Web / interactive CLI: "Select [Label]" button → navigation.push with
 *     pickerCallback + renderInModal. The list widget detects usePickerCallback
 *     and renders a keyboard-navigable Select instead of navigating on click.
 *   - MCP / AI: compact hint text pointing to the list alias.
 */

"use client";

import { Badge } from "next-vibe/ui/components/badge";
import { Button, type ButtonProps } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "next-vibe/ui/components/form/form";
import { Span } from "next-vibe/ui/components/span";
import { type JSX, useEffect, useState } from "react";

import { getPreferredToolName } from "../../../../core/core-utils/path";
import type { CreateApiEndpointAny } from "../../../../core/definition/endpoint-base";
import { type WidgetData, WidgetDataSchema } from "../../../../core/utils/json";
import { cn } from "../../../_shared/cn";
import type { ReactFormFieldProps } from "../../../_shared/react-types";
import type { StringWidgetSchema } from "../../../_shared/schema-constraints";
import type { FieldUsageConfig } from "../../../_shared/types";
import {
  useIsMcp,
  useWidgetContext,
  useWidgetForm,
  useWidgetLocale,
  useWidgetNavigation,
} from "../../../_shared/use-widget-context";
import { scopedTranslation as unifiedInterfaceScopedTranslation } from "../../../hooks/i18n";
import { getTheme } from "../_shared/constants";
import { useFormFieldDescriptionStyle } from "../_shared/description-style";
import { FieldInfoTooltip } from "../_shared/field-info-tooltip";
import { pickerButtonLabel, pickerFieldLabel } from "./label";
import type { EntityPickerFieldWidgetConfig } from "./types";

/**
 * The list endpoint may be a direct reference or an async resolver
 * (`() => import(...).then((m) => m.default.GET)`) used to break static import
 * cycles between definition files. Normalise to the resolved endpoint object.
 */
async function resolveListEndpoint(
  listEndpoint: CreateApiEndpointAny | (() => Promise<CreateApiEndpointAny>),
): Promise<CreateApiEndpointAny> {
  return typeof listEndpoint === "function"
    ? await listEndpoint()
    : listEndpoint;
}

/** Labels of entities picked this session, by id (survives remounts). */
const pickedLabelsById = new Map<string, string>();

export function EntityPickerFieldWidget<
  TEndpoint extends CreateApiEndpointAny,
  TKey extends (TEndpoint extends CreateApiEndpointAny
    ? TEndpoint["scopedTranslation"]["ScopedTranslationKey"]
    : never),
  TSchema extends StringWidgetSchema,
  TUsage extends FieldUsageConfig,
>({
  field,
  fieldName,
  listData,
  selectedLabel,
  showLabel = true,
}: ReactFormFieldProps<
  TEndpoint,
  TUsage,
  EntityPickerFieldWidgetConfig<TKey, TSchema, TUsage>
> & {
  /** Arguments for a contextual list, such as the record's company. */
  listData?: Record<string, WidgetData>;
  /** Human-readable label for a prefilled ID before the user picks a new one. */
  selectedLabel?: string;
  /** False when the surrounding layout already renders the field label. */
  showLabel?: boolean;
}): JSX.Element | null {
  const form = useWidgetForm<CreateApiEndpointAny>();
  const navigation = useWidgetNavigation();
  const isMcp = useIsMcp();
  const locale = useWidgetLocale();
  const { t: widgetT } = unifiedInterfaceScopedTranslation.scopedT(locale);
  const { t: tField } = useWidgetContext();
  const theme = getTheme(field.theme);
  const descriptionStyle = useFormFieldDescriptionStyle(theme.descriptionStyle);

  const currentValue = form?.watch(fieldName);
  const isFilled =
    currentValue !== undefined && currentValue !== null && currentValue !== "";

  // Track whether the field was filled on the initial render.
  // If it was, the value came from navigation context — hide the picker entirely.
  // A value the user picked here (the picker modal can remount this field) is
  // not navigation context and keeps the picker visible.
  const [initiallyFilled] = useState<boolean>(
    isFilled && !pickedLabelsById.has(String(currentValue)),
  );

  // Human-readable label for the selected item (set when user picks from list).
  const [pickedLabelState, setPickedLabel] = useState<string | undefined>(
    undefined,
  );
  // Closing the picker modal can remount this field: fall back to the label
  // remembered for the picked id so the badge never degrades to a raw uuid.
  const pickedLabel =
    pickedLabelState ??
    (isFilled ? pickedLabelsById.get(String(currentValue)) : undefined) ??
    (isFilled ? selectedLabel : undefined);

  // Resolved list endpoint — listEndpoint may be an async resolver used to
  // break static import cycles, so it's resolved lazily. A direct endpoint is
  // used as-is (derived during render); only resolver results live in state.
  const [asyncResolvedEndpoint, setResolvedEndpoint] = useState<
    CreateApiEndpointAny | undefined
  >(undefined);

  const listEndpoint = field.listEndpoint;
  const resolvedEndpoint =
    typeof listEndpoint === "function" ? asyncResolvedEndpoint : listEndpoint;
  useEffect((): (() => void) | undefined => {
    if (typeof listEndpoint !== "function") {
      return undefined;
    }
    let active = true;
    void resolveListEndpoint(listEndpoint).then((ep) => {
      if (active) {
        setResolvedEndpoint(ep);
      }
      return ep;
    });
    return () => {
      active = false;
    };
  }, [listEndpoint]);

  if (initiallyFilled) {
    return null;
  }

  const name: string = fieldName;
  const labelField = field.labelField ?? "name";
  const valueField = fieldName;

  const handleOpen = (): void => {
    void resolveListEndpoint(field.listEndpoint).then((ep) => {
      navigation.push(ep, {
        data: listData,
        renderInModal: true,
        pickerCallback: (value: WidgetData) => {
          // List widgets return the row ({ id, name }) — the entity id lives
          // under the field's own key or, far more often, the row's `id`.
          const pickedId =
            typeof value === "string"
              ? value
              : (readPickedString(value, valueField) ??
                readPickedString(value, "id") ??
                stringifyPickedFallback(value));
          form?.setValue(name, pickedId, {
            shouldDirty: true,
            shouldValidate: true,
          });
          const label =
            readPickedString(value, labelField) ??
            readPickedString(value, "name") ??
            readPickedString(value, "title") ??
            readPickedString(value, "label");
          setPickedLabel(label ?? undefined);
          if (label) {
            pickedLabelsById.set(pickedId, label);
          }
        },
        pickerLabelField: field.labelField,
      });
      return ep;
    });
  };

  // A picker selects by name, so "Company ID" reads as "Company".
  const resolvedLabel = pickerFieldLabel(
    field.label ? tField(field.label) : fieldName,
  );
  const listToolName = resolvedEndpoint
    ? getPreferredToolName(resolvedEndpoint)
    : "";

  // MCP / AI: compact hint
  if (isMcp) {
    if (isFilled) {
      return (
        <Span className="text-sm">
          {resolvedLabel}: {pickedLabel ?? String(currentValue)}
        </Span>
      );
    }
    return (
      <Span className="text-sm text-muted-foreground">
        {widgetT("widgets.formFields.entityPicker.required")}
        {` ${widgetT("widgets.formFields.entityPicker.useToFind", { alias: listToolName })}`}
      </Span>
    );
  }

  // The visible button is the focus target for form errors in both states.
  const renderControl = (ref?: ButtonProps["ref"]): JSX.Element => {
    const button = (
      <Button
        ref={ref}
        name={name}
        type="button"
        variant={isFilled ? "ghost" : "outline"}
        size="sm"
        className={
          isFilled
            ? "text-xs h-7 px-2 shrink-0 text-muted-foreground hover:text-foreground"
            : "w-full justify-start text-muted-foreground hover:text-foreground gap-2"
        }
        onClick={handleOpen}
      >
        {isFilled ? (
          widgetT("widgets.formFields.entityPicker.change")
        ) : (
          <>
            {/* eslint-disable-next-line i18n/no-literal-string */}
            <Span className="text-base leading-none opacity-50">+</Span>
            {widgetT("widgets.formFields.entityPicker.selectLabel", {
              label: pickerButtonLabel(resolvedLabel, locale),
            })}
          </>
        )}
      </Button>
    );
    const control = ref ? <FormControl>{button}</FormControl> : button;
    return isFilled ? (
      <Div className="flex items-center gap-2 min-w-0">
        <Div className="flex items-center gap-1.5 min-w-0 flex-1">
          <Badge
            variant="secondary"
            className="bg-primary/8 text-primary border-primary/20 font-medium max-w-[260px] truncate"
          >
            {pickedLabel ?? String(currentValue)}
          </Badge>
        </Div>
        {control}
      </Div>
    ) : (
      control
    );
  };

  if (!form) {
    return renderControl();
  }
  const isRequired = !field.schema.isOptional();

  // FormItem registers the field like every other input: a validation error
  // (required id never picked) renders under the picker instead of vanishing.
  return (
    <FormField
      control={form.control}
      name={name}
      render={({ field: formField }) => (
        <FormItem
          className={cn("flex min-w-0 flex-col gap-2", field.className)}
        >
          {showLabel && field.label && (
            <Div className="flex flex-row items-center gap-1.5">
              <FormLabel className="flex items-center gap-1.5 text-sm font-medium">
                <Span>{resolvedLabel}</Span>
                {theme.style === "asterisk" && isRequired && (
                  <Span className="text-info font-bold">*</Span>
                )}
              </FormLabel>
              {field.description && descriptionStyle === "tooltip" && (
                <FieldInfoTooltip
                  text={tField(field.description)}
                  label={resolvedLabel}
                />
              )}
            </Div>
          )}
          {renderControl(formField.ref)}
          <FormMessage t={tField} />
        </FormItem>
      )}
    />
  );
}

export default EntityPickerFieldWidget;

function readPickedString(value: WidgetData, key: string): string | undefined {
  if (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    !(value instanceof Date)
  ) {
    const entry = value[key];
    return typeof entry === "string" ? entry : undefined;
  }
  return undefined;
}

function stringifyPickedFallback(value: WidgetData): string {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (value === null || value === undefined) {
    return "";
  }
  return JSON.stringify(value);
}

/**
 * Legacy standalone helper — kept for existing custom widget.tsx consumers.
 * New code should use FieldDataType.ENTITY_PICKER in definition.ts instead.
 */
export interface EntityPickerFieldProps {
  fieldName: string;
  label: string;
  displayValue?: string;
  listEndpoint: CreateApiEndpointAny;
  onSelect: (value: WidgetData) => void;
  labelField?: string;
  allowChange?: boolean;
}

export function EntityPickerField({
  fieldName,
  label,
  displayValue,
  listEndpoint,
  onSelect,
  labelField,
  allowChange = true,
}: EntityPickerFieldProps): JSX.Element {
  const form = useWidgetForm<CreateApiEndpointAny>();
  const navigation = useWidgetNavigation();
  const isMcp = useIsMcp();
  const locale = useWidgetLocale();
  const { t: widgetT } = unifiedInterfaceScopedTranslation.scopedT(locale);

  const parsedCurrentValue = WidgetDataSchema.safeParse(form?.watch(fieldName));
  const currentValue = parsedCurrentValue.success
    ? parsedCurrentValue.data
    : undefined;
  const isFilled =
    currentValue !== undefined && currentValue !== null && currentValue !== "";

  const [initiallyFilled] = useState<boolean>(isFilled);
  const [pickedLabel, setPickedLabel] = useState<string | undefined>(
    displayValue,
  );

  const resolvedLabelField = labelField ?? "name";
  const listToolName = getPreferredToolName(listEndpoint);

  const handleOpen = (): void => {
    navigation.push(listEndpoint, {
      renderInModal: true,
      pickerCallback: (value: WidgetData) => {
        const extractedLabel =
          readPickedString(value, resolvedLabelField) ??
          readPickedString(value, "name") ??
          readPickedString(value, "title") ??
          readPickedString(value, "label");
        setPickedLabel(extractedLabel ?? undefined);
        onSelect(value);
      },
      pickerLabelField: labelField,
    });
  };

  // MCP / AI: compact hint
  if (isMcp) {
    if (isFilled) {
      return (
        <Span className="text-sm">
          {label}:{" "}
          {pickedLabel ?? displayValue ?? stringifyPickedFallback(currentValue)}
        </Span>
      );
    }
    return (
      <Span className="text-sm text-muted-foreground">
        {label} {widgetT("widgets.formFields.entityPicker.required")}
        {` ${widgetT("widgets.formFields.entityPicker.useToFind", { alias: listToolName })}`}
      </Span>
    );
  }

  // If initially filled, hide (injected by navigation)
  if (initiallyFilled) {
    return <></>;
  }

  // Web / interactive CLI — always visible once shown
  if (isFilled) {
    const shownLabel = pickedLabel ?? displayValue;
    const shownId = stringifyPickedFallback(currentValue);
    return (
      <Div className="flex items-center gap-2 min-w-0">
        <Span className="text-sm text-muted-foreground shrink-0">{label}:</Span>
        <Div className="flex items-center gap-1.5 min-w-0 flex-1">
          <Badge
            variant="secondary"
            className="bg-primary/8 text-primary border-primary/20 font-medium max-w-[200px] truncate"
          >
            {shownLabel ?? shownId}
          </Badge>
          {shownLabel && (
            <Span className="text-xs text-muted-foreground font-mono truncate hidden sm:inline">
              {/* eslint-disable-next-line i18n/no-literal-string */}
              {shownId.slice(0, 8)}…
            </Span>
          )}
        </Div>
        {allowChange && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-xs h-7 px-2 shrink-0 text-muted-foreground hover:text-foreground"
            onClick={handleOpen}
          >
            {widgetT("widgets.formFields.entityPicker.change")}
          </Button>
        )}
      </Div>
    );
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="w-full justify-start text-muted-foreground hover:text-foreground gap-2"
      onClick={handleOpen}
    >
      {/* eslint-disable-next-line i18n/no-literal-string */}
      <Span className="text-base leading-none opacity-50">+</Span>
      {widgetT("widgets.formFields.entityPicker.selectLabel", {
        label: pickerButtonLabel(pickerFieldLabel(label), locale),
      })}
    </Button>
  );
}
