import "server-only";

import { randomUUID } from "node:crypto";

import { and, asc, eq, gte, inArray, lt, ne } from "drizzle-orm";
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
  accountingPeriods,
  accountNodes,
  journalEntries,
  journalEntryLines,
} from "@/chart-of-accounts/db";
import {
  JournalSourceType,
  LineType,
  PeriodStatus,
} from "@/chart-of-accounts/enum";
import { postJournalEntry } from "@/chart-of-accounts/shared/auto-post";
import {
  accountingDay,
  nextAccountingDay,
} from "@/chart-of-accounts/shared/journal-validation";
import {
  findOpenPeriod,
  type LedgerTransaction,
  lockLedgerCompany,
} from "@/chart-of-accounts/shared/ledger-write";
import { accountingYearClosings } from "@/chart-of-accounts/year-end/db";
import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";

import { fixedAssets } from "../../db";
import {
  buildLifecyclePostingPlan,
  centsToMajorAmount,
  type LifecyclePlanValidationError,
} from "../accounting";
import { fixedAssetLifecycleEvents } from "../db";
import { type AssetLifecycleTranslationKey, scopedTranslation } from "../i18n";
import type {
  AssetLifecyclePostRequest,
  AssetLifecyclePostResponse,
} from "./definition";

const VALIDATION_ERROR_KEYS: Record<
  LifecyclePlanValidationError,
  AssetLifecycleTranslationKey
> = {
  INVALID_AMOUNT: "errors.invalidAmount",
  INVALID_ACCUMULATED_DEP: "errors.invalidAccumulatedDep",
  INVALID_PROCEEDS: "errors.invalidProceeds",
  MISSING_CLEARING_ACCOUNT: "errors.missingClearingAccount",
  MISSING_ACCUMULATED_DEP_ACCOUNT: "errors.missingAccumulatedDepAccount",
  MISSING_RECEIVABLE_ACCOUNT: "errors.missingReceivableAccount",
  MISSING_DISPOSAL_GAIN_ACCOUNT: "errors.missingDisposalGainAccount",
  MISSING_DISPOSAL_LOSS_ACCOUNT: "errors.missingDisposalLossAccount",
  UNBALANCED_LINES: "errors.unbalancedLines",
};

function mapValidationError(
  error: LifecyclePlanValidationError,
): AssetLifecycleTranslationKey {
  return VALIDATION_ERROR_KEYS[error];
}

export async function hasOpenPeriodForDate(
  tx: LedgerTransaction,
  companyId: string,
  eventDateIso: string,
): Promise<boolean> {
  const date = new Date(`${eventDateIso}T00:00:00.000Z`);
  const [closedYear] = await tx
    .select({ id: accountingYearClosings.id })
    .from(accountingYearClosings)
    .where(
      and(
        eq(accountingYearClosings.companyId, companyId),
        gte(accountingYearClosings.yearEnd, eventDateIso),
      ),
    )
    .limit(1);
  if (closedYear) {
    return false;
  }

  const [blockedPeriod] = await tx
    .select({ id: accountingPeriods.id })
    .from(accountingPeriods)
    .where(
      and(
        eq(accountingPeriods.companyId, companyId),
        ne(accountingPeriods.status, PeriodStatus.OPEN),
        lt(accountingPeriods.startDate, nextAccountingDay(date)),
        gte(accountingPeriods.endDate, accountingDay(date)),
      ),
    )
    .limit(1);
  if (blockedPeriod) {
    return false;
  }

  const openPeriod = await findOpenPeriod(tx, companyId, date);
  return Boolean(openPeriod);
}

