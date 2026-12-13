/**
 * Contract access, numbering, reads, profitability and price checks shared by
 * the contract endpoints, the expiry cron and the audit scan.
 */

import "server-only";

import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  lte,
  ne,
  or,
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
import { users } from "next-vibe/identity/user/db";
import type { EndpointLogger } from "next-vibe/logger/types";

import { companies } from "@/companies/db";
import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";
import { contactPartners } from "@/contacts/db";
import {
  paymentBillLines,
  paymentBills,
  paymentInvoiceLines,
  paymentInvoices,
} from "@/payment/db";
import { BillStatus, InvoiceStatus } from "@/payment/enum";
import { projects } from "@/projects/db";
import {
  earnedInvoiceRevenue,
  figuresFor,
  money,
  projectFigures,
  projectInvoiceIds,
} from "@/projects/shared/billing";

import {
  type Contract,
  contractDocuments,
  contractMilestones,
  contractPriceLines,
  contractRevisions,
  contracts,
  type ContractSnapshot,
} from "./db";
import {
  ContractDocumentType,
  type ContractDocumentTypeValue,
  ContractKind,
  type ContractKindValue,
  ContractStatus,
  type ContractStatusValue,
  DocumentState,
  type DocumentStateValue,
  ExpiryState,
  type ExpiryStateValue,
  MilestoneStatus,
} from "./enum";
import type {
  ContractHeader,
  ContractProfitability,
  MilestoneRow,
  PriceDifferenceRow,
} from "./fields";
import { type ContractsTranslationKey, scopedTranslation } from "./i18n";
import { comparePrices, expiryFacts, isoToday } from "./logic";

export type ContractTransaction = Parameters<
  Parameters<typeof db.transaction>[0]
>[0];
type Reader = Pick<typeof db, "select" | "selectDistinct">;
type MemberRole = (typeof CompanyMemberRole)[keyof typeof CompanyMemberRole];

export interface ContractCompany {
  id: string;
  currency: string;
  country: string | null;
  role: MemberRole;
  /** Members and above draft contracts, record milestones, link documents. */
  canManage: boolean;
  /** Owners and admins sign, renew and terminate. */
  canSign: boolean;
}

export function canManageContracts(role: string): boolean {
  return role !== CompanyMemberRole.VIEWER;
}

export function canSignContracts(role: string): boolean {
  return role === CompanyMemberRole.OWNER || role === CompanyMemberRole.ADMIN;
}

export function contractFail<T>(
  locale: CountryLanguage,
  key: ContractsTranslationKey,
  errorType: (typeof ErrorResponseTypes)[keyof typeof ErrorResponseTypes],
): ResponseType<T> {
  const { t } = scopedTranslation.scopedT(locale);
  return fail({ message: t(key), errorType });
}

/** Active membership with at least `minimumRole`, plus the company basics. */
export async function contractCompany(
  userId: string,
  companyId: string,
  minimumRole: MemberRole,
  logger: EndpointLogger,
  locale: CountryLanguage,
  client: Pick<typeof db, "select"> = db,
): Promise<ResponseType<ContractCompany>> {
  const member = await CompanyAuthRepository.requireMember(
    userId,
    companyId,
    minimumRole,
    logger,
    locale,
    client,
  );
  if (!member.success) {
    return member;
  }
  const [company] = await client
    .select({
      id: companies.id,
      currency: companies.currency,
      country: companies.country,
    })
    .from(companies)
    .where(and(eq(companies.id, companyId), eq(companies.isActive, true)))
    .limit(1);
  if (!company) {
    return contractFail(
      locale,
      "errors.forbidden.description",
      ErrorResponseTypes.FORBIDDEN,
    );
  }
  return success({
    id: company.id,
    currency: (company.currency ?? "EUR").toUpperCase(),
    country: company.country ?? null,
    role: member.data.role,
    canManage: canManageContracts(member.data.role),
    canSign: canSignContracts(member.data.role),
  });
}

