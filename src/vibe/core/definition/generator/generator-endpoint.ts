/**
 * Endpoint Generator Repository
 * Generates endpoint.ts with dynamic imports and flat path structure
 */

import "server-only";

import { z } from "zod";

import { GENERATED_DIR, VIBE_DIR } from "@/env/paths";

import type { PlatformMarkerValue } from "../../../identity/roles/enum";
import {
  filterPlatformMarkers,
  PlatformMarker,
} from "../../../identity/roles/enum";
import { formatWarning } from "../../../logger/formatters";
import type { EndpointLogger } from "../../../logger/types";
import {
  endpointToToolName,
  getPreferredToolName,
} from "../../core-utils/path";
import type {
  GeneratorContext,
  GeneratorResult,
} from "../../generators/shared/shared-inputs";
import {
  generateAbsoluteImportPath,
  generateFileHeader,
  getRelativeImportPath,
  stripProjectRoot,
  toImportUrl,
  toProjectRelativePath,
  writeGeneratedFile,
} from "../../generators/shared/utils";
import type { ApiSection, CreateApiEndpointAny } from "../endpoint-base";

const OUTPUT_FILE = `${GENERATED_DIR}/endpoints/endpoint.ts`;
const DEV_OUTPUT_FILE = `${GENERATED_DIR}/endpoints/endpoint-dev.ts`;

const definitionModuleSchema = z.custom<{ default?: ApiSection }>(
  (val) => typeof val === "object" && val !== null,
);

function isApiEndpoint(
  value: CreateApiEndpointAny | ApiSection | undefined,
): value is CreateApiEndpointAny {
  return (
    typeof value === "object" &&
    value !== null &&
    "allowedRoles" in value &&
    Array.isArray(value.allowedRoles)
  );
}

/**
 * Where CreateApiEndpointAny actually lives. The emitted import resolves from
 * the generated file's directory, not this one — a hand-written "../endpoint-base"
 * pointed at <generated>/endpoint-base, which does not exist.
 */
const ENDPOINT_BASE_MODULE = `${VIBE_DIR}/core/definition/endpoint-base.ts`;

/**
 * Generate endpoint.ts + alias-map.ts + endpoint-hot-paths.ts. Consumes shared
 * definition/route file lists. Byte-identical to the former
 * tooling/generators/endpoint.
 */
/** Returns true when a definition carries the given platform marker. */
function defHasMarker(
  defFile: string,
  definitionModules: Map<string, ApiSection | null>,
  marker: typeof PlatformMarkerValue,
): boolean {
  const def = definitionModules.get(defFile);
  if (!def) {
    return false;
  }
  for (const method of Object.values(def)) {
    if (!isApiEndpoint(method)) {
      continue;
    }
    if (filterPlatformMarkers(method.allowedRoles).includes(marker)) {
      return true;
    }
  }
  return false;
}

