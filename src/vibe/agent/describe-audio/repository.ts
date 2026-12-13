/**
 * Describe Audio Repository
 * Reads an audio file and describes it with the configured audio vision model:
 * what is heard, plus a sound-quality check (muffled or dull sound, clipping,
 * noise, artifacts). Billed like describe_video through the normal model
 * pricing path.
 */

import "server-only";

import { generateText as aiGenerateText } from "ai";
import type { ToolExecutionContext } from "next-vibe/core/execution-context";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";

import { creditPolicyReason } from "@/credits/anti-farming/reason";
import { protectedBalance } from "@/credits/anti-farming/spending";
import { scopedTranslation as creditsScopedTranslation } from "@/credits/i18n";
import { CreditRepository } from "@/credits/repository";
import { formatCreditAmount } from "@/products/credit-money";

import {
  type OpenUncensoredCharge,
  takeOpenUncensoredCharge,
} from "../ai-stream/providers/openuncensored";
import { ProviderFactory } from "../ai-stream/repository/core/infra";
import { ModalityResolver } from "../ai-stream/repository/core/modality-resolver";
import { describeWithVisionFallback } from "../ai-stream/repository/handlers/vision-describe";
import { TokenAccumulator } from "../ai-stream/repository/loop/token-accumulator";
import { getEnvAvailability } from "../env-availability";
import { VISION_MINIMUM_BALANCE } from "../shared/constants";
import { downloadVisionMedia } from "../shared/fixture-download";
import {
  parseBase64DataUri,
  resolveMediaReference,
} from "../shared/media-generation";
import {
  type MediaProviderAttempt,
  recordMediaToolTiming,
} from "../shared/media-tool-timing";
import {
  extractLanguageModelRequestId,
  mergeProviderJobIds,
} from "../shared/provider-job-id";
import {
  resolveActiveFavoriteConfig,
  resolveFavoriteConfig,
} from "../skills/favorites/repository";
import { DESCRIBE_AUDIO_PROMPT } from "./constants";
import type {
  DescribeAudioPostRequestOutput,
  DescribeAudioPostResponseOutput,
} from "./definition";
import type { DescribeAudioT } from "./i18n";

