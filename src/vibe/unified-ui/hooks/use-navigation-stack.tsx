"use client";

import {
  type Context,
  createContext,
  type ReactNode,
  useContext,
  useState,
} from "react";
import { createStore, type StoreApi, useStore } from "zustand";

import type { NavigationStackEntry } from "../../core/definition/endpoint";
import type { CreateApiEndpointAny } from "../../core/definition/endpoint-base";
import { platform as envPlatform } from "../../core/env-client";
import type { WidgetData } from "../../core/utils/json";
import {
  NavigationUrlSync,
  type NavigationUrlSyncOptions,
} from "./navigation-url-sync";
import { preloadEndpointWidget } from "./preload-endpoint-widget";

export { preloadEndpointWidget } from "./preload-endpoint-widget";

/**
 * Navigation options
 */
interface NavigationOptionsBase<TEndpoint extends CreateApiEndpointAny> {
  data?: Partial<TEndpoint["types"]["RequestOutput"]>;
  prefillFromGet?: boolean;
  renderInModal?: boolean;
  popNavigationOnSuccess?: number;
  onSuccessCallback?: () => void;
  /**
   * Picker callback — when set, the pushed widget is in "picker mode".
   * Pass a typed callback; it will be carried as WidgetData in the stack entry.
   */
  pickerCallback?: (value: WidgetData) => void;
  /**
   * For CLI picker mode: the field name in each list item to use as the display label.
   * e.g. "name" or "title". Falls back to heuristic if not set.
   */
  pickerLabelField?: string;
  replaceOnSuccess?: {
    endpoint: CreateApiEndpointAny;
    getUrlPathParams?: (
      responseData: TEndpoint["types"]["ResponseOutput"],
    ) => Record<string, string> | undefined;
    prefillFromGet?: boolean;
    getEndpoint?: CreateApiEndpointAny;
  };
  modalPosition?: { x: number; y: number };
}

export type NavigationOptions<TEndpoint extends CreateApiEndpointAny> =
  NavigationOptionsBase<TEndpoint> &
    (
      | {
          getEndpoint?: undefined;
          urlPathParams?: Partial<TEndpoint["types"]["UrlVariablesOutput"]>;
        }
      | {
          getEndpoint: CreateApiEndpointAny;
          urlPathParams?:
            | Partial<TEndpoint["types"]["UrlVariablesOutput"]>
            | Record<string, string>;
        }
    );

/**
 * Navigation stack store interface
 */
export interface NavigationStackStore {
  /**
   * Current navigation stack
   */
  stack: NavigationStackEntry[];

  /**
   * True while a push/replace is preloading the widget for the next entry.
   * The base layer stays visible during this time.
   */
  isPushPending: boolean;

  /**
   * Navigate to a new endpoint with type-safe parameters.
   * Preloads the endpoint's lazy widget before pushing so the old view
   * stays visible until the new one is fully ready.
   */
  push: <TEndpoint extends CreateApiEndpointAny>(
    endpoint: TEndpoint,
    options?: NavigationOptions<TEndpoint>,
  ) => void;

  /**
   * Replace the top of the stack with a new endpoint
   * Useful for redirecting after successful creation (e.g., POST -> GET)
   */
  replace: <TEndpoint extends CreateApiEndpointAny>(
    endpoint: TEndpoint,
    options?: NavigationOptions<TEndpoint>,
  ) => void;

  /**
   * Go back to previous endpoint in navigation stack
   */
  pop: (count?: number) => void;
}

/**
 * Browser history bridge for a navigation stack (web only, set by
 * NavigationUrlSync). Without it the stack is purely in-memory (CLI, MCP,
 * native, embedded stacks).
 */
export interface NavigationHistorySync {
  /** Open the endpoint's real page instead of stacking it. True = handled. */
  openPage: (entry: NavigationStackEntry) => boolean;
  /** A new entry was pushed: add a browser history entry. */
  pushed: (stack: NavigationStackEntry[]) => void;
  /** The top entry was replaced: rewrite the current history entry. */
  replaced: (stack: NavigationStackEntry[]) => void;
  /** `count` entries were popped: go back in browser history. */
  popped: (count: number, stack: NavigationStackEntry[]) => void;
}

