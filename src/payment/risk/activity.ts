import "server-only";

import { and, eq, gte, inArray, lte, or } from "drizzle-orm";
import { db } from "next-vibe/database";
import { z } from "zod";

import { paymentTransactions } from "../db";
import { PaymentProvider, PaymentStatus } from "../enum";
import { whopAttemptEvidenceSchema } from "../providers/whop/attempt-evidence";
import {
  ATTEMPT_REVIEW_WINDOW_MINUTES,
  CARD_IDENTITY_WINDOW_DAYS,
  type PaymentAttemptActivity,
  type PaymentAttemptObservation,
  summarizePaymentAttempts,
} from "./attempt-rules";
import { loadWhopCardholderNameCount } from "./card-identity/global-names";
import {
  type CardPaymentEvidence,
  isCardPaymentMethod,
  loadStripeEvidence,
  loadWhopEvidence,
  paymentEvidenceDate,
} from "./provider-evidence";
import { EARLY_PURCHASE_WINDOW_MINUTES } from "./rules";

const attemptMetadataSchema = z.object({
  whopAttempt: whopAttemptEvidenceSchema,
  checkoutSessionId: z.string().optional(),
});

const activityStatuses = [
  PaymentStatus.FAILED,
  PaymentStatus.SUCCEEDED,
  PaymentStatus.REFUNDED,
];

export function attemptActivityDate(
  metadata: (typeof paymentTransactions.$inferSelect)["metadata"],
): Date | null {
  const parsed = attemptMetadataSchema.safeParse(metadata);
  return parsed.success
    ? paymentEvidenceDate(parsed.data.whopAttempt.attemptedAt)
    : null;
}

/** Counts from the ledger and signed evidence, without returning card or profile identifiers. */
export async function loadPaymentAttemptActivity({
  userId,
  provider,
  observedAt,
  currentEvidence,
  currentPaymentId,
  earlyWindow,
}: {
  userId: string;
  provider: typeof PaymentProvider.WHOP | typeof PaymentProvider.STRIPE;
  observedAt: Date;
  currentEvidence?: CardPaymentEvidence;
  currentPaymentId?: string;
  earlyWindow?: { signedUpAt: Date; currentPaidAt: Date };
}): Promise<
  PaymentAttemptActivity & {
    recentPaidCount: number;
    earlyAvsFailedPayments: number;
  }
