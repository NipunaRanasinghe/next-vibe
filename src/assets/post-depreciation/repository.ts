import "server-only";

import { createHash, randomUUID } from "node:crypto";

import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  lt,
  lte,
  ne,
  sql,
} from "drizzle-orm";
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
} from "@/chart-of-accounts/db";
import {
  AccountSubtype,
  AccountType,
  JournalEntryStatus,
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

import { type FixedAsset, fixedAssets } from "../db";
import { bookCharge, bookMonthEnd, currencyIncrement } from "./charge";
import { assetDepreciationApprovals, assetDepreciationPostings } from "./db";
import type {
  DepreciationConfirm,
  DepreciationPreview,
  DepreciationReceipt,
  DepreciationScope,
} from "./definition";
import { scopedTranslation } from "./i18n";
import { bookMonthSchema, type DepreciationBlocker } from "./model";

type Actor = {
  userId: string;
  logger: EndpointLogger;
  locale: CountryLanguage;
};
type Posting = typeof assetDepreciationPostings.$inferSelect;
type Approval = typeof assetDepreciationApprovals.$inferSelect;
type Account = Pick<
  typeof accountNodes.$inferSelect,
  "id" | "type" | "subtype" | "code" | "name"
>;
type Prepared = {
  preview: DepreciationPreview;
  plan?: {
    approval: Approval;
    debit: Account;
    credit: Account;
    token: string;
    amount: string;
    currency: string;
  };
};

async function loadReceipt(
  tx: LedgerTransaction,
  posting: Posting,
  locale: CountryLanguage,
): Promise<ResponseType<DepreciationReceipt>> {
  const { t } = scopedTranslation.scopedT(locale);
  const corrupted = fail({
    message: t("errors.history"),
    errorType: ErrorResponseTypes.CONFLICT,
  });
  const entries: DepreciationReceipt["entries"] = [];
  const seen = new Set<string>();
  let nextId: string | null = posting.journalEntryId;
  let previousId: string | null = null;
  while (nextId) {
    if (seen.has(nextId)) {
      return corrupted;
    }
    const [entry] = await tx
      .select()
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.id, nextId),
          eq(journalEntries.companyId, posting.companyId),
        ),
      );
    if (
      !entry ||
      entry.reversalOfId !== previousId ||
      entry.sourceType !== JournalSourceType.MANUAL ||
      (previousId === null && entry.sourceId !== posting.id) ||
      entry.status !==
        (entry.reversedById
          ? JournalEntryStatus.REVERSED
          : JournalEntryStatus.POSTED)
    ) {
      return corrupted;
    }
    entries.push({
      entryId: entry.id,
      entryNumber: entry.entryNumber,
      date: entry.date.toISOString().slice(0, 10),
    });
    seen.add(nextId);
    previousId = nextId;
    nextId = entry.reversedById;
  }

  return success({
    amount: posting.amount,
    currency: posting.currency,
    reversed: entries.length % 2 === 0,
    entries,
  });
}

async function resolvePeriod(
  tx: LedgerTransaction,
  companyId: string,
  bookingDate: string,
): Promise<{ id: string } | { blocker: "year" | "period" }> {
  const date = new Date(bookingDate);
  const [closedYear] = await tx
    .select({ id: accountingYearClosings.id })
    .from(accountingYearClosings)
    .where(
      and(
        eq(accountingYearClosings.companyId, companyId),
        gte(accountingYearClosings.yearEnd, bookingDate),
      ),
    )
    .limit(1);
  if (closedYear) {
    return { blocker: "year" };
  }

  const [blocked] = await tx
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
  const period = blocked
    ? undefined
    : await findOpenPeriod(tx, companyId, date);
  return period ?? { blocker: "period" };
}

