/**
 * Image + Audio to Video Repository
 * Muxes one of the caller's images and audio files into an MP4 with ffmpeg
 * on this server (no provider, no video model): the still image is the
 * picture, the audio the sound, the length that of the audio. Stored like
 * any generated media, charges nothing, same as concat_audio.
 */

import "server-only";

import type { ToolExecutionContext } from "next-vibe/core/execution-context";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  type ErrorResponseType,
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";

import {
  type FfmpegRunResult,
  probeMedia,
  withFfmpegWorkspace,
} from "../shared/ffmpeg";
import { recordMediaToolTiming } from "../shared/media-tool-timing";
import { loadOwnMediaFile, storeOwnToolMedia } from "../shared/own-media-file";
import { buildImageAudioArgs, buildStillVideoArgs, stillFrameSize } from "./args";
import {
  IMAGE_AUDIO_VIDEO_MAX_AUDIO_BYTES,
  IMAGE_AUDIO_VIDEO_MAX_IMAGE_BYTES,
  IMAGE_AUDIO_VIDEO_MAX_SECONDS,
} from "./constants";
import type {
  ImageAudioVideoPostRequestOutput,
  ImageAudioVideoPostResponseOutput,
} from "./definition";
import type { ImageAudioVideoT } from "./i18n";

const BYTES_PER_MB = 1024 * 1024;
const LOG_TAG = "[ImageAudioVideo]";

function encodeFailure(
  run: Extract<FfmpegRunResult, { ok: false }>,
  t: ImageAudioVideoT,
  logger: EndpointLogger,
  step: string,
): ErrorResponseType {
  if (run.reason === "missing-binary") {
    logger.error(`${LOG_TAG} ffmpeg is not installed on this server`, {
      step,
    });
    return fail({
      message: t("post.errors.ffmpegMissing"),
      errorType: ErrorResponseTypes.INTERNAL_ERROR,
    });
  }
  logger.error(`${LOG_TAG} ffmpeg failed`, {
    step,
    reason: run.reason,
    exitCode: run.exitCode,
    stderrTail: run.stderrTail,
  });
  return fail({
    message: t("post.errors.muxFailed"),
    errorType: ErrorResponseTypes.INTERNAL_ERROR,
  });
}

