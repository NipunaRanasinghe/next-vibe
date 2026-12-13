"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { storage } from "next-vibe/ui/lib/storage";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useForm, type UseFormProps } from "react-hook-form";
import { z } from "zod";

import type { CreateApiEndpointAny } from "../../core/definition/endpoint-base";
import { useTranslation } from "../../core/i18n/core/client";
import type { ErrorResponseType } from "../../core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "../../core/route/response.schema";
import type { WidgetData } from "../../core/utils/json";
import { WidgetDataSchema } from "../../core/utils/json";
import { parseError } from "../../core/utils/parse-error";
import type { DeepPartial } from "../../core/utils/type-utils";
import type { JwtPayloadType } from "../../identity/auth/types";
import type { EndpointLogger } from "../../logger/types";
import { applyQueryFormInitialState } from "../_shared/query-form-initial-state";
import {
  getQueryFormResponseDefaults,
  restoreSavedQueryForm,
} from "../_shared/query-form-reconciliation";
import { extractSchemaDefaults } from "../_shared/utils";
import { createFormErrorMap } from "./form-error-map";
import { scopedTranslation as hooksScopedTranslation } from "./i18n";
import { isQueryRequestValid } from "./query-executor";
import { buildKey, type CacheKeyRequestData } from "./query-key-builder";
import {
  describeFormErrors,
  serializeFormErrors,
} from "./serialize-form-errors";
import type { ApiStore, FormQueryParams } from "./store";
import { deserializeQueryParams, useApiStore } from "./store";
import type {
  ApiQueryFormOptions,
  ApiQueryFormReturn,
  ApiQueryOptions,
  SubmitFormFunction,
  SubmitFormFunctionOptions,
} from "./types";
import { useApiQuery } from "./use-api-query";

const savedRecordSchema = z.custom<Record<string, WidgetData>>(
  (value) =>
    typeof value === "object" && value !== null && !Array.isArray(value),
);

/**
 * Deep merge saved data with defaults
 * Uses default values for any undefined/null values in saved data
 */
function mergeWithDefaults<T>(saved: WidgetData, defaults: T): T;
function mergeWithDefaults(
  saved: WidgetData,
  defaults: WidgetData,
): WidgetData {
  if (defaults === null || defaults === undefined) {
    return saved;
  }
  if (saved === null || saved === undefined) {
    return defaults;
  }
  if (typeof defaults !== "object" || typeof saved !== "object") {
    // For primitives, use saved if it has a value, otherwise use default
    return saved ?? defaults;
  }
  if (Array.isArray(defaults)) {
    // For arrays, use saved if it exists
    return saved;
  }

  const parsedSaved = savedRecordSchema.safeParse(saved);
  const parsedDefaults = savedRecordSchema.safeParse(defaults);
  if (!parsedSaved.success || !parsedDefaults.success) {
    return defaults;
  }

  // For objects, recursively merge
  const result: Record<string, WidgetData> = { ...parsedDefaults.data };

  for (const [key, savedValue] of Object.entries(parsedSaved.data)) {
    if (key in parsedDefaults.data) {
      const defaultValue = parsedDefaults.data[key];

      if (
        savedValue !== undefined &&
        savedValue !== null &&
        savedValue !== ""
      ) {
        // Saved value exists and is not empty - use it (with recursive merge for objects)
        if (
          typeof savedValue === "object" &&
          !Array.isArray(savedValue) &&
          typeof defaultValue === "object" &&
          !Array.isArray(defaultValue) &&
          defaultValue !== null
        ) {
          result[key] = mergeWithDefaults(savedValue, defaultValue);
        } else {
          result[key] = savedValue;
        }
      }
    }
    // If savedValue is undefined/null/empty, we keep the default (already in result)
  }
  return result;
}

