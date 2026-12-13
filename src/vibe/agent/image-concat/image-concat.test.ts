/**
 * concat_image through the real repository, storage and sharp: images of
 * different sizes are scaled to one height (or width) and placed in order,
 * the gap shows the background, the file has the reported size, only the
 * caller's own files open, nothing is billed.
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
import {
  DEFAULT_IMAGE_OUTPUT_FORMAT,
  IMAGE_TOOL_MAX_PIXELS,
  IMAGE_TOOL_MAX_SIDE,
} from "../shared/image-format";
import definition from "./definition";
import { scopedTranslation } from "./i18n";
import { gridColumns, planImageConcat } from "./plan";
import { ImageConcatRepository } from "./repository";

const logger = createEndpointLogger(false, defaultLocale);
const { t } = scopedTranslation.scopedT(defaultLocale);

function solid(
  width: number,
  height: number,
  color: { r: number; g: number; b: number },
): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: color } })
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

describe("planImageConcat", () => {
  it("scales side-by-side images to the smallest height", () => {
    const plan = planImageConcat(
      [
        { width: 200, height: 100 },
        { width: 100, height: 200 },
      ],
      { layout: "horizontal", gap: 10 },
    );
    expect(plan).toEqual({
      width: 200 + 10 + 50,
      height: 100,
      columns: 2,
      images: [
        { left: 0, top: 0, width: 200, height: 100 },
        { left: 210, top: 0, width: 50, height: 100 },
      ],
    });
  });

  it("stacks images at the smallest width", () => {
    const plan = planImageConcat(
      [
        { width: 300, height: 150 },
        { width: 100, height: 100 },
      ],
      { layout: "vertical", gap: 0 },
    );
    expect(plan?.width).toBe(100);
    expect(plan?.height).toBe(50 + 100);
    expect(plan?.images[1]).toEqual({
      left: 0,
      top: 50,
      width: 100,
      height: 100,
    });
  });

  it("centres images in equal grid cells, near-square by default", () => {
    expect(gridColumns(4)).toBe(2);
    expect(gridColumns(5)).toBe(3);
    expect(gridColumns(3, 9)).toBe(3);
    const plan = planImageConcat(
      [
        { width: 100, height: 100 },
        { width: 200, height: 100 },
        { width: 50, height: 100 },
      ],
      { layout: "grid", gap: 4, columns: 2 },
    );
    expect(plan?.width).toBe(2 * 200 + 4);
    expect(plan?.height).toBe(2 * 100 + 4);
    expect(plan?.images[0]).toEqual({
      left: 50,
      top: 0,
      width: 100,
      height: 100,
    });
    expect(plan?.images[2]).toEqual({
      left: 75,
      top: 104,
      width: 50,
      height: 100,
    });
  });

  it("scales an oversized canvas down to the limits", () => {
    const plan = planImageConcat(
      Array.from({ length: 12 }, () => ({ width: 4000, height: 6000 })),
      { layout: "horizontal", gap: 0 },
    );
    expect(plan).not.toBeNull();
    if (!plan) {
      return;
    }
    expect(plan.width).toBeLessThanOrEqual(IMAGE_TOOL_MAX_SIDE);
    expect(plan.width * plan.height).toBeLessThanOrEqual(IMAGE_TOOL_MAX_PIXELS);
  });
});

describe("concat_image (repository + storage + sharp)", () => {
  let owner: E2ECreditUser | undefined;
  let stranger: E2ECreditUser | undefined;
  const threadId = crypto.randomUUID();
  const urls = { red: "", blue: "", text: "" };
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
    owner = await createE2ECreditUser("image-concat-owner", 0);
    stranger = await createE2ECreditUser("image-concat-stranger", 0);
    urls.red = await upload(
      await solid(200, 100, { r: 255, g: 0, b: 0 }),
      "red.png",
      "image/png",
      owner.user.id,
    );
    urls.blue = await upload(
      await solid(60, 120, { r: 0, g: 0, b: 255 }),
      "blue.png",
      "image/png",
      owner.user.id,
    );
    urls.text = await upload(
      Buffer.from("not an image"),
      "notes.txt",
      "text/plain",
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
    input: Record<string, string | number | string[]>,
    user: E2ECreditUser["user"],
  ): ReturnType<typeof ImageConcatRepository.concat> {
    return ImageConcatRepository.concat(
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

  it("puts images side by side at one height with a coloured gap", async () => {
    if (!owner) {
      expect.unreachable("owner not created");
    }
    const result = await run(
      {
        imageUrls: [urls.red, urls.blue],
        gap: 10,
        background: "#00ff00",
        format: "png",
      },
      owner.user,
    );
    expect(result.success, JSON.stringify(result).slice(0, 400)).toBe(true);
    if (!result.success) {
      return;
    }
    // red 200x100 stays, blue 60x120 -> 50x100; 200 + 10 + 50.
    expect(result.data).toMatchObject({
      width: 260,
      height: 100,
      imageCount: 2,
    });
    expect(result.data.imageUrl.startsWith("data:")).toBe(false);
    const bytes = await readResult(result.data.imageUrl, owner.user);
    const meta = await sharp(bytes).metadata();
    expect(meta.format).toBe("png");
    expect({ width: meta.width, height: meta.height }).toEqual({
      width: 260,
      height: 100,
    });
    expect(await pixel(bytes, 100, 50)).toEqual([255, 0, 0, 255]);
    expect(await pixel(bytes, 205, 50)).toEqual([0, 255, 0, 255]);
    expect(await pixel(bytes, 235, 50)).toEqual([0, 0, 255, 255]);
    if (stranger) {
      const ref = parseStorageFileRef(result.data.imageUrl);
      if (ref) {
        const foreign = await ChatFileRepository.getFile(
          ref,
          stranger.user,
          logger,
          defaultLocale,
        );
        expect(foreign.buffer.length).toBe(0);
      }
    }
  }, 60_000);

  it("stacks images at one width as WebP by default", async () => {
    if (!owner) {
      expect.unreachable("owner not created");
    }
    const result = await run(
      { imageUrls: [urls.red, urls.blue], layout: "vertical" },
      owner.user,
    );
    expect(result.success, JSON.stringify(result).slice(0, 400)).toBe(true);
    if (!result.success) {
      return;
    }
    // red 200x100 -> 60x30, blue stays 60x120.
    expect(result.data).toMatchObject({ width: 60, height: 150 });
    const bytes = await readResult(result.data.imageUrl, owner.user);
    const meta = await sharp(bytes).metadata();
    expect(meta.format).toBe(DEFAULT_IMAGE_OUTPUT_FORMAT);
    expect({ width: meta.width, height: meta.height }).toEqual({
      width: 60,
      height: 150,
    });
  }, 60_000);

  it("lays out a grid with a transparent background", async () => {
    if (!owner) {
      expect.unreachable("owner not created");
    }
    const result = await run(
      {
        imageUrls: [urls.red, urls.blue, urls.red],
        layout: "grid",
        background: "transparent",
      },
      owner.user,
    );
    expect(result.success, JSON.stringify(result).slice(0, 400)).toBe(true);
    if (!result.success) {
      return;
    }
    // 2 columns; cells 200x100 (widest image at height 100); 2 rows.
    expect(result.data).toMatchObject({ width: 400, height: 200 });
    const bytes = await readResult(result.data.imageUrl, owner.user);
    // Empty fourth cell is transparent.
    expect((await pixel(bytes, 300, 150))[3]).toBe(0);
    // Blue (50 wide) is centred in the second cell: 200 + 75 .. 200 + 125.
    expect(await pixel(bytes, 300, 50)).toEqual([0, 0, 255, 255]);
    expect((await pixel(bytes, 210, 50))[3]).toBe(0);
  }, 60_000);

  it("refuses a file that is not an image, naming its position", async () => {
    if (!owner) {
      expect.unreachable("owner not created");
    }
    const result = await run({ imageUrls: [urls.red, urls.text] }, owner.user);
    expect(result).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.INVALID_FORMAT_ERROR,
    });
    if (!result.success) {
      expect(result.message).toContain("2");
    }
  }, 60_000);

  it("refuses another user's images", async () => {
    if (!stranger) {
      expect.unreachable("stranger not created");
    }
    const result = await run(
      { imageUrls: [urls.red, urls.blue] },
      stranger.user,
    );
    expect(result).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.NOT_FOUND,
    });
    expect(result.success ? null : httpFailureSource(result)).toMatchObject({
      denialCode: "image-concat-source-unavailable",
      evidence: { position: 1, referenceFailure: expect.any(String) },
    });
  }, 60_000);

  it("rejects a single image and a bad background in the schema", () => {
    expect(
      definition.POST.requestSchema.safeParse({ imageUrls: [urls.red] })
        .success,
    ).toBe(false);
    expect(
      definition.POST.requestSchema.safeParse({
        imageUrls: [urls.red, urls.blue],
        background: "red",
      }).success,
    ).toBe(false);
  });
});
