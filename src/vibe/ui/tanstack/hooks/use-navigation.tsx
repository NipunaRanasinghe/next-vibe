/**
 * TanStack Start implementation of Next.js navigation hooks
 * Mirrors the web/hooks/use-navigation.tsx interface
 */
import {
  useLocation,
  useNavigate,
  useParams,
  useRouter as useTanStackRouter,
} from "@tanstack/react-router";
import { useLayoutEffect, useMemo, useRef } from "react";
import { z } from "zod";

import { HISTORY_NAV_STATE_KEY } from "../../web/lib/location";

/**
 * Get the router instance
 * Compatible with Next.js useRouter (subset of functionality)
 */
/** Next.js-compatible navigation options. */
interface NavigateOptions {
  /** false keeps the scroll position (Next.js `scroll: false`). */
  scroll?: boolean;
}

export function useRouter(): {
  push: (url: string, options?: NavigateOptions) => void;
  replace: (url: string) => void;
  back: () => void;
  refresh: () => Promise<void>;
} {
  const navigate = useNavigate();
  const router = useTanStackRouter();

  return {
    // Next.js router.refresh(): re-run the current route's loaders (server
    // fns read the CURRENT cookies) and re-render with the fresh data.
    refresh: (): Promise<void> => router.invalidate(),
    push: (url: string, options?: NavigateOptions): void => {
      void navigate({ href: url, resetScroll: options?.scroll !== false });
    },
    replace: (url: string): void => {
      void navigate({ href: url, replace: true });
    },
    back: (): void => {
      window.history.back();
    },
  };
}

/**
 * Get the current pathname
 * Compatible with Next.js usePathname
 */
export function usePathname(): string {
  return useLocation().pathname;
}

export { useParams };

/**
 * Get current URL search params
 * Compatible with Next.js useSearchParams - works without specifying a route
 */
export function useSearchParams(): URLSearchParams {
  const { searchStr } = useLocation();
  return new URLSearchParams(searchStr);
}

/**
 * Returns push/replace helpers that update the browser URL without triggering
 * TanStack Router's navigation pipeline (no loader re-run, no re-render).
 * Used for encoding ephemeral UI state (e.g. nav stack) in the URL.
 */
/** TanStack history keys we must keep on entries we write ourselves. */
const tanstackHistoryStateSchema = z.object({
  __TSR_index: z.number().optional(),
  __TSR_key: z.string().optional(),
  key: z.string().optional(),
});

function readTanstackHistoryState(): z.infer<
  typeof tanstackHistoryStateSchema
> | null {
  const parsed = tanstackHistoryStateSchema.safeParse(window.history.state);
  return parsed.success ? parsed.data : null;
}

export function useSilentHistory(): {
  pushState: (url: string, navState?: string) => void;
  replaceState: (url: string, navState?: string) => void;
} {
  const router = useTanStackRouter();
  // Stable refs so the returned object identity is preserved across renders
  const routerRef = useRef(router);
  useLayoutEffect((): void => {
    routerRef.current = router;
  }, [router]);
  return useMemo(
    () => ({
      pushState: (url: string, navState?: string): void => {
        const previous = readTanstackHistoryState();
        const key = Math.random().toString(36).slice(2, 10);
        routerRef.current.history._ignoreSubscribers = true;
        window.history.pushState(
          navState === undefined
            ? null
            : {
                __TSR_index: (previous?.__TSR_index ?? 0) + 1,
                __TSR_key: key,
                key,
                [HISTORY_NAV_STATE_KEY]: navState,
              },
          "",
          url,
        );
        routerRef.current.history._ignoreSubscribers = false;
      },
      replaceState: (url: string, navState?: string): void => {
        const previous = readTanstackHistoryState();
        routerRef.current.history._ignoreSubscribers = true;
        window.history.replaceState(
          navState === undefined
            ? null
            : {
                __TSR_index: previous?.__TSR_index,
                __TSR_key: previous?.__TSR_key,
                key: previous?.key,
                [HISTORY_NAV_STATE_KEY]: navState,
              },
          "",
          url,
        );
        routerRef.current.history._ignoreSubscribers = false;
      },
    }),
    [],
  );
}

export { notFound } from "../lib/not-found";
