/**
 * Config Loader Service
 * Loads build configuration from files or inline data
 */

import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { z } from "zod";

import { toImportUrl } from "../../../core/generators/shared/utils";
import type { ResponseType } from "../../../core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "../../../core/route/response.schema";
import type { EndpointLogger } from "../../../logger/types";
import type { scopedTranslation } from "../i18n";

type ModuleT = ReturnType<typeof scopedTranslation.scopedT>["t"];

import type {
  BuildConfig,
  CopyConfig,
  FileToCompile,
  NpmPackageConfig,
} from "../definition";
import { ROOT_DIR } from "./constants";
import { outputFormatter } from "./output-formatter";

// ============================================================================
// Types
// ============================================================================

/** Inline configuration input matching request type */
interface InlineConfigInput {
  foldersToClean?: string[];
  filesToCompile?: FileToCompile[];
  filesOrFoldersToCopy?: CopyConfig[];
  npmPackage?: NpmPackageConfig;
}

/** Type for dynamically imported build config module */
interface BuildConfigModule {
  default: BuildConfig;
}

const buildConfigModuleSchema = z.custom<BuildConfigModule>(
  (val) =>
    typeof val === "object" &&
    val !== null &&
    "default" in val &&
    typeof val.default === "object" &&
    val.default !== null,
);

// ============================================================================
// Interface
// ============================================================================

interface IConfigLoader {
  /**
   * Load build configuration from file or inline data
   */
  load(
    configPath: string | undefined,
    inlineConfig: InlineConfigInput | undefined,
    output: string[],
    logger: EndpointLogger,
    t: ModuleT,
  ): Promise<ResponseType<BuildConfig>>;

  /**
   * Check if a config file exists
   */
  exists(configPath: string): boolean;

  /**
   * Validate that a module exports a valid build config
   */
  isValidBuildConfigModule(
    module: BuildConfigModule | Record<string, BuildConfig | undefined>,
  ): module is BuildConfigModule;
}

// ============================================================================
// Implementation
// ============================================================================

export class ConfigLoader implements IConfigLoader {
  async load(
    configPath: string | undefined,
    inlineConfig: InlineConfigInput | undefined,
    output: string[],
    logger: EndpointLogger,
    t: ModuleT,
  ): Promise<ResponseType<BuildConfig>> {
    // Use config file if path provided
    if (configPath) {
      const fullPath = resolve(ROOT_DIR, configPath);

      if (!existsSync(fullPath)) {
        return fail({
          message: t("errors.configNotFound", {
            path: configPath,
          }),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      output.push(
        outputFormatter.formatStep(
          t("messages.loadingConfig", {
            path: configPath,
          }),
        ),
      );
      logger.debug(`📄 Config  ${configPath}`);

      const parsedModule = buildConfigModuleSchema.safeParse(
        await import(
          /* webpackIgnore: true */ /* turbopackIgnore: true */ toImportUrl(
            fullPath,
          )
        ),
      );

      if (!parsedModule.success) {
        return fail({
          message: t("errors.invalidBuildConfig"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }

      return success(parsedModule.data.default);
    }

    // Use inline configuration
    output.push(outputFormatter.formatStep(t("messages.usingInlineConfig")));
    logger.debug("📄 Config  inline");

    return success({
      foldersToClean: inlineConfig?.foldersToClean,
      filesToCompile: inlineConfig?.filesToCompile?.map((item) => {
        const { bunOptions, ...rest } = item;
        return bunOptions ? { ...rest, bunOptions } : rest;
      }),
      filesOrFoldersToCopy: inlineConfig?.filesOrFoldersToCopy,
      npmPackage: inlineConfig?.npmPackage,
    });
  }

  exists(configPath: string): boolean {
    const fullPath = resolve(ROOT_DIR, configPath);
    return existsSync(fullPath);
  }

  isValidBuildConfigModule(
    module: BuildConfigModule | Record<string, BuildConfig | undefined>,
  ): module is BuildConfigModule {
    if (typeof module !== "object" || module === null) {
      return false;
    }
    if (!("default" in module)) {
      return false;
    }
    const defaultExport = module.default;
    return typeof defaultExport === "object" && defaultExport !== null;
  }
}

// Singleton instance
export const configLoader = new ConfigLoader();
