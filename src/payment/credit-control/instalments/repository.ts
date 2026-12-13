import "server-only";

import { and, desc, eq, sql } from "drizzle-orm";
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
  type LedgerTransaction,
  lockLedgerCompany,
} from "@/chart-of-accounts/shared/ledger-write";
import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";
import { getInvoiceOpenBalanceParts } from "@/finance/document-balance";
import { paymentInvoices } from "@/payment/db";
import { InvoiceStatus } from "@/payment/enum";

import {
  applyInstalmentPayment,
  buildInstalmentSchedule,
  evaluateInstalmentStatuses,
  formatCentsToMoney,
  parseMoneyToCents,
} from "../calculator";
import {
  type InstalmentPlanStatus,
  type InstalmentScheduleItem,
  paymentInstalmentPlans,
} from "../db";
import { scopedTranslation } from "../i18n";
import type {
  InstalmentPlansGetRequest,
  InstalmentPlansGetResponse,
  InstalmentPlansPostRequest,
  InstalmentPlansPostResponse,
} from "./definition";

function extractInvoiceNumber(row: {
  invoiceNumber: string | null;
  invoiceSequenceNumber: number | null;
  providerInvoiceId: string;
}): string {
  const explicit = row.invoiceNumber?.trim();
  if (explicit) {
    return explicit;
  }
  if (row.invoiceSequenceNumber !== null) {
    return `INV-${row.invoiceSequenceNumber}`;
  }
  return row.providerInvoiceId;
}

/** Allocate the next company-scoped annual instalment plan number while holding the company lock. */
async function nextInstalmentPlanNumber(
  tx: LedgerTransaction,
  companyId: string,
  year: number,
): Promise<string> {
  const prefix = `INST-${year}-`;
  const [result] = await tx
    .select({
      sequence: sql<string>`coalesce(max(substring(${paymentInstalmentPlans.planNumber} from '[0-9]+$')::bigint), 0)`,
    })
    .from(paymentInstalmentPlans)
    .where(
      and(
        eq(paymentInstalmentPlans.companyId, companyId),
        sql`${paymentInstalmentPlans.planNumber} ~ ${`^${prefix}[0-9]{1,15}$`}`,
      ),
    );
  const nextSeq = (BigInt(result?.sequence ?? "0") + BigInt(1))
    .toString()
    .padStart(4, "0");
  return `${prefix}${nextSeq}`;
}

