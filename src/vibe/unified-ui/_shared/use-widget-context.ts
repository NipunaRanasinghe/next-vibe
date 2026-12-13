/**
 * Widget Context Hooks
 * Hooks for accessing widget context from Zustand store with optimized selectors
 */

"use client";

import { type Context, createContext, useContext } from "react";

import type { CreateApiEndpointAny } from "../../core/definition/endpoint-base";
import type { CountryLanguage } from "../../core/i18n/core/config";
import type { TranslatedKeyType } from "../../core/i18n/core/scoped-translation";
import type { TParams } from "../../core/i18n/core/static-types";
import type { JwtPayloadType } from "../../identity/auth/types";
import type { EndpointLogger } from "../../logger/types";
import { type UseNavigationStackReturn } from "../hooks/use-navigation-stack";
import type { ReactWidgetContext } from "./react-types";
import type { BaseWidgetContext } from "./types";
import type {
  WidgetContextStore,
  WidgetContextStoreType,
} from "./widget-context-store";

/**
 * React Context for the Zustand store
 * This allows us to have different store instances for different endpoint renderers
 */
type SharedWidgetContextStore = WidgetContextStoreType<
  CreateApiEndpointAny,
  ReactWidgetContext<CreateApiEndpointAny>
>;

declare global {
  var __vibeWidgetContextStore:
    | Context<SharedWidgetContextStore | null>
    | undefined;
}

// Vite can re-evaluate the provider and lazy widgets independently during SSR.
export const WidgetContextStoreContext =
  (globalThis.__vibeWidgetContextStore ??=
    createContext<SharedWidgetContextStore | null>(null));

/**
 * Hook to get the widget context store
 * Returns the store as CreateApiEndpointAny since React Context cannot be properly generic
 */
export function useWidgetContextStore<
  TEndpoint extends CreateApiEndpointAny = CreateApiEndpointAny,
>(): WidgetContextStoreType<TEndpoint, ReactWidgetContext<TEndpoint>>;
export function useWidgetContextStore(): SharedWidgetContextStore {
  const store = useContext(WidgetContextStoreContext);
  if (!store) {
    // oxlint-disable-next-line restricted/no-throw -- Provider check
    throw new Error(
      "useWidgetContextStore must be used within a WidgetContextStoreProvider",
    );
  }
  return store;
}

/**
 * Hook to get the entire widget context
 * Use this sparingly - prefer specific selectors below for better performance
 */
export function useWidgetContext(): ReactWidgetContext<CreateApiEndpointAny> {
  const store = useWidgetContextStore();
  return store(
    (
      state: WidgetContextStore<
        CreateApiEndpointAny,
        ReactWidgetContext<CreateApiEndpointAny>
      >,
    ) => state.context,
  );
}

/**
 * Hook to get locale from context
 */
export function useWidgetLocale(): CountryLanguage {
  const store = useWidgetContextStore();
  return store(
    (
      state: WidgetContextStore<
        CreateApiEndpointAny,
        ReactWidgetContext<CreateApiEndpointAny>
      >,
    ) => state.context.locale,
  );
}

/**
 * Hook to get user from context
 */
export function useWidgetUser(): BaseWidgetContext<CreateApiEndpointAny>["user"] {
  const store = useWidgetContextStore();
  return store(
    (
      state: WidgetContextStore<
        CreateApiEndpointAny,
        ReactWidgetContext<CreateApiEndpointAny>
      >,
    ) => state.context.user,
  );
}

/**
 * Hook to get logger from context
 */
export function useWidgetLogger(): EndpointLogger {
  const store = useWidgetContextStore();
  return store(
    (
      state: WidgetContextStore<
        CreateApiEndpointAny,
        ReactWidgetContext<CreateApiEndpointAny>
      >,
    ) => state.context.logger,
  );
}

/**
 * Hook to get platform from context
 */
