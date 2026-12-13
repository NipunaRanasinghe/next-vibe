/**
 * Image upscale end to end through the real repository: source image checks,
 * Venice /image/upscale, storage upload and the billing ledger, replayed from
 * src/generated/ai-fixtures/http-cache/vibe-agent-image-upscale/.
 *
 * The folder is a real paid recording (one 2x upscale of a 256x256 test
 * image, 2026-12-06, $0.02). With no recording present the test runs live
 * once and records (needs VENICE_AI_API_KEY); with one present it is replay
 * only.
 */

import { existsSync, readdirSync } from "node:fs";
import { deflateSync } from "node:zlib";

import { afterAll, beforeAll, describe, expect, it, spyOn } from "bun:test";
import { and, eq, gte, inArray, or } from "drizzle-orm";
import { makeHeadlessContext } from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { ErrorResponseTypes } from "next-vibe/core/route/response.schema";
import * as ssrfGuard from "next-vibe/core/utils/ssrf-guard";
import { db } from "next-vibe/database";
import { userLeadLinks } from "next-vibe/identity/lead/db";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { httpFailureSource } from "next-vibe/logger/security-event";
import { createEndpointLogger } from "next-vibe/logger/server";
import sharp from "sharp";

import {
  type CreditTransaction,
  creditTransactions,
  creditWallets,
} from "@/credits/db";
import {
  CREDIT_VALUE_USD,
  STANDARD_MARKUP_PERCENTAGE,
} from "@/products/constants";

import {
  createE2ECreditUser,
  type E2ECreditUser,
} from "../ai-stream/testing/e2e-credit-user";
import { cacheDir } from "../ai-stream/testing/fetch-cache";
import { seedFixtureThread } from "../ai-stream/testing/fixture-seed";
import { fixtures } from "../ai-stream/testing/fixtures.db";
import { getStorageAdapter } from "../chat/storage/index";
import { parseStorageFileRef } from "../chat/storage/storage-url";
import { agentEnv } from "../env";
import * as envAvailability from "../env-availability";
import definition from "./definition";
import { scopedTranslation } from "./i18n";
import {
  IMAGE_UPSCALER,
  pickUpscaleFactor,
  UPSCALE_FACTORS,
  upscaleCredits,
  upscaledSize,
  upscaleTargetSize,
} from "./models";
import { ImageUpscaleRepository } from "./repository";

const PREFIX = "vibe-agent-image-upscale";
const logger = createEndpointLogger(false, defaultLocale);
const { t } = scopedTranslation.scopedT(defaultLocale);

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return c >>> 0;
});

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** A deterministic RGB gradient PNG (same bytes every run, so replay matches). */
function gradientPng(size: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  const rows: Buffer[] = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 3);
    for (let x = 0; x < size; x++) {
      row[1 + x * 3] = x % 256;
      row[2 + x * 3] = y % 256;
      row[3 + x * 3] = 128;
    }
    rows.push(row);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function dataUri(png: Buffer): string {
  return `data:image/png;base64,${png.toString("base64")}`;
}

async function usageSince(
  userId: string,
  since: Date,
): Promise<Array<Pick<CreditTransaction, "amount" | "metadata" | "modelId">>> {
  const leadIds = (
    await db
      .select({ leadId: userLeadLinks.leadId })
      .from(userLeadLinks)
      .where(eq(userLeadLinks.userId, userId))
  ).map((row) => row.leadId);
  const rows = await db
    .select({
      amount: creditTransactions.amount,
      metadata: creditTransactions.metadata,
      modelId: creditTransactions.modelId,
    })
    .from(creditTransactions)
    .innerJoin(creditWallets, eq(creditTransactions.walletId, creditWallets.id))
    .where(
      and(
        leadIds.length > 0
          ? or(
              eq(creditWallets.userId, userId),
              inArray(creditWallets.leadId, leadIds),
            )
          : eq(creditWallets.userId, userId),
        gte(creditTransactions.createdAt, since),
      ),
    );
  return rows.filter((row) => row.amount < 0);
}

describe("upscale pricing and size", () => {
  it("bills both factors at the standard markup over the list price", () => {
    for (const factor of UPSCALE_FACTORS) {
      const providerUsd =
        IMAGE_UPSCALER.creditCostByFactor[factor] * CREDIT_VALUE_USD;
      expect(upscaleCredits(factor) * CREDIT_VALUE_USD).toBeGreaterThanOrEqual(
        providerUsd * (1 + STANDARD_MARKUP_PERCENTAGE),
      );
    }
    expect(upscaleCredits(4)).toBeGreaterThan(upscaleCredits(2));
  });

  it("caps 4x output at the provider's pixel limit", () => {
    expect(upscaledSize(512, 512, 2)).toEqual({ width: 1024, height: 1024 });
    const big = upscaledSize(2048, 2048, 4);
    expect(big.width * big.height).toBeLessThanOrEqual(
      IMAGE_UPSCALER.maxOutputPixels,
    );
  });
});

