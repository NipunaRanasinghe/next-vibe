/**
 * Video Concat Repository
 * Joins the caller's own video clips into one MP4 with ffmpeg on this server
 * (no provider): stream copy when the clips already match, one re-encode to
 * H.264 + AAC otherwise. Stored like any generated media, charges nothing,
 * same as concat_audio.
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
import {
  VIDEO_CONCAT_MAX_BYTES,
  VIDEO_CONCAT_MAX_CLIPS,
  VIDEO_CONCAT_MAX_SECONDS,
} from "./constants";
import type {
  VideoConcatPostRequestOutput,
  VideoConcatPostResponseOutput,
} from "./definition";
import type { VideoConcatT } from "./i18n";
import {
  buildConcatList,
  buildCopyArgs,
  buildReencodeArgs,
  type ConcatClipProbe,
  planVideoConcat,
} from "./plan";

const BYTES_PER_MB = 1024 * 1024;
const LOG_TAG = "[VideoConcat]";

function encodeFailure(
  run: Extract<FfmpegRunResult, { ok: false }>,
  t: VideoConcatT,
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
    message: t("post.errors.joinFailed"),
    errorType: ErrorResponseTypes.INTERNAL_ERROR,
  });
}

export class VideoConcatRepository {
  static async concat(
    data: VideoConcatPostRequestOutput,
    user: JwtPayloadType,
    locale: CountryLanguage,
    logger: EndpointLogger,
    t: VideoConcatT,
    toolExecutionContext: ToolExecutionContext,
  ): Promise<ResponseType<VideoConcatPostResponseOutput>> {
    const urls = data.videoUrls.slice(0, VIDEO_CONCAT_MAX_CLIPS);
    const clipBytes: Buffer[] = [];
    let totalBytes = 0;
    const loadStartedAt = performance.now();
    for (const [index, url] of urls.entries()) {
      const position = index + 1;
      const loaded = await loadOwnMediaFile({
        url,
        position,
        user,
        locale,
        logger,
        logTag: LOG_TAG,
      });
      if (!loaded) {
        return fail({
          message: t("post.errors.clipUnavailable", { position }),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }
      totalBytes += loaded.bytes.length;
      if (totalBytes > VIDEO_CONCAT_MAX_BYTES) {
        return fail({
          message: t("post.errors.tooLarge", {
            limit: Math.round(VIDEO_CONCAT_MAX_BYTES / BYTES_PER_MB),
          }),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }
      clipBytes.push(loaded.bytes);
    }
    const loadMs = Math.round(performance.now() - loadStartedAt);

    let probeMs = 0;
    let encodeMs = 0;
    let outputMs = 0;
    const joined = await withFfmpegWorkspace(
      logger,
      async (
        workspace,
      ): Promise<
        ResponseType<{
          bytes: Buffer;
          durationSeconds: number;
          reencoded: boolean;
        }>
      > => {
        const clips: ConcatClipProbe[] = [];
        let totalSeconds = 0;
        const probeStartedAt = performance.now();
        for (const [index, bytes] of clipBytes.entries()) {
          const position = index + 1;
          const file = await workspace.writeInput(
            `clip-${String(position)}.media`,
            bytes,
          );
          const probed = await probeMedia(file, logger);
          if (!probed.probe) {
            if (
              !probed.failure.ok &&
              probed.failure.reason === "missing-binary"
            ) {
              return encodeFailure(probed.failure, t, logger, "probe");
            }
            return fail({
              message: t("post.errors.notVideo", { position }),
              errorType: ErrorResponseTypes.INVALID_FORMAT_ERROR,
            });
          }
          if (!probed.probe.video) {
            return fail({
              message: t("post.errors.notVideo", { position }),
              errorType: ErrorResponseTypes.INVALID_FORMAT_ERROR,
            });
          }
          totalSeconds += probed.probe.durationSeconds;
          if (totalSeconds > VIDEO_CONCAT_MAX_SECONDS) {
            return fail({
              message: t("post.errors.tooLong", {
                minutes: Math.ceil(totalSeconds / 60),
                limit: VIDEO_CONCAT_MAX_SECONDS / 60,
              }),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }
          clips.push({ file, probe: probed.probe });
        }
        probeMs = Math.round(performance.now() - probeStartedAt);

        const plan = planVideoConcat(
          clips,
          clips.length === 1 ||
            data.reencode === true ||
            data.crf !== undefined,
        );
        const output = workspace.file("joined.mp4");
        const encodeStartedAt = performance.now();
        let run: FfmpegRunResult;
        if (plan.mode === "copy") {
          const listFile = await workspace.writeInput(
            "clips.txt",
            Buffer.from(buildConcatList(clips.map((clip) => clip.file))),
          );
          run = await workspace.ffmpeg(buildCopyArgs(listFile, output));
        } else {
          logger.info(`${LOG_TAG} Re-encoding the join`, {
            reason: plan.reason,
            width: plan.width,
            height: plan.height,
            fps: plan.fps,
            withAudio: plan.withAudio,
          });
          run = await workspace.ffmpeg(
            buildReencodeArgs(clips, plan, output, data.crf),
          );
        }
        encodeMs = Math.round(performance.now() - encodeStartedAt);
        if (!run.ok) {
          return encodeFailure(run, t, logger, plan.mode);
        }
        const outputStartedAt = performance.now();
        const outputProbe = await probeMedia(output, logger);
        const bytes = await workspace.readOutput("joined.mp4");
        outputMs = Math.round(performance.now() - outputStartedAt);
        return success({
          bytes,
          durationSeconds: outputProbe.probe?.durationSeconds ?? totalSeconds,
          reencoded: plan.mode === "reencode",
        });
      },
    );
    if (!joined.success) {
      return joined;
    }

    const storeStartedAt = performance.now();
    const videoUrl = await storeOwnToolMedia({
      bytes: joined.data.bytes,
      filename: `joined-video-${Date.now()}.mp4`,
      mimeType: "video/mp4",
      user,
      toolExecutionContext,
      logger,
      logTag: LOG_TAG,
    });
    recordMediaToolTiming(toolExecutionContext.callerToolCallId, {
      tool: "concat_video",
      loadMs,
      probeMs,
      encodeMs,
      outputMs,
      storeMs: Math.round(performance.now() - storeStartedAt),
      reencoded: joined.data.reencoded,
      clipCount: clipBytes.length,
    });
    if (!videoUrl) {
      return fail({
        message: t("post.errors.storeFailed"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }

    const durationSeconds = Math.round(joined.data.durationSeconds * 10) / 10;
    logger.info(`${LOG_TAG} Clips joined`, {
      clipCount: clipBytes.length,
      durationSeconds,
      bytes: joined.data.bytes.byteLength,
      reencoded: joined.data.reencoded,
    });
    return success({
      videoUrl,
      durationSeconds,
      clipCount: clipBytes.length,
      reencoded: joined.data.reencoded,
    });
  }
}
