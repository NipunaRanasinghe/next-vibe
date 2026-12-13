import "server-only";

import {
  and,
  countDistinct,
  desc,
  eq,
  gte,
  inArray,
  lt,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import { users } from "next-vibe/identity/user/db";
import type { EndpointLogger } from "next-vibe/logger/types";
import type { QueryResultRow } from "pg";
import { z } from "zod";

import {
  getTierCredits,
  getTierProductForPlan,
} from "@/products/repository-client";
import {
  emailDomain,
  isDisposableEmailDomain,
} from "@/user/public/signup/email-identity";

import { paymentDisputes, paymentRefunds, paymentTransactions } from "../db";
import {
  CheckoutMode,
  DisputeStatus,
  PaymentProvider,
  PaymentStatus,
  RefundStatus,
} from "../enum";
import { decimalToMinor } from "../money";
import type { WebhookEvent } from "../providers/types";
import { attemptActivityDate, loadPaymentAttemptActivity } from "./activity";
import { ATTEMPT_REVIEW_WINDOW_MINUTES } from "./attempt-rules";
import { resolveRelatedCardPaymentAnchors } from "./card-identity/resolver";
import { cardIdentityKey } from "./card-identity/whop";
import { paymentRiskAssessments } from "./db";
import { PaymentRiskAction, PaymentRiskLevel } from "./enum";
import {
  type CardPaymentEvidence,
  isCardPaymentMethod,
  loadStripeEvidence,
  loadWhopEvidence,
  paymentEvidenceDate,
  stripeCardEvidence,
} from "./provider-evidence";
import {
  loadBillingCountries,
  loadCreditUsageBefore,
  loadEarlyPurchaseActivity,
  resolveCheckoutCountry,
} from "./repository";
import {
  emailDomainCountry,
  knownCountry,
  PAYMENT_RISK_RULES_VERSION,
  scorePaymentRisk,
} from "./rules";
import { usAddressMismatch, usAddressStates } from "./us-address";

type Payment = typeof paymentTransactions.$inferSelect;
type CardProvider = typeof PaymentProvider.WHOP | typeof PaymentProvider.STRIPE;

const PAID_STATUSES = [PaymentStatus.SUCCEEDED, PaymentStatus.REFUNDED];
const DAY_MS = 86400_000;
const REVIEW_WINDOW_MS = ATTEMPT_REVIEW_WINDOW_MINUTES * 60_000;

const paymentOfferSchema = z.object({
  type: z.string().nullish(),
  planId: z.string().nullish(),
});

function planCredits(planId: string | null): number | null {
  const tier = planId === null ? null : getTierProductForPlan(planId);
  return tier ? getTierCredits(tier) : null;
}

/** A move to a higher tier or a pack purchase after an earlier paid purchase. */
async function hasExistingCreditsPurchase(
  payment: Payment,
  userId: string,
  paidAt: Date,
): Promise<boolean> {
  const parsed = paymentOfferSchema.safeParse(payment.metadata);
  const offer = parsed.success ? parsed.data : null;
  const pack =
    offer?.type === "credit_pack" ||
    ((offer?.type ?? null) === null && payment.mode === CheckoutMode.PAYMENT);
  const offerCredits = planCredits(offer?.planId ?? null);
  if (!pack && offerCredits === null) {
    return false;
  }
  const [prior] = await db
    .select({
      plan: sql<string | null>`${paymentTransactions.metadata}->>'planId'`,
    })
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.userId, userId),
        ne(paymentTransactions.id, payment.id),
        lt(
          paymentTransactions.createdAt,
          payment.createdAt <= paidAt ? payment.createdAt : paidAt,
        ),
        inArray(paymentTransactions.status, PAID_STATUSES),
        pack
          ? ne(paymentTransactions.mode, CheckoutMode.SETUP)
          : sql`${paymentTransactions.metadata}->>'type' = 'subscription' and ${paymentTransactions.metadata}->>'duplicateMembership' is distinct from 'true'`,
      ),
    )
    .orderBy(desc(paymentTransactions.createdAt))
    .limit(1);
  const previousCredits = planCredits(prior?.plan ?? null);
  return (
    prior !== undefined &&
    (pack ||
      (offerCredits !== null &&
        previousCredits !== null &&
        offerCredits > previousCredits))
  );
}

