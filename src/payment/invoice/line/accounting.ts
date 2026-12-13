/**
 * Per-line accounting for invoices and bills: revenue account and analytic
 * dimension validation, revenue grouping for the AR posting, and dimension
 * tags on the posted journal lines.
 */

import "server-only";

import { and, asc, eq, inArray, or } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";

import { accountNodes, journalEntryLines } from "@/chart-of-accounts/db";
import {
  accountingDimensions,
  journalLineDimensions,
} from "@/chart-of-accounts/dimensions/db";
import { AccountSubtype, AccountType } from "@/chart-of-accounts/enum";
import type { LedgerTransaction } from "@/chart-of-accounts/shared/ledger-write";

import { type InvoiceLineAccountingT, scopedTranslation } from "./i18n";

/**
 * Checks a line's revenue account and dimension against the document's
 * company. Returns a translated message, or null when both are valid.
 */
export async function validateLineAccounting(
  tx: LedgerTransaction,
  input: {
    companyId: string | null;
    revenueAccountId?: string | null;
    dimensionId?: string | null;
  },
  locale: CountryLanguage,
): Promise<ReturnType<InvoiceLineAccountingT> | null> {
  const { t } = scopedTranslation.scopedT(locale);
  if (!input.revenueAccountId && !input.dimensionId) {
    return null;
  }
  if (!input.companyId) {
    return t("errors.noCompany");
  }
  if (input.revenueAccountId) {
    const [account] = await tx
      .select({ id: accountNodes.id })
      .from(accountNodes)
      .where(
        and(
          eq(accountNodes.id, input.revenueAccountId),
          eq(accountNodes.companyId, input.companyId),
          eq(accountNodes.type, AccountType.REVENUE),
          eq(accountNodes.isActive, true),
          eq(accountNodes.isPostable, true),
        ),
      )
      .limit(1);
    if (!account) {
      return t("errors.revenueAccount");
    }
  }
  if (input.dimensionId) {
    const [dimension] = await tx
      .select({ id: accountingDimensions.id })
      .from(accountingDimensions)
      .where(
        and(
          eq(accountingDimensions.id, input.dimensionId),
          eq(accountingDimensions.companyId, input.companyId),
          eq(accountingDimensions.isActive, true),
        ),
      )
      .limit(1);
    if (!dimension) {
      return t("errors.dimension");
    }
  }
  return null;
}

/** Ids of the active dimensions of a company among the given ids. */
export async function activeDimensionIds(
  tx: LedgerTransaction,
  companyId: string,
  dimensionIds: readonly string[],
): Promise<Set<string>> {
  if (dimensionIds.length === 0) {
    return new Set();
  }
  const rows = await tx
    .select({ id: accountingDimensions.id })
    .from(accountingDimensions)
    .where(
      and(
        inArray(accountingDimensions.id, [...new Set(dimensionIds)]),
        eq(accountingDimensions.companyId, companyId),
        eq(accountingDimensions.isActive, true),
      ),
    );
  return new Set(rows.map((row) => row.id));
}

/**
 * The account a revenue line without its own account posts to: the same
 * pick `postJournalEntry` makes for REVENUE_SERVICE, else REVENUE_SALES.
 */
export async function defaultRevenueAccountId(
  tx: LedgerTransaction,
  companyId: string,
): Promise<string | null> {
  const accounts = await tx
    .select({ id: accountNodes.id, subtype: accountNodes.subtype })
    .from(accountNodes)
    .where(
      and(
        eq(accountNodes.companyId, companyId),
        eq(accountNodes.isActive, true),
        eq(accountNodes.isPostable, true),
        or(
          eq(accountNodes.subtype, AccountSubtype.REVENUE_SERVICE),
          eq(accountNodes.subtype, AccountSubtype.REVENUE_SALES),
        ),
      ),
    )
    .orderBy(asc(accountNodes.code), asc(accountNodes.id));
  return (
    (
      accounts.find(
        (account) => account.subtype === AccountSubtype.REVENUE_SERVICE,
      ) ?? accounts[0]
    )?.id ?? null
  );
}

export interface RevenueGroup {
  /** Explicit account, or null for the company default revenue account. */
  accountId: string | null;
  dimensionId: string | null;
  cents: number;
}

/**
 * Splits the document's net cents into one group per (account, dimension).
 * Each group gets its rounded line net; the rounding remainder goes to the
 * largest group so the groups sum to exactly `netCents`. Returns null when a
 * group would turn negative.
 */
