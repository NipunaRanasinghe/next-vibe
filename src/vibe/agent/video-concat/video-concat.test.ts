/**
 * Video concat through the real repository, storage and ffmpeg: matching
 * clips join by stream copy, mixed clips re-encode to the first clip's frame
 * (silent clips get silence), only the caller's own clips open, nothing is
 * billed.
 */

import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { makeHeadlessContext } from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { ErrorResponseTypes } from "next-vibe/core/route/response.schema";
import { createEndpointLogger } from "next-vibe/logger/server";

import {
  createE2ECreditUser,
  type E2ECreditUser,
} from "../ai-stream/testing/e2e-credit-user";
import { getStorageAdapter } from "../chat/storage/index";
import { parseStorageFileRef } from "../chat/storage/storage-url";
import { ChatFileRepository } from "../chat/threads/files/[threadId]/[filename]/repository";
import { probeMedia } from "../shared/ffmpeg";
import definition from "./definition";
import { scopedTranslation } from "./i18n";
import { VideoConcatRepository } from "./repository";

const logger = createEndpointLogger(false, defaultLocale);
const { t } = scopedTranslation.scopedT(defaultLocale);
const work = mkdtempSync(path.join(tmpdir(), "video-concat-test-"));

/** A short test-pattern MP4 made by ffmpeg (H.264, optional AAC tone). */
function makeClip(name: string, size: string, withAudio: boolean): Buffer {
  const file = path.join(work, name);
  const args = [
    "-hide_banner",
    "-y",
    "-f",
    "lavfi",
    "-i",
    `testsrc=size=${size}:rate=24:duration=1`,
    ...(withAudio
      ? ["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=1"]
      : []),
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    ...(withAudio ? ["-c:a", "aac", "-ac", "2", "-shortest"] : []),
    file,
  ];
  const run = spawnSync("ffmpeg", args, { stdio: "ignore" });
  if (run.status !== 0) {
    throw new Error(`ffmpeg could not make ${name}`);
  }
  return readFileSync(file);
}

