import "server-only";

import { and, eq, sql } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import {
  haveCompanyAccounts,
  type LedgerTransaction,
  lockLedgerCompany,
} from "@/chart-of-accounts/shared/ledger-write";
import { companies, companyMembers } from "@/companies/db";
import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";

import { treasuryDebtFacilities, treasuryDebtInstalments } from "../db";
import { type DebtFacilityType, isLeaseFacilityType } from "../enum";
import { scopedTranslation } from "../i18n";
import {
  formatRatePercent,
  generateAmortizationSchedule,
  type LeaseAccountingSummary,
} from "../schedule";
import type { DebtCreateRequest, DebtCreateResponse } from "./definition";

function hasAccountantWriteRole(role: string): boolean {
  return (
    role === CompanyMemberRole.OWNER ||
    role === CompanyMemberRole.ADMIN ||
    role === CompanyMemberRole.ACCOUNTANT
  );
}

async function nextFacilityNumber(
  tx: LedgerTransaction,
  companyId: string,
  facilityType: DebtFacilityType,
  year: number,
): Promise<string> {
  const kindPrefix = isLeaseFacilityType(facilityType) ? "LEASE" : "LOAN";
  const prefix = `${kindPrefix}-${year}-`;
  const [result] = await tx
    .select({
      sequence: sql<string>`coalesce(max(substring(${treasuryDebtFacilities.facilityNumber} from '[0-9]+$')::bigint), 0)`,
    })
    .from(treasuryDebtFacilities)
    .where(
      and(
        eq(treasuryDebtFacilities.companyId, companyId),
        sql`${treasuryDebtFacilities.facilityNumber} ~ ${`^${prefix}[0-9]{1,15}$`}`,
      ),
    );
  const next = BigInt(result?.sequence ?? "0") + BigInt(1);
  return `${prefix}${next.toString().padStart(4, "0")}`;
}

function serializeLeaseSummary(
  summary: LeaseAccountingSummary | null,
): DebtCreateResponse["leaseSummary"] {
  if (!summary) {
    return null;
  }
  return {
    isDraftPolicyReview: summary.isDraftPolicyReview,
    presentValue: summary.presentValue,
    initialRouAsset: summary.initialRouAsset,
    monthlyRouAmortization: summary.monthlyRouAmortization,
    finalMonthRouAmortization: summary.finalMonthRouAmortization,
    totalLeasePayments: summary.totalLeasePayments,
    totalInterestUnwinding: summary.totalInterestUnwinding,
    impliedMonthlyPayment: summary.impliedMonthlyPayment,
  };
}

function areConfiguredAccountsDistinct(params: {
  liabilityAccountId?: string;
  interestExpenseAccountId?: string;
  cashAccountId?: string;
}): boolean {
  const { liabilityAccountId, interestExpenseAccountId, cashAccountId } =
    params;
  if (
    liabilityAccountId &&
    cashAccountId &&
    liabilityAccountId === cashAccountId
  ) {
    return false;
  }
  if (
    interestExpenseAccountId &&
    cashAccountId &&
    interestExpenseAccountId === cashAccountId
  ) {
    return false;
  }
  if (
    liabilityAccountId &&
    interestExpenseAccountId &&
    liabilityAccountId === interestExpenseAccountId
  ) {
    return false;
  }
  return true;
}