describe("upscale to an exact size", () => {
  it("derives the missing side from the source shape", () => {
    expect(upscaleTargetSize({ width: 760, height: 1360 }, {})).toBeNull();
    expect(
      upscaleTargetSize({ width: 760, height: 1360 }, { width: 1080 }),
    ).toEqual({ width: 1080, height: 1933 });
    expect(
      upscaleTargetSize(
        { width: 760, height: 1360 },
        { width: 1080, height: 1920 },
      ),
    ).toEqual({ width: 1080, height: 1920 });
  });

  it("picks the smallest factor that covers the target", () => {
    const edit = { width: 760, height: 1360 };
    expect(pickUpscaleFactor(edit, { width: 1080, height: 1920 })).toBe(2);
    expect(pickUpscaleFactor(edit, { width: 2160, height: 3840 })).toBe(4);
    // Past the 4x pixel cap: 4x, the rest is plain resizing.
    expect(pickUpscaleFactor(edit, { width: 8000, height: 8000 })).toBe(4);
    // Not larger than the source: no AI step at all.
    expect(pickUpscaleFactor(edit, { width: 720, height: 1280 })).toBeNull();
  });

  it("resizes to a smaller target for free, without the provider", async () => {
    const owner = await createE2ECreditUser("image-upscale-resize", 0);
    try {
      const since = new Date();
      const result = await ImageUpscaleRepository.upscale(
        definition.POST.requestSchema.parse({
          inputMediaUrl: dataUri(gradientPng(256)),
          targetWidth: 200,
          targetHeight: 100,
          format: "webp",
        }),
        owner.user,
        defaultLocale,
        logger,
        t,
        makeHeadlessContext(undefined, undefined, "UTC"),
      );
      expect(result.success, JSON.stringify(result).slice(0, 500)).toBe(true);
      if (!result.success) {
        return;
      }
      expect(result.data).toMatchObject({
        width: 200,
        height: 100,
        creditCost: 0,
        appliedScale: 1,
      });
      expect(result.data.imageUrl.startsWith("data:")).toBe(false);
      expect(result.data.imageUrl).toEndWith(".webp");
      expect(await usageSince(owner.user.id, since)).toHaveLength(0);
    } finally {
      await owner.remove();
    }
  }, 60_000);
});

it("keeps the HTTP status of an unavailable image outside the tool response", async () => {
  const fetchReference = spyOn(ssrfGuard, "fetchPublicUrl").mockResolvedValue(
    new Response(null, { status: 404 }),
  );
  try {
    const result = await ImageUpscaleRepository.upscale(
      definition.POST.requestSchema.parse({ inputMediaUrl: "https://example.com/fixture.jpg" }),
      { isPublic: true, leadId: crypto.randomUUID(), roles: [UserPermissionRole.PUBLIC] },
      defaultLocale,
      logger,
      t,
      makeHeadlessContext(undefined, undefined, "UTC"),
    );
    expect(result).toMatchObject({ success: false, errorType: ErrorResponseTypes.NOT_FOUND });
    expect(result.success ? null : httpFailureSource(result)).toMatchObject({
      denialCode: "image-upscale-source-download-failed",
      evidence: { httpStatus: 404, blocked: false },
    });
    expect(JSON.stringify(result)).not.toContain("httpStatus");
    expect(fetchReference).toHaveBeenCalledTimes(1);
  } finally {
    fetchReference.mockRestore();
  }
});

