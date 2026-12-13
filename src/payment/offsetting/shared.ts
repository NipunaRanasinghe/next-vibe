/**
 * Mutual AR/AP Offsetting — Shared Server-Only Queries & Ledger Helpers
 *
 * Centralizes:
 * - Sequential company offset numbering (`OFF-YYYY-NNNN`)
 * - Live open-balance computation for AR invoices (`getInvoiceOpenBalanceParts`)
 *   and AP bills (mirroring `PayablesAgingRepository`'s `AP_PAYMENT` subquery)
 * - Control account (`ACCOUNTS_RECEIVABLE` / `ACCOUNTS_PAYABLE`) resolution
 * - Zero-net technical clearing account (`OFFSET-CLR`) provisioning
 * - Cumulative functional-currency rounding for multi-currency offsets
 */

import "server-only";

import { and, asc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import type { db } from "next-vibe/database";
import { users } from "next-vibe/identity/user/db";

import { accountNodes, journalEntryLines } from "@/chart-of-accounts/db";
import {
  AccountSubtype,
  AccountType,
  LineType,
} from "@/chart-of-accounts/enum";
import { convertToFunctional } from "@/chart-of-accounts/exchange-rates/ecb";
import type { LedgerTransaction } from "@/chart-of-accounts/shared/ledger-write";
import {
  getBillPaymentsSubquery,
  getInvoiceOpenBalanceParts,
} from "@/finance/document-balance";
import { paymentBills, paymentInvoices } from "@/payment/db";
import { BillStatus, InvoiceStatus } from "@/payment/enum";

import { mutualOffsetAllocations, mutualOffsets } from "./db";
import type { MutualOffsetT } from "./i18n";
import {
  extractInvoiceCounterparty,
  normalizeCounterpartyName,
  normalizeCounterpartyTaxId,
  type OffsetValidationErrorCode,
  type OpenDocumentSummary,
} from "./model";

export const OFFSET_CLEARING_ACCOUNT_CODE = "OFFSET-CLR";
export const OFFSET_CLEARING_ACCOUNT_NAME = "AR/AP Mutual Offset Clearing";

export type DbSelectClient = Pick<typeof db, "select">;

export interface LiveInvoiceRecord extends OpenDocumentSummary {
  status: string;
  journalEntryId: string | null;
}

export interface LiveBillRecord extends OpenDocumentSummary {
  status: string;
  paidAt: Date | null;
  journalEntryId: string | null;
}

export function translateOffsetValidationError(
  t: MutualOffsetT,
  code: OffsetValidationErrorCode,
  documentNumber?: string,
): ReturnType<MutualOffsetT> {
  const translators: Record<
    OffsetValidationErrorCode,
    () => ReturnType<MutualOffsetT>
  > = {
    INVALID_CURRENCY: () => t("errors.invalidCurrency"),
    EMPTY_ALLOCATIONS: () => t("errors.emptyAllocations"),
    DUPLICATE_DOCUMENT: () => t("errors.duplicateDocument"),
    INVALID_AMOUNT: () => t("errors.invalidAllocationAmount"),
    MIXED_CURRENCY: () => t("errors.mixedCurrency"),
    OVER_ALLOCATION: () =>
      t("errors.overAllocation", {
        documentNumber: documentNumber ?? "",
      }),
    UNBALANCED: () => t("errors.unbalancedAllocations"),
  };
  return translators[code]();
}

/** Allocate the next company-wide annual offset number (`OFF-YYYY-NNNN`) while holding the company lock. */
export async function nextMutualOffsetNumber(
  tx: LedgerTransaction,
  companyId: string,
  date: Date,
): Promise<string> {
  const prefix = `OFF-${date.getUTCFullYear()}-`;
  const [result] = await tx
    .select({
      sequence: sql<string>`coalesce(max(substring(${mutualOffsets.offsetNumber} from '[0-9]+$')::bigint), 0)`,
    })
    .from(mutualOffsets)
    .where(
      and(
        eq(mutualOffsets.companyId, companyId),
        sql`${mutualOffsets.offsetNumber} ~ ${`^${prefix}[0-9]{1,15}$`}`,
      ),
    );
  const next = BigInt(result?.sequence ?? "0") + BigInt(1);
  return `${prefix}${next.toString().padStart(4, "0")}`;
}

/**
 * Loads live open balances for AR invoices using the canonical
 * `getInvoiceOpenBalanceParts` helper so AR aging, invoice list, and offsetting
 * always agree to the exact cent.
 */
export async function loadLiveInvoices(
  executor: DbSelectClient,
  companyId: string,
  options?: {
    currency?: string;
    invoiceIds?: readonly string[];
    onlyOpen?: boolean;
  },
): Promise<LiveInvoiceRecord[]> {
  if (options?.invoiceIds && options.invoiceIds.length === 0) {
    return [];
  }

  const { payments, credits, paymentJoin, creditJoin, openAmount } =
    getInvoiceOpenBalanceParts(executor, companyId, options?.currency);

  const customerIdExpr = sql<
    string | null
  >`case when jsonb_typeof(${paymentInvoices.metadata}->'customerId') = 'string' then ${paymentInvoices.metadata}->>'customerId' end`;

  const rows = await executor
    .select({
      id: paymentInvoices.id,
      invoiceNumber: paymentInvoices.invoiceNumber,
      invoiceSequenceNumber: paymentInvoices.invoiceSequenceNumber,
      providerInvoiceId: paymentInvoices.providerInvoiceId,
      currency: paymentInvoices.currency,
      status: paymentInvoices.status,
      amount: paymentInvoices.amount,
      dueDate: paymentInvoices.dueDate,
      journalEntryId: paymentInvoices.journalEntryId,
      openCents: sql<number>`round(${openAmount} * 100)`.mapWith(Number),
      legalBuyerName: sql<
        string | null
      >`${paymentInvoices.metadata}->'legal'->'buyer'->>'name'`,
      legalBuyerVat: sql<
        string | null
      >`${paymentInvoices.metadata}->'legal'->'buyer'->>'vatNumber'`,
      legalBuyerTaxId: sql<
        string | null
      >`${paymentInvoices.metadata}->'legal'->'buyer'->>'taxId'`,
      customerName: sql<
        string | null
      >`${paymentInvoices.metadata}->>'customerName'`,
      counterpartyName: sql<
        string | null
      >`${paymentInvoices.metadata}->>'counterpartyName'`,
      customerVatNumber: sql<
        string | null
      >`${paymentInvoices.metadata}->>'customerVatNumber'`,
      customerTaxId: sql<
        string | null
      >`${paymentInvoices.metadata}->>'customerTaxId'`,
      counterpartyTaxId: sql<
        string | null
      >`${paymentInvoices.metadata}->>'counterpartyTaxId'`,
      userPublicName: users.publicName,
    })
    .from(paymentInvoices)
    .leftJoin(users, sql`${users.id}::text = ${customerIdExpr}`)
    .leftJoin(payments, paymentJoin)
    .leftJoin(credits, creditJoin)
    .where(
      and(
        eq(paymentInvoices.companyId, companyId),
        options?.currency
          ? sql`${paymentInvoices.currency} = ${options.currency}`
          : undefined,
        options?.invoiceIds
          ? inArray(paymentInvoices.id, [...options.invoiceIds])
          : undefined,
        options?.onlyOpen
          ? eq(paymentInvoices.status, InvoiceStatus.OPEN)
          : undefined,
        gt(paymentInvoices.amount, "0"),
      ),
    )
    .orderBy(asc(paymentInvoices.dueDate), asc(paymentInvoices.id));

  return rows.map((row) => {
    const party = extractInvoiceCounterparty({
      legalBuyerName: row.legalBuyerName,
      legalBuyerVat: row.legalBuyerVat,
      legalBuyerTaxId: row.legalBuyerTaxId,
      customerName: row.customerName,
      counterpartyName: row.counterpartyName,
      customerVatNumber: row.customerVatNumber,
      customerTaxId: row.customerTaxId,
      counterpartyTaxId: row.counterpartyTaxId,
      fallbackUserName: row.userPublicName,
    });
    const documentNumber =
      row.invoiceNumber ??
      (row.invoiceSequenceNumber !== null
        ? `INV-${row.invoiceSequenceNumber}`
        : row.providerInvoiceId);
    const totalCents = Math.round(Number(row.amount) * 100);
    return {
      id: row.id,
      documentNumber,
      counterpartyName: party.name,
      counterpartyTaxId: party.taxId,
      currency: row.currency.toUpperCase(),
      totalCents,
      openCents: Math.max(0, Math.round(row.openCents)),
      dueDate: row.dueDate ? row.dueDate.toISOString().slice(0, 10) : null,
      status: row.status,
      journalEntryId: row.journalEntryId,
    };
  });
}

/**
 * Loads live open balances for AP supplier bills using the exact same
 * `AP_PAYMENT` journal-line aggregation as `PayablesAgingRepository`.
 */
export async function loadLiveBills(
  executor: DbSelectClient,
  companyId: string,
  options?: {
    currency?: string;
    billIds?: readonly string[];
    onlyApprovedOpen?: boolean;
  },
): Promise<LiveBillRecord[]> {
  if (options?.billIds && options.billIds.length === 0) {
    return [];
  }

  const billPayments = getBillPaymentsSubquery(
    executor,
    companyId,
    options?.currency,
  );

  const rows = await executor
    .select({
      id: paymentBills.id,
      billNumber: paymentBills.billNumber,
      supplierName: paymentBills.supplierName,
      supplierVatNumber: paymentBills.supplierVatNumber,
      currency: paymentBills.currency,
      status: paymentBills.status,
      total: paymentBills.total,
      dueDate: paymentBills.dueDate,
      paidAt: paymentBills.paidAt,
      journalEntryId: paymentBills.journalEntryId,
      openCents:
        sql<number>`round(greatest(0, ${paymentBills.total} - coalesce(${billPayments.paid}, 0)) * 100)`.mapWith(
          Number,
        ),
    })
    .from(paymentBills)
    .leftJoin(
      billPayments,
      and(
        sql`${billPayments.billId} = ${paymentBills.id}`,
        sql`${billPayments.currency} = ${paymentBills.currency}`,
      ),
    )
    .where(
      and(
        eq(paymentBills.companyId, companyId),
        options?.currency
          ? sql`${paymentBills.currency} = ${options.currency}`
          : undefined,
        options?.billIds
          ? inArray(paymentBills.id, [...options.billIds])
          : undefined,
        options?.onlyApprovedOpen
          ? and(
              eq(paymentBills.status, BillStatus.APPROVED),
              isNull(paymentBills.paidAt),
            )
          : undefined,
        gt(paymentBills.total, 0),
      ),
    )
    .orderBy(asc(paymentBills.dueDate), asc(paymentBills.id));

  return rows.map((row) => {
    const normalizedName = normalizeCounterpartyName(row.supplierName);
    return {
      id: row.id,
      documentNumber: row.billNumber ?? `BILL-${row.id.slice(0, 8)}`,
      counterpartyName: normalizedName.length > 0 ? normalizedName : null,
      counterpartyTaxId: normalizeCounterpartyTaxId(row.supplierVatNumber),
      currency: row.currency.toUpperCase(),
      totalCents: Math.round(row.total * 100),
      openCents: Math.max(0, Math.round(row.openCents)),
      dueDate: row.dueDate ? row.dueDate.toISOString().slice(0, 10) : null,
      status: row.status,
      paidAt: row.paidAt,
      journalEntryId: row.journalEntryId,
    };
  });
}

/**
 * Resolves and validates active postable AR and AP control accounts for the company.
 * When not explicitly provided, prefers the exact AR/AP control accounts recorded
 * on the selected invoices'/bills' original posting journal entries, falling back
 * to the company's first active postable ACCOUNTS_RECEIVABLE / ACCOUNTS_PAYABLE node.
 */
export async function resolveOffsetControlAccounts(
  tx: LedgerTransaction,
  companyId: string,
  params: {
    requestedArAccountId?: string;
    requestedApAccountId?: string;
    invoiceJournalIds: readonly string[];
    billJournalIds: readonly string[];
  },
): Promise<
  | { ok: true; arAccountId: string; apAccountId: string }
  | { ok: false; code: "MISSING" | "INVALID" }
> {
  const companyControlAccounts = await tx
    .select({
      id: accountNodes.id,
      subtype: accountNodes.subtype,
    })
    .from(accountNodes)
    .where(
      and(
        eq(accountNodes.companyId, companyId),
        eq(accountNodes.isActive, true),
        eq(accountNodes.isPostable, true),
        inArray(accountNodes.subtype, [
          AccountSubtype.ACCOUNTS_RECEIVABLE,
          AccountSubtype.ACCOUNTS_PAYABLE,
        ]),
      ),
    )
    .orderBy(asc(accountNodes.code), asc(accountNodes.id))
    .for("share");

  const arAccounts = companyControlAccounts.filter(
    (acc) => acc.subtype === AccountSubtype.ACCOUNTS_RECEIVABLE,
  );
  const apAccounts = companyControlAccounts.filter(
    (acc) => acc.subtype === AccountSubtype.ACCOUNTS_PAYABLE,
  );

  let arAccountId: string | undefined;
  if (params.requestedArAccountId) {
    const matched = arAccounts.find(
      (acc) => acc.id === params.requestedArAccountId,
    );
    if (!matched) {
      return { ok: false, code: "INVALID" };
    }
    arAccountId = matched.id;
  } else {
    if (params.invoiceJournalIds.length > 0) {
      const [line] = await tx
        .select({ accountId: journalEntryLines.accountId })
        .from(journalEntryLines)
        .innerJoin(
          accountNodes,
          eq(accountNodes.id, journalEntryLines.accountId),
        )
        .where(
          and(
            inArray(journalEntryLines.journalEntryId, [
              ...params.invoiceJournalIds,
            ]),
            eq(journalEntryLines.type, LineType.DEBIT),
            eq(accountNodes.companyId, companyId),
            eq(accountNodes.isActive, true),
            eq(accountNodes.isPostable, true),
            eq(accountNodes.subtype, AccountSubtype.ACCOUNTS_RECEIVABLE),
          ),
        )
        .limit(1);
      arAccountId = line?.accountId;
    }
    arAccountId ??= arAccounts[0]?.id;
  }

  let apAccountId: string | undefined;
  if (params.requestedApAccountId) {
    const matched = apAccounts.find(
      (acc) => acc.id === params.requestedApAccountId,
    );
    if (!matched) {
      return { ok: false, code: "INVALID" };
    }
    apAccountId = matched.id;
  } else {
    if (params.billJournalIds.length > 0) {
      const [line] = await tx
        .select({ accountId: journalEntryLines.accountId })
        .from(journalEntryLines)
        .innerJoin(
          accountNodes,
          eq(accountNodes.id, journalEntryLines.accountId),
        )
        .where(
          and(
            inArray(journalEntryLines.journalEntryId, [
              ...params.billJournalIds,
            ]),
            eq(journalEntryLines.type, LineType.CREDIT),
            eq(accountNodes.companyId, companyId),
            eq(accountNodes.isActive, true),
            eq(accountNodes.isPostable, true),
            eq(accountNodes.subtype, AccountSubtype.ACCOUNTS_PAYABLE),
          ),
        )
        .limit(1);
      apAccountId = line?.accountId;
    }
    apAccountId ??= apAccounts[0]?.id;
  }

  if (!arAccountId || !apAccountId) {
    return { ok: false, code: "MISSING" };
  }

  return { ok: true, arAccountId, apAccountId };
}

/**
 * Ensures the company has a dedicated, country-profile-agnostic zero-net clearing
 * account (`OFFSET-CLR`) used purely as the intra-transaction bridge between
 * per-invoice `AR_PAYMENT` entries and per-bill `AP_PAYMENT` entries.
 *
 * Because every mutual offset posts:
 *   - For each AR invoice allocation: Dr OFFSET-CLR / Cr AR Control
 *   - For each AP bill allocation:    Dr AP Control / Cr OFFSET-CLR
 * with sum(AR allocations) === sum(AP allocations) === totalOffsetCents,
 * the net balance on `OFFSET-CLR` after every posted offset is strictly 0.00
 * while both `getInvoiceOpenBalanceParts` and `PayablesAgingRepository`
 * immediately reflect exact per-document open balance reductions.
 */
export async function ensureOffsetClearingAccount(
  tx: LedgerTransaction,
  companyId: string,
): Promise<string | null> {
  const [existing] = await tx
    .select({
      id: accountNodes.id,
      isActive: accountNodes.isActive,
      isPostable: accountNodes.isPostable,
    })
    .from(accountNodes)
    .where(
      and(
        eq(accountNodes.companyId, companyId),
        eq(accountNodes.code, OFFSET_CLEARING_ACCOUNT_CODE),
      ),
    )
    .limit(1);

  if (existing) {
    if (!existing.isActive || !existing.isPostable) {
      await tx
        .update(accountNodes)
        .set({ isActive: true, isPostable: true, updatedAt: new Date() })
        .where(eq(accountNodes.id, existing.id));
    }
    return existing.id;
  }

  const [created] = await tx
    .insert(accountNodes)
    .values({
      companyId,
      code: OFFSET_CLEARING_ACCOUNT_CODE,
      name: OFFSET_CLEARING_ACCOUNT_NAME,
      type: AccountType.ASSET,
      subtype: AccountSubtype.OTHER,
      isPostable: true,
      isActive: true,
      isSystem: true,
      description:
        "Zero-net technical clearing bridge for bilateral AR/AP mutual offsetting.",
    })
    .returning({ id: accountNodes.id });

  return created?.id ?? null;
}

/**
 * Computes exact cumulative-rounded functional amounts in 4-decimal precision
 * so the sum of translated AR legs equals the sum of translated AP legs even
 * when transaction currency differs from functional currency.
 */
export function computeCumulativeFunctionalAmounts(
  allocatedCentsList: readonly number[],
  exchangeRate: number,
): number[] {
  let cumulativeCents = 0;
  let previousFunctionalUnits = 0;
  const result: number[] = [];

  for (const cents of allocatedCentsList) {
    cumulativeCents += cents;
    const translatedCumulative = convertToFunctional(
      cumulativeCents / 100,
      exchangeRate,
    );
    const currentFunctionalUnits = Math.round(translatedCumulative * 10_000);
    const deltaUnits = currentFunctionalUnits - previousFunctionalUnits;
    previousFunctionalUnits = currentFunctionalUnits;
    result.push(deltaUnits / 10_000);
  }

  return result;
}

export async function loadAllocationsByOffsetIds(
  executor: DbSelectClient,
  offsetIds: readonly string[],
): Promise<Map<string, Array<typeof mutualOffsetAllocations.$inferSelect>>> {
  const map = new Map<
    string,
    Array<typeof mutualOffsetAllocations.$inferSelect>
  >();
  if (offsetIds.length === 0) {
    return map;
  }

  const rows = await executor
    .select()
    .from(mutualOffsetAllocations)
    .where(inArray(mutualOffsetAllocations.offsetId, [...offsetIds]))
    .orderBy(
      asc(mutualOffsetAllocations.side),
      asc(mutualOffsetAllocations.documentNumber),
      asc(mutualOffsetAllocations.id),
    );

  for (const row of rows) {
    const bucket = map.get(row.offsetId) ?? [];
    bucket.push(row);
    map.set(row.offsetId, bucket);
  }

  return map;
}
