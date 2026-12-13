/**
 * Projects seeds
 * Three client projects of the demo studio with tasks on the board and the
 * last weeks of logged hours.
 */

import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import {
  demoRecordId,
  findDemoCompany,
} from "@/companies/demo-company.repository";
import { demoEmployeeId } from "@/hr/demo-employees";

import { projects, projectTasks, timesheetEntries } from "./db";
import { ProjectBillingMode, ProjectStatus, ProjectTaskStatus } from "./enum";

type TaskStatus = (typeof ProjectTaskStatus)[keyof typeof ProjectTaskStatus];

interface DemoTask {
  key: string;
  title: string;
  status: TaskStatus;
  assignee: string;
  deadline: number;
  plannedHours: number;
  priority: number;
  /** Hours logged per entry; one entry every few working days. */
  logged: number[];
}

interface DemoProject {
  key: string;
  name: string;
  code: string;
  partnerKey: string;
  manager: string;
  status: (typeof ProjectStatus)[keyof typeof ProjectStatus];
  billingMode: (typeof ProjectBillingMode)[keyof typeof ProjectBillingMode];
  hourlyRate: number | null;
  fixedPrice: number | null;
  budgetHours: number;
  start: number;
  end: number;
  description: string;
  tasks: DemoTask[];
}

const PROJECTS: DemoProject[] = [
  {
    key: "greenleaf",
    name: "Greenleaf packaging relaunch",
    code: "GL-PACK",
    partnerKey: "greenleaf",
    manager: "jonas",
    status: ProjectStatus.ACTIVE,
    billingMode: ProjectBillingMode.TIME_AND_MATERIALS,
    hourlyRate: 95,
    fixedPrice: null,
    budgetHours: 120,
    start: -45,
    end: 40,
    description:
      "New labels and folding boxes for 14 skincare products, print-ready files and a proof run.",
    tasks: [
      {
        key: "brief",
        title: "Workshop and brand brief",
        status: ProjectTaskStatus.DONE,
        assignee: "jonas",
        deadline: -38,
        plannedHours: 8,
        priority: 0,
        logged: [4, 3.5],
      },
      {
        key: "concepts",
        title: "Three label concepts",
        status: ProjectTaskStatus.DONE,
        assignee: "mira",
        deadline: -20,
        plannedHours: 24,
        priority: 1,
        logged: [6, 5, 6.5, 4],
      },
      {
        key: "dielines",
        title: "Die lines for folding boxes",
        status: ProjectTaskStatus.IN_PROGRESS,
        assignee: "tobias",
        deadline: 5,
        plannedHours: 16,
        priority: 2,
        logged: [3, 4.5],
      },
      {
        key: "artwork",
        title: "Final artwork for 14 products",
        status: ProjectTaskStatus.IN_PROGRESS,
        assignee: "mira",
        deadline: 18,
        plannedHours: 40,
        priority: 1,
        logged: [5, 6, 3],
      },
      {
        key: "proof",
        title: "Proof run and colour check",
        status: ProjectTaskStatus.TODO,
        assignee: "selin",
        deadline: 30,
        plannedHours: 10,
        priority: 0,
        logged: [],
      },
    ],
  },
  {
    key: "mauerpark",
    name: "Mauerpark Festival 2027 identity",
    code: "MPF-27",
    partnerKey: "mauerpark",
    manager: "lena",
    status: ProjectStatus.ACTIVE,
    billingMode: ProjectBillingMode.FIXED_PRICE,
    hourlyRate: null,
    fixedPrice: 8500,
    budgetHours: 90,
    start: -30,
    end: 75,
    description:
      "Festival identity: logo update, poster series, wristbands and 40 large-format banners.",
    tasks: [
      {
        key: "logo",
        title: "Logo refresh",
        status: ProjectTaskStatus.REVIEW,
        assignee: "jonas",
        deadline: -2,
        plannedHours: 12,
        priority: 1,
        logged: [4, 4, 3],
      },
      {
        key: "posters",
        title: "Poster series (6 motifs)",
        status: ProjectTaskStatus.IN_PROGRESS,
        assignee: "jonas",
        deadline: 21,
        plannedHours: 30,
        priority: 1,
        logged: [5, 6],
      },
      {
        key: "banners",
        title: "Large-format banner production",
        status: ProjectTaskStatus.TODO,
        assignee: "tobias",
        deadline: 60,
        plannedHours: 24,
        priority: 0,
        logged: [],
      },
      {
        key: "wristbands",
        title: "Wristband supplier quotes",
        status: ProjectTaskStatus.TODO,
        assignee: "paul",
        deadline: -3,
        plannedHours: 3,
        priority: 2,
        logged: [1.5],
      },
    ],
  },
  {
    key: "theater",
    name: "Theater am Ufer season brochure",
    code: "TAU-SB",
    partnerKey: "buehnenhaus",
    manager: "lena",
    status: ProjectStatus.DONE,
    billingMode: ProjectBillingMode.TIME_AND_MATERIALS,
    hourlyRate: 85,
    fixedPrice: null,
    budgetHours: 60,
    start: -100,
    end: -25,
    description: "48-page season brochure, 5,000 copies, saddle stitched.",
    tasks: [
      {
        key: "layout",
        title: "Brochure layout",
        status: ProjectTaskStatus.DONE,
        assignee: "mira",
        deadline: -60,
        plannedHours: 28,
        priority: 0,
        logged: [6, 6, 5.5, 4],
      },
      {
        key: "print",
        title: "Print and bind 5,000 copies",
        status: ProjectTaskStatus.DONE,
        assignee: "selin",
        deadline: -30,
        plannedHours: 14,
        priority: 1,
        logged: [7, 6.5],
      },
      {
        key: "delivery",
        title: "Delivery to the box office",
        status: ProjectTaskStatus.DONE,
        assignee: "tobias",
        deadline: -26,
        plannedHours: 2,
        priority: 0,
        logged: [2],
      },
    ],
  },
];