/** Mutable holder so the sync can attach after the store is created. */
export interface NavigationHistorySyncRef {
  current: NavigationHistorySync | null;
}

/**
 * Create a new navigation stack store instance
 * Each context provider will have its own isolated store
 */

function createNavigationStackStore(
  syncRef: NavigationHistorySyncRef,
): StoreApi<NavigationStackStore> {
  return createStore<NavigationStackStore>((set, get) => ({
    stack: [],
    isPushPending: false,

    push: <TEndpoint extends CreateApiEndpointAny>(
      endpoint: TEndpoint,
      options: NavigationOptions<TEndpoint> = {},
    ): void => {
      const {
        urlPathParams,
        data,
        prefillFromGet = false,
        getEndpoint,
        renderInModal = false,
        popNavigationOnSuccess,
        onSuccessCallback,
        pickerCallback,
        pickerLabelField,
        replaceOnSuccess,
        modalPosition,
      } = options;

      const entry: NavigationStackEntry<TEndpoint> = {
        endpoint,
        params: { urlPathParams, data },
        timestamp: Date.now(),
        prefillFromGet,
        getEndpoint,
        renderInModal,
        popNavigationOnSuccess,
        onSuccessCallback,
        pickerCallback,
        pickerLabelField,
        replaceOnSuccess,
        modalPosition,
      };

      if (syncRef.current?.openPage(entry as NavigationStackEntry)) {
        return;
      }

      // Preload the widget before showing the new view so the old view stays
      // visible until the new one is fully ready (no flash / blank frame).
      set({ isPushPending: true });
      void preloadEndpointWidget(endpoint).then(() => {
        const stack = [...get().stack, entry as NavigationStackEntry];
        set({ stack, isPushPending: false });
        syncRef.current?.pushed(stack);
        return undefined;
      });
    },

    replace: <TEndpoint extends CreateApiEndpointAny>(
      endpoint: TEndpoint,
      options: NavigationOptions<TEndpoint> = {},
    ): void => {
      const {
        urlPathParams,
        data,
        prefillFromGet = false,
        getEndpoint,
        renderInModal = false,
        popNavigationOnSuccess,
        onSuccessCallback,
        pickerCallback,
        pickerLabelField,
        replaceOnSuccess,
        modalPosition,
      } = options;

      const entry: NavigationStackEntry<TEndpoint> = {
        endpoint,
        params: { urlPathParams, data },
        timestamp: Date.now(),
        prefillFromGet,
        getEndpoint,
        renderInModal,
        popNavigationOnSuccess,
        onSuccessCallback,
        pickerCallback,
        pickerLabelField,
        replaceOnSuccess,
        modalPosition,
      };

      set({ isPushPending: true });
      void preloadEndpointWidget(endpoint).then(() => {
        const current = get().stack;
        const stack = [...current.slice(0, -1), entry as NavigationStackEntry];
        set({ stack, isPushPending: false });
        if (current.length === 0) {
          syncRef.current?.pushed(stack);
        } else {
          syncRef.current?.replaced(stack);
        }
        return undefined;
      });
    },

    pop: (count = 1): void => {
      const current = get().stack;
      if (current.length === 0) {
        // eslint-disable-next-line no-console
        console.warn("Navigation: Cannot pop - stack is empty");
        return;
      }
      const popped = Math.min(count, current.length);
      const stack = current.slice(0, current.length - popped);
      set({ stack });
      syncRef.current?.popped(popped, stack);
    },
  }));
}

/**
 * Type for the Zustand store instance
 */
type NavigationStackStoreInstance = ReturnType<
  typeof createNavigationStackStore
>;

declare global {
  var __vibeNavigationStackContext:
    | Context<NavigationStackStoreInstance | null>
    | undefined;
}

