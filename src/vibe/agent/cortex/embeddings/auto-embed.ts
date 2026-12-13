import "server-only";

/**
 * Auto-Embed Hook
 * Fire-and-forget embedding after cortex write/edit operations.
 * Embeds path + content combined for better semantic search.
 * Skips redundant API calls via content hash comparison.
 * Optionally deducts credits for user-triggered operations.
 */
import { and, eq } from "drizzle-orm";
import {
  rootlessToolExecutionContext,
  type ToolExecutionContext,
} from "next-vibe/core/execution-context";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { db } from "next-vibe/database";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";

import { cortexNodes } from "../db";
import type { CortexCreditFeatureValue } from "../enum";
import { CORTEX_CREDIT_FEATURE, CortexCreditFeature } from "../enum";
import {
  computeEmbeddingHash,
  embeddingAttribution,
  embeddingCreditsForCost,
  type EmbeddingResult,
  embeddingUpstreamCost,
  generateEmbeddingWithCost,
  MIN_EMBEDDING_CREDITS,
} from "./service";

/** Options for credit tracking on user-triggered embedding operations */
export interface EmbedOptions {
  /** Deduct credits for this embedding (user-triggered operations only) */
  billCredits?: boolean;
  /** User context for credit deduction */
  user?: JwtPayloadType;
  /** Locale for credit translation strings (only needed when billCredits) */
  locale?: CountryLanguage;
  /** Logger for credit deduction (only needed when billCredits) */
  logger: EndpointLogger;
  /** Feature name for usage history */
  feature?: CortexCreditFeatureValue;
  /** Fixture chain of the triggering execution — binds the embedding call. */
  toolExecutionContext: ToolExecutionContext;
}

/**
 * Per-user serialization queue for billed background embeddings.
 * Prevents a burst of parallel writes (e.g. 10+ files written in one turn)
 * from racing past the balance check and issuing unbillable OpenRouter calls.
 */
const billedEmbeddingQueues = new Map<string, Promise<void>>();

function billedQueueKey(options?: EmbedOptions): string | null {
  if (!options?.billCredits || !options.user) {
    return null;
  }
  return options.user.isPublic
    ? `lead:${options.user.leadId}`
    : `user:${options.user.id}`;
}

export function enqueueBilledEmbedding(
  queueKey: string,
  task: () => Promise<void>,
): Promise<void> {
  const previous = billedEmbeddingQueues.get(queueKey) ?? Promise.resolve();
  const next = previous.then(task, task);
  const tracked = next.finally(() => {
    if (billedEmbeddingQueues.get(queueKey) === tracked) {
      billedEmbeddingQueues.delete(queueKey);
    }
  });
  billedEmbeddingQueues.set(queueKey, tracked);
  return tracked;
}

/** Outcome of {@link reserveEmbeddingCredits}. */
export type EmbeddingCreditReservation =
  | { billed: false }
  | { billed: true; holdId: string | null };

/**
 * Hold the minimum embedding charge before the upstream call. A balance check
 * alone raced the user's own AI turn: the turn's debit drained the wallet
 * between the check and this charge, so the embedding ran unbilled and the
 * refused charge logged "Insufficient credits for tool/endpoint" (prod
 * Xs-ycU-N7JKmFLrf 2026-12-07: turn debit at 19:44:01, embedding charge
 * refused at 19:44:02 with 0 available). Live holds count against every other
 * reservation, and the debit consumes this one in the same commit.
 * `holdId: null`: the wallet cannot cover the charge (or the hold could not be
 * written; it fails closed), so no upstream call is made.
 */
export async function reserveEmbeddingCredits(
  options?: EmbedOptions,
): Promise<EmbeddingCreditReservation> {
  if (!options?.billCredits || !options.user || !options.locale) {
    return { billed: false };
  }
  const { CreditRepository } = await import("@/credits/repository");
  const { scopedTranslation: creditsScopedTranslation } =
    await import("@/credits/i18n");
  const { t: tCredits } = creditsScopedTranslation.scopedT(options.locale);
  const reservation = await CreditRepository.reserveModelRequest(
    {
      user: options.user,
      desired: MIN_EMBEDDING_CREDITS,
      minimum: MIN_EMBEDDING_CREDITS,
    },
    options.logger,
    tCredits,
    options.locale,
  );
  return {
    billed: true,
    holdId: reservation.success ? reservation.data.holdId : null,
  };
}

/**
 * Queue an embedding update for a cortex node.
 * Non-blocking: runs in background via setTimeout.
 * Safe to call on every write/edit - skips if content hash unchanged.
 */
export function queueEmbedding(
  nodeId: string,
  path: string,
  content: string,
  options?: EmbedOptions,
): void {
  const queueKey = billedQueueKey(options);
  // Fire and forget - don't block the response
  setTimeout(() => {
    if (queueKey) {
      void enqueueBilledEmbedding(queueKey, () =>
        embedNode(nodeId, path, content, options),
      );
      return;
    }
    void embedNode(nodeId, path, content, options);
  }, 0);
}

/**
 * Generate + store an embedding for a node and AWAIT completion.
 * Same logic as queueEmbedding, but synchronous — callers that must observe the
 * embedding (e.g. tests asserting relevance, or a backfill that needs to block)
 * use this instead of the fire-and-forget queue. Resolves true if an embedding
 * is present afterward (newly written or already current), false otherwise.
 */
