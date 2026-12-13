import "server-only";

import {
  type ErrorResponseType,
  ErrorResponseTypes,
  fail,
} from "next-vibe/core/route/response.schema";

import { hasActiveFixtureReplay } from "../../testing/fetch-cache";
import { StreamErrorType } from "../core/constants";
import { checkNativeQuota } from "../core/native-quota";
import type { StreamLoopParams } from "./state";

/** Check admission before the CLI starts or the wallet takes a hold. */
export async function checkNativeTurnAdmission(
  params: StreamLoopParams,
): Promise<ErrorResponseType | null> {
  const { modelConfig, ctx, threadId, user, locale, t, logger } = params;
  // Replay launches no CLI: the host's own quota must not fail a fixture test.
  if (await hasActiveFixtureReplay(params.toolExecutionContext)) {
    return null;
  }
  const exhausted = await checkNativeQuota(modelConfig.providerModel);
  if (!exhausted) {
    return null;
  }
  logger.info("[AI Stream] Native agent subscription quota used up", {
    model: modelConfig.id,
    threadId,
    quotaProvider: exhausted.provider,
    window: exhausted.window,
    resetsAt: exhausted.resetsAt,
  });
  const message = t("route.errors.nativeAgentQuotaExhausted", {
    model: modelConfig.name,
    resetsAt: new Date(exhausted.resetsAt).toLocaleString(locale, {
      dateStyle: "medium",
      timeStyle: "short",
    }),
  });
  const error = fail({
    message,
    errorType: ErrorResponseTypes.PAYMENT_REQUIRED,
  });
  await ctx.dbWriter.emitErrorMessage({
    threadId,
    user,
    content: message,
    error,
    errorType: StreamErrorType.STREAM_ERROR,
    parentId: ctx.lastParentId,
    sequenceId: ctx.lastSequenceId,
  });
  return error;
}