async function hydratePostedEvent(
  tx: LedgerTransaction,
  eventId: string,
  companyId: string,
  idempotentReplay: boolean,
): Promise<AssetLifecyclePostResponse | null> {
  const [row] = await tx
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
        eq(fixedAssetLifecycleEvents.id, eventId),
        eq(fixedAssetLifecycleEvents.companyId, companyId),
      ),
    )
    .limit(1);

  if (!row) {
    return null;
  }

  const lineRows = await tx
    .select({
      accountId: journalEntryLines.accountId,
      accountCode: accountNodes.code,
      accountName: accountNodes.name,
      type: journalEntryLines.type,
      amount: journalEntryLines.amount,
      currency: journalEntryLines.currency,
    })
    .from(journalEntryLines)
    .innerJoin(accountNodes, eq(accountNodes.id, journalEntryLines.accountId))
    .where(eq(journalEntryLines.journalEntryId, row.journalEntryId))
    .orderBy(asc(journalEntryLines.sortOrder), asc(journalEntryLines.id));

  let totalDebitCents = 0;
  let totalCreditCents = 0;
  const postedLines = lineRows.map((line) => {
    const amountCents = Math.round(line.amount * 100);
    const side: "DEBIT" | "CREDIT" =
      line.type === LineType.DEBIT ? "DEBIT" : "CREDIT";
    if (side === "DEBIT") {
      totalDebitCents += amountCents;
    } else {
      totalCreditCents += amountCents;
    }
    return {
      accountId: line.accountId,
      accountCode: line.accountCode,
      accountName: line.accountName,
      side,
      amountCents,
      currency: line.currency,
    };
  });

  return {
    id: row.id,
    companyIdOut: row.companyId,
    assetIdOut: row.assetId,
    inventoryNumber: row.inventoryNumber,
    assetName: row.assetName,
    eventTypeOut: row.eventType,
    eventDateOut: row.eventDate,
    currency: row.currency,
    amountCentsOut: row.amountCents,
    accumulatedDepreciationCentsOut: row.accumulatedDepreciationCents,
    proceedsCentsOut: row.proceedsCents,
    netBookValueCents: row.netBookValueCents,
    gainOrLossCents: row.gainOrLossCents,
    journalEntryId: row.journalEntryId,
    journalEntryNumber: row.journalEntryNumber,
    idempotentReplay,
    totalDebitCents,
    totalCreditCents,
    postedLines,
    notesOut: row.notes,
    createdAt: row.createdAt.toISOString(),
  };
}

