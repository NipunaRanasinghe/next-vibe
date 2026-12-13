import "server-only";

import { and, asc, count, eq, ne } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";

import { accountNodes } from "../../db";
import {
  haveCompanyAccounts,
  lockLedgerCompany,
} from "../../shared/ledger-write";
import { findLedgerReportCompany } from "../../shared/report-currency";
import {
  accountingDimensionRules,
  accountingDimensions,
  journalLineDimensions,
} from "../db";
import { scopedTranslation } from "../i18n";
import type {
  DimensionsListRequest,
  DimensionsListResponse,
  DimensionsSaveRequest,
  DimensionsSaveResponse,
} from "./definition";

const WRITE_ROLES: ReadonlySet<string> = new Set([
  CompanyMemberRole.OWNER,
  CompanyMemberRole.ADMIN,
  CompanyMemberRole.ACCOUNTANT,
]);

export class DimensionsManageRepository {
  static async list(
    data: DimensionsListRequest,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<DimensionsListResponse>> {
    const { t } = scopedTranslation.scopedT(locale);

    if (data.companyId) {
      const auth = await CompanyAuthRepository.requireMember(
        userId,
        data.companyId,
        CompanyMemberRole.VIEWER,
        logger,
        locale,
      );
      if (!auth.success) {
        return auth;
      }
    }

    try {
      const company = await findLedgerReportCompany(userId, data.companyId);
      if (!company) {
        return fail({
          message: t("widget.selectCompany"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }

      const memberResult = await CompanyAuthRepository.requireMember(
        userId,
        company.id,
        CompanyMemberRole.VIEWER,
        logger,
        locale,
      );
      if (!memberResult.success) {
        return memberResult;
      }

      const includeInactive = data.includeInactive ?? true;
      const dimConditions = [eq(accountingDimensions.companyId, company.id)];
      if (data.dimensionType) {
        dimConditions.push(
          eq(accountingDimensions.dimensionType, data.dimensionType),
        );
      }
      if (!includeInactive) {
        dimConditions.push(eq(accountingDimensions.isActive, true));
      }

      const [dimRows, allocCounts, ruleCounts, ruleRows] = await Promise.all([
        db
          .select()
          .from(accountingDimensions)
          .where(and(...dimConditions))
          .orderBy(
            asc(accountingDimensions.dimensionType),
            asc(accountingDimensions.code),
          ),
        db
          .select({
            dimensionId: journalLineDimensions.dimensionId,
            total: count(),
          })
          .from(journalLineDimensions)
          .where(eq(journalLineDimensions.companyId, company.id))
          .groupBy(journalLineDimensions.dimensionId),
        db
          .select({
            dimensionId: accountingDimensionRules.dimensionId,
            total: count(),
          })
          .from(accountingDimensionRules)
          .where(eq(accountingDimensionRules.companyId, company.id))
          .groupBy(accountingDimensionRules.dimensionId),
        db
          .select({
            id: accountingDimensionRules.id,
            companyId: accountingDimensionRules.companyId,
            dimensionId: accountingDimensionRules.dimensionId,
            dimensionCode: accountingDimensions.code,
            dimensionName: accountingDimensions.name,
            dimensionType: accountingDimensions.dimensionType,
            accountId: accountingDimensionRules.accountId,
            accountCode: accountNodes.code,
            accountName: accountNodes.name,
            keywordPattern: accountingDimensionRules.keywordPattern,
            priority: accountingDimensionRules.priority,
            isActive: accountingDimensionRules.isActive,
            createdAt: accountingDimensionRules.createdAt,
          })
          .from(accountingDimensionRules)
          .innerJoin(
            accountingDimensions,
            eq(accountingDimensionRules.dimensionId, accountingDimensions.id),
          )
          .leftJoin(
            accountNodes,
            eq(accountingDimensionRules.accountId, accountNodes.id),
          )
          .where(
            and(
              eq(accountingDimensionRules.companyId, company.id),
              ...(data.dimensionType
                ? [eq(accountingDimensions.dimensionType, data.dimensionType)]
                : []),
              ...(!includeInactive
                ? [eq(accountingDimensionRules.isActive, true)]
                : []),
            ),
          )
          .orderBy(
            asc(accountingDimensionRules.priority),
            asc(accountingDimensionRules.createdAt),
          ),
      ]);

      const allocMap = new Map<string, number>();
      for (const item of allocCounts) {
        allocMap.set(item.dimensionId, item.total);
      }
      const ruleCountMap = new Map<string, number>();
      for (const item of ruleCounts) {
        ruleCountMap.set(item.dimensionId, item.total);
      }

      return success({
        reportCompanyId: company.id,
        reportCompanyName: company.name,
        canWrite: WRITE_ROLES.has(memberResult.data.role),
        dimensions: dimRows.map((row) => ({
          id: row.id,
          companyId: row.companyId,
          dimensionType: row.dimensionType,
          code: row.code,
          name: row.name,
          description: row.description,
          isActive: row.isActive,
          allocationCount: allocMap.get(row.id) ?? 0,
          ruleCount: ruleCountMap.get(row.id) ?? 0,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        })),
        rules: ruleRows.map((row) => ({
          id: row.id,
          companyId: row.companyId,
          dimensionId: row.dimensionId,
          dimensionCode: row.dimensionCode,
          dimensionName: row.dimensionName,
          dimensionType: row.dimensionType,
          accountId: row.accountId,
          accountCode: row.accountCode,
          accountName: row.accountName,
          keywordPattern: row.keywordPattern,
          priority: row.priority,
          isActive: row.isActive,
          createdAt: row.createdAt.toISOString(),
        })),
      });
    } catch (error) {
      logger.error("Error listing accounting dimensions", parseError(error));
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  static async save(
    data: DimensionsSaveRequest,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<DimensionsSaveResponse>> {
    const { t } = scopedTranslation.scopedT(locale);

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

    try {
      return await db.transaction(async (tx) => {
        const company = await lockLedgerCompany(tx, data.companyId);
        if (!company) {
          return fail({
            message: t("errors.forbidden.title"),
            errorType: ErrorResponseTypes.FORBIDDEN,
          });
        }

        const now = new Date();

        if (data.action === "CREATE_DIMENSION") {
          if (!data.dimensionType || !data.code || !data.name) {
            return fail({
              message: t("validation.missingRequiredFields"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }
          const code = data.code.trim();
          const name = data.name.trim();
          const [existing] = await tx
            .select({ id: accountingDimensions.id })
            .from(accountingDimensions)
            .where(
              and(
                eq(accountingDimensions.companyId, data.companyId),
                eq(accountingDimensions.dimensionType, data.dimensionType),
                eq(accountingDimensions.code, code),
              ),
            )
            .limit(1);
          if (existing) {
            return fail({
              message: t("validation.duplicateCode"),
              errorType: ErrorResponseTypes.CONFLICT,
            });
          }

          const [created] = await tx
            .insert(accountingDimensions)
            .values({
              companyId: data.companyId,
              dimensionType: data.dimensionType,
              code,
              name,
              description: data.description?.trim() || null,
              isActive: data.isActive ?? true,
              createdByUserId: userId,
              createdAt: now,
              updatedAt: now,
            })
            .returning();

          if (!created) {
            return fail({
              message: t("errors.server.title"),
              errorType: ErrorResponseTypes.INTERNAL_ERROR,
            });
          }

          return success({
            scopeCompanyId: data.companyId,
            actionOut: data.action,
            dimension: {
              id: created.id,
              companyId: created.companyId,
              dimensionType: created.dimensionType,
              code: created.code,
              name: created.name,
              description: created.description,
              isActive: created.isActive,
              allocationCount: 0,
              ruleCount: 0,
              createdAt: created.createdAt.toISOString(),
              updatedAt: created.updatedAt.toISOString(),
            },
            rule: null,
          });
        }

        if (
          data.action === "UPDATE_DIMENSION" ||
          data.action === "DEACTIVATE_DIMENSION"
        ) {
          if (!data.dimensionId) {
            return fail({
              message: t("validation.missingRequiredFields"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }
          const [existing] = await tx
            .select()
            .from(accountingDimensions)
            .where(eq(accountingDimensions.id, data.dimensionId))
            .limit(1);
          if (!existing) {
            return fail({
              message: t("validation.dimensionNotFound"),
              errorType: ErrorResponseTypes.NOT_FOUND,
            });
          }
          if (existing.companyId !== data.companyId) {
            return fail({
              message: t("validation.foreignResource"),
              errorType: ErrorResponseTypes.FORBIDDEN,
            });
          }

          const nextType = data.dimensionType ?? existing.dimensionType;
          const nextCode = data.code?.trim() ?? existing.code;
          const nextName = data.name?.trim() ?? existing.name;
          const nextDescription =
            data.description !== undefined
              ? data.description?.trim() || null
              : existing.description;
          const nextActive =
            data.action === "DEACTIVATE_DIMENSION"
              ? false
              : (data.isActive ?? existing.isActive);

          if (
            nextType !== existing.dimensionType ||
            nextCode !== existing.code
          ) {
            const [dup] = await tx
              .select({ id: accountingDimensions.id })
              .from(accountingDimensions)
              .where(
                and(
                  eq(accountingDimensions.companyId, data.companyId),
                  eq(accountingDimensions.dimensionType, nextType),
                  eq(accountingDimensions.code, nextCode),
                  ne(accountingDimensions.id, existing.id),
                ),
              )
              .limit(1);
            if (dup) {
              return fail({
                message: t("validation.duplicateCode"),
                errorType: ErrorResponseTypes.CONFLICT,
              });
            }
          }

          const [updated] = await tx
            .update(accountingDimensions)
            .set({
              dimensionType: nextType,
              code: nextCode,
              name: nextName,
              description: nextDescription,
              isActive: nextActive,
              updatedAt: now,
            })
            .where(
              and(
                eq(accountingDimensions.id, existing.id),
                eq(accountingDimensions.companyId, data.companyId),
              ),
            )
            .returning();

          if (!updated) {
            return fail({
              message: t("errors.server.title"),
              errorType: ErrorResponseTypes.INTERNAL_ERROR,
            });
          }

          return success({
            scopeCompanyId: data.companyId,
            actionOut: data.action,
            dimension: {
              id: updated.id,
              companyId: updated.companyId,
              dimensionType: updated.dimensionType,
              code: updated.code,
              name: updated.name,
              description: updated.description,
              isActive: updated.isActive,
              allocationCount: 0,
              ruleCount: 0,
              createdAt: updated.createdAt.toISOString(),
              updatedAt: updated.updatedAt.toISOString(),
            },
            rule: null,
          });
        }

        if (data.action === "CREATE_RULE") {
          if (!data.dimensionId) {
            return fail({
              message: t("validation.missingRequiredFields"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }
          const [dim] = await tx
            .select()
            .from(accountingDimensions)
            .where(eq(accountingDimensions.id, data.dimensionId))
            .limit(1);
          if (!dim) {
            return fail({
              message: t("validation.dimensionNotFound"),
              errorType: ErrorResponseTypes.NOT_FOUND,
            });
          }
          if (dim.companyId !== data.companyId) {
            return fail({
              message: t("validation.foreignResource"),
              errorType: ErrorResponseTypes.FORBIDDEN,
            });
          }
          if (!dim.isActive) {
            return fail({
              message: t("validation.dimensionInactive"),
              errorType: ErrorResponseTypes.CONFLICT,
            });
          }

          const accountId = data.accountId ?? null;
          const keywordPattern = data.keywordPattern?.trim() || null;
          if (!accountId && !keywordPattern) {
            return fail({
              message: t("validation.ruleMatcherRequired"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }

          let accountCode: string | null = null;
          let accountName: string | null = null;
          if (accountId) {
            const validAccount = await haveCompanyAccounts(tx, data.companyId, [
              accountId,
            ]);
            if (!validAccount) {
              return fail({
                message: t("validation.invalidAccount"),
                errorType: ErrorResponseTypes.VALIDATION_ERROR,
              });
            }
            const [acct] = await tx
              .select({ code: accountNodes.code, name: accountNodes.name })
              .from(accountNodes)
              .where(eq(accountNodes.id, accountId))
              .limit(1);
            accountCode = acct?.code ?? null;
            accountName = acct?.name ?? null;
          }

          const [createdRule] = await tx
            .insert(accountingDimensionRules)
            .values({
              companyId: data.companyId,
              dimensionId: dim.id,
              accountId,
              keywordPattern,
              priority: data.priority ?? 100,
              isActive: data.isActive ?? true,
              createdAt: now,
            })
            .returning();

          if (!createdRule) {
            return fail({
              message: t("errors.server.title"),
              errorType: ErrorResponseTypes.INTERNAL_ERROR,
            });
          }

          return success({
            scopeCompanyId: data.companyId,
            actionOut: data.action,
            dimension: null,
            rule: {
              id: createdRule.id,
              companyId: createdRule.companyId,
              dimensionId: createdRule.dimensionId,
              dimensionCode: dim.code,
              dimensionName: dim.name,
              dimensionType: dim.dimensionType,
              accountId: createdRule.accountId,
              accountCode,
              accountName,
              keywordPattern: createdRule.keywordPattern,
              priority: createdRule.priority,
              isActive: createdRule.isActive,
              createdAt: createdRule.createdAt.toISOString(),
            },
          });
        }

        if (data.action === "UPDATE_RULE") {
          if (!data.ruleId) {
            return fail({
              message: t("validation.missingRequiredFields"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }
          const [existingRule] = await tx
            .select()
            .from(accountingDimensionRules)
            .where(eq(accountingDimensionRules.id, data.ruleId))
            .limit(1);
          if (!existingRule) {
            return fail({
              message: t("validation.ruleNotFound"),
              errorType: ErrorResponseTypes.NOT_FOUND,
            });
          }
          if (existingRule.companyId !== data.companyId) {
            return fail({
              message: t("validation.foreignResource"),
              errorType: ErrorResponseTypes.FORBIDDEN,
            });
          }

          const nextDimensionId = data.dimensionId ?? existingRule.dimensionId;
          const [dim] = await tx
            .select()
            .from(accountingDimensions)
            .where(eq(accountingDimensions.id, nextDimensionId))
            .limit(1);
          if (!dim) {
            return fail({
              message: t("validation.dimensionNotFound"),
              errorType: ErrorResponseTypes.NOT_FOUND,
            });
          }
          if (dim.companyId !== data.companyId) {
            return fail({
              message: t("validation.foreignResource"),
              errorType: ErrorResponseTypes.FORBIDDEN,
            });
          }

          const nextAccountId =
            data.accountId !== undefined
              ? data.accountId
              : existingRule.accountId;
          const nextKeyword =
            data.keywordPattern !== undefined
              ? data.keywordPattern?.trim() || null
              : existingRule.keywordPattern;
          if (!nextAccountId && !nextKeyword) {
            return fail({
              message: t("validation.ruleMatcherRequired"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }

          let accountCode: string | null = null;
          let accountName: string | null = null;
          if (nextAccountId) {
            const validAccount = await haveCompanyAccounts(tx, data.companyId, [
              nextAccountId,
            ]);
            if (!validAccount) {
              return fail({
                message: t("validation.invalidAccount"),
                errorType: ErrorResponseTypes.VALIDATION_ERROR,
              });
            }
            const [acct] = await tx
              .select({ code: accountNodes.code, name: accountNodes.name })
              .from(accountNodes)
              .where(eq(accountNodes.id, nextAccountId))
              .limit(1);
            accountCode = acct?.code ?? null;
            accountName = acct?.name ?? null;
          }

          const [updatedRule] = await tx
            .update(accountingDimensionRules)
            .set({
              dimensionId: nextDimensionId,
              accountId: nextAccountId,
              keywordPattern: nextKeyword,
              priority: data.priority ?? existingRule.priority,
              isActive: data.isActive ?? existingRule.isActive,
            })
            .where(
              and(
                eq(accountingDimensionRules.id, existingRule.id),
                eq(accountingDimensionRules.companyId, data.companyId),
              ),
            )
            .returning();

          if (!updatedRule) {
            return fail({
              message: t("errors.server.title"),
              errorType: ErrorResponseTypes.INTERNAL_ERROR,
            });
          }

          return success({
            scopeCompanyId: data.companyId,
            actionOut: data.action,
            dimension: null,
            rule: {
              id: updatedRule.id,
              companyId: updatedRule.companyId,
              dimensionId: updatedRule.dimensionId,
              dimensionCode: dim.code,
              dimensionName: dim.name,
              dimensionType: dim.dimensionType,
              accountId: updatedRule.accountId,
              accountCode,
              accountName,
              keywordPattern: updatedRule.keywordPattern,
              priority: updatedRule.priority,
              isActive: updatedRule.isActive,
              createdAt: updatedRule.createdAt.toISOString(),
            },
          });
        }

        // DELETE_RULE
        if (!data.ruleId) {
          return fail({
            message: t("validation.missingRequiredFields"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }
        const [existingRule] = await tx
          .select()
          .from(accountingDimensionRules)
          .where(eq(accountingDimensionRules.id, data.ruleId))
          .limit(1);
        if (!existingRule) {
          return fail({
            message: t("validation.ruleNotFound"),
            errorType: ErrorResponseTypes.NOT_FOUND,
          });
        }
        if (existingRule.companyId !== data.companyId) {
          return fail({
            message: t("validation.foreignResource"),
            errorType: ErrorResponseTypes.FORBIDDEN,
          });
        }
        await tx
          .delete(accountingDimensionRules)
          .where(
            and(
              eq(accountingDimensionRules.id, existingRule.id),
              eq(accountingDimensionRules.companyId, data.companyId),
            ),
          );

        return success({
          scopeCompanyId: data.companyId,
          actionOut: data.action,
          dimension: null,
          rule: null,
        });
      });
    } catch (error) {
      logger.error("Error saving accounting dimension", parseError(error));
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
