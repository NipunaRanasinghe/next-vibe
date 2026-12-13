/**
 * Build Executor Service
 * Main orchestrator that coordinates all build services
 */

import { resolve } from "node:path";

import type { ResponseType } from "../../../core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "../../../core/route/response.schema";
import { parseError } from "../../../core/utils/parse-error";
import type { EndpointLogger } from "../../../logger/types";
import type {
  BuildConfig,
  BuilderRequest,
  BuilderResponse,
  BuildProfile,
  BuildReport,
  BuildStepResult,
  BundleAnalysis,
  FileToCompileWithPlugins,
} from "../definition";
import { isBunBuildType } from "../definition";
import { BunBuildTypeEnum } from "../enum";
import { BuildProfileEnum, StepStatusEnum } from "../enum";
import type { scopedTranslation } from "../i18n";
import { bunCompiler } from "./bun-compiler";
import { bundleAnalyzer } from "./bundle-analyzer";
import { configLoader } from "./config-loader";
import { configValidator } from "./config-validator";
import { errorSuggester } from "./error-suggester";
import { fileCopier } from "./file-copier";
import { folderCleaner } from "./folder-cleaner";
import { outputFormatter } from "./output-formatter";
import { profileService } from "./profile-service";
import { reportGenerator } from "./report-generator";
import { npmPackageGenerator } from "./vibe-package/npm-package-generator";
import { PackageEndpointGeneratorRepository } from "./vibe-package/package-endpoint-generator";
import { createPackagePlugins } from "./vibe-package/package-plugins";
import { viteCompiler } from "./vite-compiler";

type ModuleT = ReturnType<typeof scopedTranslation.scopedT>["t"];

