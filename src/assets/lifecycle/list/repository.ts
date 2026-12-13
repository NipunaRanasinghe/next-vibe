import "server-only";

import { and, asc, desc, eq, inArray } from "drizzle-orm";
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
  accountNodes,
  journalEntries,
  journalEntryLines,
} from "@/chart-of-accounts/db";
import { LineType } from "@/chart-of-accounts/enum";
import { companies } from "@/companies/db";
import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";

import { fixedAssets } from "../../db";
import { fixedAssetLifecycleEvents } from "../db";
import { scopedTranslation } from "../i18n";
import type {
  AssetLifecycleListRequest,
  AssetLifecycleListResponse,
} from "./definition";

function canWriteAssetLifecycle(role: string): boolean {
  return (
    role === CompanyMemberRole.OWNER ||
    role === CompanyMemberRole.ADMIN ||
    role === CompanyMemberRole.ACCOUNTANT
  );
}

export class AssetLifecycleListRepository {
  static async list(
    data: AssetLifecycleListRequest,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<AssetLifecycleListResponse>> {
    const { t } = scopedTranslation.scopedT(locale);
    try {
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

      const [company] = await db
        .select({ id: companies.id, currency: companies.currency })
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

      const rows = await db
        .select({
          id: fixedAssetLifecycleEvents.id,
          companyId: fixedAssetLifecycleEvents.companyId,
          assetId: fixedAssetLifecycleEvents.assetId,
          inventoryNumber: fixedAssets.inventoryNumber,
          assetName: fixedAssets.name,
          eventType: fixedAssetLifecycleEvents.eventType,
          eventDate: fixedAssetLifecycleEvents.eventDate,
          currency: fixedAssetLifecycleEvents.currency,
          amountCents: fixedAssetLifecycleEvents.amountCents,
          accumulatedDepreciationCents:
            fixedAssetLifecycleEvents.accumulatedDepreciationCents,
          proceedsCents: fixedAssetLifecycleEvents.proceedsCents,
          netBookValueCents: fixedAssetLifecycleEvents.netBookValueCents,
          gainOrLossCents: fixedAssetLifecycleEvents.gainOrLossCents,
          journalEntryId: fixedAssetLifecycleEvents.journalEntryId,
          journalEntryNumber: journalEntries.entryNumber,
          notes: fixedAssetLifecycleEvents.notes,
          idempotencyKey: fixedAssetLifecycleEvents.idempotencyKey,
          createdAt: fixedAssetLifecycleEvents.createdAt,
        })
        .from(fixedAssetLifecycleEvents)
        .innerJoin(
          fixedAssets,
          eq(fixedAssets.id, fixedAssetLifecycleEvents.assetId),
        )
        .innerJoin(
          journalEntries,
          eq(journalEntries.id, fixedAssetLifecycleEvents.journalEntryId),
        )
        .where(
          and(
            eq(fixedAssetLifecycleEvents.companyId, data.companyId),
            data.assetId
              ? eq(fixedAssetLifecycleEvents.assetId, data.assetId)
              : undefined,
            data.eventType
              ? eq(fixedAssetLifecycleEvents.eventType, data.eventType)
              : undefined,
          ),
        )
        .orderBy(
          desc(fixedAssetLifecycleEvents.eventDate),
          desc(fixedAssetLifecycleEvents.createdAt),
          desc(fixedAssetLifecycleEvents.id),
        );

      const entryIds = rows.map((row) => row.journalEntryId);
      const linesByEntryId = new Map<
        string,
        AssetLifecycleListResponse["events"][number]["lines"]
      >();

      if (entryIds.length > 0) {
        const lineRows = await db
          .select({
            journalEntryId: journalEntryLines.journalEntryId,
            accountId: journalEntryLines.accountId,
            accountCode: accountNodes.code,
            accountName: accountNodes.name,
            type: journalEntryLines.type,
            amount: journalEntryLines.amount,
            currency: journalEntryLines.currency,
          })
          .from(journalEntryLines)
          .innerJoin(
            accountNodes,
            eq(accountNodes.id, journalEntryLines.accountId),
          )
          .where(inArray(journalEntryLines.journalEntryId, entryIds))
          .orderBy(asc(journalEntryLines.sortOrder), asc(journalEntryLines.id));

        for (const line of lineRows) {
          const existing = linesByEntryId.get(line.journalEntryId) ?? [];
          existing.push({
            accountId: line.accountId,
            accountCode: line.accountCode,
            accountName: line.accountName,
            side: line.type === LineType.DEBIT ? "DEBIT" : "CREDIT",
            amountCents: Math.round(line.amount * 100),
            currency: line.currency,
          });
          linesByEntryId.set(line.journalEntryId, existing);
        }
      }

      return success({
        scopeCompanyId: data.companyId,
        currency: (company.currency ?? "EUR").toUpperCase(),
        canWrite: canWriteAssetLifecycle(auth.data.role),
        total: rows.length,
        events: rows.map((row) => ({
          id: row.id,
          companyId: row.companyId,
          assetId: row.assetId,
          inventoryNumber: row.inventoryNumber,
          assetName: row.assetName,
          eventType: row.eventType,
          eventDate: row.eventDate,
          currency: row.currency,
          amountCents: row.amountCents,
          accumulatedDepreciationCents: row.accumulatedDepreciationCents,
          proceedsCents: row.proceedsCents,
          netBookValueCents: row.netBookValueCents,
          gainOrLossCents: row.gainOrLossCents,
          journalEntryId: row.journalEntryId,
          journalEntryNumber: row.journalEntryNumber,
          notes: row.notes,
          idempotencyKey: row.idempotencyKey,
          lines: linesByEntryId.get(row.journalEntryId) ?? [],
          createdAt: row.createdAt.toISOString(),
        })),
      });
    } catch (error) {
      logger.error(
        "Failed to list fixed asset lifecycle events",
        parseError(error),
      );
      return fail({
        message: t("errors.server.description"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