/**
 * Creates a form that automatically updates a query based on form values
 * Useful for search forms, filters, and other query parameter-based APIs
 *
 * Features:
 * - Form validation using Zod schema
 * - Form persistence using platform-agnostic storage (enabled by default)
 * - Automatic query updates based on form values
 * - Debounced form submissions to prevent excessive API calls
 *
 * @param endpoint - The API endpoint to use
 * @param urlPathParams - URL variables for the endpoint
 * @param formOptions - Form options including defaultValues and persistence options
 * @param queryOptions - API query options
 * @returns Form and query for API interaction with enhanced error handling
 */
export function useApiQueryForm<TEndpoint extends CreateApiEndpointAny>({
  endpoint,
  urlPathParams,
  requestData,
  formOptions = { persistForm: true, autoSubmit: true, debounceMs: 500 },
  queryOptions,
  logger,
  user,
}: {
  endpoint: TEndpoint;
  urlPathParams: TEndpoint["types"]["UrlVariablesOutput"];
  requestData?:
    | CacheKeyRequestData<TEndpoint>
    | DeepPartial<TEndpoint["types"]["RequestOutput"]>
    | undefined;
  user: JwtPayloadType;
  formOptions?: ApiQueryFormOptions<TEndpoint["types"]["FormValues"]> & {
    /**
     * Whether to enable form persistence
     * @default true
     */
    persistForm?: boolean;
    /**
     * The key to use for storing form data in storage
     * If not provided, a key will be generated based on the endpoint
     */
    persistenceKey?: string;
    _dataSources?: { initialState?: Record<string, WidgetData> };
  };
  queryOptions: ApiQueryOptions<
    TEndpoint["types"]["RequestOutput"],
    TEndpoint["types"]["ResponseOutput"],
    TEndpoint["types"]["UrlVariablesOutput"]
  >;
  logger: EndpointLogger;
}): ApiQueryFormReturn<
  TEndpoint["types"]["RequestOutput"],
  TEndpoint["types"]["ResponseOutput"],
  TEndpoint["types"]["UrlVariablesOutput"],
  TEndpoint["types"]["FormValues"]
