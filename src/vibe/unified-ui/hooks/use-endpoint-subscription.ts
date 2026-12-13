"use client";

/**
 * useEndpointSubscription
 *
 * Subscribes to all declared events on the endpoint's WS channel.
 * Handles two wire protocols:
 *   - `__event__` envelope (framework-emitted via props.emitEvent / createEndpointEmitter)
 *   - Per-event-name messages (legacy stream protocol)
 *
 * For each event received:
 *  1. Looks up endpoint.events[eventName]
 *  2. Evaluates declaration.shouldApplyOperation?.(ctx) — false skips step 3
 *  3. If declaration has fields: applies operation to GET response cache
 *  4. Calls declaration.onEvent?.({ responseData, requestData, urlPathParams, queryClient, logger })
 *     where partial is the typed event payload from types.EventPayloads
 *
 * Subscribes to TWO channels for the SAME endpoint instance:
 *  - the shared path channel (kind:"resource" emits)
 *  - the user-scoped channel `user/{uid}/{pathChannel}` (kind:"user" emits)
 * Both carry only THIS endpoint instance's events — no cross-endpoint filtering.
 *
 * After a socket drop the client replays the missed events (see
 * realtime/client.ts). When the gap is older than the server's replay buffer,
 * the owner of the cache key refetches the endpoint's data instead.
 *
 * The same holds across unmounts: switching to another chat thread closes the
 * first thread's channel while its cached messages stay (staleTime Infinity).
 * The channel cursors are kept with the cache key, and the next subscription
 * resumes from them, so a stream that went on (or finished) meanwhile is
 * replayed or refetched instead of freezing at the cached state.
 *
 * A read of the cache key that is in flight while events arrive answers with
 * an older snapshot and replaces the cache when it lands. Events applied in
 * between are applied again on top of it, or a step created meanwhile (and a
 * run that ended meanwhile) vanished until a reload (prod reports
 * 2026-12-05 to 2026-12-07: phone back mid-run on a slow link).
 */

import { isCancelledError } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { z } from "zod";

import type { CreateApiEndpointAny } from "../../core/definition/endpoint-base";
import type { CountryLanguage } from "../../core/i18n/core/config";
import type { WidgetData } from "../../core/utils/json";
import { parseError } from "../../core/utils/parse-error";
import type { JwtPayloadType } from "../../identity/auth/types";
import {
  filterUserPermissionRoles,
  UserPermissionRole,
} from "../../identity/roles/enum";
import type { EndpointLogger } from "../../logger/types";
import {
  type ChannelResyncRequest,
  getChannelCursor,
  onChannelResync,
  subscribeToChannel,
} from "../../realtime/client/client";
import {
  buildUserWsChannel,
  buildWsChannel,
} from "../../realtime/core/channel";
import { buildEventFieldSchema } from "../../realtime/core/event-field-schema";
import type { EndpointEventEnvelope } from "../../realtime/core/structured-events";
import { eventDeclarationHasFields } from "../../realtime/core/structured-events";
import type { WsChannelDescriptor } from "../../realtime/core/types";
import {
  appendDeltaToCache,
  applyPartialToCache,
  removeFromCache,
  snapshotHoldsEventItems,
} from "./cache-merger";
import {
  type CachedEndpointResponse,
  type CacheWriteUpdater,
  enqueueCacheWrite,
  flushCacheWrites,
} from "./coalesced-cache-writes";
import { toCacheKeyParams } from "./query-key-builder";
import { requireServerRefetch } from "./server-refetch";
import { queryClient } from "./store";
import { missingSubscriptionPathParams } from "./subscription-path-params";

/**
 * Active handler registrations per cache key, in mount order. Multiple
 * subscription instances for the SAME endpoint + params (e.g. the messages
 * widget and the IncognitoStreamKeeper deliberately overlapping so thread
 * navigation never has an unsubscribed gap) would otherwise each apply every
 * event to the shared cache — duplicating appended deltas and re-running
 * onEvent side effects. Only the FIRST registrant (the owner) applies events;
 * when it unmounts the next one takes over seamlessly. The wire subscription
 * itself is ref-counted in realtime/client.ts, so overlapping instances never
 * drop the channel.
 */
const eventApplierRegistry = new Map<string, symbol[]>();

