/**
 * Expenses seeds
 * Expense reports of the demo studio's team in the states before posting:
 * draft, submitted, approved and refused.
 */

import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import {
  demoRecordId,
  findDemoCompany,
} from "@/companies/demo-company.repository";
import { demoEmployeeId } from "@/hr/demo-employees";

import { expenseLines, expenseReports } from "./db";
import { ExpensePaidBy, ExpenseReportStatus } from "./enum";
import { fromCents, lineTaxCents, sumLines, toCents } from "./shared/report";

type PaidBy = (typeof ExpensePaidBy)[keyof typeof ExpensePaidBy];

interface DemoLine {
  daysAgo: number;
  description: string;
  merchant: string;
  amount: number;
  taxRate: number;
  paidBy: PaidBy;
  projectKey?: string;
}

interface DemoReport {
  key: string;
  number: number;
  employee: string;
  title: string;
  status: (typeof ExpenseReportStatus)[keyof typeof ExpenseReportStatus];
  submittedDaysAgo: number | null;
  refusedReason?: string;
  lines: DemoLine[];
}

const REPORTS: DemoReport[] = [
  {
    key: "jonas-hamburg",
    number: 1,
    employee: "jonas",
    title: "Client visit Greenleaf, Leipzig",
    status: ExpenseReportStatus.APPROVED,
    submittedDaysAgo: 18,
    lines: [
      {
        daysAgo: 24,
        description: "Train Berlin - Leipzig and back",
        merchant: "Deutsche Bahn",
        amount: 89.8,
        taxRate: 7,
        paidBy: ExpensePaidBy.EMPLOYEE,
        projectKey: "greenleaf",
      },
      {
        daysAgo: 24,
        description: "Lunch with the Greenleaf marketing team",
        merchant: "Kaiserbad Leipzig",
        amount: 64.5,
        taxRate: 19,
        paidBy: ExpensePaidBy.EMPLOYEE,
        projectKey: "greenleaf",
      },
    ],
  },
  {
    key: "tobias-samples",
    number: 2,
    employee: "tobias",
    title: "Paper samples and test prints",
    status: ExpenseReportStatus.SUBMITTED,
    submittedDaysAgo: 3,
    lines: [
      {
        daysAgo: 6,
        description: "Paper sample books (3)",
        merchant: "Boesner Berlin",
        amount: 47.6,
        taxRate: 19,
        paidBy: ExpensePaidBy.EMPLOYEE,
      },
      {
        daysAgo: 5,
        description: "Express test prints for Mauerpark posters",
        merchant: "Copy Corner Kreuzberg",
        amount: 118,
        taxRate: 19,
        paidBy: ExpensePaidBy.COMPANY,
        projectKey: "mauerpark",
      },
    ],
  },
  {
    key: "mira-software",
    number: 3,
    employee: "mira",
    title: "Fonts for the Greenleaf labels",
    status: ExpenseReportStatus.SUBMITTED,
    submittedDaysAgo: 1,
    lines: [
      {
        daysAgo: 2,
        description: "Font licence, 2 weights, desktop + print",
        merchant: "Fontwerk Online",
        amount: 142.8,
        taxRate: 19,
        paidBy: ExpensePaidBy.EMPLOYEE,
        projectKey: "greenleaf",
      },
    ],
  },
  {
    key: "selin-taxi",
    number: 4,
    employee: "selin",
    title: "Late delivery to Theater am Ufer",
    status: ExpenseReportStatus.REFUSED,
    submittedDaysAgo: 28,
    refusedReason:
      "Please book the courier through Spreebote next time; the taxi is covered once as an exception on the next report.",
    lines: [
      {
        daysAgo: 30,
        description: "Taxi with brochure boxes",
        merchant: "Taxi Berlin",
        amount: 38.4,
        taxRate: 7,
        paidBy: ExpensePaidBy.EMPLOYEE,
        projectKey: "theater",
      },
    ],
  },
  {
    key: "lena-december",
    number: 5,
    employee: "lena",
    title: "December office costs",
    status: ExpenseReportStatus.DRAFT,
    submittedDaysAgo: null,
    lines: [
      {
        daysAgo: 4,
        description: "Coffee and milk for the studio",
        merchant: "Bio Company",
        amount: 31.25,
        taxRate: 7,
        paidBy: ExpensePaidBy.EMPLOYEE,
      },
      {
        daysAgo: 2,
        description: "Parking at the Mauerpark site visit",
        merchant: "Contipark",
        amount: 12,
        taxRate: 19,
        paidBy: ExpensePaidBy.EMPLOYEE,
        projectKey: "mauerpark",
      },
    ],
  },
];

function day(offsetDays: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

export async function dev(logger: EndpointLogger): Promise<void> {
  const company = await findDemoCompany();
  if (!company) {
    logger.warn("Expenses demo requires the demo company");
    return;
  }
  const companyId = company.id;
  const year = new Date().getUTCFullYear();

  for (const report of REPORTS) {
    const reportId = demoRecordId(companyId, `expense-report:${report.key}`);
    const lines = report.lines.map((line, index) => {
      const grossCents = toCents(line.amount);
      return {
        id: demoRecordId(reportId, `line:${index}`),
        reportId,
        expenseDate: day(-line.daysAgo),
        description: line.description,
        merchant: line.merchant,
        amount: line.amount.toFixed(2),
        taxRate: line.taxRate.toFixed(4),
        taxAmount: fromCents(lineTaxCents(grossCents, line.taxRate)).toFixed(2),
        paidBy: line.paidBy,
        projectId: line.projectKey
          ? demoRecordId(companyId, `project:${line.projectKey}`)
          : null,
        sortOrder: (index + 1) * 10,
      };
    });
    const totals = sumLines(lines);
    const submittedAt =
      report.submittedDaysAgo === null
        ? null
        : new Date(`${day(-report.submittedDaysAgo)}T09:30:00Z`);
    const decided =
      report.status === ExpenseReportStatus.APPROVED ||
      report.status === ExpenseReportStatus.REFUSED;
    const inserted = await db
      .insert(expenseReports)
      .values({
        id: reportId,
        companyId,
        employeeId: demoEmployeeId(companyId, report.employee),
        reportNumber: `EXP-${year}-${String(report.number).padStart(4, "0")}`,
        title: report.title,
        status: report.status,
        currency: "EUR",
        total: fromCents(totals.totalCents).toFixed(2),
        taxAmount: fromCents(totals.taxCents).toFixed(2),
        reimbursableTotal: fromCents(totals.reimbursableCents).toFixed(2),
        submittedAt,
        approvedByUserId:
          report.status === ExpenseReportStatus.APPROVED
            ? company.adminId
            : null,
        approvedAt: decided && submittedAt ? submittedAt : null,
        refusedReason: report.refusedReason ?? null,
        createdByUserId: company.adminId,
      })
      .onConflictDoNothing()
      .returning({ id: expenseReports.id });
    if (inserted.length > 0) {
      await db.insert(expenseLines).values(lines).onConflictDoNothing();
    }
  }
  logger.debug(`Seeded ${REPORTS.length} demo expense reports`);
}

export const priority = 18;
