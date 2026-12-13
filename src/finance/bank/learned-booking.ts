import "server-only";

import {
  and,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  sql,
} from "drizzle-orm";
import type { EndpointLogger } from "next-vibe/logger/types";

import { accountNodes, journalEntryLines } from "@/chart-of-accounts/db";
import { JournalSourceType, LineType } from "@/chart-of-accounts/enum";
import { postJournalEntry } from "@/chart-of-accounts/shared/auto-post";
import type { LedgerTransaction } from "@/chart-of-accounts/shared/ledger-write";

import { bankStatementLines, bankStatementLineSplits } from "./db";
import { resolveBankLineSettlementAccount } from "./private-settlement";
import { bankUnits } from "./reconciliation-plan";

/** Earlier bookings a counterparty needs before new lines follow them. */
export const LEARNED_BOOKING_MIN_HISTORY = 2;
const LEARNED_BOOKING_HISTORY_WINDOW = 20;

export interface LearnedHistoryRow {
  splitCount: number;
  accountSplits: number;
  accountId: string | null;
}

/**
 * The one account every earlier booking of this counterparty went to, or
 * undefined when the history is too short or not unanimous. A line that was
 * matched to a document, split across accounts or booked elsewhere even once
 * keeps every new line in review.
 */
export function learnedAccount(
  history: readonly LearnedHistoryRow[],
): string | undefined {
  if (history.length < LEARNED_BOOKING_MIN_HISTORY) {
    return undefined;
  }
  const accounts = new Set<string>();
  for (const row of history) {
    if (row.splitCount !== 1 || row.accountSplits !== 1 || !row.accountId) {
      return undefined;
    }
    accounts.add(row.accountId);
  }
  return accounts.size === 1 ? [...accounts][0] : undefined;
}

export function normalizeCounterparty(
  value: string | null | undefined,
): string | undefined {
  const name = value?.trim().toLowerCase();
  return name ? name : undefined;
}

/**
 * Books newly imported bank lines the way the company booked the same
 * counterparty before: same direction, one account, at least two earlier
 * bookings and no exception. Runs after document matching, so open invoices
 * and bills always win.
 */
export async function bookLearnedCounterparties(
  tx: LedgerTransaction,
  scope: {
    companyId: string;
    accountId: string;
    userId: string;
    transactionIds: string[];
    logger: EndpointLogger;
  },
): Promise<number> {
  if (scope.transactionIds.length === 0) {
    return 0;
  }
  const lines = await tx
    .select()
    .from(bankStatementLines)
    .where(
      and(
        eq(bankStatementLines.companyId, scope.companyId),
        eq(bankStatementLines.accountId, scope.accountId),
        inArray(bankStatementLines.transactionId, scope.transactionIds),
        isNull(bankStatementLines.matchedJournalLineId),
        isNull(bankStatementLines.matchedAt),
        isNull(bankStatementLines.adjustmentJournalEntryId),
      ),
    )
    .orderBy(bankStatementLines.bookedDate, bankStatementLines.id)
    .for("update");

  let booked = 0;
  for (const line of lines) {
    const name = normalizeCounterparty(line.counterparty);
    const units = bankUnits(line.amount);
    if (!name || !units || units === BigInt(0)) {
      continue;
    }
    const outgoing = units < BigInt(0);
    const history = await tx
      .select({
        splitCount: sql<number>`count(${bankStatementLineSplits.id})::int`,
        accountSplits: sql<number>`count(${bankStatementLineSplits.id}) filter (where ${bankStatementLineSplits.targetType} = 'account')::int`,
        accountId: sql<
          string | null
        >`min(${bankStatementLineSplits.accountId}::text)`,
      })
      .from(bankStatementLines)
      .leftJoin(
        bankStatementLineSplits,
        eq(bankStatementLineSplits.bankStatementLineId, bankStatementLines.id),
      )
      .where(
        and(
          eq(bankStatementLines.companyId, scope.companyId),
          ne(bankStatementLines.id, line.id),
          isNotNull(bankStatementLines.matchedAt),
          sql`lower(btrim(${bankStatementLines.counterparty})) = ${name}`,
          outgoing
            ? lt(bankStatementLines.amount, "0")
            : gt(bankStatementLines.amount, "0"),
        ),
      )
      .groupBy(bankStatementLines.id, bankStatementLines.bookedDate)
      .orderBy(desc(bankStatementLines.bookedDate))
      .limit(LEARNED_BOOKING_HISTORY_WINDOW);
    const targetId = learnedAccount(history);
    if (!targetId || targetId === line.accountId) {
      continue;
    }
    const settlement = await resolveBankLineSettlementAccount(
      tx,
      scope.companyId,
      line.accountId,
      outgoing,
    );
    if (!settlement || targetId === settlement.accountId) {
      continue;
    }
    const [target] = await tx
      .select()
      .from(accountNodes)
      .where(
        and(
          eq(accountNodes.id, targetId),
          eq(accountNodes.companyId, scope.companyId),
          eq(accountNodes.isActive, true),
          eq(accountNodes.isPostable, true),
        ),
      )
      .limit(1);
    if (!target) {
      continue;
    }
    const amount = Math.abs(Number(units)) / 10_000;
    const entryId = await postJournalEntry(
      {
        companyId: scope.companyId,
        date: new Date(`${line.bookedDate}T00:00:00Z`),
        description: `Bank split reconciliation: ${line.transactionId}`,
        sourceType: JournalSourceType.BANK_RECONCILIATION,
        sourceId: line.id,
        postedByUserId: scope.userId,
        lines: [
          {
            accountNodeId: settlement.accountId,
            subtype: settlement.subtype,
            type: outgoing ? LineType.CREDIT : LineType.DEBIT,
            amount,
            currency: line.currency,
            description: `Bank split ${line.transactionId}`,
          },
          {
            accountNodeId: target.id,
            subtype: target.subtype,
            type: outgoing ? LineType.DEBIT : LineType.CREDIT,
            amount,
            currency: line.currency,
            description: target.name,
          },
        ],
        logger: scope.logger,
      },
      tx,
    );
    if (!entryId) {
      continue;
    }
    const [bankLeg] = await tx
      .select({ id: journalEntryLines.id })
      .from(journalEntryLines)
      .where(
        and(
          eq(journalEntryLines.journalEntryId, entryId),
          eq(journalEntryLines.accountId, settlement.accountId),
        ),
      )
      .limit(1);
    await tx.insert(bankStatementLineSplits).values({
      bankStatementLineId: line.id,
      companyId: scope.companyId,
      targetType: "account",
      accountId: target.id,
      amount: line.amount,
      createdJournalEntryId: entryId,
      createdByUserId: scope.userId,
    });
    await tx
      .update(bankStatementLines)
      .set({
        matchedAt: new Date(),
        matchedByUserId: scope.userId,
        matchedJournalLineId: bankLeg?.id ?? null,
        adjustmentJournalEntryId: bankLeg ? null : entryId,
        matchKind: "split",
      })
      .where(eq(bankStatementLines.id, line.id));
    booked++;
  }
  return booked;
}
