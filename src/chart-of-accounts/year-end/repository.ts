import "server-only";

import { createHash, randomUUID } from "node:crypto";

import { and, asc, eq, gt, gte, inArray, lt, ne, sql } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";
import { isAgentPlatform, Platform } from "next-vibe/platforms/platforms";

import { companies } from "@/companies/db";
import { CompanyMemberRole, CompanyType } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";

import { accountingPeriods, journalEntries, journalEntryLines } from "../db";
import {
  JournalEntryStatus,
  JournalSourceType,
  ledgerEntryStatuses,
  LineType,
  PeriodStatus,
} from "../enum";
import { accountingPeriodReopenings } from "../period/[periodId]/reopen/db";
import {
  accountingDay,
  nextAccountingDay,
  validateJournalLines,
} from "../shared/journal-validation";
import {
  haveCompanyAccounts,
  type LedgerTransaction,
  lockLedgerCompany,
  nextJournalEntryNumber,
} from "../shared/ledger-write";
import { accountingYearClosings } from "./db";
import type {
  YearEndConfirmRequest,
  YearEndConfirmResponse,
  YearEndPreviewRequest,
  YearEndPreviewResponse,
} from "./definition";
import { scopedTranslation } from "./i18n";
import { readClosingAccounts, readClosingLedger } from "./ledger";
import {
  amountUnits,
  type BlockerCode,
  decimalAmount,
  evidenceLabels,
  evidenceSchema,
  fiscalYear,
  isoDay,
  openingBridgeLine,
  type PreparedClosing,
  stageCodes,
  type YearEndPosting,
  type YearEndReceipt,
} from "./model";
import { buildClosingPlan } from "./plan";
import { yearEndProfile } from "./profile";

interface JournalLeg {
  accountId: string;
  units: bigint;
  type: typeof LineType.DEBIT | typeof LineType.CREDIT;
}

/** One line per account and side, in first-seen order. */
function mergeJournalLegs(legs: JournalLeg[]): JournalLeg[] {
  const merged = new Map<string, JournalLeg>();
  for (const leg of legs) {
    const key = `${leg.accountId}/${leg.type}`;
    const existing = merged.get(key);
    if (existing) {
      existing.units += leg.units;
    } else {
      merged.set(key, { ...leg });
    }
  }
  return [...merged.values()];
}

