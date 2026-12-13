/**
 * Which provider request ids a step bills, and which request is in flight.
 *
 * OpenRouter: the provider's generation-attempt tracker is authoritative. A
 * guard resend (garbled output, malformed tool call) keeps the first
 * attempt's response headers, so the `x-generation-id` the SDK reports names
 * the original attempt while the billed usage is the resend's. The tracker
 * resolves the delivered stream independently of the cost receipt.
 */

import "server-only";

import { extractLanguageModelRequestId } from "../../../shared/provider-job-id";
import type { StreamLoopParams } from "./state";

type LoopProvider = StreamLoopParams["provider"];

/**
 * Retire the finished step's attempts and return its delivered id for logs.
 * Pass the ledger's id list only when the step's usage is billable.
 * `aggregate`: the turn-level response after every step was recorded; it
 * only fills in when no step reported an id.
 */
export function recordBilledProviderRequestIds(
  provider: LoopProvider,
  response: Parameters<typeof extractLanguageModelRequestId>[0],
  known: string[] | undefined,
  aggregate = false,
): string | undefined {
  const isTracked = "generationAttempts" in provider;
  const tracked = isTracked
    ? provider.generationAttempts.takeResponseGenerationId(response)
    : undefined;
  if (aggregate && isTracked && known?.length) {
    return known.at(-1);
  }
  const id =
    tracked === undefined
      ? extractLanguageModelRequestId(response)
      : (tracked ?? undefined);
  if (id && known && !known.includes(id)) {
    known.push(id);
  }
  return id ?? (aggregate ? known?.at(-1) : undefined);
}

/**
 * The current OpenRouter generation ID or the cached ID for an untracked call.
 */
export function inFlightGenerationId(
  provider: LoopProvider,
  stepStartedAtMs: number | undefined,
  untrackedId: string | null = null,
): string | null {
  return "generationAttempts" in provider
    ? provider.generationAttempts.latestGenerationIdSince(
        stepStartedAtMs,
        untrackedId,
      )
    : untrackedId;
}