export class AssetLifecyclePostRepository {
  static async post(
    data: AssetLifecyclePostRequest,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<AssetLifecyclePostResponse>> {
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

      const planResult = buildLifecyclePostingPlan({
        eventType: data.eventType,
        amountCents: data.amountCents,
        accumulatedDepreciationCents: data.accumulatedDepreciationCents,
        proceedsCents: data.proceedsCents,
        accounts: {
          assetAccountId: data.assetAccountId,
          clearingAccountId: data.clearingAccountId,
          accumulatedDepAccountId: data.accumulatedDepAccountId,
          receivableOrClearingAccountId: data.receivableOrClearingAccountId,
          disposalGainAccountId: data.disposalGainAccountId,
          disposalLossAccountId: data.disposalLossAccountId,
        },
      });
      if (!planResult.valid) {
        return fail({
          message: t(mapValidationError(planResult.error)),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }
      const { plan } = planResult;

      return await db.transaction(async (tx) => {
        const company = await lockLedgerCompany(tx, data.companyId);
        if (!company) {
          return fail({
            message: t("errors.forbidden.description"),
            errorType: ErrorResponseTypes.FORBIDDEN,
          });
        }

        const membership = await CompanyAuthRepository.requireMember(
          userId,
          data.companyId,
          CompanyMemberRole.ACCOUNTANT,
          logger,
          locale,
          tx,
        );
        if (!membership.success) {
          return membership;
        }

        const trimmedKey = data.idempotencyKey.trim();
        const [existing] = await tx
          .select({ id: fixedAssetLifecycleEvents.id })
          .from(fixedAssetLifecycleEvents)
          .where(
            and(
              eq(fixedAssetLifecycleEvents.companyId, data.companyId),
              eq(fixedAssetLifecycleEvents.idempotencyKey, trimmedKey),
            ),
          )
          .limit(1);

        if (existing) {
          const replay = await hydratePostedEvent(
            tx,
            existing.id,
            data.companyId,
            true,
          );
          if (!replay) {
            return fail({
              message: t("errors.server.description"),
              errorType: ErrorResponseTypes.INTERNAL_ERROR,
            });
          }
          return success(replay);
        }

        const [asset] = await tx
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
          )
          .for("share");

        if (!asset) {
          return fail({
            message: t("errors.notFound.description"),
            errorType: ErrorResponseTypes.NOT_FOUND,
          });
        }

        // A low-value asset was expensed in full: it has no book value to
        // capitalize, improve or dispose of.
        const [lowValueExpense] = await tx
          .select({ id: fixedAssetLifecycleEvents.id })
          .from(fixedAssetLifecycleEvents)
          .where(
            and(
              eq(fixedAssetLifecycleEvents.companyId, data.companyId),
              eq(fixedAssetLifecycleEvents.assetId, asset.id),
              eq(fixedAssetLifecycleEvents.eventType, "LOW_VALUE_EXPENSE"),
            ),
          )
          .limit(1);
        if (lowValueExpense) {
          return fail({
            message: t("errors.lowValueExpensed"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }

        const periodOpen = await hasOpenPeriodForDate(
          tx,
          data.companyId,
          data.eventDate,
        );
        if (!periodOpen) {
          return fail({
            message: t("errors.periodClosed"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }

        const selectedAccounts = await tx
          .select({
            id: accountNodes.id,
            subtype: accountNodes.subtype,
            code: accountNodes.code,
            name: accountNodes.name,
          })
          .from(accountNodes)
          .where(
            and(
              eq(accountNodes.companyId, data.companyId),
              eq(accountNodes.isActive, true),
              eq(accountNodes.isPostable, true),
              inArray(accountNodes.id, plan.requiredAccountIds),
            ),
          )
          .orderBy(asc(accountNodes.id))
          .for("share");

        if (selectedAccounts.length !== plan.requiredAccountIds.length) {
          return fail({
            message: t("errors.accountsInvalid"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        const accountById = new Map(
          selectedAccounts.map((acc) => [acc.id, acc]),
        );
        const currency = asset.currency.toUpperCase();
        const eventId = randomUUID();
        const entryDescription = `${asset.inventoryNumber} · ${data.eventType} · ${asset.name}`;

        const journalLines = [];
        for (const line of plan.lines) {
          const account = accountById.get(line.accountId);
          if (!account) {
            return fail({
              message: t("errors.accountsInvalid"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }
          journalLines.push({
            type: line.side === "DEBIT" ? LineType.DEBIT : LineType.CREDIT,
            accountNodeId: line.accountId,
            subtype: account.subtype,
            amount: centsToMajorAmount(line.amountCents),
            currency,
            description: `${asset.inventoryNumber} ${line.role}`,
          });
        }

        const journalEntryId = await postJournalEntry(
          {
            companyId: data.companyId,
            date: new Date(`${data.eventDate}T00:00:00.000Z`),
            description: entryDescription,
            sourceType: JournalSourceType.MANUAL,
            sourceId: eventId,
            logger,
            postedByUserId: userId,
            lines: journalLines,
          },
          tx,
        );

        if (!journalEntryId) {
          return fail({
            message: t("errors.journalPostFailed"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }

        await tx.insert(fixedAssetLifecycleEvents).values({
          id: eventId,
          companyId: data.companyId,
          assetId: asset.id,
          eventType: data.eventType,
          eventDate: data.eventDate,
          currency,
          amountCents: plan.amountCents,
          accumulatedDepreciationCents: plan.accumulatedDepreciationCents,
          proceedsCents: plan.proceedsCents,
          netBookValueCents: plan.netBookValueCents,
          gainOrLossCents: plan.gainOrLossCents,
          journalEntryId,
          notes: data.notes?.trim() ? data.notes.trim() : null,
          idempotencyKey: trimmedKey,
          createdByUserId: userId,
        });

        const response = await hydratePostedEvent(
          tx,
          eventId,
          data.companyId,
          false,
        );
        if (!response) {
          tx.rollback();
          return fail({
            message: t("errors.server.description"),
            errorType: ErrorResponseTypes.INTERNAL_ERROR,
          });
        }
        return success(response);
      });
    } catch (error) {
      logger.error(
        "Failed to post fixed asset lifecycle event",
        parseError(error),
      );
      return fail({
        message: t("errors.server.description"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
