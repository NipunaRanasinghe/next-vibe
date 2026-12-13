/**
 * File Copier Service
 * Copies files and folders during build
 */

import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { z } from "zod";

import type { EndpointLogger } from "../../../logger/types";
import type { scopedTranslation } from "../i18n";

type ModuleT = ReturnType<typeof scopedTranslation.scopedT>["t"];

import type { CopyConfig } from "../definition";
import { ROOT_DIR } from "./constants";
import { outputFormatter } from "./output-formatter";

// ============================================================================
// Interface
// ============================================================================

interface IFileCopier {
  /**
   * Copy files and folders to destinations
   */
  copy(
    filesToCopy: CopyConfig[],
    output: string[],
    filesCopied: string[],
    logger: EndpointLogger,
    t: ModuleT,
    dryRun?: boolean,
  ): Promise<void>;

  /**
   * Check if source path exists
   */
  sourceExists(input: string): boolean;
}

// ============================================================================
// Implementation
// ============================================================================

class FileCopier implements IFileCopier {
  async copy(
    filesToCopy: CopyConfig[],
    output: string[],
    filesCopied: string[],
    logger: EndpointLogger,
    t: ModuleT,
    dryRun?: boolean,
  ): Promise<void> {
    output.push(
      outputFormatter.formatSection(t("messages.copyingAdditionalFiles")),
    );
    logger.vibe(`📋 Copying ${filesToCopy.length} file(s)`);

    for (const fileData of filesToCopy) {
      const srcPath = resolve(ROOT_DIR, fileData.input);
      const destPath = resolve(ROOT_DIR, fileData.output);
      const destDir = dirname(destPath);

      if (!existsSync(srcPath)) {
        output.push(
          outputFormatter.formatWarning(
            `${fileData.input} → skipped (not found)`,
          ),
        );
        logger.warn("Source file not found, skipping", { src: srcPath });
        continue;
      }

      output.push(
        outputFormatter.formatItem(fileData.input, `→ ${fileData.output}`),
      );

      if (!dryRun) {
        if (!existsSync(destDir)) {
          mkdirSync(destDir, { recursive: true });
        }
        const fsExtraPkg = "fs-extra";
        const fsExtraSchema = z.object({
          copy: z.custom<(src: string, dest: string) => Promise<void>>(
            (val) => typeof val === "function",
          ),
        });
        const fsExtra = fsExtraSchema.safeParse(
          await import(/* webpackIgnore: true */ fsExtraPkg),
        );
        if (fsExtra.success) {
          await fsExtra.data.copy(srcPath, destPath);
        }
      }

      filesCopied.push(fileData.output);
    }
  }

  sourceExists(input: string): boolean {
    const srcPath = resolve(ROOT_DIR, input);
    return existsSync(srcPath);
  }
}

// Singleton instance
export const fileCopier = new FileCopier();
