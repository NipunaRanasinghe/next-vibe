/**
 * Package Endpoint Generator
 *
 * Generates scoped endpoint.ts + alias-map.ts for a standalone package.
 * Filters the full endpoint set to only those declared in the PackageManifest,
 * plus the help endpoint (always injected automatically).
 *
 * Output files are written to the given outputDir, mirroring the structure of
 * src/generated/ but containing only the package subset.
 */

import { join } from "node:path";

import { z } from "zod";

import { getApiDir } from "@/env/paths";

import {
  endpointToToolName,
  getPreferredToolName,
} from "../../../../core/core-utils/path";
import type { CreateApiEndpointAny } from "../../../../core/definition/endpoint-base";
import {
  findFilesRecursively,
  generateFileHeader,
  toImportUrl,
  writeGeneratedFile,
} from "../../../../core/generators/shared/utils";
import { TOOL_HELP_ALIAS } from "../../../../help-tool/constants";
import type { PackageManifest } from "./types";

// ============================================================================
// Types
// ============================================================================

interface PackageEndpointGeneratorInput {
  manifest: PackageManifest;
  /** Absolute path where generated files will be written */
  outputDir: string;
  dryRun?: boolean;
}

interface PackageEndpointGeneratorResult {
  endpointFile: string;
  aliasMapFile: string;
  routeHandlersFile: string;
  endpointCount: number;
}

// ============================================================================
// Schemas
// ============================================================================

const endpointSchema = z.custom<CreateApiEndpointAny>(
  (val) =>
    typeof val === "object" &&
    val !== null &&
    "path" in val &&
    Array.isArray(val.path) &&
    "method" in val &&
    typeof val.method === "string",
);

const definitionModuleSchema = z.object({
  default: z
    .object({
      GET: endpointSchema.optional(),
      POST: endpointSchema.optional(),
      PUT: endpointSchema.optional(),
      PATCH: endpointSchema.optional(),
      DELETE: endpointSchema.optional(),
      HEAD: endpointSchema.optional(),
      OPTIONS: endpointSchema.optional(),
    })
    .optional(),
});

type DefinitionDefaultExport = NonNullable<
  z.infer<typeof definitionModuleSchema>["default"]
>;

const HTTP_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;

// ============================================================================
// Repository
// ============================================================================

export class PackageEndpointGeneratorRepository {
  private static async loadDefinitionDefault(
    defFile: string,
    retryOnTdz: boolean,
  ): Promise<DefinitionDefaultExport | null> {
    const importOnce = async (): Promise<DefinitionDefaultExport | null> => {
      const parsed = definitionModuleSchema.safeParse(
        await import(
          /* webpackIgnore: true */ /* turbopackIgnore: true */ toImportUrl(
            defFile,
          )
        ),
      );
      return parsed.success ? (parsed.data.default ?? null) : null;
    };

    try {
      return await importOnce();
    } catch (error) {
      if (!retryOnTdz) {
        return null;
      }
      const msg = error instanceof Error ? error.message : String(error);
      if (!msg.includes("before initialization")) {
        return null;
      }
      await Bun.sleep(10);
      try {
        return await importOnce();
      } catch {
        return null;
      }
    }
  }

  // ============================================================================
  // Alias resolution
  // ============================================================================

  /**
   * Extract all aliases and canonical tool names from a definition file.
   * Returns a Set of strings (aliases + tool names) that identify this endpoint.
   */
  private static async extractEndpointIdentifiers(
    defFile: string,
  ): Promise<Set<string>> {
    const identifiers = new Set<string>();

    const defaultExport =
      await PackageEndpointGeneratorRepository.loadDefinitionDefault(
        defFile,
        true,
      );
    if (!defaultExport) {
      return identifiers;
    }

    for (const method of HTTP_METHODS) {
      const endpoint = defaultExport[method];
      if (!endpoint) {
        continue;
      }

      // Add canonical tool name
      identifiers.add(endpointToToolName(endpoint));

      // Add all declared aliases
      if (Array.isArray(endpoint.aliases)) {
        for (const alias of endpoint.aliases) {
          identifiers.add(alias);
        }
      }
    }

    return identifiers;
  }

  /**
   * Check if a definition file matches any of the declared manifest aliases/names.
   * Loads the definition and compares its identifiers against the manifest set.
   */
  private static async fileMatchesManifest(
    defFile: string,
    manifestAliases: Set<string>,
  ): Promise<boolean> {
    const identifiers =
      await PackageEndpointGeneratorRepository.extractEndpointIdentifiers(
        defFile,
      );
    for (const id of identifiers) {
      if (manifestAliases.has(id)) {
        return true;
      }
    }
    return false;
  }

  // ============================================================================
  // Content generation (mirrors endpoint/repository.ts logic)
  // ============================================================================

