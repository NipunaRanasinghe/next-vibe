import "server-only";

import { desc, eq, sql } from "drizzle-orm";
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

import { apiUnlockVerifications } from "@/api-keys/unlock/db";
import {
  ApiVerificationKind,
  ApiVerificationStatus,
} from "@/api-keys/unlock/enum";
import { paymentTransactions } from "@/payment/db";
import { PaymentProvider } from "@/payment/enum";

import { paymentRiskAppeals } from "../appeal/db";
import { RefundAppealStatus } from "../appeal/enum";
import { paymentAttemptActivitySchema } from "../attempt-rules";
import { paymentRiskAssessments } from "../db";
import {
  oversightDisputeSchema,
  type PaymentRiskOversightRequest,
  type PaymentRiskOversightResponse,
} from "./definition";
import { oversightDisputesQuery } from "./disputes";
import { OversightView } from "./enum";
import { describeOversightSignal } from "./evidence";
import type { PaymentRiskOversightT } from "./i18n";

export class PaymentRiskOversightRepository {
  static async list(
    { view, page, limit }: PaymentRiskOversightRequest,
    locale: CountryLanguage,
    logger: EndpointLogger,
    t: PaymentRiskOversightT,
  ): Promise<ResponseType<PaymentRiskOversightResponse>> {
    const offset = (page - 1) * limit;
    const response: PaymentRiskOversightResponse = {
      resultView: view,
      currentPage: page,
      hasMore: false,
      payments: [],
      disputes: [],
      idAppeals: [],
      refundAppeals: [],
    };

    try {
      switch (view) {
        case OversightView.PAYMENTS: {
          const risk = paymentRiskAssessments;
          const payment = paymentTransactions;
          const rows = await db
            .select({
              paymentTransactionId: risk.paymentTransactionId,
              score: risk.score,
              level: risk.level,
              action: risk.action,
              signals: risk.signals,
              attemptActivity: risk.attemptActivity,
              assessedAt: risk.assessedAt,
              provider: payment.provider,
              amount: payment.amount,
              currency: payment.currency,
            })
            .from(risk)
            .innerJoin(payment, eq(payment.id, risk.paymentTransactionId))
            .orderBy(desc(risk.assessedAt), desc(risk.paymentTransactionId))
            .limit(limit + 1)
            .offset(offset);
          response.hasMore = rows.length > limit;
          response.payments = rows.slice(0, limit).map((row) => ({
            ...row,
            amount: Number(row.amount),
            attemptActivity:
              row.provider === PaymentProvider.WHOP
                ? (paymentAttemptActivitySchema.safeParse(row.attemptActivity)
                    .data ?? null)
                : null,
            signals: row.signals.map((signal) =>
              describeOversightSignal(signal, locale),
            ),
          }));
          break;
        }
        case OversightView.DISPUTES: {
          const { rows } = await db.execute(
            oversightDisputesQuery(limit + 1, offset),
          );
          const disputes = z.array(oversightDisputeSchema).safeParse(rows);
          if (!disputes.success) {
            logger.error(
              "Payment risk oversight dispute rows did not match the response schema",
              {
                fields: disputes.error.issues.map((issue) =>
                  issue.path.join("."),
                ),
              },
            );
            return fail({
              message: t("error.server"),
              errorType: ErrorResponseTypes.INTERNAL_ERROR,
            });
          }
          response.hasMore = disputes.data.length > limit;
          response.disputes = disputes.data.slice(0, limit);
          break;
        }
        case OversightView.ID_APPEALS: {
          const verification = apiUnlockVerifications;
          const rows = await db
            .select({
              id: verification.id,
              userId: verification.userId,
              status: verification.status,
              submittedAt: verification.createdAt,
              decidedAt: verification.decidedAt,
            })
            .from(verification)
            .where(eq(verification.kind, ApiVerificationKind.APPEAL))
            .orderBy(
              desc(
                sql`${verification.status} = ${ApiVerificationStatus.PENDING}`,
              ),
              desc(verification.createdAt),
              desc(verification.id),
            )
            .limit(limit + 1)
            .offset(offset);
          response.hasMore = rows.length > limit;
          response.idAppeals = rows.slice(0, limit);
          break;
        }
        case OversightView.REFUND_APPEALS: {
          const appeal = paymentRiskAppeals;
          const rows = await db
            .select({
              id: appeal.id,
              userId: appeal.userId,
              deletedUserRef: appeal.deletedUserRef,
              paymentTransactionId: appeal.paymentTransactionId,
              status: appeal.status,
              submittedAt: appeal.createdAt,
              decidedAt: appeal.decidedAt,
            })
            .from(appeal)
            .orderBy(
              desc(sql`${appeal.status} = ${RefundAppealStatus.PENDING}`),
              desc(appeal.createdAt),
              desc(appeal.id),
            )
            .limit(limit + 1)
            .offset(offset);
          response.hasMore = rows.length > limit;
          response.refundAppeals = rows.slice(0, limit);
          break;
        }
      }
      return success(response);
    } catch (error) {
      logger.error("Payment risk oversight could not load its listing", {
        view,
        error: parseError(error),
      });
      return fail({
        message: t("error.server"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
