import "server-only";

import { randomUUID } from "node:crypto";

import { and, eq, inArray } from "drizzle-orm";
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

import { accountNodes, journalEntries } from "@/chart-of-accounts/db";
import { JournalSourceType, LineType } from "@/chart-of-accounts/enum";
import { postJournalEntry } from "@/chart-of-accounts/shared/auto-post";
import { lockLedgerCompany } from "@/chart-of-accounts/shared/ledger-write";
import { CompanyMemberRole } from "@/companies/enum";
import { ledgerDecimalUnits } from "@/finance/monthly-profit/amount";

import { fixedAssets } from "../../../db";
import { AssetStatus } from "../../../enum";
import { fixedAssetLifecycleEvents } from "../../../lifecycle/db";
import { hasOpenPeriodForDate } from "../../../lifecycle/post/repository";
import {
  type AssetRegisterTranslationKey,
  scopedTranslation,
} from "../../i18n";
import { registerCompany, type RegisterTransaction } from "../../server";
import { effectiveLowValuePolicy } from "../list/repository";
import type {
  LowValueExpenseRequest,
  LowValueExpenseResponse,
} from "./definition";

type RefusalType = (typeof ErrorResponseTypes)[keyof typeof ErrorResponseTypes];

async function replay(
  tx: RegisterTransaction,
  companyId: string,
  idempotencyKey: string,
): Promise<LowValueExpenseResponse | null> {
  const [row] = await tx
    .select({
      eventId: fixedAssetLifecycleEvents.id,
      journalEntryId: fixedAssetLifecycleEvents.journalEntryId,
      journalEntryNumber: journalEntries.entryNumber,
      amountCents: fixedAssetLifecycleEvents.amountCents,
      currency: fixedAssetLifecycleEvents.currency,
    })
    .from(fixedAssetLifecycleEvents)
    .innerJoin(
      journalEntries,
      eq(journalEntries.id, fixedAssetLifecycleEvents.journalEntryId),
    )
    .where(
      and(
        eq(fixedAssetLifecycleEvents.companyId, companyId),
        eq(fixedAssetLifecycleEvents.idempotencyKey, idempotencyKey),
      ),
    )
    .limit(1);
  if (!row) {
    return null;
  }
  return {
    eventId: row.eventId,
    journalEntryId: row.journalEntryId,
    journalEntryNumber: row.journalEntryNumber,
    amount: (row.amountCents / 100).toFixed(4),
    currency: row.currency,
    idempotentReplay: true,
  };
}

