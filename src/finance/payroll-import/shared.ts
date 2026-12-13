/**
 * External Payroll Journal Import server helpers (database aware).
 *
 * Pure logic lives in parser.ts and profile.ts, this module only holds the
 * query helpers shared by the list, import and post repositories.
 */

import "server-only";

import { createHash } from "node:crypto";

import { and, eq, inArray, like, sql } from "drizzle-orm";
import type { db } from "next-vibe/database";

import { accountNodes } from "@/chart-of-accounts/db";
import { AccountType } from "@/chart-of-accounts/enum";

import {
  type PayrollAccountMapping,
  payrollAccountMappings,
  payrollImportBatches,
} from "./db";
import type { PayrollLegKey } from "./enum";
import type { PayrollImportT } from "./i18n";
import type { ParsePayrollFailureCode, PayrollMappingAccounts } from "./parser";
import type { PayrollSuggestedCodes } from "./profile";

export type PayrollReader = Pick<typeof db, "select">;

/** Mapping column per GL leg, in posting order. */
export const PAYROLL_LEG_COLUMNS = [
  { leg: "GROSS_WAGE_EXPENSE", key: "grossWageExpenseAccountId" },
  { leg: "EMPLOYER_SOCIAL_EXPENSE", key: "employerSocialExpenseAccountId" },
  { leg: "EMPLOYER_HEALTH_EXPENSE", key: "employerHealthExpenseAccountId" },
  { leg: "NET_WAGES_PAYABLE", key: "netWagesPayableAccountId" },
  { leg: "INCOME_TAX_PAYABLE", key: "incomeTaxPayableAccountId" },
  { leg: "SOCIAL_FUND_PAYABLE", key: "socialFundPayableAccountId" },
  { leg: "HEALTH_FUND_PAYABLE", key: "healthFundPayableAccountId" },
  { leg: "OTHER_DEDUCTIONS_PAYABLE", key: "otherDeductionsPayableAccountId" },
] as const satisfies ReadonlyArray<{
  leg: PayrollLegKey;
  key: keyof PayrollMappingAccounts;
}>;

/** Legs that must be booked on an expense account (all others: liability). */
export const EXPENSE_LEGS: readonly PayrollLegKey[] = [
  "GROSS_WAGE_EXPENSE",
  "EMPLOYER_SOCIAL_EXPENSE",
  "EMPLOYER_HEALTH_EXPENSE",
];

export function expectedAccountType(
  leg: PayrollLegKey,
): typeof AccountType.EXPENSE | typeof AccountType.LIABILITY {
  return EXPENSE_LEGS.includes(leg)
    ? AccountType.EXPENSE
    : AccountType.LIABILITY;
}

