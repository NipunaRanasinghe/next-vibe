/**
 * Env Generator Repository
 * Handles environment configuration generation
 */

import "server-only";

import { dirname, join } from "node:path";

import { z } from "zod";

import {
  GENERATED_DIR,
  getApiDir,
  getVibeDir,
  PROJECT_IGNORE_DIRS,
  VIBE_DIR,
} from "@/env/paths";

import type {
  GeneratorContext,
  GeneratorDefinition,
} from "../../core/generators/shared/shared-inputs";
import {
  findFilesRecursively,
  generateFileHeader,
  generateFileHeader as sharedGenerateFileHeader,
  getRelativeImportPath,
  jsonToTs,
  stripProjectRoot,
  toImportUrl,
  toPosixPath,
  writeGeneratedFile,
} from "../../core/generators/shared/utils";
import { formatCount, formatWarning } from "../../logger/formatters";
import type { EnvExample, EnvFieldType } from "../define-env";
import type {
  EnvProviderMeta,
  ProviderGroup,
  ProviderKeyCheck,
} from "../providers/types";

/**
 * Real locations of the modules the emitted env files import. These resolve from
 * the GENERATED file's directory, not this one — hand-written "../define-env"
 * etc. were computed against this generator (where they are correct, see the
 * type-only import above) and pointed at <generated>/, which holds none of them.
 */
const DEFINE_ENV_MODULE = `${VIBE_DIR}/env/define-env.ts`;
const ENV_LOGGER_MODULE = `${VIBE_DIR}/env/env-logger.ts`;
const ENV_UTIL_MODULE = `${VIBE_DIR}/env/env-util.ts`;

import type { EnvValidationErrorType } from "./generator-validator";
import {
  checkDuplicateModuleNames,
  formatValidationErrors,
  validateEnvFileExports,
} from "./generator-validator";

/**
 * Entry for .env.example generation
 */
interface EnvExampleEntry {
  key: string;
  exampleValue: string;
  comment?: string;
}

/**
 * Information about a discovered env file
 */
interface EnvFileInfo {
  filePath: string;
  relativePath: string;
  moduleName: string;
  description?: string;
  isClient: boolean;
  exportName: string;
  schemaExportName: string;
  examplesExportName: string;
  envExampleEntries?: EnvExampleEntry[];
}

/**
 * Typed details for different error types
 */
type EnvValidationErrorDetails =
  | { hint: string }
  | { error: string }
  | { existingFile: string; duplicateFile: string };

/**
 * Structure for env validation errors
 */
interface EnvValidationError {
  type: EnvValidationErrorType;
  filePath: string;
  message: string;
  details?: EnvValidationErrorDetails;
}

const OUTPUT_DIR = GENERATED_DIR;

/** A validated env module — enough for env-keys to import its examples from source. */
interface ValidatedEnvModule {
  filePath: string;
  moduleName: string;
  examplesExportName: string;
}

