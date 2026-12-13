#!/usr/bin/env node
/// <reference types="node" />
import { Command } from "commander";
import inquirer from "inquirer";

import {
  type CountryLanguage,
  defaultLocale,
} from "../../../../core/i18n/core/config";
import { parseError } from "../../../../core/utils/parse-error";
import { createEndpointLogger } from "../../../../logger/server";
import type { EndpointLogger } from "../../../../logger/types";
import { scopedTranslation as launchpadScopedTranslation } from "../../i18n";
import type { VersionBumpType } from "../types/types";
import { getRootDirectory, loadConfig } from "../utils/config";
import { cloneMissingRepos } from "./clone-missing";
import { navigateFolders } from "./navigate-folders";
import {
  ciReleaseCommand,
  continueReleaseCommand,
  forceReleaseCommand,
  forceUpdateAllCommand,
  releaseAllCommand,
  showReleaseStatusCommand,
  weeklyUpdateCommand,
} from "./release-orchestration";
import { updateAllRepos } from "./update-all";
interface CIReleaseOptions {
  target?: string;
  tag?: string;
}

interface WeeklyUpdateOptions {
  branch: string;
}

interface ForceReleaseOptions {
  versionBump?: string;
}

const program = new Command();

program
  .name("launchpad")
  .description(
    "Tool for managing and orchestrating multiple packages in a monorepo",
  )
  .version("1.0.0");

// Legacy interactive mode (default behavior)
program
  .command("interactive", { isDefault: true })
  .description("Run in interactive mode (legacy behavior)")
  .action(async () => {
    const logger = createEndpointLogger(false, defaultLocale);

    await runInteractiveMode(logger, defaultLocale);
  });

// Release orchestration commands
program
  .command("ci-release")
  .description("CI release mode - release package based on git tag")
  .option("-t, --target <directory>", "Target directory to release")
  .option(
    "--tag <tag>",
    "Git tag to determine target (overrides auto-detection)",
  )
  .action(async (options: CIReleaseOptions) => {
    const logger = createEndpointLogger(false, defaultLocale);
    try {
      const rootDir = process.cwd();
      await ciReleaseCommand(
        logger,
        defaultLocale,
        rootDir,
        options.target,
        options.tag,
      );
    } catch (error) {
      handleError(logger, "CI release failed:", error);
    }
  });

program
  .command("force-update-all")
  .description("Force update dependencies for all packages")
  .action(() => {
    const logger = createEndpointLogger(false, defaultLocale);
    try {
      const rootDir = process.cwd();
      forceUpdateAllCommand(logger, rootDir, defaultLocale);
    } catch (error) {
      handleError(logger, "Force update failed:", error);
    }
  });

program
  .command("release-all")
  .description("Release all packages sequentially with state persistence")
  .action(async () => {
    const logger = createEndpointLogger(false, defaultLocale);
    try {
      const rootDir = process.cwd();
      await releaseAllCommand(logger, rootDir, defaultLocale);
    } catch (error) {
      handleError(logger, "Release all failed:", error);
    }
  });

program
  .command("force-release")
  .description("Force release all packages with version bump")
  .option(
    "-v, --version-bump <type>",
    "Version bump type (patch|minor|major|init)",
  )
  .action(async (options: ForceReleaseOptions) => {
    const logger = createEndpointLogger(false, defaultLocale);
    try {
      const rootDir = process.cwd();

      // Validate version bump type
      let versionBump: VersionBumpType | undefined;
      if (options.versionBump) {
        const typedValue = options.versionBump;

        if (
          typedValue === "patch" ||
          typedValue === "minor" ||
          typedValue === "major" ||
          typedValue === "init"
        ) {
          versionBump = typedValue;
        } else {
          // eslint-disable-next-line restricted/restricted-syntax -- CLI script throws for error reporting at startup
          throw new Error(
            `Invalid version bump type: ${typedValue}. Must be one of: patch, minor, major, init`,
          );
        }
      }

      await forceReleaseCommand(logger, rootDir, defaultLocale, versionBump);
    } catch (error) {
      handleError(logger, "Force release failed:", error);
    }
  });