export async function embedNodeNow(
  nodeId: string,
  path: string,
  content: string,
  options?: EmbedOptions,
): Promise<boolean> {
  const queueKey = billedQueueKey(options);
  if (queueKey) {
    await enqueueBilledEmbedding(queueKey, () =>
      embedNode(nodeId, path, content, options),
    );
  } else {
    await embedNode(nodeId, path, content, options);
  }
  const [row] = await db
    .select({ embedding: cortexNodes.embedding })
    .from(cortexNodes)
    .where(eq(cortexNodes.id, nodeId))
    .limit(1);
  return row?.embedding !== null && row?.embedding !== undefined;
}

/**
 * Generate and store embedding for a cortex node.
 * Skips if content hash matches and embedding already exists.
 */
async function embedNode(
  nodeId: string,
  path: string,
  content: string,
  options?: EmbedOptions,
): Promise<void> {
  // A hold the debit did not consume (failed or thrown embedding, refused
  // debit) is released in `finally`; releasing a consumed hold is a no-op.
  let reservation: EmbeddingCreditReservation = { billed: false };
  try {
    // Embed path + content combined - path tokens (e.g. "projects/auth/decision-log")
    // are high-signal for retrieval, especially for sparse or newly-created files.
    // Re-embedding on rename/move is now meaningful since path changes the text.
    const textToEmbed = `${path}\n\n${content}`;
    const newHash = computeEmbeddingHash(path, content);

    // Check if content hash matches - skip redundant API call
    const [existing] = await db
      .select({
        contentHash: cortexNodes.contentHash,
        hasEmbedding: cortexNodes.embedding,
      })
      .from(cortexNodes)
      .where(eq(cortexNodes.id, nodeId))
      .limit(1);

    if (existing?.contentHash === newHash && existing.hasEmbedding !== null) {
      return; // Content unchanged - skip
    }

    // Never pay upstream OpenRouter for a user-billed background embedding when
    // the wallet cannot cover the minimum 0.01-credit charge. The cortex file
    // itself is already persisted and searchable via FTS.
    reservation = await reserveEmbeddingCredits(options);
    if (reservation.billed && reservation.holdId === null) {
      const featureKey = options?.feature ?? CortexCreditFeature.EMBEDDING;
      options?.logger.info(
        "Background embedding skipped - insufficient credits",
        {
          nodeId,
          feature: CORTEX_CREDIT_FEATURE[featureKey],
          minCredits: MIN_EMBEDDING_CREDITS,
        },
      );
      return;
    }

    // Production callers always pass a toolExecutionContext (required in EmbedOptions);
    // the only option-less callers are standalone tests/maintenance with no
    // stream, which route live via an explicit thread-less root.
    const result = await generateEmbeddingWithCost(
      textToEmbed,
      options?.toolExecutionContext ?? rootlessToolExecutionContext(),
      { systemEmbedding: !options?.billCredits },
    );

    if (!result) {
      return; // API key missing or call failed - skip silently
    }
    const { embedding } = result;

    await db
      .update(cortexNodes)
      .set({ embedding, contentHash: newHash })
      // A delete that landed while the embedding call ran wins: never index
      // a tombstone (it would resurface in relevance search).
      .where(and(eq(cortexNodes.id, nodeId), eq(cortexNodes.isDeleted, false)));

    // Deduct credits for user-triggered operations; the debit consumes the
    // hold (a refused debit rolls back, and `finally` frees it).
    if (reservation.billed && reservation.holdId !== null && options) {
      await deductEmbeddingCredits(options, result, [reservation.holdId]);
    }
  } catch (error) {
    // Best-effort - don't crash the server on embedding failures
    // eslint-disable-next-line no-console
    console.error(
      `[cortex-embed] Failed to embed node ${nodeId}:`,
      error instanceof Error ? error.message : String(error),
    );
  } finally {
    if (reservation.billed && reservation.holdId !== null && options) {
      const { CreditRepository } = await import("@/credits/repository");
      await CreditRepository.releaseCreditHolds(
        [reservation.holdId],
        options.logger,
      );
    }
  }
}

/**
 * Deduct credits for an embedding API call: its real upstream cost x markup,
 * rounded up to 0.01 credit (embeddingCreditsForCost).
 * Fire-and-forget - failures are logged but don't block.
 */
export async function deductEmbeddingCredits(
  options: EmbedOptions,
  result: Pick<
    EmbeddingResult,
    "costUsd" | "reportedCostUsd" | "fallbackCostUsd" | "providerJobIds"
  >,
  /** The reservation from {@link reserveEmbeddingCredits}, consumed by the debit. */
  holdIds?: readonly string[],
): Promise<void> {
  try {
    const { CreditRepository } = await import("@/credits/repository");
    const { scopedTranslation: creditsScopedTranslation } =
      await import("@/credits/i18n");
    const { t: tCredits } = creditsScopedTranslation.scopedT(options.locale!);
    const featureKey = options.feature ?? CortexCreditFeature.EMBEDDING;

    // Ledger stores a stable feature id; it is translated when shown.
    await CreditRepository.deductCreditsForFeature(
      options.user!,
      embeddingCreditsForCost(result.costUsd),
      CORTEX_CREDIT_FEATURE[featureKey],
      options.logger,
      tCredits,
      options.locale!,
      embeddingAttribution(result),
      embeddingUpstreamCost(result),
      holdIds,
    );
  } catch (error) {
    // Best-effort credit deduction - don't fail the embedding
    // eslint-disable-next-line no-console
    console.error(
      "[cortex-embed] Credit deduction failed:",
      error instanceof Error ? error.message : String(error),
    );
  }
}