export class DescribeAudioRepository {
  static async describeAudio(
    data: DescribeAudioPostRequestOutput,
    user: JwtPayloadType,
    locale: CountryLanguage,
    logger: EndpointLogger,
    t: DescribeAudioT,
    favoriteId: string | undefined,
    /** Fixture chain of the calling stream — the vision model call binds it. */
    toolExecutionContext: ToolExecutionContext,
  ): Promise<ResponseType<DescribeAudioPostResponseOutput>> {
    const tCredits = creditsScopedTranslation.scopedT(locale).t;
    const userId = !user.isPublic && "id" in user ? user.id : undefined;

    // Resolve favorite on demand from favoriteId - picks up latest DB state
    const favorite =
      (await resolveFavoriteConfig(favoriteId, userId)) ??
      (await resolveActiveFavoriteConfig(userId));

    const availability = await getEnvAvailability();
    const visionModel = ModalityResolver.resolveAudioVisionModel(
      { skill: null, favorite },
      user,
      availability,
    );
    if (!visionModel) {
      return fail({
        message: t("post.errors.noVisionModel"),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }

    // Own storage files sit behind the auth-gated files route: read them with
    // the caller's permissions and send the bytes. The provider fetching our
    // URL has no session, so a private-thread file 404s for it.
    const resolveStartedAt = performance.now();
    const fileReference = await resolveMediaReference(
      data.fileUrl,
      user,
      logger,
      locale,
    );
    const resolveMs = Math.round(performance.now() - resolveStartedAt);
    if (!fileReference) {
      return fail({
        message: t("post.errors.not_found.description"),
        errorType: ErrorResponseTypes.NOT_FOUND,
      });
    }
    const inlineFile = parseBase64DataUri(fileReference);
    const remoteUrl = inlineFile ? null : URL.parse(fileReference);
    if (!inlineFile && !remoteUrl) {
      return fail({
        message: t("post.errors.not_found.description"),
        errorType: ErrorResponseTypes.NOT_FOUND,
      });
    }

    const balanceResult = await CreditRepository.getBalance(
      user,
      logger,
      tCredits,
      locale,
    );
    if (!balanceResult.success) {
      return fail({
        message: t("post.errors.balanceCheckFailed"),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }
    // Cost is only known after the call — refuse up front when the account
    // can't cover even the smallest description instead of going negative.
    if (balanceResult.data.total < VISION_MINIMUM_BALANCE) {
      return fail({
        message: t("post.errors.insufficientCredits", {
          balance: formatCreditAmount(balanceResult.data.total, locale),
          minimum: formatCreditAmount(VISION_MINIMUM_BALANCE, locale),
        }),
        errorType: ErrorResponseTypes.PAYMENT_REQUIRED,
      });
    }

    let downloadMs = 0;
    const attempts: MediaProviderAttempt[] = [];
    try {
      const downloadStartedAt = performance.now();
      const downloaded = remoteUrl
        ? await downloadVisionMedia(remoteUrl, toolExecutionContext, logger)
        : undefined;
      downloadMs = Math.round(performance.now() - downloadStartedAt);
      if (downloaded && !downloaded.ok) {
        logger.warn("[DescribeAudio] Remote media could not be loaded", {
          mediaDownload: downloaded.evidence,
        });
        return downloaded.evidence.disposition === "policy-refusal"
          ? fail({
              message: t("post.errors.validation_failed.description"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            })
          : fail({
              message: t("post.errors.not_found.description"),
              errorType: ErrorResponseTypes.NOT_FOUND,
            });
      }
      const mediaData = inlineFile?.base64 ?? downloaded?.data;
      if (!mediaData) {
        return fail({
          message: t("post.errors.not_found.description"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }
      const receivedMimeType = inlineFile?.mimeType ?? downloaded?.mediaType;
      const declaredMimeType = receivedMimeType?.startsWith("audio/")
        ? receivedMimeType
        : "audio/mpeg";
      const wireBilling: {
        charge?: OpenUncensoredCharge;
        deduction?: Awaited<
          ReturnType<typeof CreditRepository.deductCreditsForModelUsage>
        >;
      } = {};
      const outcome = await describeWithVisionFallback({
        model: visionModel,
        mediaSource: inlineFile
          ? data.fileUrl.startsWith("data:")
            ? "inline-upload"
            : "storage-file"
          : "remote-url",
        mediaContext: {
          remoteHost: remoteUrl?.hostname,
          urlExt: remoteUrl
            ? (/\.([a-z0-9]{2,6})$/i
                .exec(remoteUrl.pathname)?.[1]
                ?.toLowerCase() ?? null)
            : undefined,
        },
        readMediaDownload: () =>
          downloaded && {
            ...downloaded.evidence,
            requestedMimeType: declaredMimeType,
          },
        checkCredits: (model) =>
          protectedBalance(
            user.id,
            user.leadId,
            model.id,
            balanceResult.data.total,
            VISION_MINIMUM_BALANCE,
            tCredits,
            locale,
          ),
        resolveFallback: (failedId) =>
          ModalityResolver.resolveAudioVisionFallback(
            failedId,
            user,
            availability,
          ),
        logger,
        logTag: "[DescribeAudio]",
        run: async (model, abortSignal) => {
          const languageModel = ProviderFactory.getProviderForModel(
            model,
            logger,
            toolExecutionContext,
          ).chat(model.providerModel);
          wireBilling.charge = undefined;
          wireBilling.deduction = undefined;
          const inferenceStartedAt = performance.now();
          let requestId: string | undefined;
          try {
            const result = await aiGenerateText({
              model: languageModel,
              abortSignal,
              messages: [
                {
                  role: "user" as const,
                  content: [
                    {
                      type: "file" as const,
                      data: mediaData,
                      mediaType: declaredMimeType,
                    },
                    {
                      type: "text" as const,
                      text: data.context
                        ? `${data.context}\n\n${DESCRIBE_AUDIO_PROMPT}`
                        : DESCRIBE_AUDIO_PROMPT,
                    },
                  ],
                },
              ],
            });
            requestId = extractLanguageModelRequestId(
              result.response,
              result.providerMetadata,
            );
            return result;
          } finally {
            attempts.push({
              provider: model.apiProvider,
              model: model.providerModel,
              elapsedMs: Math.round(performance.now() - inferenceStartedAt),
              requestId,
            });
            const charge = await takeOpenUncensoredCharge(
              languageModel,
              "describe-audio",
            );
            if (charge) {
              wireBilling.charge = charge;
              if (charge.credits > 0) {
                wireBilling.deduction =
                  await CreditRepository.deductCreditsForModelUsage(
                    user,
                    charge.credits,
                    model.id,
                    logger,
                    tCredits,
                    locale,
                    charge.upstreamCost,
                    model.apiProvider,
                    charge.tokenUsage,
                    charge.providerJob,
                  );
              }
            }
          }
        },
      });
      if (!outcome.ok) {
        if (outcome.creditRefusal) {
          return outcome.creditRefusal;
        }
        return fail({
          message: t("post.errors.descriptionFailed", {
            error: outcome.reason,
          }),
          errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
        });
      }
      const { result, model: usedModel, text: description } = outcome;
      // Same rule as chat turns: providers that report the call's real cost
      // (OpenRouter, NanoGPT, Venice) bill it x markup; others (or a missing
      // cost, logged) bill the listed token price.
      const { credits: creditCost, upstreamCost } =
        wireBilling.charge ??
        TokenAccumulator.chargeSingleCall(
          usedModel,
          {
            inputTokens: result.usage.inputTokens ?? 0,
            outputTokens: result.usage.outputTokens ?? 0,
            cachedInputTokens: 0,
            cacheWriteTokens: 0,
          },
          result.providerMetadata,
          logger,
        );

      logger.debug("[DescribeAudio] Description generated", {
        modelId: usedModel.id,
        textLength: description.length,
        creditCost,
      });

      if (creditCost > 0) {
        const deductResult =
          wireBilling.deduction ??
          (await CreditRepository.deductCreditsForModelUsage(
            user,
            creditCost,
            usedModel.id,
            logger,
            tCredits,
            locale,
            upstreamCost,
            usedModel.apiProvider,
            undefined,
            mergeProviderJobIds([
              extractLanguageModelRequestId(result.response),
            ]),
          ));
        if (!deductResult.success) {
          if (creditPolicyReason(deductResult.errorType.errorKey)) {
            return deductResult;
          }
          logger.error("[DescribeAudio] Failed to deduct credits", {
            creditCost,
          });
          return fail({
            message: t("post.errors.creditsFailed"),
            errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
          });
        }
      }

      return success({
        text: description,
        model: usedModel.id,
        creditCost,
      });
    } catch (error) {
      const msg = parseError(error).message;
      logger.error("[DescribeAudio] Failed", {
        error: msg,
        modelId: visionModel.id,
      });
      return fail({
        message: t("post.errors.descriptionFailed", { error: msg }),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    } finally {
      recordMediaToolTiming(toolExecutionContext.callerToolCallId, {
        tool: "describe_audio",
        resolveMs,
        downloadMs,
        attempts,
      });
    }
  }
}
