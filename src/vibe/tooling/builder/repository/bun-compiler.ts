/**
 * Bun Compiler Service
 * Compiles executable files using Bun.build
 */

/// <reference types="bun-types" />

import { existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, parse, resolve } from "node:path";

import type { ResponseType } from "../../../core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "../../../core/route/response.schema";
import type { EndpointLogger } from "../../../logger/types";
import type { scopedTranslation } from "../i18n";

type ModuleT = ReturnType<typeof scopedTranslation.scopedT>["t"];

import type { BuildProfile, FileToCompileWithPlugins } from "../definition";
import { PROFILE_DEFAULTS, ROOT_DIR, SIZE_THRESHOLDS } from "./constants";
import { outputFormatter } from "./output-formatter";

// ============================================================================
// Default Externals
// ============================================================================

/** Default modules to externalize for executable builds */
const DEFAULT_EXTERNALS = [
  // React/Next.js - peer dependencies
  "react",
  "react-dom",
  "next",
  // React Native / Expo
  "expo",
  "react-native",
  // Build tools with native binaries or side effects
  "vite",
  "@vitejs/plugin-react",
  "vite-plugin-css-injected-by-js",
  "vite-plugin-dts",
  "@tailwindcss/vite",
  "@tailwindcss/oxide",
  "tailwindcss",
  "rollup",
  "esbuild",
  "lightningcss",
  // Browser automation (native binary, dynamic import only)
  "playwright",
  "playwright-core",
] as const;

// ============================================================================
// Interface
// ============================================================================

interface IBunCompiler {
  /**
   * Compile a file using Bun.build
   */
  compileFile(
    fileConfig: FileToCompileWithPlugins,
    output: string[],
    filesBuilt: string[],
    logger: EndpointLogger,
    t: ModuleT,
    dryRun?: boolean,
    verbose?: boolean,
    profile?: BuildProfile,
    env?: Record<string, string>,
  ): Promise<ResponseType<string[]>>;

  /**
   * Get default external modules
   */
  getDefaultExternals(): readonly string[];
}

// ============================================================================
// Implementation
// ============================================================================

