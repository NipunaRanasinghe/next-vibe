/**
 * Path utilities
 * Common path manipulation functions
 */

import { z } from "zod";

import type { CreateApiEndpointAny } from "../definition/endpoint-base";
import type { Methods } from "../definition/enums";

const aliasMapModuleSchema = z.object({
  pathToAliasMap: z.record(z.string(), z.string()),
});

/**
 * Lazy-loaded alias map. The generated file may not exist during bootstrap
 * (e.g. first run of generators). We load it on first use so that path
 * utilities that don't need the map (pathSegmentsToToolName, etc.) remain
 * importable even before generation.
 */
let _aliasMap: Record<string, string> | null = null;

function getAliasMap(): Record<string, string> {
  if (_aliasMap === null) {
    let map: Record<string, string> = {};
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- Lazy bootstrap: alias-map is a generated file that may not exist yet during first generator run. Using require() so we can catch the missing-module error gracefully.
      const parsed = aliasMapModuleSchema.safeParse(
        // eslint-disable-next-line @typescript-eslint/no-require-imports -- Lazy bootstrap
        require("@/generated/endpoints/alias-map"),
      );
      map = parsed.success ? parsed.data.pathToAliasMap : {};
    } catch {
      map = {};
    }
    // Dev serves PRODUCTION_OFF endpoints too (handlers.ts falls back to
    // handlers-dev.ts), but their aliases exist only in alias-map-dev.ts.
    // Without this, dev-only cron tasks (e.g. "update-model-prices") fail in
    // the pulse with "unknown routeId". Statically false in prod bundles.
    if (process.env.NODE_ENV !== "production") {
      try {
        const parsedDev = aliasMapModuleSchema.safeParse(
          // eslint-disable-next-line @typescript-eslint/no-require-imports -- Same lazy bootstrap as above for the dev-only alias map.
          require("@/generated/endpoints/alias-map-dev"),
        );
        if (parsedDev.success) {
          map = { ...map, ...parsedDev.data.pathToAliasMap };
        }
      } catch {
        // dev map not generated yet: prod map only
      }
    }
    _aliasMap = map;
  }
  return _aliasMap;
}

/**
 * Path separator - underscore used consistently across entire codebase
 * AI providers require: ^[a-zA-Z0-9_-]{1,128}$
 * We use underscore as the ONLY separator
 */
export const PATH_SEPARATOR = "_";

/**
 * Join path segments with separator
 * Validates that segments don't contain underscores (would conflict with separator)
 */
function joinPath(path: readonly string[]): string {
  // Validate no segments contain underscores
  for (const segment of path) {
    if (segment.includes("_")) {
      // eslint-disable-next-line restricted/no-throw -- Build-time validation: This throw is intentional to catch developer configuration errors early during endpoint definition. Invalid paths would break AI tool calling, so we fail fast at build time rather than runtime.
      throw new Error(
        `Path segment contains underscore which conflicts with separator: "${segment}". ` +
          `Full path: ${[...path].join(" / ")}. ` +
          `Underscores are reserved as separators. Use hyphens in file/folder names instead.`,
      );
    }
  }

  return [...path].join(PATH_SEPARATOR);
}

/**
 * Sanitize a path segment to meet AI provider requirements
 * AI providers require tool names to match: ^[a-zA-Z0-9_-]{1,128}$
 * This removes square brackets from dynamic routes like [id]
 */
function sanitizePathSegment(segment: string): string {
  // Remove square brackets to handle dynamic routes like [id]
  // Example: "[id]" becomes "id", "[threadId]" becomes "threadId"
  return segment.replaceAll(/\[|\]/g, "");
}

/**
 * Build a canonical tool name from raw path segments and method.
 * This is the single place that defines how canonical names are formed.
 */
export function pathSegmentsToToolName(
  path: readonly string[],
  method: string,
): string {
  const sanitizedPath = path.map(sanitizePathSegment);
  return `${joinPath(sanitizedPath)}${PATH_SEPARATOR}${method}`;
}

/**
 * Convert endpoint definition to full toolName path
 * Format: "v1_core_agent_brave-search_GET"
 */
export function endpointToToolName(endpoint: CreateApiEndpointAny): string {
  return pathSegmentsToToolName(endpoint.path, endpoint.method);
}

/**
 * Get the preferred tool name for an endpoint object.
 * First alias if any, otherwise the canonical full path.
 */
export function getPreferredToolName(endpoint: CreateApiEndpointAny): string {
  if (endpoint.aliases && endpoint.aliases.length > 0) {
    return endpoint.aliases[0];
  }
  return endpointToToolName(endpoint);
}

/**
 * Get the URL path segment(s) for an endpoint in the /tools/ browser.
 * Uses the first alias (single flat segment) if available.
 * Otherwise uses path segments + METHOD joined with "/" so the URL is
 * unambiguous without guessing (e.g. "leads/lead/[id]/GET").
 * Always use this instead of building the string manually.
 */
export function endpointToUrlSegment(endpoint: {
  aliases?: readonly string[] | null;
  path: readonly string[];
  method: Methods;
}): string {
  if (endpoint.aliases?.[0]) {
    return endpoint.aliases[0];
  }
  return [...endpoint.path, endpoint.method].join("/");
}

/**
 * Resolve an alias or canonical path to the canonical full path.
 * Returns null if not found in the map.
 */
export function getFullPath(aliasOrPath: string): string | null {
  return getAliasMap()[aliasOrPath] ?? null;
}

/**
 * Resolve any tool name (alias or canonical) to the preferred name.
 * Preferred name = the canonical value stored in the alias map for this key.
 * The alias map stores each key → canonical, where canonical IS the preferred
 * name (it is the value that appears in capability snapshots and route matching).
 * Use this when you only have a string, not a full endpoint object.
 */
export function getPreferredName(nameOrAlias: string): string {
  const aliases = getAliasMap();
  return Object.hasOwn(aliases, nameOrAlias)
    ? (aliases[nameOrAlias] ?? nameOrAlias)
    : nameOrAlias;
}

const methodSuffix = /_(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/u;

/** Diagnostic for a method appended to an alias. Never used for dispatch. */
export function getCanonicalMethodRouteHint(toolName: string): string | null {
  const suffix = methodSuffix.exec(toolName);
  if (!suffix) {
    return null;
  }
  const aliases = getAliasMap();
  const base = toolName.slice(0, suffix.index);
  if (Object.hasOwn(aliases, toolName) || !Object.hasOwn(aliases, base)) {
    return null;
  }
  const canonical = Object.entries(aliases).find(
    ([name, preferred]) =>
      methodSuffix.test(name) && preferred === aliases[base],
  )?.[0];
  const hint = canonical?.replace(methodSuffix, suffix[0]);
  return hint && Object.hasOwn(aliases, hint) ? hint : null;
}

/** Diagnostic for an invented status suffix on a registered read alias. */
export function getReadAliasHint(toolName: string): string | null {
  const suffix = "-status";
  if (!toolName.endsWith(suffix)) {
    return null;
  }
  const aliases = getAliasMap();
  const base = toolName.slice(0, -suffix.length);
  if (Object.hasOwn(aliases, toolName) || aliases[base] !== base) {
    return null;
  }
  return Object.entries(aliases).some(
    ([name, preferred]) => name.endsWith("_GET") && preferred === base,
  )
    ? base
    : null;
}