export async function generateEndpoint(
  ctx: GeneratorContext,
): Promise<GeneratorResult> {
  const { logger } = ctx;
  const definitionFiles = ctx.files.definition;
  const routeFiles = ctx.files.route;
  const definitionModules = ctx.computed.definitionModules;

  logger.debug(`Found ${definitionFiles.length} definition files`);

  const routeFilesSet = new Set(routeFiles);
  const validDefinitionFiles: string[] = [];
  for (const defFile of definitionFiles) {
    const routePath = defFile.replace("/definition.ts", "/route.ts");
    if (routeFilesSet.has(routePath)) {
      validDefinitionFiles.push(defFile);
    }
  }

  // Prod: exclude PRODUCTION_OFF definitions.
  const prodDefinitionFiles = validDefinitionFiles.filter(
    (f) => !defHasMarker(f, definitionModules, PlatformMarker.PRODUCTION_OFF),
  );

  const {
    endpointContent,
    aliasMapContent,
    endpointHotPathsContent,
    endpointCount,
  } = await EndpointGenerator.generateContent(
    prodDefinitionFiles,
    logger,
    OUTPUT_FILE,
  );

  const aliasMapFile = OUTPUT_FILE.replace(/\/endpoint\.ts$/, "/alias-map.ts");
  const hotPathsFile = OUTPUT_FILE.replace(/\/endpoint\.ts$/, "/hot-paths.ts");

  await writeGeneratedFile(OUTPUT_FILE, endpointContent);
  await writeGeneratedFile(aliasMapFile, aliasMapContent);
  await writeGeneratedFile(hotPathsFile, endpointHotPathsContent);

  // Dev: all definitions including PRODUCTION_OFF.
  const {
    endpointContent: devEndpointContent,
    aliasMapContent: devAliasMapContent,
    endpointHotPathsContent: devHotPathsContent,
    endpointCount: devEndpointCount,
  } = await EndpointGenerator.generateContent(
    validDefinitionFiles,
    logger,
    DEV_OUTPUT_FILE,
  );

  const devAliasMapFile = DEV_OUTPUT_FILE.replace(
    /\/endpoint-dev\.ts$/,
    "/alias-map-dev.ts",
  );
  const devHotPathsFile = DEV_OUTPUT_FILE.replace(
    /\/endpoint-dev\.ts$/,
    "/hot-paths-dev.ts",
  );

  await writeGeneratedFile(DEV_OUTPUT_FILE, devEndpointContent);
  await writeGeneratedFile(devAliasMapFile, devAliasMapContent);
  await writeGeneratedFile(devHotPathsFile, devHotPathsContent);

  return {
    summary: `endpoint registry (${endpointCount} prod, ${devEndpointCount} dev, ${definitionFiles.length} definitions)`,
    counts: {
      endpoints: endpointCount,
      devEndpoints: devEndpointCount,
      definitions: definitionFiles.length,
    },
  };
}

