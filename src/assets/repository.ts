import "server-only";

import { and, count, desc, eq, inArray, type SQL, sql } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  type ErrorResponseType,
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import { companies, companyMembers } from "@/companies/db";
import { CompanyMemberRole, CompanyMemberRoleDB } from "@/companies/enum";
import { ledgerDecimalUnits } from "@/finance/monthly-profit/amount";

import type { AssetCommissionRequest } from "./[assetId]/commission/definition";
import type {
  AssetDetailResponse,
  AssetEditRequest,
} from "./[assetId]/definition";
import type { AssetRetireRequest } from "./[assetId]/retire/definition";
import { buildBookPlan } from "./book-plan";
import type { AssetCreateRequest } from "./create/definition";
import { type FixedAsset, fixedAssets } from "./db";
import { AssetStatus, BOOK_POLICY } from "./enum";
import { scopedTranslation } from "./i18n";
import { fixedAssetLifecycleEvents } from "./lifecycle/db";
import type { AssetListRequest, AssetListResponse } from "./list/definition";
import { recordAssignmentEdit } from "./register/server";
import { getAssetTaxVerification } from "./tax-depreciation";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Actor = {
  userId: string;
  logger: EndpointLogger;
  locale: CountryLanguage;
};
type CompanyContext = {
  country: string | null;
  fiscalStartMonth: number | null;
  canManage: boolean;
};

type AssetChange =
  | { kind: "edit"; input: AssetEditRequest }
  | { kind: "commission"; input: AssetCommissionRequest }
  | { kind: "retire"; input: AssetRetireRequest };

type AssetWriteResult = ResponseType<{ id: string }>;

const assetColumns = {
  id: fixedAssets.id,
  companyId: fixedAssets.companyId,
  inventoryNumber: fixedAssets.inventoryNumber,
  name: fixedAssets.name,
  acquisitionCost: fixedAssets.acquisitionCost,
  currency: fixedAssets.currency,
  acquiredOn: fixedAssets.acquiredOn,
  location: fixedAssets.location,
  responsiblePerson: fixedAssets.responsiblePerson,
  status: fixedAssets.status,
};

async function companyContext(
  actor: Actor,
  companyId: string,
  tx?: Transaction,
): Promise<ResponseType<CompanyContext>> {
  const query = (tx ?? db)
    .select({
      country: companies.country,
      fiscalStartMonth: companies.fiscalYearStart,
      role: companyMembers.role,
    })
    .from(companies)
    .innerJoin(companyMembers, eq(companyMembers.companyId, companies.id))
    .where(
      and(
        eq(companies.id, companyId),
        eq(companies.isActive, true),
        eq(companyMembers.userId, actor.userId),
        eq(companyMembers.isActive, true),
        inArray(companyMembers.role, CompanyMemberRoleDB),
      ),
    )
    .limit(1);
  const [member] = tx ? await query.for("share") : await query;
  const canManage =
    member?.role === CompanyMemberRole.ACCOUNTANT ||
    member?.role === CompanyMemberRole.ADMIN ||
    member?.role === CompanyMemberRole.OWNER;
  if (!member || (tx && !canManage)) {
    const { t } = scopedTranslation.scopedT(actor.locale);
    return fail({
      message: t("feedback.forbidden"),
      errorType: ErrorResponseTypes.FORBIDDEN,
    });
  }
  return success({
    country: member.country,
    fiscalStartMonth: member.fiscalStartMonth,
    canManage,
  });
}

function assetScope(companyId: string, assetId: string): SQL | undefined {
  return and(eq(fixedAssets.companyId, companyId), eq(fixedAssets.id, assetId));
}

function missingAsset(locale: CountryLanguage): ErrorResponseType {
  const { t } = scopedTranslation.scopedT(locale);
  return fail({
    message: t("feedback.missing"),
    errorType: ErrorResponseTypes.NOT_FOUND,
  });
}