class BunCompiler implements IBunCompiler {
  async compileFile(
    fileConfig: FileToCompileWithPlugins,
    output: string[],
    filesBuilt: string[],
    logger: EndpointLogger,
    t: ModuleT,
    dryRun?: boolean,
    verbose?: boolean,
    profile: BuildProfile = "development",
    env?: Record<string, string>,
  ): Promise<ResponseType<string[]>> {
    const profileSettings = PROFILE_DEFAULTS[profile];
    const compiledFiles: string[] = [];
    const warnings: string[] = [];

    const { bunOptions = {} } = fileConfig;
    const entrypointPath = resolve(ROOT_DIR, fileConfig.input);
    const outfilePath = resolve(ROOT_DIR, fileConfig.output);
    const outDir = dirname(outfilePath);

    if (!existsSync(entrypointPath)) {
      return fail({
        message: t("errors.inputFileNotFound", {
          filePath: fileConfig.input,
        }),
        errorType: ErrorResponseTypes.NOT_FOUND,
      });
    }

    output.push(
      outputFormatter.formatItem(
        fileConfig.input,
        `\u2192 ${fileConfig.output} (executable)`,
      ),
    );
    logger.vibe(
      `  ⚙  ${fileConfig.input}  →  ${fileConfig.output}  [${bunOptions?.target ?? "bun"}]`,
    );

    if (verbose) {
      output.push(
        outputFormatter.formatVerbose(`Target: ${bunOptions?.target || "bun"}`),
      );
      output.push(outputFormatter.formatVerbose(`Profile: ${profile}`));
      output.push(
        outputFormatter.formatVerbose(
          `Minify: ${bunOptions?.minify ?? profileSettings.minify}`,
        ),
      );
      output.push(
        outputFormatter.formatVerbose(
          `Sourcemap: ${bunOptions?.sourcemap || profileSettings.sourcemap}`,
        ),
      );
    }

    if (dryRun) {
      compiledFiles.push(fileConfig.output);
      filesBuilt.push(fileConfig.output);
      return success(compiledFiles);
    }

    // Ensure output directory exists
    if (!existsSync(outDir)) {
      mkdirSync(outDir, { recursive: true });
    }

    // Merge default and custom externals
    const externals = [
      ...DEFAULT_EXTERNALS,
      ...(fileConfig.modulesToExternalize || []),
      ...(bunOptions?.external || []),
    ];

    // Build define object for env vars
    const define: Record<string, string> = {
      ...bunOptions?.define,
    };
    if (env) {
      for (const [key, value] of Object.entries(env)) {
        define[`process.env.${key}`] = JSON.stringify(value);
      }
    }

    // Determine sourcemap setting
    const sourcemap =
      bunOptions?.sourcemap ||
      (profileSettings.sourcemap === false
        ? "none"
        : profileSettings.sourcemap === true
          ? "external"
          : profileSettings.sourcemap);

    // When output filename differs from input filename, name the entry after
    // the output via `naming.entry` with an `[ext]` placeholder (a plain
    // filename without a placeholder triggers "Multiple files share the same
    // output path"). Never build to `<input>.js` and rename afterwards: files
    // compile in parallel, so two entries both named `index.ts` in the same
    // outDir would overwrite each other's `index.js` before the rename.
    const inputBaseName = parse(entrypointPath).name;
    const outputBaseName = parse(fileConfig.output).name;
    const needsRename = !bunOptions?.naming && outputBaseName !== inputBaseName;
    const naming =
      bunOptions?.naming ??
      (needsRename ? { entry: `${outputBaseName}.[ext]` } : undefined);

    // Build with Bun
    const result = await Bun.build({
      entrypoints: [entrypointPath],
      throw: false,
      outdir: outDir,
      naming,
      target: bunOptions?.target || "bun",
      minify: bunOptions?.minify ?? profileSettings.minify,
      sourcemap,
      external: externals,
      define: Object.keys(define).length > 0 ? define : undefined,
      splitting: bunOptions?.splitting,
      format: bunOptions?.format,
      publicPath: bunOptions?.publicPath,
      root: bunOptions?.root,
      conditions: bunOptions?.conditions,
      loader: bunOptions?.loader,
      drop: bunOptions?.drop,
      banner: bunOptions?.banner,
      footer: bunOptions?.footer,
      bytecode: bunOptions?.bytecode,
      plugins: bunOptions?.plugins ?? undefined,
    });

    // Collect error logs regardless of success flag (Bun can return success=true with error logs)
    const errorLogs = result.logs
      .filter((log): log is BuildMessage => log.level === "error")
      .map((log) => log.message);

    if (!result.success || errorLogs.length > 0) {
      return fail({
        message: errorLogs.length
          ? t("messages.bundleFailed", { error: errorLogs.join("\n") })
          : t("messages.bundleFailedUnknown"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }

    // Get file size and check thresholds
    const size = existsSync(outfilePath) ? statSync(outfilePath).size : 0;

    // Detect silent build failure: file missing or empty after reported success
    if (size === 0) {
      return fail({
        message: t("messages.outputMissing", { output: fileConfig.output }),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }

    if (size > SIZE_THRESHOLDS.CRITICAL) {
      warnings.push(
        t("analysis.criticalSize", {
          size: outputFormatter.formatBytes(size),
        }),
      );
    } else if (size > SIZE_THRESHOLDS.WARNING) {
      warnings.push(
        t("analysis.largeBundle", {
          size: outputFormatter.formatBytes(size),
        }),
      );
    }

    compiledFiles.push(fileConfig.output);
    filesBuilt.push(fileConfig.output);

    // Format success message with size indicator
    const sizeIndicator = outputFormatter.getSizeIndicator(size);
    output.push(
      outputFormatter.formatSuccess(
        `${sizeIndicator} ${t("messages.bundleSuccess")} (${outputFormatter.formatBytes(size)})`,
      ),
    );
    logger.vibe(
      `  ✓  ${fileConfig.output}  (${outputFormatter.formatBytes(size)})`,
    );

    // Log warnings
    for (const warning of warnings) {
      output.push(outputFormatter.formatWarning(warning));
    }

    return success(compiledFiles);
  }

  getDefaultExternals(): readonly string[] {
    return DEFAULT_EXTERNALS;
  }
}

// Singleton instance
export const bunCompiler = new BunCompiler();
