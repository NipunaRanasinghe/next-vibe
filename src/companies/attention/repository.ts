/**
 * Workspace attention repository
 * Cheap COUNT/SUM queries over open work in one company (plus platform work
 * for platform admins). Each item is returned only when its count is above
 * zero and the viewer may open the tool it points at.
 */

import "server-only";

import {
  and,
  count,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { CreateApiEndpointAny } from "next-vibe/core/definition/endpoint-base";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { permissionsRegistry } from "next-vibe/core/permissions/registry";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { errorLogs } from "next-vibe/logger/error-monitor/db";
import { ErrorLogStatusFilter } from "next-vibe/logger/error-monitor/logs/enum";
import type { EndpointLogger } from "next-vibe/logger/types";
import type { Platform } from "next-vibe/platforms/platforms";

import { journalEntries } from "@/chart-of-accounts/db";
import { JournalEntryStatus } from "@/chart-of-accounts/enum";
import { companies, type CompanyMember } from "@/companies/db";
import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";
import { contacts } from "@/contact/db";
import { ContactStatus } from "@/contact/enum";
import { expenseReports } from "@/expenses/db";
import { ExpenseReportScope, ExpenseReportStatus } from "@/expenses/enum";
import { bankStatementLines } from "@/finance/bank/db";
import { getInvoiceOpenBalanceParts } from "@/finance/document-balance";
import {
  canManageCompanyDocuments,
  getDocumentCompanies,
} from "@/finance/document-company-scope";
import { supplierDocumentReviewItems } from "@/finance/supplier-evidence/review/db";
import { ReviewStatus } from "@/finance/supplier-evidence/review/enum";
import { hrEmployees } from "@/hr/db";
import { billMailboxReview } from "@/messenger/system-mailbox/bills/db";
import { paymentBills, paymentInvoices } from "@/payment/db";
import { BillStatus, InvoiceStatus } from "@/payment/enum";
import { OVERDUE_INVOICE_FILTER } from "@/payment/invoice/list/filters";
import { SubscriptionFocus } from "@/subscription/admin/list/enum";
import { subscriptions } from "@/subscription/db";
import { computeTaxCalendar, MIN_HORIZON_DAYS } from "@/tax/calendar/model";
import { filingHistoryColumns, statutoryFilings } from "@/tax/filings/db";
import { getCompanyTaxRegime } from "@/tax/regime/policy";

import type {
  AttentionItem,
  WorkspaceAttentionRequestOutput,
  WorkspaceAttentionResponseOutput,
} from "./definition";
import type { scopedTranslation } from "./i18n";

type AttentionT = ReturnType<typeof scopedTranslation.scopedT>["t"];
type TargetAlias = AttentionItem["alias"];

/** Lazy target definitions: the viewer must be allowed to open each tool. */
const TARGET_DEFINITIONS: Record<
  TargetAlias,
  () => Promise<CreateApiEndpointAny>
> = {
  "payment-invoice-list": async () =>
    (await import("@/payment/invoice/list/definition")).default.GET,
  "payment-bill-list": async () =>
    (await import("@/payment/bill/list/definition")).default.GET,
  "bank-statement-lines": async () =>
    (await import("@/finance/bank/list/definition")).default.GET,
  "supplier-document-review-inbox": async () =>
    (await import("@/finance/supplier-evidence/review/list/definition")).default
      .GET,
  "mail-bill-reviews": async () =>
    (await import("@/messenger/system-mailbox/bills/definition")).default.GET,
  "expense-reports": async () =>
    (await import("@/expenses/report/list/definition")).default.GET,
  "coa-journal-list": async () =>
    (await import("@/chart-of-accounts/journal/list/definition")).default.GET,
  "tax-calendar": async () =>
    (await import("@/tax/calendar/definition")).default.GET,
  "error-logs": async () =>
    (await import("next-vibe/logger/error-monitor/logs/definition")).default
      .GET,
  "support-tickets-admin": async () =>
    (await import("@/contact/tickets/admin/list/definition")).default.GET,
  "subscription-admin-list": async () =>
    (await import("@/subscription/admin/list/definition")).default.GET,
};

interface CurrencyTotal {
  currency: string;
  count: number;
  amount: number;
}

/** One count across currencies; the amount only when every row shares one currency. */
function foldCurrencies(
  rows: readonly CurrencyTotal[],
): Pick<AttentionItem, "amount" | "currency"> & { count: number } {
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  const [only] = rows;
  return rows.length === 1 && only
    ? { count: total, amount: only.amount, currency: only.currency }
    : { count: total };
}

function toTotals(
  rows: readonly { currency: string; count: number; amount: string }[],
): CurrencyTotal[] {
  return rows.map((row) => ({
    currency: row.currency,
    count: row.count,
    amount: Number(row.amount),
  }));
}

function startOfUtcDay(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

interface CompanyScope {
  companyId: string;
  role: CompanyMember["role"];
  userId: string;
  now: Date;
}

type Candidate = AttentionItem;

export async function companyCandidates({
  companyId,
  role,
  userId,
  now,
}: CompanyScope): Promise<Candidate[]> {
  const today = startOfUtcDay(now);
  const asOfDate = today.toISOString().slice(0, 10);
  const company = { companyId };
  const { payments, credits, paymentJoin, creditJoin, openAmount } =
    getInvoiceOpenBalanceParts(db, companyId);
  const reviewer = alias(hrEmployees, "attention_reviewer");
  const canManage = canManageCompanyDocuments(role);
  const expensesAdmin =
    role === CompanyMemberRole.OWNER || role === CompanyMemberRole.ADMIN;

  const [
    overdue,
    bills,
    [bank],
    [documents],
    [mailBills],
    [expenses],
    [drafts],
    regime,
    filings,
    countryRows,
  ] = await Promise.all([
    db
      .select({
        currency: paymentInvoices.currency,
        count: count(),
        amount: sql<string>`coalesce(sum(${openAmount}), 0)`,
      })
      .from(paymentInvoices)
      .leftJoin(payments, paymentJoin)
      .leftJoin(credits, creditJoin)
      .where(
        and(
          eq(paymentInvoices.companyId, companyId),
          eq(paymentInvoices.status, InvoiceStatus.OPEN),
          lt(paymentInvoices.dueDate, today),
          sql`${openAmount} > 0`,
        ),
      )
      .groupBy(paymentInvoices.currency),
    db
      .select({
        status: paymentBills.status,
        currency: paymentBills.currency,
        count: count(),
        amount: sql<string>`coalesce(sum(${paymentBills.total}), 0)`,
      })
      .from(paymentBills)
      .where(
        and(
          eq(paymentBills.companyId, companyId),
          or(
            eq(paymentBills.status, BillStatus.RECEIVED),
            and(
              eq(paymentBills.status, BillStatus.APPROVED),
              isNull(paymentBills.paidAt),
            ),
          ),
        ),
      )
      .groupBy(paymentBills.status, paymentBills.currency),
    db
      .select({ count: count() })
      .from(bankStatementLines)
      .where(
        and(
          eq(bankStatementLines.companyId, companyId),
          isNull(bankStatementLines.matchedJournalLineId),
          isNull(bankStatementLines.matchedAt),
        ),
      ),
    db
      .select({ count: count() })
      .from(supplierDocumentReviewItems)
      .where(
        and(
          eq(supplierDocumentReviewItems.companyId, companyId),
          eq(supplierDocumentReviewItems.status, ReviewStatus.PENDING_REVIEW),
        ),
      ),
    canManage
      ? db
          .select({ count: count() })
          .from(billMailboxReview)
          .where(
            and(
              eq(billMailboxReview.companyId, companyId),
              ne(billMailboxReview.status, "posted"),
            ),
          )
      : Promise.resolve([{ count: 0 }]),
    // Same rule as the expense list's "to approve" scope: submitted reports
    // of other people, all of them for OWNER/ADMIN, else only direct reports.
    db
      .select({ count: count() })
      .from(expenseReports)
      .innerJoin(hrEmployees, eq(hrEmployees.id, expenseReports.employeeId))
      .leftJoin(reviewer, eq(reviewer.id, hrEmployees.managerId))
      .where(
        and(
          eq(expenseReports.companyId, companyId),
          eq(expenseReports.status, ExpenseReportStatus.SUBMITTED),
          or(isNull(hrEmployees.userId), ne(hrEmployees.userId, userId)),
          expensesAdmin ? undefined : eq(reviewer.userId, userId),
        ),
      ),
    db
      .select({ count: count() })
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.companyId, companyId),
          eq(journalEntries.status, JournalEntryStatus.DRAFT),
        ),
      ),
    getCompanyTaxRegime(db, companyId, today),
    db
      .select({
        id: filingHistoryColumns.id,
        kind: filingHistoryColumns.kind,
        status: filingHistoryColumns.status,
        periodFrom: filingHistoryColumns.periodFrom,
        periodTo: filingHistoryColumns.periodTo,
        submittedOn: filingHistoryColumns.submittedOn,
        resolvedAt: filingHistoryColumns.resolvedAt,
        receiptReference: filingHistoryColumns.receiptReference,
        createdAt: filingHistoryColumns.createdAt,
      })
      .from(statutoryFilings)
      .where(eq(statutoryFilings.companyId, companyId)),
    db
      .select({ country: companies.country })
      .from(companies)
      .where(eq(companies.id, companyId))
      .limit(1),
  ]);

  const billsWith = (status: string): CurrencyTotal[] =>
    toTotals(bills.filter((row) => row.status === status));

  const tax = computeTaxCalendar({
    country: countryRows[0]?.country ?? null,
    taxRegime: regime.code,
    asOfDate,
    horizonDays: MIN_HORIZON_DAYS,
    filings,
  });
  const dueFilings = tax.obligations
    .filter(
      (obligation) =>
        obligation.status === "OVERDUE" || obligation.status === "DUE_SOON",
    )
    .toSorted((a, b) => a.dueDate.localeCompare(b.dueDate));

  const approvedBills = foldCurrencies(billsWith(BillStatus.APPROVED));
  const toApprove = foldCurrencies(billsWith(BillStatus.RECEIVED));
  return [
    {
      key: "overdueInvoices",
      ...foldCurrencies(toTotals(overdue)),
      alias: "payment-invoice-list",
      args: { ...company, status: OVERDUE_INVOICE_FILTER },
    },
    {
      key: "billsToApprove",
      count: toApprove.count,
      alias: "payment-bill-list",
      args: { ...company, status: BillStatus.RECEIVED },
    },
    {
      key: "billsToPay",
      ...approvedBills,
      alias: "payment-bill-list",
      args: { ...company, status: BillStatus.APPROVED },
    },
    {
      key: "bankLinesToBook",
      count: bank?.count ?? 0,
      alias: "bank-statement-lines",
      args: { ...company, status: "open" },
    },
    {
      key: "documentsToReview",
      count: documents?.count ?? 0,
      alias: "supplier-document-review-inbox",
      args: { ...company, status: ReviewStatus.PENDING_REVIEW },
    },
    {
      key: "mailBillsToReview",
      count: mailBills?.count ?? 0,
      alias: "mail-bill-reviews",
      args: company,
    },
    {
      key: "expenseReportsToApprove",
      count: expenses?.count ?? 0,
      alias: "expense-reports",
      args: { ...company, scope: ExpenseReportScope.TO_APPROVE },
    },
    {
      key: "draftJournalEntries",
      count: drafts?.count ?? 0,
      alias: "coa-journal-list",
      args: { ...company, status: JournalEntryStatus.DRAFT },
    },
    {
      key: "taxFilingsDue",
      count: dueFilings.length,
      dueDate: dueFilings[0]?.dueDate,
      alias: "tax-calendar",
      args: company,
    },
  ];
}