function duplicateAsset(locale: CountryLanguage): ErrorResponseType {
  const { t } = scopedTranslation.scopedT(locale);
  return fail({
    message: t("feedback.duplicate"),
    errorType: ErrorResponseTypes.CONFLICT,
  });
}

function isInventoryDuplicate(error: Error): boolean {
  const cause = error.cause instanceof Error ? error.cause : error;
  return (
    "code" in cause &&
    cause.code === "23505" &&
    "constraint" in cause &&
    cause.constraint === "fixed_assets_company_inventory_unique"
  );
}

async function writeAsset(
  actor: Actor,
  companyId: string,
  execute: (
    tx: Transaction,
    company: CompanyContext,
  ) => Promise<AssetWriteResult>,
): Promise<AssetWriteResult> {
  const { t } = scopedTranslation.scopedT(actor.locale);
  try {
    return await db.transaction(async (tx) => {
      // Hold the membership and company settings stable until the write commits.
      const company = await companyContext(actor, companyId, tx);
      if (!company.success) {
        return company;
      }
      return execute(tx, company.data);
    });
  } catch (error) {
    if (error instanceof Error && isInventoryDuplicate(error)) {
      return duplicateAsset(actor.locale);
    }
    actor.logger.error("Error writing fixed asset", parseError(error));
    return fail({
      message: t("feedback.error"),
      errorType: ErrorResponseTypes.INTERNAL_ERROR,
    });
  }
}

