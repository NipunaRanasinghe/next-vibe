"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { z } from "zod";
import { create } from "zustand";

import type { CreateApiEndpointAny } from "../../core/definition/endpoint-base";
import type { Methods } from "../../core/definition/enums";
import type { WidgetData } from "../../core/utils/json";
import type { DeepPartial } from "../../core/utils/type-utils";
import type { JwtPayloadType } from "../../identity/auth/types";
import type { EndpointLogger } from "../../logger/types";
import type {
  EndpointReturn,
  FormAlertState,
  OptionsOptional,
  UseEndpointOptions,
} from "./endpoint-types";
import { buildKey, type CacheKeyRequestData } from "./query-key-builder";
import { useEndpoint as useEndpointOriginal } from "./use-endpoint-implementation";

type AnyEndpointMap = Partial<Record<Methods, CreateApiEndpointAny>>;

// ---------------------------------------------------------------------------
// Module-level value registry
// Owner writes here; subscribers read via useSyncExternalStore
// ---------------------------------------------------------------------------

interface ValueEntry {
  value: EndpointReturn<AnyEndpointMap>;
  listeners: Set<() => void>;
}

const valueRegistry = new Map<string, ValueEntry>();

// Stable empty fallback - prevents useSyncExternalStore tearing loop when entry not yet set
const EMPTY_ENDPOINT_RETURN: EndpointReturn<AnyEndpointMap> = {
  alert: null,
  read: undefined,
  create: undefined,
  update: undefined,
  delete: undefined,
  isLoading: false,
  error: null,
};

// Stable no-op subscribe for owners (they never re-render from the registry)
function noopSubscribe(): () => void {
  return (): void => undefined;
}

/** Which instance key this hook instance evaluated ownership for */
interface EndpointOwnership {
  key: string;
  isOwner: boolean;
}

/**
 * Ownership records whose registration was already released. Lets the
 * render-phase release (key change) and the effect cleanup (unmount) share one
 * idempotent path, so a registration is never unregistered twice.
 */
const releasedOwnerships = new WeakSet<EndpointOwnership>();

/**
 * Owner registrations that already published their first value during render.
 * After that first value, an owner publishes only from its layout effect and
 * only when something subscribers render changed (see useEndpointManaged).
 */
const publishedOwnerships = new WeakSet<EndpointOwnership>();

function releaseOwnership(ownership: EndpointOwnership): void {
  if (releasedOwnerships.has(ownership)) {
    return;
  }
  releasedOwnerships.add(ownership);
  endpointInstanceStore.getState().unregister(ownership.key, ownership.isOwner);
}

function getEntry(key: string): ValueEntry | undefined {
  return valueRegistry.get(key);
}

function setEntryValue(
  key: string,
  value: EndpointReturn<AnyEndpointMap>,
  notify: boolean,
): void {
  let entry = valueRegistry.get(key);
  if (!entry) {
    entry = { value, listeners: new Set() };
    valueRegistry.set(key, entry);
  } else {
    entry.value = value;
  }
  if (notify) {
    entry.listeners.forEach((l) => l());
  }
}

function subscribeToKey(key: string, listener: () => void): () => void {
  let entry = valueRegistry.get(key);
  if (!entry) {
    // Create placeholder so subscriber can attach before owner renders
    entry = {
      value: { ...EMPTY_ENDPOINT_RETURN },
      listeners: new Set(),
    };
    valueRegistry.set(key, entry);
  }
  entry.listeners.add(listener);
  return (): void => {
    entry?.listeners.delete(listener);
    // If no listeners remain and no owner has registered this key, clean it up
    if (
      entry?.listeners.size === 0 &&
      !endpointInstanceStore.getState().instances.has(key)
    ) {
      valueRegistry.delete(key);
    }
  };
}

// ---------------------------------------------------------------------------
// Ref-count store - ownership + cleanup tracking only
// ---------------------------------------------------------------------------

interface RefCountEntry {
  refCount: number;
  ownerCount: number;
  lastAccessed: number;
  cleanupTimer?: ReturnType<typeof setTimeout>;
}

interface RefCountStore {
  instances: Map<string, RefCountEntry>;
  /** Register a subscriber. Returns true if this should be the owner (first ever, or no current owner) */
  register: (key: string, asOwner: boolean) => void;
  unregister: (key: string, wasOwner: boolean) => void;
  hasOwner: (key: string) => boolean;
  removeInstance: (key: string) => void;
  clearAll: () => void;
}