class EndpointGenerator {
  /**
   * Generate both endpoint.ts and alias-map.ts content from definitions.
   * Main paths include method suffix (e.g., "core/agent/ai-stream/POST")
   * Aliases also include method from their definition
   */
  static async generateContent(
    definitionFiles: string[],
    logger: EndpointLogger,
    outputFile: string,
  ): Promise<{
    endpointContent: string;
    aliasMapContent: string;
    endpointHotPathsContent: string;
    endpointCount: number;
  }> {
    const pathMap: Record<
      string,
      { importPath: string; relPath: string; method: string }
    > = {};
    const allPaths: string[] = [];
    let endpointCount = 0;

    // Build path map with real aliases (deduplicate)
    for (const defFile of definitionFiles) {
      const importPath = generateAbsoluteImportPath(defFile, "definition");
      const relPath = toProjectRelativePath(defFile);

      // Load the actual definition - let TypeScript infer the concrete type
      let definition: { default?: ApiSection };
      try {
        definition = definitionModuleSchema.parse(
          await import(
            /* webpackIgnore: true */ /* turbopackIgnore: true */ toImportUrl(
              defFile,
            )
          ),
        );
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        // Bun TDZ race: "Cannot access 'X' before initialization" - yield and retry once
        if (errorMsg.includes("before initialization")) {
          await new Promise((resolve) => {
            setTimeout(resolve, 10);
          });
          try {
            definition = definitionModuleSchema.parse(
              await import(
                /* webpackIgnore: true */ /* turbopackIgnore: true */ toImportUrl(
                  defFile,
                )
              ),
            );
          } catch (retryError) {
            const retryMsg =
              retryError instanceof Error
                ? retryError.message
                : String(retryError);
            logger.warn(
              formatWarning(
                `Could not load definition: ${stripProjectRoot(defFile)} - ${retryMsg}`,
              ),
            );
            continue;
          }
        } else {
          logger.warn(
            formatWarning(
              `Import error: ${stripProjectRoot(defFile)}\n    ${errorMsg}`,
            ),
          );
          continue;
        }
      }
      let defaultExport: ApiSection | undefined;
      try {
        defaultExport = definition.default;
      } catch {
        // Bun plugin race: synthetic onLoad modules with `export *` can delay
        // initialization. Yield to the event loop then retry.
        await new Promise((resolve) => {
          setTimeout(resolve, 10);
        });
        try {
          defaultExport = definition.default;
        } catch (retryError) {
          const errorMsg =
            retryError instanceof Error
              ? retryError.message
              : String(retryError);
          logger.warn(
            formatWarning(
              `Deferred init (Bun plugin race): ${stripProjectRoot(defFile)}\n    ${errorMsg}`,
            ),
          );
          continue;
        }
      }

      if (!defaultExport) {
        logger.warn(
          formatWarning(`No default export: ${stripProjectRoot(defFile)}`),
        );
        continue;
      }

      // Explicitly access each HTTP method property
      const methodEntries = [
        { method: "GET" as const, endpoint: defaultExport.GET },
        { method: "POST" as const, endpoint: defaultExport.POST },
        { method: "PUT" as const, endpoint: defaultExport.PUT },
        { method: "PATCH" as const, endpoint: defaultExport.PATCH },
        { method: "DELETE" as const, endpoint: defaultExport.DELETE },
        { method: "HEAD" as const, endpoint: defaultExport.HEAD },
        { method: "OPTIONS" as const, endpoint: defaultExport.OPTIONS },
      ];

      for (const { method, endpoint } of methodEntries) {
        if (!isApiEndpoint(endpoint)) {
          continue;
        }

        // Use endpointToToolName to get properly sanitized tool name
        const toolName = endpointToToolName(endpoint);

        if (!pathMap[toolName]) {
          pathMap[toolName] = { importPath, relPath, method };
          allPaths.push(toolName);
          endpointCount++;
        }

        // Add aliases if they exist
        if (endpoint.aliases && Array.isArray(endpoint.aliases)) {
          for (const alias of endpoint.aliases) {
            if (!pathMap[alias]) {
              pathMap[alias] = { importPath, relPath, method };
              allPaths.push(alias);
            }
          }
        }
      }
    }

    // Sort paths for consistent output
    allPaths.sort();

    // Build alias to full path map (alias -> full path with method)
    // Full paths map to themselves
    const pathToAliasMap: Record<string, string> = {};

    for (const defFile of definitionFiles) {
      // Load the actual definition - let TypeScript infer the concrete type
      let definition: { default?: ApiSection };
      try {
        definition = definitionModuleSchema.parse(
          await import(
            /* webpackIgnore: true */ /* turbopackIgnore: true */ toImportUrl(
              defFile,
            )
          ),
        );
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        // Bun TDZ race: yield and retry once
        if (errorMsg.includes("before initialization")) {
          await new Promise((resolve) => {
            setTimeout(resolve, 10);
          });
          try {
            definition = definitionModuleSchema.parse(
              await import(
                /* webpackIgnore: true */ /* turbopackIgnore: true */ toImportUrl(
                  defFile,
                )
              ),
            );
          } catch {
            continue;
          }
        } else {
          continue;
        }
      }
      const defaultExport = definition.default;

      if (!defaultExport) {
        continue;
      }

      // Explicitly access each HTTP method property
      const methodEntries = [
        { method: "GET" as const, endpoint: defaultExport.GET },
        { method: "POST" as const, endpoint: defaultExport.POST },
        { method: "PUT" as const, endpoint: defaultExport.PUT },
        { method: "PATCH" as const, endpoint: defaultExport.PATCH },
        { method: "DELETE" as const, endpoint: defaultExport.DELETE },
        { method: "HEAD" as const, endpoint: defaultExport.HEAD },
        { method: "OPTIONS" as const, endpoint: defaultExport.OPTIONS },
      ];

      for (const { endpoint } of methodEntries) {
        if (!isApiEndpoint(endpoint)) {
          continue;
        }

        const canonicalName = endpointToToolName(endpoint);
        // preferred = first alias if any, otherwise canonical
        const preferred = getPreferredToolName(endpoint);

        // Every name (canonical + all aliases) maps to the preferred name
        pathToAliasMap[canonicalName] = preferred;
        if (endpoint.aliases && Array.isArray(endpoint.aliases)) {
          for (const alias of endpoint.aliases) {
            if (!pathToAliasMap[alias]) {
              pathToAliasMap[alias] = preferred;
            }
          }
        }
      }
    }

    // Routes that use process.cwd() + fs scanning - must be turbopack-ignored to
    // prevent NFT from tracing the entire project through these imports.
    const NFT_IGNORE_PATTERNS = [
      /\/tanstack-start\/generate\//,
      /\/cli\/setup\/install\//,
      /\/generators\//,
      /\/builder\//,
      /\/check\//,
      /\/guard\//,
    ];
    const needsTurbopackIgnore = (p: string): boolean =>
      NFT_IGNORE_PATTERNS.some((re) => re.test(p));

    // Generate static-import loaders (bundler-traceable) and hot-paths map entries
    const loaders: string[] = [];
    const hotPathEntries: string[] = [];
    // One canonical path per unique module — enough to warm every import.
    const prewarmSeen = new Set<string>();
    const prewarmPaths: string[] = [];
    for (const path of allPaths) {
      const { importPath, relPath, method } = pathMap[path];
      if (!prewarmSeen.has(importPath)) {
        prewarmSeen.add(importPath);
        prewarmPaths.push(path);
      }
      // Add turbopack/webpack ignore hints for routes that scan the filesystem
      const ignoreComment = needsTurbopackIgnore(importPath)
        ? "/* webpackIgnore: true */ /* turbopackIgnore: true */ "
        : "";
      // One small loader per path (static import string for bundler tracing).
      // eslint-disable-next-line i18next/no-literal-string
      loaders.push(`  ${JSON.stringify(path)}: async () =>
    (await import(${ignoreComment}"${importPath}")).default.${method},`);

      // eslint-disable-next-line i18next/no-literal-string
      const hotPathNeedsQuotes = /[^a-zA-Z0-9_$]|^[0-9]/.test(path);
      const hotPathKey = hotPathNeedsQuotes ? `"${path}"` : path;
      const relPathLine = `    relPath: "${relPath}",`;
      if (relPathLine.length <= 80) {
        hotPathEntries.push(
          `  ${hotPathKey}: {\n    relPath: "${relPath}",\n    method: "${method}",\n  },`,
        );
      } else {
        hotPathEntries.push(
          `  ${hotPathKey}: {\n    relPath:\n      "${relPath}",\n    method: "${method}",\n  },`,
        );
      }
    }

    // eslint-disable-next-line i18next/no-literal-string
    const autoGenTitle = "AUTO-GENERATED FILE - DO NOT EDIT";
    const generatorName = "generators/endpoint";
    const header = generateFileHeader(autoGenTitle, generatorName, {
      "Endpoints found": definitionFiles.length,
      "Total paths (with aliases)": allPaths.length,
    });

    // Generate alias map entries (sorted, quoted if needed, wrapped at 80 chars)
    const entries = Object.entries(pathToAliasMap).toSorted(([a], [b]) =>
      a.localeCompare(b),
    );
    const aliasMapEntries = entries
      .map(([alias, fullPath]) => {
        const needsQuotes = /[^a-zA-Z0-9_$]|^[0-9]/.test(alias);
        const key = needsQuotes ? `"${alias}"` : alias;
        const singleLine = `  ${key}: "${fullPath}",`;
        if (singleLine.length > 80) {
          return `  ${key}:\n    "${fullPath}",`;
        }
        return singleLine;
      })
      .join("\n");

    // eslint-disable-next-line i18next/no-literal-string
    const aliasMapContent = `${header}

/* eslint-disable prettier/prettier */

/**
 * Map of aliases to their canonical full paths.
 * Full paths map to themselves.
 */
export const pathToAliasMap = {
${aliasMapEntries}
} as const;
`;

    // eslint-disable-next-line i18next/no-literal-string
    const endpointContent = `${header}

/* eslint-disable prettier/prettier */

import type { CreateApiEndpointAny } from "${getRelativeImportPath(ENDPOINT_BASE_MODULE, outputFile)}";

/**
 * Single-flight queue for the lazy definition imports below. Definition
 * modules form large cyclic graphs; CONCURRENT dynamic imports of two cyclic
 * graphs can deadlock the Vite SSR module runner in dev (both imports pend
 * forever — observed as remote tool dispatches hanging on the receiver).
 * Serializing the imports removes the concurrency the deadlock needs; warm
 * cache hits still resolve on the next microtask.
 */
let endpointImportQueue: Promise<CreateApiEndpointAny | null | undefined> =
  Promise.resolve(undefined);

/** Resolved definitions cache — repeat lookups skip the queue entirely. */
const endpointCache = new Map<string, CreateApiEndpointAny | null>();

/**
 * Dynamically import endpoint definition by path.
 * @param path - The endpoint path (e.g., "core/agent/chat/threads")
 * @returns The endpoint definition or null if not found
 */
export async function getEndpoint(
  path: string,
): Promise<CreateApiEndpointAny | null> {
  const cached = endpointCache.get(path);
  if (cached !== undefined) {
    return cached;
  }
  const run = endpointImportQueue.then(async () => {
    const again = endpointCache.get(path);
    if (again !== undefined) {
      return again;
    }
    // A cold import evaluates a whole module graph synchronously. Give
    // timers and I/O one turn first so queued cold imports never run back to
    // back (prod boot 2026-11-26: importEndpoint x36-x59 samples in one
    // 78-676 ms stall while the first pulse loaded its task routes).
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
    const loaded = await importEndpoint(path);
    endpointCache.set(path, loaded);
    return loaded;
  });
  // Chain regardless of outcome so one failed import never blocks the queue.
  endpointImportQueue = run.catch(() => undefined);
  return run;
}

/**
 * One small async loader per path, never one function with a case per path:
 * Bun (JavaScriptCore) compiles an async function on its first call, and a
 * 2195-case async switch took 8.2 s of main-thread CPU to compile on Bun 1.4.4
 * (prod 2026-12-11: the first chat message after every deploy froze the
 * renderer 7.7-14 s and the edge shed requests). Each loader below compiles
 * on its own first call in well under a millisecond.
 */
const endpointLoaders: Record<string, () => Promise<CreateApiEndpointAny>> = {
${loaders.join("\n")}
};

async function importEndpoint(
  path: string,
): Promise<CreateApiEndpointAny | null> {
  const load = Object.hasOwn(endpointLoaders, path)
    ? endpointLoaders[path]
    : undefined;
  return load ? await load() : null;
}

/**
 * DEV prewarm: sequentially warm every definition module in the background
 * when this registry first loads server-side. Cold Vite SSR loads of large
 * cyclic definition graphs are slow and, when triggered concurrently by a
 * remote tool dispatch, can deadlock the module runner — observed as remote
 * tool calls hanging forever on the receiving dev instance. With the queue
 * above, the first real lookup simply lines up behind the warm-up instead.
 * One canonical path per unique module. No-op in production (bundled chunks
 * load in milliseconds) and in the browser.
 */
const ENDPOINT_PREWARM_PATHS: string[] = [
${prewarmPaths.map((pp) => `  ${JSON.stringify(pp)},`).join("\n")}
];
if (
  typeof window === "undefined" &&
  process.env.NODE_ENV === "development"
) {
  void (async (): Promise<void> => {
    for (const p of ENDPOINT_PREWARM_PATHS) {
      await getEndpoint(p).catch(() => undefined);
    }
  })();
}
`;

    // eslint-disable-next-line i18next/no-literal-string
    const endpointHotPathsContent = `${header}

/* eslint-disable prettier/prettier */

/**
 * Maps every endpoint path to its src-relative path and HTTP method.
 * Used by the MCP hot-loader to build fresh (cache-busted) imports at runtime
 * without static import strings that bundlers would trace.
 *
 * Paths are relative because this file is committed: an absolute path is only
 * ever correct on the machine that ran the generator. The hot-loader resolves
 * them against the same src root at runtime.
 */
export const endpointHotPaths: Record<
  string,
  { relPath: string; method: string }
> = {
${hotPathEntries.join("\n")}
};
`;

    return {
      endpointContent,
      aliasMapContent,
      endpointHotPathsContent,
      endpointCount,
    };
  }
}