async function prepare(
  tx: LedgerTransaction,
  input: DepreciationScope,
  asset: FixedAsset,
  company: { country: string | null; currency: string | null },
  userId: string,
): Promise<Prepared> {
  const now = new Date();
  const bookingDate = bookMonthEnd(input.month);
  const { country, currency } = company;
  const preview: DepreciationPreview = {
    companyScope: asset.companyId,
    assetScope: asset.id,
    assetName: asset.name,
    inventoryNumber: asset.inventoryNumber,
    monthScope: input.month,
    bookingDate,
    blocker: null,
    previewToken: null,
  };
  const block = (blocker: DepreciationBlocker): Prepared => ({
    preview: { ...preview, blocker },
  });
  const increment = currency ? currencyIncrement(currency) : null;
  if (!currency || currency !== asset.currency || increment === null) {
    return block("currency");
  }
  const charge = bookCharge(asset, input.month, increment);
  if ("problem" in charge) {
    return block(charge.problem);
  }
  if (bookingDate > now.toISOString().slice(0, 10)) {
    return block("future");
  }

  const period = await resolvePeriod(tx, asset.companyId, bookingDate);
  if ("blocker" in period) {
    return block(period.blocker);
  }
  if (!country) {
    return block("approval");
  }
  const [approval] = await tx
    .select()
    .from(assetDepreciationApprovals)
    .where(
      and(
        eq(assetDepreciationApprovals.companyId, asset.companyId),
        eq(assetDepreciationApprovals.assetId, asset.id),
        eq(assetDepreciationApprovals.country, country),
        lte(assetDepreciationApprovals.firstMonth, `${input.month}-01`),
      ),
    )
    .orderBy(
      desc(assetDepreciationApprovals.firstMonth),
      asc(sql`${assetDepreciationApprovals.revokedAt} IS NOT NULL`),
      desc(assetDepreciationApprovals.approvedAt),
      asc(assetDepreciationApprovals.id),
    )
    .limit(1);
  if (!approval || approval.revokedAt || approval.approvedAt > now) {
    return block("approval");
  }
  if (approval.currency !== currency) {
    return block("currency");
  }

  const accounts = await tx
    .select({
      id: accountNodes.id,
      type: accountNodes.type,
      subtype: accountNodes.subtype,
      code: accountNodes.code,
      name: accountNodes.name,
    })
    .from(accountNodes)
    .where(
      and(
        eq(accountNodes.companyId, asset.companyId),
        eq(accountNodes.isActive, true),
        eq(accountNodes.isPostable, true),
        inArray(accountNodes.id, [
          approval.expenseAccountId,
          approval.accumulatedAccountId,
        ]),
      ),
    )
    .orderBy(asc(accountNodes.id))
    .for("share");
  const debit = accounts.find(({ id }) => id === approval.expenseAccountId);
  const credit = accounts.find(
    ({ id }) => id === approval.accumulatedAccountId,
  );
  if (
    !debit ||
    !credit ||
    debit.code !== approval.expenseCode ||
    credit.code !== approval.accumulatedCode ||
    debit.type !== AccountType.EXPENSE ||
    debit.subtype === AccountSubtype.TAX_EXPENSE ||
    credit.type !== AccountType.ASSET ||
    credit.subtype !== AccountSubtype.FIXED_ASSET ||
    (country === "SK" &&
      (!/^551(?:[./-]?\d+)?$/u.test(debit.code) ||
        !/^0[78]\d(?:[./-]?\d+)?$/u.test(credit.code)))
  ) {
    return block("accounts");
  }

  const plan = {
    ...charge,
    currency,
    debit: `${debit.code} ${debit.name}`,
    credit: `${credit.code} ${credit.name}`,
    approvalReference: approval.approvalReference,
  };
  const token = createHash("sha256")
    .update(
      JSON.stringify([
        userId,
        asset.companyId,
        asset.id,
        asset.revision,
        asset.inventoryNumber,
        asset.name,
        input.month,
        bookingDate,
        period.id,
        country,
        approval.id,
        debit.id,
        debit.type,
        debit.subtype,
        plan.debit,
        credit.id,
        credit.type,
        credit.subtype,
        plan.credit,
        plan.from,
        plan.through,
        plan.amount,
        plan.currency,
        plan.approvalReference,
      ]),
    )
    .digest("hex");
  return {
    preview: { ...preview, charge: plan, previewToken: token },
    plan: { approval, debit, credit, token, amount: charge.amount, currency },
  };
}

export class AssetDepreciationRepository {
  static async review(
    input: DepreciationScope,
    actor: Actor,
  ): Promise<ResponseType<DepreciationPreview>> {
    return this.withScope(input, actor, async (tx, asset, company, posting) => {
      if (posting) {
        const receipt = await loadReceipt(tx, posting, actor.locale);
        if (!receipt.success) {
          return receipt;
        }
        // History remains visible after a mapping, asset, currency or period changes.
        return success({
          companyScope: asset.companyId,
          assetScope: asset.id,
          assetName: asset.name,
          inventoryNumber: asset.inventoryNumber,
          monthScope: input.month,
          bookingDate: bookMonthEnd(input.month),
          blocker: null,
          previewToken: null,
          receipt: receipt.data,
        });
      }
      const { preview } = await prepare(
        tx,
        input,
        asset,
        company,
        actor.userId,
      );
      return success(preview);
    });
  }