/** The contract plus the caller's access to its company. */
export async function contractAccess(
  contractId: string,
  userId: string,
  minimumRole: MemberRole,
  logger: EndpointLogger,
  locale: CountryLanguage,
  client: Pick<typeof db, "select"> = db,
): Promise<ResponseType<{ contract: Contract; company: ContractCompany }>> {
  const [contract] = await client
    .select()
    .from(contracts)
    .where(eq(contracts.id, contractId))
    .limit(1);
  if (!contract) {
    return contractFail(
      locale,
      "errors.notFound.description",
      ErrorResponseTypes.NOT_FOUND,
    );
  }
  const company = await contractCompany(
    userId,
    contract.companyId,
    minimumRole,
    logger,
    locale,
    client,
  );
  if (!company.success) {
    // Do not reveal contracts of other companies.
    return contractFail(
      locale,
      "errors.notFound.description",
      ErrorResponseTypes.NOT_FOUND,
    );
  }
  return success({ contract, company: company.data });
}

/** Serialize numbering per company inside a write transaction. */
export async function lockCompany(
  tx: ContractTransaction,
  companyId: string,
): Promise<void> {
  await tx
    .select({ id: companies.id })
    .from(companies)
    .where(eq(companies.id, companyId))
    .for("update");
}

/** Next contract number (CT-YYYY-NNNN); lock the company first. */
export async function nextContractNumber(
  tx: ContractTransaction,
  companyId: string,
): Promise<string> {
  const year = new Date().getUTCFullYear();
  const [row] = await tx
    .select({
      next: sql<number>`coalesce(max(substring(${contracts.contractNumber} from ${`^CT-${year}-([0-9]+)$`})::integer), 0) + 1`.mapWith(
        Number,
      ),
    })
    .from(contracts)
    .where(eq(contracts.companyId, companyId));
  return `CT-${year}-${String(row?.next ?? 1).padStart(4, "0")}`;
}

/** The partner exists in the company and is active. */
export async function partnerInCompany(
  client: Pick<typeof db, "select">,
  companyId: string,
  partnerId: string,
): Promise<boolean> {
  const [row] = await client
    .select({ id: contactPartners.id })
    .from(contactPartners)
    .where(
      and(
        eq(contactPartners.id, partnerId),
        eq(contactPartners.companyId, companyId),
        eq(contactPartners.isActive, true),
      ),
    )
    .limit(1);
  return Boolean(row);
}

export async function projectInCompany(
  client: Pick<typeof db, "select">,
  companyId: string,
  projectId: string,
): Promise<boolean> {
  const [row] = await client
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.companyId, companyId)))
    .limit(1);
  return Boolean(row);
}

export interface ContractFilter {
  kind?: ContractKindValue;
  status?: ContractStatusValue;
  partnerId?: string;
  contractIds?: readonly string[];
}

export function expiryOf(
  contract: Pick<
    Contract,
    "status" | "endDate" | "noticeDays" | "reminderDays"
  >,
  today: string,
): {
  state: ExpiryStateValue;
  noticeDeadline: string | null;
  daysToNotice: number | null;
} {
  if (contract.status === ContractStatus.DRAFT) {
    const facts = expiryFacts(contract, today);
    return {
      state: contract.endDate ? ExpiryState.RUNNING : ExpiryState.OPEN_ENDED,
      noticeDeadline: facts.noticeDeadline,
      daysToNotice: null,
    };
  }
  const facts = expiryFacts(contract, today);
  return {
    state: facts.state,
    noticeDeadline: facts.noticeDeadline,
    daysToNotice: facts.state === ExpiryState.ENDED ? null : facts.daysToNotice,
  };
}

