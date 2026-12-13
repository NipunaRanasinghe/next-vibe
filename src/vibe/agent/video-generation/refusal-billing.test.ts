import { afterAll, beforeAll, expect, it, mock, spyOn } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { rootlessToolExecutionContext } from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { db } from "next-vibe/database";
import { createEndpointLogger } from "next-vibe/logger/server";
import { Platform } from "next-vibe/platforms/platforms";

import { creditTransactions } from "@/credits/db";

import { providerGenerationAttempts } from "../ai-stream/provider-costs/db";
import {
  createE2ECreditUser,
  type E2ECreditUser,
} from "../ai-stream/testing/e2e-credit-user";
import * as fixtureFetch from "../ai-stream/testing/fetch-cache";
import { agentEnv } from "../env";
import { MEDIA_PROVIDER_REFUSAL_REASON } from "../models/media-refusal";
import definition from "./definition";
import { scopedTranslation } from "./i18n";
import { VideoGenModelId } from "./models";
import { VideoGenerationRepository } from "./repository";

const logger = createEndpointLogger(false, defaultLocale);
const originalKey = agentEnv.OPENROUTER_API_KEY;
const jobIds: string[] = [];
let buyer: E2ECreditUser | undefined;

beforeAll(async () => {
  buyer = await createE2ECreditUser("video-refusal", 300);
  agentEnv.OPENROUTER_API_KEY = "fixture-only";
}, 60_000);

afterAll(async () => {
  agentEnv.OPENROUTER_API_KEY = originalKey;
  await buyer?.remove();
  await db
    .delete(providerGenerationAttempts)
    .where(inArray(providerGenerationAttempts.generationId, jobIds));
}, 60_000);

it.each([0, 0.31])(
  "settles only the confirmed provider charge of $%s",
  async (cost) => {
    if (!buyer) {
      expect.unreachable("buyer not created");
    }
    const { user } = buyer;
    const providerJobId = `gen-vid-${crypto.randomUUID()}`;
    jobIds.push(providerJobId);
    const dispatch = mock(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/v1/videos") {
        return Response.json(
          {
            id: providerJobId,
            generation_id: providerJobId,
            status: "pending",
          },
          { status: 202, headers: { "x-vibe-fixture-replay": "true" } },
        );
      }
      if (url.pathname === "/api/v1/generation") {
        expect(url.searchParams.get("id")).toBe(providerJobId);
        return Response.json({ data: { total_cost: cost } });
      }
      expect(url.pathname).toBe(`/api/v1/videos/${providerJobId}`);
      return Response.json({
        generation_id: providerJobId,
        status: "failed",
        error: { message: "Generated video rejected by content moderation." },
      });
    });
    const fixture = spyOn(fixtureFetch, "createFixtureFetch").mockReturnValue(
      Object.assign(dispatch, { preconnect: fetch.preconnect }),
    );
    try {
      const request = definition.POST.requestSchema.parse({
        model: VideoGenModelId.GROK_IMAGINE_VIDEO_1_5_LITE,
        prompt: "Animate the lighthouse",
        duration: 10,
        resolution: "720p",
      });
      const generate = () =>
        VideoGenerationRepository.generateVideo(
          request,
          user,
          defaultLocale,
          logger,
          scopedTranslation.scopedT(defaultLocale).t,
          rootlessToolExecutionContext(),
          Platform.CLI,
        );
      const result = await generate();
      expect(result.success).toBe(false);
      if (cost > 0) {
        expect(!result.success && result.message).toContain(
          "39.46 credits charged",
        );
        await generate();
      }
      expect(dispatch).toHaveBeenCalledTimes(cost > 0 ? 6 : 3);
      const rows = await db
        .select({
          amount: creditTransactions.amount,
          metadata: creditTransactions.metadata,
        })
        .from(creditTransactions)
        .where(eq(creditTransactions.providerJobId, providerJobId));
      if (cost === 0) {
        expect(rows).toEqual([]);
      } else {
        expect(rows.reduce((sum, row) => sum - row.amount, 0)).toBeCloseTo(
          39.46,
          6,
        );
        expect(rows).not.toHaveLength(0);
        for (const { metadata } of rows) {
          expect(metadata).toMatchObject({
            reason: MEDIA_PROVIDER_REFUSAL_REASON,
            apiProvider: "openrouter",
          });
        }
        const upstreamCost = rows.reduce(
          (sum, { metadata }) =>
            sum +
            ("upstreamCostUsd" in metadata
              ? (metadata.upstreamCostUsd ?? 0)
              : 0),
          0,
        );
        expect(upstreamCost).toBeCloseTo(cost, 6);
      }
    } finally {
      fixture.mockRestore();
    }
  },
  60_000,
);
