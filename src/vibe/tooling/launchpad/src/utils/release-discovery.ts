/// <reference types="node" />
import { execSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";

import { z } from "zod";

import type { ReleaseTarget } from "../types/types";

const releaseConfigSchema = z.object({
  packages: z.array(
    z.object({
      release: z
        .object({
          tagPrefix: z.string().optional(),
        })
        .optional(),
    }),
  ),
});

const releaseConfigModuleSchema = z.union([
  z.object({ default: releaseConfigSchema }),
  releaseConfigSchema,
]);

/**
 * Discovers all release.config.ts files in the monorepo
 */
export function discoverReleaseTargets(rootDir: string): ReleaseTarget[] {
  const targets: ReleaseTarget[] = [];

  function searchDirectory(dir: string): void {
    try {
      const entries = readdirSync(dir);

      for (const entry of entries) {
        // Skip node_modules and hidden directories
        if (entry === "node_modules" || entry.startsWith(".")) {
          continue;
        }

        const fullPath = join(dir, entry);

        try {
          const stats = statSync(fullPath);

          if (stats.isDirectory()) {
            // Recurse into subdirectory
            searchDirectory(fullPath);
          } else if (entry === "release.config.ts") {
            // Found a release config file
            const directory = relative(rootDir, dir);
            targets.push({
              directory,
              configPath: relative(rootDir, fullPath),
              hasReleaseConfig: true,
            });
          }
        } catch {
          // Skip files we can't stat
          continue;
        }
      }
    } catch {
      // Skip directories we can't read
    }
  }

  searchDirectory(rootDir);

  return targets;
}

/**
 * Validates that a release target has all required files and configuration
 */
export function validateReleaseTarget(
  rootDir: string,
  target: ReleaseTarget,
): boolean {
  const fullPath = join(rootDir, target.directory);

  // Check directory exists
  if (!existsSync(fullPath)) {
    return false;
  }

  // Check release.config.ts exists
  const configPath = join(rootDir, target.configPath);
  if (!existsSync(configPath)) {
    return false;
  }

  // Check package.json exists
  const packageJsonPath = join(fullPath, "package.json");
  if (!existsSync(packageJsonPath)) {
    return false;
  }

  return true;
}

/**
 * Gets the current git tag if on a tagged commit
 */
export function getCurrentGitTag(): string | null {
  try {
    const tag = execSync("git describe --exact-match --tags HEAD", {
      encoding: "utf-8",
      stdio: "pipe",
    }).trim();
    return tag;
  } catch {
    return null;
  }
}

/**
 * Finds a release target that matches the given git tag
 */
export async function findTargetByGitTag(
  targets: ReleaseTarget[],
  tag: string,
): Promise<ReleaseTarget | null> {
  for (const target of targets) {
    try {
      // Load the release config
      const configPath = pathToFileURL(target.configPath).href;
      const parsedModule = releaseConfigModuleSchema.safeParse(
        await import(configPath),
      );
      if (!parsedModule.success) {
        continue;
      }

      const config =
        "default" in parsedModule.data
          ? parsedModule.data.default
          : parsedModule.data;

      // Check each package in the config
      for (const pkg of config.packages) {
        if (!pkg.release?.tagPrefix) {
          continue;
        }

        const tagPrefix = pkg.release.tagPrefix;
        if (tag.startsWith(tagPrefix)) {
          return target;
        }
      }
    } catch {
      // Skip targets with invalid configs
      continue;
    }
  }

  return null;
}
