/**
 * External Payroll Journal Import List Repository
 *
 * GET  - batches (discrepancy lines, balanced GL preview of reconciled
 *        batches), the company account mapping and the country profile state.
 * POST - saves the company payroll account mapping after verifying that every
 *        account belongs to the company, is active and postable, and has the
 *        account type its payroll leg needs.
 */

import "server-only";

import { and, count, desc, eq, inArray, ne } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import { lockLedgerCompany } from "@/chart-of-accounts/shared/ledger-write";
import { companies } from "@/companies/db";
import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";
import {
  canManageDocumentsInCompanySelection,
  getDocumentCompanies,
} from "@/finance/document-company-scope";
import { documentPage } from "@/finance/document-list";

import {
  payrollAccountMappings,
  payrollImportBatches,
  payrollImportLines,
} from "../db";
import type { PayrollLegKey } from "../enum";
import { scopedTranslation } from "../i18n";
import {
  buildPayrollGlPreview,
  type PayrollBatchTotals,
  type PayrollGlLeg,
} from "../parser";
import { getPayrollProfile } from "../profile";
import {
  expectedAccountType,
  loadCompanyAccounts,
  loadPayrollMapping,
  PAYROLL_LEG_COLUMNS,
  type PayrollAccountInfo,
  resolveSuggestedAccountIds,
  toMappingAccounts,
} from "../shared";
import type {
  PayrollImportListRequestOutput,
  PayrollImportListResponseOutput,
  PayrollMappingSaveRequestOutput,
  PayrollMappingSaveResponseOutput,
} from "./definition";

const MAX_DISCREPANT_LINES_PER_BATCH = 20;