export class CreditControlInstalmentsRepository {
  static async listPlans(
    userId: string,
    data: InstalmentPlansGetRequest,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<InstalmentPlansGetResponse>> {
    const { t } = scopedTranslation.scopedT(locale);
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

    const manageAuth = await CompanyAuthRepository.requireMember(
      userId,
      data.companyId,
      CompanyMemberRole.ACCOUNTANT,
      logger,
      locale,
    );
    const canManage = manageAuth.success;
    const asOfDate = data.asOfDate ?? new Date().toISOString().slice(0, 10);

    try {
      const rows = await db
        .select({
          plan: paymentInstalmentPlans,
          invoiceNumber: paymentInvoices.invoiceNumber,
          invoiceSequenceNumber: paymentInvoices.invoiceSequenceNumber,
          providerInvoiceId: paymentInvoices.providerInvoiceId,
        })
        .from(paymentInstalmentPlans)
        .innerJoin(
          paymentInvoices,
          and(
            eq(paymentInvoices.id, paymentInstalmentPlans.invoiceId),
            eq(paymentInvoices.companyId, paymentInstalmentPlans.companyId),
          ),
        )
        .where(
          and(
            eq(paymentInstalmentPlans.companyId, data.companyId),
            data.status
              ? eq(paymentInstalmentPlans.status, data.status)
              : undefined,
            data.invoiceId
              ? eq(paymentInstalmentPlans.invoiceId, data.invoiceId)
              : undefined,
          ),
        )
        .orderBy(desc(paymentInstalmentPlans.createdAt))
        .limit(200);

      let activeCount = 0;
      let completedCount = 0;
      let defaultedCount = 0;
      let overdueInstalmentsCount = 0;

      const items = rows.map((row) => {
        const evaluated = evaluateInstalmentStatuses(
          row.plan.instalments,
          asOfDate,
        );
        if (row.plan.status === "ACTIVE") {
          activeCount += 1;
          overdueInstalmentsCount += evaluated.overdueCount;
        } else if (row.plan.status === "COMPLETED") {
          completedCount += 1;
        } else if (row.plan.status === "DEFAULTED") {
          defaultedCount += 1;
        }

        return {
          id: row.plan.id,
          invoiceId: row.plan.invoiceId,
          invoiceNumber: extractInvoiceNumber({
            invoiceNumber: row.invoiceNumber,
            invoiceSequenceNumber: row.invoiceSequenceNumber,
            providerInvoiceId: row.providerInvoiceId,
          }),
          planNumber: row.plan.planNumber,
          status: row.plan.status,
          currency: row.plan.currency,
          totalAgreedAmount: row.plan.totalAgreedAmount,
          totalPaidAmount: formatCentsToMoney(evaluated.totalPaidCents),
          totalRemainingAmount: formatCentsToMoney(
            evaluated.totalRemainingCents,
          ),
          paidCount: evaluated.paidCount,
          overdueCount: evaluated.overdueCount,
          instalments: evaluated.items,
          note: row.plan.note,
          revision: row.plan.revision,
          createdAt: row.plan.createdAt.toISOString(),
          updatedAt: row.plan.updatedAt.toISOString(),
        };
      });

      return success({
        selectedCompanyId: data.companyId,
        canManage,
        evaluatedAsOfDate: asOfDate,
        summary: {
          activeCount,
          completedCount,
          defaultedCount,
          overdueInstalmentsCount,
        },
        items,
      });
    } catch (error) {
      logger.error(
        "Failed to list payment instalment plans",
        parseError(error),
      );
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  static async mutatePlan(
    userId: string,
    data: InstalmentPlansPostRequest,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<InstalmentPlansPostResponse>> {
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

    const asOfDate = data.asOfDate ?? new Date().toISOString().slice(0, 10);

    try {
      if (data.action === "create_plan") {
        if (!data.invoiceId) {
          return fail({
            message: t("instalments.invoiceRequired"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }
        const invoiceId = data.invoiceId;
        const firstDueDate =
          data.firstDueDate ?? new Date().toISOString().slice(0, 10);

        return await db.transaction(async (tx) => {
          await lockLedgerCompany(tx, data.companyId);

          const [invoice] = await tx
            .select({
              id: paymentInvoices.id,
              companyId: paymentInvoices.companyId,
              status: paymentInvoices.status,
              currency: paymentInvoices.currency,
              amount: paymentInvoices.amount,
            })
            .from(paymentInvoices)
            .where(
              and(
                eq(paymentInvoices.id, invoiceId),
                eq(paymentInvoices.companyId, data.companyId),
              ),
            )
            .limit(1);

          if (!invoice) {
            return fail({
              message: t("instalments.invoiceNotFound"),
              errorType: ErrorResponseTypes.NOT_FOUND,
            });
          }

          if (invoice.status !== InvoiceStatus.OPEN) {
            return fail({
              message: t("instalments.invoiceNotOpen"),
              errorType: ErrorResponseTypes.CONFLICT,
            });
          }

          const balanceParts = getInvoiceOpenBalanceParts(
            tx,
            data.companyId,
            invoice.currency,
          );
          const [balanceRow] = await tx
            .select({ openAmount: balanceParts.openAmount })
            .from(paymentInvoices)
            .leftJoin(balanceParts.payments, balanceParts.paymentJoin)
            .leftJoin(balanceParts.credits, balanceParts.creditJoin)
            .where(eq(paymentInvoices.id, invoice.id))
            .limit(1);

          const openCents =
            parseMoneyToCents(balanceRow?.openAmount ?? invoice.amount) ??
            BigInt(0);
          if (openCents <= BigInt(0)) {
            return fail({
              message: t("instalments.invoiceAlreadySettled"),
              errorType: ErrorResponseTypes.CONFLICT,
            });
          }

          const [existingActive] = await tx
            .select({ id: paymentInstalmentPlans.id })
            .from(paymentInstalmentPlans)
            .where(
              and(
                eq(paymentInstalmentPlans.companyId, data.companyId),
                eq(paymentInstalmentPlans.invoiceId, invoice.id),
                eq(paymentInstalmentPlans.status, "ACTIVE"),
              ),
            )
            .limit(1);

          if (existingActive) {
            return fail({
              message: t("instalments.duplicateActivePlan"),
              errorType: ErrorResponseTypes.CONFLICT,
            });
          }

          let agreedCents = openCents;
          if (
            data.totalAgreedAmount !== undefined &&
            data.totalAgreedAmount !== null &&
            data.totalAgreedAmount.trim() !== ""
          ) {
            const parsed = parseMoneyToCents(data.totalAgreedAmount);
            if (parsed === null || parsed <= BigInt(0)) {
              return fail({
                message: t("instalments.invalidSchedule"),
                errorType: ErrorResponseTypes.VALIDATION_ERROR,
              });
            }
            if (parsed > openCents) {
              return fail({
                message: t("instalments.amountExceedsOpenBalance"),
                errorType: ErrorResponseTypes.CONFLICT,
              });
            }
            agreedCents = parsed;
          }

          const schedule = buildInstalmentSchedule({
            totalCents: agreedCents,
            instalmentCount: data.instalmentCount,
            firstDueDate,
            cadence: data.cadence,
            intervalDays: data.intervalDays,
          });
          if (!schedule) {
            return fail({
              message: t("instalments.invalidSchedule"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }

          const year =
            Number(firstDueDate.slice(0, 4)) || new Date().getUTCFullYear();
          const planNumber = await nextInstalmentPlanNumber(
            tx,
            data.companyId,
            year,
          );
          const evaluated = evaluateInstalmentStatuses(schedule, asOfDate);

          const [inserted] = await tx
            .insert(paymentInstalmentPlans)
            .values({
              companyId: data.companyId,
              invoiceId: invoice.id,
              planNumber,
              status: "ACTIVE",
              currency: invoice.currency.toUpperCase(),
              totalAgreedAmount: formatCentsToMoney(agreedCents),
              instalments: evaluated.items,
              note: data.note?.trim() || null,
              createdByUserId: userId,
              revision: 1,
            })
            .returning();

          if (!inserted) {
            return fail({
              message: t("errors.server.title"),
              errorType: ErrorResponseTypes.INTERNAL_ERROR,
            });
          }

          return success({
            saved: true,
            actionPerformed: data.action,
            resultPlanId: inserted.id,
            planNumber: inserted.planNumber,
            planStatus: inserted.status,
            revision: inserted.revision,
            currency: inserted.currency,
            agreedTotal: inserted.totalAgreedAmount,
            instalments: inserted.instalments,
          });
        });
      }

      if (!data.planId) {
        return fail({
          message: t("instalments.planRequired"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }
      const planId = data.planId;

      if (data.action === "record_payment") {
        if (
          data.paymentAmount === undefined ||
          data.paymentAmount === null ||
          data.paymentAmount.trim() === ""
        ) {
          return fail({
            message: t("instalments.invalidPayment"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }
        const paymentCents = parseMoneyToCents(data.paymentAmount);
        if (paymentCents === null || paymentCents <= BigInt(0)) {
          return fail({
            message: t("instalments.invalidPayment"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }
        const paidAtIso = data.paidAt ?? asOfDate;

        return await db.transaction(async (tx) => {
          await lockLedgerCompany(tx, data.companyId);

          const [plan] = await tx
            .select()
            .from(paymentInstalmentPlans)
            .where(
              and(
                eq(paymentInstalmentPlans.id, planId),
                eq(paymentInstalmentPlans.companyId, data.companyId),
              ),
            )
            .limit(1);

          if (!plan) {
            return fail({
              message: t("instalments.planNotFound"),
              errorType: ErrorResponseTypes.NOT_FOUND,
            });
          }

          if (plan.status !== "ACTIVE") {
            return fail({
              message: t("instalments.planNotModifiable"),
              errorType: ErrorResponseTypes.CONFLICT,
            });
          }

          const applied = applyInstalmentPayment({
            instalments: plan.instalments,
            paymentCents,
            paidAtIso,
            asOfDateIso: asOfDate,
            instalmentIndex: data.instalmentIndex ?? undefined,
          });

          if (!applied.ok) {
            if (applied.reason === "INSTALMENT_NOT_FOUND") {
              return fail({
                message: t("instalments.planNotFound"),
                errorType: ErrorResponseTypes.NOT_FOUND,
              });
            }
            if (applied.reason === "OVERPAYMENT") {
              return fail({
                message: t("instalments.overpaymentBlocked"),
                errorType: ErrorResponseTypes.CONFLICT,
              });
            }
            return fail({
              message: t("instalments.invalidPayment"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }

          const nextStatus: InstalmentPlanStatus = applied.allPaid
            ? "COMPLETED"
            : "ACTIVE";
          const nextRevision = plan.revision + 1;

          const [updated] = await tx
            .update(paymentInstalmentPlans)
            .set({
              status: nextStatus,
              instalments: applied.instalments,
              note: data.note?.trim() || plan.note,
              revision: nextRevision,
              updatedAt: new Date(),
            })
            .where(eq(paymentInstalmentPlans.id, plan.id))
            .returning();

          if (!updated) {
            return fail({
              message: t("errors.server.title"),
              errorType: ErrorResponseTypes.INTERNAL_ERROR,
            });
          }

          return success({
            saved: true,
            actionPerformed: data.action,
            resultPlanId: updated.id,
            planNumber: updated.planNumber,
            planStatus: updated.status,
            revision: updated.revision,
            currency: updated.currency,
            agreedTotal: updated.totalAgreedAmount,
            instalments: updated.instalments,
          });
        });
      }

      if (data.action === "mark_defaulted") {
        return await db.transaction(async (tx) => {
          await lockLedgerCompany(tx, data.companyId);

          const [plan] = await tx
            .select()
            .from(paymentInstalmentPlans)
            .where(
              and(
                eq(paymentInstalmentPlans.id, planId),
                eq(paymentInstalmentPlans.companyId, data.companyId),
              ),
            )
            .limit(1);

          if (!plan) {
            return fail({
              message: t("instalments.planNotFound"),
              errorType: ErrorResponseTypes.NOT_FOUND,
            });
          }

          if (plan.status !== "ACTIVE") {
            return fail({
              message: t("instalments.planNotModifiable"),
              errorType: ErrorResponseTypes.CONFLICT,
            });
          }

          const evaluated = evaluateInstalmentStatuses(
            plan.instalments,
            asOfDate,
          );
          const [updated] = await tx
            .update(paymentInstalmentPlans)
            .set({
              status: "DEFAULTED",
              instalments: evaluated.items,
              note: data.note?.trim() || plan.note,
              revision: plan.revision + 1,
              updatedAt: new Date(),
            })
            .where(eq(paymentInstalmentPlans.id, plan.id))
            .returning();

          if (!updated) {
            return fail({
              message: t("errors.server.title"),
              errorType: ErrorResponseTypes.INTERNAL_ERROR,
            });
          }

          return success({
            saved: true,
            actionPerformed: data.action,
            resultPlanId: updated.id,
            planNumber: updated.planNumber,
            planStatus: updated.status,
            revision: updated.revision,
            currency: updated.currency,
            agreedTotal: updated.totalAgreedAmount,
            instalments: updated.instalments,
          });
        });
      }

      if (data.action === "cancel_plan") {
        return await db.transaction(async (tx) => {
          await lockLedgerCompany(tx, data.companyId);

          const [plan] = await tx
            .select()
            .from(paymentInstalmentPlans)
            .where(
              and(
                eq(paymentInstalmentPlans.id, planId),
                eq(paymentInstalmentPlans.companyId, data.companyId),
              ),
            )
            .limit(1);

          if (!plan) {
            return fail({
              message: t("instalments.planNotFound"),
              errorType: ErrorResponseTypes.NOT_FOUND,
            });
          }

          if (plan.status === "COMPLETED" || plan.status === "CANCELLED") {
            return fail({
              message: t("instalments.planNotModifiable"),
              errorType: ErrorResponseTypes.CONFLICT,
            });
          }

          const [updated] = await tx
            .update(paymentInstalmentPlans)
            .set({
              status: "CANCELLED",
              note: data.note?.trim() || plan.note,
              revision: plan.revision + 1,
              updatedAt: new Date(),
            })
            .where(eq(paymentInstalmentPlans.id, plan.id))
            .returning();

          if (!updated) {
            return fail({
              message: t("errors.server.title"),
              errorType: ErrorResponseTypes.INTERNAL_ERROR,
            });
          }

          return success({
            saved: true,
            actionPerformed: data.action,
            resultPlanId: updated.id,
            planNumber: updated.planNumber,
            planStatus: updated.status,
            revision: updated.revision,
            currency: updated.currency,
            agreedTotal: updated.totalAgreedAmount,
            instalments: updated.instalments,
          });
        });
      }

      if (data.action === "renegotiate_plan") {
        const firstDueDate =
          data.firstDueDate ?? new Date().toISOString().slice(0, 10);

        return await db.transaction(async (tx) => {
          await lockLedgerCompany(tx, data.companyId);

          const [plan] = await tx
            .select()
            .from(paymentInstalmentPlans)
            .where(
              and(
                eq(paymentInstalmentPlans.id, planId),
                eq(paymentInstalmentPlans.companyId, data.companyId),
              ),
            )
            .limit(1);

          if (!plan) {
            return fail({
              message: t("instalments.planNotFound"),
              errorType: ErrorResponseTypes.NOT_FOUND,
            });
          }

          if (plan.status !== "ACTIVE" && plan.status !== "DEFAULTED") {
            return fail({
              message: t("instalments.planNotModifiable"),
              errorType: ErrorResponseTypes.CONFLICT,
            });
          }

          // If renegotiating a DEFAULTED plan back to ACTIVE, ensure no other ACTIVE plan exists on this invoice
          if (plan.status === "DEFAULTED") {
            const [otherActive] = await tx
              .select({ id: paymentInstalmentPlans.id })
              .from(paymentInstalmentPlans)
              .where(
                and(
                  eq(paymentInstalmentPlans.companyId, data.companyId),
                  eq(paymentInstalmentPlans.invoiceId, plan.invoiceId),
                  eq(paymentInstalmentPlans.status, "ACTIVE"),
                ),
              )
              .limit(1);
            if (otherActive) {
              return fail({
                message: t("instalments.duplicateActivePlan"),
                errorType: ErrorResponseTypes.CONFLICT,
              });
            }
          }

          const [invoice] = await tx
            .select({
              id: paymentInvoices.id,
              status: paymentInvoices.status,
              currency: paymentInvoices.currency,
              amount: paymentInvoices.amount,
            })
            .from(paymentInvoices)
            .where(
              and(
                eq(paymentInvoices.id, plan.invoiceId),
                eq(paymentInvoices.companyId, data.companyId),
              ),
            )
            .limit(1);

          if (!invoice || invoice.status !== InvoiceStatus.OPEN) {
            return fail({
              message: t("instalments.invoiceNotOpen"),
              errorType: ErrorResponseTypes.CONFLICT,
            });
          }

          const balanceParts = getInvoiceOpenBalanceParts(
            tx,
            data.companyId,
            invoice.currency,
          );
          const [balanceRow] = await tx
            .select({ openAmount: balanceParts.openAmount })
            .from(paymentInvoices)
            .leftJoin(balanceParts.payments, balanceParts.paymentJoin)
            .leftJoin(balanceParts.credits, balanceParts.creditJoin)
            .where(eq(paymentInvoices.id, invoice.id))
            .limit(1);

          const openCents =
            parseMoneyToCents(balanceRow?.openAmount ?? invoice.amount) ??
            BigInt(0);

          const currentEval = evaluateInstalmentStatuses(
            plan.instalments,
            asOfDate,
          );

          // Preserve fully paid instalments; collapse any partial payment into a settled line if present
          const preservedPaid: InstalmentScheduleItem[] = [];
          let preservedPaidCents = BigInt(0);
          for (const item of currentEval.items) {
            const paidCents = parseMoneyToCents(item.paidAmount) ?? BigInt(0);
            if (paidCents > BigInt(0)) {
              preservedPaid.push({
                index: preservedPaid.length + 1,
                dueDate: item.dueDate,
                amount: formatCentsToMoney(paidCents),
                status: "PAID",
                paidAmount: formatCentsToMoney(paidCents),
                paidAt: item.paidAt ?? asOfDate,
              });
              preservedPaidCents += paidCents;
            }
          }

          let remainingToScheduleCents = currentEval.totalRemainingCents;
          if (
            data.totalAgreedAmount !== undefined &&
            data.totalAgreedAmount !== null &&
            data.totalAgreedAmount.trim() !== ""
          ) {
            const parsedNewTotal = parseMoneyToCents(data.totalAgreedAmount);
            if (
              parsedNewTotal === null ||
              parsedNewTotal <= preservedPaidCents
            ) {
              return fail({
                message: t("instalments.invalidSchedule"),
                errorType: ErrorResponseTypes.VALIDATION_ERROR,
              });
            }
            if (parsedNewTotal > openCents) {
              return fail({
                message: t("instalments.amountExceedsOpenBalance"),
                errorType: ErrorResponseTypes.CONFLICT,
              });
            }
            remainingToScheduleCents = parsedNewTotal - preservedPaidCents;
          }

          if (remainingToScheduleCents <= BigInt(0)) {
            return fail({
              message: t("instalments.noRemainingToRenegotiate"),
              errorType: ErrorResponseTypes.CONFLICT,
            });
          }

          const newTotalCents = preservedPaidCents + remainingToScheduleCents;
          if (newTotalCents > openCents) {
            return fail({
              message: t("instalments.amountExceedsOpenBalance"),
              errorType: ErrorResponseTypes.CONFLICT,
            });
          }

          const remainingSchedule = buildInstalmentSchedule({
            totalCents: remainingToScheduleCents,
            instalmentCount: data.instalmentCount,
            firstDueDate,
            cadence: data.cadence,
            intervalDays: data.intervalDays,
            startIndex: preservedPaid.length + 1,
          });
          if (!remainingSchedule) {
            return fail({
              message: t("instalments.invalidSchedule"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }

          const combined = evaluateInstalmentStatuses(
            [...preservedPaid, ...remainingSchedule],
            asOfDate,
          );

          const [updated] = await tx
            .update(paymentInstalmentPlans)
            .set({
              status: "ACTIVE",
              totalAgreedAmount: formatCentsToMoney(newTotalCents),
              instalments: combined.items,
              note: data.note?.trim() || plan.note,
              revision: plan.revision + 1,
              updatedAt: new Date(),
            })
            .where(eq(paymentInstalmentPlans.id, plan.id))
            .returning();

          if (!updated) {
            return fail({
              message: t("errors.server.title"),
              errorType: ErrorResponseTypes.INTERNAL_ERROR,
            });
          }

          return success({
            saved: true,
            actionPerformed: data.action,
            resultPlanId: updated.id,
            planNumber: updated.planNumber,
            planStatus: updated.status,
            revision: updated.revision,
            currency: updated.currency,
            agreedTotal: updated.totalAgreedAmount,
            instalments: updated.instalments,
          });
        });
      }

      return fail({
        message: t("errors.validation.title"),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    } catch (error) {
      logger.error(
        "Failed to mutate payment instalment plan",
        parseError(error),
      );
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