function getAssetChanges(
  asset: FixedAsset,
  change: AssetChange,
  company: CompanyContext,
  locale: CountryLanguage,
): ResponseType<Partial<typeof fixedAssets.$inferInsert>> {
  const { t } = scopedTranslation.scopedT(locale);
  const stateError = fail({
    message: t("feedback.state"),
    errorType: ErrorResponseTypes.CONFLICT,
  });

  switch (change.kind) {
    case "edit": {
      if (asset.status === AssetStatus.RETIRED) {
        return stateError;
      }
      const {
        name,
        location,
        responsiblePerson,
        inventoryNumber,
        acquisitionCost,
        acquiredOn,
        currency,
      } = change.input;
      if (asset.status === AssetStatus.ACQUIRED) {
        return success({
          name,
          location,
          responsiblePerson,
          inventoryNumber,
          acquisitionCost,
          acquiredOn,
          currency,
        });
      }
      if (
        inventoryNumber !== asset.inventoryNumber ||
        (acquisitionCost !== undefined &&
          ledgerDecimalUnits(acquisitionCost) !==
            ledgerDecimalUnits(asset.acquisitionCost)) ||
        (acquiredOn !== undefined && acquiredOn !== asset.acquiredOn) ||
        (currency !== undefined && currency !== asset.currency)
      ) {
        return fail({
          message: t("feedback.frozen"),
          errorType: ErrorResponseTypes.CONFLICT,
        });
      }
      return success({ name, location, responsiblePerson });
    }
    case "commission": {
      if (asset.status !== AssetStatus.ACQUIRED) {
        return stateError;
      }
      const {
        commissionedOn,
        depreciationStartOn,
        usefulLifeMonths,
        residualValue,
      } = change.input;
      if (
        commissionedOn < asset.acquiredOn ||
        depreciationStartOn < commissionedOn
      ) {
        return fail({
          message: t("feedback.commissionDate"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }
      if (
        ledgerDecimalUnits(residualValue) >
        ledgerDecimalUnits(asset.acquisitionCost)
      ) {
        return fail({
          message: t("feedback.residual"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }
      const fiscalStartMonth = company.fiscalStartMonth ?? 1;
      if (fiscalStartMonth < 1 || fiscalStartMonth > 12) {
        return fail({
          message: t("feedback.fiscal"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }
      return success({
        status: AssetStatus.COMMISSIONED,
        commissionedOn,
        depreciationStartOn,
        usefulLifeMonths,
        residualValue,
        fiscalStartMonth,
        bookPolicy: BOOK_POLICY,
      });
    }
    default: {
      if (asset.status !== AssetStatus.COMMISSIONED || !asset.commissionedOn) {
        return stateError;
      }
      const { retiredOn, retirementReason } = change.input;
      if (retiredOn < asset.commissionedOn) {
        return fail({
          message: t("feedback.retireDate"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }
      return success({
        status: AssetStatus.RETIRED,
        retiredOn,
        retirementReason,
      });
    }
  }
}

function assetBookPlan(
  asset: FixedAsset,
): Pick<
  AssetDetailResponse,
  "depreciableBase" | "terminalNetBookValue" | "periods"
> {
  if (
    asset.bookPolicy !== BOOK_POLICY ||
    !asset.depreciationStartOn ||
    asset.usefulLifeMonths === null ||
    asset.residualValue === null ||
    asset.fiscalStartMonth === null
  ) {
    return { depreciableBase: null, terminalNetBookValue: null, periods: [] };
  }
  return buildBookPlan({
    acquisitionCost: asset.acquisitionCost,
    depreciationStartOn: asset.depreciationStartOn,
    usefulLifeMonths: asset.usefulLifeMonths,
    residualValue: asset.residualValue,
    fiscalStartMonth: asset.fiscalStartMonth,
    retiredOn: asset.retiredOn,
  });
}

export class AssetRepository {
  static async list(
    input: AssetListRequest,
    actor: Actor,
  ): Promise<ResponseType<AssetListResponse>> {
    if (!input.companyId) {
      return success({
        assets: [],
        total: 0,
        costTotals: [],
        statusCounts: {},
        canManage: false,
        selectedCompanyId: null,
      });
    }
    const { t } = scopedTranslation.scopedT(actor.locale);
    try {
      const company = await companyContext(actor, input.companyId);
      if (!company.success) {
        return company;
      }
      const searchFilter = and(
        eq(fixedAssets.companyId, input.companyId),
        input.search
          ? sql`(strpos(lower(${fixedAssets.name}), lower(${input.search})) > 0
            OR strpos(lower(${fixedAssets.inventoryNumber}), lower(${input.search})) > 0)`
          : undefined,
      );
      const filter = and(
        searchFilter,
        input.status ? eq(fixedAssets.status, input.status) : undefined,
      );
      const [assets, [total], costs, statuses] = await Promise.all([
        db
          .select({ ...assetColumns, revision: fixedAssets.revision })
          .from(fixedAssets)
          .where(filter)
          .orderBy(desc(fixedAssets.acquiredOn), desc(fixedAssets.id))
          .limit(input.pageSize)
          .offset((input.page - 1) * input.pageSize),
        db.select({ count: count() }).from(fixedAssets).where(filter),
        db
          .select({
            currency: fixedAssets.currency,
            amount: sql<string>`sum(${fixedAssets.acquisitionCost})::text`,
          })
          .from(fixedAssets)
          .where(filter)
          .groupBy(fixedAssets.currency)
          .orderBy(fixedAssets.currency),
        // Counts per status ignore the status filter: every group keeps its total.
        db
          .select({ status: fixedAssets.status, count: count() })
          .from(fixedAssets)
          .where(searchFilter)
          .groupBy(fixedAssets.status),
      ]);
      return success({
        assets,
        total: total?.count ?? 0,
        costTotals: costs,
        statusCounts: Object.fromEntries(
          statuses.map(({ status, count: value }) => [status, value]),
        ),
        canManage: company.data.canManage,
        selectedCompanyId: input.companyId,
      });
    } catch (error) {
      actor.logger.error("Error listing fixed assets", parseError(error));
      return fail({
        message: t("feedback.error"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  static async detail(
    companyId: string,
    assetId: string,
    actor: Actor,
  ): Promise<ResponseType<AssetDetailResponse>> {
    const { t } = scopedTranslation.scopedT(actor.locale);
    try {
      const company = await companyContext(actor, companyId);
      if (!company.success) {
        return company;
      }
      const [asset] = await db
        .select()
        .from(fixedAssets)
        .where(assetScope(companyId, assetId))
        .limit(1);
      if (!asset) {
        return missingAsset(actor.locale);
      }
      return success({
        id: asset.id,
        inventoryNumber: asset.inventoryNumber,
        name: asset.name,
        acquisitionCost: asset.acquisitionCost,
        currency: asset.currency,
        acquiredOn: asset.acquiredOn,
        location: asset.location,
        responsiblePerson: asset.responsiblePerson,
        status: asset.status,
        revision: asset.revision,
        commissionedOn: asset.commissionedOn,
        depreciationStartOn: asset.depreciationStartOn,
        usefulLifeMonths: asset.usefulLifeMonths,
        residualValue: asset.residualValue,
        retiredOn: asset.retiredOn,
        retirementReason: asset.retirementReason,
        bookPolicy: asset.bookPolicy,
        assetCompanyId: asset.companyId,
        ...assetBookPlan(asset),
        ...getAssetTaxVerification(company.data.country),
        canManage: company.data.canManage,
      });
    } catch (error) {
      actor.logger.error("Error loading fixed asset", parseError(error));
      return fail({
        message: t("feedback.error"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  static async create(
    input: AssetCreateRequest,
    actor: Actor,
  ): Promise<AssetWriteResult> {
    return writeAsset(actor, input.companyId, async (tx) => {
      const [asset] = await tx
        .insert(fixedAssets)
        .values(input)
        .onConflictDoNothing()
        .returning({ id: fixedAssets.id });
      return asset ? success(asset) : duplicateAsset(actor.locale);
    });
  }

  static async change(
    assetId: string,
    change: AssetChange,
    actor: Actor,
  ): Promise<AssetWriteResult> {
    const { companyId, revision } = change.input;
    const { t } = scopedTranslation.scopedT(actor.locale);
    return writeAsset(actor, companyId, async (tx, company) => {
      const scope = assetScope(companyId, assetId);
      const [asset] = await tx
        .select()
        .from(fixedAssets)
        .where(scope)
        .for("update");
      if (!asset) {
        return missingAsset(actor.locale);
      }
      if (asset.revision !== revision) {
        return fail({
          message: t("feedback.stale"),
          errorType: ErrorResponseTypes.CONFLICT,
        });
      }
      if (change.kind === "commission") {
        // A low-value asset expensed in full has no book value to depreciate.
        const [lowValueExpense] = await tx
          .select({ id: fixedAssetLifecycleEvents.id })
          .from(fixedAssetLifecycleEvents)
          .where(
            and(
              eq(fixedAssetLifecycleEvents.companyId, companyId),
              eq(fixedAssetLifecycleEvents.assetId, asset.id),
              eq(fixedAssetLifecycleEvents.eventType, "LOW_VALUE_EXPENSE"),
            ),
          )
          .limit(1);
        if (lowValueExpense) {
          return fail({
            message: t("feedback.lowValueExpensed"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }
      }
      const changes = getAssetChanges(asset, change, company, actor.locale);
      if (!changes.success) {
        return changes;
      }
      await tx
        .update(fixedAssets)
        .set({
          ...changes.data,
          revision: revision + 1,
          updatedAt: new Date(),
        })
        .where(scope);
      if (change.kind === "edit") {
        // Keep the custody history complete when the card is edited directly.
        await recordAssignmentEdit(tx, {
          companyId,
          assetId: asset.id,
          fromLocation: asset.location,
          toLocation: changes.data.location ?? asset.location,
          fromResponsible: asset.responsiblePerson,
          toResponsible:
            changes.data.responsiblePerson ?? asset.responsiblePerson,
          userId: actor.userId,
        });
      }
      return success({ id: asset.id });
    });
  }
}
