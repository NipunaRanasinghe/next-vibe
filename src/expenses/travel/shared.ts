/**
 * Server helpers shared by the travel repositories: company + country rules,
 * the traveller, order numbers and the order view.
 */

import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import { fixedAssets } from "@/assets/db";
import { companies, type CompanyMember } from "@/companies/db";
import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";
import { hrEmployees } from "@/hr/db";

import {
  computeMileageCents,
  computePerDiem,
  type PerDiemResult,
} from "./calculator";
import { type TravelOrder, travelOrders } from "./db";
import { TravelTransport } from "./enum";
import { scopedTranslation, type TravelTranslationKey } from "./i18n";
import { getTravelProfile, type TravelProfile } from "./profile";

export type TravelReader = Pick<typeof db, "select">;
type ErrorType = (typeof ErrorResponseTypes)[keyof typeof ErrorResponseTypes];

const FINANCE_ROLES: readonly string[] = [
  CompanyMemberRole.OWNER,
  CompanyMemberRole.ADMIN,
  CompanyMemberRole.ACCOUNTANT,
];
const APPROVER_ROLES: readonly string[] = [
  CompanyMemberRole.OWNER,
  CompanyMemberRole.ADMIN,
];

export function isTravelFinance(role: CompanyMember["role"]): boolean {
  return FINANCE_ROLES.includes(role);
}

export function isTravelApprover(role: CompanyMember["role"]): boolean {
  return APPROVER_ROLES.includes(role);
}

export function travelFail<T>(
  locale: CountryLanguage,
  key: TravelTranslationKey,
  errorType: ErrorType,
  params?: Record<string, string | number>,
): ResponseType<T> {
  const { t } = scopedTranslation.scopedT(locale);
  return fail({ message: t(key, params), errorType });
}

export interface TravelCompany {
  member: CompanyMember;
  country: string;
  currency: string;
  profile: TravelProfile;
}

/** Membership plus the country rules; no rules = clear "not configured". */
export async function loadTravelCompany(
  userId: string,
  companyId: string,
  minimumRole: CompanyMember["role"] | null,
  logger: EndpointLogger,
  locale: CountryLanguage,
  reader: TravelReader = db,
): Promise<ResponseType<TravelCompany>> {
  const member = await CompanyAuthRepository.requireMember(
    userId,
    companyId,
    minimumRole,
    logger,
    locale,
    reader,
  );
  if (!member.success) {
    return member;
  }
  const [company] = await reader
    .select({ country: companies.country, currency: companies.currency })
    .from(companies)
    .where(and(eq(companies.id, companyId), eq(companies.isActive, true)));
  if (!company) {
    return travelFail(
      locale,
      "errors.notFound.description",
      ErrorResponseTypes.NOT_FOUND,
    );
  }
  const profile = getTravelProfile(company.country);
  if (!profile) {
    return travelFail(
      locale,
      "errors.notConfigured",
      ErrorResponseTypes.VALIDATION_ERROR,
      {
        country: company.country ?? "-",
      },
    );
  }
  if ((company.currency ?? "").toUpperCase() !== profile.currency) {
    return travelFail(
      locale,
      "errors.notConfiguredCurrency",
      ErrorResponseTypes.VALIDATION_ERROR,
      { currency: profile.currency },
    );
  }
  return success({
    member: member.data,
    country: profile.country,
    currency: profile.currency,
    profile,
  });
}

/** The caller's own active employee record in the company. */
export async function ownEmployeeId(
  reader: TravelReader,
  companyId: string,
  userId: string,
): Promise<string | null> {
  const [row] = await reader
    .select({ id: hrEmployees.id })
    .from(hrEmployees)
    .where(
      and(
        eq(hrEmployees.companyId, companyId),
        eq(hrEmployees.userId, userId),
        eq(hrEmployees.isActive, true),
      ),
    )
    .limit(1);
  return row?.id ?? null;
}

/** The employee's manager is linked to this login. */
export async function managesEmployee(
  reader: TravelReader,
  employeeId: string,
  userId: string,
): Promise<boolean> {
  const manager = alias(hrEmployees, "travel_manager");
  const [row] = await reader
    .select({ managerUserId: manager.userId })
    .from(hrEmployees)
    .innerJoin(manager, eq(manager.id, hrEmployees.managerId))
    .where(eq(hrEmployees.id, employeeId))
    .limit(1);
  return row !== undefined && row.managerUserId === userId;
}