// A hot-reloaded consumer must keep the context used by the mounted provider.
// Each provider still owns its own navigation store.
const NavigationStackContext = (globalThis.__vibeNavigationStackContext ??=
  createContext<NavigationStackStoreInstance | null>(null));

/**
 * Provider component that creates and provides a navigation stack store
 */
export function NavigationStackProvider({
  children,
  urlSync,
}: {
  children: ReactNode;
  /**
   * Sync this stack with the page URL + browser history (web pages only).
   * Ignored when nested inside another navigation stack.
   */
  urlSync?: NavigationUrlSyncOptions;
}): React.JSX.Element {
  const parent = useContext(NavigationStackContext);
  const [syncRef] = useState<NavigationHistorySyncRef>(() => ({
    current: null,
  }));
  const [store] = useState(() => createNavigationStackStore(syncRef));
  const syncEnabled = !!urlSync && !parent && !envPlatform.isReactNative;

  return (
    <NavigationStackContext.Provider value={store}>
      {syncEnabled && urlSync && (
        <NavigationUrlSync store={store} syncRef={syncRef} {...urlSync} />
      )}
      {children}
    </NavigationStackContext.Provider>
  );
}

/**
 * Hook for managing cross-definition navigation stack
 *
 * This hook provides type-safe navigation between endpoint definitions
 * with automatic parameter extraction and optional GET prefill.
 *
 * Features:
 * - Type-safe parameter passing between definitions
 * - Navigation history with back button support
 * - Optional prefill from GET endpoints before showing forms
 * - Stack-based navigation model
 * - Context-scoped state (each provider has its own isolated stack)
 * - Selective subscriptions via Zustand (only re-render when needed)
 *
 * @example
 * ```tsx
 * // Wrap your component tree with the provider
 * <NavigationStackProvider>
 *   <YourComponent />
 * </NavigationStackProvider>
 *
 * // Inside YourComponent
 * const navigation = useNavigationStack();
 *
 * // Navigate to detail view
 * navigation.push(
 *   favoriteDetailEndpoint,
 *   { id: favorite.id },
 *   false // no prefill
 * );
 *
 * // Navigate to edit view with prefill
 * navigation.push(
 *   favoriteEditEndpoint,
 *   { id: favorite.id },
 *   true // prefill from GET
 * );
 *
 * // Go back
 * navigation.pop();
 * ```
 */
export function useNavigationStack(): {
  push: <TEndpoint extends CreateApiEndpointAny>(
    endpoint: TEndpoint,
    options?: NavigationOptions<TEndpoint>,
    nativePush?: <TNativeEndpoint extends CreateApiEndpointAny>(
      endpoint: TNativeEndpoint,
      options?: NavigationOptions<TNativeEndpoint>,
    ) => void,
  ) => void;
  replace: <TEndpoint extends CreateApiEndpointAny>(
    endpoint: TEndpoint,
    options?: NavigationOptions<TEndpoint>,
  ) => void;
  pop: (count?: number) => void;
  stack: NavigationStackEntry[];
  canGoBack: boolean;
  current: NavigationStackEntry | null;
  isPushPending: boolean;
} {
  const store = useContext(NavigationStackContext);

  if (!store) {
    // eslint-disable-next-line no-restricted-syntax
    throw new Error(
      "useNavigationStack must be used within a NavigationStackProvider",
    );
  }

  // Use Zustand's useStore hook for selective subscriptions
  const stack = useStore(store, (state) => state.stack);
  const push = useStore(store, (state) => state.push);
  const replace = useStore(store, (state) => state.replace);
  const pop = useStore(store, (state) => state.pop);
  const isPushPending = useStore(store, (state) => state.isPushPending);

  const canGoBack = stack.length > 0;
  const current = stack.length > 0 ? stack[stack.length - 1] : null;

  return {
    push,
    replace,
    pop,
    stack,
    canGoBack,
    current,
    isPushPending,
  };
}

export type UseNavigationStackReturn = ReturnType<typeof useNavigationStack>;
