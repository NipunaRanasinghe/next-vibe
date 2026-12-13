import { createHmac } from "node:crypto";

import { identityEnv } from "next-vibe/identity/env";
import { z } from "zod";

import { cardholderTokenKeys } from "../../risk/card-identity/name-tokens";
import { whopCardFingerprint } from "../../risk/card-identity/whop";
import type { WhopPayment } from "./api";

export const whopAttemptEvidenceSchema = z.object({
  cardFingerprint: z.string().optional(),
  cardholderTokens: z.array(z.string()).optional(),
  providerAccount: z.string().optional(),
  cardholderKey: z.string().optional(),
  attemptedAt: z.iso.datetime(),
});

export type WhopAttemptEvidence = z.infer<typeof whopAttemptEvidenceSchema>;

/** Comparable across providers. Store only the HMAC of the normalized name. */
export function cardholderComparisonKey(
  name: string | null | undefined,
): string | undefined {
  const normalized = name
    ?.normalize("NFKC")
    .toLowerCase()
    .trim()
    .replace(/\s+/gu, " ");
  if (!normalized) {
    return undefined;
  }
  return createHmac("sha256", identityEnv.JWT_SECRET_KEY)
    .update("payment-cardholder:v1:")
    .update(normalized)
    .digest("hex");
}

export function whopAttemptEvidence(
  payment: WhopPayment,
  occurredAt: string | undefined,
): WhopAttemptEvidence {
  const card = payment.payment_instrument?.card;
  // The attempt timestamp is preferred over creation of the payment object.
  const attemptDate = [
    payment.last_payment_attempt_at,
    occurredAt,
    payment.created_at,
  ].find((value) => value && Number.isFinite(Date.parse(value)));
  return {
    cardFingerprint: whopCardFingerprint(card),
    cardholderTokens: cardholderTokenKeys(payment.billing_address?.name),
    providerAccount: payment.user?.id || undefined,
    cardholderKey: cardholderComparisonKey(payment.billing_address?.name),
    attemptedAt: attemptDate
      ? new Date(attemptDate).toISOString()
      : new Date(0).toISOString(),
  };
}
