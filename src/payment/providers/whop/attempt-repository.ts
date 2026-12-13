import "server-only";

import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { CurrenciesArr } from "next-vibe/core/i18n/core/config";
import { db } from "next-vibe/database";
import { users } from "next-vibe/identity/user/db";
import { z } from "zod";

import { subscriptions } from "../../../subscription/db";
import { subscriptionRenewalSessionKey } from "../../../subscription/renewal-key";
import { paymentTransactions, paymentWebhooks } from "../../db";
import { CheckoutMode, PaymentProvider, PaymentStatus } from "../../enum";
import { minorToDecimal } from "../../money";
import type { WebhookData } from "../types";
import { whopAttemptEvidenceSchema } from "./attempt-evidence";
import type { WhopFailureData } from "./events";

export type WhopPaymentTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type PaymentRow = typeof paymentTransactions.$inferSelect;

const uuid = z.uuid();
const paidTimeSchema = z.object({
  data: z.object({ paid_at: z.iso.datetime({ offset: true }).nullish() }),
});
const attemptMetadataSchema = z.object({
  whopAttempt: whopAttemptEvidenceSchema.optional(),
  checkoutSessionId: z.string().optional(),
  subscriptionId: z.string().optional(),
});
const safeCheckoutMetadata = z.object({
  type: z
    .enum(["credit_pack", "subscription", "subscription_renewal"])
    .optional()
    .catch(undefined),
  billingInterval: z.string().optional().catch(undefined),
  planId: z.string().optional().catch(undefined),
  productId: z.string().optional().catch(undefined),
  subscriptionPlanId: z.string().optional().catch(undefined),
  quantity: z.string().optional().catch(undefined),
  totalCredits: z.string().optional().catch(undefined),
});

export function whopPaymentMatches(paymentId: string): ReturnType<typeof and> {
  return and(
    eq(paymentTransactions.provider, PaymentProvider.WHOP),
    or(
      eq(paymentTransactions.providerPaymentIntentId, paymentId),
      eq(paymentTransactions.providerInvoiceId, paymentId),
      eq(paymentTransactions.providerSessionId, paymentId),
    ),
  );
}