async function loadRelatedAccounts(
  userId: string,
  observedAt: Date,
  provider: (typeof paymentTransactions.$inferSelect)["provider"],
  evidence: CardPaymentEvidence,
  logger: EndpointLogger,
): Promise<number> {
  const at = observedAt.toISOString();
  const cardKeys =
    provider === PaymentProvider.WHOP
      ? [
          evidence.cardIdentity,
          evidence.providerAccount
            ? cardIdentityKey("whop-profile", evidence.providerAccount)
            : undefined,
        ]
      : [
          evidence.cardIdentity
            ? cardIdentityKey("stripe-card", evidence.cardIdentity)
            : undefined,
        ];
  const [existing, related] = await Promise.all([
    db.execute<QueryResultRow & { account_id: string }>(sql`
    select substring(account_key from 6) as account_id
    from (
      select peer.pool_key as account_key
      from free_pool_claims own
      join free_pool_claims peer on peer.kind = own.kind and peer.period = own.period
        and peer.subnet = own.subnet and peer.created_at <= ${at}::timestamptz
      where own.kind = 'related' and own.pool_key = ${`user:${userId}`}
        and own.created_at <= ${at}::timestamptz and own.subnet not like 'asn:%'
        and peer.pool_key like 'user:%' and peer.pool_key <> own.pool_key
      union
      select 'user:' || other.user_id::text as account_key
      from user_lead_links own
      join lead_lead_links ll on (ll.lead_id_1 = own.lead_id or ll.lead_id_2 = own.lead_id)
        and ll.link_reason = 'ip_match' and ll.linked_at <= ${at}::timestamptz
      join user_lead_links other on other.lead_id = case when ll.lead_id_1 = own.lead_id
        then ll.lead_id_2 else ll.lead_id_1 end and other.linked_at <= ${at}::timestamptz
      where own.user_id = ${userId}::uuid and own.linked_at <= ${at}::timestamptz
        and own.user_id <> other.user_id
    ) peers
    `),
    resolveRelatedCardPaymentAnchors(
      userId,
      logger,
      cardKeys.filter((key) => typeof key === "string"),
      observedAt,
    ),
  ]);
  return (
    new Set([
      ...existing.rows.map(({ account_id }) => account_id),
      ...related.userIds,
    ]).size + related.deletedUserRefs.length
  );
}

async function loadHistory(
  userId: string,
  paidAt: Date,
): Promise<{
  priorRefunds: number;
  priorDisputes: number;
  priorLostFraudDisputes: number;
}> {
  const [[refunds], [disputes]] = await Promise.all([
    db
      .select({ count: countDistinct(paymentRefunds.transactionId) })
      .from(paymentRefunds)
      .where(
        and(
          eq(paymentRefunds.userId, userId),
          eq(paymentRefunds.status, RefundStatus.SUCCEEDED),
          lt(paymentRefunds.createdAt, paidAt),
        ),
      ),
    db
      .select({
        count: countDistinct(paymentDisputes.transactionId),
        lost: sql<number>`count(distinct ${paymentDisputes.transactionId}) filter (where
        ${paymentDisputes.status} = ${DisputeStatus.LOST}
        and ${paymentDisputes.reason} in ('fraud', 'fraudulent')
        and ${paymentDisputes.updatedAt} < ${paidAt.toISOString()}::timestamptz)::int`,
      })
      .from(paymentDisputes)
      .where(
        and(
          eq(paymentDisputes.userId, userId),
          lt(paymentDisputes.createdAt, paidAt),
        ),
      ),
  ]);
  return {
    priorRefunds: refunds?.count ?? 0,
    priorDisputes: disputes?.count ?? 0,
    priorLostFraudDisputes: disputes?.lost ?? 0,
  };
}

async function firstSeenEmailDomainDays(
  domain: string | null,
  paidAt: Date,
): Promise<number | null> {
  if (domain === null) {
    return null;
  }
  const [row] = await db
    .select({ firstSeen: users.createdAt })
    .from(users)
    .where(
      and(
        sql`lower(split_part(${users.email}, '@', 2)) = ${domain}`,
        lte(users.createdAt, paidAt),
      ),
    )
    .orderBy(users.createdAt)
    .limit(1);
  return row
    ? Math.floor((paidAt.getTime() - row.firstSeen.getTime()) / DAY_MS)
    : null;
}

