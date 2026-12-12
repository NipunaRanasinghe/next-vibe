/**
 * ffmpeg arguments for a still image + audio MP4. Pure: runs nothing.
 *
 * Scale and convert the still image once, then loop the resulting frame at
 * 1 fps. A keyframe every 10 s lets players seek. The audio is re-encoded to
 * AAC and the video ends with the audio.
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

export function buildImageAudioArgs(params: {
  image: string;
  audio: string;
  output: string;
  width: number;
  height: number;
  durationSeconds: number;
}): string[] {
  const { image, audio, output, width, height, durationSeconds } = params;
  return [
    "-framerate",
    String(STILL_FPS),
    "-i",
    image,
    "-i",
    audio,
    "-map",
    "0:v:0",
    "-map",
    "1:a:0",
    "-vf",
    `scale=${String(width)}:${String(height)},setsar=1,format=yuv420p,loop=loop=-1:size=1`,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-tune",
    "stillimage",
    "-g",
    String(STILL_FPS * KEYFRAME_SECONDS),
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-t",
    durationSeconds.toFixed(3),
    "-shortest",
    "-movflags",
    "+faststart",
    output,
  ];
}
