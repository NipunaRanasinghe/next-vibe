import { createEnumOptions } from "next-vibe/unified-ui/_shared/enum";

import { scopedTranslation } from "./i18n";

export const { enum: RefundAppealStatus, options: RefundAppealStatusOptions } =
  createEnumOptions(scopedTranslation, {
    PENDING: "status.pending",
    APPROVED: "status.approved",
    REJECTED: "status.rejected",
  });

export const RefundAppealStatusDB = [
  RefundAppealStatus.PENDING,
  RefundAppealStatus.APPROVED,
  RefundAppealStatus.REJECTED,
] as const;

export const {
  enum: RefundAppealDecision,
  options: RefundAppealDecisionOptions,
} = createEnumOptions(scopedTranslation, {
  APPROVE: "decision.approve",
  REJECT: "decision.reject",
});

export const RefundAppealDecisionDB = [
  RefundAppealDecision.APPROVE,
  RefundAppealDecision.REJECT,
] as const;
