import "server-only";

import { and, desc, eq, exists, ne, sql } from "drizzle-orm";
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
import { UserRole } from "next-vibe/identity/roles/enum";
import type { EndpointLogger } from "next-vibe/logger/types";

import { apiUnlockVerifications } from "@/api-keys/unlock/db";
import { paymentTransactions } from "@/payment/db";
import {
  cardPaymentBlockReasons,
  setCardPaymentsBlock,
} from "@/payment/risk/card-block/state";
import { paymentRiskAssessments } from "@/payment/risk/db";
import { PaymentRiskAction } from "@/payment/risk/enum";

import { REFUND_APPEAL_PAGE_SIZE } from "../constants";
import { paymentRiskAppeals } from "../db";
import { RefundAppealDecision, RefundAppealStatus } from "../enum";
import type { RefundAppealT } from "../i18n";
import type {
  RefundAppealReviewGetRequest,
  RefundAppealReviewGetResponse,
  RefundAppealReviewPostRequest,
  RefundAppealReviewPostResponse,
} from "./definition";

export class RefundAppealReviewRepository {
  private static readonly auditFields = {
    id: paymentRiskAppeals.id,
    userId: paymentRiskAppeals.userId,
    deletedUserRef: paymentRiskAppeals.deletedUserRef,
    status: paymentRiskAppeals.status,
    createdAt: paymentRiskAppeals.createdAt,
    decidedAt: paymentRiskAppeals.decidedAt,
    decidedBy: paymentRiskAppeals.decidedBy,
    reviewNote: paymentRiskAppeals.reviewNote,
  };

  static async list(
    reviewer: JwtPrivatePayloadType,
    data: RefundAppealReviewGetRequest,
    logger: EndpointLogger,
    t: RefundAppealT,
  ): Promise<ResponseType<RefundAppealReviewGetResponse>> {
    if (!reviewer.roles.includes(UserRole.ADMIN)) {
      return fail({
        message: t("errors.forbidden"),
        errorType: ErrorResponseTypes.FORBIDDEN,
      });
    }
    try {
      const latestIdentity = db
        .select({ status: apiUnlockVerifications.status })
        .from(apiUnlockVerifications)
        .where(eq(apiUnlockVerifications.userId, paymentRiskAppeals.userId))
        .orderBy(
          desc(apiUnlockVerifications.createdAt),
          desc(apiUnlockVerifications.id),
        )
        .limit(1)
        .as("latest_identity");
      const rows = await db
        .select({
          ...this.auditFields,
          paymentTransactionId: paymentRiskAppeals.paymentTransactionId,
          amount: paymentTransactions.amount,
          currency: paymentTransactions.currency,
          paymentCreatedAt: paymentTransactions.createdAt,
          message: paymentRiskAppeals.message,
          identityStatus: latestIdentity.status,
        })
        .from(paymentRiskAppeals)
        .innerJoin(
          paymentTransactions,
          eq(paymentTransactions.id, paymentRiskAppeals.paymentTransactionId),
        )
        .leftJoinLateral(latestIdentity, sql`true`)
        .where(
          and(
            data.status === undefined
              ? undefined
              : eq(paymentRiskAppeals.status, data.status),
            data.paymentTransactionId === undefined
              ? undefined
              : eq(
                  paymentRiskAppeals.paymentTransactionId,
                  data.paymentTransactionId,
                ),
          ),
        )
        .orderBy(
          desc(eq(paymentRiskAppeals.status, RefundAppealStatus.PENDING)),
          desc(paymentRiskAppeals.createdAt),
          desc(paymentRiskAppeals.id),
        )
        .limit(REFUND_APPEAL_PAGE_SIZE + 1)
        .offset((data.page - 1) * REFUND_APPEAL_PAGE_SIZE);
      return success({
        appeals: rows.slice(0, REFUND_APPEAL_PAGE_SIZE),
        currentPage: data.page,
        hasMore: rows.length > REFUND_APPEAL_PAGE_SIZE,
      });
    } catch (error) {
      logger.error(
        "Protective refund appeal review list failed",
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

  static async decide(
    reviewer: JwtPrivatePayloadType,
    data: RefundAppealReviewPostRequest,
    logger: EndpointLogger,
    t: RefundAppealT,
  ): Promise<ResponseType<RefundAppealReviewPostResponse>> {
    if (!reviewer.roles.includes(UserRole.ADMIN)) {
      return fail({
        message: t("errors.forbidden"),
        errorType: ErrorResponseTypes.FORBIDDEN,
      });
    }
    try {
      const status =
        data.decision === RefundAppealDecision.APPROVE
          ? RefundAppealStatus.APPROVED
          : RefundAppealStatus.REJECTED;
      const decided = await db.transaction(async (tx) => {
        const approvalTime = sql`transaction_timestamp()`;
        const [row] = await tx
          .update(paymentRiskAppeals)
          .set({
            status,
            reviewNote: data.reviewNote,
            decidedAt: sql`${approvalTime} AT TIME ZONE 'UTC'`,
            decidedBy: reviewer.id,
          })
          .where(
            and(
              eq(paymentRiskAppeals.id, data.appealId),
              eq(paymentRiskAppeals.status, RefundAppealStatus.PENDING),
              ne(paymentRiskAppeals.userId, reviewer.id),
              exists(
                tx
                  .select({ id: paymentRiskAssessments.paymentTransactionId })
                  .from(paymentRiskAssessments)
                  .where(
                    and(
                      eq(
                        paymentRiskAssessments.paymentTransactionId,
                        paymentRiskAppeals.paymentTransactionId,
                      ),
                      eq(
                        paymentRiskAssessments.action,
                        PaymentRiskAction.REFUNDED,
                      ),
                    ),
                  ),
              ),
            ),
          )
          .returning(this.auditFields);
        if (row?.userId && status === RefundAppealStatus.APPROVED) {
          await setCardPaymentsBlock(
            {
              userId: row.userId,
              blocked: false,
              reason: cardPaymentBlockReasons.refundAppealApproval,
              actorUserId: reviewer.id,
              sourceId: row.id,
              decidedAt: approvalTime,
            },
            tx,
          );
        }
        return row;
      });
      if (decided) {
        logger.info("Protective refund appeal decided", {
          appealId: decided.id,
          reviewerId: reviewer.id,
          status,
        });
        return success({ appeal: decided });
      }

      const [existing] = await db
        .select(this.auditFields)
        .from(paymentRiskAppeals)
        .where(eq(paymentRiskAppeals.id, data.appealId));
      if (
        !existing ||
        (existing.status === RefundAppealStatus.PENDING &&
          existing.userId !== reviewer.id)
      ) {
        return fail({
          message: t("errors.notFound"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }
      if (existing.userId === reviewer.id) {
        return fail({
          message: t("errors.selfReview"),
          errorType: ErrorResponseTypes.FORBIDDEN,
        });
      }
      if (
        existing.status === status &&
        existing.reviewNote === data.reviewNote
      ) {
        return success({ appeal: existing });
      }
      return fail({
        message: t("errors.conflict"),
        errorType: ErrorResponseTypes.CONFLICT,
      });
    } catch (error) {
      logger.error(
        "Protective refund appeal decision failed",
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
