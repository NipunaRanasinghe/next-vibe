import "server-only";

import { resolve } from "node:path";

import type * as HandlerRegistry from "@/generated/routes/handlers";

import type { GenericHandlerBase } from "./handler";

const requireServerEntry = process
  .getBuiltinModule("node:module")
  .createRequire(resolve("package.json"));

function getRegistry(): typeof HandlerRegistry {
  // Resolve the sibling Next.js server entry at runtime. A Webpack import
  // would attach every handler chunk to each entry that uses this resolver.
  return requireServerEntry(
    resolve(
      process.env["NEXT_DIST_DIR"] || ".next",
      "server",
      "vibe-route-handlers.js",
    ),
  );
}

export function isRouteExcludedFromBuild(path: string): boolean {
  return getRegistry().isRouteExcludedFromBuild(path);
}

export async function getRouteHandler(
  path: string,
): Promise<GenericHandlerBase | null> {
  return getRegistry().getRouteHandler(path);
}