function registerEventApplier(cacheKey: string, token: symbol): void {
  const tokens = eventApplierRegistry.get(cacheKey) ?? [];
  tokens.push(token);
  eventApplierRegistry.set(cacheKey, tokens);
}

function unregisterEventApplier(cacheKey: string, token: symbol): void {
  const tokens = eventApplierRegistry.get(cacheKey);
  if (!tokens) {
    return;
  }
  const idx = tokens.indexOf(token);
  if (idx !== -1) {
    tokens.splice(idx, 1);
  }
  if (tokens.length === 0) {
    eventApplierRegistry.delete(cacheKey);
  }
}

function isEventApplierOwner(cacheKey: string, token: symbol): boolean {
  return eventApplierRegistry.get(cacheKey)?.[0] === token;
}

/** An event's cache write, kept while a read of its cache key is in flight. */
interface InFlightEventWrite {
  operation: "merge" | "upsert" | "append" | "remove";
  responseData: WidgetData;
  write: CacheWriteUpdater;
}

/** A server read of this cache key has started and not settled yet. */
function isReadInFlight(cacheKey: string): boolean {
  const fetchStatus = queryClient
    .getQueryCache()
    .find({ queryKey: [cacheKey], exact: true })?.state.fetchStatus;
  return fetchStatus !== undefined && fetchStatus !== "idle";
}

/**
 * Apply the events that arrived during a read on top of its snapshot, in
 * arrival order. Creations and deltas of items the snapshot already holds are
 * older than it and skipped (they would reset the item or repeat its text);
 * merges, removals and state changes are idempotent and applied again.
 */
export function replayInFlightEventWrites(
  current: CachedEndpointResponse | undefined,
  snapshotData: WidgetData,
  writes: readonly InFlightEventWrite[],
): CachedEndpointResponse | undefined {
  let next = current;
  for (const { operation, responseData, write } of writes) {
    if (
      (operation === "append" || operation === "upsert") &&
      snapshotHoldsEventItems(snapshotData, responseData)
    ) {
      continue;
    }
    next = write(next);
  }
  return next;
}

/**
 * Channel cursors per cache key from the subscription that last closed. The
 * cached data contains every event up to them; a later subscription of the
 * same key resumes there (replay, or refetch when the gap is too old). Dropped
 * when the cached data is replaced by a successful server fetch or removed.
 * A client-route read cannot supply events absent from the local cache.
 */
const resumeCursors = new Map<
  string,
  { cursors: Map<string, number>; canReadServerSnapshot: boolean }
>();
const MAX_RESUME_CURSORS = 200;
let resumeCacheWatch: (() => void) | null = null;

type RuntimeEventEnvelope = EndpointEventEnvelope<
  WidgetData,
  WidgetData,
  WidgetData,
  WidgetData
>;

interface RuntimeEventDeclaration {
  readonly responseFields?:
    | readonly string[]
    | Record<string, readonly PropertyKey[] | undefined>;
  readonly operation?:
    | "append"
    | "merge"
    | "upsert"
    | "remove"
    | "check"
    | "listen"
    | "retry"
    | "send"
    | "status"
    | "tunnel";
  readonly shouldApplyOperation?: (ctx: {
    responseData: WidgetData;
    requestData: WidgetData;
    urlPathParams: WidgetData;
    payload: WidgetData;
    logger: EndpointLogger;
    user: JwtPayloadType;
    locale: CountryLanguage;
  }) => boolean;
  readonly onEvent?: (ctx: {
    responseData: WidgetData;
    requestData: WidgetData;
    urlPathParams: WidgetData;
    payload: WidgetData;
    logger: EndpointLogger;
    user: JwtPayloadType;
    locale: CountryLanguage;
  }) => void | Promise<void>;
  readonly replayOnResync?: (freshData: WidgetData) => boolean;
}

const runtimeEventsMapSchema = z.custom<
  Record<string, RuntimeEventDeclaration>
>((value) => typeof value === "object" && value !== null);

const widgetDataPassSchema = z.custom<WidgetData>(() => true);

function watchResumeCursorInvalidation(): void {
  if (resumeCacheWatch) {
    return;
  }
  resumeCacheWatch = queryClient.getQueryCache().subscribe((event) => {
    const parsedKey = z.string().safeParse(event.query.queryKey[0]);
    if (!parsedKey.success) {
      return;
    }
    const key = parsedKey.data;
    const saved = resumeCursors.get(key);
    if (!saved) {
      return;
    }
    const fetched =
      saved.canReadServerSnapshot &&
      event.type === "updated" &&
      event.action.type === "success" &&
      !event.action.manual &&
      queryClient.getQueryData<CachedEndpointResponse>([key])?.success === true;
    if (event.type === "removed" || fetched) {
      resumeCursors.delete(key);
    }
  });
}

