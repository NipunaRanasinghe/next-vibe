/**
 * Type utilities for extracting field names and types from endpoint definitions
 * Provides full type inference from definition.POST.fields to form components
 */

import type { CreateApiEndpointAny } from "../../core/definition/endpoint-base";
import type { FieldDataType, WidgetType } from "../../core/definition/enums";
import type { Countries } from "../../core/i18n/core/config";
import type { IconKey } from "../widgets/form-fields/icon-field/icons";
import type { PrefillDisplayConfig } from "./field-config-types";

/**
 * Type for endpoint field structure from unified interface
 * This matches the structure created by objectField() in endpoint definitions
 */

export interface EndpointFieldStructure<TKey extends string> {
  schemaType?: string;
  children?: Record<string, EndpointFieldStructure<TKey>>;
  // Union-specific fields
  discriminator?: string;
  variants?: readonly EndpointFieldStructure<TKey>[];
  ui?: {
    type: WidgetType;
    fieldType?: FieldDataType;
    label?: TKey;
    placeholder?: TKey;
    description?: TKey;
    disabled?: boolean;
    className?: string;
    min?: number;
    max?: number;
    step?: number;
    minDate?: Date;
    maxDate?: Date;
    rows?: number;
    maxLength?: number;
    options?: Array<{
      value: string | number;
      label: TKey;
      labelParams?: Record<string, string | number>;
      disabled?: boolean;
      icon?: IconKey;
      description?: TKey;
    }>;
    maxTags?: number;
    // Range slider specific
    minLabel?: TKey;
    maxLabel?: TKey;
    minDefault?: string | number;
    maxDefault?: string | number;
    // Phone field specific
    defaultCountry?: Countries;
    preferredCountries?: Countries[];
    // Readonly and prefill display options
    readonly?: boolean;
    prefillDisplay?: PrefillDisplayConfig<TKey>;
  };
}
function isEndpointFieldStructure<TKey extends string>(
  value: EndpointFieldStructure<TKey> | CreateApiEndpointAny["fields"],
): value is EndpointFieldStructure<TKey> {
  return typeof value === "object" && value !== null;
}

/**
 * Get runtime field structure by path
 * Supports object, object-optional, and object-union types
 */
export function getFieldStructureByPath<TKey extends string>(
  fields: EndpointFieldStructure<TKey> | CreateApiEndpointAny["fields"],
  path: string,
): EndpointFieldStructure<TKey> | null {
  if (!isEndpointFieldStructure(fields)) {
    return null;
  }
  const parts = path.split(".");
  let current = fields;

  for (const part of parts) {
    if (!current || typeof current !== "object") {
      return null;
    }

    // Handle object-union types
    if (current.schemaType === "object-union") {
      // Look for the field in any variant (all variants should have the discriminator field)
      // For other fields, we return the first match (assuming variants have consistent field definitions)
      if (current.variants) {
        for (const variant of current.variants) {
          if (
            variant.schemaType === "object" ||
            variant.schemaType === "object-optional"
          ) {
            const variantChildren = variant.children;
            if (variantChildren && part in variantChildren) {
              current = variantChildren[part];
              break; // Found in this variant, continue with next part
            }
          }
        }
        // If not found in any variant, return null
        if (!current || current === fields) {
          return null;
        }
      } else {
        return null;
      }
    }
    // Navigate through object children (both object and object-optional)
    else if (
      (current.schemaType === "object" ||
        current.schemaType === "object-optional") &&
      current.children
    ) {
      current = current.children[part];
    } else {
      return null;
    }
  }

  return current;
}