export class DebtCreateRepository {
  static async create(
    data: DebtCreateRequest,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<DebtCreateResponse>> {
    const { t } = scopedTranslation.scopedT(locale);
    try {
      const auth = await CompanyAuthRepository.requireMember(
        userId,
        data.companyId,
        CompanyMemberRole.ACCOUNTANT,
        logger,
        locale,
      );
      if (!auth.success) {
        return auth;
      }

      if (
        !areConfiguredAccountsDistinct({
          liabilityAccountId: data.liabilityAccountId,
          interestExpenseAccountId: data.interestExpenseAccountId,
          cashAccountId: data.cashAccountId,
        })
      ) {
        return fail({
          message: t("errors.invalidAccounts"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }

      const schedule = generateAmortizationSchedule({
        facilityType: data.facilityType,
        amortizationMethod: data.amortizationMethod,
        dayCountBasis: data.dayCountBasis,
        principalAmount: data.principalAmount,
        annualInterestRatePercent: data.annualInterestRatePercent,
        startDate: data.startDate,
        termMonths: data.termMonths,
        residualValue: data.residualValue,
      });

      if (!schedule) {
        return fail({
          message: t("errors.invalidSchedule"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }

      const providedAccountIds = [
        data.liabilityAccountId,
        data.interestExpenseAccountId,
        data.cashAccountId,
      ].filter((id): id is string => Boolean(id));

      const rateStr = formatRatePercent(data.annualInterestRatePercent);
      const startYear = Number(data.startDate.slice(0, 4));
      const isDryRun = data.dryRun;

      if (isDryRun) {
        return await db.transaction(
          async (tx): Promise<ResponseType<DebtCreateResponse>> => {
            const [activeCompany] = await tx
              .select({ currency: companies.currency })
              .from(companies)
              .where(
                and(
                  eq(companies.id, data.companyId),
                  eq(companies.isActive, true),
                ),
              );
            if (!activeCompany) {
              return fail({
                message: t("errors.forbidden.description"),
                errorType: ErrorResponseTypes.FORBIDDEN,
              });
            }

            if (providedAccountIds.length > 0) {
              const accountsOk = await haveCompanyAccounts(
                tx,
                data.companyId,
                providedAccountIds,
              );
              if (!accountsOk) {
                return fail({
                  message: t("errors.invalidAccounts"),
                  errorType: ErrorResponseTypes.VALIDATION_ERROR,
                });
              }
            }

            const currency = (
              data.currency ??
              activeCompany.currency ??
              "EUR"
            ).toUpperCase();
            const prefix = isLeaseFacilityType(data.facilityType)
              ? "LEASE"
              : "LOAN";

            return success({
              id: null,
              dryRunOut: true,
              companyIdOut: data.companyId,
              facilityNumber: `${prefix}-${startYear}-PREVIEW`,
              facilityTypeOut: data.facilityType,
              amortizationMethodOut: data.amortizationMethod,
              dayCountBasisOut: data.dayCountBasis,
              nameOut: data.name.trim(),
              lenderNameOut: data.lenderName.trim(),
              currencyOut: currency,
              principalAmountOut: schedule.principalAmount,
              annualInterestRatePercentOut: rateStr,
              startDateOut: data.startDate,
              termMonthsOut: data.termMonths,
              residualValueOut: schedule.residualValue,
              status: "ACTIVE",
              totalPrincipal: schedule.totalPrincipal,
              totalInterest: schedule.totalInterest,
              totalPayments: schedule.totalPayments,
              leaseSummary: serializeLeaseSummary(schedule.leaseSummary),
              instalments: schedule.instalments.map((item) => ({
                id: null,
                instalmentNumber: item.instalmentNumber,
                dueDate: item.dueDate,
                openingBalance: item.openingBalance,
                principalPayment: item.principalPayment,
                interestPayment: item.interestPayment,
                totalPayment: item.totalPayment,
                closingBalance: item.closingBalance,
                status: "SCHEDULED" as const,
              })),
            });
          },
        );
      }

      return await db.transaction(
        async (tx): Promise<ResponseType<DebtCreateResponse>> => {
          const lockedCompany = await lockLedgerCompany(tx, data.companyId);
          if (!lockedCompany) {
            return fail({
              message: t("errors.forbidden.description"),
              errorType: ErrorResponseTypes.FORBIDDEN,
            });
          }

          const [member] = await tx
            .select({ role: companyMembers.role })
            .from(companyMembers)
            .innerJoin(companies, eq(companies.id, companyMembers.companyId))
            .where(
              and(
                eq(companyMembers.companyId, data.companyId),
                eq(companyMembers.userId, userId),
                eq(companyMembers.isActive, true),
                eq(companies.isActive, true),
              ),
            )
            .for("share", { of: companyMembers });

          if (!member || !hasAccountantWriteRole(member.role)) {
            return fail({
              message: t("errors.forbidden.description"),
              errorType: ErrorResponseTypes.FORBIDDEN,
            });
          }

          if (providedAccountIds.length > 0) {
            const accountsOk = await haveCompanyAccounts(
              tx,
              data.companyId,
              providedAccountIds,
            );
            if (!accountsOk) {
              return fail({
                message: t("errors.invalidAccounts"),
                errorType: ErrorResponseTypes.VALIDATION_ERROR,
              });
            }
          }

          const currency = (
            data.currency ??
            lockedCompany.currency ??
            "EUR"
          ).toUpperCase();
          const facilityNumber = await nextFacilityNumber(
            tx,
            data.companyId,
            data.facilityType,
            startYear,
          );

          const [facility] = await tx
            .insert(treasuryDebtFacilities)
            .values({
              companyId: data.companyId,
              facilityNumber,
              facilityType: data.facilityType,
              amortizationMethod: data.amortizationMethod,
              dayCountBasis: data.dayCountBasis,
              name: data.name.trim(),
              lenderName: data.lenderName.trim(),
              currency,
              principalAmount: schedule.principalAmount,
              annualInterestRatePercent: rateStr,
              startDate: data.startDate,
              termMonths: data.termMonths,
              residualValue: schedule.residualValue,
              liabilityAccountId: data.liabilityAccountId ?? null,
              interestExpenseAccountId: data.interestExpenseAccountId ?? null,
              cashAccountId: data.cashAccountId ?? null,
              status: "ACTIVE",
              createdByUserId: userId,
            })
            .returning();

          if (!facility) {
            return fail({
              message: t("errors.server.description"),
              errorType: ErrorResponseTypes.INTERNAL_ERROR,
            });
          }

          const insertedInstalments = await tx
            .insert(treasuryDebtInstalments)
            .values(
              schedule.instalments.map((item) => ({
                facilityId: facility.id,
                companyId: data.companyId,
                instalmentNumber: item.instalmentNumber,
                dueDate: item.dueDate,
                openingBalance: item.openingBalance,
                principalPayment: item.principalPayment,
                interestPayment: item.interestPayment,
                totalPayment: item.totalPayment,
                closingBalance: item.closingBalance,
                status: "SCHEDULED" as const,
              })),
            )
            .returning({
              id: treasuryDebtInstalments.id,
              instalmentNumber: treasuryDebtInstalments.instalmentNumber,
              dueDate: treasuryDebtInstalments.dueDate,
              openingBalance: treasuryDebtInstalments.openingBalance,
              principalPayment: treasuryDebtInstalments.principalPayment,
              interestPayment: treasuryDebtInstalments.interestPayment,
              totalPayment: treasuryDebtInstalments.totalPayment,
              closingBalance: treasuryDebtInstalments.closingBalance,
              status: treasuryDebtInstalments.status,
            });

          logger.info("Treasury debt facility created", {
            facilityId: facility.id,
            facilityNumber: facility.facilityNumber,
            facilityType: facility.facilityType,
            companyId: data.companyId,
            termMonths: facility.termMonths,
            instalmentCount: insertedInstalments.length,
            userId,
          });

          return success({
            id: facility.id,
            dryRunOut: false,
            companyIdOut: facility.companyId,
            facilityNumber: facility.facilityNumber,
            facilityTypeOut: facility.facilityType,
            amortizationMethodOut: facility.amortizationMethod,
            dayCountBasisOut: facility.dayCountBasis,
            nameOut: facility.name,
            lenderNameOut: facility.lenderName,
            currencyOut: facility.currency,
            principalAmountOut: facility.principalAmount,
            annualInterestRatePercentOut: facility.annualInterestRatePercent,
            startDateOut: facility.startDate,
            termMonthsOut: facility.termMonths,
            residualValueOut: facility.residualValue,
            status: facility.status,
            totalPrincipal: schedule.totalPrincipal,
            totalInterest: schedule.totalInterest,
            totalPayments: schedule.totalPayments,
            leaseSummary: serializeLeaseSummary(schedule.leaseSummary),
            instalments: insertedInstalments,
          });
        },
      );
    } catch (error) {
      logger.error("Error creating treasury debt facility", parseError(error));
      return fail({
        message: t("errors.server.description"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
