import "server-only";

import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";
import { UserRole } from "next-vibe/identity/roles/enum";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import type {
  ProtectiveRefundRequest,
  ProtectiveRefundResponse,
} from "./definition";
import { runProtectiveRefund } from "./engine";
import type { ProtectiveRefundT } from "./i18n";
import { maybeSendCompletedProtectiveRefund } from "./send-mail";

const paymentIdsSchema = z.array(z.uuid()).min(1);

export async function executeProtectiveRefund(
  data: ProtectiveRefundRequest,
  actor: JwtPrivatePayloadType,
  logger: EndpointLogger,
  t: ProtectiveRefundT,
): Promise<ResponseType<ProtectiveRefundResponse>> {
  if (!actor.roles.includes(UserRole.ADMIN)) {
    return fail({
      message: t("validation"),
      errorType: ErrorResponseTypes.FORBIDDEN,
    });
  }
  const paymentIds = paymentIdsSchema.safeParse(
    data.paymentIds?.split(/[\s,]+/u).filter(Boolean),
  );
  if (
    [data.userId, data.paymentIds, data.caseId].filter(Boolean).length !== 1 ||
    (data.paymentIds && !paymentIds.success)
  ) {
    return fail({
      message: t("validation"),
      errorType: ErrorResponseTypes.VALIDATION_ERROR,
    });
  }
  const result = await runProtectiveRefund(
    {
      actorUserId: actor.id,
      scope: data.caseId
        ? { kind: "case", caseId: data.caseId }
        : data.userId
          ? { kind: "user", userId: data.userId }
          : { kind: "payments", paymentIds: paymentIds.data ?? [] },
    },
    logger,
  );
  if (!result.success) {
    return result;
  }
  const { caseId, payments, complete } = result.data;
  const notice = await maybeSendCompletedProtectiveRefund(result.data, logger);
  return success({ refundCaseId: caseId, complete, payments, notice });
}
