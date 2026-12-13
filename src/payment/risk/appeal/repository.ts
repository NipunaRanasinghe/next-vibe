import "server-only";

import { and, desc, eq } from "drizzle-orm";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import { databaseFailureDiagnostics } from "next-vibe/database/error-diagnostics";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";

import { paymentTransactions } from "@/payment/db";
import { paymentRiskAssessments } from "@/payment/risk/db";
import { PaymentRiskAction } from "@/payment/risk/enum";

import { REFUND_APPEAL_PAGE_SIZE } from "./constants";
import { paymentRiskAppeals } from "./db";
import type {
  CustomerRefundAppealsGetRequest,
  CustomerRefundAppealsGetResponse,
  RefundAppealPostRequest,
  RefundAppealPostResponse,
} from "./definition";
import type { RefundAppealT } from "./i18n";

export class RefundAppealRepository {
  static async list(
    user: JwtPrivatePayloadType,
    data: CustomerRefundAppealsGetRequest,
    logger: EndpointLogger,
    t: RefundAppealT,
  ): Promise<ResponseType<CustomerRefundAppealsGetResponse>> {
    try {
      const rows = await db
        .select({
          paymentTransactionId: paymentTransactions.id,
          amount: paymentTransactions.amount,
          currency: paymentTransactions.currency,
          paymentCreatedAt: paymentTransactions.createdAt,
          appeal: {
            id: paymentRiskAppeals.id,
            status: paymentRiskAppeals.status,
            createdAt: paymentRiskAppeals.createdAt,
            decidedAt: paymentRiskAppeals.decidedAt,
          },
        })
        .from(paymentTransactions)
        .innerJoin(
          paymentRiskAssessments,
          eq(
            paymentRiskAssessments.paymentTransactionId,
            paymentTransactions.id,
          ),
        )
        .leftJoin(
          paymentRiskAppeals,
          and(
            eq(paymentRiskAppeals.paymentTransactionId, paymentTransactions.id),
            eq(paymentRiskAppeals.userId, user.id),
          ),
        )
        .where(
          and(
            eq(paymentTransactions.userId, user.id),
            eq(paymentRiskAssessments.action, PaymentRiskAction.REFUNDED),
          ),
        )
        .orderBy(
          desc(paymentRiskAssessments.assessedAt),
          desc(paymentTransactions.id),
        )
        .limit(REFUND_APPEAL_PAGE_SIZE + 1)
        .offset((data.page - 1) * REFUND_APPEAL_PAGE_SIZE);
      return success({
        payments: rows.slice(0, REFUND_APPEAL_PAGE_SIZE),
        currentPage: data.page,
        hasMore: rows.length > REFUND_APPEAL_PAGE_SIZE,
      });
    } catch (error) {
      logger.error(
        "Protective refund appeal customer list failed",
        databaseFailureDiagnostics(
          error instanceof Error ? error : parseError(error),
        ),
      );
      return fail({
        message: t("errors.server"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  static async submit(
    user: JwtPrivatePayloadType,
    data: RefundAppealPostRequest,
    logger: EndpointLogger,
    t: RefundAppealT,
  ): Promise<ResponseType<RefundAppealPostResponse>> {
    try {
      return await db.transaction(async (tx) => {
        // Lock the qualifying records so ownership and action remain valid through insertion.
        const [eligible] = await tx
          .select({ id: paymentTransactions.id })
          .from(paymentTransactions)
          .innerJoin(
            paymentRiskAssessments,
            eq(
              paymentRiskAssessments.paymentTransactionId,
              paymentTransactions.id,
            ),
          )
          .where(
            and(
              eq(paymentTransactions.id, data.paymentTransactionId),
              eq(paymentTransactions.userId, user.id),
              eq(paymentRiskAssessments.action, PaymentRiskAction.REFUNDED),
            ),
          )
          .for("update", { of: [paymentTransactions, paymentRiskAssessments] });
        if (!eligible) {
          return fail({
            message: t("errors.ineligible"),
            errorType: ErrorResponseTypes.NOT_FOUND,
          });
        }

        const summary = {
          id: paymentRiskAppeals.id,
          status: paymentRiskAppeals.status,
          createdAt: paymentRiskAppeals.createdAt,
          decidedAt: paymentRiskAppeals.decidedAt,
        };
        const [created] = await tx
          .insert(paymentRiskAppeals)
          .values({
            paymentTransactionId: eligible.id,
            userId: user.id,
            message: data.message,
          })
          .onConflictDoNothing({
            target: paymentRiskAppeals.paymentTransactionId,
          })
          .returning(summary);
        if (created) {
          return success({ appeal: created });
        }

        const [existing] = await tx
          .select(summary)
          .from(paymentRiskAppeals)
          .where(
            and(
              eq(paymentRiskAppeals.paymentTransactionId, eligible.id),
              eq(paymentRiskAppeals.userId, user.id),
            ),
          );
        if (existing) {
          return success({ appeal: existing });
        }
        return fail({
          message: t("errors.ineligible"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      });
    } catch (error) {
      logger.error(
        "Protective refund appeal submission failed",
        databaseFailureDiagnostics(
          error instanceof Error ? error : parseError(error),
        ),
      );
      return fail({
        message: t("errors.server"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