class EnvGeneratorRepository {
  static async generateEnv(ctx: GeneratorContext): Promise<{
    serverEnvFiles: number;
    clientEnvFiles: number;
    modules: ValidatedEnvModule[];
  }> {
    const { logger } = ctx;
    const data = { outputDir: OUTPUT_DIR, verbose: false, dryRun: false };

    {
      logger.debug(`Starting env generation: ${data.outputDir}`);

      const apiDir = getApiDir();
      const configDir = join(getApiDir(), "config");

      // The one list, spread unchanged. A hand-written copy used to live here and
      // had drifted - it lost `.tmp`, so this generator walked into
      // `.tmp/todelete/`, hit discarded copies of real env modules, called them
      // duplicate module names and skipped the REAL ones too.
      const excludeDirs = PROJECT_IGNORE_DIRS;

      // Discover server env files (from API directory and config directory)
      logger.debug("Discovering server env files");
      const serverOutputPath = join(data.outputDir, "env", "index.ts");
      const serverEnvFilePaths = [
        ...findFilesRecursively(apiDir, "env.ts", excludeDirs),
        ...findFilesRecursively(configDir, "env.ts", excludeDirs),
      ].filter((filePath) => {
        // Exclude the generated output file itself
        return filePath !== join(process.cwd(), serverOutputPath);
      });

      // Discover client env files (from API directory and config directory)
      logger.debug("Discovering client env files");
      const clientOutputPath = join(data.outputDir, "env", "client.ts");
      const clientEnvFilePaths = [
        ...findFilesRecursively(apiDir, "env-client.ts", excludeDirs),
        ...findFilesRecursively(configDir, "env-client.ts", excludeDirs),
      ].filter((filePath) => {
        // Exclude the generated output file itself
        return filePath !== join(process.cwd(), clientOutputPath);
      });

      if (data.verbose) {
        logger.debug(`Found ${serverEnvFilePaths.length} server env files`);
        logger.debug(`Found ${clientEnvFilePaths.length} client env files`);
      }

      // Validate all files
      const validServerModules: EnvFileInfo[] = [];
      const validClientModules: EnvFileInfo[] = [];
      const allErrors: EnvValidationError[] = [];

      // Validate server files
      for (const filePath of serverEnvFilePaths) {
        const result = validateEnvFileExports(filePath, false);
        if (
          result.isValid &&
          result.module &&
          result.exportName &&
          result.schemaExportName &&
          result.examplesExportName
        ) {
          const outputFile = join(
            process.cwd(),
            data.outputDir,
            "env",
            "index.ts",
          );
          validServerModules.push({
            filePath,
            relativePath: getRelativeImportPath(filePath, outputFile),
            moduleName: result.module.moduleName,
            description: result.module.description,
            isClient: false,
            exportName: result.exportName,
            schemaExportName: result.schemaExportName,
            examplesExportName: result.examplesExportName,
            envExampleEntries: result.module.envExampleEntries,
          });
        } else {
          allErrors.push(...result.errors);
        }
      }

      // Validate client files
      for (const filePath of clientEnvFilePaths) {
        const result = validateEnvFileExports(filePath, true);
        if (
          result.isValid &&
          result.module &&
          result.exportName &&
          result.schemaExportName &&
          result.examplesExportName
        ) {
          const outputFile = join(
            process.cwd(),
            data.outputDir,
            "env-client.ts",
          );
          validClientModules.push({
            filePath,
            relativePath: getRelativeImportPath(filePath, outputFile),
            moduleName: result.module.moduleName,
            description: result.module.description,
            isClient: true,
            exportName: result.exportName,
            schemaExportName: result.schemaExportName,
            examplesExportName: result.examplesExportName,
            envExampleEntries: result.module.envExampleEntries,
          });
        } else {
          allErrors.push(...result.errors);
        }
      }

      // Check for duplicate module names (separately for server and client)
      const serverDuplicates = checkDuplicateModuleNames(
        validServerModules.map((m) => ({
          moduleName: m.moduleName,
          filePath: m.filePath,
        })),
      );
      const clientDuplicates = checkDuplicateModuleNames(
        validClientModules.map((m) => ({
          moduleName: m.moduleName,
          filePath: m.filePath,
        })),
      );
      allErrors.push(...serverDuplicates, ...clientDuplicates);

      // Log validation errors as warnings (don't fail, just skip invalid files)
      if (allErrors.length > 0) {
        const errorMessage = formatValidationErrors(allErrors);
        logger.warn(
          formatWarning(
            `Skipped ${formatCount(allErrors.length, "invalid env file")}:\n${errorMessage}`,
          ),
        );
      }

      // If no valid modules at all, nothing to write.
      if (validServerModules.length === 0 && validClientModules.length === 0) {
        logger.error("No valid env files found");
        return { serverEnvFiles: 0, clientEnvFiles: 0, modules: [] };
      }

      // Generate output files
      const envExamplePath = ".env.example";

      if (!data.dryRun) {
        // Generate server env file
        const serverContent = EnvGeneratorRepository.generateServerEnvContent(
          validServerModules,
          join(process.cwd(), serverOutputPath),
        );
        await writeGeneratedFile(
          join(process.cwd(), serverOutputPath),
          serverContent,
          false,
        );

        // Generate client env file
        const clientContent = EnvGeneratorRepository.generateClientEnvContent(
          validClientModules,
          join(process.cwd(), clientOutputPath),
        );
        await writeGeneratedFile(
          join(process.cwd(), clientOutputPath),
          clientContent,
          false,
        );

        // Generate .env.example file
        // Sort so the framework's foundational modules lead (identity, then
        // core, then the rest of the framework), app modules follow, and each
        // directory's env.ts (server) is immediately followed by its
        // env-client.ts. Within a pair server comes first, so client keys win
        // deduplication.
        //
        // POSIX-normalized throughout: `getVibeDir()` comes back with the host
        // separator, so on Windows a `${dir}/` prefix test against a discovered
        // path never matches and every module silently collapses into the
        // trailing group — the whole file degrades to flat A-Z.
        const vibePath = toPosixPath(getVibeDir());
        const vibeCorePath = `${vibePath}/core`;
        const vibeIdentityPath = `${vibePath}/identity`;
        const groupRank = (filePath: string): number => {
          const path = toPosixPath(filePath);
          if (path.startsWith(`${vibeIdentityPath}/`)) {
            return 0;
          }
          if (path.startsWith(`${vibeCorePath}/`)) {
            return 1;
          }
          if (path.startsWith(`${vibePath}/`)) {
            return 2;
          }
          return 3;
        };
        const allModules = [
          ...validServerModules,
          ...validClientModules,
        ].toSorted((a, b): number => {
          const aGroup = groupRank(a.filePath);
          const bGroup = groupRank(b.filePath);
          if (aGroup !== bGroup) {
            return aGroup - bGroup;
          }
          const aDir = dirname(a.filePath);
          const bDir = dirname(b.filePath);
          // group by directory A-Z
          if (aDir !== bDir) {
            return aDir.localeCompare(bDir);
          }
          // within same directory: server (env.ts) before client (env-client.ts)
          if (a.isClient !== b.isClient) {
            return a.isClient ? 1 : -1;
          }
          return 0;
        });
        const envExampleContent =
          await EnvGeneratorRepository.generateEnvExampleContent(allModules);
        await writeGeneratedFile(
          join(process.cwd(), envExamplePath),
          envExampleContent,
          false,
        );

        // Clear the generated ARG/ENV blocks in Dockerfile and docker-compose.prod.yml -
        // the prod build needs none of these (see updateDockerfile for rationale).
        // Skip gracefully if files don't exist (e.g. inside Docker build context)
        const { existsSync } = await import("node:fs");
        const dockerfilePath = join(process.cwd(), "Dockerfile");
        const dockerComposePath = join(
          process.cwd(),
          "docker-compose.prod.yml",
        );
        if (existsSync(dockerfilePath)) {
          await EnvGeneratorRepository.updateDockerfile(dockerfilePath);
        }
        if (existsSync(dockerComposePath)) {
          await EnvGeneratorRepository.updateDockerCompose(dockerComposePath);
        }
      }

      return {
        serverEnvFiles: validServerModules.length,
        clientEnvFiles: validClientModules.length,
        modules: [...validServerModules, ...validClientModules].map((m) => ({
          filePath: m.filePath,
          moduleName: m.moduleName,
          examplesExportName: m.examplesExportName,
        })),
      };
    }
  }