describe("video concat (repository + storage + ffmpeg)", () => {
  let owner: E2ECreditUser | undefined;
  let stranger: E2ECreditUser | undefined;
  const threadId = crypto.randomUUID();
  const urls = { a: "", b: "", wide: "", silent: "" };
  const stored: Array<{ fileId: string; threadId: string }> = [];

  async function upload(bytes: Buffer, userId: string): Promise<string> {
    const result = await getStorageAdapter().uploadFile(bytes, {
      filename: `concat-test-${String(stored.length)}.mp4`,
      mimeType: "video/mp4",
      threadId,
      userId,
    });
    stored.push({ fileId: result.fileId, threadId });
    return result.url;
  }

  beforeAll(async () => {
    owner = await createE2ECreditUser("video-concat-owner", 0);
    stranger = await createE2ECreditUser("video-concat-stranger", 0);
    urls.a = await upload(makeClip("a.mp4", "320x240", true), owner.user.id);
    urls.b = await upload(makeClip("b.mp4", "320x240", true), owner.user.id);
    urls.wide = await upload(makeClip("wide.mp4", "640x360", true), owner.user.id);
    urls.silent = await upload(makeClip("silent.mp4", "320x240", false), owner.user.id);
  }, 60_000);

  afterAll(async () => {
    for (const file of stored) {
      await getStorageAdapter().deleteFile(file.fileId, file.threadId);
    }
    await owner?.remove();
    await stranger?.remove();
    rmSync(work, { recursive: true, force: true });
  });

  function run(
    videoUrls: string[],
    user: E2ECreditUser["user"],
    options?: { reencode?: boolean; crf?: number },
  ): ReturnType<typeof VideoConcatRepository.concat> {
    return VideoConcatRepository.concat(
      definition.POST.requestSchema.parse({ videoUrls, ...options }),
      user,
      defaultLocale,
      logger,
      t,
      makeHeadlessContext(undefined, undefined, "UTC"),
    );
  }

  async function probeResult(
    videoUrl: string,
    user: E2ECreditUser["user"],
  ): ReturnType<typeof probeMedia> {
    const ref = parseStorageFileRef(videoUrl);
    if (!ref) {
      throw new Error("result is not a storage URL");
    }
    stored.push({ fileId: ref.filename.replace(/\.mp4$/, ""), threadId: ref.threadId });
    const file = await ChatFileRepository.getFile(ref, user, logger, defaultLocale);
    const target = path.join(work, `${ref.filename}`);
    writeFileSync(target, file.buffer);
    return probeMedia(target, logger);
  }

  it("joins matching clips by stream copy", async () => {
    if (!owner) {
      expect.unreachable("owner not created");
    }
    const result = await run([urls.a, urls.b], owner.user);
    expect(result.success, JSON.stringify(result).slice(0, 400)).toBe(true);
    if (!result.success) {
      return;
    }
    expect(result.data.reencoded).toBe(false);
    expect(result.data.clipCount).toBe(2);
    expect(result.data.durationSeconds).toBeGreaterThan(1.8);
    expect(result.data.durationSeconds).toBeLessThan(2.3);
    const probed = await probeResult(result.data.videoUrl, owner.user);
    expect(probed.probe?.video).toMatchObject({ codec: "h264", width: 320, height: 240 });
    expect(probed.probe?.audio?.codec).toBe("aac");
  }, 60_000);

  it("re-encodes mixed clips to the first clip's frame, silence for a silent clip", async () => {
    if (!owner) {
      expect.unreachable("owner not created");
    }
    const result = await run([urls.a, urls.wide, urls.silent], owner.user);
    expect(result.success, JSON.stringify(result).slice(0, 400)).toBe(true);
    if (!result.success) {
      return;
    }
    expect(result.data.reencoded).toBe(true);
    expect(result.data.durationSeconds).toBeGreaterThan(2.7);
    expect(result.data.durationSeconds).toBeLessThan(3.4);
    const probed = await probeResult(result.data.videoUrl, owner.user);
    expect(probed.probe?.video).toMatchObject({ codec: "h264", width: 320, height: 240 });
    expect(probed.probe?.audio).toMatchObject({ codec: "aac", sampleRate: 48000, channels: 2 });
    // Someone else cannot open the joined file.
    if (stranger) {
      const ref = parseStorageFileRef(result.data.videoUrl);
      if (ref) {
        const foreign = await ChatFileRepository.getFile(ref, stranger.user, logger, defaultLocale);
        expect(foreign.buffer.length).toBe(0);
      }
    }
  }, 120_000);

  it("refuses another user's clips and outside links", async () => {
    if (!stranger || !owner) {
      expect.unreachable("users not created");
    }
    const foreign = await run([urls.a, urls.b], stranger.user);
    expect(foreign).toMatchObject({ success: false, errorType: ErrorResponseTypes.NOT_FOUND });
    if (!foreign.success) {
      expect(foreign.message).toBe(t("post.errors.clipUnavailable", { position: 1 }));
    }
    const outside = await run([urls.a, "https://example.com/clip.mp4"], owner.user);
    expect(outside).toMatchObject({ success: false, errorType: ErrorResponseTypes.NOT_FOUND });
    if (!outside.success) {
      expect(outside.message).toBe(t("post.errors.clipUnavailable", { position: 2 }));
    }
  }, 60_000);

  it("re-encodes a single MP4 and compatible clips on request", async () => {
    if (!owner) {
      expect.unreachable("owner not created");
    }
    const single = await run([urls.a], owner.user);
    expect(single).toMatchObject({ success: true, data: { reencoded: true, clipCount: 1 } });
    const forced = await run([urls.a, urls.b], owner.user, { reencode: true, crf: 18 });
    expect(forced).toMatchObject({ success: true, data: { reencoded: true, clipCount: 2 } });
    if (single.success && forced.success) {
      for (const result of [single, forced]) {
        const output = await probeResult(result.data.videoUrl, owner.user);
        expect(output.probe?.video?.codec).toBe("h264");
        expect(output.probe?.audio?.codec).toBe("aac");
      }
    }
  }, 60_000);

  it("takes 1 to 20 clips and validates quality", () => {
    expect(definition.POST.requestSchema.safeParse({ videoUrls: [] }).success).toBe(false);
    expect(definition.POST.requestSchema.safeParse({ videoUrls: [urls.a], crf: 52 }).success).toBe(false);
    expect(
      definition.POST.requestSchema.safeParse({
        videoUrls: Array.from({ length: 21 }, () => urls.a),
      }).success,
    ).toBe(false);
  });
});