export function sha256Hex(payload: string): string {
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

export async function loadPayrollMapping(
  reader: PayrollReader,
  companyId: string,
): Promise<PayrollAccountMapping | undefined> {
  const [row] = await reader
    .select()
    .from(payrollAccountMappings)
    .where(eq(payrollAccountMappings.companyId, companyId))
    .limit(1);
  return row;
}

/** Required legs configured (only the other-deductions account is optional). */
export function toMappingAccounts(
  row: PayrollAccountMapping | undefined,
): PayrollMappingAccounts | null {
  if (!row) {
    return null;
  }
  return {
    grossWageExpenseAccountId: row.grossWageExpenseAccountId,
    employerSocialExpenseAccountId: row.employerSocialExpenseAccountId,
    employerHealthExpenseAccountId: row.employerHealthExpenseAccountId,
    netWagesPayableAccountId: row.netWagesPayableAccountId,
    incomeTaxPayableAccountId: row.incomeTaxPayableAccountId,
    socialFundPayableAccountId: row.socialFundPayableAccountId,
    healthFundPayableAccountId: row.healthFundPayableAccountId,
    otherDeductionsPayableAccountId: row.otherDeductionsPayableAccountId,
  };
}

export interface PayrollAccountInfo {
  id: string;
  code: string;
  name: string;
  type: string;
  isActive: boolean;
  isPostable: boolean;
}

/** Company accounts keyed by id (rows of other companies are never returned). */
export async function loadCompanyAccounts(
  reader: PayrollReader,
  companyId: string,
  accountIds: readonly string[],
): Promise<Map<string, PayrollAccountInfo>> {
  const unique = [...new Set(accountIds)];
  if (unique.length === 0) {
    return new Map();
  }
  const rows = await reader
    .select({
      id: accountNodes.id,
      code: accountNodes.code,
      name: accountNodes.name,
      type: accountNodes.type,
      isActive: accountNodes.isActive,
      isPostable: accountNodes.isPostable,
    })
    .from(accountNodes)
    .where(
      and(
        eq(accountNodes.companyId, companyId),
        inArray(accountNodes.id, unique),
      ),
    );
  return new Map(rows.map((row) => [row.id, row]));
}

/** Suggested account ids of the profile codes that exist as postable accounts. */
export async function resolveSuggestedAccountIds(
  reader: PayrollReader,
  companyId: string,
  codes: PayrollSuggestedCodes,
): Promise<Map<PayrollLegKey, PayrollAccountInfo>> {
  const wanted = [
    ...new Set(
      Object.values(codes).filter((code): code is string => code !== null),
    ),
  ];
  const result = new Map<PayrollLegKey, PayrollAccountInfo>();
  if (wanted.length === 0) {
    return result;
  }
  const rows = await reader
    .select({
      id: accountNodes.id,
      code: accountNodes.code,
      name: accountNodes.name,
      type: accountNodes.type,
      isActive: accountNodes.isActive,
      isPostable: accountNodes.isPostable,
    })
    .from(accountNodes)
    .where(
      and(
        eq(accountNodes.companyId, companyId),
        eq(accountNodes.isActive, true),
        eq(accountNodes.isPostable, true),
        inArray(accountNodes.code, wanted),
      ),
    );
  const byCode = new Map(rows.map((row) => [row.code, row]));
  for (const { leg } of PAYROLL_LEG_COLUMNS) {
    const code = codes[leg];
    const account = code === null ? undefined : byCode.get(code);
    if (account && account.type === expectedAccountType(leg)) {
      result.set(leg, account);
    }
  }
  return result;
}

/** Next `PAY-YYYY-MM-NNN` number for a company and payroll period. */
export async function nextBatchNumber(
  reader: PayrollReader,
  companyId: string,
  payrollPeriod: string,
): Promise<string> {
  const prefix = `PAY-${payrollPeriod}-`;
  const [result] = await reader
    .select({
      sequence: sql<string>`coalesce(max(substring(${payrollImportBatches.batchNumber} from '[0-9]+$')::bigint), 0)`,
    })
    .from(payrollImportBatches)
    .where(
      and(
        eq(payrollImportBatches.companyId, companyId),
        like(payrollImportBatches.batchNumber, `${prefix}%`),
      ),
    );
  const next = BigInt(result?.sequence ?? "0") + BigInt(1);
  return `${prefix}${next.toString().padStart(3, "0")}`;
}

export function translateParseFailure(
  t: PayrollImportT,
  code: ParsePayrollFailureCode,
  lineNumber: number | undefined,
): ReturnType<PayrollImportT> {
  const line = lineNumber ?? 0;
  switch (code) {
    case "EMPTY_PAYLOAD":
      return t("errors.parse.emptyPayload");
    case "INVALID_HEADER":
      return t("errors.parse.invalidHeader");
    case "INVALID_JSON":
      return t("errors.parse.invalidJson");
    case "INVALID_ROW_COLUMN_COUNT":
      return t("errors.parse.invalidRowColumnCount", { line });
    case "INVALID_EMPLOYEE_REF":
      return t("errors.parse.invalidEmployeeRef", { line });
    case "INVALID_AMOUNT":
      return t("errors.parse.invalidAmount", { line });
    case "NO_LINES":
      return t("errors.parse.noLines");
    case "TOO_MANY_LINES":
      return t("errors.parse.tooManyLines");
    default:
      return t("errors.parse.totalTooLarge");
  }
}
