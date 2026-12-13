import type { WidgetData } from "../../core/utils/json";

/**
 * Path parameters (`[threadId]` segments) a subscription is missing. A channel
 * built without them names no resource for the server to authorize.
 */
export function missingSubscriptionPathParams(
  path: readonly string[],
  params?: Readonly<Record<string, WidgetData>>,
): string[] {
  return path
    .filter((segment) => /^\[[^\]]+\]$/.test(segment))
    .map((segment) => segment.slice(1, -1))
    .filter((name) => {
      const value =
        params && Object.hasOwn(params, name) ? params[name] : undefined;
      return typeof value !== "string" || value.length === 0;
    });
}