export async function loadContractHeaders(
  client: Pick<typeof db, "select">,
  companyId: string,
  filter: ContractFilter,
  today: string = isoToday(),
): Promise<ContractHeader[]> {
  const rows = await client
    .select({
      contract: contracts,
      partnerName: contactPartners.name,
      projectName: projects.name,
    })
    .from(contracts)
    .innerJoin(contactPartners, eq(contactPartners.id, contracts.partnerId))
    .leftJoin(projects, eq(projects.id, contracts.projectId))
    .where(
      and(
        eq(contracts.companyId, companyId),
        filter.kind ? eq(contracts.kind, filter.kind) : undefined,
        filter.status ? eq(contracts.status, filter.status) : undefined,
        filter.partnerId
          ? eq(contracts.partnerId, filter.partnerId)
          : undefined,
        filter.contractIds
          ? inArray(contracts.id, [...filter.contractIds])
          : undefined,
      ),
    )
    .orderBy(asc(contracts.endDate), desc(contracts.createdAt));
  return rows.map(({ contract, partnerName, projectName }) => {
    const expiry = expiryOf(contract, today);
    return {
      id: contract.id,
      contractNumber: contract.contractNumber,
      title: contract.title,
      kind: contract.kind,
      status: contract.status,
      partnerId: contract.partnerId,
      partnerName,
      projectId: contract.projectId,
      projectName: projectName ?? null,
      startDate: contract.startDate,
      endDate: contract.endDate,
      noticeDeadline: expiry.noticeDeadline,
      expiry: expiry.state,
      daysToNotice: expiry.daysToNotice,
      autoRenew: contract.autoRenew,
      currency: contract.currency,
      totalValue: contract.totalValue,
      version: contract.version,
    };
  });
}

export async function loadPriceLines(
  client: Pick<typeof db, "select">,
  contractIds: readonly string[],
): Promise<(typeof contractPriceLines.$inferSelect)[]> {
  if (contractIds.length === 0) {
    return [];
  }
  return await client
    .select()
    .from(contractPriceLines)
    .where(inArray(contractPriceLines.contractId, [...contractIds]))
    .orderBy(asc(contractPriceLines.sortOrder));
}

export async function loadMilestones(
  client: Pick<typeof db, "select">,
  contractId: string,
  kind: ContractKindValue,
  today: string = isoToday(),
): Promise<MilestoneRow[]> {
  const rows = await client
    .select({
      milestone: contractMilestones,
      completedBy: users.privateName,
    })
    .from(contractMilestones)
    .leftJoin(users, eq(users.id, contractMilestones.completedByUserId))
    .where(eq(contractMilestones.contractId, contractId))
    .orderBy(
      asc(contractMilestones.sortOrder),
      asc(contractMilestones.dueDate),
    );
  const documentIds = rows.flatMap((row) =>
    row.milestone.documentId ? [row.milestone.documentId] : [],
  );
  const numbers = new Map<string, string | null>();
  if (documentIds.length > 0) {
    if (kind === ContractKind.CUSTOMER) {
      for (const doc of await client
        .select({
          id: paymentInvoices.id,
          number: paymentInvoices.invoiceNumber,
        })
        .from(paymentInvoices)
        .where(inArray(paymentInvoices.id, documentIds))) {
        numbers.set(doc.id, doc.number);
      }
    } else {
      for (const doc of await client
        .select({ id: paymentBills.id, number: paymentBills.billNumber })
        .from(paymentBills)
        .where(inArray(paymentBills.id, documentIds))) {
        numbers.set(doc.id, doc.number);
      }
    }
  }
  return rows.map(({ milestone, completedBy }) => ({
    id: milestone.id,
    title: milestone.title,
    dueDate: milestone.dueDate,
    amount: milestone.amount,
    status: milestone.status,
    overdue:
      milestone.status === MilestoneStatus.OPEN &&
      milestone.dueDate !== null &&
      milestone.dueDate < today,
    completedAt: milestone.completedAt
      ? milestone.completedAt.toISOString()
      : null,
    completedBy: completedBy ?? null,
    documentId: milestone.documentId,
    documentNumber: milestone.documentId
      ? (numbers.get(milestone.documentId) ?? null)
      : null,
    note: milestone.note,
  }));
}

function invoiceState(status: string): DocumentStateValue {
  switch (status) {
    case InvoiceStatus.DRAFT:
      return DocumentState.DRAFT;
    case InvoiceStatus.PAID:
      return DocumentState.PAID;
    case InvoiceStatus.OPEN:
      return DocumentState.OPEN;
    default:
      return DocumentState.CANCELLED;
  }
}

function billState(status: string): DocumentStateValue {
  switch (status) {
    case BillStatus.DRAFT:
      return DocumentState.DRAFT;
    case BillStatus.PAID:
      return DocumentState.PAID;
    case BillStatus.DISPUTED:
      return DocumentState.DISPUTED;
    case BillStatus.VOIDED:
      return DocumentState.CANCELLED;
    default:
      return DocumentState.OPEN;
  }
}

