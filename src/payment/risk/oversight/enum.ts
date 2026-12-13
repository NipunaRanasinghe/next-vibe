import { createEnumOptions } from "next-vibe/unified-ui/_shared/enum";

import { scopedTranslation } from "./i18n";

export const {
  enum: OversightView,
  options: OversightViewOptions,
  Value: OversightViewValue,
} = createEnumOptions(scopedTranslation, {
  PAYMENTS: "view.payments",
  DISPUTES: "view.disputes",
  ID_APPEALS: "view.idAppeals",
  REFUND_APPEALS: "view.refundAppeals",
});

export const OversightViewDB = [
  OversightView.PAYMENTS,
  OversightView.DISPUTES,
  OversightView.ID_APPEALS,
  OversightView.REFUND_APPEALS,
] as const;
