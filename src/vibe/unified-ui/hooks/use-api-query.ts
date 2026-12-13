"use client";

import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";

import type { EndpointReadOptions } from "../../core/definition/create";
import type { CreateApiEndpointAny } from "../../core/definition/endpoint-base";
import { useTranslation } from "../../core/i18n/core/client";
import type {
  ErrorResponseType,
  ResponseType,
} from "../../core/route/response.schema";
import { success } from "../../core/route/response.schema";
import type { WidgetData } from "../../core/utils/json";
import type { JwtPayloadType } from "../../identity/auth/types";
import type { EndpointLogger } from "../../logger/types";
import { hasChildren } from "../_shared/type-guards";
import { scopedTranslation as hooksScopedTranslation } from "./i18n";
import { onNextNetworkReachable } from "./network-reachable";
import { executeQuery, isQueryRequestValid } from "./query-executor";
import { buildKey } from "./query-key-builder";
import { consumeServerRefetch } from "./server-refetch";
import {
  deserializeQueryParams,
  type FormQueryParams,
  queryClient,
  useApiStore,
} from "./store";
import type { ApiQueryReturn } from "./types";

function toEndpointRequestData<TEndpoint extends CreateApiEndpointAny>(
  value:
    | Record<string, WidgetData>
    | TEndpoint["types"]["RequestOutput"]
    | undefined,
): TEndpoint["types"]["RequestOutput"] extends never
  ? undefined
  : TEndpoint["types"]["RequestOutput"];
function toEndpointRequestData<TEndpoint extends CreateApiEndpointAny>(
  value:
    | Record<string, WidgetData>
    | TEndpoint["types"]["RequestOutput"]
    | undefined,
):
  | Record<string, WidgetData>
  | TEndpoint["types"]["RequestOutput"]
  | undefined {
  return value;
}

/**
 * True when every `[param]` / `:param` segment of the endpoint path has a
 * non-empty value in urlPathParams (same rule callApi's buildUrl enforces).
 */
function hasRequiredPathParams(
  path: readonly string[],
  urlPathParams: FormQueryParams | undefined,
): boolean {
  return path.every((segment) => {
    const isBracketParam = segment.startsWith("[") && segment.endsWith("]");
    const isColonParam = segment.startsWith(":");
    if (!isBracketParam && !isColonParam) {
      return true;
    }
    const paramName = isBracketParam ? segment.slice(1, -1) : segment.slice(1);
    const value = urlPathParams?.[paramName];
    return value !== undefined && value !== null && String(value) !== "";
  });
}

/** Reads again after network-loss failures, per streak of such failures. */
const LOST_READ_MAX_RETRIES = 2;

/** A cached result callApi marked as lost before any HTTP response. */
export function isNoHttpResponseFailure<TData>(
  data: ResponseType<TData> | undefined,
): boolean {
  return data?.success === false && data.noHttpResponse === true;
}

const noopUnsubscribe = (): void => undefined;
const subscribeNever = (): (() => void) => noopUnsubscribe;
const isNotHydrating = (): boolean => false;
const isHydrating = (): boolean => true;

/**
 * React Query hook for API queries
 *
 * Cache key: endpoint.path + endpoint.method + urlPathParams
 * Multiple calls with same urlPathParams share the same cache.
 *
 * @param endpoint - The endpoint to call
 * @param requestData - Request data for the API call
 * @param urlPathParams - URL path parameters
 * @param options - Query options
 * @param logger - Logger instance
 * @returns Query result with loading states and data
 */