> {
  const since = new Date(
    observedAt.getTime() - CARD_IDENTITY_WINDOW_DAYS * 86_400_000,
  );
  const recent = observedAt.getTime() - ATTEMPT_REVIEW_WINDOW_MINUTES * 60_000;
  const rows = await db
    .select({
      id: paymentTransactions.id,
      intent: paymentTransactions.providerPaymentIntentId,
      session: paymentTransactions.providerSessionId,
      status: paymentTransactions.status,
      createdAt: paymentTransactions.createdAt,
      updatedAt: paymentTransactions.updatedAt,
      metadata: paymentTransactions.metadata,
      failureCode: paymentTransactions.failureCode,
    })
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.userId, userId),
        eq(paymentTransactions.provider, provider),
        inArray(paymentTransactions.status, activityStatuses),
        or(
          currentPaymentId
            ? eq(paymentTransactions.id, currentPaymentId)
            : undefined,
          and(
            lte(paymentTransactions.createdAt, observedAt),
            or(
              gte(paymentTransactions.createdAt, since),
              gte(paymentTransactions.updatedAt, since),
            ),
          ),
        ),
      ),
    );
  const intents = [
    ...new Set(
      rows.flatMap((row) =>
        row.intent && row.status !== PaymentStatus.FAILED ? [row.intent] : [],
      ),
    ),
  ];
  const paidEvidence =
    provider === PaymentProvider.WHOP
      ? await loadWhopEvidence(intents)
      : new Map(
          await Promise.all(
            intents.map(
              async (id) => [id, await loadStripeEvidence(id)] as const,
            ),
          ),
        );
  const sameCardAvsFailures = new Set<string>();
  const earlyEnd = earlyWindow
    ? Math.min(
        earlyWindow.signedUpAt.getTime() +
          EARLY_PURCHASE_WINDOW_MINUTES * 60_000,
        earlyWindow.currentPaidAt.getTime(),
      )
    : 0;
  const failures = new Map<string, PaymentAttemptObservation>();
  const paid = new Map<string, PaymentAttemptObservation>();
  const attempts = rows.map((row) => {
    const parsed = attemptMetadataSchema.safeParse(row.metadata);
    return { row, metadata: parsed.success ? parsed.data : undefined };
  });
  const recordedFailureSessions = new Set(
    attempts.flatMap(({ metadata }) =>
      metadata?.checkoutSessionId ? [metadata.checkoutSessionId] : [],
    ),
  );
  for (const { row, metadata } of attempts) {
    const whop = metadata?.whopAttempt;
    const key = row.intent ?? row.id;
    if (whop) {
      failures.set(key, {
        cardIdentity: whop.cardFingerprint,
        cardholderTokens: whop.cardholderTokens,
        providerAccount: whop.providerAccount,
        cardholderKey: whop.cardholderKey,
        attemptedAt: paymentEvidenceDate(whop.attemptedAt) ?? row.createdAt,
        failureCode: row.failureCode,
        failed: true,
      });
    } else if (
      (row.status === PaymentStatus.FAILED || row.failureCode) &&
      (!row.session || !recordedFailureSessions.has(row.session))
    ) {
      // Older checkout rows kept the latest decline on the same row as a
      // later paid retry. Count it only until the provider attempt is recorded.
      failures.set(key, {
        attemptedAt: row.updatedAt,
        cardIdentity: null,
        providerAccount: null,
        cardholderKey: null,
        failureCode: row.failureCode,
        failed: true,
      });
    }
    if (row.status !== PaymentStatus.FAILED) {
      const source =
        row.id === currentPaymentId && currentEvidence
          ? currentEvidence
          : paidEvidence.get(key);
      if (source && (!source.method || isCardPaymentMethod(source.method))) {
        const attemptedAt = paymentEvidenceDate(source.paidAt) ?? row.updatedAt;
        if (
          earlyWindow &&
          currentEvidence?.cardIdentity &&
          source.cardIdentity === currentEvidence.cardIdentity &&
          (source.avsAddressFailed || source.avsZipFailed) &&
          attemptedAt >= earlyWindow.signedUpAt &&
          attemptedAt.getTime() <= earlyEnd
        ) {
          sameCardAvsFailures.add(key);
        }
        paid.set(key, {
          cardIdentity: source.cardIdentity,
          providerAccount: source.providerAccount,
          cardholderKey: source.cardholderKey,
          cardholderTokens: source.cardholderTokens,
          attemptedAt,
          failureCode: null,
          failed: false,
        });
      }
    }
  }
  if (!currentPaymentId && currentEvidence) {
    paid.set("current", {
      cardIdentity: currentEvidence.cardIdentity,
      providerAccount: currentEvidence.providerAccount,
      cardholderKey: currentEvidence.cardholderKey,
      cardholderTokens: currentEvidence.cardholderTokens,
      attemptedAt: paymentEvidenceDate(currentEvidence.paidAt) ?? observedAt,
      failureCode: null,
      failed: false,
    });
  }
  return {
    ...(provider === PaymentProvider.WHOP && {
      globalCardholderNames: await loadWhopCardholderNameCount(
        currentEvidence,
        observedAt,
      ),
    }),
    ...summarizePaymentAttempts(
      [...failures.values(), ...paid.values()],
      observedAt,
    ),
    earlyAvsFailedPayments: sameCardAvsFailures.size,
    recentPaidCount: [...paid.values()].filter(
      ({ attemptedAt }) =>
        attemptedAt.getTime() >= recent && attemptedAt <= observedAt,
    ).length,
  };
}