async function platformCandidates(now: Date): Promise<Candidate[]> {
  const ticketStatuses = [ContactStatus.NEW, ContactStatus.IN_PROGRESS];
  const [[errors], [tickets], [canceled]] = await Promise.all([
    db
      .select({ count: count() })
      .from(errorLogs)
      .where(eq(errorLogs.resolved, false)),
    db
      .select({ count: count() })
      .from(contacts)
      .where(inArray(contacts.status, ticketStatuses)),
    db
      .select({ count: count() })
      .from(subscriptions)
      .where(gte(subscriptions.canceledAt, startOfUtcDay(now))),
  ]);
  return [
    {
      key: "unresolvedErrors",
      count: errors?.count ?? 0,
      alias: "error-logs",
      args: { status: ErrorLogStatusFilter.ACTIVE },
    },
    {
      key: "openSupportTickets",
      count: tickets?.count ?? 0,
      alias: "support-tickets-admin",
      args: { status: ticketStatuses },
    },
    {
      key: "subscriptionsCanceledToday",
      count: canceled?.count ?? 0,
      alias: "subscription-admin-list",
      args: {
        searchFilters: { focus: SubscriptionFocus.CANCELED_RECENTLY },
      },
    },
  ];
}

export class WorkspaceAttentionRepository {
  static async getAttention(
    data: WorkspaceAttentionRequestOutput,
    user: JwtPrivatePayloadType,
    platform: Platform,
    t: AttentionT,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<WorkspaceAttentionResponseOutput>> {
    try {
      const now = new Date();
      const isPlatformAdmin =
        !user.isPublic && user.roles.includes(UserPermissionRole.ADMIN);

      const candidates = await getDocumentCompanies(user.id, data.companyId);
      const [company] = candidates;
      if (data.companyId && !company) {
        return fail({
          message: t("errors.forbidden.title"),
          errorType: ErrorResponseTypes.FORBIDDEN,
        });
      }
      const selected =
        company && (data.companyId || candidates.length === 1)
          ? company
          : undefined;

      let companyItems: Candidate[] = [];
      if (selected) {
        const member = await CompanyAuthRepository.requireMember(
          user.id,
          selected.id,
          null,
          logger,
          locale,
        );
        if (!member.success) {
          return member;
        }
        companyItems = await companyCandidates({
          companyId: selected.id,
          role: member.data.role,
          userId: user.id,
          now,
        });
      }
      const platformItems = isPlatformAdmin
        ? await platformCandidates(now)
        : [];

      const visible = await Promise.all(
        [...companyItems, ...platformItems].map(async (item) => {
          if (item.count <= 0) {
            return null;
          }
          const target = await TARGET_DEFINITIONS[item.alias]();
          return permissionsRegistry.validateEndpointAccess(
            target,
            user,
            platform,
          ).allowed
            ? item
            : null;
        }),
      );

      return success({
        selectedCompanyId: selected?.id ?? null,
        selectedCompanyName: selected?.name ?? null,
        items: visible.filter((item): item is AttentionItem => item !== null),
      });
    } catch (error) {
      logger.error("Error loading workspace attention", parseError(error));
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
