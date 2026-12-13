"use client";

import { useEffect, useMemo, useState } from "react";

import {
  endpointToUrlSegment,
  getPreferredName,
} from "../../../core/core-utils/path";
import type { CreateApiEndpointAny } from "../../../core/definition/endpoint-base";
import type {
  ResourceView,
  ResourceViewRef,
} from "../../../core/definition/resource-view";
import { bindResourceViewRef } from "../../../core/definition/resource-view-resolver";
import type { CountryLanguage } from "../../../core/i18n/core/config";
import { permissionsRegistry } from "../../../core/permissions/registry";
import type { WidgetData } from "../../../core/utils/json";
import { parseError } from "../../../core/utils/parse-error";
import { indexCatalogSearchMetadata } from "../../../help-tool/repository/catalog-search";
import {
  useWidgetLogger,
  useWidgetNavigation,
  useWidgetPlatform,
  useWidgetUser,
} from "../../_shared/use-widget-context";
import { resolveEndpoint } from "../../hooks/resolve-endpoint";
import type { ResourceRecord } from "./projection";

interface Destination {
  endpoint: CreateApiEndpointAny;
  title: string;
}

/** A resolved row reference: its destination and the arguments bound from the row. */
export interface ResourceLink {
  title: string;
  open: () => void;
  endpoint: CreateApiEndpointAny;
  args: {
    data: Record<string, WidgetData>;
    urlPathParams: Record<string, WidgetData>;
  };
}

export function resourceReferenceKey(ref: ResourceViewRef): string {
  return [...ref.path, ref.method].join("/");
}

export function useResourceLinks(
  view: ResourceView,
  locale: CountryLanguage,
): (
  ref: ResourceViewRef,
  row: ResourceRecord,
  request: ResourceRecord,
) => ResourceLink | undefined {
  const logger = useWidgetLogger();
  const platform = useWidgetPlatform();
  const user = useWidgetUser();
  const { push } = useWidgetNavigation();
  const references = useMemo(
    () =>
      [
        view.open,
        view.activity,
        view.group?.move,
        ...(view.related ?? []),
        ...(view.actions ?? []),
      ]
        .flatMap((ref) => (ref ? [resourceReferenceKey(ref)] : []))
        .filter((key, index, list) => list.indexOf(key) === index),
    [view],
  );
  const [results, setResults] = useState<{
    references: readonly string[];
    locale: CountryLanguage;
    destinations: ReadonlyMap<string, Destination>;
  }>();
  useEffect(() => {
    if (!references.length) {
      return undefined;
    }
    const controller = new AbortController();
    const load = async (): Promise<void> => {
      const [registry, resolved] = await Promise.all([
        import("@/generated/categories/registry"),
        Promise.allSettled(
          references.map(async (key) => ({
            key,
            endpoint: await resolveEndpoint(key),
          })),
        ),
      ]);
      if (controller.signal.aborted) {
        return;
      }
      const { toolCopy } = indexCatalogSearchMetadata(
        registry.CATEGORY_REGISTRY,
        locale,
      );
      const destinations = new Map<string, Destination>();
      for (const result of resolved) {
        if (result.status === "rejected") {
          logger.error(
            "Failed to load collection destination",
            parseError(result.reason),
          );
          continue;
        }
        const { key, endpoint } = result.value;
        if (
          endpoint &&
          permissionsRegistry.validateEndpointAccess(endpoint, user, platform)
            .allowed
        ) {
          const translator = endpoint.scopedTranslation.scopedT(locale);
          destinations.set(key, {
            endpoint,
            title:
              toolCopy.get(getPreferredName(endpointToUrlSegment(endpoint)))
                ?.title ?? translator.t(endpoint.titleShort ?? endpoint.title),
          });
        }
      }
      setResults({ references, locale, destinations });
    };
    void load().catch((error) => {
      if (!controller.signal.aborted) {
        logger.error("Failed to load collection labels", parseError(error));
      }
    });
    return (): void => controller.abort();
  }, [locale, logger, platform, references, user]);

  return (ref, row, request) => {
    if (results?.references !== references || results.locale !== locale) {
      return undefined;
    }
    const destination = results.destinations.get(resourceReferenceKey(ref));
    if (
      !destination ||
      !permissionsRegistry.validateEndpointAccess(
        destination.endpoint,
        user,
        platform,
      ).allowed
    ) {
      return undefined;
    }
    const binding = bindResourceViewRef(
      ref,
      destination.endpoint,
      row,
      request,
    );
    return binding.ok
      ? {
          title: destination.title,
          endpoint: destination.endpoint,
          args: binding.args,
          open: (): void => {
            if (
              permissionsRegistry.validateEndpointAccess(
                destination.endpoint,
                user,
                platform,
              ).allowed
            ) {
              push(destination.endpoint, {
                urlPathParams: binding.args.urlPathParams,
                data: binding.args.data,
                renderInModal: false,
              });
            }
          },
        }
      : undefined;
  };
}