export interface LinkedDocument {
  documentType: ContractDocumentTypeValue;
  documentId: string;
  number: string | null;
  date: string | null;
  state: DocumentStateValue;
  currency: string;
  total: string;
}

export async function loadLinkedDocuments(
  client: Pick<typeof db, "select">,
  contractId: string,
): Promise<LinkedDocument[]> {
  const links = await client
    .select({
      documentType: contractDocuments.documentType,
      documentId: contractDocuments.documentId,
    })
    .from(contractDocuments)
    .where(eq(contractDocuments.contractId, contractId));
  const invoiceIds = links
    .filter((link) => link.documentType === ContractDocumentType.INVOICE)
    .map((link) => link.documentId);
  const billIds = links
    .filter((link) => link.documentType === ContractDocumentType.BILL)
    .map((link) => link.documentId);
  const documents: LinkedDocument[] = [];
  if (invoiceIds.length > 0) {
    for (const row of await client
      .select({
        id: paymentInvoices.id,
        number: paymentInvoices.invoiceNumber,
        date: paymentInvoices.invoiceDate,
        status: paymentInvoices.status,
        currency: paymentInvoices.currency,
        total: paymentInvoices.amount,
      })
      .from(paymentInvoices)
      .where(inArray(paymentInvoices.id, invoiceIds))) {
      documents.push({
        documentType: ContractDocumentType.INVOICE,
        documentId: row.id,
        number: row.number,
        date: row.date ?? null,
        state: invoiceState(row.status),
        currency: row.currency,
        total: row.total,
      });
    }
  }
  if (billIds.length > 0) {
    for (const row of await client
      .select({
        id: paymentBills.id,
        number: paymentBills.billNumber,
        date: paymentBills.billDate,
        status: paymentBills.status,
        currency: paymentBills.currency,
        total: paymentBills.total,
      })
      .from(paymentBills)
      .where(inArray(paymentBills.id, billIds))) {
      documents.push({
        documentType: ContractDocumentType.BILL,
        documentId: row.id,
        number: row.number,
        date: row.date.toISOString().slice(0, 10),
        state: billState(row.status),
        currency: row.currency,
        total: money(row.total).toFixed(2),
      });
    }
  }
  return documents.toSorted((a, b) =>
    (b.date ?? "").localeCompare(a.date ?? ""),
  );
}

/** Snapshot of the current terms, stored before a change. */
export async function snapshotOf(
  client: Pick<typeof db, "select">,
  contract: Contract,
): Promise<ContractSnapshot> {
  const prices = await loadPriceLines(client, [contract.id]);
  return {
    status: contract.status,
    startDate: contract.startDate,
    endDate: contract.endDate,
    noticeDays: contract.noticeDays,
    autoRenew: contract.autoRenew,
    renewalMonths: contract.renewalMonths,
    totalValue: contract.totalValue,
    priceTolerancePercent: contract.priceTolerancePercent,
    terms: contract.terms,
    prices: prices.map((price) => ({
      description: price.description,
      productId: price.productId,
      unitPrice: price.unitPrice,
    })),
  };
}

/** Revision events, stored as stable keys. */
export const RevisionEvent = {
  CREATED: "revisions.created",
  ACTIVATED: "revisions.activated",
  TERMS_CHANGED: "revisions.termsChanged",
  RENEWED: "revisions.renewed",
  AUTO_RENEWED: "revisions.autoRenewed",
  EXPIRED: "revisions.expired",
  TERMINATED: "revisions.terminated",
} as const satisfies Record<string, ContractsTranslationKey>;
export type RevisionEventValue =
  (typeof RevisionEvent)[keyof typeof RevisionEvent];

export function isRevisionEvent(value: string): value is RevisionEventValue {
  return Object.values(RevisionEvent).some((event) => event === value);
}

export async function writeRevision(
  tx: ContractTransaction,
  contract: Contract,
  event: RevisionEventValue,
  userId: string | null,
  note: string | null,
): Promise<void> {
  await tx.insert(contractRevisions).values({
    contractId: contract.id,
    version: contract.version,
    event,
    snapshot: await snapshotOf(tx, contract),
    note,
    changedByUserId: userId,
  });
}

