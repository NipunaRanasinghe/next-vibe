/**
 * HR seeds
 * The demo studio's team: three departments, six employees (the demo user is
 * the studio lead), paid leave allocations and time off requests in every state.
 */

import { eq } from "drizzle-orm";
import { db } from "next-vibe/database";
import { users } from "next-vibe/identity/user/db";
import type { EndpointLogger } from "next-vibe/logger/types";

import {
  demoRecordId,
  findDemoCompany,
} from "@/companies/demo-company.repository";
import { DEV_SEED_DEMO_USER_EMAIL } from "@/user/dev-seed-users";

import {
  hrDepartments,
  hrEmployees,
  hrTimeOffAllocations,
  hrTimeOffRequests,
  hrTimeOffTypes,
} from "./db";
import { demoEmployeeId } from "./demo-employees";
import { EmploymentType, TimeOffRequestStatus } from "./enum";
import { ensureDefaultTimeOffTypes } from "./shared/time-off";

const DEPARTMENTS = [
  {
    key: "office",
    name: "Management & Office",
    code: "OFFICE",
    managerKey: "lena",
  },
  { key: "design", name: "Design", code: "DESIGN", managerKey: "jonas" },
  {
    key: "production",
    name: "Print Production",
    code: "PRINT",
    managerKey: "tobias",
  },
] as const;

type DepartmentKey = (typeof DEPARTMENTS)[number]["key"];

interface DemoEmployee {
  key: string;
  name: string;
  number: string;
  jobTitle: string;
  department: DepartmentKey;
  employmentType: (typeof EmploymentType)[keyof typeof EmploymentType];
  weeklyHours: number;
  hourlyCost: number;
  startDate: string;
  managerKey: string | null;
  isDemoUser?: boolean;
}

const DEMO_EMPLOYEES: DemoEmployee[] = [
  {
    key: "lena",
    name: "Lena Hoffmann",
    number: "E-001",
    jobTitle: "Studio Lead",
    department: "office",
    employmentType: EmploymentType.FULL_TIME,
    weeklyHours: 40,
    hourlyCost: 48,
    startDate: "2021-03-01",
    managerKey: null,
    isDemoUser: true,
  },
  {
    key: "jonas",
    name: "Jonas Weber",
    number: "E-002",
    jobTitle: "Senior Designer",
    department: "design",
    employmentType: EmploymentType.FULL_TIME,
    weeklyHours: 40,
    hourlyCost: 42,
    startDate: "2021-09-15",
    managerKey: "lena",
  },
  {
    key: "mira",
    name: "Mira Schulz",
    number: "E-003",
    jobTitle: "Designer",
    department: "design",
    employmentType: EmploymentType.PART_TIME,
    weeklyHours: 30,
    hourlyCost: 34,
    startDate: "2023-02-01",
    managerKey: "jonas",
  },
  {
    key: "tobias",
    name: "Tobias Krüger",
    number: "E-004",
    jobTitle: "Production Lead",
    department: "production",
    employmentType: EmploymentType.FULL_TIME,
    weeklyHours: 40,
    hourlyCost: 38,
    startDate: "2022-01-10",
    managerKey: "lena",
  },
  {
    key: "selin",
    name: "Selin Aydın",
    number: "E-005",
    jobTitle: "Print Technician",
    department: "production",
    employmentType: EmploymentType.FULL_TIME,
    weeklyHours: 38,
    hourlyCost: 31,
    startDate: "2024-04-01",
    managerKey: "tobias",
  },
  {
    key: "paul",
    name: "Paul Neumann",
    number: "E-006",
    jobTitle: "Office & Accounting",
    department: "office",
    employmentType: EmploymentType.PART_TIME,
    weeklyHours: 20,
    hourlyCost: 29,
    startDate: "2024-10-01",
    managerKey: "lena",
  },
];

