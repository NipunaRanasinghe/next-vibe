import { z } from "zod";

import type { StatementSourceRow } from "../bank/statement-format";
import type { BankFeedBalance } from "./balances/balance";

export interface BankFeedWindow {
  /** Dates are inclusive booking days in the bank's statement timezone. */
  from: string;
  to: string;
}

/** IBAN is available only to the local, owner-authorized privacy rules. */
export interface BankFeedRow extends StatementSourceRow {
  counterpartyIban?: string;
}

export interface BankFeedPage {
  /** Settled account movements only. Pending card authorizations are excluded. */
  rows: readonly BankFeedRow[];
  next: string | null;
}

export type BankFeedError =
  | "consent"
  | "rateLimit"
  | "unavailable"
  | "invalidResponse"
  | "windowTooLarge";
export type BankFeedResult<T> =
  | { success: true; data: T }
  | { success: false; reason: BankFeedError };

export type BankBalanceResult = {
  providerRequestId?: string;
  observedTypes?: string[];
} & (
  | { success: true; data: BankFeedBalance }
  | {
      success: false;
      reason: BankFeedError;
      evidence?:
        | { kind: "invalid-balance-schema" }
        | {
            kind: "no-eligible-balance";
            returned: number;
            inCurrency: number;
            inCurrencyTypes: string[];
            invalidBookedAmounts: number;
          };
    }
);

/** Read-only access. Provider-specific account and consent credentials stay inside the adapter. */
export interface BankFeedAdapter {
  readPage(
    period: BankFeedWindow,
    cursor: string | null,
  ): Promise<BankFeedResult<BankFeedPage>>;
  /**
   * The account's current booked balance. Optional: a provider without balances still syncs.
   * Each call is one more request against the bank's daily unattended limit (PSD2: four).
   */
  readBalance?(
    currency: string | null,
    today: string,
  ): Promise<BankBalanceResult>;
}

const day = z.iso.date();
const rowLimit = 1000;
const pageLimit = 32;

/**
 * Validate a whole bounded bank period before passing any movement to the shared importer.
 * Bookings dated after the window end are kept (see below); earlier ones are dropped.
 */
export async function collectBankWindow(
  adapter: BankFeedAdapter,
  period: BankFeedWindow,
): Promise<BankFeedResult<BankFeedRow[]>> {
  if (
    !day.safeParse(period.from).success ||
    !day.safeParse(period.to).success ||
    period.to < period.from
  ) {
    return { success: false, reason: "invalidResponse" };
  }
  const seen = new Set<string>();
  const rows: BankFeedRow[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < pageLimit; page++) {
    const result = await adapter.readPage(period, cursor);
    if (!result.success) {
      return result;
    }
    for (const row of result.data.rows) {
      if (!day.safeParse(row.bookedDate).success) {
        return { success: false, reason: "invalidResponse" };
      }
      // Some banks filter the window by transaction day, not booking day
      // (C24 2026-12-09: window 03-27..06-26 returned bookings dated 06-27
      // and 06-29). A later booking is a real settled movement: keep it, the
      // importer dedupes it by bank id when the next window returns it again.
      // An earlier booking belongs to the preceding window (seven-day
      // overlap) or lies before the configured start day: leave it out.
      if (row.bookedDate < period.from) {
        continue;
      }
      rows.push(row);
    }
    if (rows.length > rowLimit) {
      return { success: false, reason: "windowTooLarge" };
    }
    cursor = result.data.next;
    if (cursor === null) {
      return { success: true, data: rows };
    }
    if (!cursor || seen.has(cursor)) {
      return { success: false, reason: "invalidResponse" };
    }
    seen.add(cursor);
  }
  return { success: false, reason: "windowTooLarge" };
}
