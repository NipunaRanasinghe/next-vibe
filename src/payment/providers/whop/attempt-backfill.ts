import "server-only";

import { listWhopPayments } from "./api";
import { recordWhopFailure, type WhopAttemptWrite } from "./attempt-repository";
import { whopFailureData } from "./events";

export interface WhopAttemptBackfillOptions {
  accountId: string;
  since: string;
  before: string;
  cursor?: string;
  apply?: boolean;
}

interface BackfillCounts extends Record<WhopAttemptWrite, number> {
  pages: number;
  scanned: number;
  outOfScope: number;
  skipped: number;
}

type BackfillResult =
  | { ok: true; dryRun: boolean; counts: BackfillCounts }
  | {
      ok: false;
      dryRun: boolean;
      counts: BackfillCounts;
      reason: "provider" | "cursor" | "database";
      status?: number;
    };

/** Imports failed attempts only. Pages can include paid payments or subaccounts. */
export async function backfillWhopAttempts(
  options: WhopAttemptBackfillOptions,
): Promise<BackfillResult> {
  const dryRun = !options.apply;
  const counts: BackfillCounts = {
    pages: 0,
    scanned: 0,
    outOfScope: 0,
    skipped: 0,
    inserted: 0,
    updated: 0,
    unchanged: 0,
    settled: 0,
  };
  let cursor = options.cursor;
  const cursors = new Set<string>();
  const paymentIds = new Set<string>();
  for (;;) {
    if (cursor) {
      cursors.add(cursor);
    }
    const result = await listWhopPayments({ ...options, cursor });
    if (!result.ok) {
      return {
        ok: false,
        dryRun,
        counts,
        reason: "provider",
        status: result.status,
      };
    }
    const { data: payments, page_info: pageInfo } = result.data;
    for (const payment of payments) {
      counts.scanned += 1;
      if (payment.account_id !== options.accountId) {
        counts.outOfScope += 1;
        continue;
      }
      const failed = whopFailureData(payment);
      if (!failed || paymentIds.has(payment.id)) {
        counts.skipped += 1;
        continue;
      }
      try {
        const outcome = await recordWhopFailure(failed, { dryRun });
        counts[outcome] += 1;
        paymentIds.add(payment.id);
      } catch {
        return { ok: false, dryRun, counts, reason: "database" };
      }
    }
    counts.pages += 1;
    if (!pageInfo.has_next_page) {
      return { ok: true, dryRun, counts };
    }
    const next = pageInfo.end_cursor;
    if (!next || cursors.has(next)) {
      return { ok: false, dryRun, counts, reason: "cursor" };
    }
    cursor = next;
  }
}