program
  .command("continue")
  .description("Continue release from previous state")
  .action(async () => {
    const logger = createEndpointLogger(false, defaultLocale);
    const { t } = launchpadScopedTranslation.scopedT(defaultLocale);
    try {
      const rootDir = process.cwd();
      await continueReleaseCommand(logger, rootDir, t);
    } catch (error) {
      handleError(logger, "Continue release failed:", error);
    }
  });

program
  .command("status")
  .description("Show current release status")
  .action(() => {
    const logger = createEndpointLogger(false, defaultLocale);
    try {
      const rootDir = process.cwd();
      showReleaseStatusCommand(logger, rootDir);
    } catch (error) {
      handleError(logger, "Show status failed:", error);
    }
  });

program
  .command("weekly-update")
  .description("Weekly dependency update with branch creation and PR")
  .option("--branch <branch>", "Target branch name", "next_version_candidates")
  .action(async (options: WeeklyUpdateOptions) => {
    const logger = createEndpointLogger(false, defaultLocale);
    try {
      const rootDir = process.cwd();
      await weeklyUpdateCommand(logger, rootDir, defaultLocale, options.branch);
    } catch (error) {
      handleError(logger, "Weekly update failed:", error);
    }
  });

function handleError(
  logger: EndpointLogger,
  message: string,
  // eslint-disable-next-line restricted/no-unknown -- Build Infrastructure: Package.json parsing requires 'unknown' for flexible config structure
  error: unknown,
): never {
  logger.error(message, parseError(error));
  process.exit(1);
}

async function runInteractiveMode(
  logger: EndpointLogger,
  locale: CountryLanguage,
): Promise<void> {
  const { t } = launchpadScopedTranslation.scopedT(locale);
  logger.info("🚀 PWE Launchpad");

  const { action } = await inquirer.prompt<{ action: string }>([
    {
      type: "list",
      name: "action",
      message: "What would you like to do?",
      choices: [
        // Legacy repository management
        {
          name: "Navigate folders and open in VS Code",
          value: "navigate-folders",
        },
        { name: "Clone missing repositories", value: "clone-missing" },
        { name: "Update all repositories", value: "update-all" },
        {
          name: "Update all repositories (auto stash and stash pop)",
          value: "update-all-force",
        },
        // New release orchestration
        { name: "Force update all packages", value: "force-update-all" },
        { name: "Release all packages", value: "release-all" },
        { name: "Force release all packages", value: "force-release" },
        { name: "Continue previous release", value: "continue-release" },
        { name: "Show release status", value: "show-status" },
        { name: "Exit", value: "exit" },
      ],
    },
  ]);

  if (action === "exit") {
    logger.info("Goodbye! 👋");
    return;
  }

  const rootDir = process.cwd();

  try {
    logger.info(`Executing: ${action}...`);

    switch (action) {
      // Legacy repository management
      case "clone-missing":
      case "update-all":
      case "update-all-force":
      case "navigate-folders": {
        const config = await loadConfig(t);
        const configRootDir = getRootDirectory(t);

        switch (action) {
          case "clone-missing":
            await cloneMissingRepos(logger, configRootDir, config, t);
            break;
          case "update-all":
            await updateAllRepos(logger, false, configRootDir, config, locale);
            break;
          case "update-all-force":
            await updateAllRepos(logger, true, configRootDir, config, locale);
            break;
          case "navigate-folders":
            await navigateFolders(configRootDir, config);
            break;
        }
        break;
      }

      // New release orchestration
      case "force-update-all":
        forceUpdateAllCommand(logger, rootDir, locale);
        break;
      case "release-all":
        await releaseAllCommand(logger, rootDir, locale);
        break;
      case "force-release":
        await forceReleaseCommand(logger, rootDir, locale);
        break;
      case "continue-release":
        await continueReleaseCommand(logger, rootDir, t);
        break;
      case "show-status":
        showReleaseStatusCommand(logger, rootDir);
        break;
    }

    logger.info("Command completed successfully! ✅");
  } catch (error) {
    handleError(logger, "Error executing command:", error);
  }
}

// Parse command line arguments
program.parse();

// If no command was provided, run interactive mode
if (process.argv.slice(2).length === 0) {
  const logger = createEndpointLogger(false, defaultLocale);
  runInteractiveMode(logger, defaultLocale).catch((error) => {
    handleError(logger, "An unexpected error occurred:", error);
  });
}
