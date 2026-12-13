import { z } from "zod";

import { areDifferentCardholderNames } from "./card-identity/names";

export const ATTEMPT_REVIEW_WINDOW_MINUTES = 15;
export const CARD_IDENTITY_WINDOW_DAYS = 30;

export const paymentAttemptActivitySchema = z.object({
  observedAt: z.number().int().nonnegative().optional(),
  processorBlockedAttempts: z.number().int().nonnegative(),
  hardFraudDeclines: z.number().int().nonnegative(),
  softDeclines: z.number().int().nonnegative(),
  cardProblemDeclines: z.number().int().nonnegative(),
  otherDeclines: z.number().int().nonnegative(),
  recentCardCount: z.number().int().nonnegative(),
  recentWhopAccountCount: z.number().int().nonnegative(),
  differentCardholderNames: z.boolean(),
  differentWhopAccountNames: z.boolean().optional(),
  globalCardholderNames: z.number().int().nonnegative().optional(),
});
export type PaymentAttemptActivity = z.infer<
  typeof paymentAttemptActivitySchema
>;

const processorBlockCodes = new Set([
  "suspected_fraud",
  "high_risk",
  "card_velocity_exceeded",
  "merchant_blacklist",
]);
const hardFraudCodes = new Set([
  "fraudulent",
  "suspected_fraud",
  "high_risk",
  "lost",
  "lost_card",
  "stolen",
  "stolen_card",
]);
const softDeclineCodes = new Set([
  "bank_declined",
  "generic",
  "generic_decline",
  "do_not_honor",
]);
const cardProblemCodes = new Set([
  "insufficient_funds",
  "expired",
  "expired_card",
  "invalid_account",
  "incorrect_cvc",
  "incorrect_number",
  "3ds",
  "3ds_required",
  "3ds_failed",
  "3ds_authentication_failed",
  "authentication_failed",
  "three_d_secure_failed",
  "authentication_required",
  "authentication_not_handled",
  "payment_intent_authentication_failure",
]);

export function isProcessorBlock(code: string | null): boolean {
  return code !== null && processorBlockCodes.has(code.toLowerCase());
}

export interface PaymentAttemptObservation {
  attemptedAt: Date;
  cardIdentity: string | null | undefined;
  providerAccount: string | null | undefined;
  cardholderKey: string | null | undefined;
  cardholderTokens?: readonly string[];
  failureCode: string | null;
  failed: boolean;
}

export function summarizePaymentAttempts(
  attempts: Iterable<PaymentAttemptObservation>,
  observedAt: Date,
): PaymentAttemptActivity {
  const end = observedAt.getTime();
  const recent = end - ATTEMPT_REVIEW_WINDOW_MINUTES * 60_000;
  const historical = end - CARD_IDENTITY_WINDOW_DAYS * 86_400_000;
  const cards = new Set<string>();
  const profiles = new Set<string>();
  const namesByCard = new Map<string, Set<string>>();
  const profilesWithNames: {
    providerAccount: string;
    cardholderTokens: readonly string[];
  }[] = [];
  const counts: PaymentAttemptActivity = {
    observedAt: end,
    processorBlockedAttempts: 0,
    hardFraudDeclines: 0,
    softDeclines: 0,
    cardProblemDeclines: 0,
    otherDeclines: 0,
    recentCardCount: 0,
    recentWhopAccountCount: 0,
    differentCardholderNames: false,
  };
  for (const attempt of attempts) {
    const at = attempt.attemptedAt.getTime();
    if (at < historical || at > end) {
      continue;
    }
    if (attempt.cardIdentity) {
      cards.add(attempt.cardIdentity);
      if (attempt.cardholderKey) {
        const names = namesByCard.get(attempt.cardIdentity) ?? new Set();
        names.add(attempt.cardholderKey);
        namesByCard.set(attempt.cardIdentity, names);
      }
    }
    if (attempt.providerAccount) {
      profiles.add(attempt.providerAccount);
      if (!attempt.failed && attempt.cardholderTokens?.length) {
        const { providerAccount, cardholderTokens } = attempt;
        if (
          profilesWithNames.some(
            (other) =>
              providerAccount !== other.providerAccount &&
              areDifferentCardholderNames(
                cardholderTokens,
                other.cardholderTokens,
              ),
          )
        ) {
          counts.differentWhopAccountNames = true;
        }
        profilesWithNames.push({ providerAccount, cardholderTokens });
      }
    }
    if (at < recent || !attempt.failed) {
      continue;
    }
    if (isProcessorBlock(attempt.failureCode)) {
      counts.processorBlockedAttempts++;
    }
    const code = attempt.failureCode?.toLowerCase() ?? "";
    if (hardFraudCodes.has(code)) {
      counts.hardFraudDeclines++;
    } else if (softDeclineCodes.has(code)) {
      counts.softDeclines++;
    } else if (cardProblemCodes.has(code)) {
      counts.cardProblemDeclines++;
    } else {
      counts.otherDeclines++;
    }
  }
  counts.recentCardCount = cards.size;
  counts.recentWhopAccountCount = profiles.size;
  const cardNames = [...namesByCard.values()];
  counts.differentCardholderNames = cardNames.some((names, index) =>
    cardNames
      .slice(index + 1)
      .some((other) => ![...names].some((name) => other.has(name))),
  );
  return counts;
}
