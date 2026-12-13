import "server-only";

import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lte,
  type SQL,
  sql,
} from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import {
  accountNodes,
  journalEntries,
  journalEntryLines,
} from "@/chart-of-accounts/db";
import { ledgerEntryStatuses, LineType } from "@/chart-of-accounts/enum";

import { bankStatementLines } from "../../bank/db";
import { bankFeedDays, bankFeedMappings } from "../db";
import { listEnableBankingAccounts } from "../enable-banking/consent/repository";
import { scopedTranslation } from "../i18n";
import { bankPrivacyReview, bankPrivacySettings } from "../privacy/db";
import type {
  BankBalanceCheckInput,
  BankBalanceCheckOutput,
} from "./definition";
import type { BalanceSnapshot, DayTotals } from "./reconcile";
import { reconcileBalances } from "./reconcile";

const DAY_MS = 86_400_000;
/** Default span: the last 30 days. */
const DEFAULT_DAYS = 30;
/** Longest span one request compares, so a year of daily rows stays readable. */
const MAX_DAYS = 400;

function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

const fourDecimals = (value: SQL): SQL<string> =>
  sql<string>`(coalesce(${value}, 0))::numeric(16, 4)::text`;

async function dayTotals(
  mappingId: string,
  companyId: string,
  accountId: string,
  currency: string,
  after: string,
  through: string,
): Promise<DayTotals> {
  const ledgerDay = sql<string>`to_char(${journalEntries.date}, 'YYYY-MM-DD')`;
  const [ledger, privateDays, open, pending] = await Promise.all([
    db
      .select({
        day: ledgerDay,
        amount: fourDecimals(
          sql`sum(case when ${journalEntryLines.type} = ${LineType.DEBIT} then ${journalEntryLines.amount} else -${journalEntryLines.amount} end)`,
        ),
      })
      .from(journalEntryLines)
      .innerJoin(
        journalEntries,
        eq(journalEntryLines.journalEntryId, journalEntries.id),
      )
      .where(
        and(
          eq(journalEntryLines.accountId, accountId),
          eq(journalEntries.companyId, companyId),
          eq(journalEntryLines.currency, currency),
          inArray(journalEntries.status, ledgerEntryStatuses),
          sql`${ledgerDay} > ${after}`,
          sql`${ledgerDay} <= ${through}`,
        ),
      )
      .groupBy(ledgerDay),
    db
      .select({
        day: bankFeedDays.day,
        amount: fourDecimals(sql`${bankFeedDays.privateSum}`),
        count: bankFeedDays.privateCount,
      })
      .from(bankFeedDays)
      .where(
        and(
          eq(bankFeedDays.mappingId, mappingId),
          gt(bankFeedDays.day, after),
          lte(bankFeedDays.day, through),
        ),
      ),
    db
      .select({
        day: bankStatementLines.bookedDate,
        amount: fourDecimals(sql`sum(${bankStatementLines.amount})`),
      })
      .from(bankStatementLines)
      .where(
        and(
          eq(bankStatementLines.companyId, companyId),
          eq(bankStatementLines.accountId, accountId),
          eq(bankStatementLines.currency, currency),
          isNull(bankStatementLines.matchedAt),
          gt(bankStatementLines.bookedDate, after),
          lte(bankStatementLines.bookedDate, through),
        ),
      )
      .groupBy(bankStatementLines.bookedDate),
    db
      .select({
        day: bankPrivacyReview.bookedDate,
        amount: fourDecimals(
          sql`sum(${bankPrivacyReview.signedAmount}::numeric)`,
        ),
      })
      .from(bankPrivacyReview)
      .where(
        and(
          eq(bankPrivacyReview.mappingId, mappingId),
          inArray(bankPrivacyReview.state, ["review", "approving"]),
          eq(bankPrivacyReview.currency, currency),
          gt(bankPrivacyReview.bookedDate, after),
          lte(bankPrivacyReview.bookedDate, through),
        ),
      )
      .groupBy(bankPrivacyReview.bookedDate),
  ]);
  return {
    ledger: new Map(ledger.map(({ day, amount }) => [day, amount])),
    private: new Map(
      privateDays.map(({ day, amount, count }) => [day, { amount, count }]),
    ),
    open: new Map(open.map(({ day, amount }) => [day, amount])),
    pending: new Map(
      pending.flatMap(({ day, amount }): [string, string][] =>
        day ? [[day, amount]] : [],
      ),
    ),
  };
}

