/**
 * Failure reports of query reads the network lost before any HTTP response,
 * held until the same read settles again.
 *
 * The query hooks read such a result again on reconnect, on mount and on the
 * next HTTP answer any request gets (use-api-query.ts, network-reachable.ts).
 * Reporting the loss at once wrote an error row for reads the page recovered
 * a moment later (prod 42EF_zBN 2026-12-11: Firefox fired `online` before the
 * link worked, the reconnect read and its retry failed in 69 ms, the next read
 * succeeded). Now the report waits for the outcome:
 * - the same read succeeds: the loss is counted as a recovered read;
 * - it fails with an HTTP answer (5xx, refusal): the loss is reported;
 * - it is lost again: the loss streak grows, still one report;
 * - the page goes hidden or unloads first: the loss is reported, because the
 *   visitor saw the failed read and nothing recovered it on this page.
 */

import {
  addDocumentListener,
  addWindowListener,
  getVisibilityState,
} from "next-vibe/ui/lib/dom";

import type { WidgetData } from "../../core/utils/json";

export type LostReadSettlement =
  | { recovered: true; requestId: string; lostAttempts: number }
  | {
      recovered: false;
      reason: "failed" | "page-hidden" | "page-left";
      requestId: string | null;
      lostAttempts: number;
    };

interface HeldReport {
  lostAttempts: number;
  flush: (settlement: LostReadSettlement) => void;
}

declare global {
  var __vibeLostReadReports: Map<string, HeldReport> | undefined;
  var __vibeLostReadPageWatch: boolean | undefined;
}

function held(): Map<string, HeldReport> {
  globalThis.__vibeLostReadReports ??= new Map();
  return globalThis.__vibeLostReadReports;
}

function flushAll(reason: "page-hidden" | "page-left"): void {
  const reports = held();
  if (reports.size === 0) {
    return;
  }
  const waiting = [...reports.values()];
  reports.clear();
  for (const report of waiting) {
    report.flush({
      recovered: false,
      reason,
      requestId: null,
      lostAttempts: report.lostAttempts,
    });
  }
}

function watchPage(): void {
  if (globalThis.__vibeLostReadPageWatch || typeof document === "undefined") {
    return;
  }
  globalThis.__vibeLostReadPageWatch = true;
  addDocumentListener("visibilitychange", () => {
    if (getVisibilityState() === "hidden") {
      flushAll("page-hidden");
    }
  });
  if (typeof window !== "undefined") {
    addWindowListener("pagehide", () => {
      flushAll("page-left");
    });
  }
}

/** Stable identity of one query read: endpoint plus its inputs. */
export function lostReadKey(
  endpointId: string,
  requestData: WidgetData,
  pathParams: WidgetData,
): string | null {
  try {
    return `${endpointId}|${JSON.stringify(requestData) ?? ""}|${JSON.stringify(pathParams) ?? ""}`;
  } catch {
    // Inputs that do not serialize cannot be matched to a later read.
    return null;
  }
}

/**
 * Hold the report of a read lost before any HTTP response. Returns false when
 * it cannot be held (no document to watch): the caller reports it now. A
 * second loss of a read already held joins the held report.
 */
export function holdLostReadReport(
  key: string,
  flush: (settlement: LostReadSettlement) => void,
): boolean {
  if (typeof document === "undefined") {
    return false;
  }
  if (getVisibilityState() === "hidden") {
    // The page cannot show a recovery before it is visible again: no hold.
    return false;
  }
  watchPage();
  const reports = held();
  const earlier = reports.get(key);
  if (earlier) {
    earlier.lostAttempts += 1;
    return true;
  }
  reports.set(key, { lostAttempts: 1, flush });
  return true;
}

/** The read `key` settled again; report or count a held loss of it. */
export function settleLostRead(
  key: string,
  outcome: { recovered: boolean; requestId: string },
): void {
  const reports = held();
  const report = reports.get(key);
  if (!report) {
    return;
  }
  reports.delete(key);
  report.flush(
    outcome.recovered
      ? {
          recovered: true,
          requestId: outcome.requestId,
          lostAttempts: report.lostAttempts,
        }
      : {
          recovered: false,
          reason: "failed",
          requestId: outcome.requestId,
          lostAttempts: report.lostAttempts,
        },
  );
}