function saveResumeCursors(
  cacheKey: string,
  cursors: Map<string, number>,
  canReadServerSnapshot: boolean,
): void {
  if (cursors.size === 0 || !queryClient.getQueryData([cacheKey])) {
    return;
  }
  watchResumeCursorInvalidation();
  resumeCursors.delete(cacheKey);
  resumeCursors.set(cacheKey, { cursors, canReadServerSnapshot });
  if (resumeCursors.size > MAX_RESUME_CURSORS) {
    const oldest = resumeCursors.keys().next().value;
    if (oldest !== undefined) {
      resumeCursors.delete(oldest);
    }
  }
}

function takeResumeCursors(cacheKey: string | undefined): Map<string, number> {
  if (cacheKey === undefined) {
    return new Map();
  }
  const saved = resumeCursors.get(cacheKey);
  resumeCursors.delete(cacheKey);
  return saved?.cursors ?? new Map();
}

export function useEndpointSubscription(
  endpoint: CreateApiEndpointAny | null,
  enabled: boolean,
  urlPathParams: { readonly [K in string]: string } | undefined,
  requestData: Record<string, WidgetData> | undefined,
  logger: EndpointLogger,
  cacheKey: string | undefined,
  user: JwtPayloadType | undefined,
  locale: CountryLanguage,
  readEnabled = true,
): void {
  // Use a ref so onEvent always reads the latest requestData without causing
  // re-subscription on every render (requestData object identity may change).
  // Refs are synced in a layout effect, which runs before the subscription
  // effect below, so the subscription always sees the committed values.
  const requestDataRef = useRef<Record<string, WidgetData>>(requestData ?? {});

  // Serialize urlPathParams to a stable string so a new object with the same
  // values does not trigger re-subscription (common when callers pass inline literals).
  const urlPathParamsKey = urlPathParams
    ? JSON.stringify(
        Object.fromEntries(
          Object.entries(urlPathParams).toSorted(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        ),
      )
    : undefined;

  // Hold the params object whose identity only changes when its values change
  // ("adjust state when a prop changes"), so the effect can depend on it directly.
  const [stableUrlPathParams, setStableUrlPathParams] = useState({
    key: urlPathParamsKey,
    params: urlPathParams,
  });
  if (stableUrlPathParams.key !== urlPathParamsKey) {
    setStableUrlPathParams({ key: urlPathParamsKey, params: urlPathParams });
  }
  const resolvedUrlPathParams = stableUrlPathParams.params;

  // Refs so onEvent and snapshot checks read the latest values without re-subscribing.
  const userRef = useRef(user);
  const localeRef = useRef(locale);
  const readEnabledRef = useRef(readEnabled);
  useLayoutEffect(() => {
    requestDataRef.current = requestData ?? {};
    userRef.current = user;
    localeRef.current = locale;
    readEnabledRef.current = readEnabled;
  });

  // Stable user id key - avoid re-subscribing when the user object is recreated.
  const userId = user ? (user.isPublic ? user.leadId : user.id) : undefined;
  const isGuest = user?.isPublic === true;

  useEffect((): (() => void) | undefined => {
    const parsedEvents = runtimeEventsMapSchema.safeParse(endpoint?.events);
    if (!enabled || !endpoint || !parsedEvents.success) {
      return undefined;
    }
    const endpointEvents = parsedEvents.data;

    const resolvedParams = resolvedUrlPathParams ?? {};
    const missingParams = missingSubscriptionPathParams(
      endpoint.path,
      resolvedParams,
    );
    if (missingParams.length > 0) {
      // A channel without its resource id is always denied by the server.
      // Skip it here and name the caller's endpoint, cache key and page so
      // the component that passed no params can be found.
      logger.warn("[WS] Subscription skipped: path parameter missing", {
        endpoint: endpoint.path.join("/"),
        method: endpoint.method,
        missingParams,
        cacheKey: cacheKey ?? null,
        requestDataKeys: Object.keys(requestDataRef.current),
      });
      return undefined;
    }

    // Exactly-once application per cache key across overlapping subscription
    // instances. A skipped subscription must never claim ownership.
    const applierToken = Symbol("endpoint-subscription");
    if (cacheKey !== undefined) {
      registerEventApplier(cacheKey, applierToken);
    }
    // Writes of events applied while a read of this key was in flight, and
    // whether a resync needs one more read once that read lands (its gap
    // ended after the read had started).
    const inFlight: { writes: InFlightEventWrite[]; readAgain: boolean } = {
      writes: [],
      readAgain: false,
    };
    const clientRoles = filterUserPermissionRoles(
      endpoint.allowedClientRoles ?? [],
    );
    // Cleanup can run after a new view has already updated the live refs.
    const snapshotRequestData = requestDataRef.current;
    const snapshotUser = userRef.current;
    const reportRouteError = (error: ReturnType<typeof parseError>): void => {
      logger.error("WebSocket snapshot route check failed", error, {
        endpoint: endpoint.path.join("/"),
      });
    };
    const canReadServerSnapshot = (): boolean => {
      // A disabled read (e.g. a provisional new thread whose POST has not been
      // confirmed on the server yet) has no server snapshot to fetch: keep the
      // WS cursor for replay instead of firing 404 refetches on tab resume.
      if (!readEnabledRef.current) {
        return false;
      }
      if (
        (snapshotUser?.isPublic &&
          clientRoles.includes(UserPermissionRole.PUBLIC)) ||
        snapshotUser?.roles?.some((role) => clientRoles.includes(role))
      ) {
        return false;
      }
      try {
        const clientRoute = endpoint.useClientRoute?.call(endpoint, {
          data: snapshotRequestData,
          urlPathParams: resolvedParams,
          locale,
          logger,
        });
        if (typeof clientRoute === "boolean" || clientRoute === undefined) {
          return !clientRoute;
        }
        // Keep replay available while an async decision is unconfirmed.
        void clientRoute.catch((error: Error) =>
          reportRouteError(parseError(error)),
        );
      } catch (error) {
        reportRouteError(parseError(error));
      }
      return false;
    };
    const cacheKeyRequestParams = toCacheKeyParams(requestDataRef.current);
    const pathChannel = buildWsChannel(
      endpoint,
      resolvedParams,
      cacheKeyRequestParams,
      logger,
    );
    const userChannel = userId
      ? buildUserWsChannel(
          endpoint,
          userId,
          resolvedParams,
          cacheKeyRequestParams,
          logger,
        )
      : undefined;

    // Structured descriptor for the endpoint (path) channel. The server rebuilds
    // and authorizes the channel from this — never from the channel string — and
    // hands urlPathParams/requestData straight to the route's resolveChannel.
    const descriptor: WsChannelDescriptor = {
      endpointPath: endpoint.path,
      method: endpoint.method,
      urlPathParams: resolvedParams,
      requestData: cacheKeyRequestParams,
    };
    const activeEndpoint = endpoint;
    const responseSchemas = new Map<string, z.ZodType<WidgetData>>();

    const isReadonlyStringArray = (
      value:
        | readonly string[]
        | Record<string, readonly PropertyKey[] | undefined>,
    ): value is readonly string[] => Array.isArray(value);

    const toEventFieldSpec = (
      spec:
        | readonly string[]
        | Record<string, readonly PropertyKey[] | undefined>
        | undefined,
    ): Parameters<typeof buildEventFieldSchema>[1] => {
      if (spec === undefined || isReadonlyStringArray(spec)) {
        return spec;
      }
      const normalized: Record<string, readonly string[] | true> = {};
      for (const [key, fields] of Object.entries(spec)) {
        if (fields !== undefined) {
          normalized[key] = fields.filter(
            (field): field is string => typeof field === "string",
          );
        }
      }
      return normalized;
    };

    /**
     * Dispatch a received event to cache-merger + onEvent. Every event arrives as
     * a single `__event__` envelope (the only wire shape the emitter produces),
     * which carries the emitter's own responseData/requestData/urlPathParams.
     */
    function handleEvent(envelope: RuntimeEventEnvelope): void {
      const eventName = envelope.eventName;
      const declaration = endpointEvents[eventName];
      if (!declaration) {
        logger.warn(
          `useEndpointSubscription: unknown event "${eventName}" on ${activeEndpoint.path.join("/")}`,
        );
        return;
      }

      // Exactly-once across overlapping subscription instances: when several
      // instances share this cacheKey (widget + IncognitoStreamKeeper), only
      // the registry owner applies the event — otherwise every delta would
      // append twice and every onEvent side effect would run twice.
      if (
        cacheKey !== undefined &&
        !isEventApplierOwner(cacheKey, applierToken)
      ) {
        return;
      }

      const operation = declaration.operation ?? "merge";
      const hasResponseFields = eventDeclarationHasFields(declaration);
      let responseData: WidgetData = envelope.responseData ?? envelope.payload;
      if (
        hasResponseFields &&
        (operation === "merge" || operation === "upsert")
      ) {
        let schema = responseSchemas.get(eventName);
        if (!schema) {
          schema = buildEventFieldSchema(
            activeEndpoint.responseSchema,
            toEventFieldSpec(declaration.responseFields),
          );
          responseSchemas.set(eventName, schema);
        }
        // JSON turns Dates into strings. Apply the response field transforms
        // to the patch before it reaches the cache or the event callbacks.
        const parsed = schema.safeParse(responseData ?? {});
        if (!parsed.success) {
          logger.warn("useEndpointSubscription: invalid response data", {
            eventName,
            endpointPath: activeEndpoint.path.join("/"),
            fields: parsed.error.issues.map((issue) => issue.path.join(".")),
          });
          return;
        }
        responseData = parsed.data;
      }

      const currentUser = userRef.current;
      const shouldApply =
        !declaration.shouldApplyOperation ||
        !currentUser ||
        declaration.shouldApplyOperation({
          responseData,
          requestData: envelope.requestData ?? requestDataRef.current,
          urlPathParams: envelope.urlPathParams ?? resolvedParams,
          payload: envelope.payload,
          logger,
          user: currentUser,
          locale: localeRef.current,
        });

      if (cacheKey !== undefined && declaration.onEvent) {
        // onEvent callbacks (and the immediate write below) must see every
        // earlier event of this key: apply the queued writes first.
        flushCacheWrites(cacheKey);
      }

      if (shouldApply && hasResponseFields && cacheKey !== undefined) {
        const appliedData = responseData;
        const cacheOperation: "append" | "merge" | "remove" | "upsert" =
          operation === "append" ||
          operation === "remove" ||
          operation === "upsert"
            ? operation
            : "merge";
        const write: CacheWriteUpdater = (existing) => {
          if (!existing?.success || !existing.data) {
            return existing;
          }

          const newData =
            cacheOperation === "append"
              ? appendDeltaToCache(existing.data, appliedData)
              : cacheOperation === "remove"
                ? removeFromCache(existing.data, appliedData)
                : // upsert may insert unknown ids (creation events carrying the
                  // full item); plain merge only patches items already present.
                  applyPartialToCache(
                    existing.data,
                    appliedData,
                    cacheOperation === "upsert",
                  );

          if (newData === existing.data) {
            return existing;
          }
          return { ...existing, data: newData };
        };
        // Recorded when it actually reaches the cache (queued writes apply a
        // frame later): a read in flight at that moment will replace it.
        const key = cacheKey;
        const recordedWrite: CacheWriteUpdater = (existing) => {
          if (isReadInFlight(key)) {
            inFlight.writes.push({
              operation: cacheOperation,
              responseData: appliedData,
              write,
            });
          }
          return write(existing);
        };
        if (declaration.onEvent) {
          queryClient.setQueryData([cacheKey], recordedWrite);
        } else {
          // Pure cache events (stream deltas, token counts): one cache write
          // per frame instead of one synchronous re-render per WS frame.
          enqueueCacheWrite(cacheKey, recordedWrite);
        }
      }

      if (declaration.onEvent && currentUser) {
        void declaration.onEvent({
          responseData,
          // The envelope carries the emitter's own requestData/urlPathParams, so
          // onEvent gets the EVENT's context, not the subscriber's.
          requestData: envelope.requestData ?? requestDataRef.current,
          urlPathParams: envelope.urlPathParams ?? resolvedParams,
          payload: envelope.payload,
          logger,
          user: currentUser,
          locale: localeRef.current,
        });
      }
    }

    const unsubscribers: Array<() => void> = [];
    // The cached data already holds every event up to these seqs (an earlier
    // subscription of this key closed): resume there instead of from "now".
    const resumeFrom = takeResumeCursors(cacheKey);

    // Every emit delivers a single `__event__` envelope (see createEndpointEmitter).
    // We listen on BOTH channels because the delivery channel is decided per
    // resource at emit time by the route's resolveChannel:
    //   - resource-scope events ride the shared PATH channel,
    //   - user-scope events ride the user-scoped channel of the SAME endpoint
    //     instance (`user/{uid}/{pathChannel}`).
    // Both channels are unique to this endpoint + params, so everything that
    // arrives is ours — no envelope filtering.
    //
    // A static `channel: { scope: "user" }` endpoint never delivers on the path
    // channel (the emitter always picks the owner's user channel), so skip it:
    // for a guest on a customer-only list (skills favorites) the path channel
    // fails the role check and every page view logged a denied subscribe.
    const pathChannelLive = endpoint.channel?.scope !== "user";
    if (pathChannelLive) {
      unsubscribers.push(
        subscribeToChannel(
          pathChannel,
          "__event__",
          handleEvent,
          locale,
          logger,
          descriptor,
          false,
          resumeFrom.get(pathChannel),
          canReadServerSnapshot,
        ),
      );
    }

    if (userChannel) {
      unsubscribers.push(
        subscribeToChannel(
          userChannel,
          "__event__",
          handleEvent,
          locale,
          logger,
          undefined,
          isGuest,
          resumeFrom.get(userChannel),
          canReadServerSnapshot,
        ),
      );
    }

    // Replay gap too old (events missed for good): refetch this cache key.
    // Only the applier owner does it, and both channels' resyncs of one
    // reconnect coalesce into a single invalidation.
    let resyncQueued = false;
    let queuedFreshRead = false;
    let stopWatchingResync: (() => void) | undefined;
    const resync = (request?: ChannelResyncRequest): void => {
      if (
        cacheKey === undefined ||
        !isEventApplierOwner(cacheKey, applierToken) ||
        !canReadServerSnapshot()
      ) {
        return;
      }
      queuedFreshRead ||= request?.freshReadRequired === true;
      if (resyncQueued) {
        return;
      }
      resyncQueued = true;
      queueMicrotask(() => {
        resyncQueued = false;
        const freshReadRequired = queuedFreshRead;
        queuedFreshRead = false;
        if (
          !isEventApplierOwner(cacheKey, applierToken) ||
          !canReadServerSnapshot()
        ) {
          return;
        }
        flushCacheWrites(cacheKey);
        const cache = queryClient.getQueryCache();
        const query = cache.find<CachedEndpointResponse>({
          queryKey: [cacheKey],
          exact: true,
        });
        if (!query) {
          return;
        }
        // Invalidation can settle with a paused, failed or skipped refetch.
        // Watch for actual query data before replaying a terminal side effect.
        stopWatchingResync?.();
        stopWatchingResync = cache.subscribe((event) => {
          if (event.query !== query || event.type !== "updated") {
            return;
          }
          if (event.action.type === "success" && !event.action.manual) {
            stopWatchingResync?.();
            stopWatchingResync = undefined;
            const fresh = query.state.data;
            if (fresh) {
              queueMicrotask(() => replayMissedSideEffects(cacheKey, fresh));
            }
          } else if (
            event.action.type === "error" &&
            !isCancelledError(event.action.error)
          ) {
            stopWatchingResync?.();
            stopWatchingResync = undefined;
            logger.error("WebSocket replay gap refetch failed", {
              endpoint: endpoint?.path.join("/"),
              method: endpoint?.method,
            });
          }
        });
        // The cache missed events: answering this refetch from it (what
        // staleTime: Infinity queries do) would keep the stale state.
        // Do not cancel an already in-flight fetch on resync: on tab resume,
        // refetchOnWindowFocus starts a fresh fetch milliseconds before WS
        // resume-reconcile fires, and cancelling without an AbortSignal leaves
        // an orphaned overlapping HTTP request while launching a duplicate one.
        if (query.state.fetchStatus !== "fetching") {
          requireServerRefetch(cacheKey);
        } else if (freshReadRequired) {
          // That read started before this gap ended (a fresh subscription
          // just acked): its snapshot lacks what went to the dead socket.
          inFlight.readAgain = true;
        }
        void queryClient.invalidateQueries(
          {
            queryKey: [cacheKey],
            exact: true,
          },
          { cancelRefetch: false },
        );
      });
    };
    // The refetch restores the cache, not what the missed events' onEvent
    // did outside it (a finished stream's spinners and pending flags).
    function replayMissedSideEffects(
      key: string,
      fresh: CachedEndpointResponse,
    ): void {
      const currentUser = userRef.current;
      if (
        !fresh?.success ||
        !currentUser ||
        !isEventApplierOwner(key, applierToken)
      ) {
        return;
      }
      const parsedFreshData = widgetDataPassSchema.safeParse(fresh.data);
      const freshData: WidgetData = parsedFreshData.success
        ? parsedFreshData.data
        : undefined;
      for (const eventName of Object.keys(endpointEvents)) {
        const declaration = endpointEvents[eventName];
        if (declaration?.onEvent && declaration.replayOnResync?.(freshData)) {
          void declaration.onEvent({
            responseData: freshData,
            requestData: requestDataRef.current,
            urlPathParams: resolvedParams,
            payload: undefined,
            logger,
            user: currentUser,
            locale: localeRef.current,
          });
        }
      }
    }
    // A read of this key landed: its snapshot replaced the cache, including
    // what events wrote while it was in flight. Apply those again on top.
    // The cache notifies synchronously in the same dispatch, before any
    // queued write or later event can touch the new data.
    const stopWatchingReads =
      cacheKey === undefined
        ? undefined
        : queryClient.getQueryCache().subscribe((event) => {
            if (
              event.type !== "updated" ||
              event.query.queryKey.length !== 1 ||
              event.query.queryKey[0] !== cacheKey
            ) {
              return;
            }
            const { action } = event;
            if (
              action.type === "error" ||
              (action.type === "setState" &&
                event.query.state.fetchStatus === "idle")
            ) {
              // Failed, or abandoned with its view (TanStack reverts to the
              // last cache write): the cache kept what the events wrote.
              inFlight.writes = [];
              inFlight.readAgain = false;
              return;
            }
            if (action.type !== "success" || action.manual) {
              return;
            }
            const writes = inFlight.writes;
            inFlight.writes = [];
            const readAgain = inFlight.readAgain;
            inFlight.readAgain = false;
            if (!isEventApplierOwner(cacheKey, applierToken)) {
              return;
            }
            const snapshot = queryClient.getQueryData<CachedEndpointResponse>([
              cacheKey,
            ]);
            if (writes.length > 0 && snapshot?.success) {
              queryClient.setQueryData<CachedEndpointResponse>(
                [cacheKey],
                (current) =>
                  replayInFlightEventWrites(current, snapshot.data, writes),
              );
            }
            if (readAgain && canReadServerSnapshot()) {
              requireServerRefetch(cacheKey);
              void queryClient.invalidateQueries(
                { queryKey: [cacheKey], exact: true },
                { cancelRefetch: false },
              );
            }
          });
    if (pathChannelLive) {
      unsubscribers.push(
        onChannelResync(pathChannel, resync, canReadServerSnapshot),
      );
    }
    if (userChannel) {
      unsubscribers.push(
        onChannelResync(userChannel, resync, canReadServerSnapshot),
      );
    }

    return (): void => {
      stopWatchingResync?.();
      stopWatchingReads?.();
      if (cacheKey !== undefined) {
        // Never drop queued stream writes when the subscriber goes away.
        flushCacheWrites(cacheKey);
        const wasOwner = isEventApplierOwner(cacheKey, applierToken);
        unregisterEventApplier(cacheKey, applierToken);
        // Remember how far the cache got before the channels may close.
        if (wasOwner) {
          const cursors = new Map<string, number>();
          for (const channel of [
            pathChannelLive ? pathChannel : undefined,
            userChannel,
          ]) {
            const cursor = channel ? getChannelCursor(channel) : null;
            if (channel && cursor !== null) {
              cursors.set(channel, cursor);
            }
          }
          if (cursors.size > 0) {
            saveResumeCursors(cacheKey, cursors, canReadServerSnapshot());
          }
        }
      }
      for (const unsub of unsubscribers) {
        unsub();
      }
    };
  }, [
    enabled,
    endpoint,
    resolvedUrlPathParams,
    logger,
    cacheKey,
    userId,
    isGuest,
    locale,
  ]);
}