export class BuildExecutor {
  async execute(
    data: BuilderRequest,
    logger: EndpointLogger,
    t: ModuleT,
  ): Promise<ResponseType<BuilderResponse>> {
    const startTime = Date.now();
    const output: string[] = [];
    const filesBuilt: string[] = [];
    const filesCopied: string[] = [];
    const stepResults: BuildStepResult[] = [];

    // Extract config from configObject (new structure)
    const configObject = data.configObject;
    const profile: BuildProfile =
      configObject?.profile ?? BuildProfileEnum.DEVELOPMENT;
    const dryRun = configObject?.dryRun;
    const verbose = configObject?.verbose;
    const analyze = configObject?.analyze;
    const minify = configObject?.minify;
    const report = configObject?.report;

    try {
      // Build header with profile info
      output.push(
        outputFormatter.formatHeader(
          `${t("messages.buildStart")} [${profile.toUpperCase()}]`,
        ),
      );
      logger.vibe(
        `🔨 Build started  [${profile.toUpperCase()}]${dryRun ? "  dry-run" : ""}`,
      );

      // Load configuration
      const configResult = await configLoader.load(
        data.configPath,
        {
          foldersToClean: configObject?.foldersToClean,
          filesToCompile: configObject?.filesToCompile ?? undefined,
          filesOrFoldersToCopy: configObject?.filesOrFoldersToCopy ?? undefined,
          npmPackage: configObject?.npmPackage ?? undefined,
        },
        output,
        logger,
        t,
      );

      if (!configResult.success) {
        output.push(outputFormatter.formatError(configResult.message));
        return fail({
          message: configResult.message,
          errorType: configResult.errorType,
        });
      }

      // Apply profile-specific settings
      let buildConfig = profileService.applySettings(
        configResult.data,
        profile,
        {
          minify,
        },
      );

      // Request-level override (e.g. `vibe builder --parallel=false`) wins when set;
      // otherwise fall back to the loaded build.config.ts's own `parallel` setting.
      const useParallel =
        (configObject?.parallel ?? buildConfig.parallel) !== false;

      // Validate configuration
      const validation = configValidator.validate(buildConfig, t);
      if (!validation.valid) {
        for (const error of validation.errors) {
          output.push(outputFormatter.formatError(error));
        }
        return fail({
          message: t("errors.invalidBuildConfig"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }
      for (const warning of validation.warnings) {
        output.push(outputFormatter.formatWarning(warning));
      }

      // Dry run notice
      if (dryRun) {
        output.push(outputFormatter.formatWarning(t("messages.dryRunMode")));
      }

      // Manifest-driven package build: auto-generate scoped endpoint registry
      // and inject standard package plugins into every EXECUTABLE entry.
      if (buildConfig.manifest) {
        buildConfig = await this.applyManifest(buildConfig, logger);
      }

      // Execute pre-build hook
      if (buildConfig.hooks?.preBuild) {
        output.push(outputFormatter.formatStep(t("messages.runningPreBuild")));
        await buildConfig.hooks.preBuild({
          config: buildConfig,
          profile,
          outputDir: buildConfig.foldersToClean?.[0] || "dist",
          logger,
          addOutput: (msg) =>
            output.push(outputFormatter.formatItem("hook", msg)),
        });
      }

      // Step 1: Clean folders
      if (buildConfig.foldersToClean?.length) {
        const stepStart = Date.now();
        await folderCleaner.clean(
          buildConfig.foldersToClean,
          output,
          logger,
          t,
          dryRun,
        );
        stepResults.push({
          step: "clean",
          success: true,
          duration: Date.now() - stepStart,
          filesAffected: buildConfig.foldersToClean,
        });
      }

      // Step 2: Compile files with Vite
      if (buildConfig.filesToCompile?.length) {
        const stepStart = Date.now();
        const compileResult = await this.compileFiles(
          buildConfig.filesToCompile.filter((f) => !f.disabled),
          output,
          filesBuilt,
          logger,
          t,
          dryRun,
          verbose,
          profile,
          buildConfig.hooks?.onFileCompiled,
          useParallel,
        );

        if (!compileResult.success) {
          output.push(outputFormatter.formatError(compileResult.message));
          return fail({
            message: compileResult.message,
            errorType: compileResult.errorType,
          });
        }

        stepResults.push({
          step: "compile",
          success: true,
          duration: Date.now() - stepStart,
          filesAffected: compileResult.data,
        });
      }

      // Step 3: Copy files/folders
      if (buildConfig.filesOrFoldersToCopy?.length) {
        const stepStart = Date.now();
        await fileCopier.copy(
          buildConfig.filesOrFoldersToCopy,
          output,
          filesCopied,
          logger,
          t,
          dryRun,
        );
        stepResults.push({
          step: "copy",
          success: true,
          duration: Date.now() - stepStart,
          filesAffected: filesCopied,
        });
      }

      // Step 5: Generate npm package.json
      let packageJsonContent: string | undefined;
      if (buildConfig.npmPackage) {
        const stepStart = Date.now();
        packageJsonContent = await npmPackageGenerator.generate(
          buildConfig.npmPackage,
          output,
          filesCopied,
          logger,
          t,
          dryRun,
        );
        stepResults.push({
          step: "package",
          success: true,
          duration: Date.now() - stepStart,
        });
      }

      // Step 6: Bundle analysis (if enabled)
      if (analyze && !dryRun) {
        const analysis = await bundleAnalyzer.analyze(
          buildConfig.foldersToClean?.[0] || "dist",
          output,
          t,
        );
        if (analysis.suggestions.length > 0) {
          output.push(
            outputFormatter.formatSection(t("messages.optimizationTips")),
          );
          for (const suggestion of analysis.suggestions) {
            output.push(outputFormatter.formatItem("💡", suggestion));
          }
        }
      }

      // Execute post-build hook
      if (buildConfig.hooks?.postBuild) {
        output.push(outputFormatter.formatStep(t("messages.runningPostBuild")));
        await buildConfig.hooks.postBuild({
          config: buildConfig,
          profile,
          outputDir: buildConfig.foldersToClean?.[0] || "dist",
          logger,
          addOutput: (msg) =>
            output.push(outputFormatter.formatItem("hook", msg)),
        });
      }

      // Build summary
      const duration = Date.now() - startTime;
      reportGenerator.appendBuildSummary(
        output,
        stepResults,
        duration,
        filesBuilt,
        filesCopied,
        t,
        profile,
      );

      output.push(outputFormatter.formatSuccess(t("messages.buildComplete")));
      logger.vibe(
        `✅ Build complete  ${filesBuilt.length} file(s)  ${duration}ms`,
      );

      // Generate build report if requested
      let reportPath: string | undefined;
      if (report && !dryRun) {
        const bundleAnalysisResult = analyze
          ? await bundleAnalyzer.analyze(
              buildConfig.foldersToClean?.[0] || "dist",
              [],
              t,
            )
          : undefined;

        reportPath = await reportGenerator.generate(
          this.createBuildReport(
            duration,
            profile,
            stepResults,
            filesBuilt,
            filesCopied,
            bundleAnalysisResult,
          ),
          output,
          t,
        );
      }

      const response: BuilderResponse = {
        success: true,
        output: output.join("\n"),
        duration,
        filesBuilt: filesBuilt.length > 0 ? filesBuilt : null,
        filesCopied: filesCopied.length > 0 ? filesCopied : null,
        packageJson: packageJsonContent,
        profileUsed:
          profile === "production"
            ? BuildProfileEnum.PRODUCTION
            : BuildProfileEnum.DEVELOPMENT,
        reportPath,
        stepTimings:
          stepResults.length > 0
            ? stepResults.map((s) => ({
                step: s.step,
                duration: s.duration,
                status: s.success
                  ? StepStatusEnum.SUCCESS
                  : StepStatusEnum.FAILED,
                filesAffected: s.filesAffected?.length,
              }))
            : null,
      };
      return success(response);
    } catch (error) {
      const parsedError = parseError(error);
      const duration = Date.now() - startTime;

      // Add actionable error suggestions
      const suggestions = errorSuggester.getSuggestions(parsedError.message, t);
      output.push(
        outputFormatter.formatError(
          `${t("messages.buildFailed")}: ${parsedError.message}`,
        ),
      );
      if (suggestions.length > 0) {
        output.push(outputFormatter.formatSection(t("messages.suggestions")));
        for (const suggestion of suggestions) {
          output.push(outputFormatter.formatItem("→", suggestion));
        }
      }

      logger.error("Build failed", { error: parsedError, duration });

      return fail({
        message: t("post.errors.buildFailed.title", {
          error: parsedError.message,
        }),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Compile files with caching support
   */
  private async compileFiles(
    files: FileToCompileWithPlugins[],
    output: string[],
    filesBuilt: string[],
    logger: EndpointLogger,
    t: ModuleT,
    dryRun?: boolean,
    verbose?: boolean,
    profile: BuildProfile = "development",
    onFileCompiled?: (filePath: string, size: number) => void,
    parallel = true,
  ): Promise<ResponseType<string[]>> {
    output.push(outputFormatter.formatSection(t("messages.compilingFiles")));
    logger.vibe(
      `📦 Compiling ${files.length} file(s)  ${parallel ? "parallel" : "sequential"}`,
    );

    const compiled: string[] = [];

    if (parallel && files.length > 1) {
      // Parallel compilation
      output.push(
        outputFormatter.formatStep(
          t("messages.parallelCompiling", {
            count: files.length,
          }),
        ),
      );
      const startTime = Date.now();

      const results = await Promise.all(
        files.map(async (fileConfig): Promise<ResponseType<string[]>> => {
          const result = await this.compileSingleFile(
            fileConfig,
            output,
            filesBuilt,
            logger,
            t,
            dryRun,
            verbose,
            profile,
          );

          return result;
        }),
      );

      // Check for any failures
      const firstFailure = results.find((r) => !r.success);
      if (firstFailure) {
        return firstFailure;
      }

      const duration = Date.now() - startTime;
      for (const result of results) {
        if (result.success) {
          compiled.push(...result.data);
        }
      }

      output.push(
        outputFormatter.formatStep(
          t("messages.parallelComplete", {
            count: files.length,
            duration,
          }),
        ),
      );
    } else {
      // Sequential compilation
      for (const fileConfig of files) {
        const result = await this.compileSingleFile(
          fileConfig,
          output,
          filesBuilt,
          logger,
          t,
          dryRun,
          verbose,
          profile,
        );

        if (!result.success) {
          return result;
        }

        compiled.push(...result.data);
      }
    }

    // Call onFileCompiled hook if provided
    if (onFileCompiled && !dryRun) {
      for (const filePath of compiled) {
        const size = viteCompiler.getFileSize(filePath);
        if (size > 0) {
          onFileCompiled(filePath, size);
        }
      }
    }

    return success(compiled);
  }

  /**
   * Compile a single file using the appropriate compiler based on build type
   * Returns compiled files on success, throws on failure to propagate error
   */
  private async compileSingleFile(
    fileConfig: FileToCompileWithPlugins,
    output: string[],
    filesBuilt: string[],
    logger: EndpointLogger,
    t: ModuleT,
    dryRun?: boolean,
    verbose?: boolean,
    profile: BuildProfile = "development",
  ): Promise<ResponseType<string[]>> {
    if (isBunBuildType(fileConfig.type)) {
      return bunCompiler.compileFile(
        fileConfig,
        output,
        filesBuilt,
        logger,
        t,
        dryRun,
        verbose,
        profile,
      );
    }

    // Vite build (react-tailwind, react, vanilla)
    return viteCompiler.compileFile(
      fileConfig,
      output,
      filesBuilt,
      logger,
      t,
      dryRun,
      verbose,
      profile,
    );
  }

  /**
   * Apply manifest-driven defaults:
   *  1. Generate scoped endpoint registry into .dist/<package>/generated/
   *  2. Inject standard package plugins into every EXECUTABLE filesToCompile entry
   *  3. Inject VIBE_PACKAGE_NAME + VIBE_PACKAGE_DEFAULT_ENDPOINT defines
   */
  private async applyManifest(
    buildConfig: BuildConfig,
    logger: EndpointLogger,
  ): Promise<BuildConfig> {
    const manifest = buildConfig.manifest;
    if (!manifest) {
      return buildConfig;
    }

    // Derive output dir from first foldersToClean entry (e.g. ".dist/checker/bin" → ".dist/checker")
    const firstClean = buildConfig.foldersToClean?.[0] ?? ".dist/package";
    // Strip the last path segment to get the package root
    const packageRoot = firstClean.replace(/\/[^/]+$/, "");
    const generatedDir = resolve(process.cwd(), `${packageRoot}/generated`);

    // Generate scoped endpoint registry
    logger.info(
      `Generating scoped endpoint registry for ${manifest.name} → ${generatedDir}`,
    );
    const genResult = await PackageEndpointGeneratorRepository.generate({
      manifest,
      outputDir: generatedDir,
    });
    logger.info(
      `Generated ${genResult.endpointCount} endpoints → ${genResult.endpointFile}`,
    );

    // Build the standard plugin set
    const packagePlugins = createPackagePlugins(manifest, generatedDir);

    // Inject plugins and defines into every EXECUTABLE entry
    const filesToCompile = (buildConfig.filesToCompile ?? []).map((entry) => {
      if (entry.type !== BunBuildTypeEnum.EXECUTABLE) {
        return entry;
      }
      return {
        ...entry,
        bunOptions: {
          ...entry.bunOptions,
          plugins: [...packagePlugins, ...(entry.bunOptions?.plugins ?? [])],
          define: {
            VIBE_PACKAGE_NAME: JSON.stringify(manifest.bin ?? "vibe-check"),
            VIBE_PACKAGE_DEFAULT_ENDPOINT: JSON.stringify(
              manifest.defaultEndpoint ?? "",
            ),
            ...entry.bunOptions?.define,
          },
        },
      };
    });

    return { ...buildConfig, filesToCompile };
  }

  /**
   * Create a build report object
   */
  private createBuildReport(
    duration: number,
    profile: BuildProfile,
    steps: BuildStepResult[],
    filesBuilt: string[],
    filesCopied: string[],
    bundleAnalysis?: BundleAnalysis,
  ): BuildReport {
    return {
      timestamp: new Date().toISOString(),
      duration,
      profile,
      success: true,
      steps,
      files: { built: filesBuilt, copied: filesCopied },
      bundleAnalysis,
      environment: {
        nodeVersion: process.version,
        platform: process.platform,
        cwd: process.cwd(),
      },
    };
  }
}

// Singleton instance
export const buildExecutor = new BuildExecutor();