/**
 * Per connected bank account: the bank's stored balances in the span (plus the last one before
 * it as the starting point) compared with the books day by day.
 */
export async function checkBankBalances(
  input: BankBalanceCheckInput,
  actorId: string,
  logger: EndpointLogger,
  locale: CountryLanguage,
  now: Date = new Date(),
): Promise<ResponseType<BankBalanceCheckOutput>> {
  const { t } = scopedTranslation.scopedT(locale);
  const to = (input.dateTo ?? now).toISOString().slice(0, 10);
  const from = input.dateFrom
    ? input.dateFrom.toISOString().slice(0, 10)
    : shiftDay(to, -DEFAULT_DAYS);
  if (from > to || shiftDay(from, MAX_DAYS) < to) {
    return fail({
      message: t("balances.rangeInvalid"),
      errorType: ErrorResponseTypes.VALIDATION_ERROR,
    });
  }
  const accounts = await listEnableBankingAccounts(
    input.companyId,
    actorId,
    logger,
    locale,
  );
  if (!accounts.success) {
    return accounts;
  }
  const names = new Map(accounts.data.map((row) => [row.id, row]));
  try {
    const mappings = await db
      .select({
        id: bankFeedMappings.id,
        feedId: bankFeedMappings.consentAccountId,
        accountId: bankFeedMappings.accountId,
        code: accountNodes.code,
        name: accountNodes.name,
        mode: bankPrivacySettings.mode,
      })
      .from(bankFeedMappings)
      .innerJoin(accountNodes, eq(accountNodes.id, bankFeedMappings.accountId))
      .leftJoin(
        bankPrivacySettings,
        eq(bankPrivacySettings.mappingId, bankFeedMappings.id),
      )
      .where(
        and(
          eq(bankFeedMappings.companyId, input.companyId),
          eq(bankFeedMappings.actorId, actorId),
        ),
      )
      .orderBy(asc(accountNodes.code));
    const feeds: BankBalanceCheckOutput["feeds"] = [];
    for (const mapping of mappings) {
      // Private owner accounts are not business bank ledger assets; their business
      // lines settle to owner equity (1890/1800) with no business bank balance.
      if (mapping.mode === "private") {
        continue;
      }
      const known = names.get(mapping.feedId);
      const balanceRows = await db
        .select({
          day: bankFeedDays.day,
          amount: bankFeedDays.closingBalance,
          currency: bankFeedDays.balanceCurrency,
          type: bankFeedDays.balanceType,
        })
        .from(bankFeedDays)
        .where(
          and(
            eq(bankFeedDays.mappingId, mapping.id),
            lte(bankFeedDays.day, to),
            sql`${bankFeedDays.closingBalance} is not null`,
          ),
        )
        .orderBy(desc(bankFeedDays.day));
      const inSpan = balanceRows.filter(({ day }) => day >= from);
      const before = balanceRows.find(({ day }) => day < from);
      const latestRow = balanceRows[0];
      const currency = known?.currency ?? latestRow?.currency ?? null;
      const snapshots: BalanceSnapshot[] = [
        ...inSpan,
        ...(before ? [before] : []),
      ]
        .filter((row) => !currency || row.currency === currency)
        .flatMap(({ day, amount }) => (amount ? [{ day, amount }] : []));
      const oldest = snapshots.at(-1);
      const reconciled =
        currency && oldest && snapshots.length > 1
          ? reconcileBalances(
              snapshots,
              await dayTotals(
                mapping.id,
                input.companyId,
                mapping.accountId,
                currency,
                oldest.day,
                to,
              ),
            )
          : { periods: [], total: undefined };
      feeds.push({
        feedId: mapping.feedId,
        name: known?.name ?? mapping.name,
        ledgerLabel: `${mapping.code} · ${mapping.name}`,
        currency,
        latest:
          latestRow?.amount && latestRow.currency && latestRow.type
            ? {
                day: latestRow.day,
                amount: latestRow.amount,
                currency: latestRow.currency,
                type: latestRow.type,
              }
            : null,
        periods: reconciled.periods,
        total: reconciled.total ?? null,
      });
    }
    return success({ from, to, feeds });
  } catch {
    logger.error("Bank balance check could not read the stored balances", {
      stage: "balance-check",
    });
    return fail({
      message: t("errors.server.description"),
      errorType: ErrorResponseTypes.INTERNAL_ERROR,
    });
  }
}
