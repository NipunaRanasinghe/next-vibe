"use client";

/**
 * Client-only HMR wrapper for lazyWidget.
 *
 * Uses React.use() + Suspense to load lazy widgets uniformly on both server
 * and client. The modulePromise is created lazily on first render (not at
 * module init time, to avoid circular import issues during Vite module graph
 * initialization). It is cached on state so SSR and client hydration share
 * the same promise — React.use() deduplicates by promise identity, ensuring
 * both sides render the same output and hydration succeeds.
 */

import React, {
  use,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import type { UpdateCallback } from "./lazy-widget";
import { ensureGlobals } from "./lazy-widget";
import { RootWidgetSuspenseContext } from "./widget-suspense";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- dispatch-boundary
type AnyComponent = React.ComponentType<any>;
type WidgetModule = {
  default: AnyComponent;
  __vibeWidgetModuleId?: string;
} & Record<string, AnyComponent | string | undefined>;

interface HmrWrapperProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dispatch-boundary
  widgetProps: any;
  state: {
    lazy: ReturnType<typeof React.lazy<AnyComponent>>;
    resolved: AnyComponent | null;
    modulePromise: Promise<AnyComponent> | null;
  };
  factory: () => Promise<{ default: AnyComponent }>;
  getModulePromise: () => Promise<AnyComponent> | null;
}

const noopUnsubscribe = (): void => undefined;
const subscribeNever = (): (() => void) => noopUnsubscribe;
/** Already fulfilled for React's use(): it returns without suspending. */
const NOTHING_PENDING: Promise<null> = Object.assign(Promise.resolve(null), {
  status: "fulfilled" as const,
  value: null,
});

// Inner component: calls use() to suspend until promise resolves.
// Must be inside a <Suspense> boundary.
function ResolvedWidget({
  promise,
  widgetProps,
}: {
  promise: Promise<AnyComponent>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dispatch-boundary
  widgetProps: any;
}): React.ReactElement {
  const Component = use(promise);
  return React.createElement(Component, widgetProps);
}

export function HmrWrapper({
  widgetProps,
  state,
  factory,
  getModulePromise,
}: HmrWrapperProps): React.ReactElement {
  const hasTemplateBoundary =
    useContext(RootWidgetSuspenseContext) && widgetProps.fieldName === "";
  // On first render, getModulePromise() creates and caches the promise on state.
  // Subsequent renders (and client hydration) get the same cached instance.
  // A prewarmed widget starts on the direct path. HMR intentionally replaces
  // the mounted implementation through state.
  const [current, setCurrent] = useState(() => {
    const component = state.resolved;
    return {
      promise: component ? null : getModulePromise(),
      component: component ?? state.lazy,
    };
  });
  const registeredRef = useRef(false);

  useEffect((): (() => void) | undefined => {
    if (registeredRef.current) {
      return undefined;
    }
    registeredRef.current = true;
    ensureGlobals();

    const onUpdate: UpdateCallback = (Component): void => {
      setCurrent({ promise: null, component: Component });
    };
    const registration = (async (): Promise<(() => void) | null> => {
      const mod = (await factory()) as WidgetModule;

      const moduleId: string | undefined =
        mod.__vibeWidgetModuleId ??
        (mod.default as AnyComponent & { __vibeWidgetModuleId?: string })
          .__vibeWidgetModuleId;

      if (!moduleId) {
        return null;
      }

      const byFile = globalThis.__vibeWidgetByFile;
      if (!byFile) {
        return null;
      }

      if (!byFile.has(moduleId)) {
        byFile.set(moduleId, new Set());
      }

      byFile.get(moduleId)!.add(onUpdate);
      return (): void => {
        byFile.get(moduleId)?.delete(onUpdate);
      };
    })();

    return (): void => {
      void registration.then((cleanup) => cleanup?.());
    };
  }, [factory]);

  // Choose the mounted path once. The promise resolving must not insert or
  // remove a component layer around a widget that is already mounted.
  const child = current.promise
    ? React.createElement(ResolvedWidget, {
        promise: current.promise,
        widgetProps,
      })
    : React.createElement(current.component, widgetProps);
  const pendingModule = current.promise;
  const boundary = hasTemplateBoundary
    ? child
    : React.createElement(React.Suspense, { fallback: null }, child);
  return React.createElement(
    React.Fragment,
    null,
    React.createElement(HydrationHold, {
      load: pendingModule ? (): Promise<AnyComponent> => pendingModule : null,
    }),
    boundary,
  );
}

/**
 * While hydrating server HTML, a widget whose chunk is still loading suspends
 * the boundary AROUND the widget, not only its own. Suspending only inside its
 * own boundary let the enclosing boundary commit first: its effects then sent
 * sync updates (layout measurements, store subscriptions, the form's
 * `data-hydrated` flag) into the still-dehydrated widget boundary, and React
 * replaced the server HTML with the empty fallback until the chunk arrived, a
 * visible blank flash. Waiting here keeps the enclosing server HTML until the
 * chunk is in, then hydrates it in one pass.
 *
 * A sibling that renders nothing: the hydration flag flips with a sync
 * re-render after hydration, and that must not re-render the widget boundary.
 * Client renders after hydration never suspend here.
 */
export function HydrationHold({
  load,
}: {
  /** Returns the same promise on every call; null once the module is in. */
  load: (() => Promise<AnyComponent>) | null;
}): null {
  const hydrating = useSyncExternalStore(
    subscribeNever,
    () => false,
    () => true,
  );
  // The server keeps suspending inside the widget's own boundary (streamed).
  const hold = hydrating && load !== null && typeof window !== "undefined";
  // use() runs on every render: React requires the same hook calls each time.
  use(hold ? load() : NOTHING_PENDING);
  return null;
}
