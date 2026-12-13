/**
 * ffmpeg arguments for a still image + audio MP4. Pure: runs nothing.
 *
 * Encode ten seconds of the still image at 1 fps. Stream-copy that segment
 * over the audio so picture encoding is independent of audio duration. Each
 * segment starts at a keyframe to support seeking.
 */

import { IMAGE_AUDIO_VIDEO_MAX_DIMENSION } from "./constants";

const STILL_FPS = 1;
const KEYFRAME_SECONDS = 10;

/** Output frame size for an image: fitted into the cap, even sides. */
export function stillFrameSize(
  width: number,
  height: number,
): { width: number; height: number } {
  const scale = Math.min(
    1,
    IMAGE_AUDIO_VIDEO_MAX_DIMENSION / Math.max(width, height),
  );
  const even = (value: number): number =>
    Math.max(2, Math.floor((value * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}

export function buildStillVideoArgs(params: {
  image: string;
  output: string;
  width: number;
  height: number;
}): string[] {
  const { image, output, width, height } = params;
  const keyframeFrames = String(STILL_FPS * KEYFRAME_SECONDS);
  return [
    "-framerate",
    String(STILL_FPS),
    "-i",
    image,
    "-an",
    "-vf",
    `scale=${String(width)}:${String(height)},setsar=1,format=yuv420p,loop=loop=-1:size=1`,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-tune",
    "stillimage",
    "-g",
    keyframeFrames,
    "-bf",
    "0",
    "-frames:v",
    keyframeFrames,
    "-pix_fmt",
    "yuv420p",
    output,
  ];
}

export function buildImageAudioArgs(params: {
  video: string;
  audio: string;
  output: string;
  durationSeconds: number;
}): string[] {
  const { video, audio, output, durationSeconds } = params;
  const duration = durationSeconds.toFixed(3);
  return [
    "-stream_loop",
    "-1",
    "-i",
    video,
    "-i",
    audio,
    "-map",
    "0:v:0",
    "-map",
    "1:a:0",
    "-c:v",
    "copy",
    "-bsf:v",
    `setts=duration='min(DURATION,max(1,round(${duration}/TB)-PTS))'`,
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-t",
    duration,
    "-shortest",
    "-movflags",
    "+faststart",
    output,
  ];
}
