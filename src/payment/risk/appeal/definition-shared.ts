import { dateSchema } from "next-vibe/core/definition/common.schema";
import { EndpointErrorTypes } from "next-vibe/core/definition/enums";
import { CurrenciesArr } from "next-vibe/core/i18n/core/config";
import { z } from "zod";

import { REFUND_APPEAL_MESSAGE_MAX } from "./constants";
import { RefundAppealStatusDB } from "./enum";

export const refundAppealErrorTypes = {
  [EndpointErrorTypes.VALIDATION_FAILED]: {
    title: "errors.validation",
    description: "errors.validation",
  },
  [EndpointErrorTypes.NETWORK_ERROR]: {
    title: "errors.network",
    description: "errors.network",
  },
  [EndpointErrorTypes.UNAUTHORIZED]: {
    title: "errors.unauthorized",
    description: "errors.unauthorized",
  },
  [EndpointErrorTypes.FORBIDDEN]: {
    title: "errors.forbidden",
    description: "errors.forbidden",
  },
  [EndpointErrorTypes.NOT_FOUND]: {
    title: "errors.notFound",
    description: "errors.notFound",
  },
  [EndpointErrorTypes.SERVER_ERROR]: {
    title: "errors.server",
    description: "errors.server",
  },
  [EndpointErrorTypes.UNKNOWN_ERROR]: {
    title: "errors.server",
    description: "errors.server",
  },
  [EndpointErrorTypes.CONFLICT]: {
    title: "errors.conflict",
    description: "errors.conflict",
  },
  [EndpointErrorTypes.UNSAVED_CHANGES]: {
    title: "errors.unsaved",
    description: "errors.unsaved",
  },
} as const;

export const appealMessageSchema = z
  .string()
  .trim()
  .min(1)
  .max(REFUND_APPEAL_MESSAGE_MAX);
export const appealPageSchema = z.coerce
  .number()
  .int()
  .min(1)
  .max(100_000)
  .default(1);

export const appealSummarySchema = z.object({
  id: z.uuid(),
  status: z.enum(RefundAppealStatusDB),
  createdAt: dateSchema,
  decidedAt: dateSchema.nullable(),
});

export const appealPaymentSchema = z.object({
  paymentTransactionId: z.uuid(),
  amount: z.string(),
  currency: z.enum(CurrenciesArr),
  paymentCreatedAt: dateSchema,
});
