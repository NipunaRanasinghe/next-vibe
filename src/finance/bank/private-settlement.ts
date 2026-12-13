import "server-only";

import { and, eq } from "drizzle-orm";
import type { db } from "next-vibe/database";

import {
  AccountSubtype,
  type AccountSubtypeValue,
} from "@/chart-of-accounts/enum";
import { loadCompanyOwnerEquityAccounts } from "@/chart-of-accounts/shared/owner-equity-db";

import { bankFeedMappings } from "../bank-connections/db";
import { bankPrivacySettings } from "../bank-connections/privacy/db";

type Reader = Pick<typeof db, "select">;

export interface BankLineSettlementTarget {
  isPrivateAccount: boolean;
  accountId: string;
  subtype: typeof AccountSubtypeValue;
}

/** True when this bank ledger account is mapped to a feed configured as a private account. */
export async function isPrivateBankFeedAccount(
  reader: Reader,
  companyId: string,
  bankAccountId: string,
): Promise<boolean> {
  const [row] = await reader
    .select({ mode: bankPrivacySettings.mode })
    .from(bankFeedMappings)
    .innerJoin(
      bankPrivacySettings,
      eq(bankPrivacySettings.mappingId, bankFeedMappings.id),
    )
    .where(
      and(
        eq(bankFeedMappings.companyId, companyId),
        eq(bankFeedMappings.accountId, bankAccountId),
        eq(bankPrivacySettings.mode, "private"),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/**
 * Resolve the counter-leg account for a bank statement line:
 * - Business / mixed company bank accounts book against the bank ledger account itself.
 * - Private owner accounts (`mode === "private"`) are NOT business bank assets:
 *   - Outgoing business payments (owner paid business expense privately) credit owner contributions (e.g. 1890).
 *   - Incoming business receipts (business payout hit owner's private account) debit owner drawings (e.g. 1800).
 * Returns `null` when the feed is private but no owner equity account exists in the company's chart.
 */
export async function resolveBankLineSettlementAccount(
  reader: Reader,
  companyId: string,
  bankAccountId: string,
  outgoing: boolean,
): Promise<BankLineSettlementTarget | null> {
  const isPrivate = await isPrivateBankFeedAccount(
    reader,
    companyId,
    bankAccountId,
  );
  if (!isPrivate) {
    return {
      isPrivateAccount: false,
      accountId: bankAccountId,
      subtype: AccountSubtype.BANK,
    };
  }
  const equity = await loadCompanyOwnerEquityAccounts(reader, companyId);
  const account = outgoing ? equity.contribution : equity.drawing;
  if (!account) {
    return null;
  }
  return {
    isPrivateAccount: true,
    accountId: account.id,
    subtype: account.subtype,
  };
}
