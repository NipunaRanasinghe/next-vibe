/**
 * crop_image through the real repository, storage and sharp: a crop box, an
 * aspect ratio by centre crop, padding or stretching, an exact target size
 * and EXIF orientation all land at the reported size; only the caller's own
 * files open, nothing is billed.
 */

import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { makeHeadlessContext } from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { ErrorResponseTypes } from "next-vibe/core/route/response.schema";
import { httpFailureSource } from "next-vibe/logger/security-event";
import { createEndpointLogger } from "next-vibe/logger/server";
import sharp from "sharp";

import {
  createE2ECreditUser,
  type E2ECreditUser,
} from "../ai-stream/testing/e2e-credit-user";
import { getStorageAdapter } from "../chat/storage/index";
import { parseStorageFileRef } from "../chat/storage/storage-url";
import { ChatFileRepository } from "../chat/threads/files/[threadId]/[filename]/repository";
import definition from "./definition";
import { scopedTranslation } from "./i18n";
import { planImageCrop } from "./plan";
import { ImageCropRepository } from "./repository";

const logger = createEndpointLogger(false, defaultLocale);
const { t } = scopedTranslation.scopedT(defaultLocale);

/** 400x200: left half red, right half blue. */
function halves(): Promise<Buffer> {
  return sharp({
    create: {
      width: 400,
      height: 200,
      channels: 3,
      background: { r: 255, g: 0, b: 0 },
    },
  })
    .composite([
      {
        input: {
          create: {
            width: 200,
            height: 200,
            channels: 3,
            background: { r: 0, g: 0, b: 255 },
          },
        },
        left: 200,
        top: 0,
      },
    ])
    .png()
    .toBuffer();
}

async function pixel(
  bytes: Buffer,
  x: number,
  y: number,
): Promise<[number, number, number, number]> {
  const { data, info } = await sharp(bytes)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const offset = (y * info.width + x) * 4;
  return [
    data[offset] ?? -1,
    data[offset + 1] ?? -1,
    data[offset + 2] ?? -1,
    data[offset + 3] ?? -1,
  ];
}

describe("planImageCrop", () => {
  const source = { width: 1360, height: 2420 };

  it("centre-crops to a ratio without scaling", () => {
    const plan = planImageCrop(
      { width: 1600, height: 900 },
      { ratio: 1, fit: "crop" },
    );
    expect(plan).toMatchObject({
      ok: true,
      extract: null,
      width: 900,
      height: 900,
      resize: { width: 900, height: 900, fit: "cover" },
    });
  });

  it("pads to a ratio by growing the short side", () => {
    const plan = planImageCrop(
      { width: 1600, height: 900 },
      { ratio: 1, fit: "pad" },
    );
    expect(plan).toMatchObject({ ok: true, width: 1600, height: 1600 });
  });

  it("reaches an exact 9:16 size from a near-9:16 source", () => {
    const plan = planImageCrop(source, {
      ratio: 9 / 16,
      fit: "crop",
      targetWidth: 1080,
      targetHeight: 1920,
    });
    expect(plan).toMatchObject({
      ok: true,
      width: 1080,
      height: 1920,
      resize: { width: 1080, height: 1920, fit: "cover" },
    });
  });

  it("follows the shape when only one target side is given", () => {
    const plan = planImageCrop(source, {
      ratio: null,
      fit: "crop",
      targetWidth: 680,
    });
    expect(plan).toMatchObject({ ok: true, width: 680, height: 1210 });
  });

  it("refuses incomplete, outside and conflicting requests", () => {
    expect(planImageCrop(source, { ratio: null, fit: "crop", x: 10 })).toEqual({
      ok: false,
      reason: "boxIncomplete",
    });
    expect(
      planImageCrop(source, {
        ratio: null,
        fit: "crop",
        x: 1000,
        cropWidth: 500,
        cropHeight: 500,
      }),
    ).toEqual({ ok: false, reason: "boxOutside" });
    expect(
      planImageCrop(source, {
        ratio: 1,
        fit: "crop",
        targetWidth: 1080,
        targetHeight: 1920,
      }),
    ).toEqual({ ok: false, reason: "ratioConflict" });
  });
});