  /**
   * Generate server env file content
   */
  private static generateServerEnvContent(
    modules: EnvFileInfo[],
    outputFile: string,
  ): string {
    const header = generateFileHeader(
      "AUTO-GENERATED FILE - DO NOT EDIT",
      "Env Generator",
      {
        command: "vibe generate:env",
      },
    );

    // Sort modules by import path for consistent output
    const sortedModules = [...modules].toSorted((a, b) =>
      getRelativeImportPath(a.filePath, outputFile).localeCompare(
        getRelativeImportPath(b.filePath, outputFile),
      ),
    );

    // Reserved names exported by the generated file itself
    const RESERVED = new Set(["env", "envSchema"]);

    // Build per-module aliased names to avoid collisions with generated exports
    const aliasedModules = sortedModules.map((m) => {
      const needsAlias =
        RESERVED.has(m.exportName) || RESERVED.has(m.schemaExportName);
      const prefix = needsAlias ? `${m.moduleName}_` : "";
      const examplesNeedsAlias =
        RESERVED.has(m.examplesExportName) ||
        sortedModules.some(
          (other) =>
            other !== m && other.examplesExportName === m.examplesExportName,
        );
      const examplesPrefix = examplesNeedsAlias ? `${m.moduleName}_` : "";
      return {
        ...m,
        importedEnvName: needsAlias
          ? `${m.exportName} as ${prefix}${m.exportName}`
          : m.exportName,
        importedSchemaName: needsAlias
          ? `${m.schemaExportName} as ${prefix}${m.schemaExportName}`
          : m.schemaExportName,
        importedExamplesName: examplesNeedsAlias
          ? `${m.examplesExportName} as ${examplesPrefix}${m.examplesExportName}`
          : m.examplesExportName,
        localEnvName: `${prefix}${m.exportName}`,
        localSchemaName: `${prefix}${m.schemaExportName}`,
        localExamplesName: `${examplesPrefix}${m.examplesExportName}`,
      };
    });

    // Generate imports (including examples)
    const imports: string[] = [];
    for (const mod of aliasedModules) {
      const relativePath = getRelativeImportPath(mod.filePath, outputFile);
      const importNames = [
        mod.importedEnvName,
        mod.importedSchemaName,
        mod.importedExamplesName,
      ].toSorted((a, b) => a.localeCompare(b));
      const singleLineImport = `import { ${importNames.join(", ")} } from "${relativePath}";`;
      if (singleLineImport.length > 80) {
        imports.push(
          `import {\n  ${importNames.join(",\n  ")},\n} from "${relativePath}";`,
        );
      } else {
        imports.push(singleLineImport);
      }
    }

    // Generate module names for registry (including examples)
    const moduleEntries = aliasedModules
      .map((m) => {
        const singleLine = `  ${m.moduleName}: { env: ${m.localEnvName}, schema: ${m.localSchemaName}, examples: ${m.localExamplesName} },`;
        if (singleLine.length <= 80) {
          return singleLine;
        }
        return `  ${m.moduleName}: {\n    env: ${m.localEnvName},\n    schema: ${m.localSchemaName},\n    examples: ${m.localExamplesName},\n  },`;
      })
      .join("\n");

    // Generate schema merge chain for server - check full single line length first
    const singleLineServerChain = aliasedModules
      .map((m, i) =>
        i === 0 ? m.localSchemaName : `.merge(${m.localSchemaName})`,
      )
      .join("");
    const fullServerDeclaration = `export const envSchema = ${singleLineServerChain}`;

    let serverSchemaChain: string;
    if (fullServerDeclaration.length > 80 && aliasedModules.length > 1) {
      // Use multiline format with newlines before each merge
      serverSchemaChain = aliasedModules
        .map((m, i) =>
          i === 0 ? m.localSchemaName : `\n  .merge(${m.localSchemaName})`,
        )
        .join("");
    } else {
      serverSchemaChain = singleLineServerChain;
    }

    // eslint-disable-next-line i18next/no-literal-string
    return `${header}

import "server-only";

import type { EnvExample, EnvRecord } from "${getRelativeImportPath(DEFINE_ENV_MODULE, outputFile)}";
import { envValidationLogger } from "${getRelativeImportPath(ENV_LOGGER_MODULE, outputFile)}";
import { validateEnv } from "${getRelativeImportPath(ENV_UTIL_MODULE, outputFile)}";
import type { z } from "zod";

// Import env modules
${imports.join("\n")}

// Platform detection
const platform = {
  isServer: true,
  isReactNative: false,
  isBrowser: false,
};

// Module registry for introspection
export const envModules: Record<
  string,
  {
    env: EnvRecord;
    schema: z.ZodObject<Record<string, z.ZodTypeAny>>;
    examples: EnvExample[];
  }
> = {
${moduleEntries}
};

// Combined schema using merge
export const envSchema = ${serverSchemaChain || "z.object({})"};

export type Env = z.infer<typeof envSchema>;

/**
 * Validate all environment variables
 * Call this explicitly at dev/build time
 */
export function validateAllEnv(): Env {
  return validateEnv(
    { ...process.env, platform },
    envSchema,
    envValidationLogger,
  );
}

/**
 * Validated environment variables (singleton)
 */
export const env: Env = validateAllEnv();

/**
 * Get a specific module's validated env vars from the singleton
 */
export function getModuleEnv<K extends keyof typeof envModules>(
  moduleName: K,
): (typeof envModules)[K]["env"] {
  return envModules[moduleName].env;
}

/**
 * Get list of all registered env modules
 */
export function getEnvModuleNames(): (keyof typeof envModules)[] {
  return Object.keys(envModules) as (keyof typeof envModules)[];
}
`;
  }

