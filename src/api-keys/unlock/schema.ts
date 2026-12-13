/**
 * Shape of an account's API unlock status: returned by the unlock endpoint
 * and embedded in the API keys list. Client-safe.
 */

import { dateSchema } from "next-vibe/core/definition/common.schema";
import { z } from "zod";

import {
  ApiUnlockHoldDB,
  ApiUnlockSourceDB,
  ApiVerificationKindDB,
  ApiVerificationRejectReasonDB,
  ApiVerificationStatusDB,
  IdDocumentTypeDB,
} from "./enum";

export const apiUnlockVerificationSchema = z.object({
  id: z.string().uuid(),
  kind: z.enum(ApiVerificationKindDB),
  status: z.enum(ApiVerificationStatusDB),
  /** Null = an appeal without a document. */
  documentType: z.enum(IdDocumentTypeDB).nullable(),
  submittedAt: dateSchema,
  decidedAt: dateSchema.nullable(),
  rejectReason: z.enum(ApiVerificationRejectReasonDB).nullable(),
});

export const apiUnlockStatusSchema = z.object({
  /** True = /v1 is not limited by the unlock rules. */
  unlocked: z.boolean(),
  source: z.enum(ApiUnlockSourceDB),
  /** When the waiting period unlocks the account; null = it will not. */
  unlocksAt: dateSchema.nullable(),
  /** Whole hours until unlocksAt (at least 1); null = no automatic unlock. */
  unlocksInHours: z.number().nullable(),
  /** Why no waiting period runs while locked; null = it runs or unlocked. */
  hold: z.enum(ApiUnlockHoldDB).nullable(),
  /** Days a first card purchase waits before the API unlocks. */
  waitDays: z.number(),
  /** Total /v1 allowance for the card window. Zero on a payment risk hold. */
  windowCreditLimit: z.number(),
  /** Credits already billed through /v1 in the card window. */
  windowCreditsUsed: z.number(),
  /** Crypto-paid or granted credits still usable on /v1 while locked. */
  trustedCreditsLeft: z.number(),
  /** Document uploads (ID check, appeal attachment) are switched on. */
  idCheckEnabled: z.boolean(),
  /** The account may request a review of its rejected ID check now. */
  appealAllowed: z.boolean(),
  /** When the next appeal becomes possible (cooldown); null = n/a. */
  appealAvailableAt: dateSchema.nullable(),
  /**
   * One-time code the selfie must show on a handwritten slip; null while no
   * document upload is possible (ID checks off, unlocked, review pending).
   */
  selfieCode: z.string().nullable(),
  selfieCodeExpiresAt: dateSchema.nullable(),
  /** The effective approval when verified, otherwise the newest submission. */
  verification: apiUnlockVerificationSchema.nullable(),
});

export type ApiUnlockStatus = z.infer<typeof apiUnlockStatusSchema>;
