import "server-only";

import { and, eq } from "drizzle-orm";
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

import { companies } from "@/companies/db";
import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";
import { profileCountry } from "@/tax/compliance/profiles";

import { fixedAssets } from "../../db";
import { fixedAssetLifecycleEvents } from "../../lifecycle/db";
import {
  computeTaxDepreciationSchedule,
  type TaxProfileValidationErrorCode,
  type TechnicalImprovementEvent,
  validateTaxProfileConfig,
} from "../calculator";
import { fixedAssetTaxProfiles } from "../db";
import { type AssetTaxPlanTranslationKey, scopedTranslation } from "../i18n";
import type {
  AssetTaxPlanConfigureRequest,
  AssetTaxPlanConfigureResponse,
} from "./definition";

const TAX_PROFILE_VALIDATION_ERROR_KEYS: Record<
  TaxProfileValidationErrorCode,
  AssetTaxPlanTranslationKey
> = {
  INVALID_COST_BASIS: "errors.invalidCostBasis",
  INVALID_START_YEAR: "errors.invalidStartYear",
  INVALID_START_MONTH: "errors.invalidStartMonth",
  INVALID_USEFUL_LIFE: "errors.invalidUsefulLife",
  STATUTORY_LIFE_MISMATCH: "errors.statutoryLifeMismatch",
  ACCELERATED_NOT_ELIGIBLE: "errors.acceleratedNotEligible",
  INTERRUPTION_YEAR_ONE_FORBIDDEN: "errors.interruptionYearOneForbidden",
  INTERRUPTION_BEFORE_START: "errors.interruptionBeforeStart",
  INVALID_INTERRUPTED_YEAR: "errors.invalidInterruptedYear",
};

function mapValidationError(
  code: TaxProfileValidationErrorCode,
): AssetTaxPlanTranslationKey {
  return TAX_PROFILE_VALIDATION_ERROR_KEYS[code];
}

export class AssetTaxPlanConfigureRepository {
  static async configure(
    data: AssetTaxPlanConfigureRequest,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<AssetTaxPlanConfigureResponse>> {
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

      const [company] = await db
        .select({ id: companies.id, country: companies.country })
        .from(companies)
        .where(
          and(eq(companies.id, data.companyId), eq(companies.isActive, true)),
        );
      if (!company) {
        return fail({
          message: t("errors.forbidden.description"),
          errorType: ErrorResponseTypes.FORBIDDEN,
        });
      }

      const [asset] = await db
        .select({
          id: fixedAssets.id,
          inventoryNumber: fixedAssets.inventoryNumber,
          name: fixedAssets.name,
          currency: fixedAssets.currency,
        })
        .from(fixedAssets)
        .where(
          and(
            eq(fixedAssets.companyId, data.companyId),
            eq(fixedAssets.id, data.assetId),
          ),
        );
      if (!asset) {
        return fail({
          message: t("errors.notFound.description"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      const resolvedCountry =
        data.countryProfile ?? profileCountry(company.country);
      const validation = validateTaxProfileConfig({
        countryProfile: resolvedCountry,
        taxGroup: data.taxGroup,
        usefulLifeYears: data.usefulLifeYears,
        taxMethod: data.taxMethod,
        taxCostBasisCents: data.taxCostBasisCents,
        taxStartYear: data.taxStartYear,
        taxStartMonth: data.taxStartMonth,
        interruptedYears: data.interruptedYears,
      });

      if (!validation.valid) {
        return fail({
          message: t(mapValidationError(validation.code)),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }

      const now = new Date();
      const notesValue = data.notes?.trim() ? data.notes.trim() : null;

      const [saved] = await db
        .insert(fixedAssetTaxProfiles)
        .values({
          companyId: data.companyId,
          assetId: asset.id,
          countryProfile: resolvedCountry,
          taxGroup: data.taxGroup,
          usefulLifeYears: validation.resolvedUsefulLifeYears,
          taxMethod: data.taxMethod,
          taxCostBasisCents: data.taxCostBasisCents,
          taxStartYear: data.taxStartYear,
          taxStartMonth: data.taxStartMonth,
          interruptedYears: validation.normalizedInterruptedYears,
          notes: notesValue,
          updatedByUserId: userId,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: fixedAssetTaxProfiles.assetId,
          set: {
            countryProfile: resolvedCountry,
            taxGroup: data.taxGroup,
            usefulLifeYears: validation.resolvedUsefulLifeYears,
            taxMethod: data.taxMethod,
            taxCostBasisCents: data.taxCostBasisCents,
            taxStartYear: data.taxStartYear,
            taxStartMonth: data.taxStartMonth,
            interruptedYears: validation.normalizedInterruptedYears,
            notes: notesValue,
            updatedByUserId: userId,
            updatedAt: now,
          },
        })
        .returning();

      if (!saved) {
        return fail({
          message: t("errors.server.description"),
          errorType: ErrorResponseTypes.INTERNAL_ERROR,
        });
      }

      const improvementRows = await db
        .select({
          eventDate: fixedAssetLifecycleEvents.eventDate,
          amountCents: fixedAssetLifecycleEvents.amountCents,
        })
        .from(fixedAssetLifecycleEvents)
        .where(
          and(
            eq(fixedAssetLifecycleEvents.companyId, data.companyId),
            eq(fixedAssetLifecycleEvents.assetId, asset.id),
            eq(fixedAssetLifecycleEvents.eventType, "TECHNICAL_IMPROVEMENT"),
          ),
        );

      const improvements: TechnicalImprovementEvent[] = [];
      for (const row of improvementRows) {
        const year = Number(row.eventDate.slice(0, 4));
        if (Number.isSafeInteger(year)) {
          improvements.push({ year, amountCents: row.amountCents });
        }
      }

      const scheduleResult = computeTaxDepreciationSchedule({
        countryProfile: saved.countryProfile,
        taxGroup: saved.taxGroup,
        usefulLifeYears: saved.usefulLifeYears,
        taxMethod: saved.taxMethod,
        taxCostBasisCents: saved.taxCostBasisCents,
        taxStartYear: saved.taxStartYear,
        taxStartMonth: saved.taxStartMonth,
        interruptedYears: saved.interruptedYears,
        improvements,
      });

      return success({
        id: saved.id,
        companyIdOut: saved.companyId,
        assetIdOut: saved.assetId,
        inventoryNumber: asset.inventoryNumber,
        assetName: asset.name,
        currency: asset.currency,
        countryProfileOut: saved.countryProfile,
        taxGroupOut: saved.taxGroup,
        usefulLifeYearsOut: saved.usefulLifeYears,
        taxMethodOut: saved.taxMethod,
        taxCostBasisCentsOut: saved.taxCostBasisCents,
        taxStartYearOut: saved.taxStartYear,
        taxStartMonthOut: saved.taxStartMonth,
        interruptedYearsOut: [...saved.interruptedYears],
        notesOut: saved.notes,
        improvementsTotalCents: scheduleResult.improvementsTotalCents,
        totalDepreciableBasisCents: scheduleResult.totalDepreciableBasisCents,
        totalTaxDepreciationCents: scheduleResult.totalTaxDepreciationCents,
        verificationStatus: scheduleResult.verificationStatus,
        disclaimer: scheduleResult.disclaimer,
        schedule: scheduleResult.rows,
        updatedAt: saved.updatedAt.toISOString(),
      });
    } catch (error) {
      logger.error(
        "Failed to configure fixed asset tax depreciation profile",
        parseError(error),
      );
      return fail({
        message: t("errors.server.description"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
