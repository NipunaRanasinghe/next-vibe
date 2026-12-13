/**
 * Run ESLint Repository
 * Runs ESLint with all target paths in a single process invocation
 */

import { promises as fs } from "node:fs";
import { dirname, relative } from "node:path";

import { z } from "zod";

import { buildPackageRunnerCommand, coreEnv } from "../../../../core/env";
import type { ResponseType as ApiResponseType } from "../../../../core/route/response.schema";
import {
  ErrorResponseTypes,
  failInline,
  success,
} from "../../../../core/route/response.schema";
import { parseError } from "../../../../core/utils/parse-error";
import type { EndpointLogger } from "../../../../logger/types";
import { Platform } from "../../../../platforms/platforms";
import { ConfigRepositoryImpl } from "../../config/repository";
import { sortIssuesByLocation } from "../../config/shared";
import type { CheckConfig } from "../../config/types";
import { calculateFilteredSummary, filterIssues } from "../filter-utils";
// ── Inline types (definition removed) ───────────────────────

export interface LintIssue {
  file: string;
  line?: number;
  column?: number;
  rule?: string;
  severity: "error" | "warning" | "info";
  message: string;
}

export interface LintRequestOutput {
  path?: string | string[];
  fix: boolean;
  timeout: number;
  cacheDir?: string;
  skipSorting?: boolean;
  limit: number;
  page: number;
  summaryOnly: boolean;
  extensive?: boolean;
  filter?: string | string[];
}

export interface VibeCheckResponseOutput {
  editorUriSchema?: string;
  items?: LintIssue[] | null;
  files?:
    | { file: string; errors: number; warnings: number; total: number }[]
    | null;
  totalIssues: number;
  totalFiles: number;
  totalErrors?: number;
  filteredIssues?: number;
  filteredFiles?: number;
  displayedIssues?: number;
  displayedFiles?: number;
  truncatedMessage?: string;
  currentPage?: number;
  totalPages?: number;
}

/**
 * Run ESLint Repository
 */
/** True when ESLint's stdout is a complete JSON document. */
function isJson(output: string): boolean {
  try {
    JSON.parse(output);
    return true;
  } catch {
    return false;
  }
}

