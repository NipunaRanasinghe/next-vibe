/**
 * Shared validation utilities for form field widgets
 */

import type { WidgetData } from "../../../../core/utils/json";
import type { FieldValidationState } from "../../../_shared/field-config-types";

/**
 * Form field error interface
 */
export interface FormFieldError {
  message?: string;
  type?: string;
}

/**
 * Get field validation state from value and error
 * Determines if field has value, error, and is required
 */
export function getFieldValidationState(
  fieldValue: WidgetData,
  error: FormFieldError | undefined,
  isRequired: boolean,
): FieldValidationState {
  const hasValue =
    fieldValue !== undefined &&
    fieldValue !== null &&
    fieldValue !== "" &&
    (Array.isArray(fieldValue) ? fieldValue.length > 0 : true);

  return {
    hasError: Boolean(error),
    hasValue,
    isRequired,
    errorMessage: error?.message,
  };
}