const CLEANUP_DELAY = 5 * 60 * 1000;

const endpointInstanceStore = create<RefCountStore>((set, get) => ({
  instances: new Map(),

  register: (key: string, asOwner: boolean): void => {
    set((state) => {
      const next = new Map(state.instances);
      const inst = next.get(key);
      if (inst) {
        if (inst.cleanupTimer) {
          clearTimeout(inst.cleanupTimer);
        }
        next.set(key, {
          refCount: inst.refCount + 1,
          ownerCount: asOwner ? inst.ownerCount + 1 : inst.ownerCount,
          lastAccessed: Date.now(),
        });
      } else {
        next.set(key, {
          refCount: 1,
          ownerCount: asOwner ? 1 : 0,
          lastAccessed: Date.now(),
        });
      }
      return { instances: next };
    });
  },

  unregister: (key: string, wasOwner: boolean): void => {
    set((state) => {
      const next = new Map(state.instances);
      const inst = next.get(key);
      if (!inst) {
        return state;
      }
      const newCount = Math.max(0, inst.refCount - 1);
      const newOwnerCount = wasOwner
        ? Math.max(0, inst.ownerCount - 1)
        : inst.ownerCount;
      if (newCount === 0) {
        const timer = setTimeout(() => {
          get().removeInstance(key);
        }, CLEANUP_DELAY);
        next.set(key, {
          refCount: 0,
          ownerCount: 0,
          lastAccessed: Date.now(),
          cleanupTimer: timer,
        });
      } else {
        next.set(key, {
          refCount: newCount,
          ownerCount: newOwnerCount,
          lastAccessed: Date.now(),
        });
      }
      return { instances: next };
    });
  },

  hasOwner: (key: string): boolean => {
    return (get().instances.get(key)?.ownerCount ?? 0) > 0;
  },

  removeInstance: (key: string): void => {
    set((state) => {
      const next = new Map(state.instances);
      const inst = next.get(key);
      if (inst?.cleanupTimer) {
        clearTimeout(inst.cleanupTimer);
      }
      next.delete(key);
      valueRegistry.delete(key);
      return { instances: next };
    });
  },

  clearAll: (): void => {
    const { instances } = get();
    for (const inst of instances.values()) {
      if (inst.cleanupTimer) {
        clearTimeout(inst.cleanupTimer);
      }
    }
    valueRegistry.clear();
    set({ instances: new Map() });
  },
}));

// ---------------------------------------------------------------------------
// Key generation
// ---------------------------------------------------------------------------

const cacheKeyRequestRecordSchema = z.custom<Record<string, WidgetData>>(
  (value) =>
    typeof value === "object" && value !== null && !Array.isArray(value),
);

function generateInstanceKey<TGetEndpoint extends CreateApiEndpointAny>(
  endpoints: Partial<Record<Methods, CreateApiEndpointAny>>,
  urlPathParams: WidgetData,
  logger: EndpointLogger,
  requestData?:
    | CacheKeyRequestData<TGetEndpoint>
    | DeepPartial<TGetEndpoint["types"]["RequestOutput"]>,
): string {
  const firstEndpoint = Object.values(endpoints)[0];
  if (!firstEndpoint) {
    return "endpoint-empty";
  }
  const parsedRequestData = cacheKeyRequestRecordSchema.safeParse(requestData);
  return buildKey(
    "endpoint",
    firstEndpoint,
    urlPathParams,
    logger,
    parsedRequestData.success ? parsedRequestData.data : undefined,
  );
}

// ---------------------------------------------------------------------------
// Owner publish criteria
// ---------------------------------------------------------------------------

/** Concrete map so EndpointReturn resolves every operation (not "never"). */
interface ConcreteMap {
  GET: CreateApiEndpointAny;
  POST: CreateApiEndpointAny;
  PATCH: CreateApiEndpointAny;
  DELETE: CreateApiEndpointAny;
}
type ConcreteReturn = EndpointReturn<ConcreteMap>;

const anyEndpointReturnSchema = z.custom<EndpointReturn<AnyEndpointMap>>(
  (value) => typeof value === "object" && value !== null,
);
const concreteReturnSchema = z.custom<ConcreteReturn>(
  (value) => typeof value === "object" && value !== null,
);
const widgetDataRefSchema = z.custom<WidgetData>(() => true);

