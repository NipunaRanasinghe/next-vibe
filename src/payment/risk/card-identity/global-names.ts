import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "next-vibe/database";
import { z } from "zod";

import { paymentTransactions, paymentWebhooks } from "../../db";
import { PaymentProvider } from "../../enum";
import { whopAttemptEvidenceSchema } from "../../providers/whop/attempt-evidence";
import {
  type CardPaymentEvidence,
  paymentEvidenceDate,
  WHOP_PAYMENT_PREFIX,
  whopBillingAddress,
  whopCard,
  whopIin,
  whopLastFour,
  whopPaymentData,
} from "../provider-evidence";
import { cardholderTokenKeys } from "./name-tokens";
import { countCardholderNames } from "./names";
import { whopCardFingerprint, whopFingerprintCardSchema } from "./whop";

const signedRowSchema = z.object({
  card: whopFingerprintCardSchema,
  name: z.string().nullish(),
  created: z.string().nullish(),
  attempted: z.string().nullish(),
  paid: z.string().nullish(),
});

export async function loadWhopCardholderNameCount(
  evidence: CardPaymentEvidence | undefined,
  observedAt: Date,
): Promise<number> {
  const fingerprint = evidence?.cardIdentity;
  const instrument = evidence?.whopCard;
  if (
    !fingerprint ||
    !instrument?.issuer_identification_number ||
    !instrument.last4
  ) {
    return 0;
  }
  const attempt = sql`${paymentTransactions.metadata}->'whopAttempt'`;
  const signedAttempt = sql`${whopPaymentData}->'whopAttempt'`;
  const [signed, failed] = await Promise.all([
    db
      .select({
        card: sql`${whopCard}`,
        name: sql`${whopBillingAddress}->>'name'`,
        created: sql`${whopPaymentData}->>'created_at'`,
        attempted: sql`${whopPaymentData}->>'last_payment_attempt_at'`,
        paid: sql`${whopPaymentData}->>'paid_at'`,
        receivedAt: paymentWebhooks.createdAt,
      })
      .from(paymentWebhooks)
      .where(
        and(
          sql`left(${paymentWebhooks.providerEventId}, ${WHOP_PAYMENT_PREFIX.length}) = ${WHOP_PAYMENT_PREFIX}`,
          eq(whopIin, instrument.issuer_identification_number),
          eq(whopLastFour, instrument.last4),
        ),
      ),
    db
      .select({ attempt })
      .from(paymentTransactions)
      .where(
        and(
          eq(paymentTransactions.provider, PaymentProvider.WHOP),
          sql`${attempt}->>'cardFingerprint' = ${fingerprint}`,
        ),
      )
      .unionAll(
        db
          .select({ attempt: signedAttempt })
          .from(paymentWebhooks)
          .where(
            and(
              sql`left(${paymentWebhooks.providerEventId}, 5) = 'whop_'`,
              inArray(paymentWebhooks.eventType, [
                "payment_intent.payment_failed",
                "invoice.payment_failed",
              ]),
              sql`${signedAttempt}->>'cardFingerprint' = ${fingerprint}`,
            ),
          ),
      ),
  ]);
  const names: (readonly string[])[] = [evidence?.cardholderTokens ?? []];
  for (const row of signed) {
    const parsed = signedRowSchema.safeParse(row);
    if (!parsed.success) {
      continue;
    }
    const { card, name, created, attempted, paid } = parsed.data;
    const at =
      paymentEvidenceDate(paid ?? attempted ?? created) ?? row.receivedAt;
    if (at <= observedAt && whopCardFingerprint(card) === fingerprint) {
      names.push(cardholderTokenKeys(name));
    }
  }
  for (const row of failed) {
    const parsed = whopAttemptEvidenceSchema.safeParse(row.attempt);
    if (
      parsed.success &&
      Date.parse(parsed.data.attemptedAt) <= observedAt.getTime()
    ) {
      names.push(parsed.data.cardholderTokens ?? []);
    }
  }
  return countCardholderNames(names);
}
