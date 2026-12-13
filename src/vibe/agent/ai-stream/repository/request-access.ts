import "server-only";

import type { ErrorResponseType } from "next-vibe/core/route/response.schema";
import { ErrorResponseTypes, fail } from "next-vibe/core/route/response.schema";
import { foreignScriptRejectionOutcome } from "next-vibe/logger/http-refusal";
import {
  httpCallerForLogger,
  httpValidationEvidence,
} from "next-vibe/logger/security-event";
import type { EndpointLogger, LoggerMetadata } from "next-vibe/logger/types";

import { DefaultFolderId } from "../../../core/execution-context";
import type { Platform } from "../../../platforms/platforms";
import type { AiStreamT } from "../stream/i18n";
import { isGuestDirectBackgroundRun } from "./index";

/**
 * A guest root refusal for a caller that is provably not our client (prod
 * c1pXGkJ6B9GR4WRe 2026-12-07: curl posting ai-run as a guest) is counted;
 * our clients' refusals keep the warning.
 */
function logRootRefusal(
  logger: EndpointLogger,
  message: string,
  details: Record<string, LoggerMetadata>,
): void {
  const scriptedOutcome = foreignScriptRejectionOutcome(
    httpCallerForLogger(logger),
  );
  const metadata = { ...details, ...httpValidationEvidence(logger) };
  if (scriptedOutcome === null) {
    logger.warn(message, metadata);
  } else {
    logger.info(scriptedOutcome, metadata);
  }
}

export function checkStreamRootAccess(
  isPublic: boolean,
  rootFolderId: DefaultFolderId,
  operation: string,
  logger: EndpointLogger,
  t: AiStreamT,
): ErrorResponseType | null {
  // Existing lead-owned Background threads still pass the ownership check.
  if (
    !isPublic ||
    rootFolderId === DefaultFolderId.INCOGNITO ||
    rootFolderId === DefaultFolderId.BACKGROUND
  ) {
    return null;
  }
  logRootRefusal(logger, "[AiStream] Guest stream root refused", {
    rootFolderId,
    operation,
    refusalDetail: {
      decision: "guest-persistent-root",
      authenticationRequired: true,
    },
  });
  return fail({
    message: t("route.errors.threadPostForbidden"),
    errorType: ErrorResponseTypes.FORBIDDEN,
  });
}

export function checkRunRootAccess(
  isPublic: boolean,
  rootFolder: DefaultFolderId | undefined,
  callerToolCallId: string | undefined,
  cronTaskId: string | undefined,
  platform: Platform,
  logger: EndpointLogger,
  t: AiStreamT,
): ErrorResponseType | null {
  const rootFolderId = rootFolder ?? DefaultFolderId.BACKGROUND;
  if (
    !isPublic ||
    rootFolderId === DefaultFolderId.INCOGNITO ||
    (rootFolderId === DefaultFolderId.BACKGROUND &&
      !isGuestDirectBackgroundRun({
        isPublic,
        rootFolderId,
        callerToolCallId,
        cronTaskId,
      }))
  ) {
    return null;
  }
  logRootRefusal(logger, "[AiStreamRun] Guest run root refused", {
    rootFolderId,
    platform,
    hasParentToolCall: Boolean(callerToolCallId),
    isCron: Boolean(cronTaskId),
    refusalDetail: {
      rootSource: rootFolder === undefined ? "default" : "explicit",
      decision:
        rootFolderId === DefaultFolderId.BACKGROUND
          ? "direct-guest-background"
          : "guest-persistent-root",
    },
  });
  return fail({
    message: t("route.errors.authenticationRequired"),
    errorType: ErrorResponseTypes.FORBIDDEN,
  });
}