/** What subscribers render from the owner's result; a change republishes. */
interface PublishedState {
  readResponse: ConcreteReturn["read"]["response"] | undefined;
  readData: WidgetData;
  readIsLoading: boolean | undefined;
  readIsFetching: boolean | undefined;
  error: ConcreteReturn["error"] | undefined;
  alertVariant: FormAlertState["variant"] | undefined;
  createResponse: ConcreteReturn["create"]["response"] | undefined;
  createIsSubmitting: boolean | undefined;
  createIsSuccess: boolean | undefined;
  createIsDirty: boolean | undefined;
  updateResponse: ConcreteReturn["update"]["response"] | undefined;
  updateIsSubmitting: boolean | undefined;
  updateIsSuccess: boolean | undefined;
  updateIsDirty: boolean | undefined;
  deleteResponse: ConcreteReturn["delete"]["response"] | undefined;
  deleteIsSubmitting: boolean | undefined;
}

function toPublishedState(result: ConcreteReturn): PublishedState {
  const parsedReadData = widgetDataRefSchema.safeParse(result.read?.data);
  return {
    readResponse: result.read?.response,
    readData: parsedReadData.success ? parsedReadData.data : undefined,
    readIsLoading: result.read?.isLoading,
    readIsFetching: result.read?.isFetching,
    error: result.error,
    alertVariant: result.alert?.variant,
    createResponse: result.create?.response,
    createIsSubmitting: result.create?.isSubmitting,
    createIsSuccess: result.create?.isSuccess,
    createIsDirty: result.create?.isDirty,
    updateResponse: result.update?.response,
    updateIsSubmitting: result.update?.isSubmitting,
    updateIsSuccess: result.update?.isSuccess,
    updateIsDirty: result.update?.isDirty,
    deleteResponse: result.delete?.response,
    deleteIsSubmitting: result.delete?.isSubmitting,
  };
}

const PUBLISHED_FIELDS: readonly (keyof PublishedState)[] = [
  "readResponse",
  "readData",
  "readIsLoading",
  "readIsFetching",
  "error",
  "alertVariant",
  "createResponse",
  "createIsSubmitting",
  "createIsSuccess",
  "createIsDirty",
  "updateResponse",
  "updateIsSubmitting",
  "updateIsSuccess",
  "updateIsDirty",
  "deleteResponse",
  "deleteIsSubmitting",
];

/** Reference/primitive equality per field; never deep or whole-object. */
function samePublishedState(a: PublishedState, b: PublishedState): boolean {
  return PUBLISHED_FIELDS.every((field) => a[field] === b[field]);
}

// ---------------------------------------------------------------------------
// Main hook
// ---------------------------------------------------------------------------

export function useEndpointManaged<
  T extends Partial<Record<Methods, CreateApiEndpointAny>>,
