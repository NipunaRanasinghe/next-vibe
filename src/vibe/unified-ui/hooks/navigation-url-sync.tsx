"use client";

/**
 * NavigationUrlSync - binds a web widget navigation stack to the page URL and
 * browser history.
 *
 * - push    -> history.pushState (URL `?view=<alias>&<params>` when the entry
 *              is URL-safe, else the URL of the nearest URL-safe level below)
 * - pop     -> history.go(-n), so the in-widget back button and the browser
 *              Back button walk the same entries (never duplicates)
 * - replace -> history.replaceState
 * - Back/Forward (popstate) restore the stack: exact entries from memory, or
 *   rebuilt from the URL after a reload.
 * - Load with `?view=` (deep link / refresh) opens that view.
 * - Plain pushes to an endpoint that has its own page navigate to that page.
 *
 * Each history entry carries `{ owner, id, backable, keys }` (JSON) under
 * HISTORY_NAV_STATE_KEY. `backable` counts how many entries below belong to
 * this stack, so popping a deep-linked view never leaves the page.
 */

import { useRouter, useSilentHistory } from "next-vibe/ui/hooks/use-navigation";
import {
  addWindowListener,
  getScrollY,
  scrollToPosition,
  scrollToTop,
} from "next-vibe/ui/lib/dom";
import {
  getCurrentPathname,
  getCurrentSearch,
  getHistoryNavState,
  historyGo,
} from "next-vibe/ui/lib/location";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { z } from "zod";
import type { StoreApi } from "zustand";

import type { NavigationStackEntry } from "../../core/definition/endpoint";
import { WidgetDataSchema } from "../../core/utils/json";
import {
  buildViewUrl,
  decodeNavigationParams,
  encodeNavigationParams,
  getEndpointPageHref,
  isPlainNavigation,
  isUrlNavigable,
  NAV_VIEW_PARAM,
} from "./navigation-url-state";
import { preloadEndpointWidget } from "./preload-endpoint-widget";
import { resolveEndpoint } from "./resolve-endpoint";
import type {
  NavigationHistorySyncRef,
  NavigationStackStore,
} from "./use-navigation-stack";

export interface NavigationUrlSyncOptions {
  /** Stable id of the page's root stack (usually the base endpoint alias). */
  owner: string;
  /** Locale prefix for real page links. */
  locale: string;
}

interface HistoryNavState {
  owner: string;
  id: string;
  backable: number;
  keys: string[];
}

const historyNavStateSchema = z.object({
  owner: z.string(),
  id: z.string(),
  backable: z.number(),
  keys: z
    .array(WidgetDataSchema)
    .transform((items) =>
      items.filter((key): key is string => typeof key === "string"),
    ),
});

function readNavState(): HistoryNavState | null {
  const raw = getHistoryNavState();
  if (!raw) {
    return null;
  }
  try {
    const parsed = historyNavStateSchema.safeParse(JSON.parse(raw));
    if (parsed.success) {
      return parsed.data;
    }
  } catch {
    // Foreign or corrupted state: treat as a base entry.
  }
  return null;
}

let entryCounter = 0;
function nextEntryId(): string {
  entryCounter += 1;
  return `${Date.now().toString(36)}-${entryCounter.toString(36)}`;
}

/** Topmost entry that can live in the URL, with its encoded params. */
function urlView(stack: readonly NavigationStackEntry[]): {
  endpoint: NavigationStackEntry["endpoint"];
  params: Record<string, string>;
} | null {
  for (let i = stack.length - 1; i >= 0; i--) {
    const entry = stack[i];
    if (!entry || !isUrlNavigable(entry)) {
      continue;
    }
    const params = encodeNavigationParams(entry.endpoint, entry.params);
    if (params) {
      return { endpoint: entry.endpoint, params };
    }
  }
  return null;
}

/** Deep links are claimed by the first root stack that sees them. */
let claimedDeepLink: string | null = null;

