"use client";

import { Div } from "next-vibe/ui/components/div";
import { P } from "next-vibe/ui/components/typography";
import type { JSX } from "react";
import { useEffect, useMemo, useState } from "react";

import { getEndpoint } from "@/generated/endpoints/endpoint";

import { getFullPath } from "../../core/core-utils/path";
import type { CreateApiEndpointAny } from "../../core/definition/endpoint-base";
import { Methods } from "../../core/definition/enums";
import type { WidgetData } from "../../core/utils/json";
import {
  useWidgetDisabled,
  useWidgetLocale,
  useWidgetLogger,
  useWidgetPlatform,
  useWidgetTranslation,
  useWidgetUser,
  useWidgetValue,
} from "../../unified-ui/_shared/use-widget-context";
import { EndpointsPage } from "../../unified-ui/renderers/web/EndpointsPage";
import type definition from "./definition";

function toRecord(
  value: WidgetData | undefined,
): Record<string, WidgetData> | null {
  if (
    value !== null &&
    value !== undefined &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    !(value instanceof Date)
  ) {
    return value;
  }
  return null;
}

export function AwaitTaskWidget(): JSX.Element {
  const logger = useWidgetLogger();
  const locale = useWidgetLocale();
  const user = useWidgetUser();
  const platform = useWidgetPlatform();
  const t = useWidgetTranslation<typeof definition.POST>();
  const disabled = useWidgetDisabled();

  const responseData = useWidgetValue<typeof definition.POST>();

  const originalToolName = responseData?.originalToolName ?? null;
  const originalArgs = toRecord(responseData?.originalArgs);
  const resultData = toRecord(responseData?.result);

  const [resolvedEndpoint, setResolvedEndpoint] =
    useState<CreateApiEndpointAny | null>(null);
  const [resolveError, setResolveError] = useState<string | null>(null);

  // No tool to resolve - drop any previous resolution (adjust state during render)
  if (
    !originalToolName &&
    (resolvedEndpoint !== null || resolveError !== null)
  ) {
    setResolvedEndpoint(null);
    setResolveError(null);
  }

  useEffect((): (() => void) => {
    if (!originalToolName) {
      return () => undefined;
    }

    let cancelled = false;

    const resolve = async (): Promise<void> => {
      const canonicalId = getFullPath(originalToolName) ?? originalToolName;
      const ep = await getEndpoint(canonicalId);
      if (cancelled) {
        return;
      }
      if (ep) {
        setResolvedEndpoint(ep);
        setResolveError(null);
      } else {
        setResolvedEndpoint(null);
        setResolveError(
          t("post.widget.unknownTool", {
            toolName: originalToolName,
          }),
        );
      }
    };

    void resolve();

    return () => {
      cancelled = true;
    };
  }, [originalToolName, t]);

  const mergedData = useMemo((): Record<string, WidgetData> => {
    if (originalArgs && resultData) {
      return { ...originalArgs, ...resultData };
    }
    if (resultData) {
      return resultData;
    }
    if (originalArgs) {
      return originalArgs;
    }
    return {};
  }, [originalArgs, resultData]);

  const resolvedMethod = resolvedEndpoint?.method ?? Methods.POST;
  const renderedEndpoint = useMemo(() => {
    if (!resolvedEndpoint) {
      return null;
    }
    const commonProps = {
      logger,
      locale,
      user,
      platform,
      disabled: true,
    };
    switch (resolvedMethod) {
      case Methods.GET:
        return (
          <EndpointsPage
            key={originalToolName}
            {...commonProps}
            endpoint={{ GET: resolvedEndpoint }}
            endpointOptions={{ read: { initialData: mergedData } }}
          />
        );
      case Methods.DELETE:
        return (
          <EndpointsPage
            key={originalToolName}
            {...commonProps}
            endpoint={{ DELETE: resolvedEndpoint }}
            endpointOptions={{
              delete: {
                urlPathParams: mergedData,
                autoPrefillData: mergedData,
              },
            }}
          />
        );
      case Methods.PATCH:
        return (
          <EndpointsPage
            key={originalToolName}
            {...commonProps}
            endpoint={{ PATCH: resolvedEndpoint }}
            endpointOptions={{ update: { autoPrefillData: mergedData } }}
          />
        );
      case Methods.PUT:
        return (
          <EndpointsPage
            key={originalToolName}
            {...commonProps}
            endpoint={{ PUT: resolvedEndpoint }}
            endpointOptions={{ create: { autoPrefillData: mergedData } }}
          />
        );
      default:
        return (
          <EndpointsPage
            key={originalToolName}
            {...commonProps}
            endpoint={{ POST: resolvedEndpoint }}
            endpointOptions={{ create: { autoPrefillData: mergedData } }}
          />
        );
    }
  }, [
    resolvedEndpoint,
    resolvedMethod,
    originalToolName,
    logger,
    locale,
    user,
    platform,
    mergedData,
  ]);

  return (
    <Div className={disabled ? "flex flex-col gap-0" : "flex flex-col gap-2"}>
      {!originalToolName && (
        <P className="text-sm text-muted-foreground">
          {t("post.widget.noToolName")}
        </P>
      )}
      {resolveError && (
        <P className="text-sm text-destructive">{resolveError}</P>
      )}
      {originalToolName && !resolvedEndpoint && !resolveError && (
        <P className="text-sm text-muted-foreground">
          {t("post.widget.resolving")}
        </P>
      )}
      {renderedEndpoint}
    </Div>
  );
}

AwaitTaskWidget.displayName = "AwaitTaskWidget";

export default AwaitTaskWidget;