export function useApiQuery<TEndpoint extends CreateApiEndpointAny>({
  endpoint,
  requestData,
  urlPathParams,
  options,
  logger,
  user,
}: {
  endpoint: TEndpoint;
  logger: EndpointLogger;
  user: JwtPayloadType;
} & (TEndpoint["types"]["RequestOutput"] extends never
  ? { requestData?: never }
  : {
      requestData: TEndpoint["types"]["RequestOutput"];
    }) &
  (TEndpoint["types"]["UrlVariablesOutput"] extends never
    ? { urlPathParams?: never }
    : {
        urlPathParams: TEndpoint["types"]["UrlVariablesOutput"];
      }) & {
    options: {
      queryKey?: string;
      getSubmittedRequestData?: (
        cacheKey: string,
      ) => TEndpoint["types"]["RequestOutput"] | undefined;
      enabled?: boolean;
      staleTime?: number;
      gcTime?: number;
      onSuccess?: (
        data: {
          responseData: TEndpoint["types"]["ResponseOutput"];
          requestData: TEndpoint["types"]["RequestOutput"];
          urlPathParams: TEndpoint["types"]["UrlVariablesOutput"];
        },
        user: JwtPayloadType,
        logger: EndpointLogger,
      ) => void | ErrorResponseType | Promise<void | ErrorResponseType>;
      onError?: ({
        error,
        requestData,
        urlPathParams,
      }: {
        error: ErrorResponseType;
        requestData: TEndpoint["types"]["RequestOutput"];
        urlPathParams: TEndpoint["types"]["UrlVariablesOutput"];
      }) => void | Promise<void>;
      refetchOnWindowFocus?: boolean;
      refetchInterval?: number | false;
      retry?: number;
      initialData?: TEndpoint["types"]["ResponseOutput"];
      persistToStorage?: boolean;
    };
  }): ApiQueryReturn<TEndpoint["types"]["ResponseOutput"]> {
  const { locale } = useTranslation();

  const {
    queryKey: customQueryKey,
    getSubmittedRequestData,
    initialData,
    onSuccess,
    onError,
    enabled: enabledOption = true,
    staleTime = 60_000, // 60 seconds default
    gcTime,
    refetchOnWindowFocus = false,
    refetchInterval,
    retry = 3,
    // persistToStorage will be used in Phase 3 when we setup persistQueryClient
  } = options;

  // A GET whose path param is still empty can only fail in callApi ("Missing
  // URL path parameter"): hold the query until every path param has a value,
  // e.g. while the id it depends on is still loading.
  const hasAllPathParams = useMemo(
    () => hasRequiredPathParams(endpoint.path, urlPathParams),
    [endpoint, urlPathParams],
  );
  // Same for request fields: a GET whose required inputs are still empty or
  // half-typed (a tool page opened without its userId, an email being typed)
  // can only fail executeQuery's request validation. Hold the automatic fetch
  // until the inputs are valid; an explicit submit still validates and shows
  // the error.
  const hasValidRequest = useMemo(
    () => isQueryRequestValid(endpoint, requestData),
    [endpoint, requestData],
  );
  const enabled = enabledOption && hasAllPathParams && hasValidRequest;

  // State key: endpoint.path + endpoint.method + urlPathParams + includeInCacheKey fields
  // Shared across all calls with same urlPathParams + cacheKey request data
  const queryKey: [string] = useMemo(() => {
    if (customQueryKey) {
      // Custom key is a string, wrap it in array for React Query
      return [customQueryKey];
    }
    // buildKey returns a string, wrap it in array for React Query
    return [buildKey("query", endpoint, urlPathParams, logger, requestData)];
  }, [endpoint, logger, urlPathParams, customQueryKey, requestData]);

  // SSR: web renders get a per-request QueryClient (QueryProvider
  // isolateServerRender), so initialData below lands in that request's cache
  // only. Never write it into the module-level client here — that one is shared
  // by every request and by CLI/MCP renders in the same process.

  // Use React Query's useQuery hook
  const query = useQuery({
    queryKey,
    // Reading `signal` lets TanStack abort the read when its last observer
    // goes away (e.g. a deleted chat thread's view unmounts). Without it a
    // read cut while the tab was hidden was sent again on the next visible
    // return, for data nobody showed anymore (prod K4LG7XX232rUITQz).
    queryFn: async ({ signal }) => {
      // When staleTime is Infinity the caller explicitly opted out of refetching.
      // A forced refetch (e.g. from useApiQueryForm's queryParam-change effect) can
      // still invoke this queryFn. If the cache already has valid data, return it
      // instead of making a network request that would 404 for optimistic threads.
      // A WebSocket resync marks its key: that run must reach the server.
      const mustReachServer = consumeServerRefetch(queryKey);
      if (staleTime === Infinity && !mustReachServer) {
        const existing =
          queryClient.getQueryData<
            ResponseType<TEndpoint["types"]["ResponseOutput"]>
          >(queryKey);
        if (existing?.success) {
          return existing;
        }
      }
      // Read fresh value from the Zustand store directly using getState()
      // This ensures we always get the latest value, even when refetch() is called
      // immediately after a store update (before React re-renders)
      const store = useApiStore.getState();
      // Use the same key as useApiQueryForm's storageKey so storedParams lookup matches storage
      const formId = buildKey(
        "query-form",
        endpoint,
        urlPathParams,
        logger,
        requestData,
      );
      const storedParams = store.getFormQueryParams(formId);

      // When urlPathParams are present (e.g. /threads/:threadId/messages), always prefer
      // requestData because it already has the correct path params merged in by useEndpointRead.
      // storedParams are keyed by endpoint only (not urlPathParams) so they can be stale
      // from a previous navigation to the same endpoint with different path params.
      const hasUrlPathParams =
        urlPathParams !== undefined &&
        urlPathParams !== null &&
        typeof urlPathParams === "object" &&
        Object.keys(urlPathParams).length > 0;

      // Check if this endpoint has any includeInCacheKey fields - if so, requestData
      // IS the cache discriminator and must be used directly (storedParams are keyed by
      // endpoint only and would return stale data when switching e.g. targetUserId).
      const hasCacheKeyFields =
        hasChildren(endpoint.fields) &&
        Object.values(endpoint.fields.children).some(
          (f) => "includeInCacheKey" in f && f.includeInCacheKey,
        );

      // Use stored params if available and non-empty, and no urlPathParams override,
      // and no custom queryKey (custom keys indicate per-value caching where requestData
      // is already the correct value - using stored params would return stale data from
      // a previous value, e.g. switching root folder tabs).
      // Also skip stored params when the endpoint uses includeInCacheKey fields, since
      // requestData already carries the correct discriminating values.
      // Otherwise fall back to the prop value.
      // Deserialize any JSON-stringified nested objects
      const hasStoredParams =
        !hasUrlPathParams &&
        !customQueryKey &&
        !hasCacheKeyFields &&
        storedParams !== undefined &&
        storedParams !== null &&
        Object.keys(storedParams).length > 0;
      const currentRequestData = toEndpointRequestData<TEndpoint>(
        getSubmittedRequestData?.(queryKey[0]) ??
          (hasStoredParams
            ? deserializeQueryParams(storedParams, endpoint.requestSchema)
            : requestData),
      );

      const response = await executeQuery<TEndpoint>({
        endpoint,
        logger,
        requestData: currentRequestData,
        pathParams: urlPathParams,
        locale,
        user,
        signal,
        refetchesOnReconnect: true,
        options: {
          onSuccess: async (context) => {
            // Call endpoint-defined onSuccess first (from endpoint.options.queryOptions.onSuccess)
            const endpointReadOptions =
              endpoint.options && "queryOptions" in endpoint.options
                ? (endpoint.options as EndpointReadOptions<
                    TEndpoint["types"]["RequestOutput"],
                    TEndpoint["types"]["ResponseOutput"],
                    TEndpoint["types"]["UrlVariablesOutput"]
                  >)
                : undefined;
            if (endpointReadOptions?.queryOptions?.onSuccess) {
              const endpointResult =
                await endpointReadOptions.queryOptions.onSuccess(
                  {
                    responseData: context.responseData,
                    requestData: context.requestData,
                    urlPathParams: context.urlPathParams,
                  },
                  user,
                  logger,
                );
              if (endpointResult) {
                return endpointResult;
              }
            }

            // Then call hook-provided onSuccess (from useApiQuery options)
            if (onSuccess) {
              return await onSuccess(
                {
                  responseData: context.responseData,
                  requestData: context.requestData,
                  urlPathParams: context.urlPathParams,
                },
                user,
                logger,
              );
            }
            return undefined;
          },
          onError,
        },
      });

      return response;
    },
    enabled,
    // A read the network lost before any response is stale at once, so
    // TanStack's reconnect (online-manager.ts) and the next mount read it
    // again instead of showing the failure for the whole staleTime.
    staleTime: (cached) =>
      isNoHttpResponseFailure(cached.state.data) ? 0 : staleTime,
    gcTime,
    refetchOnWindowFocus,
    refetchInterval,
    retry,
    // Keep showing previous data during background refetches (tab switch, window refocus)
    // Prevents components from flashing empty state while refetch is in flight
    placeholderData: keepPreviousData,
    // initialData populates the cache and respects staleTime.
    // initialDataUpdatedAt is required - without it React Query treats the data as
    // infinitely stale and immediately refetches, defeating the purpose of initialData.
    initialData: initialData
      ? (): ResponseType<TEndpoint["types"]["ResponseOutput"]> =>
          success(initialData)
      : undefined,
    initialDataUpdatedAt: initialData ? (): number => Date.now() : undefined,
  });

  // Hydration must render what the server rendered. The server's per-request
  // cache only ever holds initialData; a client fetch or cache write that lands
  // while the page is still hydrating (a lazy widget's boundary waits for its
  // chunk while an already-hydrated sibling's read of the same key resolves)
  // would otherwise hydrate the widget with data the server HTML lacks: React
  // #418 on /user/settings and the chat (prod 2026-12-10). Such data is shown
  // one render later, right after hydration.
  const hydrating = useSyncExternalStore(
    subscribeNever,
    isNotHydrating,
    isHydrating,
  );
  const activeClient = useQueryClient();
  const hideClientData =
    hydrating &&
    typeof window !== "undefined" &&
    query.data !== undefined &&
    (activeClient.getQueryCache().find({ queryKey, exact: true })?.state
      .dataUpdateCount ?? 0) > 0;

  // Stable refetch function - use ref to avoid depending on query object (new every render)
  const queryRef = useRef(query);
  // refetch() bypasses React Query's `enabled`. A path param that is still
  // empty can only fail in callApi ("Missing URL path parameter"), so explicit
  // refetches (EndpointsPage after update/delete, form submit) hold too.
  const hasAllPathParamsRef = useRef(hasAllPathParams);
  useLayoutEffect(() => {
    queryRef.current = query;
    hasAllPathParamsRef.current = hasAllPathParams;
  });
  // A read the network lost before any HTTP response reads again once any
  // request gets an answer (network-reachable.ts): the reconnect refetch can
  // fail too when the browser fires `online` before the link works (Firefox).
  // At most twice per loss streak, so an endpoint that only ever fails at the
  // transport cannot loop on other requests' successes.
  const lostReadRetriesRef = useRef(0);
  const lostRead = enabled && isNoHttpResponseFailure(query.data);
  const lostReadAt = lostRead ? query.dataUpdatedAt : 0;
  useEffect(() => {
    // Each new lost result (dataUpdatedAt) arms one wake-up.
    if (!lostRead || lostReadAt === 0) {
      lostReadRetriesRef.current = 0;
      return undefined;
    }
    if (lostReadRetriesRef.current >= LOST_READ_MAX_RETRIES) {
      return undefined;
    }
    return onNextNetworkReachable(() => {
      // The answer may be this query's own reconnect read: it is in flight
      // and settles the loss itself (a new failure re-arms this effect).
      if (activeClient.getQueryState(queryKey)?.fetchStatus === "fetching") {
        return;
      }
      lostReadRetriesRef.current += 1;
      void queryRef.current.refetch();
    }, lostReadAt);
  }, [lostRead, lostReadAt, activeClient, queryKey]);

  const refetch = useCallback(async () => {
    const emptyResponseData: Array<TEndpoint["types"]["ResponseOutput"]> = [];
    if (!hasAllPathParamsRef.current) {
      return queryRef.current.data ?? success(emptyResponseData[0]);
    }
    const result = await queryRef.current.refetch();
    return (
      result.data ?? queryRef.current.data ?? success(emptyResponseData[0])
    );
  }, []);

  // Stable remove function
  const remove = useCallback(() => {
    queryClient.removeQueries({ queryKey });
  }, [queryKey]);

  // Stable setErrorType function
  const setErrorType = useCallback(
    (newError: ErrorResponseType | null) => {
      if (newError) {
        queryClient.setQueryData(queryKey, newError);
      } else {
        queryClient.setQueryData(queryKey, undefined);
      }
    },
    [queryKey],
  );

  // Map React Query state to our custom return type
  return useMemo(() => {
    type QueryStatus = "loading" | "error" | "success" | "idle";

    // Annotated to shed the NoInfer<> wrapper React Query puts on `data`:
    // NoInfer<A | B> is not treated as a union by control-flow analysis, so
    // `responseData.success === false` would not narrow to the error arm.
    const responseData:
      | ResponseType<TEndpoint["types"]["ResponseOutput"]>
      | undefined = hideClientData ? undefined : query.data;
    const data = responseData?.success ? responseData.data : undefined;
    const error = responseData?.success === false ? responseData : undefined;

    // While hydrating with hidden client data: the server's view, a pending
    // read that fetches on mount when enabled.
    const status: QueryStatus =
      hideClientData || query.status === "pending"
        ? "loading"
        : query.status === "error"
          ? "error"
          : query.status === "success"
            ? "success"
            : "idle";

    const isFetching = hideClientData ? enabled : query.isFetching;
    const isLoading = hideClientData
      ? enabled
      : query.isLoading || query.isFetching;
    // isLoadingFresh = true when: genuinely loading (no cache hit), OR showing placeholder
    // data from a previous query key (keepPreviousData active during key change).
    // Widgets use isLoadingFresh to decide whether to show a spinner vs. stale data.
    const isLoadingFresh = hideClientData
      ? enabled
      : query.isLoading || query.isPlaceholderData;
    const isCachedData =
      !hideClientData &&
      !!query.data &&
      !query.isLoading &&
      !query.isPlaceholderData;
    const isError =
      !hideClientData && (query.isError || responseData?.success === false);
    const isSuccess =
      !hideClientData && query.isSuccess && responseData?.success === true;

    const statusMessage: ApiQueryReturn<
      TEndpoint["types"]["ResponseOutput"]
    >["statusMessage"] = !enabled
      ? undefined
      : isLoadingFresh
        ? hooksScopedTranslation.scopedT(locale).t("store.status.loading_data")
        : isCachedData && !isFetching
          ? hooksScopedTranslation.scopedT(locale).t("store.status.cached_data")
          : isSuccess
            ? hooksScopedTranslation.scopedT(locale).t("store.status.success")
            : isError
              ? hooksScopedTranslation
                  .scopedT(locale)
                  .t("store.errors.request_failed")
              : undefined;

    return {
      response: responseData,
      data,
      error,
      isError,
      isSuccess,
      isLoading,
      isFetching,
      isLoadingFresh,
      isCachedData,
      statusMessage,
      status,
      refetch,
      remove,
      setErrorType,
      cacheKey: queryKey[0],
    };
  }, [
    hideClientData,
    query.data,
    query.status,
    query.isLoading,
    query.isFetching,
    query.isPlaceholderData,
    query.isError,
    query.isSuccess,
    enabled,
    locale,
    refetch,
    remove,
    setErrorType,
    queryKey,
  ]);
}