  /**
   * Generate client env file content
   */
  private static generateClientEnvContent(
    modules: EnvFileInfo[],
    outputFile: string,
  ): string {
    const header = generateFileHeader(
      "AUTO-GENERATED FILE - DO NOT EDIT",
      "Env Generator",
      {
        command: "vibe generate:env",
      },
    );

    // Sort modules by import path for consistent output
    const sortedModules = [...modules].toSorted((a, b) =>
      getRelativeImportPath(a.filePath, outputFile).localeCompare(
        getRelativeImportPath(b.filePath, outputFile),
      ),
    );

    // Reserved names exported by the generated file itself
    const RESERVED = new Set(["envClient", "envClientSchema"]);

    // Build per-module aliased names to avoid collisions with generated exports
    const aliasedModules = sortedModules.map((m) => {
      const needsAlias =
        RESERVED.has(m.exportName) || RESERVED.has(m.schemaExportName);
      const prefix = needsAlias ? `${m.moduleName}_` : "";
      const examplesNeedsAlias =
        RESERVED.has(m.examplesExportName) ||
        sortedModules.some(
          (other) =>
            other !== m && other.examplesExportName === m.examplesExportName,
        );
      const examplesPrefix = examplesNeedsAlias ? `${m.moduleName}_` : "";
      return {
        ...m,
        importedEnvName: needsAlias
          ? `${m.exportName} as ${prefix}${m.exportName}`
          : m.exportName,
        importedSchemaName: needsAlias
          ? `${m.schemaExportName} as ${prefix}${m.schemaExportName}`
          : m.schemaExportName,
        importedExamplesName: examplesNeedsAlias
          ? `${m.examplesExportName} as ${examplesPrefix}${m.examplesExportName}`
          : m.examplesExportName,
        localEnvName: `${prefix}${m.exportName}`,
        localSchemaName: `${prefix}${m.schemaExportName}`,
        localExamplesName: `${examplesPrefix}${m.examplesExportName}`,
      };
    });

    // Generate imports (including examples)
    const imports: string[] = [];
    for (const mod of aliasedModules) {
      const relativePath = getRelativeImportPath(mod.filePath, outputFile);
      const importNames = [
        mod.importedEnvName,
        mod.importedSchemaName,
        mod.importedExamplesName,
      ].toSorted((a, b) => a.localeCompare(b));
      const singleLineImport = `import { ${importNames.join(", ")} } from "${relativePath}";`;
      if (singleLineImport.length > 80) {
        imports.push(
          `import {\n  ${importNames.join(",\n  ")},\n} from "${relativePath}";`,
        );
      } else {
        imports.push(singleLineImport);
      }
    }

    // Generate module names for registry (including examples)
    const moduleEntries = aliasedModules
      .map((m) => {
        const singleLine = `  ${m.moduleName}: { env: ${m.localEnvName}, schema: ${m.localSchemaName}, examples: ${m.localExamplesName} },`;
        if (singleLine.length <= 80) {
          return singleLine;
        }
        return `  ${m.moduleName}: {\n    env: ${m.localEnvName},\n    schema: ${m.localSchemaName},\n    examples: ${m.localExamplesName},\n  },`;
      })
      .join("\n");

    // Generate schema merge chain for client - check full single line length first
    const singleLineClientChain = aliasedModules
      .map((m, i) =>
        i === 0 ? m.localSchemaName : `.merge(${m.localSchemaName})`,
      )
      .join("");
    const fullClientDeclaration = `export const envClientSchema = ${singleLineClientChain}`;

    let schemaChain: string;
    if (fullClientDeclaration.length > 80 && aliasedModules.length > 1) {
      // Use multiline chained format: schema\n  .merge(next)\n  .merge(next2)
      schemaChain = aliasedModules
        .map((m, i) =>
          i === 0 ? m.localSchemaName : `\n  .merge(${m.localSchemaName})`,
        )
        .join("");
    } else {
      schemaChain = singleLineClientChain;
    }

    // eslint-disable-next-line i18next/no-literal-string
    return `${header}

import { envValidationLogger } from "${getRelativeImportPath(ENV_LOGGER_MODULE, outputFile)}";
import { validateEnv } from "${getRelativeImportPath(ENV_UTIL_MODULE, outputFile)}";
import type { z } from "zod";

// Import client env modules
${imports.join("\n")}

// Platform detection (will be set at runtime)
const isServer = typeof globalThis.document === "undefined";
const isReactNative = false;
const isBrowser = !isServer;

const platform = {
  isServer,
  isReactNative,
  isBrowser,
};

// Module registry for introspection
export const envClientModules = {
${moduleEntries}
} as const;

// Export platform for external use
export { platform };

// Combined client schema
export const envClientSchema = ${schemaChain || "z.object({})"};

export type EnvClient = z.infer<typeof envClientSchema>;

/**
 * Validate all client environment variables
 */
export function validateAllClientEnv(): EnvClient {
  return validateEnv(
    { ...process.env, platform },
    envClientSchema,
    envValidationLogger,
  );
}

/**
 * Validated client environment variables (singleton)
 */
export const envClient: EnvClient = validateAllClientEnv();

/**
 * Get list of all registered client env modules
 */
export function getEnvClientModuleNames(): (keyof typeof envClientModules)[] {
  return Object.keys(envClientModules) as (keyof typeof envClientModules)[];
}
`;
  }

