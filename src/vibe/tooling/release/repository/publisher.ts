/**
 * Publisher Service
 * Publish packages to npm, JSR, and run CI release commands
 */

import { execSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { z } from "zod";

import type { CountryLanguage } from "../../../core/i18n/core/config";
import type { ResponseType } from "../../../core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "../../../core/route/response.schema";
import { parseError } from "../../../core/utils/parse-error";
import type { EndpointLogger } from "../../../logger/types";
import type { CIEnvironment, PackageJson, ReleaseOptions } from "../definition";
import { scopedTranslation } from "../i18n";
import { MESSAGES } from "./constants";

class Publisher {
  runCiReleaseCommand(
    releaseConfig: ReleaseOptions,
    packageName: string,
    cwd: string,
    logger: EndpointLogger,
    dryRun: boolean,
    locale: CountryLanguage,
  ): ResponseType<void> {
    if (!releaseConfig.ciReleaseCommand) {
      return success();
    }

    const { command, env: envMapping } = releaseConfig.ciReleaseCommand;
    const commandStr = command.join(" ");

    if (dryRun) {
      logger.info(MESSAGES.DRY_RUN_MODE, { action: commandStr });
      return success();
    }

    logger.info(MESSAGES.CI_COMMAND_RUNNING, {
      package: packageName,
      command: commandStr,
    });

    const ciEnvEntries: Record<string, string | undefined> = {};
    for (const key in process.env) {
      const value = process.env[key];
      if (value !== undefined) {
        ciEnvEntries[key] = value;
      }
    }
    const ciEnv: NodeJS.ProcessEnv = z
      .custom<NodeJS.ProcessEnv>(
        (val) => typeof val === "object" && val !== null,
      )
      .parse(ciEnvEntries);

    if (envMapping) {
      for (const [key, value] of Object.entries(envMapping)) {
        const envValue = process.env[value];
        if (!envValue) {
          logger.error(`Required environment variable ${value} is not set`);
          const { t } = scopedTranslation.scopedT(locale);
          return fail({
            message: t("ci.envVarMissing", {
              variable: value,
              package: packageName,
            }),
            errorType: ErrorResponseTypes.INTERNAL_ERROR,
          });
        }
        ciEnv[key] = envValue;
      }
    }

    // Write .npmrc with auth token so npm publish can authenticate
    const npmToken = ciEnv["NPM_TOKEN"] ?? ciEnv["NODE_AUTH_TOKEN"];
    if (npmToken) {
      const npmrcPath = join(cwd, ".npmrc");
      writeFileSync(
        npmrcPath,
        `//registry.npmjs.org/:_authToken=${npmToken}\n`,
        "utf-8",
      );
      ciEnv["NODE_AUTH_TOKEN"] = npmToken;
    }

    try {
      execSync(commandStr, {
        stdio: "inherit",
        cwd,
        env: ciEnv,
      });
      logger.info(MESSAGES.CI_COMMAND_SUCCESS, { package: packageName });
      return success();
    } catch (error) {
      logger.error(MESSAGES.CI_COMMAND_FAILED, parseError(error));
      const { t } = scopedTranslation.scopedT(locale);
      return fail({
        message: t("ci.commandFailed", {
          package: packageName,
          error: String(error),
        }),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  publishToNpm(
    cwd: string,
    packageJson: PackageJson,
    releaseConfig: ReleaseOptions,
    logger: EndpointLogger,
    dryRun: boolean,
    ciEnv: CIEnvironment,
    locale: CountryLanguage,
  ): ResponseType<void> {
    // Skip private packages
    if (packageJson.private) {
      logger.info(MESSAGES.NPM_PUBLISH_SKIPPED, { package: packageJson.name });
      return success();
    }

    const npmConfig = releaseConfig.npm;
    if (npmConfig && !npmConfig.enabled) {
      return success();
    }

    const tag = npmConfig?.tag ?? packageJson.publishConfig?.tag ?? "latest";
    const access =
      npmConfig?.access ?? packageJson.publishConfig?.access ?? "public";
    const registry = npmConfig?.registry ?? packageJson.publishConfig?.registry;

    const commandParts = [
      "npm",
      "publish",
      `--tag ${tag}`,
      `--access ${access}`,
    ];

    if (registry) {
      commandParts.push(`--registry ${registry}`);
    }

    // Add provenance for supported CI environments
    if (npmConfig?.provenance && ciEnv.isCI) {
      if (ciEnv.provider === "github" || ciEnv.provider === "gitlab") {
        commandParts.push("--provenance");
        logger.info("NPM provenance enabled");
      } else {
        logger.warn(
          `NPM provenance not supported for CI provider: ${ciEnv.provider}`,
        );
      }
    }

    // Ignore npm scripts during publish
    if (npmConfig?.ignoreScripts) {
      commandParts.push("--ignore-scripts");
    }

    if (dryRun || npmConfig?.dryRun) {
      commandParts.push("--dry-run");
    }

    if (npmConfig?.otpEnvVar) {
      const otp = process.env[npmConfig.otpEnvVar];
      if (otp) {
        commandParts.push(`--otp ${otp}`);
      }
    }

    const command = commandParts.join(" ");
    logger.info(MESSAGES.NPM_PUBLISHING, { package: packageJson.name });

    try {
      execSync(command, { stdio: "inherit", cwd });
      logger.info(MESSAGES.NPM_PUBLISH_SUCCESS, { package: packageJson.name });
      return success();
    } catch (error) {
      logger.error(MESSAGES.NPM_PUBLISH_FAILED, parseError(error));
      const { t } = scopedTranslation.scopedT(locale);
      return fail({
        message: t("npm.publishFailed", {
          package: packageJson.name,
          error: String(error),
        }),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  publishToJsr(
    cwd: string,
    packageJson: PackageJson,
    releaseConfig: ReleaseOptions,
    logger: EndpointLogger,
    dryRun: boolean,
    locale: CountryLanguage,
  ): ResponseType<void> {
    const jsrConfig = releaseConfig.jsr;
    if (!jsrConfig || !jsrConfig.enabled) {
      return success();
    }

    logger.info(MESSAGES.JSR_PUBLISHING, { package: packageJson.name });

    const commandParts = ["deno", "publish"];

    if (jsrConfig.allowSlowTypes) {
      commandParts.push("--allow-slow-types");
    }

    if (jsrConfig.allowDirty) {
      commandParts.push("--allow-dirty");
    }

    if (dryRun || jsrConfig.dryRun) {
      commandParts.push("--dry-run");
    }

    const command = commandParts.join(" ");

    try {
      execSync(command, { stdio: "inherit", cwd });
      logger.info(MESSAGES.JSR_PUBLISH_SUCCESS, { package: packageJson.name });
      return success();
    } catch (error) {
      logger.error(MESSAGES.JSR_PUBLISH_FAILED, parseError(error));
      const { t } = scopedTranslation.scopedT(locale);
      return fail({
        message: t("jsr.failed", {
          package: packageJson.name,
          error: String(error),
        }),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}

// Singleton instance
export const publisher = new Publisher();