export class LowValueExpenseRepository {
  static async expense(
    data: LowValueExpenseRequest,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<LowValueExpenseResponse>> {
    const { t } = scopedTranslation.scopedT(locale);
    const refuse = (
      key: AssetRegisterTranslationKey,
      errorType: RefusalType,
    ): ResponseType<LowValueExpenseResponse> =>
      fail({ message: t(key), errorType });
    if (data.expenseAccountId === data.clearingAccountId) {
      return fail({
        message: t("errors.accountsInvalid"),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }
    try {
      const result = await db.transaction(
        async (tx): Promise<ResponseType<LowValueExpenseResponse>> => {
          const ledger = await lockLedgerCompany(tx, data.companyId);
          const company = await registerCompany(
            userId,
            data.companyId,
            CompanyMemberRole.ACCOUNTANT,
            logger,
            locale,
            tx,
          );
          if (!company.success) {
            return company;
          }
          if (!ledger) {
            return refuse(
              "errors.forbidden.description",
              ErrorResponseTypes.FORBIDDEN,
            );
          }
          const idempotencyKey = `low-value:${data.assetId}`;
          const previous = await replay(tx, data.companyId, idempotencyKey);
          if (previous) {
            return success(previous);
          }

          const [asset] = await tx
            .select({
              id: fixedAssets.id,
              inventoryNumber: fixedAssets.inventoryNumber,
              name: fixedAssets.name,
              acquisitionCost: fixedAssets.acquisitionCost,
              currency: fixedAssets.currency,
              acquiredOn: fixedAssets.acquiredOn,
              status: fixedAssets.status,
            })
            .from(fixedAssets)
            .where(
              and(
                eq(fixedAssets.companyId, data.companyId),
                eq(fixedAssets.id, data.assetId),
              ),
            )
            .for("update");
          if (!asset) {
            return refuse(
              "errors.notFound.description",
              ErrorResponseTypes.NOT_FOUND,
            );
          }
          if (asset.status !== AssetStatus.ACQUIRED) {
            return refuse("errors.notAcquired", ErrorResponseTypes.CONFLICT);
          }
          const [posted] = await tx
            .select({ id: fixedAssetLifecycleEvents.id })
            .from(fixedAssetLifecycleEvents)
            .where(
              and(
                eq(fixedAssetLifecycleEvents.companyId, data.companyId),
                eq(fixedAssetLifecycleEvents.assetId, asset.id),
              ),
            )
            .limit(1);
          if (posted) {
            return refuse("errors.alreadyPosted", ErrorResponseTypes.CONFLICT);
          }

          const policy = await effectiveLowValuePolicy(
            tx,
            data.companyId,
            company.data.country,
          );
          if (policy.threshold === null || policy.currency === null) {
            return refuse("errors.noThreshold", ErrorResponseTypes.CONFLICT);
          }
          if (policy.currency !== asset.currency.toUpperCase()) {
            return refuse(
              "errors.currencyMismatch",
              ErrorResponseTypes.VALIDATION_ERROR,
            );
          }
          if (
            ledgerDecimalUnits(asset.acquisitionCost) >
            ledgerDecimalUnits(policy.threshold)
          ) {
            return refuse(
              "errors.aboveThreshold",
              ErrorResponseTypes.VALIDATION_ERROR,
            );
          }
          if (data.eventDate < asset.acquiredOn) {
            return refuse(
              "errors.dateBeforeAcquired",
              ErrorResponseTypes.VALIDATION_ERROR,
            );
          }
          if (
            !(await hasOpenPeriodForDate(tx, data.companyId, data.eventDate))
          ) {
            return refuse("errors.periodClosed", ErrorResponseTypes.CONFLICT);
          }

          const accounts = await tx
            .select({ id: accountNodes.id, subtype: accountNodes.subtype })
            .from(accountNodes)
            .where(
              and(
                eq(accountNodes.companyId, data.companyId),
                eq(accountNodes.isActive, true),
                eq(accountNodes.isPostable, true),
                inArray(accountNodes.id, [
                  data.expenseAccountId,
                  data.clearingAccountId,
                ]),
              ),
            )
            .for("share");
          const expenseAccount = accounts.find(
            (account) => account.id === data.expenseAccountId,
          );
          const clearingAccount = accounts.find(
            (account) => account.id === data.clearingAccountId,
          );
          if (!expenseAccount || !clearingAccount) {
            return refuse(
              "errors.accountsInvalid",
              ErrorResponseTypes.VALIDATION_ERROR,
            );
          }

          const currency = asset.currency.toUpperCase();
          const amount = Number(asset.acquisitionCost);
          const amountCents = Math.round(amount * 100);
          const eventId = randomUUID();
          const journalEntryId = await postJournalEntry(
            {
              companyId: data.companyId,
              date: new Date(`${data.eventDate}T00:00:00.000Z`),
              description: `${asset.inventoryNumber} · ${asset.name}`,
              sourceType: JournalSourceType.MANUAL,
              sourceId: eventId,
              logger,
              postedByUserId: userId,
              lines: [
                {
                  type: LineType.DEBIT,
                  accountNodeId: expenseAccount.id,
                  subtype: expenseAccount.subtype,
                  amount,
                  currency,
                  description: `${asset.inventoryNumber} ${asset.name}`,
                },
                {
                  type: LineType.CREDIT,
                  accountNodeId: clearingAccount.id,
                  subtype: clearingAccount.subtype,
                  amount,
                  currency,
                  description: `${asset.inventoryNumber} ${asset.name}`,
                },
              ],
            },
            tx,
          );
          if (!journalEntryId) {
            return refuse(
              "errors.journalPostFailed",
              ErrorResponseTypes.CONFLICT,
            );
          }
          await tx.insert(fixedAssetLifecycleEvents).values({
            id: eventId,
            companyId: data.companyId,
            assetId: asset.id,
            eventType: "LOW_VALUE_EXPENSE",
            eventDate: data.eventDate,
            currency,
            amountCents,
            netBookValueCents: 0,
            journalEntryId,
            notes: data.notes?.trim() ? data.notes.trim() : null,
            idempotencyKey,
            createdByUserId: userId,
          });
          const posted2 = await replay(tx, data.companyId, idempotencyKey);
          if (!posted2) {
            tx.rollback();
            return refuse(
              "errors.journalPostFailed",
              ErrorResponseTypes.CONFLICT,
            );
          }
          return success({
            ...posted2,
            amount: asset.acquisitionCost,
            idempotentReplay: false,
          });
        },
      );
      return result;
    } catch (error) {
      logger.error("Failed to expense a low-value asset", parseError(error));
      return fail({
        message: t("errors.server.description"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
