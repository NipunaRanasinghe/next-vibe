/**
 * CRM seeds
 * The demo studio's sales pipeline: opportunities in every stage, two won and
 * one lost, with planned and finished activities.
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

import { crmActivities, crmOpportunities } from "./db";
import { CrmActivityKind, OpportunityStatus } from "./enum";
import { activeStages, ensureDefaultStages } from "./shared/access";

type ActivityKind = (typeof CrmActivityKind)[keyof typeof CrmActivityKind];

interface DemoActivity {
  kind: ActivityKind;
  summary: string;
  /** Due in days from today; negative is overdue unless done. */
  due: number;
  done?: boolean;
}

interface DemoOpportunity {
  key: string;
  title: string;
  /** Index into the pipeline: 0 new ... 4 won. */
  stage: number;
  status: (typeof OpportunityStatus)[keyof typeof OpportunityStatus];
  partnerKey?: string;
  companyName: string;
  contactName: string;
  email: string;
  revenue: number;
  closeIn: number;
  source: string;
  tags: string[];
  lostReason?: string;
  activities: DemoActivity[];
}

const OPPORTUNITIES: DemoOpportunity[] = [
  {
    key: "kiez-menu",
    title: "Menu boards and window stickers",
    stage: 0,
    status: OpportunityStatus.OPEN,
    partnerKey: "kiezbaeckerei",
    companyName: "Kiezbäckerei Brot & Zeit",
    contactName: "Hanna Brandt",
    email: "info@kiezbaeckerei.example",
    revenue: 1200,
    closeIn: 30,
    source: "Walk-in",
    tags: ["print"],
    activities: [
      { kind: CrmActivityKind.CALL, summary: "Call back about sizes", due: 1 },
    ],
  },
  {
    key: "havelrad-catalogue",
    title: "Spring catalogue 2027",
    stage: 0,
    status: OpportunityStatus.OPEN,
    partnerKey: "havelrad",
    companyName: "Havelrad Fahrradmanufaktur",
    contactName: "Felix Lorenz",
    email: "shop@havelrad.example",
    revenue: 6400,
    closeIn: 45,
    source: "Website form",
    tags: ["design", "print"],
    activities: [
      {
        kind: CrmActivityKind.EMAIL,
        summary: "Send portfolio with two catalogue examples",
        due: 0,
      },
    ],
  },
  {
    key: "ostlicht-exhibition",
    title: "Exhibition posters and catalogue",
    stage: 1,
    status: OpportunityStatus.OPEN,
    partnerKey: "galerie-ost",
    companyName: "Galerie Ostlicht",
    contactName: "Katrin Vogel",
    email: "kontakt@galerie-ostlicht.example",
    revenue: 3800,
    closeIn: 21,
    source: "Referral",
    tags: ["design", "print"],
    activities: [
      {
        kind: CrmActivityKind.MEETING,
        summary: "Site visit at the gallery",
        due: -6,
        done: true,
      },
      {
        kind: CrmActivityKind.TODO,
        summary: "Estimate paper and print run",
        due: -1,
      },
    ],
  },
  {
    key: "spreewerk-site",
    title: "Office signage for the new studio",
    stage: 1,
    status: OpportunityStatus.OPEN,
    partnerKey: "spreewerk",
    companyName: "Spreewerk Architekten PartG",
    contactName: "Daniel Roth",
    email: "buero@spreewerk.example",
    revenue: 9200,
    closeIn: 60,
    source: "Referral",
    tags: ["signage"],
    activities: [
      {
        kind: CrmActivityKind.CALL,
        summary: "Clarify floor plan and number of signs",
        due: 4,
      },
    ],
  },
  {
    key: "lindenhof-rebrand",
    title: "Café rebrand: logo, cups, menu",
    stage: 2,
    status: OpportunityStatus.OPEN,
    partnerKey: "lindenhof",
    companyName: "Café Lindenhof",
    contactName: "Sophie Albrecht",
    email: "hallo@cafe-lindenhof.example",
    revenue: 4500,
    closeIn: 14,
    source: "Instagram",
    tags: ["branding"],
    activities: [
      {
        kind: CrmActivityKind.EMAIL,
        summary: "Quote sent, ask for feedback",
        due: -3,
      },
    ],
  },
  {
    key: "nordhafen-reports",
    title: "Annual report 2026 layout and print",
    stage: 2,
    status: OpportunityStatus.OPEN,
    partnerKey: "nordhafen",
    companyName: "Nordhafen Logistik GmbH",
    contactName: "Martin Kühn",
    email: "einkauf@nordhafen.example",
    revenue: 14800,
    closeIn: 35,
    source: "Existing customer",
    tags: ["print", "report"],
    activities: [
      {
        kind: CrmActivityKind.MEETING,
        summary: "Present layout drafts in Hamburg",
        due: 9,
      },
    ],
  },
  {
    key: "greenleaf-pos",
    title: "Point-of-sale displays for 40 stores",
    stage: 3,
    status: OpportunityStatus.OPEN,
    partnerKey: "greenleaf",
    companyName: "Greenleaf Naturkosmetik GmbH",
    contactName: "Julia Berger",
    email: "marketing@greenleaf.example",
    revenue: 18500,
    closeIn: 10,
    source: "Existing customer",
    tags: ["print", "retail"],
    activities: [
      {
        kind: CrmActivityKind.CALL,
        summary: "Negotiate volume discount",
        due: 0,
      },
      {
        kind: CrmActivityKind.MEETING,
        summary: "Prototype review in the studio",
        due: -10,
        done: true,
      },
    ],
  },
  {
    key: "alpenblick-guides",
    title: "Guest guides for three hotels",
    stage: 3,
    status: OpportunityStatus.OPEN,
    partnerKey: "alpenblick",
    companyName: "Alpenblick Hotels AG",
    contactName: "Lukas Gruber",
    email: "office@alpenblick.example",
    revenue: 7600,
    closeIn: 7,
    source: "Trade fair",
    tags: ["print"],
    activities: [
      {
        kind: CrmActivityKind.EMAIL,
        summary: "Send revised quote with German and English versions",
        due: 2,
      },
    ],
  },
  {
    key: "mauerpark-identity",
    title: "Festival identity 2027",
    stage: 4,
    status: OpportunityStatus.WON,
    partnerKey: "mauerpark",
    companyName: "Mauerpark Festival GmbH",
    contactName: "Nora Schmitt",
    email: "booking@mauerpark-festival.example",
    revenue: 8500,
    closeIn: -32,
    source: "Referral",
    tags: ["branding", "print"],
    activities: [
      {
        kind: CrmActivityKind.MEETING,
        summary: "Kick-off with the festival team",
        due: -30,
        done: true,
      },
    ],
  },
  {
    key: "theater-brochure",
    title: "Season brochure 2026/27",
    stage: 4,
    status: OpportunityStatus.WON,
    partnerKey: "buehnenhaus",
    companyName: "Theater am Ufer e.V.",
    contactName: "Elias Franke",
    email: "dramaturgie@theater-am-ufer.example",
    revenue: 5100,
    closeIn: -102,
    source: "Existing customer",
    tags: ["print"],
    activities: [],
  },
  {
    key: "brightway-flyers",
    title: "Store opening flyers",
    stage: 2,
    status: OpportunityStatus.LOST,
    partnerKey: "brightway",
    companyName: "Brightway Retail Ltd",
    contactName: "Oliver Grant",
    email: "accounts@brightway.example",
    revenue: 2300,
    closeIn: -12,
    source: "Cold outreach",
    tags: ["print"],
    lostReason: "Chose a local printer in Manchester",
    activities: [],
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
    logger.warn("CRM demo requires the demo company");
    return;
  }
  const companyId = company.id;
  // The demo user (a company owner) works the pipeline, so "my activities" has rows.
  const [demoUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, DEV_SEED_DEMO_USER_EMAIL))
    .limit(1);
  const salesUserId = demoUser?.id ?? company.adminId;
  await ensureDefaultStages(companyId);
  const stages = await activeStages(db, companyId);
  if (stages.length === 0) {
    logger.warn("CRM demo: no pipeline stages", { companyId });
    return;
  }

  for (const opportunity of OPPORTUNITIES) {
    const stage = stages[Math.min(opportunity.stage, stages.length - 1)];
    if (!stage) {
      continue;
    }
    const id = demoRecordId(companyId, `opportunity:${opportunity.key}`);
    const closeDate = day(opportunity.closeIn);
    const closedAt = new Date(`${closeDate}T12:00:00Z`);
    await db
      .insert(crmOpportunities)
      .values({
        id,
        companyId,
        title: opportunity.title,
        partnerId: opportunity.partnerKey
          ? demoRecordId(companyId, `contact:${opportunity.partnerKey}`)
          : null,
        contactName: opportunity.contactName,
        companyName: opportunity.companyName,
        email: opportunity.email,
        stageId: stage.id,
        ownerUserId: salesUserId,
        status: opportunity.status,
        expectedRevenue: opportunity.revenue.toFixed(2),
        currency: "EUR",
        probability:
          opportunity.status === OpportunityStatus.LOST ? 0 : stage.probability,
        expectedCloseDate: closeDate,
        source: opportunity.source,
        tags: opportunity.tags,
        lostReason: opportunity.lostReason ?? null,
        wonAt: opportunity.status === OpportunityStatus.WON ? closedAt : null,
        lostAt: opportunity.status === OpportunityStatus.LOST ? closedAt : null,
        createdByUserId: company.adminId,
      })
      .onConflictDoNothing();

    for (const [index, activity] of opportunity.activities.entries()) {
      await db
        .insert(crmActivities)
        .values({
          id: demoRecordId(id, `activity:${index}`),
          companyId,
          opportunityId: id,
          kind: activity.kind,
          summary: activity.summary,
          dueDate: day(activity.due),
          assignedUserId: salesUserId,
          doneAt: activity.done
            ? new Date(`${day(activity.due)}T16:00:00Z`)
            : null,
          doneByUserId: activity.done ? salesUserId : null,
          createdByUserId: company.adminId,
        })
        .onConflictDoNothing();
    }
  }
  logger.debug(`Seeded ${OPPORTUNITIES.length} demo CRM opportunities`);
}

export const priority = 19;
