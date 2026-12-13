import { promises as fs } from "node:fs";
import { join } from "node:path";

import { z } from "zod";

import { coreEnv } from "../../../core/env";
import type { CountryLanguage } from "../../../core/i18n/core/config";
import type { ResponseType } from "../../../core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "../../../core/route/response.schema";
import { parseError } from "../../../core/utils/parse-error";
import type { SessionData } from "../../../identity/auth/base-auth-handler";
import type { EndpointLogger } from "../../../logger/types";
import { scopedTranslation as cliScopedTranslation } from "../i18n";

/**
 * Session file path
 * Stored in project root directory
 */
const SESSION_FILE_NAME = ".vibe.session";

/**
 * Get project root directory
 * This is more reliable than process.cwd() which depends on where the process was started
 */
function getProjectRoot(): string {
  // Try environment variable first (can be set by CLI or MCP config)
  if (coreEnv.PROJECT_ROOT) {
    return coreEnv.PROJECT_ROOT;
  }

  // Fall back to process.cwd() - this will work when MCP server runs from project root
  return process.cwd();
}

/**
 * Error message patterns for file not found errors
 */
const FILE_NOT_FOUND_ERROR_PATTERNS = {
  ENOENT: "ENOENT",
  NO_SUCH_FILE: "no such file",
} as const;

/**
 * Get session file path
 * Uses project root from environment variable or falls back to cwd
 */
function getSessionFilePath(): string {
  const projectRoot = getProjectRoot();
  const sessionPath = join(projectRoot, SESSION_FILE_NAME);

  return sessionPath;
}

/**
 * Read and parse the session file without checking expiry.
 * Returns null if the file is missing or malformed.
 * Callers are responsible for deciding whether the session is still valid.
 */
const SessionDataSchema = z.object({
  token: z.string().min(1),
  userId: z.string().min(1),
  leadId: z.string().min(1),
  expiresAt: z.string().min(1),
  createdAt: z.string().default(""),
});

async function readSessionFileRaw(
  logger: EndpointLogger,
): Promise<SessionData | null> {
  try {
    const sessionPath = getSessionFilePath();
    const fileContent = await fs.readFile(sessionPath, "utf-8");
    const parsed = SessionDataSchema.safeParse(JSON.parse(fileContent));

    if (!parsed.success) {
      logger.debug("[SESSION FILE] Session file malformed, ignoring");
      return null;
    }

    return parsed.data;
  } catch (error) {
    const parsedError = parseError(error);
    const isFileNotFoundError =
      parsedError.message.includes(FILE_NOT_FOUND_ERROR_PATTERNS.ENOENT) ||
      parsedError.message.includes(FILE_NOT_FOUND_ERROR_PATTERNS.NO_SUCH_FILE);
    if (!isFileNotFoundError) {
      logger.error(
        `[SESSION FILE] Error reading session file: ${parsedError.message} (path: ${getSessionFilePath()}, projectRoot: ${getProjectRoot()}, cwd: ${process.cwd()})`,
      );
    }
    return null;
  }
}

/**
 * Read session data from .vibe.session file
 */
export async function readSessionFile(
  logger: EndpointLogger,
  locale: CountryLanguage,
): Promise<ResponseType<SessionData>> {
  const sessionData = await readSessionFileRaw(logger);

  if (!sessionData) {
    const { t } = cliScopedTranslation.scopedT(locale);
    return fail({
      message: t("vibe.errors.notFound"),
      errorType: ErrorResponseTypes.NOT_FOUND,
    });
  }

  return success(sessionData);
}

/**
 * Read session token from file even if locally expired.
 * Used when the DB should be the authoritative expiry check.
 * Returns null if the file is missing or malformed.
 */
export async function readSessionToken(
  logger: EndpointLogger,
): Promise<SessionData | null> {
  return readSessionFileRaw(logger);
}

/**
 * Write session data to .vibe.session file
 */
export async function writeSessionFile(
  sessionData: SessionData,
  logger: EndpointLogger,
  locale: CountryLanguage,
): Promise<ResponseType<void>> {
  try {
    const sessionPath = getSessionFilePath();

    logger.debug(
      `[SESSION FILE] Writing session file (path: ${sessionPath}, userId: ${sessionData.userId})`,
    );

    // Validate session data
    if (
      !sessionData.token ||
      !sessionData.userId ||
      !sessionData.leadId ||
      !sessionData.expiresAt
    ) {
      const { t } = cliScopedTranslation.scopedT(locale);
      return fail({
        message: t("vibe.errors.invalidData"),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }

    const fileContent = JSON.stringify(sessionData, null, 2);
    await fs.writeFile(sessionPath, fileContent, "utf-8");

    logger.debug(
      `[SESSION FILE] Written successfully (path: ${sessionPath}, userId: ${sessionData.userId})`,
    );

    return success();
  } catch (error) {
    const parsedError = parseError(error);

    logger.error(
      `[SESSION FILE] Error writing session file: ${parsedError.message}`,
    );
    const { t } = cliScopedTranslation.scopedT(locale);
    return fail({
      message: t("vibe.errors.writeFailed", { error: parsedError.message }),
      errorType: ErrorResponseTypes.INTERNAL_ERROR,
    });
  }
}

/**
 * Delete session file
 */
export async function deleteSessionFile(
  logger: EndpointLogger,
  locale: CountryLanguage,
): Promise<ResponseType<void>> {
  try {
    const sessionPath = getSessionFilePath();

    logger.debug(`[SESSION FILE] Deleting session file (path: ${sessionPath})`);

    await fs.unlink(sessionPath);

    logger.debug(`[SESSION FILE] Deleted successfully (path: ${sessionPath})`);
    return success();
  } catch (error) {
    const parsedError = parseError(error);

    // File not found is not an error - already logged out
    const isFileNotFoundError =
      parsedError.message.includes(FILE_NOT_FOUND_ERROR_PATTERNS.ENOENT) ||
      parsedError.message.includes(FILE_NOT_FOUND_ERROR_PATTERNS.NO_SUCH_FILE);
    if (isFileNotFoundError) {
      logger.debug("[SESSION FILE] File not found - already logged out");
      return success();
    }

    logger.error(
      `[SESSION FILE] Error deleting session file: ${parsedError.message}`,
    );
    const { t } = cliScopedTranslation.scopedT(locale);
    return fail({
      message: t("vibe.errors.deleteFailed", { error: parsedError.message }),
      errorType: ErrorResponseTypes.INTERNAL_ERROR,
    });
  }
}