> {
  if (!endpoint) {
    // eslint-disable-next-line restricted/no-throw, i18next/no-literal-string -- React hook requires throwing for missing required endpoint parameter
    throw new Error("Endpoint is required");
  }
  const { locale } = useTranslation();
  const { t: hooksT } = useMemo(
    () => hooksScopedTranslation.scopedT(locale),
    [locale],
  );
  const {
    autoSubmit = true,
    debounceMs = 500,
    persistForm = true,
    persistenceKey,
    _dataSources,
    ...restFormOptions
  } = formOptions;
  const initialState = _dataSources?.initialState;
  // Select the method only: a bare useApiStore() re-renders on every store
  // write anywhere in the app.
  const setFormQueryParams = useApiStore((state) => state.setFormQueryParams);

  // For query state - use number type instead of NodeJS.Timeout
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // formId / storageKey: both include urlPathParams + cacheKey fields so the Zustand
  // form store and localStorage are scoped per resource (not shared across users/items).
  const storageKey =
    persistenceKey ||
    buildKey("query-form", endpoint, urlPathParams, logger, requestData);
  const formId = storageKey;
  // Recursively extract default values from the Zod schema
  // This traverses the entire schema tree and builds an object with all default values
  // Works even when the top-level schema has required fields without defaults
  const schemaDefaultValues = useMemo<TEndpoint["types"]["FormValues"]>(() => {
    // Step 1: Extract defaults recursively from schema structure. Use the
    // combined formSchema so url-path-param form fields get initial values too.
    // forFormInit=true gives empty defaults for primitives (e.g. "" for strings).
    const extracted = extractSchemaDefaults<TEndpoint["types"]["FormValues"]>(
      endpoint.formSchema,
      logger,
      "",
      true,
    );
    const baseDefaults = (extracted ?? {}) as TEndpoint["types"]["FormValues"];

    // Step 2: Pass through Zod's parse to validate and apply transformations
    // This ensures coercions (z.coerce.number()) and other transforms work
    const parsed = endpoint.formSchema.safeParse(baseDefaults);
    if (parsed.success) {
      return parsed.data;
    }

    // If validation fails, return the extracted defaults as-is
    return baseDefaults;
  }, [endpoint.formSchema, logger]);

  // Merge schema defaults with provided defaultValues
  const mergedDefaultValues = useMemo<TEndpoint["types"]["FormValues"]>(() => {
    const provided = restFormOptions.defaultValues;
    if (
      provided &&
      typeof provided === "object" &&
      Object.keys(provided).length > 0
    ) {
      // Merge provided values over schema defaults
      return applyQueryFormInitialState(schemaDefaultValues, provided);
    }
    return schemaDefaultValues;
  }, [schemaDefaultValues, restFormOptions.defaultValues]);

  // Get query params reactively using a memoized selector with stable default
  // Use mergedDefaultValues (schema defaults + provided defaults) as the default query params
  const defaultQueryParams = useMemo(
    () => mergedDefaultValues,
    [mergedDefaultValues],
  );
  // Selector must return stable references - just get raw params from store
  const rawQueryParamsSelector = useMemo(
    () =>
      (state: ApiStore): FormQueryParams | undefined =>
        state.forms[formId]?.queryParams,
    [formId],
  );
  const rawQueryParams = useApiStore(rawQueryParamsSelector);

  // Deserialize outside selector to avoid infinite loop from new object references
  const queryParams = useMemo((): TEndpoint["types"]["RequestOutput"] => {
    if (!rawQueryParams) {
      return defaultQueryParams;
    }
    // Deserialize JSON-stringified nested objects back to their original form
    return deserializeQueryParams(rawQueryParams, endpoint.requestSchema);
  }, [rawQueryParams, defaultQueryParams, endpoint.requestSchema]);

  // Create a function to update query params in the store
  const setQueryParams = useCallback(
    (params: TEndpoint["types"]["RequestOutput"]) => {
      // Type-safe conversion for form query params
      if (params === undefined || params === null) {
        setFormQueryParams(formId, {});
      } else if (typeof params === "object") {
        // Convert object to FormQueryParams
        const safeParams: FormQueryParams = {};
        for (const [key, value] of Object.entries(params)) {
          if (
            typeof value === "string" ||
            typeof value === "number" ||
            typeof value === "boolean"
          ) {
            safeParams[key] = value;
          } else if (value instanceof Date) {
            // JSON.stringify(date) wraps it in quotes ("\"2026-...\""), which
            // the query string then carries verbatim and dateSchema parses to
            // Invalid Date - every date filter on a GET form was silently
            // dropped. Store the bare ISO string; skip invalid dates.
            if (!Number.isNaN(value.getTime())) {
              safeParams[key] = value.toISOString();
            }
          } else if (value !== undefined && value !== null) {
            // Convert other types to string safely
            if (typeof value === "object") {
              // Try to serialize object safely, skip if it fails
              try {
                safeParams[key] = JSON.stringify(value);
              } catch {
                // Skip objects that can't be serialized
                continue;
              }
            } else {
              safeParams[key] = String(value);
            }
          }
        }
        setFormQueryParams(formId, safeParams);
      } else {
        // For primitive types, create a simple object
        setFormQueryParams(formId, { value: String(params) });
      }
    },
    [formId, setFormQueryParams],
  );

  // Form selectors and state management
  const formSelector = useMemo(
    () =>
      (
        state: ApiStore,
      ):
        | {
            formError: ErrorResponseType | null;
            isSubmitting: boolean;
          }
        | undefined =>
        state.forms[formId],
    [formId],
  );

  const formState = useApiStore(formSelector) ?? {
    formError: null,
    isSubmitting: false,
  };

  // Extract store methods for error handling
  const setFormErrorStore = useApiStore((state) => state.setFormError);
  const clearFormErrorStore = useApiStore((state) => state.clearFormError);

  // Create form configuration with schema defaults. The form holds the merged
  // form values (request-data ∪ url-path-params) and is validated by the
  // combined formSchema — the concrete z.ZodObject zodResolver accepts. Query
  // params are still derived by filtering through requestSchema below, so only
  // request-data fields become query parameters.
  const formConfigWithDefaults: UseFormProps<TEndpoint["types"]["FormValues"]> =
    {
      ...restFormOptions,
      resolver: zodResolver(endpoint.formSchema, {
        error: createFormErrorMap(locale),
      }),
      defaultValues: mergedDefaultValues,
    };

  // Initialize form with the proper configuration including schema defaults
  const formMethods = useForm<TEndpoint["types"]["FormValues"]>(
    formConfigWithDefaults,
  );
  // useForm() returns the same control object on every render, so effects can
  // depend on formMethods directly without re-running each render.
  const { subscribe } = formMethods;

  // Implement form persistence directly
  const clearSavedForm = useCallback((): void => {
    if (typeof window === "undefined") {
      return;
    }

    void (async (): Promise<void> => {
      try {
        // Clear from storage
        await storage.removeItem(storageKey, logger);
        // Reset the form to default values if available, otherwise empty
        const resetData: TEndpoint["types"]["RequestOutput"] =
          restFormOptions.defaultValues || {};
        formMethods.reset(resetData);
        // Update query params with reset data
        setQueryParams(resetData);
      } catch (error) {
        // Never break the UI for storage errors - but never hide them either
        logger.warn("Query form: clearing saved form data failed", {
          // storageKey is built from the endpoint path
          storageKey,
          error: parseError(error).message,
        });
      }
    })();
  }, [
    storageKey,
    setQueryParams,
    restFormOptions.defaultValues,
    formMethods,
    logger,
  ]);

  // Sync form default values to store on mount AND whenever mergedDefaultValues changes.
  // This ensures the queryFn always picks up the correct initial values
  // even when a previous instance left stale params in the global store,
  // and also handles prop changes (e.g. switching to a different user's data
  // where includeInCacheKey fields like targetUserId change).
  const prevMergedDefaultsRef = useRef<
    TEndpoint["types"]["RequestOutput"] | undefined
  >(undefined);
  useEffect(() => {
    const prev = prevMergedDefaultsRef.current;
    if (prev === undefined) {
      prevMergedDefaultsRef.current = mergedDefaultValues;
      // First run: useForm starts from these defaults and queryParams falls
      // back to them while the store holds nothing for this form, so only
      // params a previous instance left behind need replacing. Writing them
      // anyway re-rendered every subscriber synchronously right after
      // hydration (zustand updates are sync), which blanked lazy widgets that
      // were still hydrating.
      if (useApiStore.getState().forms[formId]?.queryParams === undefined) {
        return;
      }
    }
    const hasChanged =
      prev === undefined ||
      JSON.stringify(prev) !== JSON.stringify(mergedDefaultValues);
    if (hasChanged) {
      prevMergedDefaultsRef.current = mergedDefaultValues;
      setQueryParams(mergedDefaultValues);
      formMethods.reset(mergedDefaultValues, {
        keepDirty: false,
        keepTouched: false,
      });
    }
  }, [mergedDefaultValues, setQueryParams, formMethods, formId]);

  // Load saved form values on mount - merge with schema defaults
  useEffect((): (() => void) | undefined => {
    if (!persistForm || typeof window === "undefined") {
      return undefined;
    }
    let current = true;

    void (async (): Promise<void> => {
      try {
        await restoreSavedQueryForm({
          readSaved: () => storage.getItem(storageKey, logger),
          getValues: formMethods.getValues,
          isCurrent: () => current,
          apply: (savedFormData) => {
            const parsedSaved = z
              .record(z.string(), WidgetDataSchema)
              .safeParse(JSON.parse(savedFormData));
            if (!parsedSaved.success) {
              return;
            }
            const restoredData = mergeWithDefaults(
              parsedSaved.data,
              mergedDefaultValues,
            );
            const mergedData = initialState
              ? applyQueryFormInitialState(restoredData, initialState)
              : restoredData;
            formMethods.reset(mergedData);
            setQueryParams(mergedData);
          },
        });
      } catch (error) {
        // Never break the UI for storage errors - but never hide them either
        logger.warn("Query form: restoring saved form data failed", {
          // storageKey is built from the endpoint path
          storageKey,
          error: parseError(error).message,
        });
      }
    })();
    return (): void => {
      current = false;
    };
  }, [
    logger,
    storageKey,
    persistForm,
    setQueryParams,
    mergedDefaultValues,
    formMethods,
    initialState,
  ]);

  // Save form values when they change
  useEffect((): (() => void) | undefined => {
    if (!persistForm || typeof window === "undefined") {
      return undefined;
    }

    let persistDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    const persistDebounceMs = 500; // 500ms debounce for persistence

    const unsubscribe = subscribe({
      formState: { values: true },
      callback: ({ values: formValues }) => {
        if (formValues && Object.keys(formValues).length > 0) {
          // Clear any existing timer
          if (persistDebounceTimer !== null) {
            clearTimeout(persistDebounceTimer);
          }

          // Set a new timer
          persistDebounceTimer = setTimeout(() => {
            void (async (): Promise<void> => {
              try {
                await storage.setItem(
                  storageKey,
                  JSON.stringify(formValues),
                  logger,
                );
              } catch (error) {
                logger.warn("Query form: persisting form data failed", {
                  storageKey,
                  error: parseError(error).message,
                });
              }
            })();
          }, persistDebounceMs);
        }
      },
    });

    return (): void => {
      unsubscribe();
      if (persistDebounceTimer !== null) {
        clearTimeout(persistDebounceTimer);
      }
    };
  }, [storageKey, persistForm, subscribe, logger]);

  // Error management functions
  const clearFormError = useCallback(
    () => clearFormErrorStore(formId),
    [clearFormErrorStore, formId],
  );

  const setError = useCallback(
    (error: Error | null) => {
      if (error) {
        // `queryForm.errors.validation_failed` renders bare elsewhere, so the
        // form id and cause go in a sibling that can carry them.
        const errorResponse = fail({
          message: hooksT("queryForm.errors.validationFailedDetail", {
            formId,
            error: error.message,
          }),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
        setFormErrorStore(formId, errorResponse);
      } else {
        setFormErrorStore(formId, null);
      }
    },
    [setFormErrorStore, formId, hooksT],
  );

  // When urlPathParams are present, or a custom queryKey is used, always use mergedDefaultValues
  // as requestData so the correct params are used immediately on mount - before the async
  // setQueryParams effect runs. Without this, the global Zustand form store (keyed by endpoint
  // only) may still hold stale params from a previous render with different values
  // (e.g. switching root folder tabs, or navigating to a different thread).
  const hasUrlPathParamsForQuery =
    urlPathParams !== undefined &&
    urlPathParams !== null &&
    typeof urlPathParams === "object" &&
    Object.keys(urlPathParams).length > 0;
  const effectiveRequestData =
    hasUrlPathParamsForQuery || queryOptions.queryKey
      ? mergedDefaultValues
      : queryParams;

  const manualSubmission = useRef<{
    formId: string;
    cacheKey: string;
    requestData: TEndpoint["types"]["RequestOutput"];
  }>(undefined);

  // Use API query with form values as parameters from the store
  const query = useApiQuery({
    endpoint,
    requestData: effectiveRequestData,
    urlPathParams: urlPathParams,
    logger,
    user,
    options: {
      ...queryOptions,
      getSubmittedRequestData: (cacheKey) => {
        const submission = manualSubmission.current;
        return submission?.formId === formId && submission.cacheKey === cacheKey
          ? submission.requestData
          : undefined;
      },
      // Narrow refetchInterval to the simpler type accepted by useApiQuery
      refetchInterval:
        typeof queryOptions.refetchInterval === "number" ||
        queryOptions.refetchInterval === false
          ? queryOptions.refetchInterval
          : undefined,
      // Respect staleTime and cacheTime from queryOptions
      // Don't hardcode to 0 as this breaks caching for all read endpoints
      // Custom onSuccess handler to merge response data into form
      onSuccess: (
        data,
      ): void | ErrorResponseType | Promise<void | ErrorResponseType> => {
        const currentFormData = formMethods.getValues();
        const current = endpoint.requestSchema.safeParse(currentFormData);
        const submitted = endpoint.requestSchema.safeParse(data.requestData);
        const withResponse = endpoint.requestSchema.safeParse({
          ...currentFormData,
          ...data.responseData,
        });
        if (current.success && submitted.success && withResponse.success) {
          // A hidden instance can execute a shared query after the visible
          // instance changes filters. Resetting its older form would submit
          // those stale filters back into the shared query.
          const defaults = getQueryFormResponseDefaults(
            submitted.data,
            current.data,
            withResponse.data,
          );
          if (defaults && typeof defaults === "object") {
            formMethods.reset(
              { ...currentFormData, ...defaults },
              {
                keepDirty: false,
                keepTouched: false,
              },
            );
          }
        }
        return queryOptions.onSuccess?.(data, user, logger);
      },
      // Use a custom onError handler
      onError: ({ error }): void => {
        if (queryOptions.onError) {
          // Call the user's onError handler with the error
          queryOptions.onError({
            error,
            requestData: queryParams,
            urlPathParams: urlPathParams,
          });
        }
      },
      // Ensure retry is a number if provided
      retry:
        typeof queryOptions.retry === "boolean"
          ? queryOptions.retry
            ? 3
            : 0
          : typeof queryOptions.retry === "function"
            ? 3
            : queryOptions.retry,
    },
  });

  // Force refetch when queryParams change (since useApiQuery doesn't auto-refetch)
  const prevQueryParamsRef = useRef<
    TEndpoint["types"]["RequestOutput"] | undefined
  >(undefined);
  useEffect(() => {
    // Skip the first render (initial load)
    if (
      prevQueryParamsRef.current &&
      queryParams &&
      typeof queryParams === "object"
    ) {
      // Deep compare to avoid infinite rerenders
      const hasChanged =
        JSON.stringify(prevQueryParamsRef.current) !==
        JSON.stringify(queryParams);
      if (
        hasChanged &&
        manualSubmission.current?.cacheKey !== query.cacheKey &&
        Object.keys(queryParams).length > 0
      ) {
        // queryParams changed means a filter/search changed - always refetch.
        // Don't gate on isCachedData: that check was only meant to prevent
        // double-fetching on SSR hydration, but it also blocks filter-driven refetches.
        // Skip when staleTime is Infinity - the caller explicitly opted out of refetching
        // (e.g. optimistically pre-seeded messages cache for a new thread).
        // refetch() bypasses React Query's `enabled`, so re-check it here: a
        // disabled query (e.g. newsletter status while the email is still
        // being typed) must not fire on every param change, and neither may
        // a query whose params don't pass the request schema yet.
        if (
          !query.isLoading &&
          queryOptions.staleTime !== Infinity &&
          queryOptions.enabled !== false &&
          isQueryRequestValid(endpoint, queryParams)
        ) {
          void query.refetch();
        }
      }
    }
    prevQueryParamsRef.current = queryParams;
  }, [
    queryParams,
    query,
    queryOptions.staleTime,
    queryOptions.enabled,
    endpoint,
  ]);

  // Watch for form changes and update query params (debounced)
  useEffect(() => {
    if (autoSubmit) {
      const lifecycle = { mounted: true };

      // subscribe() (not watch(callback)) — same value-change notifications
      // without the React Compiler-incompatible watch API.
      const unsubscribe = subscribe({
        formState: { values: true },
        callback: ({ values: formData }) => {
          if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
            debounceTimerRef.current = null;
          }

          debounceTimerRef.current = setTimeout(() => {
            if (!lifecycle.mounted) {
              return;
            }

            if (formData) {
              // Filter formData through requestSchema to remove response-only fields
              // This prevents sending response data back to the API as query params.
              // If parsing fails (e.g. a field is mid-edit), skip the update — the
              // previous valid params stay in the store and the query keeps its last result.
              const parsed = endpoint.requestSchema.safeParse(formData);
              if (parsed.success) {
                setQueryParams(parsed.data);
              }
            }
          }, debounceMs);
        },
      });

      return (): void => {
        lifecycle.mounted = false;
        unsubscribe();
        if (debounceTimerRef.current) {
          clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = null;
        }
      };
    }
    return undefined;
  }, [
    subscribe,
    autoSubmit,
    debounceMs,
    setQueryParams,
    endpoint.requestSchema,
  ]);

  // Track the last submission time to prevent excessive API calls
  const lastSubmitTimeRef = useRef<number>(0);
  const isSubmittingRef = useRef<boolean>(false);
  const minSubmitInterval = 2000; // Minimum 2 seconds between submissions

  // Create a submit handler that validates and submits the form
  const submitForm: SubmitFormFunction<
    TEndpoint["types"]["RequestOutput"],
    TEndpoint["types"]["ResponseOutput"],
    TEndpoint["types"]["UrlVariablesOutput"]
  > = useCallback(
    (
      inputOptions?: SubmitFormFunctionOptions<
        TEndpoint["types"]["RequestOutput"],
        TEndpoint["types"]["ResponseOutput"],
        TEndpoint["types"]["UrlVariablesOutput"]
      >,
    ): void => {
      // Create a properly typed options object with urlParamVariables
      const options: SubmitFormFunctionOptions<
        TEndpoint["types"]["RequestOutput"],
        TEndpoint["types"]["ResponseOutput"],
        TEndpoint["types"]["UrlVariablesOutput"]
      > = {
        ...(inputOptions || {}),
        urlParamVariables: inputOptions?.urlParamVariables,
      };
      // Define the internal submit function that will be called after validation
      const _submitForm = async (): Promise<void> => {
        if (isSubmittingRef.current) {
          logger.debug("Already submitting, skipping duplicate request", {
            endpoint: endpoint.path.join("/"),
          });
          return;
        }
        isSubmittingRef.current = true;
        try {
          // Get the current time for throttling
          const currentTime = Date.now();

          // Check if we're submitting too frequently
          if (currentTime - lastSubmitTimeRef.current < minSubmitInterval) {
            // We're submitting too frequently, throttle by waiting
            logger.debug("Throttling form submission", {
              endpoint: endpoint.path.join("/"),
            });
            await new Promise<void>((resolve) => {
              setTimeout(() => resolve(), minSubmitInterval);
            });
          }

          lastSubmitTimeRef.current = Date.now();

          // Get form data
          const formData: TEndpoint["types"]["RequestOutput"] =
            formMethods.getValues();

          // Clear any previous errors
          clearFormError();

          // A custom queryKey pins the cache entry, so the query's own
          // requestData stays at the mount defaults: without this snapshot a
          // submit would resend those defaults (e.g. /tools search never sent
          // the typed query).
          const submittedKey =
            queryOptions.queryKey ??
            buildKey("query", endpoint, urlPathParams, logger, formData);
          // A manual refetch can run before React renders the new form values.
          // Supply that snapshot only to the observer for the same cache entry.
          if (submittedKey === query.cacheKey) {
            manualSubmission.current = {
              formId,
              cacheKey: submittedKey,
              requestData: formData,
            };
          }
          setQueryParams(formData);
          const response = await query.refetch();
          // Convert the response to a proper ResponseType
          const result =
            typeof response === "object" &&
            response !== null &&
            "success" in response
              ? response
              : success(response);

          // Call the onSuccess callback if provided and the result is successful
          if (result.success && options.onSuccess) {
            logger.debug("Calling onSuccess callback", {
              endpoint: endpoint.path.join("/"),
            });
            options.onSuccess({
              responseData: result.data,
              pathParams: options.urlParamVariables!,
              requestData: formData,
            });
          } else if (!result.success && options.onError) {
            logger.debug("Calling onError callback", {
              endpoint: endpoint.path.join("/"),
            });
            // If the result is not successful, call the onError callback
            options.onError({
              error: result,
              requestData: formData,
              pathParams: options.urlParamVariables,
            });
          }
        } catch (error) {
          // Handle any errors that occur during submission
          const errorMessage = parseError(error).message;
          logger.error("Error in submitForm", {
            endpoint: endpoint.path.join("/"),
            method: endpoint.method,
            alias: endpoint.aliases?.[0],
            error: errorMessage,
          });

          const errorResponse = fail({
            message: hooksT("queryForm.errors.network_failure", {
              formId,
              error: errorMessage,
            }),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });

          // Set the error in the form state
          setError(new Error(errorResponse.message));

          // Call the onError callback if provided
          if (options.onError) {
            options.onError({
              error: errorResponse,
              requestData: formMethods.getValues(),
              pathParams: options.urlParamVariables,
            });
          }
        } finally {
          manualSubmission.current = undefined;
          isSubmittingRef.current = false;
        }
      };

      // Use the form's handleSubmit method to validate before submitting
      void formMethods.handleSubmit(
        // Success handler - form is valid
        _submitForm,
        // Error handler - form is invalid
        (errors) => {
          // Was silent unless the caller passed onError. Field names, rule
          // and message only - never the values (may be an email/secret).
          logger.warn("Query form validation failed", {
            endpoint: `${endpoint.path.join("/")}/${endpoint.method}`,
            alias: endpoint.aliases?.[0] ?? null,
            formId,
            // Nested paths (address.city, items.1.name) included; refs dropped
            fields: describeFormErrors(errors),
          });
          if (options.onError) {
            const errorResponse = fail({
              message: hooksT("queryForm.errors.validationFailedDetail", {
                formId,
                error: serializeFormErrors(errors),
              }),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });

            // Call the onError callback with the validation error
            options.onError({
              error: errorResponse,
              requestData: formMethods.getValues(),
              pathParams: options.urlParamVariables,
            });
          }
        },
      )();
    },
    [
      formMethods,
      formId,
      endpoint,
      logger,
      hooksT,
      query,
      setError,
      clearFormError,
      setQueryParams,
      urlPathParams,
      queryOptions.queryKey,
    ],
  );

  // Create a result object that combines form and query functionality
  const queryError = query.error;
  const formError = formState.formError;
  const queryErrorMessage: string = queryError ? queryError.message : "";
  const formErrorMessage: string = formError ? formError.message : "";
  const errorMessage: string | undefined =
    queryErrorMessage || formErrorMessage || undefined;

  const submitError = query.error || formState.formError || undefined;

  // Stable setErrorType - depends only on stable refs
  const setErrorType = useCallback(
    (error: ErrorResponseType | null): void => {
      setFormErrorStore(formId, error);
      if (query.setErrorType) {
        query.setErrorType(error);
      }
    },
    [setFormErrorStore, formId, query],
  );

  return useMemo(
    () => ({
      form: formMethods,
      response: query.response,
      isSubmitSuccessful: query.isSuccess,
      submitError,
      errorMessage,
      data: query.data,
      error: query.error,
      isError: query.isError,
      isSuccess: query.isSuccess,
      isSubmitting: query.isLoading,
      isLoading: query.isLoading,
      isLoadingFresh: query.isLoadingFresh,
      isFetching: query.isFetching,
      isCachedData: query.isCachedData,
      status: query.status,
      refetch: query.refetch,
      remove: query.remove,
      submitForm,
      setErrorType,
      clearSavedForm,
      cacheKey: query.cacheKey,
    }),
    [
      query.response,
      query.isSuccess,
      query.data,
      query.error,
      query.isError,
      query.isLoading,
      query.isLoadingFresh,
      query.isFetching,
      query.isCachedData,
      query.status,
      query.refetch,
      query.remove,
      query.cacheKey,
      submitError,
      errorMessage,
      formMethods,
      submitForm,
      clearSavedForm,
      setErrorType,
    ],
  );
}
