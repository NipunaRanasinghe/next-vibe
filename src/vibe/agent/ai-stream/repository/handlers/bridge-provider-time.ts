/**
 * Model request time inside one tracked attachment bridge call, for the AI
 * turn's slow-phase classification (turn-timing.ts). Bridge calls run in
 * parallel, so each tracked call carries its own meter in async context;
 * runBridgeChain adds the duration of every model attempt it made.
 */
import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

import type { MediaProviderAttempt } from "../../../shared/media-tool-timing";
import type { BridgeAttemptRecord } from "./bridge-call";

type BridgeProviderReceipt = MediaProviderAttempt &
  Pick<BridgeAttemptRecord, "attempt" | "stage">;

export interface BridgeProviderTimeMeter {
  /** Sum of the measured model attempt durations. */
  ms: number;
  /** Measured model attempts; 0 means no model call was made. */
  attempts: number;
  /** Request time by the provider actually attempted, including fallbacks. */
  byProvider: Map<string, number>;
  providerReceipts: BridgeProviderReceipt[];
}

const meters = new AsyncLocalStorage<BridgeProviderTimeMeter>();

export function measureBridgeProviderTime<T>(
  meter: BridgeProviderTimeMeter,
  call: () => Promise<T>,
): Promise<T> {
  return meters.run(meter, call);
}

export function addBridgeProviderTime(
  attempts: readonly BridgeAttemptRecord[],
): void {
  const meter = meters.getStore();
  if (!meter) {
    return;
  }
  for (const {
    apiProvider,
    modelId,
    durationMs,
    upstreamRequestId,
    upstreamProvider,
    attempt,
    stage,
  } of attempts) {
    meter.ms += durationMs;
    meter.attempts += 1;
    meter.byProvider.set(
      apiProvider,
      (meter.byProvider.get(apiProvider) ?? 0) + durationMs,
    );
    if (
      upstreamRequestId &&
      /^[a-z0-9._:-]{1,160}$/i.test(upstreamRequestId) &&
      meter.providerReceipts.length < 8
    ) {
      meter.providerReceipts.push({
        provider: apiProvider,
        model: modelId,
        elapsedMs: durationMs,
        requestId: upstreamRequestId,
        ...(upstreamProvider && { upstreamProvider }),
        attempt,
        stage,
      });
    }
  }
}
