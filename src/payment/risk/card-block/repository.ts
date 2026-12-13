import "server-only";

import { eq } from "drizzle-orm";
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

import { hydrateAccountCardIdentities } from "../card-identity/resolver";
import type {
  CardPaymentBlockRequest,
  CardPaymentBlockResponse,
} from "./definition";
import type { CardPaymentBlockT } from "./i18n";
import { setCardPaymentsBlock } from "./state";

export async function setManualCardPaymentsBlock(
  input: CardPaymentBlockRequest,
  actor: JwtPrivatePayloadType,
  logger: EndpointLogger,
  t: CardPaymentBlockT,
): Promise<ResponseType<CardPaymentBlockResponse>> {
  if (!actor.roles.includes(UserRole.ADMIN)) {
    return fail({
      message: t("errors.forbidden"),
      errorType: ErrorResponseTypes.FORBIDDEN,
    });
  }
  try {
    if (input.blocked) {
      await hydrateAccountCardIdentities(input.userId);
    }
    const recorded = await db.transaction(async (tx) => {
      const [account] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, input.userId))
        .for("key share");
      return account
        ? await setCardPaymentsBlock({ ...input, actorUserId: actor.id }, tx)
        : null;
    });
    if (recorded === null) {
      return fail({
        message: t("errors.missing"),
        errorType: ErrorResponseTypes.NOT_FOUND,
      });
    }
    if (recorded) {
      return success({
        cardPaymentsBlocked: input.blocked,
        auditId: recorded.auditId,
      });
    }
  } catch (error) {
    logger.error("Card-payment block decision failed", parseError(error));
  }
  return fail({
    message: t("errors.failed"),
    errorType: ErrorResponseTypes.INTERNAL_ERROR,
  });
}
