/**
 * Image Concat Repository
 * Combines the caller's own images on this server (sharp, no provider, no
 * AI), stores the result like any generated image and charges nothing.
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

import {
  DEFAULT_IMAGE_OUTPUT_FORMAT,
  IMAGE_OUTPUT_MIME,
  IMAGE_TOOL_MAX_INPUT_BYTES,
  IMAGE_TOOL_MAX_PIXELS,
  parseImageBackground,
} from "../shared/image-format";
import {
  type CanvasLayer,
  composeCanvas,
  encodeImage,
  type ImageSize,
  probeImage,
  resizeToRaw,
} from "../shared/image-ops";
import { loadOwnMediaFile, storeOwnToolMedia } from "../shared/own-media-file";
import {
  DEFAULT_IMAGE_CONCAT_BACKGROUND,
  DEFAULT_IMAGE_CONCAT_LAYOUT,
  IMAGE_CONCAT_MAX_IMAGES,
} from "./constants";
import type {
  ImageConcatPostRequestOutput,
  ImageConcatPostResponseOutput,
} from "./definition";
import type { ImageConcatT } from "./i18n";
import { planImageConcat } from "./plan";

const BYTES_PER_MB = 1024 * 1024;
const LOG_TAG = "[ImageConcat]";

export class ImageConcatRepository {
  static async concat(
    data: ImageConcatPostRequestOutput,
    user: JwtPayloadType,
    locale: CountryLanguage,
    logger: EndpointLogger,
    t: ImageConcatT,
    toolExecutionContext: ToolExecutionContext,
  ): Promise<ResponseType<ImageConcatPostResponseOutput>> {
    const urls = data.imageUrls.slice(0, IMAGE_CONCAT_MAX_IMAGES);
    const layout = data.layout ?? DEFAULT_IMAGE_CONCAT_LAYOUT;
    const format = data.format ?? DEFAULT_IMAGE_OUTPUT_FORMAT;
    const gap = data.gap ?? 0;
    const sources: Array<{ bytes: Buffer; size: ImageSize }> = [];
    for (const [index, url] of urls.entries()) {
      const position = index + 1;
      let referenceFailure = "unavailable";
      const loaded = await loadOwnMediaFile({
        url,
        position,
        user,
        locale,
        logger,
        logTag: LOG_TAG,
        onFailure: (reason) => { referenceFailure = reason; },
      });
      if (!loaded) {
        return withRouteFailureSource(fail({
          message: t("post.errors.imageUnavailable", { position }),
          errorType: ErrorResponseTypes.NOT_FOUND,
        }), "handler-result", "image-concat-source-unavailable", { position, referenceFailure });
      }
      if (loaded.bytes.length > IMAGE_TOOL_MAX_INPUT_BYTES) {
        return fail({
          message: t("post.errors.fileTooLarge", {
            position,
            limit: Math.round(IMAGE_TOOL_MAX_INPUT_BYTES / BYTES_PER_MB),
          }),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }
      const size = await probeImage(loaded.bytes);
      if (!size) {
        return fail({
          message: t("post.errors.notAnImage", {
            position,
            megapixels: Math.round(IMAGE_TOOL_MAX_PIXELS / 1_000_000),
          }),
          errorType: ErrorResponseTypes.INVALID_FORMAT_ERROR,
        });
      }
      sources.push({ bytes: loaded.bytes, size });
    }

    const plan = planImageConcat(
      sources.map((source) => source.size),
      { layout, gap, columns: data.columns },
    );
    if (!plan) {
      return fail({
        message: t("post.errors.tooLarge"),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }

    let encoded: { bytes: Buffer; width: number; height: number };
    try {
      // One image decoded at a time, already at its planned size.
      const layers: CanvasLayer[] = [];
      for (const [index, source] of sources.entries()) {
        const placed = plan.images[index];
        if (!placed) {
          continue;
        }
        layers.push({
          ...placed,
          pixels: await resizeToRaw(source.bytes, placed),
        });
      }
      const canvas = await composeCanvas(
        { width: plan.width, height: plan.height },
        parseImageBackground(
          data.background ?? DEFAULT_IMAGE_CONCAT_BACKGROUND,
        ),
        layers,
      );
      encoded = await encodeImage(canvas, format);
    } catch (error) {
      logger.error(`${LOG_TAG} Combining failed`, {
        error: parseError(error).message,
        imageCount: sources.length,
        layout,
        width: plan.width,
        height: plan.height,
      });
      return fail({
        message: t("post.errors.combineFailed"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }

    const imageUrl = await storeOwnToolMedia({
      bytes: encoded.bytes,
      filename: `combined-image-${Date.now()}.${format}`,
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

    logger.info(`${LOG_TAG} Images combined`, {
      imageCount: sources.length,
      layout,
      columns: plan.columns,
      width: encoded.width,
      height: encoded.height,
      bytes: encoded.bytes.byteLength,
    });
    return success({
      imageUrl,
      width: encoded.width,
      height: encoded.height,
      imageCount: sources.length,
    });
  }
}
