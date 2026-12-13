import { AccountSubtype, AccountType } from "../enum";

export interface OwnerEquityAccountCandidate {
  id: string;
  code: string;
  name: string;
  type: string;
  subtype: string;
}

const DRAWING_NAME_PATTERN =
  /privatentnahme|drawing|withdraw|entnahme|prelev|prelievi|retiros|wypłat|výber|prive/iu;

const CONTRIBUTION_NAME_PATTERN =
  /privateinlage|einlage|deposit|contribution|einzahl|vklad|wpłat|apport|apporto|aportaci/iu;

const GENERIC_PRIVATE_PATTERN = /privat|owner|inhaber|proprietor/iu;

function plainEquityAccounts<T extends OwnerEquityAccountCandidate>(
  accounts: readonly T[],
): T[] {
  return accounts.filter(
    (row) =>
      row.type === AccountType.EQUITY &&
      row.subtype !== AccountSubtype.SHARE_CAPITAL &&
      row.subtype !== AccountSubtype.RETAINED_EARNINGS,
  );
}

/**
 * Pick the equity account used for owner drawings / private withdrawals
 * (e.g. SKR04 1800 Privatentnahmen, or equivalent in any country profile).
 */
export function pickOwnerDrawingAccount<T extends OwnerEquityAccountCandidate>(
  accounts: readonly T[],
): T | undefined {
  const equity = plainEquityAccounts(accounts);
  const byDrawingName = equity.filter(({ name }) =>
    DRAWING_NAME_PATTERN.test(name),
  );
  if (byDrawingName.length === 1) {
    return byDrawingName[0];
  }
  const byStandardCode = equity.find(({ code }) => code === "1800");
  if (byStandardCode) {
    return byStandardCode;
  }
  const byGenericPrivate = equity.filter(({ name }) =>
    GENERIC_PRIVATE_PATTERN.test(name),
  );
  if (byGenericPrivate.length === 1) {
    return byGenericPrivate[0];
  }
  return equity.length === 1 ? equity[0] : undefined;
}

/**
 * Pick the equity account used for owner contributions / private deposits
 * (e.g. SKR04 1890 Privateinlagen). Falls back to the single owner equity /
 * drawings account when a chart of accounts combines drawings and deposits.
 */
export function pickOwnerContributionAccount<
  T extends OwnerEquityAccountCandidate,
>(accounts: readonly T[]): T | undefined {
  const equity = plainEquityAccounts(accounts);
  const byContributionName = equity.filter(({ name }) =>
    CONTRIBUTION_NAME_PATTERN.test(name),
  );
  if (byContributionName.length === 1) {
    return byContributionName[0];
  }
  const byStandardCode = equity.find(({ code }) => code === "1890");
  if (byStandardCode) {
    return byStandardCode;
  }
  return pickOwnerDrawingAccount(accounts);
}