export function useWidgetPlatform(): BaseWidgetContext<CreateApiEndpointAny>["platform"] {
  const store = useWidgetContextStore();
  return store(
    (
      state: WidgetContextStore<
        CreateApiEndpointAny,
        ReactWidgetContext<CreateApiEndpointAny>
      >,
    ) => state.context.platform,
  );
}

/**
 * Hook to get disabled state from context
 */
export function useWidgetDisabled(): boolean {
  const store = useWidgetContextStore();
  return store(
    (
      state: WidgetContextStore<
        CreateApiEndpointAny,
        ReactWidgetContext<CreateApiEndpointAny>
      >,
    ) => state.context.disabled,
  );
}

/**
 * Hook to get response from context
 */
export function useWidgetResponse(): BaseWidgetContext<CreateApiEndpointAny>["response"] {
  const store = useWidgetContextStore();
  return store(
    (
      state: WidgetContextStore<
        CreateApiEndpointAny,
        ReactWidgetContext<CreateApiEndpointAny>
      >,
    ) => state.context.response,
  );
}

/**
 * Hook to get navigation from context
 */
export function useWidgetNavigation(): UseNavigationStackReturn {
  const store = useWidgetContextStore();
  return store(
    (
      state: WidgetContextStore<
        CreateApiEndpointAny,
        ReactWidgetContext<CreateApiEndpointAny>
      >,
    ) => state.context.navigation,
  );
}

/**
 * Hook to get endpoint from context
 */
export function useWidgetEndpoint<
  TEndpoint extends CreateApiEndpointAny = CreateApiEndpointAny,
>(): ReactWidgetContext<TEndpoint>["endpoint"] {
  const store = useWidgetContextStore<TEndpoint>();
  return store(
    (state: WidgetContextStore<TEndpoint, ReactWidgetContext<TEndpoint>>) =>
      state.context.endpoint,
  );
}

/**
 * Hook to get translation function from context.
 * Pass the endpoint type to enforce scoped key validation:
 *   const t = useWidgetTranslation<typeof definition.GET>();
 */
export function useWidgetTranslation<
  TEndpoint extends CreateApiEndpointAny = never,
>(): (
  key: TEndpoint extends CreateApiEndpointAny
    ? TEndpoint["scopedTranslation"]["ScopedTranslationKey"]
    : never,
  params?: TParams,
) => TranslatedKeyType {
  const store = useWidgetContextStore();
  return store(
    (
      state: WidgetContextStore<
        CreateApiEndpointAny,
        ReactWidgetContext<CreateApiEndpointAny>
      >,
    ) => state.context.t,
  );
}

/**
 * Hook to get endpoint mutations from context
 */
export function useWidgetEndpointMutations(): BaseWidgetContext<CreateApiEndpointAny>["endpointMutations"] {
  const store = useWidgetContextStore();
  return store(
    (
      state: WidgetContextStore<
        CreateApiEndpointAny,
        ReactWidgetContext<CreateApiEndpointAny>
      >,
    ) => state.context.endpointMutations,
  );
}

/**
 * Hook to get isInteractive from context
 */
export function useWidgetIsInteractive(): boolean {
  const store = useWidgetContextStore();
  return store(
    (
      state: WidgetContextStore<
        CreateApiEndpointAny,
        ReactWidgetContext<CreateApiEndpointAny>
      >,
    ) => state.context.isInteractive,
  );
}

/**
 * Hook to get form from context (React Hook Form only)
 * Use this in React widgets. CLI widgets should use useWidgetForm from use-ink-widget-context.
 */
export function useWidgetForm<
  TEndpoint extends CreateApiEndpointAny,
>(): ReactWidgetContext<TEndpoint>["form"] {
  const store = useWidgetContextStore();
  return store(
    (
      state: WidgetContextStore<
        CreateApiEndpointAny,
        ReactWidgetContext<CreateApiEndpointAny>
      >,
    ) => state.context.form,
  );
}

/**
 * Hook to get onSubmit from context
 */
export function useWidgetOnSubmit(): (() => void) | undefined {
  const store = useWidgetContextStore();
  return store(
    (
      state: WidgetContextStore<
        CreateApiEndpointAny,
        ReactWidgetContext<CreateApiEndpointAny>
      >,
    ) => state.context.onSubmit,
  );
}

