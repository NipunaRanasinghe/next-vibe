import { z } from "zod";

import type { paymentTransactions } from "../../db";
import { PaymentProvider, PaymentStatus } from "../../enum";
import { PaymentRiskAction, PaymentRiskLevel } from "../enum";

export const blockedCardQuarantine = { cardPaymentQuarantined: true };
const blockedCardMetadata = z.object({
  cardPaymentQuarantined: z.literal(true),
});

export function isBlockedCardQuarantined(
  metadata: (typeof paymentTransactions.$inferSelect)["metadata"],
): boolean {
  return blockedCardMetadata.safeParse(metadata).success;
}

export interface ProtectiveRefundCandidate {
  userId: string | null;
  status: (typeof PaymentStatus)[keyof typeof PaymentStatus];
  provider: (typeof PaymentProvider)[keyof typeof PaymentProvider];
}

type Assessment = {
  level: (typeof PaymentRiskLevel)[keyof typeof PaymentRiskLevel];
  action: (typeof PaymentRiskAction)[keyof typeof PaymentRiskAction];
};

export function isProtectiveRefundCandidate(
  payment: ProtectiveRefundCandidate,
  trigger: { kind: "manual" } | { kind: "clear"; assessment: Assessment },
): boolean {
  if (!payment.userId) {
    return false;
  }
  if (trigger.kind === "manual") {
    return (
      payment.status === PaymentStatus.SUCCEEDED ||
      payment.status === PaymentStatus.REFUNDED
    );
  }
  return (
    payment.status === PaymentStatus.SUCCEEDED &&
    (payment.provider === PaymentProvider.STRIPE ||
      payment.provider === PaymentProvider.WHOP) &&
    trigger.assessment.level === PaymentRiskLevel.CLEAR &&
    trigger.assessment.action === PaymentRiskAction.REFUND_REVIEW
  );
}