async function assessPayment(
  payment: Payment,
  evidence: CardPaymentEvidence,
  logger: EndpointLogger,
  reassessedAt?: Date,
): Promise<void> {
  if (!payment.userId) {
    return;
  }
  const userId = payment.userId;
  const [user] = await db
    .select({
      email: users.email,
      locale: users.locale,
      createdAt: users.createdAt,
      priorObservation: paymentRiskAssessments.attemptActivity,
    })
    .from(users)
    .leftJoin(
      paymentRiskAssessments,
      eq(paymentRiskAssessments.paymentTransactionId, payment.id),
    )
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) {
    return;
  }
  const paidAt = paymentEvidenceDate(evidence.paidAt) ?? payment.updatedAt;
  // A redelivery or a delayed failure can add evidence to an existing review.
  // Use its latest observation window so an older event cannot erase counts.
  const observedAt = new Date(
    Math.max(
      (reassessedAt ?? paidAt).getTime(),
      user.priorObservation?.observedAt ?? 0,
    ),
  );
  const domain = emailDomain(user.email);
  const amountMinor = decimalToMinor(payment.amount);
  const [
    countries,
    earlyPurchases,
    checkoutIpCountry,
    emailDomainFirstSeenDays,
    hadCredits,
    observedUsageCredits,
    relatedAccounts,
    history,
    activity,
  ] = await Promise.all([
    loadBillingCountries(userId, logger),
    loadEarlyPurchaseActivity(
      userId,
      user.createdAt,
      observedAt,
      payment.providerSessionId && amountMinor
        ? {
            sessionId: payment.providerSessionId,
            amountMinor,
            currency: payment.currency,
            paidAt,
          }
        : undefined,
    ),
    resolveCheckoutCountry(evidence, logger),
    firstSeenEmailDomainDays(domain, paidAt),
    hasExistingCreditsPurchase(payment, userId, paidAt),
    loadCreditUsageBefore(userId, paidAt),
    loadRelatedAccounts(userId, observedAt, payment.provider, evidence, logger),
    loadHistory(userId, paidAt),
    loadPaymentAttemptActivity({
      userId,
      provider:
        payment.provider === PaymentProvider.WHOP
          ? PaymentProvider.WHOP
          : PaymentProvider.STRIPE,
      observedAt,
      currentEvidence: evidence,
      currentPaymentId: payment.id,
      earlyWindow: { signedUpAt: user.createdAt, currentPaidAt: paidAt },
    }),
  ]);
  const { recentPaidCount, earlyAvsFailedPayments, ...attemptActivity } =
    activity;
  const billingCountry = knownCountry(evidence.country);
  const addressStates =
    billingCountry === "US" ? usAddressStates(evidence) : undefined;
  const assessment = scorePaymentRisk({
    processorScore: evidence.riskScore ?? null,
    processorRiskLevel: evidence.riskLevel ?? null,
    threeDsVerified: evidence.threeDsVerified ?? null,
    cardCountry: knownCountry(evidence.cardCountry),
    billingCountry,
    checkoutIpCountry,
    accountIpCountry:
      countries.map(knownCountry).find((code) => code !== null) ?? null,
    accountLocaleCountry: knownCountry(user.locale.split("-")[1]),
    emailDisposable: domain !== null && isDisposableEmailDomain(domain),
    emailDomainFirstSeenDays,
    emailCountry: domain ? emailDomainCountry(domain) : null,
    addressStates,
    billingAddressMismatch:
      billingCountry === "US" && usAddressMismatch(evidence),
    avsAddressFailed: evidence.avsAddressFailed,
    avsZipFailed: evidence.avsZipFailed,
    billingNameIssue: evidence.billingNameIssue,
    ...earlyPurchases,
    earlyAvsFailedPayments,
    usageCredits: hadCredits ? observedUsageCredits : null,
    observedUsageCredits,
    paymentDelayMinutes: Math.max(
      0,
      (paidAt.getTime() - user.createdAt.getTime()) / 60_000,
    ),
    relatedAccounts,
    ...history,
    ...attemptActivity,
    recentPaidCount,
  });
  const values = {
    ...assessment,
    attemptActivity,
    rulesVersion: PAYMENT_RISK_RULES_VERSION,
    assessedAt: new Date(),
  };
  await db
    .insert(paymentRiskAssessments)
    .values({ paymentTransactionId: payment.id, ...values })
    .onConflictDoUpdate({
      target: paymentRiskAssessments.paymentTransactionId,
      set: values,
      setWhere: and(
        sql`coalesce((${paymentRiskAssessments.attemptActivity}->>'observedAt')::float8, 0) <= ${observedAt.getTime()}`,
        sql`${paymentRiskAssessments.action} not in (${PaymentRiskAction.REFUNDED}, ${PaymentRiskAction.REFUND_FAILED})`,
        assessment.level === PaymentRiskLevel.CLEAR
          ? undefined
          : ne(paymentRiskAssessments.level, PaymentRiskLevel.CLEAR),
        assessment.level === PaymentRiskLevel.LOW
          ? eq(paymentRiskAssessments.level, PaymentRiskLevel.LOW)
          : undefined,
      ),
    });
}