  // Build import path for a definition file - same @/... format
  private static toImportPath(filePath: string): string {
    const posix = filePath.replaceAll("\\", "/");
    const srcIdx = posix.indexOf("/src/");
    if (srcIdx === -1) {
      return filePath;
    }
    const segment = posix
      .slice(srcIdx + "/src/".length)
      .replace(/\/definition\.ts$/, "");
    return `@/${segment}/definition`;
  }

  // Build route.ts import path from definition file path
  private static toRouteImportPath(defFile: string): string {
    const posix = defFile.replaceAll("\\", "/");
    const srcIdx = posix.indexOf("/src/");
    if (srcIdx === -1) {
      return defFile;
    }
    const segment = posix
      .slice(srcIdx + "/src/".length)
      .replace(/\/definition\.ts$/, "");
    return `@/${segment}/route`;
  }

  private static async generateContent(
    filteredDefinitionFiles: string[],
  ): Promise<{
    endpointContent: string;
    aliasMapContent: string;
    routeHandlersContent: string;
    endpointCount: number;
  }> {
    const pathMap: Record<
      string,
      { importPath: string; routeImportPath: string; method: string }
    > = {};
    const allPaths: string[] = [];
    let endpointCount = 0;

    for (const defFile of filteredDefinitionFiles) {
      const importPath =
        PackageEndpointGeneratorRepository.toImportPath(defFile);
      const routeImportPath =
        PackageEndpointGeneratorRepository.toRouteImportPath(defFile);

      const defaultExport =
        await PackageEndpointGeneratorRepository.loadDefinitionDefault(
          defFile,
          true,
        );
      if (!defaultExport) {
        continue;
      }

      for (const method of HTTP_METHODS) {
        const endpoint = defaultExport[method];
        if (!endpoint) {
          continue;
        }

        const toolName = endpointToToolName(endpoint);

        if (!pathMap[toolName]) {
          pathMap[toolName] = { importPath, routeImportPath, method };
          allPaths.push(toolName);
          endpointCount++;
        }

        if (endpoint.aliases && Array.isArray(endpoint.aliases)) {
          for (const alias of endpoint.aliases) {
            if (!pathMap[alias]) {
              pathMap[alias] = { importPath, routeImportPath, method };
              allPaths.push(alias);
            }
          }
        }
      }
    }

    allPaths.sort();

    // Build alias map
    const pathToAliasMap: Record<string, string> = {};
    for (const defFile of filteredDefinitionFiles) {
      const defaultExport =
        await PackageEndpointGeneratorRepository.loadDefinitionDefault(
          defFile,
          false,
        );
      if (!defaultExport) {
        continue;
      }

      for (const method of HTTP_METHODS) {
        const endpoint = defaultExport[method];
        if (!endpoint) {
          continue;
        }
        const canonicalName = endpointToToolName(endpoint);
        const preferred = getPreferredToolName(endpoint);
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

    // Generate switch cases
    const cases: string[] = [];
    const routeCases: string[] = [];
    for (const path of allPaths) {
      const { importPath, routeImportPath, method } = pathMap[path];
      const fullLine = `      return (await import("${importPath}")).default.${method};`;
      const returnWithDefault = `      return (await import("${importPath}")).default`;
      const returnWithParen = `      return (await import("${importPath}"))`;

      if (fullLine.length <= 80) {
        // eslint-disable-next-line i18next/no-literal-string
        cases.push(`    case "${path}":
      return (await import("${importPath}")).default.${method};`);
      } else if (returnWithDefault.length <= 80) {
        // eslint-disable-next-line i18next/no-literal-string
        cases.push(`    case "${path}":
      return (await import("${importPath}")).default
        .${method};`);
      } else if (returnWithParen.length <= 80) {
        // eslint-disable-next-line i18next/no-literal-string
        cases.push(`    case "${path}":
      return (await import("${importPath}"))
        .default.${method};`);
      } else {
        // eslint-disable-next-line i18next/no-literal-string
        cases.push(`    case "${path}":
      return (
        await import("${importPath}")
      ).default.${method};`);
      }

      // Route handler case: maps alias → route.ts handler
      const routeFullLine = `      return (await import("${routeImportPath}")).tools.${method} as GenericHandlerBase;`;
      const routeWithParen = `      return (await import("${routeImportPath}"))`;
      if (routeFullLine.length <= 80) {
        // eslint-disable-next-line i18next/no-literal-string
        routeCases.push(`    case "${path}":
      return (await import("${routeImportPath}")).tools.${method} as GenericHandlerBase;`);
      } else if (routeWithParen.length <= 80) {
        // eslint-disable-next-line i18next/no-literal-string
        routeCases.push(`    case "${path}":
      return (await import("${routeImportPath}"))
        .tools.${method} as GenericHandlerBase;`);
      } else {
        // eslint-disable-next-line i18next/no-literal-string
        routeCases.push(`    case "${path}":
      return (
        await import("${routeImportPath}")
      ).tools.${method} as GenericHandlerBase;`);
      }
    }

    const header = generateFileHeader(
      "AUTO-GENERATED FILE - DO NOT EDIT",
      "builder/repository/vibe-package/package-endpoint-generator",
      {
        "Endpoints in package": endpointCount,
        "Total paths (with aliases)": allPaths.length,
      },
    );

    // Alias map entries
    const entries = Object.entries(pathToAliasMap).toSorted(([a], [b]) =>
      a.localeCompare(b),
    );
    const aliasMapEntries = entries
      .map(([alias, fullPath]) => {
        const needsQuotes = /[^a-zA-Z0-9_$]/.test(alias);
        const key = needsQuotes ? `"${alias}"` : alias;
        const singleLine = `  ${key}: "${fullPath}",`;
        if (singleLine.length >= 80) {
          return `  ${key}:\n    "${fullPath}",`;
        }
        return singleLine;
      })
      .join("\n");

    // eslint-disable-next-line i18next/no-literal-string
    const aliasMapContent = `${header}

/* eslint-disable prettier/prettier */

/**
 * Map of aliases to their canonical full paths (scoped to this package).
 */
export const pathToAliasMap = {
${aliasMapEntries}
} as const;
`;

    // eslint-disable-next-line i18next/no-literal-string
    const endpointContent = `${header}

/* eslint-disable prettier/prettier */

import type { CreateApiEndpointAny } from "../../../../core/definition/endpoint-base";

/**
 * Dynamically import endpoint definition by path (scoped to this package).
 */
export async function getEndpoint(
  path: string,
): Promise<CreateApiEndpointAny | null> {
  switch (path) {
${cases.join("\n")}
    default:
      return null;
  }
}
`;

    // eslint-disable-next-line i18next/no-literal-string
    const routeHandlersContent = `${header}

/* eslint-disable prettier/prettier */

import type { GenericHandlerBase } from "../../../../core/route/handler";

/**
 * Dynamically import route handler by path (scoped to this package).
 */
export async function getRouteHandler(
  path: string,
): Promise<GenericHandlerBase | null> {
  switch (path) {
${routeCases.join("\n")}
    default:
      return null;
  }
}
`;

    return {
      endpointContent,
      aliasMapContent,
      routeHandlersContent,
      endpointCount,
    };
  }

  // ============================================================================
  // Main generator
  // ============================================================================

  /**
   * Generate scoped endpoint.ts + alias-map.ts for a package manifest.
   * Writes files to outputDir/endpoint.ts and outputDir/alias-map.ts.
   */
  static async generate(
    input: PackageEndpointGeneratorInput,
  ): Promise<PackageEndpointGeneratorResult> {
    const { manifest, outputDir, dryRun = false } = input;

    // Build set of all declared aliases/tool names including auto-injected help
    const manifestAliases = new Set([
      ...manifest.endpoints,
      TOOL_HELP_ALIAS, // always include help
    ]);

    // Discover all definition files in the codebase
    const allDefinitionFiles = findFilesRecursively(
      getApiDir(),
      "definition.ts",
    );
    const allRouteFiles = new Set(
      findFilesRecursively(getApiDir(), "route.ts"),
    );

    // Filter: must have a route.ts AND match the manifest by alias/tool name
    const filteredDefinitionFiles: string[] = [];
    for (const defFile of allDefinitionFiles) {
      const routePath = defFile.replace("/definition.ts", "/route.ts");
      if (!allRouteFiles.has(routePath)) {
        continue;
      }
      const matches =
        await PackageEndpointGeneratorRepository.fileMatchesManifest(
          defFile,
          manifestAliases,
        );
      if (matches) {
        filteredDefinitionFiles.push(defFile);
      }
    }

    const {
      endpointContent,
      aliasMapContent,
      routeHandlersContent,
      endpointCount,
    } = await PackageEndpointGeneratorRepository.generateContent(
      filteredDefinitionFiles,
    );

    const endpointFile = join(outputDir, "endpoint.ts");
    const aliasMapFile = join(outputDir, "alias-map.ts");
    const routeHandlersFile = join(outputDir, "route-handlers.ts");

    await writeGeneratedFile(endpointFile, endpointContent, dryRun);
    await writeGeneratedFile(aliasMapFile, aliasMapContent, dryRun);
    await writeGeneratedFile(routeHandlersFile, routeHandlersContent, dryRun);

    return { endpointFile, aliasMapFile, routeHandlersFile, endpointCount };
  }
}