export class LintRepository {
  static async execute(
    data: LintRequestOutput,
    logger: EndpointLogger,
    platform: Platform,
    providedConfig: CheckConfig | undefined,
    signal: AbortSignal,
  ): Promise<ApiResponseType<VibeCheckResponseOutput>> {
    const isMCP = platform === Platform.MCP;
    try {
      // Use provided config or load it
      let checkConfig: CheckConfig;
      if (providedConfig) {
        checkConfig = providedConfig;
      } else {
        const configResult = await ConfigRepositoryImpl.ensureConfigReady(
          logger,
          false,
        );

        if (!configResult.ready) {
          return success({
            items: [
              {
                file: configResult.configPath,
                severity: "error" as const,
                message: configResult.message,
              },
            ],
            files: [
              {
                file: configResult.configPath,
                errors: 1,
                warnings: 0,
                total: 1,
              },
            ],
            totalIssues: 1,
            totalFiles: 1,
            totalErrors: 1,
            displayedIssues: 1,
            displayedFiles: 1,
            currentPage: 1,
            totalPages: 1,
          });
        }
        checkConfig = configResult.config;
      }

      // Check if ESLint is enabled in config
      if (!(checkConfig.eslint?.enabled ?? true)) {
        logger.info(
          "ESLint is disabled in check.config.ts (eslint.enabled: false)",
        );

        return success({
          items: [],
          files: [],
          totalIssues: 0,
          totalFiles: 0,
        });
      }

      if (!checkConfig.eslint.enabled) {
        logger.info("ESLint is disabled in check.config.ts");
        return success({
          items: [],
          files: [],
          totalIssues: 0,
          totalFiles: 0,
        });
      }

      logger.debug("[ESLINT] Configuration loaded");

      // Apply mcpLimit when platform is MCP
      const defaults = checkConfig.vibeCheck || {};
      const defaultLimit = isMCP
        ? (defaults.mcpLimit ?? defaults.limit ?? 100)
        : (defaults.limit ?? 200);

      const effectiveData = {
        ...data,
        limit: data.limit ?? defaultLimit,
      };

      // Compute active ignore patterns from extensive flag
      const isExtensive = data.extensive ?? defaults.extensive ?? false;
      const activeIgnorePatterns =
        !isExtensive && checkConfig.eslint.enabled
          ? checkConfig.eslint.nonExtensiveIgnorePatterns
          : undefined;

      const enabledConfig = {
        eslint: checkConfig.eslint,
      };

      const pathDisplay = Array.isArray(effectiveData.path)
        ? effectiveData.path.join(", ")
        : effectiveData.path || "./";
      logger.debug(
        `[ESLINT] Starting execution (path: ${pathDisplay}, fix: ${effectiveData.fix})`,
      );

      const result = await LintRepository.executeEslint(
        effectiveData,
        enabledConfig,
        logger,
        isMCP,
        activeIgnorePatterns,
        signal,
      );

      logger.debug(
        `[ESLINT] Completed (${result.displayedIssues ?? result.totalIssues} issues found)`,
      );

      return success(result);
    } catch (error) {
      const errorMessage = parseError(error).message;

      logger.error(`[ESLINT] Execution failed: ${errorMessage}`);

      return failInline({
        message: `ESLint did not run: ${errorMessage}`,
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Run ESLint once with all target paths (files and/or directories).
   * ESLint handles directory traversal natively - no manual file discovery needed.
   */
  private static async executeEslint(
    data: LintRequestOutput,
    checkConfig: {
      eslint: { enabled: true; configPath: string; cachePath: string };
    },
    logger: EndpointLogger,
    skipFiles = false,
    extraIgnorePatterns?: string[],
    signal?: AbortSignal,
  ): Promise<VibeCheckResponseOutput> {
    const cacheDir = checkConfig.eslint.cachePath;
    await fs.mkdir(dirname(cacheDir), { recursive: true });

    const targetPaths = data.path
      ? Array.isArray(data.path)
        ? data.path
        : [data.path]
      : ["./"];

    logger.debug(
      `[ESLINT] Running on ${targetPaths.length} path(s): ${targetPaths.join(", ")}`,
    );

    const eslintConfigPath = `${process.cwd()}/${checkConfig.eslint.configPath}`;

    // Build extra --ignore-pattern flags for non-extensive mode
    const ignorePatternArgs =
      extraIgnorePatterns && extraIgnorePatterns.length > 0
        ? extraIgnorePatterns.flatMap((p) => ["--ignore-pattern", p])
        : [];

    const args = [
      "--format=json",
      "--cache",
      "--cache-location",
      cacheDir,
      "--cache-strategy",
      "metadata",
      "--config",
      eslintConfigPath,
      ...ignorePatternArgs,
      ...targetPaths,
    ];

    if (data.fix) {
      args.push("--fix");
    }

    const runner = buildPackageRunnerCommand(
      coreEnv.PACKAGE_MANAGER,
      "eslint",
      args,
    );

    logger.debug(
      `[ESLINT] Executing command: ${runner.command} ${runner.args.join(" ")}`,
    );

    const { spawn } = await import("node:child_process");
    const stdout = await new Promise<string>((resolve, reject) => {
      if (signal?.aborted) {
        reject(new Error("Aborted"));
        return;
      }
      const child = spawn(runner.command, runner.args, {
        cwd: process.cwd(),
        stdio: ["ignore", "pipe", "pipe"],
        shell: runner.shell,
        signal,
      });

      let output = "";
      let errorOutput = "";

      child.stdout?.on("data", (chunk: Buffer) => {
        output += chunk.toString();
      });

      child.stderr?.on("data", (chunk: Buffer) => {
        errorOutput += chunk.toString();
      });

      child.on("close", (code) => {
        // ESLint exit codes: 0=success, 1=lint errors found, 2=config/internal error
        if (code !== null && code > 2) {
          reject(new Error(`ESLint failed with exit code ${code}`));
          return;
        }
        // Exit 2 (or a bunx wrapper exiting 0 after ESLint crashed) prints no
        // JSON at all. That is a checker that never ran, not a clean lint: it
        // must fail the run. Logging and resolving here is what let ESLint
        // report "0 issues" for months while it crashed on every start.
        const crashed =
          code === 2 || code === null || !output.trim() || !isJson(output);
        if (crashed) {
          const reason =
            errorOutput
              .split("\n")
              .map((line) => line.trim())
              .find((line) => line.startsWith("Error")) ??
            (errorOutput.trim().split("\n")[0] ||
              "no JSON output was produced");
          reject(
            new Error(
              `ESLint crashed (exit ${code ?? "signal"}), so no ESLint rule was checked: ${reason}`,
            ),
          );
          return;
        }
        resolve(output);
      });

      child.on("error", (error) => {
        reject(error);
      });

      const timeoutId = setTimeout(() => {
        child.kill("SIGTERM");
        setTimeout(() => {
          child.kill("SIGKILL");
        }, 5000);
        reject(new Error(`ESLint timed out after ${data.timeout}s`));
      }, data.timeout * 1000);

      child.on("close", () => {
        clearTimeout(timeoutId);
      });
    });

    const result = await LintRepository.parseEslintOutput(
      stdout,
      data.fix,
      logger,
    );

    const sortedIssues = data.skipSorting
      ? result.issues
      : sortIssuesByLocation(result.issues);

    return LintRepository.buildResponse(sortedIssues, data, skipFiles);
  }

  /**
   * Build file statistics from issues
   */
  private static buildFileStats(
    issues: LintIssue[],
  ): Map<string, { errors: number; warnings: number; total: number }> {
    const fileStats = new Map<
      string,
      { errors: number; warnings: number; total: number }
    >();

    for (const issue of issues) {
      const stats = fileStats.get(issue.file) ?? {
        errors: 0,
        warnings: 0,
        total: 0,
      };
      stats.total++;
      if (issue.severity === "error") {
        stats.errors++;
      }
      if (issue.severity === "warning") {
        stats.warnings++;
      }
      fileStats.set(issue.file, stats);
    }

    return fileStats;
  }

  /**
   * Format file statistics for response
   */
  private static formatFileStats(
    fileStats: Map<string, { errors: number; warnings: number; total: number }>,
  ): Array<{
    file: string;
    errors: number;
    warnings: number;
    total: number;
  }> {
    return [...fileStats.entries()]
      .map(([file, stats]) => ({
        file,
        errors: stats.errors,
        warnings: stats.warnings,
        total: stats.total,
      }))
      .toSorted((a, b) => a.file.localeCompare(b.file));
  }

  /**
   * Build response with pagination and statistics
   */
  private static buildResponse(
    allIssues: LintIssue[],
    data: LintRequestOutput,
    skipFiles = false,
  ): VibeCheckResponseOutput {
    if (data.summaryOnly) {
      const summary = calculateFilteredSummary(
        allIssues,
        allIssues,
        allIssues,
        1,
        allIssues.length,
      );

      let files:
        | Array<{
            file: string;
            errors: number;
            warnings: number;
            total: number;
          }>
        | undefined;

      if (!skipFiles) {
        const fileStats = LintRepository.buildFileStats(allIssues);
        files = LintRepository.formatFileStats(fileStats);
      }

      return { items: undefined, files, ...summary };
    }

    const filteredIssues = filterIssues(allIssues, data.filter);

    const limit = data.limit;
    const currentPage = data.page;
    const startIndex = (currentPage - 1) * limit;
    const paginatedIssues = filteredIssues.slice(
      startIndex,
      startIndex + limit,
    );

    const summary = calculateFilteredSummary(
      allIssues,
      filteredIssues,
      paginatedIssues,
      currentPage,
      limit,
    );

    let files:
      | Array<{
          file: string;
          errors: number;
          warnings: number;
          total: number;
        }>
      | undefined;

    if (!skipFiles) {
      const displayedFileNames = new Set(
        paginatedIssues.map((issue) => issue.file),
      );
      const fileStats = LintRepository.buildFileStats(
        filteredIssues.filter((issue) => displayedFileNames.has(issue.file)),
      );
      files = LintRepository.formatFileStats(fileStats);
    }

    return {
      items: data.summaryOnly ? undefined : paginatedIssues,
      files,
      ...summary,
    };
  }

  /**
   * Parse ESLint JSON output
   */
  private static async parseEslintOutput(
    stdout: string,
    shouldFix: boolean,
    logger: EndpointLogger,
  ): Promise<{
    issues: LintIssue[];
    hasFixableIssues: boolean;
  }> {
    const issues: LintIssue[] = [];
    let hasFixableIssues = false;

    if (!stdout.trim()) {
      return { issues, hasFixableIssues };
    }

    const eslintResultSchema = z.array(
      z.object({
        filePath: z.string(),
        messages: z.array(
          z.object({
            line: z.number(),
            column: z.number(),
            ruleId: z.string().nullable(),
            severity: z.union([z.literal(1), z.literal(2)]),
            message: z.string(),
            fix: z
              .object({
                range: z.tuple([z.number(), z.number()]),
                text: z.string(),
              })
              .optional(),
          }),
        ),
        output: z.string().optional(),
      }),
    );

    try {
      let parsedResults: z.infer<typeof eslintResultSchema>;
      try {
        const parsed = eslintResultSchema.safeParse(JSON.parse(stdout));
        if (!parsed.success) {
          logger.warn(
            `[ESLINT] Unexpected JSON output shape: ${parsed.error.message} (preview: ${stdout.slice(0, 100)}...)`,
          );
          return { issues, hasFixableIssues };
        }
        parsedResults = parsed.data;
      } catch (parseErr) {
        logger.warn(
          `[ESLINT] Failed to parse JSON output: ${parseErr instanceof Error ? parseErr.message : String(parseErr)} (preview: ${stdout.slice(0, 100)}...)`,
        );
        return { issues, hasFixableIssues };
      }

      if (shouldFix) {
        const writePromises = parsedResults
          .filter((result) => result.output)
          .map(async (result) => {
            try {
              await fs.writeFile(result.filePath, result.output!, "utf8");
            } catch (error) {
              logger.warn(
                `[ESLINT] Failed to write fixed file: ${result.filePath} - ${parseError(error).message}`,
              );
            }
          });

        await Promise.allSettled(writePromises);
      }

      for (const result of parsedResults) {
        const relativePath = relative(process.cwd(), result.filePath);

        for (const msg of result.messages) {
          if (msg.fix && !shouldFix) {
            hasFixableIssues = true;
          }

          const ruleId = msg.ruleId;
          issues.push({
            file: relativePath,
            line: msg.line,
            column: msg.column,
            ...(ruleId && { rule: ruleId }),
            severity: msg.severity === 2 ? "error" : "warning",
            message: msg.message,
          });
        }
      }
    } catch (error) {
      logger.error(
        `[ESLINT] Unexpected error processing results: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    return { issues, hasFixableIssues };
  }
}