>(
  endpoints: T,
  options: OptionsOptional<T> extends true
    ? UseEndpointOptions<T> | undefined
    : UseEndpointOptions<T>,
  logger: EndpointLogger,
  user: JwtPayloadType,
): EndpointReturn<T> {
  type TGetEndpoint = T extends { GET: infer E extends CreateApiEndpointAny }
    ? E
    : CreateApiEndpointAny;

  const urlPathParams =
    options?.read?.urlPathParams ??
    options?.create?.urlPathParams ??
    options?.update?.urlPathParams ??
    options?.delete?.urlPathParams;

  const readInitialState = options?.read?.initialState;

  const instanceKey = useMemo(
    () =>
      generateInstanceKey<TGetEndpoint>(
        endpoints,
        urlPathParams,
        logger,
        readInitialState,
      ),
    [endpoints, urlPathParams, logger, readInitialState],
  );

  // Ownership is decided synchronously on the first render for a key (first
  // instance without a registered owner becomes the owner) and held in state.
  // On key change (e.g. navigating user1 → user2) it is re-evaluated during
  // render via the "adjust state when a prop changes" pattern, and the old key
  // is unregistered synchronously so ownership of it frees up immediately.
  const [ownership, setOwnership] = useState<EndpointOwnership>(() => ({
    key: instanceKey,
    isOwner: !endpointInstanceStore.getState().hasOwner(instanceKey),
  }));
  let currentOwnership = ownership;
  if (ownership.key !== instanceKey) {
    releaseOwnership(ownership);
    currentOwnership = {
      key: instanceKey,
      isOwner: !endpointInstanceStore.getState().hasOwner(instanceKey),
    };
    setOwnership(currentOwnership);
  }
  const isOwner = currentOwnership.isOwner;

  // Always call useEndpointOriginal unconditionally - same hook order every render.
  // Owner's result gets published; subscriber's result is discarded.
  const ownResult = useEndpointOriginal(endpoints, options, logger, user);
  const parsedOwnAny = anyEndpointReturnSchema.safeParse(ownResult);
  const ownAsAny: EndpointReturn<AnyEndpointMap> = parsedOwnAny.success
    ? parsedOwnAny.data
    : EMPTY_ENDPOINT_RETURN;

  // Owner: publish its FIRST value during render (no setState, no notify), so
  // subscribers rendered after it in the same pass see it right away.
  // Every later owner render must NOT change what subscribers read: the
  // owner's result is a new object on every render (React Query result
  // objects, watched form values), and a subscriber that is an ancestor of
  // the owner (ownership moved to a descendant after the first owner
  // unmounted) would then see a changed snapshot after each commit, be
  // force-re-rendered by React, re-render the owner, and get yet another new
  // snapshot: an infinite synchronous loop (prod React #185, 2026-11-30).
  if (isOwner && !publishedOwnerships.has(currentOwnership)) {
    publishedOwnerships.add(currentOwnership);
    setEntryValue(instanceKey, ownAsAny, false);
  }

  // Owner: publish + notify after commit, only when something subscribers
  // render changed. read.data / error are compared by reference (React Query
  // keeps them stable via structural sharing); everything else is a
  // primitive. Never compare whole objects (create.values etc. are new on
  // every render and would publish + notify forever).
  const parsedOwnConcrete = concreteReturnSchema.safeParse(ownResult);
  const published = toPublishedState(
    parsedOwnConcrete.success
      ? parsedOwnConcrete.data
      : concreteReturnSchema.parse(EMPTY_ENDPOINT_RETURN),
  );
  const lastNotifiedRef = useRef<PublishedState | null>(null);
  useLayoutEffect(() => {
    if (!isOwner) {
      return;
    }
    const prev = lastNotifiedRef.current;
    if (prev !== null && samePublishedState(prev, published)) {
      return;
    }
    lastNotifiedRef.current = published;
    setEntryValue(instanceKey, ownAsAny, true);
  });

  // Lifecycle: register on mount/key-change, unregister on unmount.
  // Key-change unregistration already happened synchronously during render
  // (releaseOwnership above); releaseOwnership is idempotent per registration.
  useEffect((): (() => void) => {
    releasedOwnerships.delete(currentOwnership);
    endpointInstanceStore
      .getState()
      .register(currentOwnership.key, currentOwnership.isOwner);
    return (): void => {
      releaseOwnership(currentOwnership);
    };
  }, [currentOwnership]);

  // Subscribers: read from registry reactively.
  // Owner uses a no-op subscribe so useSyncExternalStore never re-renders it
  // (the owner already re-renders when its own hooks change; subscribing to its
  // own notifications would create an infinite loop).
  // subscribe/getSnapshot are memoized per key so React does not tear down and
  // re-attach the store subscription on every subscriber render.
  const subscribeSubscriber = useCallback(
    (listener: () => void): (() => void) =>
      subscribeToKey(instanceKey, listener),
    [instanceKey],
  );
  const getSnapshot = useCallback(
    (): EndpointReturn<AnyEndpointMap> =>
      getEntry(instanceKey)?.value ?? EMPTY_ENDPOINT_RETURN,
    [instanceKey],
  );
  const sharedValue = useSyncExternalStore(
    isOwner ? noopSubscribe : subscribeSubscriber,
    getSnapshot,
    getSnapshot,
  );

  // Owner returns own result directly (no round-trip lag).
  // Subscriber returns shared value from registry.
  if (isOwner) {
    return ownResult;
  }
  const returnSchema = z.custom<EndpointReturn<T>>(
    (value) => typeof value === "object" && value !== null,
  );
  const parsedShared = returnSchema.safeParse(sharedValue);
  return parsedShared.success ? parsedShared.data : ownResult;
}

// ---------------------------------------------------------------------------
// Debug utilities
// ---------------------------------------------------------------------------

export function clearEndpointInstances(): void {
  endpointInstanceStore.getState().clearAll();
}

export function getEndpointInstanceCount(): number {
  return endpointInstanceStore.getState().instances.size;
}

export function getEndpointInstanceDetails(): Array<{
  key: string;
  refCount: number;
  lastAccessed: Date;
}> {
  const { instances } = endpointInstanceStore.getState();
  return [...instances.entries()].map(([key, inst]) => ({
    key,
    refCount: inst.refCount,
    lastAccessed: new Date(inst.lastAccessed),
  }));
}