describe("crop_image (repository + storage + sharp)", () => {
  let owner: E2ECreditUser | undefined;
  let stranger: E2ECreditUser | undefined;
  const threadId = crypto.randomUUID();
  const urls = { halves: "", rotated: "" };
  const stored: Array<{ fileId: string; threadId: string }> = [];

  async function upload(
    bytes: Buffer,
    filename: string,
    mimeType: string,
    userId: string,
  ): Promise<string> {
    const result = await getStorageAdapter().uploadFile(bytes, {
      filename,
      mimeType,
      threadId,
      userId,
    });
    stored.push({ fileId: result.fileId, threadId });
    return result.url;
  }

  beforeAll(async () => {
    owner = await createE2ECreditUser("image-crop-owner", 0);
    stranger = await createE2ECreditUser("image-crop-stranger", 0);
    urls.halves = await upload(
      await halves(),
      "halves.png",
      "image/png",
      owner.user.id,
    );
    // Stored 300x200 landscape, EXIF says "rotate 90": viewers show 200x300.
    urls.rotated = await upload(
      await sharp({
        create: {
          width: 300,
          height: 200,
          channels: 3,
          background: { r: 0, g: 128, b: 0 },
        },
      })
        .jpeg()
        .withMetadata({ orientation: 6 })
        .toBuffer(),
      "rotated.jpg",
      "image/jpeg",
      owner.user.id,
    );
  }, 60_000);

  afterAll(async () => {
    for (const file of stored) {
      await getStorageAdapter().deleteFile(file.fileId, file.threadId);
    }
    await owner?.remove();
    await stranger?.remove();
  });

  function run(
    input: Record<string, string | number>,
    user: E2ECreditUser["user"],
  ): ReturnType<typeof ImageCropRepository.crop> {
    return ImageCropRepository.crop(
      definition.POST.requestSchema.parse(input),
      user,
      defaultLocale,
      logger,
      t,
      makeHeadlessContext(undefined, undefined, "UTC"),
    );
  }

  async function readResult(
    imageUrl: string,
    user: E2ECreditUser["user"],
  ): Promise<Buffer> {
    expect(imageUrl.startsWith("data:")).toBe(false);
    const ref = parseStorageFileRef(imageUrl);
    expect(ref).not.toBeNull();
    if (!ref) {
      return Buffer.alloc(0);
    }
    stored.push({
      fileId: ref.filename.replace(/\.[a-z]+$/, ""),
      threadId: ref.threadId,
    });
    const file = await ChatFileRepository.getFile(
      ref,
      user,
      logger,
      defaultLocale,
    );
    return file.buffer;
  }

  it("cuts out a box in source pixels", async () => {
    if (!owner) {
      expect.unreachable("owner not created");
    }
    const result = await run(
      {
        inputMediaUrl: urls.halves,
        x: 220,
        y: 20,
        cropWidth: 100,
        cropHeight: 50,
      },
      owner.user,
    );
    expect(result.success, JSON.stringify(result).slice(0, 400)).toBe(true);
    if (!result.success) {
      return;
    }
    expect(result.data).toMatchObject({
      width: 100,
      height: 50,
      sourceWidth: 400,
      sourceHeight: 200,
    });
    const bytes = await readResult(result.data.imageUrl, owner.user);
    const meta = await sharp(bytes).metadata();
    expect({ width: meta.width, height: meta.height }).toEqual({
      width: 100,
      height: 50,
    });
    // The box lies in the blue half.
    expect(await pixel(bytes, 50, 25)).toEqual([0, 0, 255, 255]);
  }, 60_000);

  it("centre-crops to 9:16 at an exact size, as WebP", async () => {
    if (!owner) {
      expect.unreachable("owner not created");
    }
    const result = await run(
      {
        inputMediaUrl: urls.halves,
        aspectRatio: "9:16",
        targetWidth: 90,
        targetHeight: 160,
        format: "webp",
      },
      owner.user,
    );
    expect(result.success, JSON.stringify(result).slice(0, 400)).toBe(true);
    if (!result.success) {
      return;
    }
    expect(result.data).toMatchObject({ width: 90, height: 160 });
    const bytes = await readResult(result.data.imageUrl, owner.user);
    const meta = await sharp(bytes).metadata();
    expect(meta.format).toBe("webp");
    expect({ width: meta.width, height: meta.height }).toEqual({
      width: 90,
      height: 160,
    });
  }, 60_000);

  it("pads to 1:1 with the background colour", async () => {
    if (!owner) {
      expect.unreachable("owner not created");
    }
    const result = await run(
      {
        inputMediaUrl: urls.halves,
        aspectRatio: "1:1",
        fit: "pad",
        background: "#ffffff",
        format: "png",
      },
      owner.user,
    );
    expect(result.success, JSON.stringify(result).slice(0, 400)).toBe(true);
    if (!result.success) {
      return;
    }
    expect(result.data).toMatchObject({ width: 400, height: 400 });
    const bytes = await readResult(result.data.imageUrl, owner.user);
    expect(await pixel(bytes, 200, 10)).toEqual([255, 255, 255, 255]);
    expect(await pixel(bytes, 50, 200)).toEqual([255, 0, 0, 255]);
  }, 60_000);

  it("stretches to a ratio keeping the width", async () => {
    if (!owner) {
      expect.unreachable("owner not created");
    }
    const result = await run(
      { inputMediaUrl: urls.halves, aspectRatio: "1:1", fit: "stretch" },
      owner.user,
    );
    expect(result.success, JSON.stringify(result).slice(0, 400)).toBe(true);
    if (!result.success) {
      return;
    }
    expect(result.data).toMatchObject({ width: 400, height: 400 });
  }, 60_000);

  it("measures and crops the upright image (EXIF orientation)", async () => {
    if (!owner) {
      expect.unreachable("owner not created");
    }
    const result = await run(
      { inputMediaUrl: urls.rotated, cropWidth: 200, cropHeight: 250 },
      owner.user,
    );
    expect(result.success, JSON.stringify(result).slice(0, 400)).toBe(true);
    if (!result.success) {
      return;
    }
    expect(result.data).toMatchObject({
      width: 200,
      height: 250,
      sourceWidth: 200,
      sourceHeight: 300,
    });
  }, 60_000);

  it("names the image size when the box reaches past the edge", async () => {
    if (!owner) {
      expect.unreachable("owner not created");
    }
    const result = await run(
      { inputMediaUrl: urls.halves, x: 300, cropWidth: 200, cropHeight: 100 },
      owner.user,
    );
    expect(result).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.VALIDATION_ERROR,
    });
    if (!result.success) {
      expect(result.message).toContain("400 x 200");
    }
  }, 60_000);

  it("refuses another user's image", async () => {
    if (!stranger) {
      expect.unreachable("stranger not created");
    }
    const result = await run(
      { inputMediaUrl: urls.halves, aspectRatio: "1:1" },
      stranger.user,
    );
    expect(result).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.NOT_FOUND,
    });
    expect(result.success ? null : httpFailureSource(result)).toMatchObject({
      denialCode: "image-crop-source-unavailable",
      evidence: { referenceFailure: expect.any(String) },
    });
  }, 60_000);
});
