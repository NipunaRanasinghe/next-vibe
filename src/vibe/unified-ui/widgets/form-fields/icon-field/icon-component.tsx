"use client";

/**
 * Web Icon component.
 *
 * Split out of icons.tsx so the terminal build can swap ONLY the component via
 * icon-component.cli.tsx, while the registry and category data in icons.tsx
 * stay shared. Widgets keep importing { Icon } from "./icons" and never branch
 * on platform themselves.
 */

import { Span } from "next-vibe/ui/components/span";
import { useLogger } from "next-vibe/ui/hooks/use-logger";
import type { JSX } from "react";
import React, { useEffect, useState, useSyncExternalStore } from "react";

import { cn } from "../../../_shared/cn";
import { startLazyIconLoad } from "./icon-load-retry";
import type { IconComponent, IconKey } from "./icons";
import { ICON_REGISTRY, loadIcon } from "./icons";

/**
 * Fallback component shown while icons are loading
 */
const IconLoadingFallback: React.FC<{ className?: string }> = ({
  className,
}) => <Span className={cn("inline-block w-4 h-4", className)} />;

/** Shown when the library has no export for the registered component name */
const MissingIconFallback: IconComponent = ({
  className: cls,
}: {
  className?: string;
}): JSX.Element => (
  /* oxlint-disable-next-line i18n/no-literal-string -- Fallback indicator */
  <Span className={cls}>??</Span>
);

/** Shown when loading the icon library fails */
const ErrorIconFallback: IconComponent = ({
  className: cls,
}: {
  className?: string;
}): JSX.Element => (
  /* oxlint-disable-next-line i18n/no-literal-string -- Error indicator */
  <Span className={cls}>!</Span>
);

/**
 * Icons already loaded in this page session, by library export name. A remount
 * (parent switching branches, popover triggers, list re-keys) renders the icon
 * right away instead of starting over on the empty loading placeholder.
 */
const loadedIconCache = new Map<string, IconComponent>();

const noopUnsubscribe = (): void => undefined;
const subscribeNever = (): (() => void) => noopUnsubscribe;

/**
 * True during SSR and while hydrating any Suspense boundary (including deferred
 * streaming chunks whose icons were already cached by an earlier boundary).
 * False after hydration commits and on every subsequent client-only mount.
 */
function useIsHydrating(): boolean {
  return useSyncExternalStore(
    subscribeNever,
    () => false,
    () => true,
  );
}

/**
 * THE Icon component - use this everywhere
 * Handles lazy loading automatically
 *
 * @example
 * ```tsx
 * <Icon icon="folder" className="w-4 h-4" />
 * <Icon icon="🎨" className="w-4 h-4" />
 * ```
 */
export const Icon: React.FC<{
  icon: IconKey;
  className?: string;
}> = ({ icon, className }) => (
  // Keyed by icon: a changed icon remounts and starts from the cache, never
  // from the previous icon's state (hydration switched the composer avatar
  // from the model icon to the skill icon and it stayed on the placeholder).
  <LazyIcon key={icon} icon={icon} className={className} />
);

const LazyIcon: React.FC<{
  icon: IconKey;
  className?: string;
}> = ({ icon, className }) => {
  // Loaded component tagged with the registry name it was loaded for, so a
  // stale result is never shown after the icon prop changes.
  const registryValue = ICON_REGISTRY[icon];
  const isHydrating = useIsHydrating();
  // Remounts start from the cache instead of the empty loading placeholder
  const [loaded, setLoaded] = useState<{
    name: string;
    Component: IconComponent;
  } | null>(() => {
    if (typeof registryValue !== "string") {
      return null;
    }
    const cached = loadedIconCache.get(registryValue);
    return cached ? { name: registryValue, Component: cached } : null;
  });
  // Nullable on purpose: Icon also renders in shells mounted outside
  // LoggerProvider (root error pages), where useLogger() would throw.
  const logger = useLogger();

  // Load icon component from library
  useEffect(() => {
    // Only lazy load if it's a string component name from registry
    if (typeof registryValue !== "string") {
      return undefined;
    }
    const cached = loadedIconCache.get(registryValue);
    if (cached) {
      let active = true;
      queueMicrotask(() => {
        if (active) {
          setLoaded((prev) =>
            prev?.name === registryValue
              ? prev
              : { name: registryValue, Component: cached },
          );
        }
      });
      return (): void => {
        active = false;
      };
    }

    return startLazyIconLoad({
      registryValue,
      logger,
      load: loadIcon,
      missingFallback: MissingIconFallback,
      errorFallback: ErrorIconFallback,
      onResolved: ({ component, cacheable }) => {
        if (cacheable) {
          loadedIconCache.set(registryValue, component);
        }
        setLoaded({ name: registryValue, Component: component });
      },
    });
  }, [registryValue, logger]);

  // Handle component from registry (emoji or special)
  if (registryValue && typeof registryValue !== "string") {
    const IconComponent = registryValue;
    return <IconComponent className={className} />;
  }

  // Handle lazy-loaded icon. During SSR and while hydrating any Suspense
  // boundary (including deferred streaming chunks whose icons were already
  // cached by an earlier boundary), keep the placeholder <span> that SSR
  // rendered; after hydration and on client remounts, serve the cached icon
  // immediately.
  const LoadedIcon =
    !isHydrating && loaded !== null && loaded.name === registryValue
      ? loaded.Component
      : null;
  if (LoadedIcon) {
    return <LoadedIcon className={className} />;
  }

  // Loading / fallback
  return <IconLoadingFallback className={className} />;
};