/** Next `TRV-YYYY-NNNN`; the caller holds the company row lock. */
export async function nextOrderNumber(
  reader: TravelReader,
  companyId: string,
  year: number,
): Promise<string> {
  const prefix = `TRV-${year}-`;
  const pattern = `^${prefix}([0-9]+)$`;
  const [next] = await reader
    .select({
      value: sql<string>`(coalesce(max(substring(${travelOrders.orderNumber} from ${pattern})::numeric),0)+1)::text`,
    })
    .from(travelOrders)
    .where(eq(travelOrders.companyId, companyId));
  return `${prefix}${(next?.value ?? "1").padStart(4, "0")}`;
}

export interface TravelOrderView {
  id: string;
  orderNumber: string;
  employeeId: string;
  employeeName: string;
  purpose: string;
  destination: string;
  destinationCountry: string;
  foreign: boolean;
  departAt: string;
  returnAt: string;
  transport: TravelOrder["transport"];
  distanceKm: number;
  status: TravelOrder["status"];
  currency: string;
  perDiemCents: number;
  mileageCents: number;
  advanceCents: number;
  expenseReportId: string | null;
}

export function toOrderView(
  order: TravelOrder,
  employeeName: string,
  companyCountry: string,
): TravelOrderView {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    employeeId: order.employeeId,
    employeeName,
    purpose: order.purpose,
    destination: order.destination,
    destinationCountry: order.destinationCountry,
    foreign: order.destinationCountry !== companyCountry,
    departAt: order.departAt.toISOString(),
    returnAt: order.returnAt.toISOString(),
    transport: order.transport,
    distanceKm: order.distanceKm,
    status: order.status,
    currency: order.currency,
    perDiemCents: order.perDiemCents,
    mileageCents: order.mileageCents,
    advanceCents: order.advanceCents,
    expenseReportId: order.expenseReportId,
  };
}

export interface OrderCalculationInput {
  destinationCountry: string;
  departAt: Date;
  returnAt: Date;
  transport: TravelOrder["transport"];
  distanceKm: number;
  breakfasts: number;
  lunches: number;
  dinners: number;
  foreignDailyRateCents: number | null;
}

export type OrderCalculation =
  | {
      ok: true;
      perDiem: PerDiemResult;
      mileageCents: number;
    }
  | {
      ok: false;
      key: TravelTranslationKey;
      params?: Record<string, string>;
    };

/** Validates the trip facts and prices them with the country rules. */
export function calculateOrder(
  company: TravelCompany,
  input: OrderCalculationInput,
): OrderCalculation {
  if (input.returnAt.getTime() <= input.departAt.getTime()) {
    return { ok: false, key: "errors.returnBeforeDeparture" };
  }
  const foreign = input.destinationCountry !== company.country;
  if (foreign && input.foreignDailyRateCents === null) {
    return {
      ok: false,
      key: "errors.foreignRateMissing",
      params: { country: input.destinationCountry },
    };
  }
  const perDiem = computePerDiem(company.profile.travel, {
    departAt: input.departAt,
    returnAt: input.returnAt,
    breakfasts: input.breakfasts,
    lunches: input.lunches,
    dinners: input.dinners,
    foreignDailyRateCents: foreign ? input.foreignDailyRateCents : null,
  });
  const mileageCents = computeMileageCents(
    company.profile.travel,
    input.distanceKm,
    input.transport === TravelTransport.PRIVATE_CAR,
  );
  return { ok: true, perDiem, mileageCents };
}

/** The asset exists in the company's register. */
export async function companyAssetExists(
  reader: TravelReader,
  companyId: string,
  assetId: string,
): Promise<{ id: string; name: string } | null> {
  const [row] = await reader
    .select({ id: fixedAssets.id, name: fixedAssets.name })
    .from(fixedAssets)
    .where(
      and(eq(fixedAssets.id, assetId), eq(fixedAssets.companyId, companyId)),
    )
    .limit(1);
  return row ?? null;
}

export function toCents(amount: number | undefined | null): number {
  return amount === undefined || amount === null ? 0 : Math.round(amount * 100);
}