export function NavigationUrlSync({
  store,
  syncRef,
  owner,
  locale,
}: NavigationUrlSyncOptions & {
  store: StoreApi<NavigationStackStore>;
  syncRef: NavigationHistorySyncRef;
}): null {
  const silentHistory = useSilentHistory();
  const router = useRouter();
  // Exact stacks per history entry id (callbacks, modals, big data survive).
  const [memory] = useState(() => new Map<string, NavigationStackEntry[]>());
  // Scroll position per history entry ("base" = the page without a view),
  // restored after Back/Forward once the restored view has rendered.
  const [scrollMemory] = useState(() => new Map<string, number>());
  const restoreRevision = useRef(0);

  const latest = useRef({ silentHistory, router, owner, locale });
  useLayoutEffect(() => {
    latest.current = { silentHistory, router, owner, locale };
  });

  // ── Store -> history ──────────────────────────────────────────────────────
  useLayoutEffect(() => {
    let pendingPops = 0;
    let pendingStack: NavigationStackEntry[] = [];

    const write = (
      mode: "push" | "replace",
      stack: NavigationStackEntry[],
      backable: number,
      previousKeys: readonly string[],
    ): void => {
      const view = urlView(stack);
      const url = buildViewUrl(
        getCurrentPathname(),
        getCurrentSearch(),
        previousKeys,
        view,
      );
      const id = nextEntryId();
      memory.set(id, stack);
      const state: HistoryNavState = {
        owner: latest.current.owner,
        id,
        backable,
        keys: view ? Object.keys(view.params) : [],
      };
      const json = JSON.stringify(state);
      if (mode === "push") {
        latest.current.silentHistory.pushState(url, json);
      } else {
        latest.current.silentHistory.replaceState(url, json);
      }
    };

    const ownState = (): HistoryNavState | null => {
      const state = readNavState();
      return state && state.owner === latest.current.owner ? state : null;
    };

    syncRef.current = {
      openPage: (entry): boolean => {
        if (!isPlainNavigation(entry)) {
          return false;
        }
        const href = getEndpointPageHref(
          entry.endpoint,
          entry.params,
          latest.current.locale,
        );
        if (!href || href.split("?")[0] === getCurrentPathname()) {
          return false;
        }
        latest.current.router.push(href);
        return true;
      },
      pushed: (stack): void => {
        restoreRevision.current += 1;
        const current = ownState();
        scrollMemory.set(current?.id ?? "base", getScrollY());
        write("push", stack, (current?.backable ?? 0) + 1, current?.keys ?? []);
        if (!stack.at(-1)?.renderInModal) {
          scrollToTop("instant");
        }
      },
      replaced: (stack): void => {
        restoreRevision.current += 1;
        const current = ownState();
        write("replace", stack, current?.backable ?? 0, current?.keys ?? []);
      },
      popped: (count, stack): void => {
        restoreRevision.current += 1;
        pendingPops += count;
        pendingStack = stack;
        if (pendingPops !== count) {
          return; // already scheduled; several pops in one tick = one go()
        }
        queueMicrotask(() => {
          const pops = pendingPops;
          const target = pendingStack;
          pendingPops = 0;
          const current = ownState();
          const backable = current?.backable ?? 0;
          if (pops <= backable) {
            historyGo(-pops);
            return;
          }
          // Opened by deep link: nothing of ours below, rewrite in place.
          write("replace", target, 0, current?.keys ?? []);
        });
      },
    };
    return (): void => {
      syncRef.current = null;
    };
  }, [memory, scrollMemory, syncRef]);

  // ── History -> store (Back / Forward / initial deep link) ─────────────────
  useEffect(() => {
    const setStack = (stack: NavigationStackEntry[]): void => {
      store.setState({ stack, isPushPending: false });
    };
    const restoreScroll = (key: string): void => {
      const y = scrollMemory.get(key) ?? 0;
      // Two frames: React commits the restored layer, then layout settles.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          scrollToPosition(0, y);
        });
      });
    };

    const restoreFromUrl = (onEmpty: () => void): void => {
      const search = new URLSearchParams(getCurrentSearch());
      const alias = search.get(NAV_VIEW_PARAM);
      if (!alias) {
        onEmpty();
        return;
      }
      const revision = ++restoreRevision.current;
      void (async (): Promise<void> => {
        const endpoint = await resolveEndpoint(alias).catch((): null => null);
        if (!endpoint) {
          if (revision === restoreRevision.current) {
            onEmpty();
          }
          return;
        }
        await preloadEndpointWidget(endpoint);
        if (revision !== restoreRevision.current) {
          return;
        }
        const { urlPathParams, data } = decodeNavigationParams(
          endpoint,
          search,
        );
        const entry: NavigationStackEntry = {
          endpoint,
          params: { urlPathParams, data },
          timestamp: Date.now(),
        };
        setStack([entry]);
        const current = readNavState();
        const id = current?.id ?? nextEntryId();
        memory.set(id, [entry]);
        if (!current) {
          // Mark the deep-linked entry as ours (no entries of ours below).
          const view = urlView([entry]);
          const state: HistoryNavState = {
            owner: latest.current.owner,
            id,
            backable: 0,
            keys: view ? Object.keys(view.params) : [],
          };
          latest.current.silentHistory.replaceState(
            `${getCurrentPathname()}${getCurrentSearch()}`,
            JSON.stringify(state),
          );
        }
      })();
    };

    const onPopState = (): void => {
      const state = readNavState();
      if (!state || state.owner !== latest.current.owner) {
        restoreRevision.current += 1;
        if (store.getState().stack.length > 0) {
          setStack([]);
          restoreScroll("base");
        }
        return;
      }
      const remembered = memory.get(state.id);
      if (remembered) {
        restoreRevision.current += 1;
        setStack(remembered);
        restoreScroll(state.id);
        return;
      }
      // Entry from before a reload: rebuild the view from its URL.
      restoreFromUrl(() => setStack([]));
    };

    // Initial load: open the view encoded in the URL (refresh / deep link).
    const href = `${getCurrentPathname()}${getCurrentSearch()}`;
    const initialState = readNavState();
    const ownsInitial =
      initialState === null
        ? claimedDeepLink !== href
        : initialState.owner === latest.current.owner;
    if (ownsInitial && store.getState().stack.length === 0) {
      if (initialState === null) {
        claimedDeepLink = href;
      }
      restoreFromUrl(() => undefined);
    }

    const unsubscribe = addWindowListener("popstate", onPopState);
    return (): void => {
      restoreRevision.current += 1;
      unsubscribe();
      if (claimedDeepLink === href) {
        claimedDeepLink = null;
      }
    };
  }, [memory, scrollMemory, store]);

  return null;
}
