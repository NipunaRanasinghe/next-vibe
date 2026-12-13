/**
 * Endpoints Meta Generator Repository
 *
 * Generates per-locale static metadata files for the tools modal.
 * Output: src/generated/endpoints/meta/{locale}.ts
 *
 * Each file exports a typed `endpointsMeta` array with pre-translated display
 * fields (title, description, category, tags) plus raw structural data
 * (method, path, allowedRoles, aliases, icon, toolName).
 *
 * These files are pure data - no TS imports of definition files - so they are
 * tiny, fast, and safe to import on any platform including the client.
 */

import "server-only";

import { join } from "node:path";

import { z } from "zod";

import { GENERATED_DIR, VIBE_DIR } from "@/env/paths";

import {
  filterUserPermissionRoles,
  PlatformMarker,
  UserRole,
} from "../../../identity/roles/enum";
import { formatCount, formatWarning } from "../../../logger/formatters";
import type { EndpointLogger } from "../../../logger/types";
import { Platform } from "../../../platforms/platforms";
import {
  getPreferredToolName,
  pathSegmentsToToolName,
} from "../../core-utils/path";
import type {
  GeneratorContext,
  GeneratorResult,
} from "../../generators/shared/shared-inputs";
import {
  generateFileHeader,
  getRelativeImportPath,
  jsonToTs,
  toImportUrl,
  toPosixPath,
  writeGeneratedFile,
} from "../../generators/shared/utils";
import type { CountryLanguage } from "../../i18n/core/config";
import { getLanguageFromLocale } from "../../i18n/core/language-utils";
import { permissionsRegistry } from "../../permissions/registry";
import type { WidgetData } from "../../utils/json";
import { parseError } from "../../utils/parse-error";
import type { ApiSection, CreateApiEndpointAny } from "../endpoint-base";
import type { EndpointMeta } from "../endpoints-meta";
import { ALL_METHODS, Methods } from "../enums";
import { resolveResourceView } from "../resource-view-resolver";
import {
  endpointUiMetaSchema,
  getEndpointUiHints,
  isServerUiEligibilityEndpoint,
} from "../ui-metadata";

const OUTPUT_DIR = `${GENERATED_DIR}/endpoints/meta`;

/**
 * Where EndpointMeta actually lives. The emitted import resolves from the
 * generated file's directory, not this one — a hand-written "../endpoints-meta"
 * pointed at <generated>/endpoints/endpoints-meta, which does not exist.
 */
const ENDPOINTS_META_MODULE = `${VIBE_DIR}/core/definition/endpoints-meta.ts`;
/** Entries per typed array literal in a generated locale file (see renderFile). */
const META_CHUNK_SIZE = 200;

const definitionModuleSchema = z.custom<{ default?: ApiSection }>(
  (val) => typeof val === "object" && val !== null,
);

const exampleRecordMapSchema = z.record(
  z.string(),
  z.record(
    z.string(),
    z.custom<WidgetData>(() => true),
  ),
);