export class YearEndRepository {
  static async preview(
    data: YearEndPreviewRequest,
    user: JwtPrivatePayloadType,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<YearEndPreviewResponse>> {
    const { t } = scopedTranslation.scopedT(locale);
    try {
      return await db.transaction(
        async (tx) => {
          const auth = await CompanyAuthRepository.requireMember(
            user.id,
            data.companyId,
            CompanyMemberRole.ACCOUNTANT,
            logger,
            locale,
            tx,
          );
          if (!auth.success) {
            return auth;
          }
          const history = await this.findHistory(tx, data);
          if (history) {
            return success({
              companyScope: data.companyId,
              yearScope: data.year,
              ...history.snapshot,
              blockers: [],
              missingAccounts: [],
              previewToken: null,
              receipt: this.receipt(history),
            });
          }
          const next = await this.prepare(tx, data, user.id, false);
          return success({
            companyScope: data.companyId,
            yearScope: data.year,
            ...next.snapshot,
            blockers: [...next.blockers],
            missingAccounts: next.missingAccounts,
            previewToken: next.token,
          });
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
    } catch (error) {
      logger.error("Could not read the fiscal year-end", parseError(error));
      return fail({
        message: t("errors.server"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  static async confirm(
    data: YearEndConfirmRequest,
    user: JwtPrivatePayloadType,
    logger: EndpointLogger,
    locale: CountryLanguage,
    platform: Platform = Platform.NEXT_API,
  ): Promise<ResponseType<YearEndConfirmResponse>> {
    const { t } = scopedTranslation.scopedT(locale);
    if (isAgentPlatform(platform) || platform === Platform.REMOTE_SKILL) {
      return fail({
        message: t("errors.forbidden"),
        errorType: ErrorResponseTypes.FORBIDDEN,
      });
    }
    const evidence = evidenceSchema.safeParse({
      eligibility: data.eligibility,
      reconciliation: data.reconciliation,
      fx: data.fx,
      depreciation: data.depreciation,
      provisions: data.provisions,
      stocktake: data.stocktake,
      tax: data.tax,
      assessedTax: data.assessedTax,
    });
    if (!data.confirm || !evidence.success) {
      return fail({
        message: t("errors.validation"),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }
    const recordedEvidence = {
      ...evidence.data,
      assessedTax: decimalAmount(amountUnits(evidence.data.assessedTax)),
    };
    try {
      const auth = await CompanyAuthRepository.requireMember(
        user.id,
        data.companyId,
        CompanyMemberRole.ACCOUNTANT,
        logger,
        locale,
      );
      if (!auth.success) {
        return auth;
      }

      return await db.transaction(async (tx) => {
        if (!(await lockLedgerCompany(tx, data.companyId))) {
          return fail({
            message: t("errors.forbidden"),
            errorType: ErrorResponseTypes.FORBIDDEN,
          });
        }
        // Membership writers acquire the same company-row lock before changing roles.
        const currentMembership = await CompanyAuthRepository.requireMember(
          user.id,
          data.companyId,
          CompanyMemberRole.ACCOUNTANT,
          logger,
          locale,
          tx,
        );
        if (!currentMembership.success) {
          return currentMembership;
        }
        const history = await this.findHistory(tx, data);
        if (history) {
          const same =
            history.postedBy === user.id &&
            history.previewToken === data.previewToken &&
            history.evidence.assessedTax === recordedEvidence.assessedTax &&
            evidenceLabels.every(
              (key) => history.evidence[key] === recordedEvidence[key],
            );
          return same
            ? success({
                companyScope: data.companyId,
                yearScope: data.year,
                receipt: this.receipt(history),
                replayed: true,
              })
            : fail({
                message: t("errors.final"),
                errorType: ErrorResponseTypes.CONFLICT,
              });
        }

        const prepared = await this.prepare(tx, data, user.id, true);
        const {
          closing,
          opening,
          snapshot,
          blockers,
          token,
          pairs,
          periods,
          dates,
          technicalCodes,
          openingBridgeAccountId,
          mergeLegs,
        } = prepared;
        if (!closing || !opening || blockers.size > 0) {
          return fail({
            message: t("errors.blocked"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }
        if (!token || token !== data.previewToken) {
          return fail({
            message: t("errors.conflict"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }
        if (
          snapshot.summary.currentTax === null ||
          recordedEvidence.assessedTax !== snapshot.summary.currentTax
        ) {
          return fail({
            message: t("errors.taxMismatch"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }

        const accountIds = pairs.flatMap(({ debit, credit }) =>
          [debit, credit]
            .filter((account) => !technicalCodes.includes(account.code))
            .map(({ id }) => id),
        );
        if (
          accountIds.length > 0 &&
          !(await haveCompanyAccounts(tx, data.companyId, accountIds))
        ) {
          return fail({
            message: t("errors.blocked"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }

        const { currency } = snapshot.summary;
        const batches = stageCodes
          .map((stage) => {
            const legs = pairs
              .filter((pair) => pair.stage === stage)
              .flatMap(({ debit, credit, units }) => [
                { accountId: debit.id, units, type: LineType.DEBIT },
                { accountId: credit.id, units, type: LineType.CREDIT },
              ]);
            return {
              stage,
              lines: (mergeLegs ? mergeJournalLegs(legs) : legs).map(
                ({ accountId, units, type }) => ({
                  accountId,
                  amount: Number(units) / 10_000,
                  type,
                  currency,
                }),
              ),
            };
          })
          .filter(({ lines }) => lines.length > 0);
        if (
          batches.some(
            ({ lines }) => validateJournalLines(lines, currency) !== null,
          )
        ) {
          return fail({
            message: t("errors.blocked"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }

        const id = randomUUID();
        const postedAt = new Date();
        const postings: YearEndPosting[] = [];
        for (const { stage, lines } of batches) {
          const isOpening = stage === "opening";
          const date = isOpening ? dates.next : dates.through;
          const entryId = randomUUID();
          const entryNumber = await nextJournalEntryNumber(
            tx,
            data.companyId,
            date,
          );
          await tx.insert(journalEntries).values({
            id: entryId,
            companyId: data.companyId,
            periodId: isOpening ? opening.id : closing.id,
            entryNumber,
            date,
            description: `year-end.${stage}`,
            status: JournalEntryStatus.POSTED,
            // PERIOD_CLOSE is a finality signal for reopen policy. An opening
            // journal must not make its own new fiscal year final.
            sourceType: isOpening
              ? JournalSourceType.MANUAL
              : JournalSourceType.PERIOD_CLOSE,
            sourceId: id,
            postedAt,
            postedByUserId: user.id,
          });
          await tx.insert(journalEntryLines).values(
            lines.map((line, sortOrder) => ({
              ...line,
              journalEntryId: entryId,
              functionalAmount: line.amount,
              functionalCurrency: currency,
              exchangeRate: 1,
              description:
                isOpening && openingBridgeAccountId === line.accountId
                  ? openingBridgeLine
                  : null,
              sortOrder,
            })),
          );
          postings.push({ stage, entryId, entryNumber });
        }

        await tx.insert(accountingYearClosings).values({
          id,
          companyId: data.companyId,
          yearStart: snapshot.summary.from,
          yearEnd: snapshot.summary.through,
          closingPeriodId: closing.id,
          openingPeriodId: opening.id,
          previewToken: token,
          postedBy: user.id,
          postedAt,
          evidence: recordedEvidence,
          snapshot,
          postings,
        });
        await tx
          .update(accountingPeriods)
          .set({
            status: PeriodStatus.LOCKED,
            closedAt: sql`coalesce(${accountingPeriods.closedAt}, ${postedAt})`,
            closedByUserId: sql`coalesce(${accountingPeriods.closedByUserId}, ${user.id})`,
            updatedAt: postedAt,
          })
          .where(
            and(
              eq(accountingPeriods.companyId, data.companyId),
              inArray(
                accountingPeriods.id,
                periods.map((period) => period.id),
              ),
            ),
          );

        return success({
          companyScope: data.companyId,
          yearScope: data.year,
          receipt: {
            id,
            postedAt: postedAt.toISOString(),
            evidence: recordedEvidence,
            postings,
          },
          replayed: false,
        });
      });
    } catch (error) {
      logger.error("Could not post the fiscal year-end", parseError(error));
      return fail({
        message: t("errors.server"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  private static async findHistory(
    tx: LedgerTransaction,
    { companyId, year }: YearEndPreviewRequest,
  ): Promise<typeof accountingYearClosings.$inferSelect | undefined> {
    const [history] = await tx
      .select()
      .from(accountingYearClosings)
      .where(
        and(
          eq(accountingYearClosings.companyId, companyId),
          gte(accountingYearClosings.yearStart, `${year}-01-01`),
          lt(accountingYearClosings.yearStart, `${year + 1}-01-01`),
        ),
      )
      .limit(1);
    return history;
  }

  private static receipt(
    history: typeof accountingYearClosings.$inferSelect,
  ): YearEndReceipt {
    return {
      id: history.id,
      postedAt: history.postedAt.toISOString(),
      postings: history.postings,
      evidence: history.evidence,
    };
  }

  private static async prepare(
    tx: LedgerTransaction,
    { companyId, year }: YearEndPreviewRequest,
    actorId: string,
    lockForPosting: boolean,
  ): Promise<PreparedClosing> {
    const [company] = await tx
      .select({
        country: companies.country,
        currency: companies.currency,
        month: companies.fiscalYearStart,
        companyType: companies.type,
      })
      .from(companies)
      .where(eq(companies.id, companyId));
    const blockers = new Set<BlockerCode>();
    const month = company?.month ?? 1;
    const validMonth = month >= 1 && month <= 12;
    const dates = fiscalYear(year, validMonth ? month : 1);
    const from = isoDay(dates.from);
    const through = isoDay(dates.through);
    const nextFrom = isoDay(dates.next);
    let profile =
      company?.companyType !== CompanyType.INDIVIDUAL
        ? yearEndProfile(company?.country ?? null, from, through)
        : undefined;
    const currency = company?.currency?.toUpperCase() ?? "";
    if (!profile) {
      blockers.add("profile");
    }
    if (
      !/^[A-Z]{3}$/u.test(currency) ||
      (profile && profile.currency !== null && currency !== profile.currency)
    ) {
      blockers.add("currency");
    }
    if (dates.next > accountingDay(new Date())) {
      blockers.add("future");
    }
    const periodQuery = tx
      .select({
        id: accountingPeriods.id,
        start: accountingPeriods.startDate,
        end: accountingPeriods.endDate,
        status: accountingPeriods.status,
        updatedAt: accountingPeriods.updatedAt,
      })
      .from(accountingPeriods)
      .where(
        and(
          eq(accountingPeriods.companyId, companyId),
          gte(accountingPeriods.endDate, dates.from),
          lt(accountingPeriods.startDate, nextAccountingDay(dates.next)),
        ),
      )
      .orderBy(asc(accountingPeriods.startDate), asc(accountingPeriods.id));
    const affected = lockForPosting
      ? await periodQuery.for("update")
      : await periodQuery;
    const periods = affected.filter(
      ({ start }) => accountingDay(start) < dates.next,
    );
    const nextPeriods = affected.filter(
      ({ start }) => accountingDay(start) >= dates.next,
    );
    const closing = periods.at(-1);
    const [opening] = nextPeriods;
    let expectedDay = dates.from;
    for (const period of periods) {
      const end = accountingDay(period.end);
      if (
        accountingDay(period.start).getTime() !== expectedDay.getTime() ||
        end < expectedDay ||
        end > dates.through ||
        (period.status !== PeriodStatus.CLOSED &&
          period.status !== PeriodStatus.OPEN)
      ) {
        blockers.add("periods");
      }
      expectedDay = nextAccountingDay(period.end);
    }
    if (
      !validMonth ||
      expectedDay.getTime() !== dates.next.getTime() ||
      closing?.status !== PeriodStatus.OPEN
    ) {
      blockers.add("periods");
    }
    if (
      nextPeriods.length !== 1 ||
      opening?.status !== PeriodStatus.OPEN ||
      (opening && accountingDay(opening.end) < dates.next)
    ) {
      blockers.add("openingPeriod");
    }

    const [mutablePrior] = await tx
      .select({ id: accountingPeriods.id })
      .from(accountingPeriods)
      .where(
        and(
          eq(accountingPeriods.companyId, companyId),
          lt(accountingPeriods.endDate, dates.from),
          ne(accountingPeriods.status, PeriodStatus.LOCKED),
        ),
      )
      .limit(1);
    if (mutablePrior) {
      blockers.add("priorPeriods");
    }

    if (affected.length > 0) {
      const [amended] = await tx
        .select({ id: accountingPeriodReopenings.id })
        .from(accountingPeriodReopenings)
        .where(
          inArray(
            accountingPeriodReopenings.periodId,
            affected.map(({ id }) => id),
          ),
        )
        .limit(1);
      if (amended) {
        blockers.add("amended");
      }
    }

    const yearConditions = and(
      eq(journalEntries.companyId, companyId),
      gte(journalEntries.date, dates.from),
      lt(journalEntries.date, dates.next),
    );
    const [pending] = await tx
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.status, JournalEntryStatus.DRAFT),
          eq(journalEntries.companyId, companyId),
          periods.length === 0
            ? yearConditions
            : sql`(
        ${yearConditions} or ${inArray(
          journalEntries.periodId,
          periods.map(({ id }) => id),
        )}
      )`,
        ),
      )
      .limit(1);
    if (pending) {
      blockers.add("drafts");
    }
    const [existingClose] = await tx
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(
        and(
          yearConditions,
          eq(journalEntries.sourceType, JournalSourceType.PERIOD_CLOSE),
          inArray(journalEntries.status, ledgerEntryStatuses),
        ),
      )
      .limit(1);
    if (existingClose) {
      blockers.add("existingClose");
    }
    if (opening) {
      const [nextEntry] = await tx
        .select({ id: journalEntries.id })
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.companyId, companyId),
            sql`(${journalEntries.periodId} = ${opening.id}
            or (${journalEntries.date} >= ${dates.next}
              and ${journalEntries.date} < ${nextAccountingDay(opening.end)}))`,
          ),
        )
        .limit(1);
      const [laterFinal] = await tx
        .select({ id: accountingYearClosings.id })
        .from(accountingYearClosings)
        .where(
          and(
            eq(accountingYearClosings.companyId, companyId),
            gt(accountingYearClosings.yearStart, from),
          ),
        )
        .limit(1);
      if (nextEntry || laterFinal) {
        blockers.add("openingActivity");
      }
    }
    const [prior] = await tx
      .select({ postings: accountingYearClosings.postings })
      .from(accountingYearClosings)
      .where(
        and(
          eq(accountingYearClosings.companyId, companyId),
          eq(
            accountingYearClosings.yearEnd,
            isoDay(new Date(dates.from.getTime() - 86_400_000)),
          ),
        ),
      )
      .limit(1);
    const priorOpening =
      prior?.postings.find(({ stage }) => stage === "opening")?.entryId ?? null;

    const accounts = await readClosingAccounts(tx, companyId, lockForPosting);
    // A direct profile describes one chart template. A chart built from
    // another template has no verified procedure here.
    if (
      profile?.style === "direct" &&
      !accounts.some(
        ({ templateCountry }) => templateCountry === profile?.templateCountry,
      )
    ) {
      profile = undefined;
      blockers.add("profile");
      if (/^[A-Z]{3}$/u.test(currency)) {
        blockers.delete("currency");
      }
    }
    const ledger = await readClosingLedger(
      tx,
      companyId,
      currency,
      dates.from,
      dates.next,
      priorOpening,
      profile,
    );
    const { snapshot, pairs, missingAccounts } = buildClosingPlan(
      ledger,
      accounts,
      { from, through, nextFrom, currency },
      profile,
      blockers,
    );
    const token =
      blockers.size === 0
        ? createHash("sha256")
            .update(
              JSON.stringify([
                companyId,
                actorId,
                affected,
                accounts,
                ledger.audit?.signature,
                snapshot,
              ]),
            )
            .digest("hex")
        : null;

    return {
      closing,
      opening,
      snapshot,
      blockers,
      token,
      pairs,
      periods,
      dates,
      technicalCodes:
        profile?.style === "technical" ? Object.values(profile.technical) : [],
      openingBridgeAccountId:
        profile?.style === "technical"
          ? accounts.find(({ code }) => code === profile.technical.opening)?.id
          : undefined,
      missingAccounts,
      mergeLegs: profile?.style === "direct",
    };
  }
}