async function stripeEvidenceForIntent(
  intentId: string,
): Promise<CardPaymentEvidence | undefined> {
  const stored = await loadStripeEvidence(intentId);
  if (stored) {
    return stored;
  }
  // Checkout/invoice can reach us first. Retrieve only this verified Stripe
  // payment's charge to distinguish card from the other checkout methods.
  const { StripeProvider } = await import("../providers/stripe/repository");
  const stripe = StripeProvider.getStripe();
  if (!stripe) {
    return undefined;
  }
  const intent = await stripe.paymentIntents.retrieve(intentId, {
    expand: ["latest_charge"],
  });
  return intent.latest_charge && typeof intent.latest_charge !== "string"
    ? stripeCardEvidence(intent.latest_charge)
    : undefined;
}

/** Call after fulfillment or when a later Stripe charge links to a recorded payment. */
export async function assessCardPaymentEvent(
  provider: CardProvider,
  event: WebhookEvent,
  logger: EndpointLogger,
): Promise<void> {
  try {
    const data = event.data;
    if (
      event.type === "payment_intent.payment_failed" ||
      event.type === "invoice.payment_failed"
    ) {
      if (provider === PaymentProvider.WHOP) {
        await reassessAfterWhopAttempt(data.id, logger);
      }
      return;
    }
    const intentId =
      event.type === "payment_intent.succeeded" ? data.id : data.payment_intent;
    const invoiceId =
      event.type === "invoice.payment_succeeded" ||
      event.type === "invoice.paid"
        ? data.id
        : data.invoice;
    if (!intentId && !invoiceId) {
      return;
    }
    const rows = await db
      .select()
      .from(paymentTransactions)
      .where(
        and(
          eq(paymentTransactions.provider, provider),
          inArray(paymentTransactions.status, PAID_STATUSES),
          ne(paymentTransactions.mode, CheckoutMode.SETUP),
          or(
            intentId
              ? eq(paymentTransactions.providerPaymentIntentId, intentId)
              : undefined,
            invoiceId
              ? eq(paymentTransactions.providerInvoiceId, invoiceId)
              : undefined,
          ),
        ),
      );
    for (const payment of rows) {
      const id = payment.providerPaymentIntentId ?? intentId;
      if (!id || !payment.userId) {
        continue;
      }
      const evidence =
        provider === PaymentProvider.WHOP
          ? (await loadWhopEvidence([id])).get(id)
          : await stripeEvidenceForIntent(id);
      if (
        evidence &&
        (isCardPaymentMethod(evidence.method) ||
          (provider === PaymentProvider.WHOP &&
            (evidence.method ?? null) === null))
      ) {
        await assessPayment(payment, evidence, logger);
      }
    }
  } catch (error) {
    logger.error("Card payment risk assessment failed", {
      eventId: event.id,
      provider,
      error: parseError(error),
    });
  }
}

async function reassessAfterWhopAttempt(
  attemptId: string,
  logger: EndpointLogger,
): Promise<void> {
  const [attempt] = await db
    .select({
      userId: paymentTransactions.userId,
      createdAt: paymentTransactions.createdAt,
      metadata: paymentTransactions.metadata,
    })
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.provider, PaymentProvider.WHOP),
        eq(paymentTransactions.providerPaymentIntentId, attemptId),
      ),
    )
    .limit(1);
  if (!attempt?.userId) {
    return;
  }
  const observedAt = attemptActivityDate(attempt.metadata) ?? attempt.createdAt;
  const since = new Date(observedAt.getTime() - REVIEW_WINDOW_MS);
  const candidates = await db
    .select()
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.userId, attempt.userId),
        eq(paymentTransactions.provider, PaymentProvider.WHOP),
        inArray(paymentTransactions.status, PAID_STATUSES),
        lte(paymentTransactions.createdAt, observedAt),
        gte(paymentTransactions.updatedAt, since),
      ),
    );
  const evidence = await loadWhopEvidence(
    candidates.flatMap(({ providerPaymentIntentId }) =>
      providerPaymentIntentId ? [providerPaymentIntentId] : [],
    ),
  );
  const [recent] = candidates
    .flatMap((payment) => {
      const source = payment.providerPaymentIntentId
        ? evidence.get(payment.providerPaymentIntentId)
        : undefined;
      if (!source || (source.method && !isCardPaymentMethod(source.method))) {
        return [];
      }
      const paidAt = paymentEvidenceDate(source.paidAt) ?? payment.updatedAt;
      return paidAt >= since && paidAt <= observedAt
        ? [{ payment, source, paidAt }]
        : [];
    })
    .toSorted((left, right) => right.paidAt.getTime() - left.paidAt.getTime());
  if (recent) {
    await assessPayment(recent.payment, recent.source, logger, observedAt);
  }
}