  /**
   * Generate .env.example file content
   * Client module definitions take priority over server ones for shared keys
   * (e.g. NEXT_PUBLIC_* vars are owned by the client module).
   */
  private static async generateEnvExampleContent(
    modules: EnvFileInfo[],
  ): Promise<string> {
    const lines: string[] = [
      "# ============================================================================",
      "# AUTO-GENERATED FILE - DO NOT EDIT MANUALLY",
      "# Generated by: vibe generate",
      "# This file is auto-generated from environment module definitions.",
      "# ============================================================================",
      "",
    ];

    // Pass 1: build a map of key -> owning module (client wins over server)
    interface KeyOwner {
      example: string;
      comment?: string;
      commented?: boolean;
      isClient: boolean;
    }
    const keyOwner = new Map<string, KeyOwner>();

    const exampleEntrySchema = z.object({
      key: z.string(),
      example: z.union([z.string(), z.literal(false)]),
      comment: z.string().optional(),
      commented: z.boolean().optional(),
    });
    const exampleListSchema = z.array(exampleEntrySchema).optional();

    for (const mod of modules) {
      const parsedMod = z
        .object({ [mod.examplesExportName]: exampleListSchema })
        .safeParse(
          await import(
            /* webpackIgnore: true */ /* turbopackIgnore: true */ toImportUrl(
              mod.filePath,
            )
          ),
        );
      const examples = parsedMod.success
        ? parsedMod.data[mod.examplesExportName]
        : undefined;
      if (!examples) {
        continue;
      }

      for (const entry of examples) {
        // example: false means "exclude from .env.example"
        if (entry.example === false) {
          continue;
        }
        const existing = keyOwner.get(entry.key);
        // Client definition beats server; otherwise first seen wins
        if (!existing || (!existing.isClient && mod.isClient)) {
          keyOwner.set(entry.key, {
            example: entry.example,
            comment: entry.comment,
            commented: entry.commented,
            isClient: mod.isClient,
          });
        }
      }
    }

    // Pass 2: render in module order, skipping keys already emitted
    const emittedKeys = new Set<string>();

    for (const mod of modules) {
      const parsedMod = z
        .object({ [mod.examplesExportName]: exampleListSchema })
        .safeParse(
          await import(
            /* webpackIgnore: true */ /* turbopackIgnore: true */ toImportUrl(
              mod.filePath,
            )
          ),
        );
      const examples = parsedMod.success
        ? parsedMod.data[mod.examplesExportName]
        : undefined;
      if (!examples) {
        continue;
      }

      // Only include keys whose preferred owner is this module
      const ownedEntries = examples.filter((entry) => {
        if (entry.example === false || emittedKeys.has(entry.key)) {
          return false;
        }
        const owner = keyOwner.get(entry.key);
        return owner?.isClient === mod.isClient;
      });

      if (ownedEntries.length === 0) {
        continue;
      }

      // Sort: active keys A-Z first, then commented keys A-Z
      const sortedEntries = [...ownedEntries].toSorted((a, b) => {
        const aCommented = keyOwner.get(a.key)?.commented ?? false;
        const bCommented = keyOwner.get(b.key)?.commented ?? false;
        if (aCommented !== bCommented) {
          return aCommented ? 1 : -1;
        }
        return a.key.localeCompare(b.key);
      });

      const relativeSourcePath = stripProjectRoot(mod.filePath);
      lines.push(`# Source: ${relativeSourcePath}`);

      for (const entry of sortedEntries) {
        const owner = keyOwner.get(entry.key);
        if (owner?.comment) {
          lines.push(`# ${owner.comment}`);
        }
        const line = `${entry.key}="${owner?.example ?? entry.example}"`;
        lines.push(owner?.commented ? `# ${line}` : line);
        emittedKeys.add(entry.key);
      }

      lines.push("");
    }

    return lines.join("\n");
  }

