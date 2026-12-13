import "server-only";

import { coreClientEnv } from "next-vibe/core/env-client";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  type ErrorResponseType,
  ErrorResponseTypes,
  fail,
  type InferenceAccessRefusal,
} from "next-vibe/core/route/response.schema";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";

import { formatCreditAmount } from "@/products/credit-money";

import { API_KEYS_PAGE_PATH } from "../constants";
import { ApiUnlockHold } from "./enum";
import { scopedTranslation } from "./i18n";
import type { ApiUnlockDecision } from "./rules";
import { getApiUnlockDecision, isAdminUser } from "./status";

type LockedDecision = Extract<ApiUnlockDecision, { unlocked: false }>;

export function inferenceAccessRefusal(
  decision: LockedDecision,
  baseUrl: string,
  locale: CountryLanguage,
  remainingCredits = decision.allowanceRemaining,
): InferenceAccessRefusal {
  return {
    reason:
      decision.hold === ApiUnlockHold.PAYMENT_RISK ||
      decision.hold === ApiUnlockHold.REJECTED_CHECK
        ? "id_check_required"
        : "cap_reached",
    remainingCredits,
    unlocksAt: decision.unlocksAt?.toISOString() ?? null,
    verificationUrl: new URL(
      `/${locale}/${API_KEYS_PAGE_PATH}?verify=1`,
      baseUrl,
    ).toString(),
  };
}

export async function readRemoteInferenceRestriction(
  user: JwtPrivatePayloadType,
  reader?: Parameters<typeof getApiUnlockDecision>[3],
  now?: Date,
): Promise<LockedDecision | null> {
  const { decision } = await getApiUnlockDecision(
    user.id,
    isAdminUser(user),
    now,
    reader,
  );
  return decision.unlocked ? null : decision;
}

export function remoteInferenceRefused(
  decision: LockedDecision,
  locale: CountryLanguage,
  remainingCredits = decision.allowanceRemaining,
): ErrorResponseType {
  const refusal = inferenceAccessRefusal(
    decision,
    coreClientEnv.NEXT_PUBLIC_APP_URL,
    locale,
    remainingCredits,
  );
  const { t } = scopedTranslation.scopedT(locale);
  const reason =
    refusal.reason === "id_check_required"
      ? t("status.widget.remoteRiskError", { url: refusal.verificationUrl })
      : t("status.widget.remoteAllowanceError", {
          url: refusal.verificationUrl,
          remaining: formatCreditAmount(refusal.remainingCredits, locale),
        });
  return fail({
    message: t("status.widget.remoteErrorWithPrivacy", {
      reason,
      privacy: t("status.widget.remoteReviewPrivacy"),
    }),
    errorType: ErrorResponseTypes.PAYMENT_REQUIRED,
    inferenceAccess: refusal,
    expected: true,
  });
}