describe("Venice upscale (recorded)", () => {
  let buyer: E2ECreditUser | undefined;
  const scope = crypto.randomUUID();
  const originalKey = agentEnv.VENICE_AI_API_KEY;
  const originalReplayOnly = process.env["VIBE_FIXTURE_REPLAY_ONLY"];
  const recorded =
    existsSync(cacheDir(PREFIX)) &&
    readdirSync(cacheDir(PREFIX)).some((f) => f.endsWith("-res.json"));

  beforeAll(async () => {
    if (recorded) {
      process.env["VIBE_FIXTURE_REPLAY_ONLY"] = "1";
      agentEnv.VENICE_AI_API_KEY = originalKey ?? "fixture-only";
    }
    spyOn(envAvailability, "getEnvAvailability").mockResolvedValue({
      ...(await envAvailability.getEnvAvailability()),
      veniceAI: true,
    });
    await seedFixtureThread(scope, PREFIX, false);
    buyer = await createE2ECreditUser("image-upscale", 100);
  }, 60_000);

  afterAll(async () => {
    try {
      await db.delete(fixtures).where(inArray(fixtures.threadId, [scope]));
      await buyer?.remove();
    } finally {
      agentEnv.VENICE_AI_API_KEY = originalKey;
      if (originalReplayOnly === undefined) {
        delete process.env["VIBE_FIXTURE_REPLAY_ONLY"];
      } else {
        process.env["VIBE_FIXTURE_REPLAY_ONLY"] = originalReplayOnly;
      }
    }
  }, 60_000);

  it("refuses an image below 256x256 before any provider call", async () => {
    if (!buyer) {
      expect.unreachable("buyer not created");
    }
    const result = await ImageUpscaleRepository.upscale(
      definition.POST.requestSchema.parse({
        inputMediaUrl: dataUri(gradientPng(128)),
      }),
      buyer.user,
      defaultLocale,
      logger,
      t,
      makeHeadlessContext(undefined, undefined, "UTC"),
    );
    expect(result.success).toBe(false);
  });

  it("upscales 256x256 to 512x512, stores it and bills the 2x price", async () => {
    if (!buyer) {
      expect.unreachable("buyer not created");
    }
    const since = new Date();
    const result = await ImageUpscaleRepository.upscale(
      definition.POST.requestSchema.parse({
        inputMediaUrl: dataUri(gradientPng(256)),
        scale: 2,
      }),
      buyer.user,
      defaultLocale,
      logger,
      t,
      {
        ...makeHeadlessContext(undefined, undefined, "UTC"),
        fixtureScopeId: scope,
      },
    );
    expect(result.success, JSON.stringify(result).slice(0, 500)).toBe(true);
    if (!result.success) {
      return;
    }
    expect(result.data.imageUrl).toContain("/files/");
    expect(result.data.imageUrl.startsWith("data:")).toBe(false);
    expect({ width: result.data.width, height: result.data.height }).toEqual({
      width: 512,
      height: 512,
    });
    expect(result.data.creditCost).toBe(upscaleCredits(2));

    const debits = await usageSince(buyer.user.id, since);
    expect(debits.reduce((sum, row) => sum - row.amount, 0)).toBe(
      upscaleCredits(2),
    );
    const catalogUsd = IMAGE_UPSCALER.creditCostByFactor[2] * CREDIT_VALUE_USD;
    for (const row of debits) {
      const share = -row.amount / upscaleCredits(2);
      expect(row.modelId).toBe(IMAGE_UPSCALER.id);
      expect(row.metadata).toMatchObject({
        apiProvider: IMAGE_UPSCALER.apiProvider,
        upstreamCostUsd: expect.closeTo(catalogUsd * share, 9),
        estimatedUpstreamCostUsd: expect.closeTo(catalogUsd * share, 9),
        fallbackCostUsd: 0,
        billingBasis: "token_price",
      });
    }
  }, 300_000);

  it("reaches an exact WebP size with the smallest factor and bills it", async () => {
    if (!buyer) {
      expect.unreachable("buyer not created");
    }
    // Same 2x provider call as above, replayed under its own counter.
    const exactScope = crypto.randomUUID();
    await seedFixtureThread(exactScope, PREFIX, false);
    try {
      const since = new Date();
      const result = await ImageUpscaleRepository.upscale(
        definition.POST.requestSchema.parse({
          inputMediaUrl: dataUri(gradientPng(256)),
          targetWidth: 500,
          targetHeight: 400,
          format: "webp",
        }),
        buyer.user,
        defaultLocale,
        logger,
        t,
        {
          ...makeHeadlessContext(undefined, undefined, "UTC"),
          fixtureScopeId: exactScope,
        },
      );
      expect(result.success, JSON.stringify(result).slice(0, 500)).toBe(true);
      if (!result.success) {
        return;
      }
      expect(result.data).toMatchObject({
        width: 500,
        height: 400,
        appliedScale: 2,
        creditCost: upscaleCredits(2),
      });
      const ref = result.data.imageUrl;
      expect(ref).toEndWith(".webp");
      const parsed = parseStorageFileRef(ref);
      expect(parsed).not.toBeNull();
      if (parsed) {
        const fileId = parsed.filename.replace(/\.webp$/, "");
        const file = await getStorageAdapter().readFileBytes(
          fileId,
          parsed.threadId,
        );
        expect(file).not.toBeNull();
        const meta = await sharp(file?.bytes ?? Buffer.alloc(0)).metadata();
        expect(meta.format).toBe("webp");
        expect({ width: meta.width, height: meta.height }).toEqual({
          width: 500,
          height: 400,
        });
      }
      const debits = await usageSince(buyer.user.id, since);
      expect(debits.reduce((sum, row) => sum - row.amount, 0)).toBe(
        upscaleCredits(2),
      );
    } finally {
      await db.delete(fixtures).where(eq(fixtures.threadId, exactScope));
    }
  }, 300_000);
});
