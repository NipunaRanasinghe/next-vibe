/**
 * Where the time of one fetch-url call went, for the AI turn's
 * "Slow turn phase" warning. The tool result the model sees stays unchanged;
 * the turn timing reads this by the AI SDK tool call id once the step ends.
 */
import type { FetchLaneMemory } from "./repository";

export type FetchUrlSupplierReceipt = {
  mode: "browser" | "request";
  requestId?: string;
  edgeId?: string;
  sessionId?: string;
};

export interface FetchUrlTurnTiming {
  winningLane?: "browser" | "request" | "direct";
  /** Remembered lane decision that shaped the lane order of this fetch. */
  laneMemory: FetchLaneMemory;
  /** Whole fetch measured in our process. */
  fetchMs: number;
  /** Our own work: cache lookup, HTML conversion and content selection. */
  ownMs: number;
  /** Waiting before the scraper lane that determined the final timing started. */
  waitBeforeWinningLaneMs: number;
  /** Processing time the scraping supplier reported for that call. */
  supplierMs?: number;
  /** That call's round trip beyond the supplier's own processing time. */
  supplierTransitMs?: number;
  /** Anti-bot vendor the supplier detected in front of the target. */
  supplierAntibotProvider?: string;
  /** Supplier identifiers for diagnostics only. */
  supplierReceipt?: FetchUrlSupplierReceipt;
  alternateSupplierReceipt?: FetchUrlSupplierReceipt;
  /** The site answered with this refusal status instead of the page. */
  siteRefusalStatus?: number;
  /** Our server's direct fetch of the site after both scraper lanes failed. */
  directLaneMs?: number;
  /** The lane that did not deliver the page, if one ran. */
  otherLane?: {
    mode: "browser" | "request";
    outcome: "failed" | "cancelled";
    proxyErrorCode?: string;
    unsolvedChallenge?: boolean;
  };
}

const MAX_ENTRIES = 256;
const timings = new Map<string, FetchUrlTurnTiming>();

export function recordFetchUrlTurnTiming(
  toolCallId: string,
  timing: FetchUrlTurnTiming,
): void {
  timings.delete(toolCallId);
  timings.set(toolCallId, timing);
  // Fast calls are never read by a slow-turn warning: keep only recent ones.
  if (timings.size > MAX_ENTRIES) {
    const oldest = timings.keys().next().value;
    if (oldest !== undefined) {
      timings.delete(oldest);
    }
  }
}

export function takeFetchUrlTurnTiming(
  toolCallId: string,
): FetchUrlTurnTiming | undefined {
  const timing = timings.get(toolCallId);
  timings.delete(toolCallId);
  return timing;
}