/**
 * Hook to get onCancel from context
 */
export function useWidgetOnCancel(): (() => void) | undefined {
  const store = useWidgetContextStore();
  return store(
    (
      state: WidgetContextStore<
        CreateApiEndpointAny,
        ReactWidgetContext<CreateApiEndpointAny>
      >,
    ) => state.context.onCancel,
  );
}

/**
 * Hook to get isSubmitting from context
 */
export function useWidgetIsSubmitting(): boolean | undefined {
  const store = useWidgetContextStore();
  return store(
    (
      state: WidgetContextStore<
        CreateApiEndpointAny,
        ReactWidgetContext<CreateApiEndpointAny>
      >,
    ) => state.context.isSubmitting,
  );
}

/**
 * Hook to get submitButton config from context
 */
export function useWidgetSubmitButton<
  TEndpoint extends CreateApiEndpointAny = CreateApiEndpointAny,
>(): ReactWidgetContext<TEndpoint>["submitButton"] {
  const store = useWidgetContextStore<TEndpoint>();
  return store(
    (state: WidgetContextStore<TEndpoint, ReactWidgetContext<TEndpoint>>) =>
      state.context.submitButton,
  );
}

/**
 * Hook to get cancelButton config from context
 */
export function useWidgetCancelButton<
  TEndpoint extends CreateApiEndpointAny = CreateApiEndpointAny,
>(): ReactWidgetContext<TEndpoint>["cancelButton"] {
  const store = useWidgetContextStore<TEndpoint>();
  return store(
    (state: WidgetContextStore<TEndpoint, ReactWidgetContext<TEndpoint>>) =>
      state.context.cancelButton,
  );
}

/**
 * Hook to get responseOnly flag from context
 */
export function useWidgetResponseOnly(): boolean | undefined {
  const store = useWidgetContextStore();
  return store(
    (
      state: WidgetContextStore<
        CreateApiEndpointAny,
        ReactWidgetContext<CreateApiEndpointAny>
      >,
    ) => state.context.responseOnly,
  );
}

export {
  useWidgetItem,
  useWidgetSelector,
  useWidgetValue,
} from "./use-widget-value";

// ---------------------------------------------------------------------------
// CLI surface helpers - safe to call from cli/components components
// ---------------------------------------------------------------------------

import { isAgentPlatform } from "../../platforms/platforms";

export type CliSurface = "cli" | "mcp";

/** Returns "mcp" for AI agent surfaces, "cli" for all other terminal contexts. */
export function useCliPlatform(): CliSurface {
  const platform = useWidgetPlatform();
  return isAgentPlatform(platform) ? "mcp" : "cli";
}

/** Returns true when rendering for an AI/MCP consumer (no ANSI, no decoration). */
export function useIsMcp(): boolean {
  return useCliPlatform() === "mcp";
}

/**
 * Locale of the surrounding widget context, or undefined when rendered
 * outside one (e.g. shell-level states rendered before the provider).
 */
export function useOptionalWidgetLocale(): CountryLanguage | undefined {
  const store = useContext(WidgetContextStoreContext);
  // The provider is stable for a mounted subtree, so this call is stable too.
  return store?.((state) => state.context.locale);
}

/**
 * User of the surrounding widget context, or undefined when rendered outside
 * one (e.g. standalone Next/TanStack pages that pass `user` as a prop).
 */
export function useOptionalWidgetUser(): JwtPayloadType | undefined {
  const store = useContext(WidgetContextStoreContext);
  return store?.((state) => state.context.user);
}

/**
 * Logger of the surrounding widget context, or undefined when rendered outside
 * one (e.g. standalone Next/TanStack pages that pass `logger` as a prop).
 */
export function useOptionalWidgetLogger(): EndpointLogger | undefined {
  const store = useContext(WidgetContextStoreContext);
  return store?.((state) => state.context.logger);
}