/** Net and rate (to the company currency) of each bill. */
async function billCost(
  reader: Reader,
  companyId: string,
  currency: string,
  billIds: readonly string[],
): Promise<{ cost: number; unconverted: number }> {
  if (billIds.length === 0) {
    return { cost: 0, unconverted: 0 };
  }
  const rows = await reader
    .select({
      net: paymentBills.subtotal,
      rate: sql<
        string | null
      >`case when payment_bills.currency = ${currency} then 1 else (select max(j.exchange_rate) from journal_entry_lines j where j.journal_entry_id = payment_bills.journal_entry_id) end`,
    })
    .from(paymentBills)
    .where(
      and(
        eq(paymentBills.companyId, companyId),
        inArray(paymentBills.id, [...billIds]),
        inArray(paymentBills.status, [
          BillStatus.RECEIVED,
          BillStatus.APPROVED,
          BillStatus.PAID,
        ]),
      ),
    );
  let cost = 0;
  let unconverted = 0;
  for (const row of rows) {
    if (row.rate === null) {
      unconverted += 1;
      continue;
    }
    cost += row.net * Number(row.rate);
  }
  return { cost: money(cost), unconverted };
}

/**
 * Revenue, cost and margin of one contract in the company currency.
 * Revenue: earned invoices linked to the contract plus, with a project, the
 * project's invoices (the project profitability rules: open and paid only,
 * credit notes subtracted, booked exchange rate). Cost: linked supplier bills
 * (received, approved, paid) plus the project's logged labour cost.
 */
export async function contractProfitability(
  reader: Reader,
  contract: Pick<
    Contract,
    "id" | "companyId" | "kind" | "projectId" | "totalValue" | "currency"
  >,
  companyCurrency: string,
): Promise<ContractProfitability> {
  const links = await reader
    .select({
      documentType: contractDocuments.documentType,
      documentId: contractDocuments.documentId,
    })
    .from(contractDocuments)
    .where(eq(contractDocuments.contractId, contract.id));
  const invoiceIds = new Set(
    links
      .filter((link) => link.documentType === ContractDocumentType.INVOICE)
      .map((link) => link.documentId),
  );
  const billIds = links
    .filter((link) => link.documentType === ContractDocumentType.BILL)
    .map((link) => link.documentId);
  let labourCost = 0;
  let labourHoursWithoutCost = 0;
  if (contract.projectId) {
    for (const id of await projectInvoiceIds(
      reader,
      contract.companyId,
      contract.projectId,
    )) {
      invoiceIds.add(id);
    }
    const figures = figuresFor(
      await projectFigures(reader, contract.companyId, [contract.projectId]),
      contract.projectId,
    );
    labourCost = figures.costAmount;
    labourHoursWithoutCost = figures.costUnknownHours;
  }
  const revenue = await earnedInvoiceRevenue(
    reader,
    contract.companyId,
    companyCurrency,
    [...invoiceIds],
  );
  const bills = await billCost(
    reader,
    contract.companyId,
    companyCurrency,
    billIds,
  );
  const totalCost = money(bills.cost + labourCost);
  const margin = money(revenue.revenue - totalCost);
  const agreed =
    contract.kind === ContractKind.CUSTOMER &&
    contract.totalValue !== null &&
    contract.currency === companyCurrency
      ? Number(contract.totalValue)
      : null;
  return {
    currency: companyCurrency,
    revenue: revenue.revenue,
    billCost: bills.cost,
    labourCost,
    totalCost,
    margin,
    marginRate:
      revenue.revenue > 0
        ? Math.round((margin / revenue.revenue) * 10_000) / 10_000
        : null,
    remainingValue: agreed === null ? null : money(agreed - revenue.revenue),
    unconvertedDocuments: revenue.unconvertedDocuments + bills.unconverted,
    labourHoursWithoutCost,
  };
}

export interface PriceCheckFilter {
  contractId?: string;
  kind?: ContractKindValue;
  /** ISO day, inclusive: only documents dated in this window. */
  from?: string;
  to?: string;
}

interface CandidateDocument {
  documentType: ContractDocumentTypeValue;
  id: string;
  number: string | null;
  date: string;
  currency: string;
  partnerId: string | null;
}