  /**
   * Clears the generated ARG/ENV block in the Dockerfile - the prod build needs
   * none of these at build time. NEXT_PUBLIC_* values are patched into the
   * compiled bundle at container start (runtime-env-placeholders.ts /
   * server/server/start/runtime-env-patch.ts), and every other field already
   * has a working default (env.ts / env-client.ts). Keep app configuration
   * out of build args. The public image revision is declared separately.
   */
  private static async updateDockerfile(dockerfilePath: string): Promise<void> {
    const { readFileSync } = await import("node:fs");
    const START = "# BEGIN_GENERATED_ENV_ARGS";
    const END = "# END_GENERATED_ENV_ARGS";

    const generated = `${START}\n# Intentionally empty - see updateDockerfile in generator.ts for why.\n${END}`;

    const original = readFileSync(dockerfilePath, "utf8");

    let updated: string;
    if (original.includes(START)) {
      updated = original.replace(
        new RegExp(`${START}[\\s\\S]*?${END}`),
        generated,
      );
    } else {
      // Insert before COPY . .
      updated = original.replace("COPY . .", `${generated}\n\nCOPY . .`);
    }

    await writeGeneratedFile(dockerfilePath, updated, false);
  }

  /**
   * Clears the generated build-args block in docker-compose.prod.yml - same
   * rationale as updateDockerfile above, kept in sync so a stray `docker
   * compose build app` doesn't reintroduce a path for secrets to reach a build.
   * The markers own the `args:` key itself (not just its contents) - `args:`
   * followed by only comment lines is invalid YAML for compose (resolves to
   * null, not a mapping), so the generated block must always include a valid
   * value: `args: {}`.
   */
  private static async updateDockerCompose(composePath: string): Promise<void> {
    const { readFileSync } = await import("node:fs");
    const START = "# BEGIN_GENERATED_ENV_ARGS";
    const END = "# END_GENERATED_ENV_ARGS";
    const INDENT = "      ";

    const generated = `${INDENT}${START}\n${INDENT}args: {}\n${INDENT}${END}`;

    const original = readFileSync(composePath, "utf8");

    let updated: string;
    if (original.includes(START)) {
      updated = original.replace(
        new RegExp(`${INDENT}${START}[\\s\\S]*?${INDENT}${END}`),
        generated,
      );
    } else {
      // Insert immediately after "dockerfile: Dockerfile" line (owns the args: key itself)
      updated = original.replace(
        /( +dockerfile: Dockerfile\n)/,
        `$1${generated}\n`,
      );
    }

    await writeGeneratedFile(composePath, updated, false);
  }
}

