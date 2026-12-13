import "server-only";

import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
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
import { z } from "zod";

import { companies } from "@/companies/db";
import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";

import { accountNodes, journalEntries, journalEntryLines } from "../../db";
import { JournalEntryStatus, JournalSourceType, LineType } from "../../enum";
import {
  journalLineType,
  validateJournalLines,
} from "../../shared/journal-validation";
import {
  findOpenPeriod,
  haveCompanyAccounts,
  type LedgerTransaction,
  nextJournalEntryNumber,
} from "../../shared/ledger-write";
import { lockJournalWriteCompany } from "../create/authorization";
import { canWriteJournal } from "../templates/access";
import { journalTemplates } from "../templates/db";
import { templateLineSchema } from "../templates/model";
import { internalVouchers } from "./db";
import type {
  InternalVoucherCreateRequest,
  InternalVoucherCreateResponse,
  InternalVoucherListRequest,
  InternalVoucherListResponse,
} from "./definition";
import { scopedTranslation } from "./i18n";

const storedTemplateLinesSchema = z.array(templateLineSchema).min(2).max(200);

interface ResolvedLineOutput {
  accountId: string;
  accountCode: string;
  accountName: string;
  type: "DEBIT" | "CREDIT";
  amount: number;
  currency: string;
  description: string | null;
}

function parseIsoCalendarDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    !Number.isFinite(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

function toLineSide(value: string): "DEBIT" | "CREDIT" {
  return journalLineType(value) === LineType.DEBIT ? "DEBIT" : "CREDIT";
}

function summarizeLines(lines: readonly ResolvedLineOutput[]): {
  totalDebit: number;
  totalCredit: number;
} {
  let debitUnits = BigInt(0);
  let creditUnits = BigInt(0);
  for (const line of lines) {
    const units = BigInt(Math.round(line.amount * 10_000));
    if (line.type === "DEBIT") {
      debitUnits += units;
    } else {
      creditUnits += units;
    }
  }
  return {
    totalDebit: Number(debitUnits) / 10_000,
    totalCredit: Number(creditUnits) / 10_000,
  };
}

async function nextInternalVoucherNumber(
  tx: LedgerTransaction,
  companyId: string,
  date: Date,
): Promise<string> {
  const prefix = `IV-${date.getUTCFullYear()}-`;
  const [result] = await tx
    .select({
      sequence: sql<string>`coalesce(max(substring(${internalVouchers.voucherNumber} from '[0-9]+$')::bigint), 0)`,
    })
    .from(internalVouchers)
    .where(
      and(
        eq(internalVouchers.companyId, companyId),
        sql`${internalVouchers.voucherNumber} ~ ${`^${prefix}[0-9]{1,15}$`}`,
      ),
    );
  const next = BigInt(result?.sequence ?? "0") + BigInt(1);
  return `${prefix}${next.toString().padStart(4, "0")}`;
}

async function loadJournalLinesMap(
  executor: Pick<typeof db, "select">,
  entryIds: readonly string[],
): Promise<Map<string, ResolvedLineOutput[]>> {
  const map = new Map<string, ResolvedLineOutput[]>();
  if (entryIds.length === 0) {
    return map;
  }
  const rows = await executor
    .select({
      journalEntryId: journalEntryLines.journalEntryId,
      accountId: journalEntryLines.accountId,
      accountCode: accountNodes.code,
      accountName: accountNodes.name,
      type: journalEntryLines.type,
      amount: journalEntryLines.amount,
      currency: journalEntryLines.currency,
      description: journalEntryLines.description,
    })
    .from(journalEntryLines)
    .innerJoin(accountNodes, eq(accountNodes.id, journalEntryLines.accountId))
    .where(inArray(journalEntryLines.journalEntryId, [...entryIds]))
    .orderBy(asc(journalEntryLines.sortOrder), asc(journalEntryLines.id));

  for (const row of rows) {
    const bucket = map.get(row.journalEntryId) ?? [];
    bucket.push({
      accountId: row.accountId,
      accountCode: row.accountCode,
      accountName: row.accountName,
      type: toLineSide(row.type),
      amount: row.amount,
      currency: row.currency,
      description: row.description,
    });
    map.set(row.journalEntryId, bucket);
  }
  return map;
}

export class InternalVoucherRepository {
  static async list(
    data: InternalVoucherListRequest,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<InternalVoucherListResponse>> {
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
        .select({ id: companies.id })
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

      const page = data.page ?? 1;
      const pageSize = data.pageSize ?? 25;
      const whereClause = and(
        eq(internalVouchers.companyId, data.companyId),
        data.voucherId ? eq(internalVouchers.id, data.voucherId) : undefined,
        data.voucherType
          ? eq(internalVouchers.voucherType, data.voucherType)
          : undefined,
        data.status ? eq(internalVouchers.status, data.status) : undefined,
      );

      const [totalRows, rows] = await Promise.all([
        db.select({ count: count() }).from(internalVouchers).where(whereClause),
        db
          .select({
            id: internalVouchers.id,
            companyId: internalVouchers.companyId,
            voucherNumber: internalVouchers.voucherNumber,
            templateId: internalVouchers.templateId,
            voucherType: internalVouchers.voucherType,
            accountingDate: internalVouchers.accountingDate,
            currency: internalVouchers.currency,
            description: internalVouchers.description,
            evidenceReference: internalVouchers.evidenceReference,
            journalEntryId: internalVouchers.journalEntryId,
            journalEntryNumber: journalEntries.entryNumber,
            periodId: journalEntries.periodId,
            status: internalVouchers.status,
            createdAt: internalVouchers.createdAt,
          })
          .from(internalVouchers)
          .innerJoin(
            journalEntries,
            eq(journalEntries.id, internalVouchers.journalEntryId),
          )
          .where(whereClause)
          .orderBy(
            desc(internalVouchers.accountingDate),
            desc(internalVouchers.createdAt),
            desc(internalVouchers.id),
          )
          .limit(pageSize)
          .offset((page - 1) * pageSize),
      ]);

      const linesByEntry = await loadJournalLinesMap(
        db,
        rows.map((row) => row.journalEntryId),
      );

      return success({
        scopeCompanyId: data.companyId,
        canWrite: canWriteJournal(auth.data.role),
        total: totalRows[0]?.count ?? 0,
        vouchers: rows.map((row) => {
          const lines = linesByEntry.get(row.journalEntryId) ?? [];
          const { totalDebit, totalCredit } = summarizeLines(lines);
          return {
            id: row.id,
            companyId: row.companyId,
            voucherNumber: row.voucherNumber,
            templateId: row.templateId,
            voucherType: row.voucherType,
            accountingDate: row.accountingDate,
            currency: row.currency,
            description: row.description,
            evidenceReference: row.evidenceReference,
            journalEntryId: row.journalEntryId,
            journalEntryNumber: row.journalEntryNumber,
            periodId: row.periodId,
            status: row.status,
            totalDebit,
            totalCredit,
            lines,
            createdAt: row.createdAt.toISOString(),
          };
        }),
      });
    } catch (error) {
      logger.error("Error listing internal vouchers", parseError(error));
      return fail({
        message: t("errors.server.description"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  static async create(
    data: InternalVoucherCreateRequest,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<InternalVoucherCreateResponse>> {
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

      const accountingDate = parseIsoCalendarDate(data.accountingDate);
      if (!accountingDate) {
        return fail({
          message: t("errors.invalidDate"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }

      const evidenceReference = data.evidenceReference.trim();
      if (evidenceReference.length < 1 || evidenceReference.length > 200) {
        return fail({
          message: t("errors.invalidEvidence"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }

      const normalizedIdempotencyKey =
        data.idempotencyKey && data.idempotencyKey.trim().length > 0
          ? data.idempotencyKey.trim()
          : null;

      return await db.transaction(
        async (tx): Promise<ResponseType<InternalVoucherCreateResponse>> => {
          const company = await lockJournalWriteCompany(
            tx,
            data.companyId,
            userId,
          );
          if (!company) {
            return fail({
              message: t("errors.forbidden.description"),
              errorType: ErrorResponseTypes.FORBIDDEN,
            });
          }

          if (normalizedIdempotencyKey) {
            const [existing] = await tx
              .select({
                id: internalVouchers.id,
                companyId: internalVouchers.companyId,
                voucherNumber: internalVouchers.voucherNumber,
                templateId: internalVouchers.templateId,
                voucherType: internalVouchers.voucherType,
                accountingDate: internalVouchers.accountingDate,
                currency: internalVouchers.currency,
                description: internalVouchers.description,
                evidenceReference: internalVouchers.evidenceReference,
                journalEntryId: internalVouchers.journalEntryId,
                journalEntryNumber: journalEntries.entryNumber,
                periodId: journalEntries.periodId,
                status: internalVouchers.status,
                createdAt: internalVouchers.createdAt,
              })
              .from(internalVouchers)
              .innerJoin(
                journalEntries,
                eq(journalEntries.id, internalVouchers.journalEntryId),
              )
              .where(
                and(
                  eq(internalVouchers.companyId, data.companyId),
                  eq(internalVouchers.idempotencyKey, normalizedIdempotencyKey),
                ),
              );

            if (existing) {
              const linesMap = await loadJournalLinesMap(tx, [
                existing.journalEntryId,
              ]);
              const postedLines = linesMap.get(existing.journalEntryId) ?? [];
              const { totalDebit, totalCredit } = summarizeLines(postedLines);
              return success({
                id: existing.id,
                companyIdOut: existing.companyId,
                voucherNumber: existing.voucherNumber,
                templateIdOut: existing.templateId,
                voucherTypeOut: existing.voucherType,
                accountingDateOut: existing.accountingDate,
                currency: existing.currency,
                descriptionOut: existing.description,
                evidenceReferenceOut: existing.evidenceReference,
                journalEntryId: existing.journalEntryId,
                journalEntryNumber: existing.journalEntryNumber,
                periodId: existing.periodId,
                status: existing.status,
                idempotentReplay: true,
                totalDebit,
                totalCredit,
                postedLines,
                createdAt: existing.createdAt.toISOString(),
              });
            }
          }

          const companyCurrency = (company.currency ?? "EUR").toUpperCase();
          let templateDescription: string | undefined;
          let templateMemo: string | null = null;
          let templateLines:
            | Array<{
                accountId: string;
                type: string;
                amount: number;
                currency: string;
                description?: string;
              }>
            | undefined;

          if (data.templateId) {
            const [template] = await tx
              .select({
                id: journalTemplates.id,
                currency: journalTemplates.currency,
                description: journalTemplates.description,
                memo: journalTemplates.memo,
                lines: journalTemplates.lines,
              })
              .from(journalTemplates)
              .where(
                and(
                  eq(journalTemplates.id, data.templateId),
                  eq(journalTemplates.companyId, data.companyId),
                ),
              );

            if (!template) {
              return fail({
                message: t("errors.templateNotFound"),
                errorType: ErrorResponseTypes.NOT_FOUND,
              });
            }

            templateDescription = template.description;
            templateMemo = template.memo;
            const parsedLines = storedTemplateLinesSchema.safeParse(
              template.lines,
            );
            if (!parsedLines.success) {
              return fail({
                message: t("errors.unbalancedLines"),
                errorType: ErrorResponseTypes.VALIDATION_ERROR,
              });
            }
            templateLines = parsedLines.data.map((line) => ({
              accountId: line.accountId,
              type: line.type,
              amount: line.amount,
              currency: template.currency.toUpperCase(),
              description: line.description,
            }));
          }

          const rawLines =
            data.lines && data.lines.length > 0
              ? data.lines.map((line) => ({
                  accountId: line.accountId,
                  type: line.type,
                  amount: line.amount,
                  currency: (line.currency ?? companyCurrency).toUpperCase(),
                  description: line.description,
                }))
              : templateLines;

          if (!rawLines || rawLines.length < 2) {
            return fail({
              message: t("errors.missingLines"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }

          const description =
            data.description && data.description.trim().length > 0
              ? data.description.trim()
              : (templateDescription?.trim() ?? "");

          if (!description) {
            return fail({
              message: t("errors.missingDescription"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }

          const validationIssue = validateJournalLines(
            rawLines.map((line) => ({
              type: line.type,
              amount: line.amount,
              currency: line.currency,
            })),
            companyCurrency,
          );
          if (validationIssue) {
            const message =
              validationIssue === "currency"
                ? t("errors.currencyMismatch")
                : t("errors.unbalancedLines");
            return fail({
              message,
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }

          const accountIds = rawLines.map((line) => line.accountId);
          if (!(await haveCompanyAccounts(tx, data.companyId, accountIds))) {
            return fail({
              message: t("errors.invalidAccount"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }

          const openPeriod = await findOpenPeriod(
            tx,
            data.companyId,
            accountingDate,
          );
          if (!openPeriod) {
            return fail({
              message: t("errors.periodClosed"),
              errorType: ErrorResponseTypes.CONFLICT,
            });
          }

          const voucherId = crypto.randomUUID();
          const voucherNumber = await nextInternalVoucherNumber(
            tx,
            data.companyId,
            accountingDate,
          );
          const entryNumber = await nextJournalEntryNumber(
            tx,
            data.companyId,
            accountingDate,
          );
          const now = new Date();
          const userMemo = data.memo?.trim() || templateMemo?.trim() || "";
          const journalMemo = userMemo
            ? `${voucherNumber} · ${evidenceReference} — ${userMemo}`
            : `${voucherNumber} · ${evidenceReference}`;

          const [entry] = await tx
            .insert(journalEntries)
            .values({
              companyId: data.companyId,
              periodId: openPeriod.id,
              entryNumber,
              date: accountingDate,
              description,
              memo: journalMemo,
              status: JournalEntryStatus.POSTED,
              postedAt: now,
              postedByUserId: userId,
              sourceType: JournalSourceType.MANUAL,
              sourceId: voucherId,
              updatedAt: now,
            })
            .returning({
              id: journalEntries.id,
              entryNumber: journalEntries.entryNumber,
            });

          if (!entry) {
            return fail({
              message: t("errors.server.description"),
              errorType: ErrorResponseTypes.INTERNAL_ERROR,
            });
          }

          await tx.insert(journalEntryLines).values(
            rawLines.map((line, sortOrder) => ({
              journalEntryId: entry.id,
              accountId: line.accountId,
              type: journalLineType(line.type) ?? LineType.CREDIT,
              amount: line.amount,
              currency: companyCurrency,
              functionalAmount: line.amount,
              functionalCurrency: companyCurrency,
              exchangeRate: 1,
              description: line.description?.trim() || null,
              sortOrder,
            })),
          );

          const [voucher] = await tx
            .insert(internalVouchers)
            .values({
              id: voucherId,
              companyId: data.companyId,
              voucherNumber,
              templateId: data.templateId ?? null,
              voucherType: data.voucherType,
              accountingDate: data.accountingDate,
              currency: companyCurrency,
              description,
              evidenceReference,
              idempotencyKey: normalizedIdempotencyKey,
              journalEntryId: entry.id,
              status: "POSTED",
              createdByUserId: userId,
            })
            .returning({
              id: internalVouchers.id,
              companyId: internalVouchers.companyId,
              voucherNumber: internalVouchers.voucherNumber,
              templateId: internalVouchers.templateId,
              voucherType: internalVouchers.voucherType,
              accountingDate: internalVouchers.accountingDate,
              currency: internalVouchers.currency,
              description: internalVouchers.description,
              evidenceReference: internalVouchers.evidenceReference,
              journalEntryId: internalVouchers.journalEntryId,
              status: internalVouchers.status,
              createdAt: internalVouchers.createdAt,
            });

          if (!voucher) {
            return fail({
              message: t("errors.server.description"),
              errorType: ErrorResponseTypes.INTERNAL_ERROR,
            });
          }

          const linesMap = await loadJournalLinesMap(tx, [entry.id]);
          const postedLines = linesMap.get(entry.id) ?? [];
          const { totalDebit, totalCredit } = summarizeLines(postedLines);

          logger.info("Internal voucher posted", {
            voucherId: voucher.id,
            voucherNumber: voucher.voucherNumber,
            journalEntryId: entry.id,
            entryNumber: entry.entryNumber,
            companyId: data.companyId,
            userId,
          });

          return success({
            id: voucher.id,
            companyIdOut: voucher.companyId,
            voucherNumber: voucher.voucherNumber,
            templateIdOut: voucher.templateId,
            voucherTypeOut: voucher.voucherType,
            accountingDateOut: voucher.accountingDate,
            currency: voucher.currency,
            descriptionOut: voucher.description,
            evidenceReferenceOut: voucher.evidenceReference,
            journalEntryId: entry.id,
            journalEntryNumber: entry.entryNumber,
            periodId: openPeriod.id,
            status: voucher.status,
            idempotentReplay: false,
            totalDebit,
            totalCredit,
            postedLines,
            createdAt: voucher.createdAt.toISOString(),
          });
        },
      );
    } catch (error) {
      logger.error("Error posting internal voucher", parseError(error));
      return fail({
        message: t("errors.server.description"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
