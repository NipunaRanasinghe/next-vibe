/**
 * NPM Package Generator Service
 * Generates package.json for npm distribution
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { z } from "zod";

import type { EndpointLogger } from "../../../../logger/types";
import type { scopedTranslation } from "../../i18n";

type ModuleT = ReturnType<typeof scopedTranslation.scopedT>["t"];

import type {
  NpmPackageConfig,
  PackageExportCondition,
} from "../../definition";
import { ROOT_DIR } from "../constants";
import { outputFormatter } from "../output-formatter";

// ============================================================================
// Generated Package.json Type
// ============================================================================

/** Generated package.json structure - type-safe */
interface GeneratedPackageJson {
  name: string;
  version: string;
  description: string;
  type: "module" | "commonjs";
  license?: string;
  keywords?: string[];
  repository?: string | { type: string; url: string };
  bin?: Record<string, string>;
  main?: string;
  module?: string;
  types?: string;
  exports?: Record<string, PackageExportCondition>;
  files?: string[];
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
}

// ============================================================================
// Interface
// ============================================================================

interface INpmPackageGenerator {
  /**
   * Generate package.json for npm distribution
   */
  generate(
    config: NpmPackageConfig,
    output: string[],
    filesCopied: string[],
    logger: EndpointLogger,
    t: ModuleT,
    dryRun?: boolean,
  ): Promise<string>;

  /**
   * Get version from main package.json
   */
  getMainPackageVersion(): Promise<string>;
}

// ============================================================================
// Implementation
// ============================================================================

class NpmPackageGenerator implements INpmPackageGenerator {
  async generate(
    config: NpmPackageConfig,
    output: string[],
    filesCopied: string[],
    logger: EndpointLogger,
    t: ModuleT,
    dryRun?: boolean,
  ): Promise<string> {
    output.push(
      outputFormatter.formatSection(t("messages.creatingPackageJson")),
    );
    logger.vibe(`  ⚙  package.json  [${config.name}]`);

    // Read version from main package.json if not provided
    let version = config.version;
    if (!version) {
      version = await this.getMainPackageVersion();
    }

    const packageJson: GeneratedPackageJson = {
      name: config.name,
      version,
      description: config.description ?? "",
      type: "module",
      ...(config.license && { license: config.license }),
      ...(config.keywords &&
        config.keywords.length > 0 && { keywords: config.keywords }),
      ...(config.repository && { repository: config.repository }),
      ...(config.bin && { bin: config.bin }),
      ...(config.main && { main: config.main }),
      ...(config.module && { module: config.module }),
      ...(config.types && { types: config.types }),
      ...(config.exports && { exports: config.exports }),
      ...(config.files && config.files.length > 0 && { files: config.files }),
      ...(config.dependencies &&
        Object.keys(config.dependencies).length > 0 && {
          dependencies: config.dependencies,
        }),
      ...(config.peerDependencies &&
        Object.keys(config.peerDependencies).length > 0 && {
          peerDependencies: config.peerDependencies,
        }),
      ...(config.peerDependenciesMeta &&
        Object.keys(config.peerDependenciesMeta).length > 0 && {
          peerDependenciesMeta: config.peerDependenciesMeta,
        }),
    };

    const packageJsonContent = JSON.stringify(packageJson, null, 2);
    const outputPath = config.outputDir
      ? `${config.outputDir}/package.json`
      : "dist/package.json";
    const fullOutputPath = resolve(ROOT_DIR, outputPath);

    output.push(outputFormatter.formatItem("package.json", `→ ${outputPath}`));

    if (!dryRun) {
      const outputDir = dirname(fullOutputPath);
      if (!existsSync(outputDir)) {
        mkdirSync(outputDir, { recursive: true });
      }
      writeFileSync(fullOutputPath, packageJsonContent, "utf-8");
    }

    filesCopied.push(outputPath);
    logger.vibe(`  ✓  ${outputPath}`);

    return packageJsonContent;
  }

  async getMainPackageVersion(): Promise<string> {
    try {
      const packageJsonPath = resolve(ROOT_DIR, "package.json");
      const content = readFileSync(packageJsonPath, "utf-8");
      const parsed = z
        .object({ version: z.string().optional() })
        .safeParse(JSON.parse(content));
      return (parsed.success ? parsed.data.version : undefined) || "0.0.0";
    } catch {
      return "0.0.0";
    }
  }
}

// Singleton instance
export const npmPackageGenerator = new NpmPackageGenerator();
