/**
 * Which provider request ids a step bills, and which request is in flight.
 *
 * OpenRouter: the provider's generation-attempt tracker is authoritative. A
 * guard resend (garbled output, malformed tool call) keeps the first
 * attempt's response headers, so the `x-generation-id` the SDK reports names
 * the aborted attempt while the billed usage is the resend's. The tracker
 * returns candidates that streamed usage. Other providers (and an
 * OpenRouter step that streamed no usage) keep the SDK's response id.
 */

import "server-only";

import { extractLanguageModelRequestId } from "../../../shared/provider-job-id";
import type { StreamLoopParams } from "./state";

type LoopProvider = StreamLoopParams["provider"];

/**
 * Drain the finished step's attempt ids and return its last id for logs.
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
  const tracked =
    "generationAttempts" in provider
      ? provider.generationAttempts.takeBilledGenerationIds()
      : [];
  // The SDK exposes one priced result per step. Earlier attempts may have
  // streamed usage to the tracker before that final result was delivered.
  const id =
    tracked.at(-1) ??
    (aggregate && "generationAttempts" in provider && known?.length
      ? undefined
      : extractLanguageModelRequestId(response));
  if (id && known && !known.includes(id)) {
    known.push(id);
  }
  return id ?? (aggregate ? known?.at(-1) : undefined);
}

/**
 * The generation id of the newest OpenRouter attempt of the current step
 * (known from its response headers, before the first chunk), or null.
 */
export function inFlightGenerationId(
  provider: LoopProvider,
  stepStartedAtMs: number | undefined,
): string | null {
  return "generationAttempts" in provider
    ? provider.generationAttempts.latestGenerationIdSince(stepStartedAtMs)
    : null;
}