export class ImageAudioVideoRepository {
  static async create(
    data: ImageAudioVideoPostRequestOutput,
    user: JwtPayloadType,
    locale: CountryLanguage,
    logger: EndpointLogger,
    t: ImageAudioVideoT,
    toolExecutionContext: ToolExecutionContext,
  ): Promise<ResponseType<ImageAudioVideoPostResponseOutput>> {
    const loadStartedAt = performance.now();
    const image = await loadOwnMediaFile({
      url: data.imageUrl,
      position: 1,
      user,
      locale,
      logger,
      logTag: LOG_TAG,
    });
    if (!image) {
      return fail({
        message: t("post.errors.imageUnavailable"),
        errorType: ErrorResponseTypes.NOT_FOUND,
      });
    }
    if (image.bytes.length > IMAGE_AUDIO_VIDEO_MAX_IMAGE_BYTES) {
      return fail({
        message: t("post.errors.imageTooLarge", {
          limit: Math.round(IMAGE_AUDIO_VIDEO_MAX_IMAGE_BYTES / BYTES_PER_MB),
        }),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }
    const audio = await loadOwnMediaFile({
      url: data.audioUrl,
      position: 2,
      user,
      locale,
      logger,
      logTag: LOG_TAG,
    });
    if (!audio) {
      return fail({
        message: t("post.errors.audioUnavailable"),
        errorType: ErrorResponseTypes.NOT_FOUND,
      });
    }
    if (audio.bytes.length > IMAGE_AUDIO_VIDEO_MAX_AUDIO_BYTES) {
      return fail({
        message: t("post.errors.audioTooLarge", {
          limit: Math.round(IMAGE_AUDIO_VIDEO_MAX_AUDIO_BYTES / BYTES_PER_MB),
        }),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }
    const loadMs = Math.round(performance.now() - loadStartedAt);

    const workspaceRequestedAt = performance.now();
    let workspaceWaitMs = 0;
    let probeMs = 0;
    let encodeMs = 0;
    let outputMs = 0;
    const muxed = await withFfmpegWorkspace(
      logger,
      async (
        workspace,
      ): Promise<
        ResponseType<{
          bytes: Buffer;
          durationSeconds: number;
          width: number;
          height: number;
        }>
      > => {
        const probeStartedAt = performance.now();
        workspaceWaitMs = Math.round(probeStartedAt - workspaceRequestedAt);
        const imageFile = await workspace.writeInput(
          "image.media",
          image.bytes,
        );
        const audioFile = await workspace.writeInput(
          "audio.media",
          audio.bytes,
        );

        const imageProbe = await probeMedia(imageFile, logger);
        if (!imageProbe.probe) {
          if (
            !imageProbe.failure.ok &&
            imageProbe.failure.reason === "missing-binary"
          ) {
            return encodeFailure(imageProbe.failure, t, logger, "probe");
          }
          return fail({
            message: t("post.errors.notImage"),
            errorType: ErrorResponseTypes.INVALID_FORMAT_ERROR,
          });
        }
        const picture = imageProbe.probe.video;
        // A still image probes as one video stream without sound; a real
        // video would loop its first frame only, which is never wanted here.
        if (
          !picture ||
          imageProbe.probe.audio ||
          imageProbe.probe.durationSeconds > 1
        ) {
          return fail({
            message: t("post.errors.notImage"),
            errorType: ErrorResponseTypes.INVALID_FORMAT_ERROR,
          });
        }

        const audioProbe = await probeMedia(audioFile, logger);
        if (!audioProbe.probe?.audio) {
          return fail({
            message: t("post.errors.notAudio"),
            errorType: ErrorResponseTypes.INVALID_FORMAT_ERROR,
          });
        }
        const durationSeconds = audioProbe.probe.durationSeconds;
        if (!(durationSeconds > 0)) {
          return fail({
            message: t("post.errors.notAudio"),
            errorType: ErrorResponseTypes.INVALID_FORMAT_ERROR,
          });
        }
        if (durationSeconds > IMAGE_AUDIO_VIDEO_MAX_SECONDS) {
          return fail({
            message: t("post.errors.tooLong", {
              minutes: Math.ceil(durationSeconds / 60),
              limit: IMAGE_AUDIO_VIDEO_MAX_SECONDS / 60,
            }),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        const frame = stillFrameSize(picture.width, picture.height);
        const encodeStartedAt = performance.now();
        probeMs = Math.round(encodeStartedAt - probeStartedAt);
        const stillFile = workspace.file("still.mp4");
        const still = await workspace.ffmpeg(buildStillVideoArgs({
          image: imageFile,
          output: stillFile,
          width: frame.width,
          height: frame.height,
        }));
        if (!still.ok) {
          return encodeFailure(still, t, logger, "mux");
        }
        const run = await workspace.ffmpeg(
          buildImageAudioArgs({
            video: stillFile,
            audio: audioFile,
            output: workspace.file("video.mp4"),
            durationSeconds,
          }),
        );
        encodeMs = Math.round(performance.now() - encodeStartedAt);
        if (!run.ok) {
          return encodeFailure(run, t, logger, "mux");
        }
        const outputStartedAt = performance.now();
        const outputProbe = await probeMedia(
          workspace.file("video.mp4"),
          logger,
        );
        const bytes = await workspace.readOutput("video.mp4");
        outputMs = Math.round(performance.now() - outputStartedAt);
        return success({
          bytes,
          durationSeconds:
            outputProbe.probe?.durationSeconds ?? durationSeconds,
          width: frame.width,
          height: frame.height,
        });
      },
    );
    if (!muxed.success) {
      return muxed;
    }

    const storeStartedAt = performance.now();
    const videoUrl = await storeOwnToolMedia({
      bytes: muxed.data.bytes,
      filename: `image-audio-video-${Date.now()}.mp4`,
      mimeType: "video/mp4",
      user,
      toolExecutionContext,
      logger,
      logTag: LOG_TAG,
    });
    recordMediaToolTiming(toolExecutionContext.callerToolCallId, {
      tool: "image_audio_to_video",
      loadMs,
      workspaceWaitMs,
      probeMs,
      encodeMs,
      outputMs,
      storeMs: Math.round(performance.now() - storeStartedAt),
      width: muxed.data.width,
      height: muxed.data.height,
      durationSeconds: muxed.data.durationSeconds,
    });
    if (!videoUrl) {
      return fail({
        message: t("post.errors.storeFailed"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }

    const durationSeconds = Math.round(muxed.data.durationSeconds * 10) / 10;
    logger.info(`${LOG_TAG} Video made`, {
      durationSeconds,
      width: muxed.data.width,
      height: muxed.data.height,
      bytes: muxed.data.bytes.byteLength,
    });
    return success({
      videoUrl,
      durationSeconds,
      width: muxed.data.width,
      height: muxed.data.height,
    });
  }
}
