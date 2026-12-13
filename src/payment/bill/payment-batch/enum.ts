/**
 * Payment batch enums & option lists with scoped i18n labels.
 */

import { createEnumOptions } from "next-vibe/unified-ui/_shared/enum";

import { type PaymentBatchTranslationKey, scopedTranslation } from "./i18n";

/**
 * Payment batch lifecycle states (stored as text with Drizzle enum constraint, never pgEnum).
 */
export const PaymentBatchStatusDB = [
  "DRAFT",
  "PENDING_APPROVAL",
  "APPROVED",
  "EXPORTED",
  "CANCELLED",
] as const;

export type PaymentBatchStatusValue = (typeof PaymentBatchStatusDB)[number];

/**
 * Statuses during which a bill is locked against inclusion in another payment batch.
 */
export const ACTIVE_PAYMENT_BATCH_STATUSES = [
  "DRAFT",
  "PENDING_APPROVAL",
  "APPROVED",
] as const satisfies readonly PaymentBatchStatusValue[];

/**
 * Approval workflow actions.
 */
export const PaymentBatchApprovalActionDB = [
  "approve",
  "reject",
  "cancel",
] as const;

export type PaymentBatchApprovalActionValue =
  (typeof PaymentBatchApprovalActionDB)[number];

/**
 * Supported payment instruction export formats.
 */
export const PaymentBatchExportFormatDB = [
  "sepa_pain001",
  "csv",
  "json",
] as const;

export type PaymentBatchExportFormatValue =
  (typeof PaymentBatchExportFormatDB)[number];

export const {
  enum: PaymentBatchStatusLabel,
  options: PaymentBatchStatusLabelOptions,
  Value: PaymentBatchStatusLabelValue,
} = createEnumOptions(scopedTranslation, {
  DRAFT: "enums.batchStatus.DRAFT",
  PENDING_APPROVAL: "enums.batchStatus.PENDING_APPROVAL",
  APPROVED: "enums.batchStatus.APPROVED",
  EXPORTED: "enums.batchStatus.EXPORTED",
  CANCELLED: "enums.batchStatus.CANCELLED",
} as const);

export const PaymentBatchStatusOptions: Array<{
  value: PaymentBatchStatusValue;
  label: PaymentBatchTranslationKey;
}> = [
  { value: "DRAFT", label: "enums.batchStatus.DRAFT" },
  { value: "PENDING_APPROVAL", label: "enums.batchStatus.PENDING_APPROVAL" },
  { value: "APPROVED", label: "enums.batchStatus.APPROVED" },
  { value: "EXPORTED", label: "enums.batchStatus.EXPORTED" },
  { value: "CANCELLED", label: "enums.batchStatus.CANCELLED" },
];

export const PaymentBatchApprovalActionOptions: Array<{
  value: PaymentBatchApprovalActionValue;
  label: PaymentBatchTranslationKey;
}> = [
  { value: "approve", label: "enums.approvalAction.approve" },
  { value: "reject", label: "enums.approvalAction.reject" },
  { value: "cancel", label: "enums.approvalAction.cancel" },
];

export const PaymentBatchExportFormatOptions: Array<{
  value: PaymentBatchExportFormatValue;
  label: PaymentBatchTranslationKey;
}> = [
  { value: "sepa_pain001", label: "enums.exportFormat.sepa_pain001" },
  { value: "csv", label: "enums.exportFormat.csv" },
  { value: "json", label: "enums.exportFormat.json" },
];

const PAYMENT_BATCH_STATUS_LABEL_KEYS: Record<
  PaymentBatchStatusValue,
  PaymentBatchTranslationKey
> = {
  DRAFT: "enums.batchStatus.DRAFT",
  PENDING_APPROVAL: "enums.batchStatus.PENDING_APPROVAL",
  APPROVED: "enums.batchStatus.APPROVED",
  EXPORTED: "enums.batchStatus.EXPORTED",
  CANCELLED: "enums.batchStatus.CANCELLED",
};

export function paymentBatchStatusLabelKey(
  status: PaymentBatchStatusValue,
): PaymentBatchTranslationKey {
  return PAYMENT_BATCH_STATUS_LABEL_KEYS[status];
}

const PAYMENT_BATCH_STATUS_VARIANTS: Record<
  PaymentBatchStatusValue,
  "default" | "success" | "warning" | "danger" | "info" | "muted"
> = {
  DRAFT: "muted",
  PENDING_APPROVAL: "warning",
  APPROVED: "info",
  EXPORTED: "success",
  CANCELLED: "danger",
};

export function paymentBatchStatusVariant(
  status: PaymentBatchStatusValue,
): "default" | "success" | "warning" | "danger" | "info" | "muted" {
  return PAYMENT_BATCH_STATUS_VARIANTS[status];
}
