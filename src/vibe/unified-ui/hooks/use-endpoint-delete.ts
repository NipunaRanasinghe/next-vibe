// eslint-disable-next-line react-compiler/react-compiler
/* eslint-disable react-hooks/rules-of-hooks */
"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { DefaultValues, UseFormReturn } from "react-hook-form";
import { useForm } from "react-hook-form";
import { z } from "zod";

import type { CreateApiEndpointAny } from "../../core/definition/endpoint-base";
import type {
  ErrorResponseType,
  ResponseType,
} from "../../core/route/response.schema";
import type { DeepPartial } from "../../core/utils/type-utils";
import type { JwtPayloadType } from "../../identity/auth/types";
import type { EndpointLogger } from "../../logger/types";
import { deepMerge } from "./endpoint-utils";
import { splitFormValues } from "./split-form-values";
import type { ApiMutationOptions } from "./types";
import { type MutationVariables, useApiMutation } from "./use-api-mutation";

/**
 * Hook for delete operations with form support
 * Based on the mutation-form pattern for consistency with create/update hooks
 *
 * Features:
 * - Form-based delete functionality with React Hook Form
 * - Auto-prefill support for form fields
 * - Proper error handling and loading states
 * - Type-safe with full TypeScript inference
 * - Consistent with mutation-form pattern
 */
export function useEndpointDelete<TEndpoint extends CreateApiEndpointAny>(
  deleteEndpoint: TEndpoint | null,
  logger: EndpointLogger,
  user: JwtPayloadType,
  options: {
    mutationOptions?: ApiMutationOptions<
      TEndpoint["types"]["RequestOutput"],
      TEndpoint["types"]["ResponseOutput"],
      TEndpoint["types"]["UrlVariablesOutput"]
    >;
    urlPathParams?: TEndpoint["types"]["UrlVariablesOutput"];
    autoPrefillData?: DeepPartial<TEndpoint["types"]["FormValues"]>;
    formOptions?: {
      defaultValues?: DefaultValues<TEndpoint["types"]["FormValues"]>;
    };
  } = {},
): {
  /** React Hook Form instance — holds request-data ∪ url-path-param fields */
  form: UseFormReturn<TEndpoint["types"]["FormValues"]>;
  /** The complete response including success/error state */
  response: ResponseType<TEndpoint["types"]["ResponseOutput"]> | undefined;
  /** Submit error from mutation */
  submitError: ErrorResponseType | null;
  /** Whether submission was successful */
  isSubmitSuccessful: boolean;
  /** Submit function that uses form data */
  submit: (data?: TEndpoint["types"]["FormValues"]) => Promise<void>;
  /** Submit form function (calls form.handleSubmit) */
  submitForm: () => Promise<void>;
  /** Whether the form is submitting */
  isSubmitting: boolean;
} | null {
  // Return null if endpoint is not provided
  if (!deleteEndpoint) {
    return null;
  }

  const { urlPathParams, autoPrefillData, formOptions } = options;

  // Compute default values from autoPrefillData or form options
  const defaultValues = useMemo(():
    | DefaultValues<TEndpoint["types"]["FormValues"]>
    | undefined => {
    const defaultValuesSchema = z.custom<
      DefaultValues<TEndpoint["types"]["FormValues"]>
    >((value) => typeof value === "object" && value !== null);
    if (autoPrefillData) {
      const parsed = defaultValuesSchema.safeParse(autoPrefillData);
      if (parsed.success) {
        return parsed.data;
      }
    }
    return formOptions?.defaultValues;
  }, [autoPrefillData, formOptions?.defaultValues]);

  // Create form instance — validated by the combined formSchema (request-data ∪
  // url-path-params), the concrete z.ZodObject zodResolver accepts.
  const form = useForm<TEndpoint["types"]["FormValues"]>({
    resolver: zodResolver(deleteEndpoint.formSchema),
    defaultValues,
  });

  // Callers can rebuild the prefill object while a form is open. Keep the
  // operator's choices until the actual prefill values change.
  const prefillKey = JSON.stringify(autoPrefillData);
  const previousPrefillKey = useRef(prefillKey);
  useEffect(() => {
    if (previousPrefillKey.current === prefillKey) {
      return;
    }
    previousPrefillKey.current = prefillKey;
    if (autoPrefillData) {
      logger.debug("useEndpointDelete: Resetting form with autoPrefillData", {
        autoPrefillData,
      });
      form.reset(autoPrefillData);
    }
  }, [autoPrefillData, form, logger, prefillKey]);

  // Merge endpoint-level mutation options with hook-level options
  // Hook-level options take priority
  const mergedMutationOptions = useMemo(() => {
    const endpointMutOpts = deleteEndpoint.options?.mutationOptions as
      | ApiMutationOptions<
          TEndpoint["types"]["RequestOutput"],
          TEndpoint["types"]["ResponseOutput"],
          TEndpoint["types"]["UrlVariablesOutput"]
        >
      | undefined;
    const hookMutOpts = options.mutationOptions;
    return deepMerge(endpointMutOpts, hookMutOpts);
  }, [deleteEndpoint.options?.mutationOptions, options.mutationOptions]);

  // Use the existing mutation hook for consistency
  const mutation = useApiMutation(
    deleteEndpoint,
    logger,
    user,
    mergedMutationOptions,
  );

  // Create a submit function that calls the mutation
  const submit = useCallback(
    async (data?: TEndpoint["types"]["FormValues"]): Promise<void> => {
      // Split the flat form values (request-data ∪ url-path-params) into the two
      // buckets the mutation expects. An explicit urlPathParams option wins.
      const split = splitFormValues(deleteEndpoint, data ?? form.getValues());
      const requestData = split.data;
      const resolvedUrlPathParams = urlPathParams ?? split.urlPathParams;
      logger.debug("useEndpointDelete: Submitting delete", {
        formData: requestData,
        urlPathParams: resolvedUrlPathParams,
      });

      const mutationVariables: MutationVariables<
        TEndpoint["types"]["RequestOutput"],
        TEndpoint["types"]["UrlVariablesOutput"]
      > = {
        requestData,
        urlPathParams: resolvedUrlPathParams,
      };
      await mutation.mutateAsync(mutationVariables);
    },
    [mutation, deleteEndpoint, urlPathParams, form, logger],
  );

  // Create a submitForm function that uses form.handleSubmit
  const submitForm = useCallback(async (): Promise<void> => {
    await form.handleSubmit(async (data) => {
      await submit(data);
    })();
  }, [form, submit]);

  return {
    form,
    // RQ leaves `data` undefined on failure: surface the error response so
    // FormAlertWidget shows it (a failed delete left the modal silent).
    response: mutation.data ?? mutation.error ?? undefined,
    submitError: mutation.error,
    isSubmitSuccessful: mutation.isSuccess,
    submit,
    submitForm,
    isSubmitting: mutation.isPending,
  };
}
