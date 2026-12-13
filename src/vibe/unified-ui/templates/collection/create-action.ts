"use client";

import { useEffect, useState } from "react";

import type { CreateApiEndpointAny } from "../../../core/definition/endpoint-base";
import { Methods } from "../../../core/definition/enums";
import type { CountryLanguage } from "../../../core/i18n/core/config";
import { permissionsRegistry } from "../../../core/permissions/registry";
import { parseError } from "../../../core/utils/parse-error";
import {
  useWidgetLogger,
  useWidgetNavigation,
  useWidgetPlatform,
  useWidgetUser,
} from "../../_shared/use-widget-context";
import { resolveEndpoint } from "../../hooks/resolve-endpoint";

/** Shared leading path segments, e.g. leads/list and leads/create share one. */
function sharedPrefix(
  left: readonly string[],
  right: readonly string[],
): number {
  let index = 0;
  while (index < left.length && left[index] === right[index]) {
    index += 1;
  }
  return index;
}

/**
 * The collection's "New" button: the first create action its category
 * declares (category.ts createActions) that lives next to the list, else the
 * list's own `create` sibling, that the viewer may run.
 */
export function useCollectionCreateAction(
  endpoint: CreateApiEndpointAny,
  locale: CountryLanguage,
  enabled: boolean,
): { title: string; open: () => void } | undefined {
  const logger = useWidgetLogger();
  const platform = useWidgetPlatform();
  const user = useWidgetUser();
  const { push } = useWidgetNavigation();
  const [target, setTarget] = useState<{
    source: CreateApiEndpointAny;
    locale: CountryLanguage;
    endpoint: CreateApiEndpointAny;
  }>();
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    const controller = new AbortController();
    const load = async (): Promise<void> => {
      const { CATEGORY_REGISTRY } =
        await import("@/generated/categories/registry");
      const category = CATEGORY_REGISTRY.find(
        ({ key }) => key === endpoint.category,
      );
      const minimum = Math.max(1, endpoint.path.length - 1);
      // Then the list's own create sibling: payment/vendor-credit/list ->
      // payment/vendor-credit/create.
      const sibling =
        endpoint.path.length > 1
          ? [...endpoint.path.slice(0, -1), "create", "POST"].join("/")
          : undefined;
      const candidates = [
        ...(category?.createActions ?? []),
        ...(sibling ? [sibling] : []),
      ];
      for (const alias of candidates) {
        const candidate = await resolveEndpoint(alias);
        if (controller.signal.aborted) {
          return;
        }
        if (
          candidate &&
          candidate.method !== Methods.GET &&
          sharedPrefix(endpoint.path, candidate.path) >= minimum &&
          permissionsRegistry.validateEndpointAccess(candidate, user, platform)
            .allowed
        ) {
          setTarget({ source: endpoint, locale, endpoint: candidate });
          return;
        }
      }
    };
    void load().catch((error) => {
      if (!controller.signal.aborted) {
        logger.error(
          "Failed to load the collection create action",
          parseError(error),
        );
      }
    });
    return (): void => controller.abort();
  }, [enabled, endpoint, locale, logger, platform, user]);
  if (!target || target.source !== endpoint || target.locale !== locale) {
    return undefined;
  }
  const targetTranslator = target.endpoint.scopedTranslation.scopedT(locale);
  return {
    title: targetTranslator.t(
      target.endpoint.titleShort ?? target.endpoint.title,
    ),
    open: (): void => push(target.endpoint, { renderInModal: false }),
  };
}
