import { z } from "zod";

import { API_KEYS_PAGE_PATH } from "@/api-keys/constants";
import { ApiUnlockHold, ApiUnlockHoldDB } from "@/api-keys/unlock/enum";
import type { ApiUnlockStatus } from "@/api-keys/unlock/schema";
import { getApiVerificationAction } from "@/api-keys/unlock/verification-action";

import type { CountryLanguage } from "../../core/i18n/core/config";
import { inferenceAccessRefusalSchema } from "../../core/route/response.schema";

export const remoteInferenceAccessSchema = z.discriminatedUnion("unlocked", [
  z.object({ unlocked: z.literal(true) }),
  inferenceAccessRefusalSchema.extend({
    unlocked: z.literal(false),
    reason: inferenceAccessRefusalSchema.shape.reason.nullable(),
    hold: z.enum(ApiUnlockHoldDB).nullable(),
    verificationAction: z.enum(["verify", "appeal", "status"]),
  }),
]);

export type RemoteInferenceAccess = z.infer<typeof remoteInferenceAccessSchema>;

export function projectRemoteInferenceAccess(
  status: ApiUnlockStatus,
  remoteUrl: string,
  locale: CountryLanguage,
): RemoteInferenceAccess | null {
  if (status.unlocked) {
    return { unlocked: true };
  }

  const origin = URL.parse(remoteUrl);
  if (!origin || !["http:", "https:"].includes(origin.protocol)) {
    return null;
  }

  const remainingCredits =
    Math.max(0, status.windowCreditLimit - status.windowCreditsUsed) +
    status.trustedCreditsLeft;
  const reason =
    status.hold === ApiUnlockHold.PAYMENT_RISK ||
    status.hold === ApiUnlockHold.REJECTED_CHECK
      ? "id_check_required"
      : remainingCredits <= 0
        ? "cap_reached"
        : null;

  const access = remoteInferenceAccessSchema.safeParse({
    unlocked: false,
    reason,
    hold: status.hold,
    remainingCredits,
    unlocksAt:
      status.unlocksAt && Number.isFinite(status.unlocksAt.getTime())
        ? status.unlocksAt.toISOString()
        : null,
    verificationAction: getApiVerificationAction(status),
    verificationUrl: new URL(
      `/${locale}/${API_KEYS_PAGE_PATH}?verify=1`,
      origin.origin,
    ).href,
  });
  return access.success ? access.data : null;
}
