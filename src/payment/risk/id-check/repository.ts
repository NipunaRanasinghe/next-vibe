import "server-only";

import { desc, eq, sql } from "drizzle-orm";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";
import { UserRole } from "next-vibe/identity/roles/enum";
import { users } from "next-vibe/identity/user/db";
import type { EndpointLogger } from "next-vibe/logger/types";

import { paymentRiskIdCheckEvents } from "./db";
import type { IdCheckRequest, IdCheckResponse } from "./definition";
import type { IdCheckT } from "./i18n";

export async function setManualIdCheck(
  data: IdCheckRequest,
  actor: JwtPrivatePayloadType,
  logger: EndpointLogger,
  t: IdCheckT,
): Promise<ResponseType<IdCheckResponse>> {
  if (!actor.roles.includes(UserRole.ADMIN)) {
    return fail({
      message: t("errors.forbidden"),
      errorType: ErrorResponseTypes.FORBIDDEN,
    });
  }
  try {
    return await db.transaction(async (tx) => {
      const [account] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, data.userId))
        .for("update");
      if (!account) {
        return fail({
          message: t("errors.missing"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }
      const [latest] = await tx
        .select({
          id: paymentRiskIdCheckEvents.id,
          required: paymentRiskIdCheckEvents.required,
          reason: paymentRiskIdCheckEvents.reason,
        })
        .from(paymentRiskIdCheckEvents)
        .where(eq(paymentRiskIdCheckEvents.userId, account.id))
        .orderBy(
          desc(paymentRiskIdCheckEvents.createdAt),
          desc(paymentRiskIdCheckEvents.id),
        )
        .limit(1);
      if (
        (latest?.required ?? false) === data.required &&
        (!data.required || latest?.reason === data.reason)
      ) {
        return success({
          auditId: latest?.id ?? null,
          manualRequired: data.required,
          changed: false,
        });
      }
      const [event] = await tx
        .insert(paymentRiskIdCheckEvents)
        .values({
          userId: account.id,
          actorId: actor.id,
          required: data.required,
          reason: data.reason,
          createdAt: sql`clock_timestamp() at time zone 'UTC'`,
        })
        .returning({ id: paymentRiskIdCheckEvents.id });
      return success({
        auditId: event.id,
        manualRequired: data.required,
        changed: true,
      });
    });
  } catch (error) {
    logger.error("Manual API ID check update failed", {
      userId: data.userId,
      error: parseError(error),
    });
    return fail({
      message: t("errors.failed"),
      errorType: ErrorResponseTypes.INTERNAL_ERROR,
    });
  }
}
