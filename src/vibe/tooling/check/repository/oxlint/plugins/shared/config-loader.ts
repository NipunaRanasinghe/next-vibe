/**
 * Shared Plugin Configuration Loader
 *
 * Provides typesafe configuration loading for Oxlint JS plugins.
 * Handles all runtime scenarios:
 * - Bun runtime (direct TypeScript support)
 * - Node.js runtime (requires compiled JS or ts-node)
 * - Source directory (development)
 * - NPM package (installed in node_modules)
 * - Compiled output (dist folder)
 */

import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { findCheckConfigRoot } from "../../../../config/find-root";
import type {
  BoilerplatePluginConfig,
  CheckConfig,
  I18nPluginConfig,
  JsxCapitalizationPluginConfig,
  LintConfigObject,
  LintConfigValue,
  RestrictedSyntaxPluginConfig,
} from "../../../../config/types";

// ============================================================
// Types
// ============================================================

/** Plugin names for type-safe config loading */
type PluginName =
  | "oxlint-plugin-i18n/no-literal-string"
  | "oxlint-plugin-jsx-capitalization/jsx-capitalization"
  | "oxlint-plugin-restricted/no-unknown"
  | "oxlint-plugin-restricted/no-object-type"
  | "oxlint-plugin-restricted/no-throw"
  | "oxlint-plugin-restricted/no-jsx-in-object-literal"
  | "oxlint-plugin-restricted/no-raw-fetch"
  | "oxlint-plugin-restricted/no-as-assertion"
  | "oxlint-plugin-restricted/no-browser-globals"
  | "oxlint-plugin-restricted/no-endpoints-page-in-server-entry"
  | "oxlint-plugin-restricted/no-server-only-in-client"
  | "oxlint-plugin-boilerplate/route-pattern";

/** Map plugin names to their config types */
interface PluginConfigMap {
  "oxlint-plugin-i18n/no-literal-string": I18nPluginConfig;
  "oxlint-plugin-jsx-capitalization/jsx-capitalization": JsxCapitalizationPluginConfig;
  "oxlint-plugin-restricted/no-unknown": RestrictedSyntaxPluginConfig;
  "oxlint-plugin-restricted/no-object-type": RestrictedSyntaxPluginConfig;
  "oxlint-plugin-restricted/no-throw": RestrictedSyntaxPluginConfig;
  "oxlint-plugin-restricted/no-jsx-in-object-literal": RestrictedSyntaxPluginConfig;
  "oxlint-plugin-restricted/no-raw-fetch": RestrictedSyntaxPluginConfig;
  "oxlint-plugin-restricted/no-as-assertion": RestrictedSyntaxPluginConfig;
  "oxlint-plugin-restricted/no-browser-globals": RestrictedSyntaxPluginConfig;
  "oxlint-plugin-restricted/no-endpoints-page-in-server-entry": RestrictedSyntaxPluginConfig;
  "oxlint-plugin-restricted/no-server-only-in-client": RestrictedSyntaxPluginConfig;
  "oxlint-plugin-boilerplate/route-pattern": BoilerplatePluginConfig;
}

/** Result of loading config */
interface ConfigLoadResult<T> {
  success: boolean;
  config: T | null;
  source: "rule-config" | "direct-export" | "default" | "error";
  error?: string;
}

/** Error messages for plugin rules (can be customized) */
interface PluginMessages {
  [key: string]: string;
}

// ============================================================
// Singleton Cache
// ============================================================

/** Cached check config (singleton across all plugins) */
let cachedCheckConfig: CheckConfig | null = null;
let configLoadAttempted = false;

/** Plugin-specific config caches */
const pluginConfigCache: {
  [K in PluginName]?: ConfigLoadResult<PluginConfigMap[K]>;
} = {};

// ============================================================
// Config File Discovery
// ============================================================

/**
 * Find the project root by looking for check.config.ts
 * Searches upward from current working directory
 */
function findProjectRoot(): string {
  const cwd = process.cwd();
  return (
    findCheckConfigRoot(cwd, ["check.config.ts", "check.config.js"]) ?? cwd
  );
}

/**
 * Get all possible config file paths to try
 */