/**
 * Price differences between agreed contract prices and the invoices or bills
 * of the contract. Documents counted: those linked to the contract and the
 * partner's other documents dated inside the contract term (the agreed
 * prices apply to them too). Void, voided and other-currency documents are
 * skipped; prices are compared in the contract currency.
 */
export async function priceDifferences(
  reader: Reader,
  companyId: string,
  filter: PriceCheckFilter,
): Promise<PriceDifferenceRow[]> {
  const rows = await reader
    .select({ contract: contracts, partnerName: contactPartners.name })
    .from(contracts)
    .innerJoin(contactPartners, eq(contactPartners.id, contracts.partnerId))
    .where(
      and(
        eq(contracts.companyId, companyId),
        ne(contracts.status, ContractStatus.DRAFT),
        filter.contractId ? eq(contracts.id, filter.contractId) : undefined,
        filter.kind ? eq(contracts.kind, filter.kind) : undefined,
      ),
    );
  if (rows.length === 0) {
    return [];
  }
  const prices = await loadPriceLines(
    reader,
    rows.map((row) => row.contract.id),
  );
  const differences: PriceDifferenceRow[] = [];
  for (const { contract, partnerName } of rows) {
    const agreed = prices
      .filter((price) => price.contractId === contract.id)
      .map((price) => ({
        productId: price.productId,
        description: price.description,
        unitPrice: Number(price.unitPrice),
      }));
    if (agreed.length === 0) {
      continue;
    }
    const links = await reader
      .select({ documentId: contractDocuments.documentId })
      .from(contractDocuments)
      .where(eq(contractDocuments.contractId, contract.id));
    const linkedIds = links.map((link) => link.documentId);
    const termEnd = contract.terminatedAt
      ? contract.terminatedAt.toISOString().slice(0, 10)
      : contract.endDate;
    const from =
      filter.from && filter.from > contract.startDate
        ? filter.from
        : contract.startDate;
    const to =
      filter.to && (!termEnd || filter.to < termEnd) ? filter.to : termEnd;
    const documents = await candidateDocuments(reader, contract, {
      linkedIds,
      from,
      to,
      windowFrom: filter.from,
      windowTo: filter.to,
    });
    if (documents.length === 0) {
      continue;
    }
    const lines = await documentLines(
      reader,
      contract.kind,
      documents.map((doc) => doc.id),
    );
    for (const doc of documents) {
      const found = comparePrices(
        agreed,
        lines.filter((line) => line.documentId === doc.id),
        Number(contract.priceTolerancePercent),
      );
      for (const difference of found) {
        differences.push({
          contractId: contract.id,
          contractNumber: contract.contractNumber,
          kind: contract.kind,
          partnerName,
          documentType: doc.documentType,
          documentId: doc.id,
          documentNumber: doc.number,
          documentDate: doc.date,
          linked: linkedIds.includes(doc.id),
          ...difference,
          currency: contract.currency,
        });
      }
    }
  }
  return differences.toSorted(
    (a, b) => Math.abs(b.impact) - Math.abs(a.impact),
  );
}

