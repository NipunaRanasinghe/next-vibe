/**
 * Persists OpenRouter generation attempts (provider_generation_attempts).
 * Called from the fetch layer; never blocks or fails the request.
 */

import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db, trackPendingDbWork } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import { ApiProvider } from "../../models/models";
import {
  type GenerationAttemptRecord,
  type GenerationAttemptRecorder,
  OpenRouterGenerationAttempts,
} from "../providers/openrouter/generation-attempts";
import {
  PROVIDER_ATTEMPT_JITTER_MS,
  PROVIDER_ATTEMPT_SETTLE_DELAY_MS,
} from "./constants";
import {
  type NewProviderGenerationAttempt,
  providerGenerationAttempts,
} from "./db";

/** First time the task may look at an attempt: settle delay + jitter. */
export function firstLookupAt(
  from: Date,
  random: () => number = Math.random,
): Date {
  return new Date(
    from.getTime() +
      PROVIDER_ATTEMPT_SETTLE_DELAY_MS +
      Math.floor(random() * PROVIDER_ATTEMPT_JITTER_MS),
  );
}

/** The row an attempt record maps to. */
export function attemptRow(
  record: Readonly<GenerationAttemptRecord>,
  random: () => number = Math.random,
  absorptionReason?: NewProviderGenerationAttempt["absorptionReason"],
): NewProviderGenerationAttempt {
  const costKnown = record.reportedCostUsd !== null;
  return {
    id: record.id,
    apiProvider: ApiProvider.OPENROUTER,
    generationId: record.generationId,
    modelId: record.modelId,
    providerModel: record.providerModel,
    upstreamProvider: record.upstreamProvider,
    threadId: record.threadId,
    messageId: record.messageId,
    attempt: record.attempt,
    httpStatus: record.httpStatus,
    endedBy: record.endedBy,
    finishReason: record.finishReason,
    reportedCostUsd: record.reportedCostUsd,
    providerCostUsd: record.reportedCostUsd,
    costSource: costKnown ? "stream-usage" : null,
    absorptionReason,
    ledgered: absorptionReason ? false : null,
    // Without an id there is nothing to look up or to match in the ledger.
    lookupState: record.generationId ? "pending" : "no-id",
    settledAt: record.generationId || !record.endedAt ? null : record.endedAt,
    nextLookupAt: firstLookupAt(record.endedAt ?? record.startedAt, random),
    startedAt: record.startedAt,
    endedAt: record.endedAt,
  };
}

export function createDbGenerationAttemptRecorder(
  logger: EndpointLogger,
  absorptionReason?: NewProviderGenerationAttempt["absorptionReason"],
): GenerationAttemptRecorder {
  const write = async (
    stage: "started" | "ended",
    record: Readonly<GenerationAttemptRecord>,
  ): Promise<void> => {
    const row = attemptRow(record, Math.random, absorptionReason);
    try {
      await db
        .insert(providerGenerationAttempts)
        .values(row)
        .onConflictDoUpdate({
          target: providerGenerationAttempts.id,
          set: {
            generationId: row.generationId,
            upstreamProvider: row.upstreamProvider,
            endedBy: row.endedBy,
            finishReason: row.finishReason,
            reportedCostUsd: row.reportedCostUsd,
            providerCostUsd: row.providerCostUsd,
            costSource: row.costSource,
            lookupState: row.lookupState,
            settledAt: row.settledAt,
            // A job already known to be uncharged (settleRefusedJobSoon) keeps
            // its early lookup when this write lands after it.
            nextLookupAt: sql`case when ${providerGenerationAttempts.ledgered} = false then ${providerGenerationAttempts.nextLookupAt} else excluded.next_lookup_at end`,
            endedAt: row.endedAt,
          },
        });
    } catch (error) {
      logger.error(
        "[ProviderCosts] Failed to record an OpenRouter generation attempt",
        {
          stage,
          generationId: record.generationId,
          attempt: record.attempt,
          httpStatus: record.httpStatus,
          endedBy: record.endedBy,
          reportedCostUsd: record.reportedCostUsd,
          error: parseError(error).message,
        },
      );
    }
  };
  // The writes run behind the provider call. Tracking them lets a short-lived
  // process (vibe build, vibe seed, a CLI call) finish them before it closes
  // the pool instead of failing with "Cannot use a pool after calling end".
  const tracked = (
    stage: "started" | "ended",
    record: Readonly<GenerationAttemptRecord>,
  ): Promise<void> => {
    const pending = write(stage, record);
    trackPendingDbWork(pending);
    return pending;
  };
  return {
    started: (record) => tracked("started", record),
    ended: (record) => tracked("ended", record),
  };
}