function getConfigPaths(): string[] {
  const projectRoot = findProjectRoot();

  return [
    // TypeScript source (Bun runtime, development)
    resolve(projectRoot, "check.config.ts"),
    // JavaScript compiled (Node.js runtime, production)
    resolve(projectRoot, "check.config.js"),
    // NPM package scenarios
    resolve(projectRoot, "node_modules", "next-vibe", "check.config.js"),
    resolve(
      projectRoot,
      "node_modules",
      "next-vibe",
      "dist",
      "check.config.js",
    ),
  ];
}

// ============================================================
// Config Loading
// ============================================================

interface CheckConfigModule {
  default?: CheckConfig | (() => CheckConfig);
  config?: CheckConfig | (() => CheckConfig);
}

function extractCheckConfigFromModule(
  mod: CheckConfigModule | null | undefined,
): CheckConfig | null {
  if (!mod || typeof mod !== "object") {
    return null;
  }
  const exportedValue = mod.default ?? mod.config;
  if (!exportedValue) {
    return null;
  }
  return typeof exportedValue === "function" ? exportedValue() : exportedValue;
}

function isLintConfigObject(
  val: LintConfigValue | undefined,
): val is LintConfigObject {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function toStringArray(val: LintConfigValue | undefined): string[] | undefined {
  if (!Array.isArray(val)) {
    return undefined;
  }
  const out: string[] = [];
  for (const item of val) {
    if (typeof item === "string") {
      out.push(item);
    }
  }
  return out;
}

function parseExcludeObject(
  val: LintConfigValue | undefined,
): { exclude?: string[] } | undefined {
  if (!isLintConfigObject(val)) {
    return undefined;
  }
  return { exclude: toStringArray(val.exclude) };
}

function parseI18nConfig(raw: LintConfigValue): I18nPluginConfig | null {
  if (!isLintConfigObject(raw)) {
    return null;
  }
  return {
    words: parseExcludeObject(raw.words),
    "jsx-attributes": parseExcludeObject(raw["jsx-attributes"]),
    "object-properties": parseExcludeObject(raw["object-properties"]),
  };
}

function parseJsxCapitalizationConfig(
  raw: LintConfigValue,
): JsxCapitalizationPluginConfig | null {
  if (!isLintConfigObject(raw)) {
    return null;
  }
  return {
    excludedPaths: toStringArray(raw.excludedPaths),
    excludedFilePatterns: toStringArray(raw.excludedFilePatterns),
    typographyElements: toStringArray(raw.typographyElements),
    standaloneElements: toStringArray(raw.standaloneElements),
    svgElements: toStringArray(raw.svgElements),
    imageElements: toStringArray(raw.imageElements),
    commonUiElements: toStringArray(raw.commonUiElements),
  };
}

function parseRestrictedSyntaxConfig(
  raw: LintConfigValue,
): RestrictedSyntaxPluginConfig | null {
  if (!isLintConfigObject(raw)) {
    return null;
  }
  return {
    jsxAllowedProperties: toStringArray(raw.jsxAllowedProperties),
    noThrow: typeof raw.noThrow === "boolean" ? raw.noThrow : undefined,
    noUnknown: typeof raw.noUnknown === "boolean" ? raw.noUnknown : undefined,
    noObjectType:
      typeof raw.noObjectType === "boolean" ? raw.noObjectType : undefined,
    noAsAssertion:
      typeof raw.noAsAssertion === "boolean" ? raw.noAsAssertion : undefined,
  };
}

function parseBoilerplateConfig(
  raw: LintConfigValue,
): BoilerplatePluginConfig | null {
  if (!isLintConfigObject(raw)) {
    return null;
  }
  return {
    routeAllowedImports: toStringArray(raw.routeAllowedImports),
  };
}

const pluginParsers: {
  [K in PluginName]: (raw: LintConfigValue) => PluginConfigMap[K] | null;
} = {
  "oxlint-plugin-i18n/no-literal-string": parseI18nConfig,
  "oxlint-plugin-jsx-capitalization/jsx-capitalization":
    parseJsxCapitalizationConfig,
  "oxlint-plugin-restricted/no-unknown": parseRestrictedSyntaxConfig,
  "oxlint-plugin-restricted/no-object-type": parseRestrictedSyntaxConfig,
  "oxlint-plugin-restricted/no-throw": parseRestrictedSyntaxConfig,
  "oxlint-plugin-restricted/no-jsx-in-object-literal":
    parseRestrictedSyntaxConfig,
  "oxlint-plugin-restricted/no-raw-fetch": parseRestrictedSyntaxConfig,
  "oxlint-plugin-restricted/no-as-assertion": parseRestrictedSyntaxConfig,
  "oxlint-plugin-restricted/no-browser-globals": parseRestrictedSyntaxConfig,
  "oxlint-plugin-restricted/no-endpoints-page-in-server-entry":
    parseRestrictedSyntaxConfig,
  "oxlint-plugin-restricted/no-server-only-in-client":
    parseRestrictedSyntaxConfig,
  "oxlint-plugin-boilerplate/route-pattern": parseBoilerplateConfig,
};

/**
 * Load check.config.ts/js using require (works in Bun and Node)
 * Handles both object and function exports
 */
function loadCheckConfigSync(): CheckConfig | null {
  if (configLoadAttempted) {
    return cachedCheckConfig;
  }

  configLoadAttempted = true;

  const configPaths = getConfigPaths();

  for (const configPath of configPaths) {
    if (!existsSync(configPath)) {
      continue;
    }

    try {
      // Use require for synchronous loading (needed for plugin create() functions)
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- Plugin context requires sync loading
      const config = extractCheckConfigFromModule(require(configPath));
      if (!config) {
        continue;
      }

      cachedCheckConfig = config;
      return config;
    } catch {
      // Try next path
      continue;
    }
  }

  return null;
}

/**
 * Extract plugin options from check config rule definition
 * Rule format: ["error", { ...options }]
 */
function extractPluginOptions<K extends PluginName>(
  checkConfig: CheckConfig,
  pluginName: K,
): PluginConfigMap[K] | null {
  if (!checkConfig.oxlint.enabled) {
    return null;
  }

  const rules = checkConfig.oxlint.rules;
  if (!rules) {
    return null;
  }

  const ruleConfig = rules[pluginName];

  // Rule config can be:
  // - string: "error" | "warn" | "off"
  // - array: ["error", { ...options }]
  if (Array.isArray(ruleConfig) && ruleConfig.length >= 2) {
    const rawOptions = ruleConfig[1];
    if (rawOptions !== undefined) {
      return pluginParsers[pluginName](rawOptions);
    }
  }

  return null;
}

// ============================================================
// Public API
// ============================================================

/**
 * Load plugin configuration with full type safety
 *
 * Priority:
 * 1. Cached config (if already loaded)
 * 2. check.config.ts oxlint.rules[pluginName][1] (rule options)
 * 3. Default config (if provided)
 *
 * @param pluginName - Full plugin rule name (e.g., "oxlint-plugin-i18n/no-literal-string")
 * @param defaultConfig - Optional default configuration
 * @returns Type-safe plugin configuration
 */
export function loadPluginConfig<K extends PluginName>(
  pluginName: K,
  defaultConfig?: PluginConfigMap[K],
): ConfigLoadResult<PluginConfigMap[K]> {
  // Check cache first
  const cached = pluginConfigCache[pluginName];
  if (cached) {
    return cached;
  }

  // Try to load check config
  const checkConfig = loadCheckConfigSync();

  if (checkConfig) {
    // Try to extract plugin options from rule config
    const pluginOptions = extractPluginOptions(checkConfig, pluginName);

    if (pluginOptions) {
      const result: ConfigLoadResult<PluginConfigMap[K]> = {
        success: true,
        config: pluginOptions,
        source: "rule-config",
      };
      pluginConfigCache[pluginName] = result;
      return result;
    }
  }

  // Use default config if provided
  if (defaultConfig) {
    const result: ConfigLoadResult<PluginConfigMap[K]> = {
      success: true,
      config: defaultConfig,
      source: "default",
    };
    pluginConfigCache[pluginName] = result;
    return result;
  }

  // No config available
  const result: ConfigLoadResult<PluginConfigMap[K]> = {
    success: false,
    config: null,
    source: "error",
    error: `No configuration found for ${pluginName}`,
  };
  pluginConfigCache[pluginName] = result;
  return result;
}

/**
 * Create customizable error messages for a plugin
 * Allows users to override default messages via config
 *
 * @param defaults - Default message templates
 * @param overrides - User-provided message overrides
 * @returns Merged messages object
 */
export function createPluginMessages<T extends PluginMessages>(
  defaults: T,
  overrides?: Partial<T>,
): T {
  return { ...defaults, ...overrides };
}