/** What was done in each logged entry, per task key, oldest entry last. */
const WORK_NOTES: Record<string, string[]> = {
  brief: [
    "Brief written up and sent for sign-off",
    "Brand workshop with the marketing team",
  ],
  concepts: [
    "Concept C refined after client call",
    "Mock-ups on real jars",
    "Concept B: typography and colour",
    "Moodboards and first sketches",
  ],
  dielines: [
    "Glue flaps adjusted after test fold",
    "Die lines for the three box sizes",
  ],
  artwork: [
    "Ingredient lists set for 5 products",
    "Artwork for the face care line",
    "Master layout and style sheet",
  ],
  logo: [
    "Client feedback round 1 applied",
    "Three refresh variants",
    "Audit of the old logo use",
  ],
  posters: ["Motifs 3 and 4", "Poster grid and motifs 1 and 2"],
  wristbands: ["Requested quotes from three suppliers"],
  layout: [
    "Proof corrections",
    "Programme pages 25-48",
    "Programme pages 1-24",
    "Grid and cover",
  ],
  print: ["Binding and packing", "Print run on the offset press"],
  delivery: ["Van delivery and handover at the box office"],
};

/** The working day `index` steps back from `fromOffset` (Mon-Fri only). */
function workday(fromOffset: number, index: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + fromOffset);
  let remaining = index;
  while (true) {
    const weekday = date.getUTCDay();
    if (weekday !== 0 && weekday !== 6) {
      if (remaining === 0) {
        return date.toISOString().slice(0, 10);
      }
      remaining -= 1;
    }
    date.setUTCDate(date.getUTCDate() - 1);
  }
}

function day(offsetDays: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

export async function dev(logger: EndpointLogger): Promise<void> {
  const company = await findDemoCompany();
  if (!company) {
    logger.warn("Projects demo requires the demo company");
    return;
  }
  const companyId = company.id;
  let entries = 0;

  for (const project of PROJECTS) {
    const projectId = demoRecordId(companyId, `project:${project.key}`);
    await db
      .insert(projects)
      .values({
        id: projectId,
        companyId,
        name: project.name,
        code: project.code,
        partnerId: demoRecordId(companyId, `contact:${project.partnerKey}`),
        managerEmployeeId: demoEmployeeId(companyId, project.manager),
        status: project.status,
        billingMode: project.billingMode,
        hourlyRate: project.hourlyRate?.toFixed(4) ?? null,
        fixedPrice: project.fixedPrice?.toFixed(4) ?? null,
        currency: "EUR",
        budgetHours: project.budgetHours.toFixed(2),
        startDate: day(project.start),
        endDate: day(project.end),
        description: project.description,
        createdByUserId: company.adminId,
      })
      .onConflictDoNothing();

    // Hours of a task are logged before its deadline (or before today).
    const lastLogOffset = Math.min(0, project.end);
    for (const [index, task] of project.tasks.entries()) {
      const taskId = demoRecordId(projectId, `task:${task.key}`);
      const done = task.status === ProjectTaskStatus.DONE;
      await db
        .insert(projectTasks)
        .values({
          id: taskId,
          companyId,
          projectId,
          title: task.title,
          status: task.status,
          priority: task.priority,
          assigneeEmployeeId: demoEmployeeId(companyId, task.assignee),
          deadline: day(task.deadline),
          plannedHours: task.plannedHours.toFixed(2),
          sortOrder: (index + 1) * 10,
          completedAt: done
            ? new Date(`${day(task.deadline)}T15:00:00Z`)
            : null,
          createdByUserId: company.adminId,
        })
        .onConflictDoNothing();

      const anchor = Math.min(lastLogOffset, task.deadline);
      for (const [entryIndex, hours] of task.logged.entries()) {
        await db
          .insert(timesheetEntries)
          .values({
            id: demoRecordId(taskId, `timesheet:${entryIndex}`),
            companyId,
            employeeId: demoEmployeeId(companyId, task.assignee),
            projectId,
            taskId,
            entryDate: workday(anchor, entryIndex * 2),
            hours: hours.toFixed(2),
            description: WORK_NOTES[task.key]?.[entryIndex] ?? task.title,
            billable: project.billingMode !== ProjectBillingMode.NON_BILLABLE,
            hourlyRate: project.hourlyRate?.toFixed(4) ?? null,
            createdByUserId: company.adminId,
          })
          // Upsert the note only, so older demo rows pick up the real text.
          .onConflictDoUpdate({
            target: timesheetEntries.id,
            set: {
              description: WORK_NOTES[task.key]?.[entryIndex] ?? task.title,
            },
          });
        entries += 1;
      }
    }
  }
  logger.debug(
    `Seeded ${PROJECTS.length} demo projects with ${entries} timesheet entries`,
  );
}

export const priority = 20;