/**
 * A media job the provider refused after submit (content moderation) gets no
 * ledger row: the user is not charged. Mark it unledgered and look its cost
 * up on the next settle run instead of after the 2 h turn-billing delay, so
 * the hourly provider drain check sees what OpenRouter billed for it (prod
 * 2026-12-09 `he2xT44SoB-uVypN`: five refused xAI videos, $1.65, were still
 * waiting for their lookup and raised a CRITICAL key-compromise alert).
 */
export async function settleRefusedJobSoon(
  generationId: string,
  logger: EndpointLogger,
): Promise<void> {
  try {
    await db
      .update(providerGenerationAttempts)
      // Due since it started: sorts ahead of any backlog of later rows.
      .set({
        ledgered: false,
        nextLookupAt: sql`${providerGenerationAttempts.startedAt}`,
      })
      .where(
        and(
          eq(providerGenerationAttempts.generationId, generationId),
          eq(providerGenerationAttempts.lookupState, "pending"),
        ),
      );
  } catch (error) {
    logger.error(
      "[ProviderCosts] Failed to schedule a refused job's cost lookup",
      {
        generationId,
        error: parseError(error).message,
      },
    );
  }
}

/**
 * A request the provider billed that charged no user and reports no cost of
 * its own: stored settled and unledgered at its catalog price, so the hourly
 * drain check counts it as absorbed cost. Venice bills an image edit it
 * refuses for its prompt (HTTP 422) at the full edit price, while the user
 * pays nothing (prod 2026-12-10 19:00 UTC: 11 refused qwen-edit calls, $0.44,
 * were the whole gap of a CRITICAL "ledger under-recorded" Venice alert).
 */
export async function recordAbsorbedProviderCharge(
  charge: {
    apiProvider: ApiProvider;
    modelId: string;
    providerModel: string;
    providerJobId: string | null;
    httpStatus: number;
    costUsd: number;
    startedAt: Date;
  },
  logger: EndpointLogger,
): Promise<void> {
  if (!Number.isFinite(charge.costUsd) || charge.costUsd <= 0) {
    return;
  }
  const now = new Date();
  try {
    await db.insert(providerGenerationAttempts).values({
      id: crypto.randomUUID(),
      apiProvider: charge.apiProvider,
      generationId: charge.providerJobId,
      modelId: charge.modelId,
      providerModel: charge.providerModel,
      httpStatus: charge.httpStatus,
      endedBy: "http-error",
      providerCostUsd: charge.costUsd,
      costSource: "catalog-price",
      lookupState: "settled",
      ledgered: false,
      nextLookupAt: now,
      startedAt: charge.startedAt,
      endedAt: now,
      settledAt: now,
    });
  } catch (error) {
    logger.error(
      "[ProviderCosts] Failed to record an absorbed provider charge",
      {
        apiProvider: charge.apiProvider,
        modelId: charge.modelId,
        providerJobId: charge.providerJobId,
        costUsd: charge.costUsd,
        error: parseError(error).message,
      },
    );
  }
}

/**
 * Fetch for one OpenRouter media or embedding operation (image, video job,
 * music, embedding): every billed call through it is recorded like a chat
 * attempt, with its generation id and reported cost. Pass it only to the
 * provider call; downloads and other hosts pass through untouched.
 */
export function trackOpenRouterFetch(
  fetchImpl: typeof globalThis.fetch,
  options: {
    logger: EndpointLogger;
    /** Our model id (image/video/music/embedding model). */
    modelId: string;
    threadId?: string;
    messageId?: string;
    absorptionReason?: NewProviderGenerationAttempt["absorptionReason"];
  },
): typeof globalThis.fetch {
  return new OpenRouterGenerationAttempts({
    recorder: createDbGenerationAttemptRecorder(
      options.logger,
      options.absorptionReason,
    ),
    modelId: options.modelId,
    context: () => ({
      threadId: options.threadId,
      messageId: options.messageId,
    }),
  }).scope(fetchImpl);
}