export class PayrollImportListRepository {
  static async listBatches(
    userId: string,
    data: PayrollImportListRequestOutput,
    logger: EndpointLogger,
    locale: CountryLanguage = defaultLocale,
  ): Promise<ResponseType<PayrollImportListResponseOutput>> {
    const { t } = scopedTranslation.scopedT(locale);

    try {
      if (data.companyId) {
        const authResult = await CompanyAuthRepository.requireMember(
          userId,
          data.companyId,
          null,
          logger,
          locale,
        );
        if (!authResult.success) {
          return authResult;
        }
      }

      const memberCompanies = await getDocumentCompanies(
        userId,
        data.companyId,
      );
      const companyNames = new Map(
        memberCompanies.map((company) => [company.id, company.name]),
      );

      const emptyPage = documentPage(0, data.page, data.pageSize);
      const base = {
        totalCount: 0,
        ...emptyPage,
        selectedCompanyId: null,
        selectedCompanyName: null,
        selectedCompanyCurrency: null,
        canManage: false,
        profileStatus: "NOT_CONFIGURED" as const,
        profileId: null,
        mappingConfigured: false,
        disclaimer: t("disclaimer"),
        mappingLegs: [],
        batches: [],
      };

      if (companyNames.size === 0) {
        if (data.companyId) {
          return fail({
            message: t("errors.forbidden.title"),
            errorType: ErrorResponseTypes.FORBIDDEN,
          });
        }
        return success(base);
      }

      const selectedCompany =
        memberCompanies.length === 1
          ? memberCompanies[0]
          : memberCompanies.find((company) => company.id === data.companyId);
      const selectedCompanyId = selectedCompany?.id;

      const canManage = await canManageDocumentsInCompanySelection(
        userId,
        selectedCompanyId,
      );

      const where = and(
        inArray(payrollImportBatches.companyId, [...companyNames.keys()]),
        data.status ? eq(payrollImportBatches.status, data.status) : undefined,
      );

      const [totalRow] = await db
        .select({ total: count() })
        .from(payrollImportBatches)
        .where(where);
      const total = totalRow?.total ?? 0;
      const pagination = documentPage(total, data.page, data.pageSize);
      const offset = (pagination.currentPage - 1) * data.pageSize;

      const rows = await db
        .select()
        .from(payrollImportBatches)
        .where(where)
        .orderBy(
          desc(payrollImportBatches.createdAt),
          desc(payrollImportBatches.id),
        )
        .limit(data.pageSize)
        .offset(offset);

      // Company context: profile state, mapping legs and suggestions.
      let profileStatus: "DRAFT_NEEDS_REVIEW" | "NOT_CONFIGURED" =
        "NOT_CONFIGURED";
      let profileId: string | null = null;
      const mappingRow = selectedCompanyId
        ? await loadPayrollMapping(db, selectedCompanyId)
        : undefined;
      const mappingAccounts = toMappingAccounts(mappingRow);
      let mappingLegs: PayrollImportListResponseOutput["mappingLegs"] = [];
      const accountById = new Map<string, { code: string; name: string }>();

      if (selectedCompanyId) {
        const [companyRow] = await db
          .select({ country: companies.country })
          .from(companies)
          .where(eq(companies.id, selectedCompanyId))
          .limit(1);
        const profile = getPayrollProfile(companyRow?.country);
        if (profile) {
          profileStatus = "DRAFT_NEEDS_REVIEW";
          profileId = profile.id;
        }
        const suggestions = profile
          ? await resolveSuggestedAccountIds(
              db,
              selectedCompanyId,
              profile.suggestedAccountCodes,
            )
          : new Map<PayrollLegKey, PayrollAccountInfo>();
        const mappedIds = mappingAccounts
          ? PAYROLL_LEG_COLUMNS.map(({ key }) => mappingAccounts[key]).filter(
              (id): id is string => id !== null,
            )
          : [];
        const mappedAccounts = await loadCompanyAccounts(
          db,
          selectedCompanyId,
          mappedIds,
        );
        for (const [id, account] of mappedAccounts) {
          accountById.set(id, account);
        }
        mappingLegs = PAYROLL_LEG_COLUMNS.map(({ leg, key }) => {
          const accountId = mappingAccounts ? mappingAccounts[key] : null;
          const account = accountId ? accountById.get(accountId) : undefined;
          const suggested = suggestions.get(leg);
          return {
            legKey: leg,
            accountId: accountId ?? null,
            accountCode: account?.code ?? null,
            accountName: account?.name ?? null,
            suggestedAccountId: suggested?.id ?? null,
            suggestedAccountCode: suggested?.code ?? null,
          };
        });
      }

      const mappingConfigured = mappingAccounts !== null;

      // Discrepant lines for DRAFT batches.
      const draftIds = rows
        .filter((row) => row.status === "DRAFT")
        .map((row) => row.id);
      const discrepantByBatch = new Map<
        string,
        Array<{ employeeRef: string; lineDiscrepancyCents: number }>
      >();
      if (draftIds.length > 0) {
        const discrepantRows = await db
          .select({
            batchId: payrollImportLines.batchId,
            employeeRef: payrollImportLines.employeeRef,
            lineDiscrepancyCents: payrollImportLines.lineDiscrepancyCents,
          })
          .from(payrollImportLines)
          .where(
            and(
              inArray(payrollImportLines.batchId, draftIds),
              ne(payrollImportLines.lineDiscrepancyCents, 0),
            ),
          )
          .orderBy(payrollImportLines.batchId, payrollImportLines.employeeRef);
        for (const line of discrepantRows) {
          const bucket = discrepantByBatch.get(line.batchId) ?? [];
          if (bucket.length < MAX_DISCREPANT_LINES_PER_BATCH) {
            bucket.push({
              employeeRef: line.employeeRef,
              lineDiscrepancyCents: line.lineDiscrepancyCents,
            });
          }
          discrepantByBatch.set(line.batchId, bucket);
        }
      }

      return success({
        totalCount: total,
        ...pagination,
        selectedCompanyId: selectedCompanyId ?? null,
        selectedCompanyName: selectedCompany?.name ?? null,
        selectedCompanyCurrency: selectedCompany?.currency ?? null,
        canManage,
        profileStatus,
        profileId,
        mappingConfigured,
        disclaimer: t("disclaimer"),
        mappingLegs,
        batches: rows.map((row) => {
          const totals: PayrollBatchTotals = {
            employeeCount: row.employeeCount,
            totalGrossCents: row.totalGrossCents,
            totalEmployerSocialCents: row.totalEmployerSocialCents,
            totalEmployerHealthCents: row.totalEmployerHealthCents,
            totalEmployeeSocialCents: row.totalEmployeeSocialCents,
            totalEmployeeHealthCents: row.totalEmployeeHealthCents,
            totalIncomeTaxCents: row.totalIncomeTaxCents,
            totalOtherDeductionsCents: row.totalOtherDeductionsCents,
            totalNetPayableCents: row.totalNetPayableCents,
            totalEmployerCostCents:
              row.totalGrossCents +
              row.totalEmployerSocialCents +
              row.totalEmployerHealthCents,
            totalDebitsCents:
              row.totalGrossCents +
              row.totalEmployerSocialCents +
              row.totalEmployerHealthCents,
            totalCreditsCents:
              row.totalNetPayableCents +
              row.totalIncomeTaxCents +
              row.totalEmployeeSocialCents +
              row.totalEmployerSocialCents +
              row.totalEmployeeHealthCents +
              row.totalEmployerHealthCents +
              row.totalOtherDeductionsCents,
            isBalanced: row.isBalanced,
            discrepancyCents: row.discrepancyCents,
            unbalancedLineCount: 0,
          };
          const previewLegs: PayrollGlLeg[] =
            row.status === "RECONCILED" &&
            mappingAccounts &&
            row.companyId === selectedCompanyId
              ? buildPayrollGlPreview({ totals, mapping: mappingAccounts }).legs
              : [];
          return {
            id: row.id,
            companyId: row.companyId,
            companyName: companyNames.get(row.companyId) ?? null,
            batchNumber: row.batchNumber,
            payrollPeriod: row.payrollPeriod,
            payDate: row.payDate,
            sourceFormat: row.sourceFormat,
            sourceFileName: row.sourceFileName,
            sourceSha256: row.sourceSha256,
            currency: row.currency,
            employeeCount: row.employeeCount,
            totalGrossCents: row.totalGrossCents,
            totalEmployerSocialCents: row.totalEmployerSocialCents,
            totalEmployerHealthCents: row.totalEmployerHealthCents,
            totalEmployeeSocialCents: row.totalEmployeeSocialCents,
            totalEmployeeHealthCents: row.totalEmployeeHealthCents,
            totalIncomeTaxCents: row.totalIncomeTaxCents,
            totalOtherDeductionsCents: row.totalOtherDeductionsCents,
            totalNetPayableCents: row.totalNetPayableCents,
            isBalanced: row.isBalanced,
            discrepancyCents: row.discrepancyCents,
            status: row.status,
            journalEntryId: row.journalEntryId,
            reversalJournalEntryId: row.reversalJournalEntryId,
            notes: row.notes,
            createdAt: row.createdAt,
            postedAt: row.postedAt,
            reversedAt: row.reversedAt,
            discrepantLines: discrepantByBatch.get(row.id) ?? [],
            glPreview: previewLegs.map((leg) => {
              const account = accountById.get(leg.accountId);
              return {
                legKey: leg.legKey,
                side: leg.side,
                accountCode: account?.code ?? null,
                accountName: account?.name ?? null,
                amountCents: leg.amountCents,
              };
            }),
          };
        }),
      });
    } catch (error) {
      logger.error("Failed to list payroll import batches", parseError(error));
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  static async saveMapping(
    userId: string,
    data: PayrollMappingSaveRequestOutput,
    logger: EndpointLogger,
    locale: CountryLanguage = defaultLocale,
  ): Promise<ResponseType<PayrollMappingSaveResponseOutput>> {
    const { t } = scopedTranslation.scopedT(locale);
    let rollbackFailure: ResponseType<PayrollMappingSaveResponseOutput> | null =
      null;

    try {
      const authResult = await CompanyAuthRepository.requireMember(
        userId,
        data.companyId,
        CompanyMemberRole.ACCOUNTANT,
        logger,
        locale,
      );
      if (!authResult.success) {
        return authResult;
      }

      return await db.transaction(async (tx) => {
        const company = await lockLedgerCompany(tx, data.companyId);
        if (!company) {
          return fail({
            message: t("errors.forbidden.description"),
            errorType: ErrorResponseTypes.FORBIDDEN,
          });
        }

        const requested = PAYROLL_LEG_COLUMNS.map(({ leg, key }) => ({
          leg,
          accountId: data[key] ?? null,
        }));
        const accounts = await loadCompanyAccounts(
          tx,
          data.companyId,
          requested
            .map((entry) => entry.accountId)
            .filter((id): id is string => id !== null),
        );

        // Pre-validate everything before the single write below.
        for (const { leg, accountId } of requested) {
          if (accountId === null) {
            continue;
          }
          const account = accounts.get(accountId);
          if (!account || !account.isActive || !account.isPostable) {
            return fail({
              message: t("errors.mappingAccountInvalid"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }
          if (account.type !== expectedAccountType(leg)) {
            return fail({
              message: t("errors.mappingAccountTypeMismatch", {
                account: account.code,
              }),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }
        }

        const now = new Date();
        const values = {
          companyId: data.companyId,
          grossWageExpenseAccountId: data.grossWageExpenseAccountId,
          employerSocialExpenseAccountId: data.employerSocialExpenseAccountId,
          employerHealthExpenseAccountId: data.employerHealthExpenseAccountId,
          netWagesPayableAccountId: data.netWagesPayableAccountId,
          incomeTaxPayableAccountId: data.incomeTaxPayableAccountId,
          socialFundPayableAccountId: data.socialFundPayableAccountId,
          healthFundPayableAccountId: data.healthFundPayableAccountId,
          otherDeductionsPayableAccountId:
            data.otherDeductionsPayableAccountId ?? null,
          updatedByUserId: userId,
          updatedAt: now,
        };
        const [saved] = await tx
          .insert(payrollAccountMappings)
          .values(values)
          .onConflictDoUpdate({
            target: payrollAccountMappings.companyId,
            set: values,
          })
          .returning({
            id: payrollAccountMappings.id,
            updatedAt: payrollAccountMappings.updatedAt,
          });

        if (!saved) {
          rollbackFailure = fail({
            message: t("errors.server.description"),
            errorType: ErrorResponseTypes.INTERNAL_ERROR,
          });
          return tx.rollback();
        }

        logger.info("Payroll account mapping saved", {
          companyId: data.companyId,
          mappingId: saved.id,
        });

        return success({
          saved: true,
          mappingId: saved.id,
          updatedAt: saved.updatedAt,
          disclaimer: t("disclaimer"),
        });
      });
    } catch (error) {
      if (rollbackFailure) {
        return rollbackFailure;
      }
      logger.error("Failed to save payroll account mapping", parseError(error));
      return fail({
        message: t("errors.server.description"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