async function candidateDocuments(
  reader: Reader,
  contract: Contract,
  scope: {
    linkedIds: readonly string[];
    from: string;
    to: string | null;
    windowFrom?: string;
    windowTo?: string;
  },
): Promise<CandidateDocument[]> {
  const linked = scope.linkedIds.length > 0 ? [...scope.linkedIds] : null;
  if (contract.kind === ContractKind.CUSTOMER) {
    const inTerm = and(
      eq(paymentInvoices.partnerId, contract.partnerId),
      gte(paymentInvoices.invoiceDate, scope.from),
      scope.to ? lte(paymentInvoices.invoiceDate, scope.to) : undefined,
      // A document linked to another contract follows that contract.
      sql`not exists (select 1 from ${contractDocuments} where ${contractDocuments.documentId} = ${paymentInvoices.id} and ${contractDocuments.contractId} <> ${contract.id})`,
    );
    const rows = await reader
      .select({
        id: paymentInvoices.id,
        number: paymentInvoices.invoiceNumber,
        date: paymentInvoices.invoiceDate,
        currency: paymentInvoices.currency,
        partnerId: paymentInvoices.partnerId,
      })
      .from(paymentInvoices)
      .where(
        and(
          eq(paymentInvoices.companyId, contract.companyId),
          ne(paymentInvoices.status, InvoiceStatus.VOID),
          sql`${paymentInvoices.currency} = ${contract.currency}`,
          // Credit notes carry negative lines: not a price.
          sql`coalesce(${paymentInvoices.metadata}->>'originalInvoiceId', '') = ''`,
          linked ? or(inArray(paymentInvoices.id, linked), inTerm) : inTerm,
          scope.windowFrom
            ? gte(paymentInvoices.invoiceDate, scope.windowFrom)
            : undefined,
          scope.windowTo
            ? lte(paymentInvoices.invoiceDate, scope.windowTo)
            : undefined,
        ),
      );
    return rows.map((row) => ({
      documentType: ContractDocumentType.INVOICE,
      id: row.id,
      number: row.number,
      date: row.date ?? "",
      currency: row.currency,
      partnerId: row.partnerId,
    }));
  }
  const fromTs = new Date(`${scope.from}T00:00:00.000Z`);
  const toTs = scope.to ? new Date(`${scope.to}T23:59:59.999Z`) : null;
  const inTerm = and(
    eq(paymentBills.vendorId, contract.partnerId),
    gte(paymentBills.billDate, fromTs),
    toTs ? lte(paymentBills.billDate, toTs) : undefined,
    sql`not exists (select 1 from ${contractDocuments} where ${contractDocuments.documentId} = ${paymentBills.id} and ${contractDocuments.contractId} <> ${contract.id})`,
  );
  const rows = await reader
    .select({
      id: paymentBills.id,
      number: paymentBills.billNumber,
      date: paymentBills.billDate,
      currency: paymentBills.currency,
      partnerId: paymentBills.vendorId,
    })
    .from(paymentBills)
    .where(
      and(
        eq(paymentBills.companyId, contract.companyId),
        ne(paymentBills.status, BillStatus.VOIDED),
        sql`${paymentBills.currency} = ${contract.currency}`,
        linked ? or(inArray(paymentBills.id, linked), inTerm) : inTerm,
        scope.windowFrom
          ? gte(
              paymentBills.billDate,
              new Date(`${scope.windowFrom}T00:00:00.000Z`),
            )
          : undefined,
        scope.windowTo
          ? lte(
              paymentBills.billDate,
              new Date(`${scope.windowTo}T23:59:59.999Z`),
            )
          : undefined,
      ),
    );
  return rows.map((row) => ({
    documentType: ContractDocumentType.BILL,
    id: row.id,
    number: row.number,
    date: row.date.toISOString().slice(0, 10),
    currency: row.currency,
    partnerId: row.partnerId,
  }));
}

async function documentLines(
  reader: Reader,
  kind: ContractKindValue,
  documentIds: readonly string[],
): Promise<
  {
    documentId: string;
    lineId: string;
    productId: string | null;
    description: string;
    quantity: number;
    unitPrice: number;
  }[]
> {
  if (kind === ContractKind.CUSTOMER) {
    const rows = await reader
      .select({
        documentId: paymentInvoiceLines.invoiceId,
        lineId: paymentInvoiceLines.id,
        productId: paymentInvoiceLines.productId,
        description: paymentInvoiceLines.description,
        quantity: paymentInvoiceLines.quantity,
        unitPrice: paymentInvoiceLines.unitPrice,
      })
      .from(paymentInvoiceLines)
      .where(inArray(paymentInvoiceLines.invoiceId, [...documentIds]));
    return rows.map((row) => ({
      ...row,
      quantity: row.quantity,
      unitPrice: row.unitPrice,
    }));
  }
  const rows = await reader
    .select({
      documentId: paymentBillLines.billId,
      lineId: paymentBillLines.id,
      productId: paymentBillLines.productId,
      description: paymentBillLines.description,
      quantity: paymentBillLines.quantity,
      unitPrice: paymentBillLines.unitPrice,
    })
    .from(paymentBillLines)
    .where(inArray(paymentBillLines.billId, [...documentIds]));
  return rows.map((row) => ({
    ...row,
    quantity: row.quantity,
    unitPrice: row.unitPrice,
  }));
}