// ─── Env keys metadata (reads the generated env registry) ───────────────────

const ENV_KEYS_OUTPUT = `${GENERATED_DIR}/env/keys.ts`;

/** Serializable metadata for a single env key. */
// eslint-disable-next-line typescript/consistent-type-definitions, @typescript-eslint/consistent-type-definitions -- Must be a type alias, not an interface: only aliases get the implicit index signature that lets EnvKeyMeta[] flow straight into jsonToTs(WidgetData) without a cast.
export type EnvKeyMeta = {
  key: string;
  module: string;
  comment: string;
  example: string;
  sensitive: boolean;
  fieldType: EnvFieldType;
  options?: string[];
  onboardingRequired: boolean;
  onboardingStep?: number;
  onboardingGroup?: string;
  autoGenerate?: "hex32" | "hex64";
  provider?: EnvKeyProvider;
};

/** Provider metadata with the key link resolved. */
// eslint-disable-next-line typescript/consistent-type-definitions, @typescript-eslint/consistent-type-definitions -- Type alias for the same jsonToTs index-signature reason as EnvKeyMeta.
export type EnvKeyProvider = {
  name: string;
  group: ProviderGroup;
  keyUrl: string;
  check?: {
    url: ProviderKeyCheck["url"];
    method: ProviderKeyCheck["method"];
    auth: ProviderKeyCheck["auth"];
  };
};

const URL_IN_COMMENT = /https?:\/\/[^\s),]+/;

/**
 * Resolves the key link: explicit keyUrl, else the first URL in the comment.
 * An empty link fails the provider catalog test (providers/catalog.test.ts).
 */
function resolveProvider(
  provider: EnvProviderMeta | undefined,
  comment: string,
): EnvKeyProvider | undefined {
  if (!provider) {
    return undefined;
  }
  const keyUrl =
    provider.keyUrl ??
    URL_IN_COMMENT.exec(comment)?.[0]?.replace(/\.$/, "") ??
    "";
  return {
    name: provider.name,
    group: provider.group,
    keyUrl,
    ...(provider.check
      ? {
          check: {
            url: provider.check.url,
            method: provider.check.method,
            auth: provider.check.auth,
          },
        }
      : {}),
  };
}

const ENV_KEYS_HIDDEN_MODULES = new Set(["serverSystem"]);
const ENV_KEYS_SENSITIVE_PATTERNS = [
  "_KEY",
  "_SECRET",
  "_PASS",
  "_TOKEN",
  "_SID",
  "_CREDENTIAL",
  "PASSWORD",
  "JWT_SECRET",
  "CRON_SECRET",
  "ACCESS_KEY",
  "AUTH_TOKEN",
  "DATABASE_URL",
];

function isSensitiveKey(key: string, explicitSensitive?: boolean): boolean {
  if (explicitSensitive !== undefined) {
    return explicitSensitive;
  }
  const upper = key.toUpperCase();
  return ENV_KEYS_SENSITIVE_PATTERNS.some((p) => upper.includes(p));
}

