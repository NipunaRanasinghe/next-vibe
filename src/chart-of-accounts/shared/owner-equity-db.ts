import "server-only";

import { and, asc, eq, inArray, or } from "drizzle-orm";
import type { db } from "next-vibe/database";

import { companies, companyMembers } from "@/companies/db";
import { CompanyMemberRole } from "@/companies/enum";
import { paymentAccountingPostings } from "@/payment/accounting/db";
import { paymentRefunds, paymentTransactions } from "@/payment/db";

import { accountNodes } from "../db";
import { AccountType } from "../enum";
import {
  pickOwnerContributionAccount,
  pickOwnerDrawingAccount,
} from "./owner-equity";

type Reader = Pick<typeof db, "select">;

export interface CompanyOwnerEquityAccounts {
  drawing: typeof accountNodes.$inferSelect | undefined;
  contribution: typeof accountNodes.$inferSelect | undefined;
}

/** Load active postable owner drawings (e.g. 1800) and contributions (e.g. 1890) accounts. */
export async function loadCompanyOwnerEquityAccounts(
  reader: Reader,
  companyId: string,
): Promise<CompanyOwnerEquityAccounts> {
  const rows = await reader
    .select()
    .from(accountNodes)
    .where(
      and(
        eq(accountNodes.companyId, companyId),
        eq(accountNodes.type, AccountType.EQUITY),
        eq(accountNodes.isActive, true),
        eq(accountNodes.isPostable, true),
      ),
    )
    .orderBy(asc(accountNodes.code), asc(accountNodes.id));

  return {
    drawing: pickOwnerDrawingAccount(rows),
    contribution: pickOwnerContributionAccount(rows),
  };
}

/**
 * Canonical owner check (one data source per concept): true when `userId` is
 * the company's owner (`companies.ownerUserId` or active `company_members`
 * with role `OWNER`).
 */
export async function isCompanyOwnerUser(
  reader: Reader,
  companyId: string,
  userId: string | null | undefined,
): Promise<boolean> {
  if (!userId) {
    return false;
  }
  const [company] = await reader
    .select({ ownerUserId: companies.ownerUserId })
    .from(companies)
    .where(eq(companies.id, companyId))
    .limit(1);
  if (company?.ownerUserId === userId) {
    return true;
  }
  const [member] = await reader
    .select({ id: companyMembers.id })
    .from(companyMembers)
    .where(
      and(
        eq(companyMembers.companyId, companyId),
        eq(companyMembers.userId, userId),
        eq(companyMembers.role, CompanyMemberRole.OWNER),
        eq(companyMembers.isActive, true),
      ),
    )
    .limit(1);
  return Boolean(member);
}

/**
 * Active owner user IDs for sole-proprietorship companies (companies with a
 * plain owner equity account such as SKR04 1800/1890, where purchases by the
 * owner are non-taxable self-purchases rather than third-party sales).
 */
export async function loadActiveCompanyOwnerUserIds(
  reader: Reader,
): Promise<Set<string>> {
  const equityRows = await reader
    .select({
      companyId: accountNodes.companyId,
      id: accountNodes.id,
      code: accountNodes.code,
      name: accountNodes.name,
      type: accountNodes.type,
      subtype: accountNodes.subtype,
    })
    .from(accountNodes)
    .innerJoin(companies, eq(companies.id, accountNodes.companyId))
    .where(
      and(
        eq(companies.isActive, true),
        eq(accountNodes.type, AccountType.EQUITY),
        eq(accountNodes.isActive, true),
        eq(accountNodes.isPostable, true),
      ),
    );
  const byCompany = new Map<string, typeof equityRows>();
  for (const row of equityRows) {
    const list = byCompany.get(row.companyId) ?? [];
    list.push(row);
    byCompany.set(row.companyId, list);
  }
  const soleProprietorCompanyIds = [...byCompany.entries()]
    .filter(([, accounts]) => Boolean(pickOwnerContributionAccount(accounts)))
    .map(([companyId]) => companyId);
  if (soleProprietorCompanyIds.length === 0) {
    return new Set();
  }
  const [companyOwners, memberOwners] = await Promise.all([
    reader
      .select({ userId: companies.ownerUserId })
      .from(companies)
      .where(inArray(companies.id, soleProprietorCompanyIds)),
    reader
      .select({ userId: companyMembers.userId })
      .from(companyMembers)
      .where(
        and(
          inArray(companyMembers.companyId, soleProprietorCompanyIds),
          eq(companyMembers.role, CompanyMemberRole.OWNER),
          eq(companyMembers.isActive, true),
        ),
      ),
  ]);
  const ids = new Set<string>();
  for (const row of companyOwners) {
    ids.add(row.userId);
  }
  for (const row of memberOwners) {
    ids.add(row.userId);
  }
  return ids;
}

/**
 * External/local identifiers belonging to company-owner self-purchases so
 * customer-revenue reports can exclude them without hardcoding any user or id.
 */
export async function loadOwnerSelfPurchaseExternalIds(
  reader: Reader,
): Promise<{ userIds: Set<string>; externalIds: Set<string> }> {
  const userIds = await loadActiveCompanyOwnerUserIds(reader);
  const externalIds = new Set<string>();
  if (userIds.size === 0) {
    return { userIds, externalIds };
  }
  const ownerList = [...userIds];
  const txRows = await reader
    .select({
      id: paymentTransactions.id,
      sessionId: paymentTransactions.providerSessionId,
      intentId: paymentTransactions.providerPaymentIntentId,
      invoiceId: paymentTransactions.providerInvoiceId,
    })
    .from(paymentTransactions)
    .where(inArray(paymentTransactions.userId, ownerList));

  const txIds: string[] = [];
  for (const row of txRows) {
    txIds.push(row.id);
    externalIds.add(row.id);
    if (row.sessionId) {
      externalIds.add(row.sessionId);
    }
    if (row.intentId) {
      externalIds.add(row.intentId);
    }
    if (row.invoiceId) {
      externalIds.add(row.invoiceId);
    }
  }
  if (txIds.length > 0) {
    const [postingRows, refundRows] = await Promise.all([
      reader
        .select({ externalId: paymentAccountingPostings.externalId })
        .from(paymentAccountingPostings)
        .where(
          and(
            inArray(paymentAccountingPostings.transactionId, txIds),
            or(
              eq(paymentAccountingPostings.sourceKind, "sale"),
              eq(paymentAccountingPostings.sourceKind, "refund"),
              eq(paymentAccountingPostings.sourceKind, "fee"),
            ),
          ),
        ),
      reader
        .select({
          id: paymentRefunds.id,
          providerRefundId: paymentRefunds.providerRefundId,
        })
        .from(paymentRefunds)
        .where(inArray(paymentRefunds.transactionId, txIds)),
    ]);
    for (const row of postingRows) {
      externalIds.add(row.externalId);
    }
    for (const row of refundRows) {
      externalIds.add(row.id);
      if (row.providerRefundId) {
        externalIds.add(row.providerRefundId);
      }
    }
  }
  return { userIds, externalIds };
}