export function groupRevenue(
  lines: readonly {
    accountId: string | null;
    dimensionId: string | null;
    lineTotal: number;
    taxAmount: number;
  }[],
  netCents: number,
): RevenueGroup[] | null {
  const groups: Array<RevenueGroup & { units: number }> = [];
  for (const line of lines) {
    const units =
      Math.round(line.lineTotal * 10_000) - Math.round(line.taxAmount * 10_000);
    const existing = groups.find(
      (group) =>
        group.accountId === line.accountId &&
        group.dimensionId === line.dimensionId,
    );
    if (existing) {
      existing.units += units;
    } else {
      groups.push({
        accountId: line.accountId,
        dimensionId: line.dimensionId,
        units,
        cents: 0,
      });
    }
  }
  if (groups.length === 0) {
    return [];
  }
  if (groups.every((group) => group.units >= 0)) {
    // Largest remainder: no group can turn negative from rounding alone.
    const parts = splitProportionally(
      groups.map((group) => group.units),
      netCents,
    );
    groups.forEach((group, index) => {
      group.cents = parts[index] ?? 0;
    });
  } else {
    let largest = groups[0];
    let assigned = 0;
    for (const group of groups) {
      group.cents = Math.round(group.units / 100);
      assigned += group.cents;
      if (largest && group.units > largest.units) {
        largest = group;
      }
    }
    if (largest) {
      largest.cents += netCents - assigned;
    }
  }
  if (groups.some((group) => group.cents < 0)) {
    return null;
  }
  return groups
    .filter((group) => group.cents > 0)
    .map(({ accountId, dimensionId, cents }) => ({
      accountId,
      dimensionId,
      cents,
    }));
}

/**
 * Splits `totalCents` over non-negative `weights` by the largest remainder
 * method: every part is floored, the leftover cents go to the parts with the
 * largest fractional remainder (ties: larger weight, then earlier index).
 * Parts sum to exactly `totalCents` and never take the opposite sign.
 */
export function splitProportionally(
  weights: readonly number[],
  totalCents: number,
): number[] {
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  if (weights.length === 0 || weightSum <= 0) {
    return weights.map(() => 0);
  }
  const sign = totalCents < 0 ? -1 : 1;
  const total = Math.abs(totalCents);
  const exact = weights.map((weight) => (total * weight) / weightSum);
  const parts = exact.map((value) => Math.floor(value));
  let leftover = total - parts.reduce((sum, part) => sum + part, 0);
  const order = exact
    .map((value, index) => ({
      index,
      remainder: value - Math.floor(value),
      weight: weights[index] ?? 0,
    }))
    .toSorted(
      (a, b) =>
        b.remainder - a.remainder || b.weight - a.weight || a.index - b.index,
    );
  for (const { index } of order) {
    if (leftover <= 0) {
      break;
    }
    parts[index] = (parts[index] ?? 0) + 1;
    leftover -= 1;
  }
  return parts.map((part) => (part === 0 ? 0 : sign * part));
}

export interface DimensionShare {
  dimensionId: string;
  /** Share of the journal line in percent (0 < p <= 100). */
  percentage: number;
}

/**
 * Tags the journal lines of a freshly posted entry (addressed by their
 * sortOrder, which is the index of the line passed to `postJournalEntry`).
 * Amounts follow the posted line amount; the last share takes the rounding.
 */
export async function tagPostedLines(
  tx: LedgerTransaction,
  params: {
    companyId: string;
    journalEntryId: string;
    userId: string | null;
    tags: ReadonlyMap<number, readonly DimensionShare[]>;
  },
): Promise<void> {
  if (params.tags.size === 0) {
    return;
  }
  const lines = await tx
    .select({
      id: journalEntryLines.id,
      amount: journalEntryLines.amount,
      sortOrder: journalEntryLines.sortOrder,
    })
    .from(journalEntryLines)
    .where(eq(journalEntryLines.journalEntryId, params.journalEntryId));
  const rows: Array<typeof journalLineDimensions.$inferInsert> = [];
  for (const line of lines) {
    const shares =
      line.sortOrder === null ? undefined : params.tags.get(line.sortOrder);
    if (!shares || shares.length === 0) {
      continue;
    }
    const lineUnits = Math.round(line.amount * 10_000);
    let assignedUnits = 0;
    for (const [index, share] of shares.entries()) {
      const units =
        index === shares.length - 1
          ? lineUnits - assignedUnits
          : Math.round((lineUnits * share.percentage) / 100);
      assignedUnits += units;
      if (units <= 0) {
        continue;
      }
      rows.push({
        companyId: params.companyId,
        journalEntryLineId: line.id,
        dimensionId: share.dimensionId,
        amount: units / 10_000,
        percentage: share.percentage,
        assignedBy: "MANUAL",
        assignedByUserId: params.userId,
      });
    }
  }
  if (rows.length > 0) {
    await tx.insert(journalLineDimensions).values(rows);
  }
}

/** Dimension shares of existing journal lines, keyed by line id. */
export async function dimensionSharesByLine(
  tx: LedgerTransaction,
  companyId: string,
  journalEntryLineIds: readonly string[],
): Promise<Map<string, DimensionShare[]>> {
  const shares = new Map<string, DimensionShare[]>();
  if (journalEntryLineIds.length === 0) {
    return shares;
  }
  const rows = await tx
    .select({
      journalEntryLineId: journalLineDimensions.journalEntryLineId,
      dimensionId: journalLineDimensions.dimensionId,
      percentage: journalLineDimensions.percentage,
    })
    .from(journalLineDimensions)
    .where(
      and(
        eq(journalLineDimensions.companyId, companyId),
        inArray(journalLineDimensions.journalEntryLineId, [
          ...journalEntryLineIds,
        ]),
      ),
    )
    .orderBy(asc(journalLineDimensions.id));
  for (const row of rows) {
    const list = shares.get(row.journalEntryLineId) ?? [];
    list.push({
      dimensionId: row.dimensionId,
      percentage: row.percentage,
    });
    shares.set(row.journalEntryLineId, list);
  }
  return shares;
}
