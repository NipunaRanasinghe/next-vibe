/**
 * Image Crop Repository
 * Crops, reshapes and resizes one of the caller's own images on this server
 * (sharp, no provider, no AI), stores the result like any generated image
 * and charges nothing.
 */

import "server-only";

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
import { withRouteFailureSource } from "next-vibe/logger/security-event";
import type { EndpointLogger } from "next-vibe/logger/types";

import { parseAspectRatio } from "../image-generation/aspect-ratio";
import {
  DEFAULT_IMAGE_OUTPUT_FORMAT,
  IMAGE_OUTPUT_MIME,
  IMAGE_TOOL_MAX_INPUT_BYTES,
  IMAGE_TOOL_MAX_PIXELS,
  IMAGE_TOOL_MAX_SIDE,
  parseImageBackground,
} from "../shared/image-format";
import { encodeImage, openImage, probeImage } from "../shared/image-ops";
import { loadOwnMediaFile, storeOwnToolMedia } from "../shared/own-media-file";
import {
  DEFAULT_IMAGE_CROP_BACKGROUND,
  DEFAULT_IMAGE_CROP_FIT,
} from "./constants";
import type {
  ImageCropPostRequestOutput,
  ImageCropPostResponseOutput,
} from "./definition";
import type { ImageCropT } from "./i18n";
import { planImageCrop } from "./plan";

const BYTES_PER_MB = 1024 * 1024;
const LOG_TAG = "[ImageCrop]";

export class ImageCropRepository {
  static async crop(
    data: ImageCropPostRequestOutput,
    user: JwtPayloadType,
    locale: CountryLanguage,
    logger: EndpointLogger,
    t: ImageCropT,
    toolExecutionContext: ToolExecutionContext,
  ): Promise<ResponseType<ImageCropPostResponseOutput>> {
    const format = data.format ?? DEFAULT_IMAGE_OUTPUT_FORMAT;
    const fit = data.fit ?? DEFAULT_IMAGE_CROP_FIT;
    const ratio = data.aspectRatio ? parseAspectRatio(data.aspectRatio) : null;
    if (data.aspectRatio && ratio === null) {
      return fail({
        message: t("post.errors.badRatio", { ratio: data.aspectRatio }),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }

    let referenceFailure = "unavailable";
    const loaded = await loadOwnMediaFile({
      url: data.inputMediaUrl,
      position: 1,
      user,
      locale,
      logger,
      logTag: LOG_TAG,
      onFailure: (reason) => { referenceFailure = reason; },
    });
    if (!loaded) {
      return withRouteFailureSource(fail({
        message: t("post.errors.imageUnavailable"),
        errorType: ErrorResponseTypes.NOT_FOUND,
      }), "handler-result", "image-crop-source-unavailable", { referenceFailure });
    }
    if (loaded.bytes.length > IMAGE_TOOL_MAX_INPUT_BYTES) {
      return fail({
        message: t("post.errors.fileTooLarge", {
          limit: Math.round(IMAGE_TOOL_MAX_INPUT_BYTES / BYTES_PER_MB),
        }),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }
    const source = await probeImage(loaded.bytes);
    if (!source) {
      return fail({
        message: t("post.errors.notAnImage", {
          megapixels: Math.round(IMAGE_TOOL_MAX_PIXELS / 1_000_000),
        }),
        errorType: ErrorResponseTypes.INVALID_FORMAT_ERROR,
      });
    }

    const plan = planImageCrop(source, {
      x: data.x,
      y: data.y,
      cropWidth: data.cropWidth,
      cropHeight: data.cropHeight,
      ratio,
      fit,
      targetWidth: data.targetWidth,
      targetHeight: data.targetHeight,
    });
    if (!plan.ok) {
      const sizes = {
        width: source.width,
        height: source.height,
        limit: IMAGE_TOOL_MAX_SIDE,
      };
      return fail({
        message:
          plan.reason === "boxIncomplete"
            ? t("post.errors.boxIncomplete")
            : plan.reason === "boxOutside"
              ? t("post.errors.boxOutside", sizes)
              : plan.reason === "ratioConflict"
                ? t("post.errors.ratioConflict")
                : t("post.errors.tooLarge", sizes),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }

    let encoded: { bytes: Buffer; width: number; height: number };
    try {
      let pipeline = await openImage(loaded.bytes);
      if (plan.extract) {
        pipeline = pipeline.extract(plan.extract);
      }
      if (plan.resize) {
        pipeline = pipeline.resize(plan.resize.width, plan.resize.height, {
          fit: plan.resize.fit,
          position: "centre",
          background: parseImageBackground(
            data.background ?? DEFAULT_IMAGE_CROP_BACKGROUND,
          ),
        });
      }
      encoded = await encodeImage(pipeline, format);
    } catch (error) {
      logger.error(`${LOG_TAG} Cropping failed`, {
        error: parseError(error).message,
        sourceWidth: source.width,
        sourceHeight: source.height,
        extractLeft: plan.extract?.left ?? null,
        extractTop: plan.extract?.top ?? null,
        extractWidth: plan.extract?.width ?? null,
        extractHeight: plan.extract?.height ?? null,
        resizeWidth: plan.resize?.width ?? null,
        resizeHeight: plan.resize?.height ?? null,
        resizeFit: plan.resize?.fit ?? null,
      });
      return fail({
        message: t("post.errors.cropFailed"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }

    const imageUrl = await storeOwnToolMedia({
      bytes: encoded.bytes,
      filename: `cropped-image-${Date.now()}.${format}`,
      mimeType: IMAGE_OUTPUT_MIME[format],
      user,
      toolExecutionContext,
      logger,
      logTag: LOG_TAG,
    });
    if (!imageUrl) {
      return fail({
        message: t("post.errors.storeFailed"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }

    logger.info(`${LOG_TAG} Image cropped`, {
      sourceWidth: source.width,
      sourceHeight: source.height,
      width: encoded.width,
      height: encoded.height,
      fit,
      bytes: encoded.bytes.byteLength,
    });
    return success({
      imageUrl,
      width: encoded.width,
      height: encoded.height,
      sourceWidth: source.width,
      sourceHeight: source.height,
    });
  }
}