/** Serialize attempt insertion with signed checkout and renewal settlement. */
export async function lockWhopPayment(
  tx: WhopPaymentTx,
  paymentId: string,
): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`whop-payment:${paymentId}`}, 0))`,
  );
}

async function findAttemptOwner(
  tx: WhopPaymentTx,
  data: WebhookData,
  existing: PaymentRow | undefined,
  dryRun: boolean,
): Promise<{
  checkout: PaymentRow | undefined;
  userId: string | null;
  deletedUserRef: string | null;
}> {
  const [checkout] = data.checkoutSessionId
    ? await tx
        .select()
        .from(paymentTransactions)
        .where(
          and(
            eq(paymentTransactions.provider, PaymentProvider.WHOP),
            eq(paymentTransactions.providerSessionId, data.checkoutSessionId),
          ),
        )
        .limit(1)
    : [];
  const [membership] =
    !checkout && data.subscription
      ? await tx
          .select({
            userId: subscriptions.userId,
            deletedUserRef: subscriptions.deletedUserRef,
          })
          .from(subscriptions)
          .where(
            and(
              eq(subscriptions.provider, PaymentProvider.WHOP),
              eq(subscriptions.providerSubscriptionId, data.subscription),
            ),
          )
          .orderBy(desc(subscriptions.updatedAt))
          .limit(1)
      : [];
  // Extra Whop memberships may have a transaction without their own plan row.
  const [membershipPayment] =
    !checkout && !membership && data.subscription
      ? await tx
          .select({
            userId: paymentTransactions.userId,
            deletedUserRef: paymentTransactions.deletedUserRef,
          })
          .from(paymentTransactions)
          .where(
            and(
              eq(paymentTransactions.provider, PaymentProvider.WHOP),
              inArray(paymentTransactions.status, [
                PaymentStatus.SUCCEEDED,
                PaymentStatus.REFUNDED,
              ]),
              sql`${paymentTransactions.metadata}->>'subscriptionId' = ${data.subscription}`,
            ),
          )
          .orderBy(desc(paymentTransactions.createdAt))
          .limit(1)
      : [];
  const knownOwner =
    existing?.userId || existing?.deletedUserRef
      ? existing
      : (checkout ?? membership ?? membershipPayment);
  const deletedUserRef = knownOwner?.deletedUserRef ?? null;
  const userId = knownOwner ? knownOwner.userId : data.metadata?.userId;
  if (!userId || deletedUserRef || !uuid.safeParse(userId).success) {
    return { checkout, userId: null, deletedUserRef };
  }
  const query = tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const [user] = await (dryRun ? query : query.for("key share"));
  return { checkout, userId: user?.id ?? null, deletedUserRef };
}

export type WhopAttemptWrite = "inserted" | "updated" | "unchanged" | "settled";

async function signedPaidTime(
  tx: WhopPaymentTx,
  paymentId: string,
): Promise<string | null> {
  const [delivery] = await tx
    .select({ data: paymentWebhooks.data })
    .from(paymentWebhooks)
    .where(eq(paymentWebhooks.providerEventId, `whop_payment_${paymentId}`))
    .limit(1);
  try {
    const parsed = paidTimeSchema.safeParse(
      typeof delivery?.data === "string"
        ? JSON.parse(delivery.data)
        : delivery?.data,
    );
    return parsed.success ? (parsed.data.data.paid_at ?? null) : null;
  } catch {
    return null;
  }
}

/** Record an attempt without running fulfillment or changing the checkout. */
export async function recordWhopFailure(
  data: WhopFailureData,
  options: { dryRun?: boolean; signed?: boolean } = {},
): Promise<WhopAttemptWrite> {
  const { dryRun = false, signed = false } = options;
  return db.transaction(async (tx) => {
    if (!dryRun) {
      await lockWhopPayment(tx, data.id);
    }
    const [existing] = await tx
      .select()
      .from(paymentTransactions)
      .where(whopPaymentMatches(data.id))
      .orderBy(desc(paymentTransactions.createdAt))
      .limit(1);
    const settled =
      existing?.status === PaymentStatus.SUCCEEDED ||
      existing?.status === PaymentStatus.REFUNDED;
    if (settled && !signed) {
      return "settled";
    }
    if (signed) {
      const paidAt = await signedPaidTime(tx, data.id);
      if (
        paidAt &&
        Date.parse(data.whopAttempt.attemptedAt) > Date.parse(paidAt)
      ) {
        return "settled";
      }
    }
    // A paid webhook may have claimed its row before fulfilling the checkout.
    // Its owner, checkout metadata and settlement fields are already authoritative.
    const paymentClaimed =
      existing !== undefined && existing.status !== PaymentStatus.FAILED;
    const { checkout, userId, deletedUserRef } = paymentClaimed
      ? {
          checkout: undefined,
          userId: existing.userId,
          deletedUserRef: existing.deletedUserRef,
        }
      : await findAttemptOwner(tx, data, existing, dryRun);
    const prior = attemptMetadataSchema.safeParse(existing?.metadata);
    const stored = prior.success ? prior.data : undefined;
    const priorAttempt = stored?.whopAttempt;
    const sameAttempt =
      priorAttempt?.attemptedAt === data.whopAttempt.attemptedAt;
    const newerAttempt =
      !priorAttempt || data.whopAttempt.attemptedAt > priorAttempt.attemptedAt;
    const whopAttempt = sameAttempt
      ? {
          cardFingerprint:
            data.whopAttempt.cardFingerprint ?? priorAttempt?.cardFingerprint,
          cardholderTokens: data.whopAttempt.cardholderTokens?.length
            ? data.whopAttempt.cardholderTokens
            : priorAttempt?.cardholderTokens,
          providerAccount:
            data.whopAttempt.providerAccount ?? priorAttempt?.providerAccount,
          cardholderKey:
            data.whopAttempt.cardholderKey ?? priorAttempt?.cardholderKey,
          attemptedAt: data.whopAttempt.attemptedAt,
        }
      : newerAttempt
        ? data.whopAttempt
        : (priorAttempt ?? data.whopAttempt);
    const observedCode = data.failureCode?.slice(0, 100) ?? null;
    const observedMessage = deletedUserRef
      ? null
      : (data.failureMessage?.slice(0, 500) ?? null);
    const useObservedCode =
      newerAttempt ||
      (sameAttempt &&
        observedCode &&
        (!data.whopFailureCodeInferred || !existing?.failureCode));
    const failureCode = useObservedCode
      ? observedCode
      : (existing?.failureCode ?? null);
    const failureMessage =
      newerAttempt || (sameAttempt && observedMessage)
        ? observedMessage
        : (existing?.failureMessage ?? null);
    const checkoutSessionId =
      stored?.checkoutSessionId ?? data.checkoutSessionId;
    const subscriptionId = stored?.subscriptionId ?? data.subscription;
    const canonical = safeCheckoutMetadata.safeParse(
      checkout?.metadata ?? data.metadata,
    );
    const checkoutMetadata = canonical.success ? canonical.data : {};
    const renewal = data.billing_reason === "subscription_cycle";
    const metadata = paymentClaimed
      ? { whopAttempt }
      : {
          ...checkoutMetadata,
          ...(renewal && { type: "subscription_renewal" }),
          ...(checkoutSessionId && { checkoutSessionId }),
          ...(subscriptionId && { subscriptionId }),
          whopAttempt,
        };

    if (existing) {
      if (
        existing.userId === userId &&
        existing.deletedUserRef === deletedUserRef &&
        existing.failureCode === failureCode &&
        existing.failureMessage === failureMessage &&
        (paymentClaimed ||
          (stored?.checkoutSessionId === checkoutSessionId &&
            stored?.subscriptionId === subscriptionId)) &&
        priorAttempt?.attemptedAt === whopAttempt.attemptedAt &&
        priorAttempt?.cardFingerprint === whopAttempt.cardFingerprint &&
        JSON.stringify(priorAttempt?.cardholderTokens) ===
          JSON.stringify(whopAttempt.cardholderTokens) &&
        priorAttempt?.providerAccount === whopAttempt.providerAccount &&
        priorAttempt?.cardholderKey === whopAttempt.cardholderKey
      ) {
        return settled ? "settled" : "unchanged";
      }
      if (!dryRun) {
        await tx
          .update(paymentTransactions)
          .set({
            ...(!paymentClaimed && {
              userId: sql`CASE WHEN ${paymentTransactions.deletedUserRef} IS NULL THEN ${userId}::uuid END`,
              deletedUserRef: sql`COALESCE(${paymentTransactions.deletedUserRef}, ${deletedUserRef})`,
              updatedAt: new Date(),
            }),
            failureCode,
            failureMessage: sql`CASE WHEN ${paymentTransactions.deletedUserRef} IS NULL THEN ${failureMessage}::text END`,
            metadata: sql`COALESCE(${paymentTransactions.metadata}, '{}'::jsonb) || ${JSON.stringify(metadata)}::jsonb`,
          })
          .where(eq(paymentTransactions.id, existing.id));
      }
      return settled ? "settled" : "updated";
    }

    if (!dryRun) {
      const currency = CurrenciesArr.find(
        (code) => code === data.currency?.toUpperCase(),
      );
      const amountMinor = data.amount_total;
      const amount =
        currency &&
        typeof amountMinor === "number" &&
        Number.isSafeInteger(amountMinor)
          ? minorToDecimal(amountMinor)
          : (checkout?.amount ?? "0.00");
      await tx.insert(paymentTransactions).values({
        provider: PaymentProvider.WHOP,
        providerPaymentIntentId: data.id,
        // Whop uses the pay id as the invoice id on the paid renewal path.
        // Reserving it here makes the shared renewal recorder reuse this row.
        providerInvoiceId: renewal ? data.id : undefined,
        providerSessionId: data.id,
        userId,
        deletedUserRef,
        mode:
          renewal ||
          checkoutMetadata.type === "subscription" ||
          (data.billing_reason &&
            [
              "subscription_create",
              "subscription_update",
              "subscription",
            ].includes(data.billing_reason))
            ? CheckoutMode.SUBSCRIPTION
            : (checkout?.mode ?? CheckoutMode.PAYMENT),
        status: PaymentStatus.FAILED,
        amount,
        currency: currency ?? checkout?.currency ?? "USD",
        metadata,
        failureCode,
        failureMessage,
        createdAt: new Date(whopAttempt.attemptedAt),
      });
    }
    return "inserted";
  });
}

/** A lean failure may not have supplied its renewal billing reason. */
export async function reserveWhopRenewalAttempt(
  paymentId: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockWhopPayment(tx, paymentId);
    const [existing] = await tx
      .select({
        id: paymentTransactions.id,
        providerInvoiceId: paymentTransactions.providerInvoiceId,
        status: paymentTransactions.status,
      })
      .from(paymentTransactions)
      .where(whopPaymentMatches(paymentId))
      .orderBy(sql`${paymentTransactions.providerInvoiceId} IS NULL`)
      .limit(1);
    if (
      existing?.status === PaymentStatus.FAILED &&
      !existing.providerInvoiceId
    ) {
      await tx
        .update(paymentTransactions)
        .set({ providerInvoiceId: paymentId })
        .where(eq(paymentTransactions.id, existing.id));
    }
  });
}

/** Apply verified settlement details to an attempt reused by the renewal writer. */
export async function settleWhopRenewalAttempt(
  transactionId: string,
  data: WebhookData,
  subscriptionId: string,
): Promise<void> {
  const currency = CurrenciesArr.find(
    (code) => code === data.currency?.toUpperCase(),
  );
  if (
    !currency ||
    !data.amount_paid ||
    !Number.isSafeInteger(data.amount_paid)
  ) {
    return;
  }
  const amount = minorToDecimal(data.amount_paid);
  return db.transaction(async (tx) => {
    await lockWhopPayment(tx, data.id);
    const [existing] = await tx
      .select({ id: paymentTransactions.id })
      .from(paymentTransactions)
      .where(
        and(
          eq(paymentTransactions.id, transactionId),
          eq(paymentTransactions.provider, PaymentProvider.WHOP),
          eq(paymentTransactions.status, PaymentStatus.FAILED),
        ),
      )
      .limit(1);
    if (!existing) {
      return;
    }

    const { userId, deletedUserRef } = await findAttemptOwner(
      tx,
      {
        ...data,
        subscription: subscriptionId,
      },
      undefined,
      false,
    );
    const [membership] = data.billingPeriod
      ? []
      : await tx
          .select({ currentPeriodEnd: subscriptions.currentPeriodEnd })
          .from(subscriptions)
          .where(
            and(
              eq(subscriptions.provider, PaymentProvider.WHOP),
              eq(subscriptions.providerSubscriptionId, subscriptionId),
            ),
          )
          .limit(1);
    const periodEnd = data.billingPeriod
      ? data.billingPeriod.end * 1000
      : membership?.currentPeriodEnd?.getTime();
    const paidAt = data.invoicePaidAt
      ? new Date(data.invoicePaidAt * 1000)
      : undefined;
    const settlementMetadata = {
      type: "subscription_renewal",
      subscriptionId,
      invoiceId: data.id,
      billingReason: data.billing_reason,
      ...(data.billingPeriod && {
        creditGrantPeriod: {
          startMs: data.billingPeriod.start * 1000,
          endMs: data.billingPeriod.end * 1000,
        },
      }),
    };
    await tx
      .update(paymentTransactions)
      .set({
        userId: sql`CASE WHEN ${paymentTransactions.deletedUserRef} IS NULL THEN ${userId}::uuid END`,
        deletedUserRef: sql`COALESCE(${paymentTransactions.deletedUserRef}, ${deletedUserRef})`,
        providerSessionId: periodEnd
          ? subscriptionRenewalSessionKey(subscriptionId, periodEnd)
          : null,
        amount,
        currency,
        status: PaymentStatus.SUCCEEDED,
        mode: CheckoutMode.SUBSCRIPTION,
        metadata: sql`COALESCE(${paymentTransactions.metadata}, '{}'::jsonb) || ${JSON.stringify(settlementMetadata)}::jsonb`,
        ...(paidAt && { createdAt: paidAt }),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(paymentTransactions.id, transactionId),
          eq(paymentTransactions.status, PaymentStatus.FAILED),
        ),
      );
  });
}
