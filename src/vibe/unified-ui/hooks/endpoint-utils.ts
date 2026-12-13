import { useMemo } from "react";
import { z } from "zod";

import type { CreateApiEndpointAny } from "../../core/definition/endpoint-base";
import { ALL_METHODS, Methods } from "../../core/definition/enums";
import type { WidgetData } from "../../core/utils/json";
import type {
  AutoPrefillConfig,
  FormDataPriority,
  FormDataSources,
} from "./endpoint-types";

const METHODS_BY_NAME: ReadonlyMap<string, Methods> = new Map(
  ALL_METHODS.map((method) => [method, method]),
);

/**
 * Utility to detect available HTTP methods from endpoints object
 */
export function useAvailableMethods(
  endpoints: Partial<Record<Methods, CreateApiEndpointAny>>,
): Methods[] {
  return useMemo(() => {
    const methods: Methods[] = [];
    for (const key of Object.keys(endpoints)) {
      const match = METHODS_BY_NAME.get(key);
      if (match) {
        methods.push(match);
      }
    }
    return methods;
  }, [endpoints]);
}

/**
 * Utility to determine primary mutation method (prefer POST, then PUT, then PATCH, then DELETE)
 */
export function usePrimaryMutationMethod(
  availableMethods: Methods[],
): Methods | null {
  return useMemo(() => {
    if (availableMethods.includes(Methods.POST)) {
      return Methods.POST;
    }
    if (availableMethods.includes(Methods.PUT)) {
      return Methods.PUT;
    }
    if (availableMethods.includes(Methods.PATCH)) {
      return Methods.PATCH;
    }
    if (availableMethods.includes(Methods.DELETE)) {
      return Methods.DELETE;
    }
    return null;
  }, [availableMethods]);
}

type MergeFn = (
  ...args: WidgetData[]
) => WidgetData | void | Promise<WidgetData | void>;
type MergeValue = WidgetData | MergeFn | { [key: string]: MergeValue };

const mergeRecordSchema = z.custom<Record<string, MergeValue>>(
  (val) => typeof val === "object" && val !== null,
);

/**
 * Check if value is a plain object (not array, null, date, etc.)
 * @param value - The value to check
 * @returns True if value is a plain object
 */
function isPlainObject(
  value: MergeValue | undefined,
): value is Record<string, MergeValue> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Date) &&
    !(value instanceof RegExp)
  );
}

/**
 * Deep merge objects, with later sources taking priority
 * Handles nested objects recursively
 * Special handling: chains functions for the same key instead of replacing
 */
export function deepMerge<T>(...sources: (T | null | undefined)[]): T;
export function deepMerge(
  ...sources: (MergeValue | null | undefined)[]
): Record<string, MergeValue> {
  const result: Record<string, MergeValue> = {};

  for (const source of sources) {
    if (!source) {
      continue;
    }

    const parsedSource = mergeRecordSchema.safeParse(source);
    if (!parsedSource.success) {
      continue;
    }

    for (const [key, sourceValue] of Object.entries(parsedSource.data)) {
      const resultValue = result[key];

      // Special case: if both values are functions, chain them
      if (
        typeof sourceValue === "function" &&
        typeof resultValue === "function"
      ) {
        // Create a chained function that calls both
        result[key] = async (
          ...args: WidgetData[]
        ): Promise<WidgetData | void> => {
          // Call first function
          const firstResult = await resultValue(...args);
          // If first function returned an error/truthy value, return it
          if (firstResult) {
            return firstResult;
          }
          // Otherwise call second function
          return await sourceValue(...args);
        };
      } else if (isPlainObject(sourceValue) && isPlainObject(resultValue)) {
        // Recursively merge nested objects
        result[key] = deepMerge(resultValue, sourceValue);
      } else if (sourceValue !== undefined) {
        // Primitive or array - later source wins
        result[key] = sourceValue;
      }
    }
  }

  return result;
}

/**
 * Determines the priority and merges form data from multiple sources
 * Priority order (highest to lowest):
 * 1. initialState (explicit override)
 * 2. serverData (from API)
 * 3. defaultValues (fallback)
 * Note: localStorageData is ignored (local storage functionality removed)
 */
export function determineFormDataPriority<T>(
  sources: FormDataSources<T>,
  config: AutoPrefillConfig,
): FormDataPriority<T> {
  const { autoPrefill = true } = config;
  // autoPrefillFromLocalStorage is ignored - local storage functionality removed

  // Start with default values as base
  let finalData = { ...(sources.defaultValues || {}) } as Partial<T>;
  let dataSource: FormDataPriority<T>["dataSource"] = "default";
  const hasUnsavedChanges = false; // Always false - no local storage

  // Apply server data if autoPrefill is enabled
  if (autoPrefill && sources.serverData) {
    finalData = { ...finalData, ...sources.serverData };
    dataSource = "server";
  }

  // Initial state always wins (explicit override)
  if (sources.initialState) {
    finalData = { ...finalData, ...sources.initialState };
    dataSource = "initialState";
  }

  return {
    finalData,
    dataSource,
    hasUnsavedChanges,
  };
}