function day(offsetDays: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

/** Working days (Mon-Fri) between two ISO days, both included. */
function workingDays(start: string, end: string): number {
  const first = Date.parse(`${start}T00:00:00Z`);
  const days = Math.round((Date.parse(`${end}T00:00:00Z`) - first) / 86400000);
  let total = 0;
  for (let offset = 0; offset <= days; offset += 1) {
    const weekday = new Date(first + offset * 86400000).getUTCDay();
    if (weekday !== 0 && weekday !== 6) {
      total += 1;
    }
  }
  return total;
}

export async function dev(logger: EndpointLogger): Promise<void> {
  const company = await findDemoCompany();
  if (!company) {
    logger.warn("HR demo requires the demo company");
    return;
  }
  const companyId = company.id;
  const [demoUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, DEV_SEED_DEMO_USER_EMAIL))
    .limit(1);

  for (const department of DEPARTMENTS) {
    await db
      .insert(hrDepartments)
      .values({
        id: demoRecordId(companyId, `department:${department.key}`),
        companyId,
        name: department.name,
        code: department.code,
      })
      .onConflictDoNothing();
  }

  for (const employee of DEMO_EMPLOYEES) {
    await db
      .insert(hrEmployees)
      .values({
        id: demoEmployeeId(companyId, employee.key),
        companyId,
        userId: employee.isDemoUser ? (demoUser?.id ?? null) : null,
        name: employee.name,
        employeeNumber: employee.number,
        jobTitle: employee.jobTitle,
        workEmail: `${employee.key}@studio-demo.example`,
        departmentId: demoRecordId(
          companyId,
          `department:${employee.department}`,
        ),
        managerId: employee.managerKey
          ? demoEmployeeId(companyId, employee.managerKey)
          : null,
        employmentType: employee.employmentType,
        weeklyHours: employee.weeklyHours.toFixed(2),
        hourlyCost: employee.hourlyCost.toFixed(4),
        startDate: employee.startDate,
        country: "DE",
      })
      .onConflictDoNothing();
  }

  for (const department of DEPARTMENTS) {
    await db
      .update(hrDepartments)
      .set({
        managerEmployeeId: demoEmployeeId(companyId, department.managerKey),
      })
      .where(
        eq(
          hrDepartments.id,
          demoRecordId(companyId, `department:${department.key}`),
        ),
      );
  }

  await ensureDefaultTimeOffTypes(db, companyId);
  const types = await db
    .select({ id: hrTimeOffTypes.id, code: hrTimeOffTypes.code })
    .from(hrTimeOffTypes)
    .where(eq(hrTimeOffTypes.companyId, companyId));
  const paidLeave = types.find((type) => type.code === "PAID_LEAVE");
  const sickLeave = types.find((type) => type.code === "SICK_LEAVE");
  if (!paidLeave || !sickLeave) {
    logger.warn("HR demo: default time off types missing", { companyId });
    return;
  }

  const year = new Date().getUTCFullYear();
  for (const employee of DEMO_EMPLOYEES) {
    const fullTime = employee.employmentType === EmploymentType.FULL_TIME;
    await db
      .insert(hrTimeOffAllocations)
      .values({
        id: demoRecordId(companyId, `allocation:${employee.key}:${year}`),
        companyId,
        employeeId: demoEmployeeId(companyId, employee.key),
        typeId: paidLeave.id,
        year,
        amount: (fullTime ? 30 : 24).toFixed(2),
        note: fullTime ? "Contract: 30 days" : "Part time: 24 days",
        createdByUserId: company.adminId,
      })
      .onConflictDoNothing();
  }

  const requests = [
    {
      key: "jonas-autumn",
      employee: "jonas",
      typeId: paidLeave.id,
      start: day(-52),
      end: day(-45),
      status: TimeOffRequestStatus.APPROVED,
      reason: "Autumn holiday",
      decisionNote: null,
    },
    {
      key: "selin-sick",
      employee: "selin",
      typeId: sickLeave.id,
      start: day(-9),
      end: day(-8),
      status: TimeOffRequestStatus.APPROVED,
      reason: "Flu",
      decisionNote: null,
    },
    {
      key: "mira-winter",
      employee: "mira",
      typeId: paidLeave.id,
      start: day(14),
      end: day(24),
      status: TimeOffRequestStatus.APPROVED,
      reason: "Winter break",
      decisionNote: "Covered by Jonas",
    },
    {
      key: "selin-january",
      employee: "selin",
      typeId: paidLeave.id,
      start: day(33),
      end: day(37),
      status: TimeOffRequestStatus.SUBMITTED,
      reason: "Family visit",
      decisionNote: null,
    },
    {
      key: "tobias-trade-fair",
      employee: "tobias",
      typeId: paidLeave.id,
      start: day(5),
      end: day(8),
      status: TimeOffRequestStatus.REFUSED,
      reason: "Short trip",
      decisionNote:
        "Big print run for Mauerpark that week, please pick other days",
    },
    {
      key: "paul-spring",
      employee: "paul",
      typeId: paidLeave.id,
      start: day(70),
      end: day(76),
      status: TimeOffRequestStatus.DRAFT,
      reason: "Spring holiday",
      decisionNote: null,
    },
  ];
  for (const request of requests) {
    const decided =
      request.status === TimeOffRequestStatus.APPROVED ||
      request.status === TimeOffRequestStatus.REFUSED;
    await db
      .insert(hrTimeOffRequests)
      .values({
        id: demoRecordId(companyId, `time-off:${request.key}`),
        companyId,
        employeeId: demoEmployeeId(companyId, request.employee),
        typeId: request.typeId,
        startDate: request.start,
        endDate: request.end,
        amount: workingDays(request.start, request.end).toFixed(2),
        status: request.status,
        reason: request.reason,
        approverUserId: decided ? company.adminId : null,
        decidedAt: decided ? new Date() : null,
        decisionNote: request.decisionNote,
        createdByUserId: company.adminId,
      })
      .onConflictDoNothing();
  }

  logger.debug(`Seeded HR demo: ${DEMO_EMPLOYEES.length} employees`);
}

export const priority = 22;