  static async confirm(
    input: DepreciationConfirm,
    actor: Actor,
  ): Promise<ResponseType<DepreciationReceipt>> {
    const { t } = scopedTranslation.scopedT(actor.locale);
    if (!input.confirm) {
      return fail({
        message: t("errors.validation"),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }
    return this.withScope(
      input,
      actor,
      async (tx, asset, company, posting) => {
        if (posting) {
          return posting.previewToken === input.previewToken &&
            posting.postedBy === actor.userId
            ? loadReceipt(tx, posting, actor.locale)
            : fail({
                message: t("errors.posted"),
                errorType: ErrorResponseTypes.CONFLICT,
              });
        }

        const { preview, plan } = await prepare(
          tx,
          input,
          asset,
          company,
          actor.userId,
        );
        if (!plan || plan.token !== input.previewToken) {
          return fail({
            message: preview.blocker
              ? t(`blockers.${preview.blocker}`)
              : t("errors.stale"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }
        const id = randomUUID();
        const entryId = await postJournalEntry(
          {
            companyId: asset.companyId,
            date: new Date(preview.bookingDate),
            description: `${asset.inventoryNumber} / ${input.month}`,
            sourceType: JournalSourceType.MANUAL,
            sourceId: id,
            logger: actor.logger,
            postedByUserId: actor.userId,
            lines: [
              {
                type: LineType.DEBIT,
                accountNodeId: plan.debit.id,
                subtype: plan.debit.subtype,
                amount: Number(plan.amount),
                currency: plan.currency,
              },
              {
                type: LineType.CREDIT,
                accountNodeId: plan.credit.id,
                subtype: plan.credit.subtype,
                amount: Number(plan.amount),
                currency: plan.currency,
              },
            ],
          },
          tx,
        );
        if (!entryId) {
          return fail({
            message: t("errors.server"),
            errorType: ErrorResponseTypes.INTERNAL_ERROR,
          });
        }
        const link = {
          id,
          companyId: asset.companyId,
          assetId: asset.id,
          bookMonth: `${input.month}-01`,
          approvalId: plan.approval.id,
          journalEntryId: entryId,
          amount: plan.amount,
          currency: plan.currency,
          previewToken: plan.token,
          postedBy: actor.userId,
        };
        await tx.insert(assetDepreciationPostings).values(link);
        const receipt = await loadReceipt(tx, link, actor.locale);
        if (!receipt.success) {
          tx.rollback();
        }
        return receipt;
      },
      true,
    );
  }

  private static async withScope<T>(
    input: DepreciationScope,
    actor: Actor,
    execute: (
      tx: LedgerTransaction,
      asset: FixedAsset,
      company: { country: string | null; currency: string | null },
      posting: Posting | undefined,
    ) => Promise<ResponseType<T>>,
    write = false,
  ): Promise<ResponseType<T>> {
    const { t } = scopedTranslation.scopedT(actor.locale);
    if (!bookMonthSchema.safeParse(input.month).success) {
      return fail({
        message: t("errors.validation"),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }
    try {
      const auth = await CompanyAuthRepository.requireMember(
        actor.userId,
        input.companyId,
        CompanyMemberRole.ACCOUNTANT,
        actor.logger,
        actor.locale,
      );
      if (!auth.success) {
        return auth;
      }
      return await db.transaction(async (tx) => {
        // Use the journal lock before acquiring asset, approval or account rows.
        // The same boundary gives preview a consistent view of reversals and closes.
        const company = await lockLedgerCompany(tx, input.companyId);
        if (!company) {
          return fail({
            message: t("errors.forbidden"),
            errorType: ErrorResponseTypes.FORBIDDEN,
          });
        }
        const membership = await CompanyAuthRepository.requireMember(
          actor.userId,
          input.companyId,
          CompanyMemberRole.ACCOUNTANT,
          actor.logger,
          actor.locale,
          tx,
        );
        if (!membership.success) {
          return membership;
        }
        const [asset] = await tx
          .select()
          .from(fixedAssets)
          .where(
            and(
              eq(fixedAssets.companyId, input.companyId),
              eq(fixedAssets.id, input.assetId),
            ),
          )
          .for(write ? "update" : "share");
        if (!asset) {
          return fail({
            message: t("errors.notFound"),
            errorType: ErrorResponseTypes.NOT_FOUND,
          });
        }
        const [posting] = await tx
          .select()
          .from(assetDepreciationPostings)
          .where(
            and(
              eq(assetDepreciationPostings.companyId, input.companyId),
              eq(assetDepreciationPostings.assetId, input.assetId),
              eq(assetDepreciationPostings.bookMonth, `${input.month}-01`),
            ),
          );
        return execute(tx, asset, company, posting);
      });
    } catch (error) {
      actor.logger.error(
        "Error reviewing or posting fixed-asset book depreciation",
        parseError(error),
      );
      return fail({
        message: t("errors.server"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