function generateEnvKeysContent(keys: EnvKeyMeta[]): string {
  const header = sharedGenerateFileHeader(
    "AUTO-GENERATED ENV KEYS METADATA",
    "generators/env-keys",
    { "Keys found": keys.length },
  );

  const keysTs = jsonToTs(keys, 0, 0);

  return `${header}

/* eslint-disable prettier/prettier */

/**
 * Serializable metadata for a single env key.
 * Imported by settings definition to build flat requestFields.
 * NOT server-only - safe to import in client context.
 */
export type EnvFieldType =
  | "text"
  | "boolean"
  | "number"
  | "select"
  | "url"
  | "email"
  | "log-path";

export interface EnvKeyMeta {
  key: string;
  module: string;
  comment: string;
  example: string;
  sensitive: boolean;
  fieldType: EnvFieldType;
  options?: string[];
  onboardingRequired: boolean;
  onboardingStep?: number;
  onboardingGroup?: string;
  autoGenerate?: "hex32" | "hex64";
  /** Set when the key is an AI, media or search provider key. */
  provider?: {
    name: string;
    group: "chat" | "uncensored" | "media" | "search";
    keyUrl: string;
    check?: {
      url: string;
      method: "GET" | "POST";
      auth: "bearer" | "token" | "x-api-key";
    };
  };
}

/**
 * All configured env keys with their metadata.
 * Auto-generated - do not edit manually.
 */
export const ENV_KEYS = ${keysTs} as const satisfies readonly EnvKeyMeta[];

export type EnvKeyName = (typeof ENV_KEYS)[number]["key"];
`;
}

async function generateEnvKeys(
  ctx: GeneratorContext,
  modules: readonly ValidatedEnvModule[],
): Promise<number> {
  // Import each validated env module's `examples` export straight from SOURCE — not
  // from the just-written @/generated/env/index — so a single run always sees fresh
  // data (no ESM-cache staleness, no second pass).
  const envExampleListSchema = z
    .array(
      z.custom<EnvExample>(
        (val) => typeof val === "object" && val !== null && "key" in val,
      ),
    )
    .optional();
  const moduleExamples = await Promise.all(
    modules.map(async (m) => {
      const parsedMod = z
        .object({ [m.examplesExportName]: envExampleListSchema })
        .safeParse(
          await import(
            /* webpackIgnore: true */ /* turbopackIgnore: true */ toImportUrl(
              m.filePath,
            )
          ),
        );
      return {
        moduleName: m.moduleName,
        examples: parsedMod.success
          ? (parsedMod.data[m.examplesExportName] ?? [])
          : [],
      };
    }),
  );

  const keys: EnvKeyMeta[] = [];
  const seenKeys = new Set<string>();

  for (const { moduleName, examples } of moduleExamples) {
    if (ENV_KEYS_HIDDEN_MODULES.has(moduleName)) {
      continue;
    }
    for (const ex of examples) {
      if (seenKeys.has(ex.key)) {
        continue;
      }
      seenKeys.add(ex.key);
      keys.push({
        key: ex.key,
        module: moduleName,
        comment: ex.comment ?? "",
        example: ex.example === false ? "" : (ex.example ?? ""),
        sensitive: isSensitiveKey(ex.key, ex.sensitive),
        fieldType: ex.fieldType ?? "text",
        options: ex.options ? [...ex.options] : undefined,
        onboardingRequired: ex.onboardingRequired ?? false,
        onboardingStep: ex.onboardingStep,
        onboardingGroup: ex.onboardingGroup,
        autoGenerate: ex.autoGenerate,
        provider: resolveProvider(ex.provider, ex.comment ?? ""),
      });
    }
  }

  await writeGeneratedFile(ENV_KEYS_OUTPUT, generateEnvKeysContent(keys));
  ctx.logger.debug(`Collected ${keys.length} env keys`);
  return keys.length;
}

export const generator: GeneratorDefinition = {
  key: "env",
  // Must run before `definitionModules` are imported: `src/vibe/env/settings/definition.ts`
  // statically imports `ENV_KEYS` from `@/generated/env/keys` at module evaluation time.
  phase: "pre-def",
  needs: {},
  cacheKey: "env",
  findInputs() {
    const apiDir = getApiDir();
    const configDir = join(process.cwd(), "src", "config");
    return [
      ...findFilesRecursively(apiDir, "env.ts"),
      ...findFilesRecursively(configDir, "env.ts"),
      ...findFilesRecursively(apiDir, "env-client.ts"),
      ...findFilesRecursively(configDir, "env-client.ts"),
    ].toSorted();
  },
  /**
   * Only the env-keys registry, which every successful run writes. The server
   * and client env modules are skipped under `dryRun`, and the Dockerfile /
   * compose rewrites only happen when those files exist — none of them is a
   * reliable "this generator has run" marker.
   */
  output: ENV_KEYS_OUTPUT,
  async generate(ctx) {
    const env = await EnvGeneratorRepository.generateEnv(ctx);
    const keyCount = await generateEnvKeys(ctx, env.modules);
    return {
      summary: `env (${env.serverEnvFiles} server, ${env.clientEnvFiles} client); env keys (${keyCount})`,
      counts: {
        serverModules: env.serverEnvFiles,
        clientModules: env.clientEnvFiles,
        envKeys: keyCount,
      },
    };
  },
};