function parseExampleMap(
  raw: Parameters<typeof exampleRecordMapSchema.safeParse>[0],
): Record<string, Record<string, WidgetData>> | undefined {
  const parsed = exampleRecordMapSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

// ─── Types ───────────────────────────────────────────────────────────────────

/** Entry shape while building: carries canonicalName, stripped before emit. */
type EndpointMetaDraft = EndpointMeta & { canonicalName: string };
type LoadedEndpoint = Pick<EndpointMeta, "ui" | "uiHints"> & {
  definition: CreateApiEndpointAny;
};

function endpointRegistryKey(method: string, path: readonly string[]): string {
  return JSON.stringify([method, ...path]);
}

// ─── Repository ──────────────────────────────────────────────────────────────

/**
 * Generate per-locale endpoint metadata and the locale-independent pin and
 * policy catalogs. Pre-translates via each endpoint's own scopedTranslation.
 */
export async function generateEndpointsMeta(
  ctx: GeneratorContext,
): Promise<GeneratorResult> {
  return EndpointsMetaGenerator.run(ctx, OUTPUT_DIR);
}

class EndpointsMetaGenerator {
  /** Locales we generate metadata for */
  private static readonly GENERATE_LOCALES: CountryLanguage[] = [
    "en-US",
    "de-DE",
    "pl-PL",
    "fr-FR",
    "it-IT",
    "es-ES",
    "sk-SK",
    "hi-IN",
    "pt-BR",
    "id-ID",
  ];

  /** Mapping from CountryLanguage to short file basename */
  private static readonly LOCALE_FILE_NAMES: Partial<
    Record<CountryLanguage, string>
  > = {
    "en-US": "en",
    "de-DE": "de",
    "pl-PL": "pl",
    "fr-FR": "fr",
    "it-IT": "it",
    "es-ES": "es",
    "sk-SK": "sk",
    "hi-IN": "hi",
    "pt-BR": "pt",
    "id-ID": "id",
  };

  private static readonly HTTP_METHODS: readonly Methods[] = ALL_METHODS;

  static async run(
    ctx: GeneratorContext,
    outputDir: string,
  ): Promise<GeneratorResult> {
    const { logger } = ctx;
    const definitionFiles = ctx.files.definition;
    const routeFiles = ctx.files.route;

    {
      logger.debug(`Found ${definitionFiles.length} definition files`);

      // ── 2. Filter to only definitions with a matching route ──────────────
      const routeFilesSet = new Set(routeFiles);
      const definitionsWithoutRoute: string[] = [];
      const validDefinitionFiles: string[] = [];

      for (const defFile of definitionFiles) {
        const routePath = defFile.replace("/definition.ts", "/route.ts");
        if (!routeFilesSet.has(routePath)) {
          definitionsWithoutRoute.push(defFile);
        } else {
          validDefinitionFiles.push(defFile);
        }
      }

      if (definitionsWithoutRoute.length > 0) {
        const cwdPosix = toPosixPath(process.cwd());
        const defList = definitionsWithoutRoute
          .map(
            (d) =>
              `    • ${toPosixPath(d).replace(cwdPosix, "").replace(/^\//, "")}`,
          )
          .join("\n");
        logger.warn(
          formatWarning(
            `Skipped ${formatCount(definitionsWithoutRoute.length, "definition")} without matching route:\n${defList}`,
          ),
        );
      }

      // ── 3. Load all definitions once ────────────────────────────────────
      const loadedEndpoints = await EndpointsMetaGenerator.loadDefinitions(
        validDefinitionFiles,
        logger,
      );

      logger.debug(
        `Loaded ${loadedEndpoints.length} endpoint definitions (method entries)`,
      );

      // ── 4. Generate default-pins.ts (locale-independent) ────────────────
      let filesWritten = 0;
      const defaultPinsFile = join(outputDir, "default-pins.ts");
      const defaultPinsContent =
        EndpointsMetaGenerator.renderDefaultPins(loadedEndpoints);
      await writeGeneratedFile(defaultPinsFile, defaultPinsContent);
      filesWritten++;

      const aiToolPolicyFile = join(outputDir, "ai-tool-policy.ts");
      await writeGeneratedFile(
        aiToolPolicyFile,
        EndpointsMetaGenerator.renderAiToolPolicy(
          loadedEndpoints,
          aiToolPolicyFile,
        ),
      );
      filesWritten++;

      await writeGeneratedFile(
        join(outputDir, "admin-tool-count.ts"),
        EndpointsMetaGenerator.renderAdminToolCount(loadedEndpoints),
      );
      filesWritten++;

      await writeGeneratedFile(
        join(outputDir, "featured-public-tools.ts"),
        EndpointsMetaGenerator.renderFeaturedPublicTools(loadedEndpoints),
      );
      filesWritten++;

      // ── 5. Generate one file per locale ─────────────────────────────────

      for (const locale of EndpointsMetaGenerator.GENERATE_LOCALES) {
        const fileName =
          EndpointsMetaGenerator.LOCALE_FILE_NAMES[locale] ?? locale;
        const outputFile = join(outputDir, `${fileName}.ts`);

        // Run collision detection only on the first locale pass (names are locale-independent)
        const entries = EndpointsMetaGenerator.serializeForLocale(
          loadedEndpoints,
          locale,
          logger,
        );
        const content = EndpointsMetaGenerator.renderFile(
          entries,
          locale,
          outputFile,
        );

        await writeGeneratedFile(outputFile, content);
        filesWritten++;

        logger.debug(`Wrote ${entries.length} entries → ${outputFile}`);
      }

      return {
        summary: `endpoints meta (${loadedEndpoints.length} endpoints, ${filesWritten} files)`,
        counts: { endpoints: loadedEndpoints.length, files: filesWritten },
      };
    }
  }

  // ─── Private helpers ────────────────────────────────────────────────────

  /**
   * Import a single definition file and safely access its default export,
   * retrying once on Bun TDZ race errors (both import and .default access).
   */
  private static async importDefinitionFile(
    defFile: string,
    logger: EndpointLogger,
  ): Promise<ApiSection | null> {
    const tryImport = async (): Promise<{ default?: ApiSection } | null> => {
      try {
        return definitionModuleSchema.parse(
          await import(
            /* webpackIgnore: true */ /* turbopackIgnore: true */ toImportUrl(
              defFile,
            )
          ),
        );
      } catch (error) {
        const msg = parseError(error).message;
        if (msg.includes("before initialization")) {
          await new Promise((resolve) => {
            setTimeout(resolve, 10);
          });
          try {
            return definitionModuleSchema.parse(
              await import(
                /* webpackIgnore: true */ /* turbopackIgnore: true */ toImportUrl(
                  defFile,
                )
              ),
            );
          } catch (retryError) {
            logger.warn(
              `Could not load definition: ${defFile} - ${parseError(retryError).message}`,
            );
            return null;
          }
        }
        logger.warn(`Could not load definition: ${defFile} - ${msg}`);
        return null;
      }
    };

    const mod = await tryImport();
    if (!mod) {
      return null;
    }

    // Access .default with retry - Bun plugin race can throw TDZ here too
    let defaultExport: ApiSection | undefined;
    try {
      defaultExport = mod.default;
    } catch (error) {
      const msg = parseError(error).message;
      if (msg.includes("before initialization")) {
        await new Promise((resolve) => {
          setTimeout(resolve, 10);
        });
        try {
          defaultExport = mod.default;
        } catch (retryError) {
          logger.warn(
            `Could not access default export: ${defFile} - ${parseError(retryError).message}`,
          );
          return null;
        }
      } else {
        logger.warn(`Could not access default export: ${defFile} - ${msg}`);
        return null;
      }
    }

    return defaultExport ?? null;
  }

  /**
   * Dynamically import each definition file and collect one entry per
   * (definition file × HTTP method).
   *
   * Imports run in parallel via Promise.all — each file is an independent
   * ESM module and Bun deduplicates concurrent requests to the same module.
   * This is the primary performance bottleneck (~60-70% of gen time when sequential).
   */
  private static async loadDefinitions(
    defFiles: string[],
    logger: EndpointLogger,
  ): Promise<LoadedEndpoint[]> {
    const imported = await Promise.all(
      defFiles.map((defFile) =>
        EndpointsMetaGenerator.importDefinitionFile(defFile, logger),
      ),
    );

    const registered = new Map<string, CreateApiEndpointAny | null>();
    const definitions: CreateApiEndpointAny[] = [];

    for (const defaultExport of imported) {
      if (!defaultExport || typeof defaultExport !== "object") {
        continue;
      }
      for (const method of EndpointsMetaGenerator.HTTP_METHODS) {
        const definition = defaultExport[method];
        if (!definition) {
          continue;
        }
        definitions.push(definition);
        if (definition.method === method) {
          const refKey = endpointRegistryKey(method, definition.path);
          registered.set(refKey, registered.has(refKey) ? null : definition);
        }
      }
    }

    const results: LoadedEndpoint[] = definitions.map((definition) => {
      const uiHints = getEndpointUiHints(definition);
      if (!definition.ui) {
        return { definition, uiHints };
      }
      const { view, ...ui } = definition.ui;
      const location = `${definition.method} ${definition.path.join("/")}`;
      const resolved =
        view &&
        resolveResourceView(definition, view, (ref) =>
          registered.get(endpointRegistryKey(ref.method, ref.path)),
        );
      if (resolved && !resolved.ok) {
        for (const issue of resolved.issues) {
          logger.warn(
            `Invalid UI metadata for ${location}: view.${issue.path}: ${issue.message}`,
          );
        }
        return { definition, uiHints };
      }
      const parsed = endpointUiMetaSchema.safeParse({
        ...ui,
        ...(resolved && { view: resolved.plan.view }),
      });
      if (!parsed.success) {
        logger.warn(
          `Invalid UI metadata for ${location}: ${parsed.error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`).join("; ")}`,
        );
        return { definition, uiHints };
      }
      return { definition, ui: parsed.data, uiHints };
    });

    const serverReadPaths = new Set(
      results
        .filter(({ definition }) => isServerUiEligibilityEndpoint(definition))
        .map(({ definition }) => JSON.stringify(definition.path)),
    );
    return results.map((entry) => {
      const read = entry.ui?.eligibility?.endpoint;
      if (read && !serverReadPaths.has(JSON.stringify(read.path))) {
        logger.warn(
          `UI eligibility needs a registered server read for ${entry.definition.method} ${entry.definition.path.join("/")}`,
        );
        return { ...entry, ui: undefined };
      }
      return entry;
    });
  }

  /**
   * Serialize all loaded definitions for a single locale.
   * Translates title, description, category, and tags at generation time.
   * Runs alias collision detection and logs pretty errors for any conflicts.
   */
  private static serializeForLocale(
    loaded: LoadedEndpoint[],
    locale: CountryLanguage,
    logger: EndpointLogger,
  ): EndpointMeta[] {
    const entries: EndpointMetaDraft[] = loaded.map((loadedEndpoint) => {
      const { definition, ui, uiHints } = loadedEndpoint;
      const translator = definition.scopedTranslation.scopedT(locale);

      // Translate title & description via the endpoint's own scoped i18n
      const title = translator.t(definition.title);
      const titleShort = translator.t(definition.titleShort);
      const description = translator.t(definition.description);
      const category: string = definition.category;
      const subCategory: string = definition.subCategory ?? "";

      // Translate tags via scoped i18n
      const tags = (definition.tags ?? []).map((tag: string) => {
        try {
          return translator.t(tag);
        } catch {
          return tag;
        }
      });

      const toolName = getPreferredToolName(definition);
      const canonicalName = pathSegmentsToToolName(
        definition.path,
        definition.method,
      );
      // aliases = all aliases except the first (which is the preferred/toolName)
      const rawAliases: string[] = definition.aliases
        ? [...definition.aliases]
        : [];
      const aliases = rawAliases.length > 1 ? rawAliases.slice(1) : [];

      // Merge example requests + urlPathParams into flat inputs map
      let examples: EndpointMeta["examples"];
      if (definition.examples) {
        const requestsMap = parseExampleMap(definition.examples.requests);
        const urlParamsMap = parseExampleMap(definition.examples.urlPathParams);
        const responsesMap = parseExampleMap(definition.examples.responses);
        const allKeys = new Set([
          ...Object.keys(requestsMap ?? {}),
          ...Object.keys(urlParamsMap ?? {}),
        ]);
        const inputs: Record<string, Record<string, WidgetData>> = {};
        for (const key of allKeys) {
          inputs[key] = {
            ...requestsMap?.[key],
            ...urlParamsMap?.[key],
          };
        }
        examples = {
          ...(allKeys.size > 0 ? { inputs } : {}),
          ...(responsesMap ? { responses: responsesMap } : {}),
        };
        if (!examples.inputs && !examples.responses) {
          examples = undefined;
        }
      }

      return {
        toolName,
        canonicalName,
        method: definition.method,
        path: [...definition.path],
        // Copy verbatim. The previous `.map(String)` was a runtime no-op (these are
        // already the role enum's string values) that only widened the type to
        // string[], which made permissionsRegistry's typed API uncallable from meta.
        allowedRoles: definition.allowedRoles
          ? [...definition.allowedRoles]
          : [],
        aliases,
        ...(definition.admin ? { admin: definition.admin } : {}),
        ...(definition.navigation ? { navigation: definition.navigation } : {}),
        ...(ui ? { ui } : {}),
        ...(uiHints?.paged || uiHints?.companyInput ? { uiHints } : {}),
        title,
        titleShort,
        description,
        icon: definition.icon,
        category,
        subCategory,
        tags,
        ...(definition.credits && definition.credits > 0
          ? { credits: definition.credits }
          : {}),
        ...(definition.requiresConfirmation
          ? { requiresConfirmation: true }
          : {}),
        ...(definition.defaultAiPinned
          ? {
              defaultAiPinned: [
                ...filterUserPermissionRoles(definition.defaultAiPinned),
              ],
            }
          : {}),
        ...(definition.defaultWebPinned
          ? {
              defaultWebPinned: [
                ...filterUserPermissionRoles(definition.defaultWebPinned),
              ],
            }
          : {}),
        ...(examples ? { examples } : {}),
      };
    });

    // ── Duplicate alias detection (within a single endpoint) ─────────────
    if (logger) {
      const dupeLines: string[] = [];
      for (const entry of entries) {
        const allNames = [entry.toolName, ...entry.aliases];
        const seen = new Set<string>();
        const dupes = new Set<string>();
        for (const name of allNames) {
          if (seen.has(name)) {
            dupes.add(name);
          }
          seen.add(name);
        }
        if (dupes.size > 0) {
          dupeLines.push(
            `   ${entry.canonicalName} has duplicate aliases: ${[...dupes].map((d) => `"${d}"`).join(", ")}`,
          );
        }
      }
      if (dupeLines.length > 0) {
        logger.warn(
          `⚠️  Duplicate aliases detected (${dupeLines.length} endpoint${dupeLines.length === 1 ? "" : "s"}):\n${dupeLines.join("\n")}`,
        );
      }
    }

    // ── Alias collision detection (across endpoints) ──────────────────────
    // Every name that an endpoint claims (toolName + all aliases) must be unique.
    // Map: name → set of canonicalNames that claim it.
    const nameOwners = new Map<string, Set<string>>();
    for (const entry of entries) {
      const allNames = [entry.toolName, ...entry.aliases];
      for (const name of allNames) {
        const owners = nameOwners.get(name) ?? new Set<string>();
        owners.add(entry.canonicalName);
        nameOwners.set(name, owners);
      }
    }

    const collisions = [...nameOwners.entries()].filter(
      ([, owners]) => owners.size > 1,
    );

    if (collisions.length > 0 && logger) {
      const lines: string[] = [
        `⚠️  Alias collision across endpoints (${collisions.length} conflict${collisions.length === 1 ? "" : "s"}):`,
      ];
      for (const [name, owners] of collisions) {
        lines.push(`   "${name}" claimed by:`);
        for (const owner of owners) {
          lines.push(`     • ${owner}`);
        }
      }
      logger.warn(lines.join("\n"));
    }

    // Strip internal-only canonicalName before returning
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    return entries.map(({ canonicalName: _canonicalName, ...rest }) => rest);
  }

  private static renderAdminToolCount(loaded: LoadedEndpoint[]): string {
    const allPlatforms = Object.values(Platform);
    const adminTools = new Set<string>();
    const cloudAdminTools = new Set<string>();
    for (const { definition } of loaded) {
      const { allowedRoles } = definition;
      if (!allowedRoles?.includes(UserRole.ADMIN)) {
        continue;
      }
      // Generation can run in cloud production. Evaluate platform access
      // independently of that environment, then count its extra exclusion.
      const platformRoles = allowedRoles.filter(
        (role) => role !== PlatformMarker.PRODUCTION_OFF,
      );
      if (
        !allPlatforms.some(
          (platform) =>
            permissionsRegistry.checkPlatformAccess(platformRoles, platform)
              .allowed,
        )
      ) {
        continue;
      }
      const key = `${definition.path.join("/")}|${definition.method}`;
      adminTools.add(key);
      if (!allowedRoles.includes(PlatformMarker.PRODUCTION_OFF)) {
        cloudAdminTools.add(key);
      }
    }
    const header = generateFileHeader(
      "AUTO-GENERATED FILE - DO NOT EDIT",
      "generators/endpoints-meta",
    );
    return `${header}\n\nexport const ADMIN_TOOL_COUNT = ${adminTools.size};\nexport const CLOUD_ADMIN_TOOL_COUNT = ${cloudAdminTools.size};\n`;
  }

  /** Signed-out /tools needs labels and permissions without loading definitions. */
  private static renderFeaturedPublicTools(loaded: LoadedEndpoint[]): string {
    const destinations = [
      { alias: "models", path: "models" },
      { alias: "forum-threads", path: "threads/public" },
      { alias: "refusal-index-leaderboard", path: "story/refusal-index" },
    ];
    const entries = destinations.flatMap(({ alias, path }) => {
      const endpoint = loaded.find(
        ({ definition }) =>
          definition.method === Methods.GET &&
          definition.aliases?.includes(alias),
      )?.definition;
      if (!endpoint) {
        return [];
      }
      const titles = Object.fromEntries(
        EndpointsMetaGenerator.GENERATE_LOCALES.map((locale) => [
          getLanguageFromLocale(locale),
          endpoint.scopedTranslation
            .scopedT(locale)
            .t(endpoint.titleShort ?? endpoint.title),
        ]),
      );
      return [
        { alias, path, allowedRoles: [...endpoint.allowedRoles], titles },
      ];
    });
    const header = generateFileHeader(
      "AUTO-GENERATED FILE - DO NOT EDIT",
      "generators/endpoints-meta",
    );
    return `${header}\n\nexport const featuredPublicTools = ${jsonToTs(entries)} as const;\n`;
  }

  /**
   * Render the TypeScript source for one locale file.
   * Pure data export - no imports of definition files.
   */
  private static renderFile(
    entries: EndpointMeta[],
    locale: CountryLanguage,
    outputFile: string,
  ): string {
    // eslint-disable-next-line i18next/no-literal-string
    const header = generateFileHeader(
      "AUTO-GENERATED FILE - DO NOT EDIT",
      "generators/endpoints-meta",
      { locale, entries: entries.length },
    );

    // One array literal with ~1000 differently shaped entries makes tsc give up
    // with TS2590 ("union type too complex"). Typed chunks keep each literal small.
    const chunkNames: string[] = [];
    const chunks: string[] = [];
    for (let start = 0; start < entries.length; start += META_CHUNK_SIZE) {
      const name = `chunk${chunkNames.length}`;
      chunkNames.push(name);
      chunks.push(
        `const ${name}: EndpointMeta[] = ${jsonToTs(entries.slice(start, start + META_CHUNK_SIZE))};`,
      );
    }
    const spread = chunkNames.map((name) => `...${name}`).join(", ");

    // eslint-disable-next-line i18next/no-literal-string
    return `${header}

import type { EndpointMeta } from "${getRelativeImportPath(ENDPOINTS_META_MODULE, outputFile)}";

${chunks.join("\n\n")}

export const endpointsMeta: EndpointMeta[] = [${spread}];
`;
  }

  private static renderAiToolPolicy(
    loaded: Array<{ definition: CreateApiEndpointAny }>,
    outputFile: string,
  ): string {
    const entries = loaded.map(({ definition }) => {
      const aiEnabled = definition.navigation?.aiEnabled;
      const configuredWhen = definition.admin?.configuredWhen;
      return {
        toolName: getPreferredToolName(definition),
        category: definition.category,
        ...(aiEnabled === undefined ? {} : { navigation: { aiEnabled } }),
        ...(configuredWhen === undefined ? {} : { admin: { configuredWhen } }),
      };
    });
    const header = generateFileHeader(
      "AUTO-GENERATED FILE - DO NOT EDIT",
      "generators/endpoints-meta",
      { entries: entries.length },
    );

    return `${header}

import type { EndpointMeta } from "${getRelativeImportPath(ENDPOINTS_META_MODULE, outputFile)}";

type AiToolPolicyEntry = Pick<
  EndpointMeta,
  "toolName" | "category" | "navigation" | "admin"
>;

export const aiToolPolicy: AiToolPolicyEntry[] = ${jsonToTs(entries)};
`;
  }

  /** Render a role→ids map as a TypeScript object literal, sorted by role key. */
  private static renderRoleMap(map: Map<string, string[]>): string {
    const entries = [...map.entries()]
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([role, ids]) => {
        const roleKey = JSON.stringify(role);
        const idsInline = `[${ids.map((id) => JSON.stringify(id)).join(", ")}]`;
        const singleLine = `  ${roleKey}: ${idsInline},`;
        if (singleLine.length <= 80) {
          return singleLine;
        }
        const idLines = ids
          .map((id) => `    ${JSON.stringify(id)},`)
          .join("\n");
        return `  ${roleKey}: [\n${idLines}\n  ],`;
      })
      .join("\n");
    return `{\n${entries}\n}`;
  }

  /**
   * Build default-pins.ts: pre-computed role → alias[] maps derived from
   * defaultAiPinned / defaultWebPinned flags on definitions.
   * Locale-independent - role values are enum string keys.
   */
  private static renderDefaultPins(
    loaded: Array<{ definition: CreateApiEndpointAny }>,
  ): string {
    const aiPinsByRole = new Map<string, string[]>();
    const webPinsByRole = new Map<string, string[]>();

    for (const { definition } of loaded) {
      const preferredName = getPreferredToolName(definition);
      const aiRoles =
        definition.defaultAiPinned &&
        filterUserPermissionRoles(definition.defaultAiPinned);
      const webRoles =
        definition.defaultWebPinned &&
        filterUserPermissionRoles(definition.defaultWebPinned);

      if (aiRoles) {
        for (const role of aiRoles) {
          if (!aiPinsByRole.has(role)) {
            aiPinsByRole.set(role, []);
          }
          aiPinsByRole.get(role)!.push(preferredName);
        }
      }
      if (webRoles) {
        for (const role of webRoles) {
          if (!webPinsByRole.has(role)) {
            webPinsByRole.set(role, []);
          }
          webPinsByRole.get(role)!.push(preferredName);
        }
      }
    }

    // eslint-disable-next-line i18next/no-literal-string
    const header = generateFileHeader(
      "AUTO-GENERATED FILE - DO NOT EDIT",
      "generators/endpoints-meta",
      { entries: loaded.length },
    );

    // eslint-disable-next-line i18next/no-literal-string
    return `${header}

/**
 * Role → default AI-pinned tool aliases.
 * Derived from defaultAiPinned flags on endpoint definitions.
 * Replaces manual DEFAULT_TOOL_IDS_* arrays in constants.ts.
 */
export const DEFAULT_AI_PINNED_IDS: Record<string, string[]> = ${EndpointsMetaGenerator.renderRoleMap(aiPinsByRole)};

/**
 * Role → default web-sidebar-pinned tool aliases.
 * Derived from defaultWebPinned flags on endpoint definitions.
 */
export const DEFAULT_WEB_PINNED_IDS: Record<string, string[]> = ${EndpointsMetaGenerator.renderRoleMap(webPinsByRole)};
`;
  }
}
