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
  loadEarlyRisingAttempts,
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
const REVIEW_WINDOW_MS = 15 * 60_000;
const PROCESSOR_BLOCK_CODES = [
  "suspected_fraud",
  "high_risk",
  "card_velocity_exceeded",
  "merchant_blacklist",
];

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
  paidAt: Date,
): Promise<number> {
  const at = paidAt.toISOString();
  const { rows } = await db.execute<QueryResultRow & { accounts: number }>(sql`
    select count(*)::int as accounts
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
  `);
  return rows[0]?.accounts ?? 0;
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

/** Counts only, with no card identifiers or provider user IDs in stored evidence. */
async function loadProcessorActivity(
  payment: Payment,
  currentEvidence: CardPaymentEvidence,
  userId: string,
  paidAt: Date,
  observedAt: Date,
): Promise<{
  recentCardCount: number;
  recentWhopAccountCount: number;
  recentPaidCount: number;
  processorBlockedAttempts: number;
}> {
  const since = new Date(paidAt.getTime() - 30 * DAY_MS);
  const recent = new Date(observedAt.getTime() - REVIEW_WINDOW_MS);
  const [settled, [blocks]] = await Promise.all([
    db
      .select({
        id: paymentTransactions.id,
        intent: paymentTransactions.providerPaymentIntentId,
        recordedAt: paymentTransactions.updatedAt,
      })
      .from(paymentTransactions)
      .where(
        and(
          eq(paymentTransactions.userId, userId),
          eq(paymentTransactions.provider, payment.provider),
          inArray(paymentTransactions.status, PAID_STATUSES),
          or(
            eq(paymentTransactions.id, payment.id),
            and(
              gte(paymentTransactions.createdAt, since),
              lte(paymentTransactions.createdAt, observedAt),
            ),
          ),
        ),
      )
      .orderBy(desc(paymentTransactions.createdAt))
      .limit(50),
    db
      .select({ count: countDistinct(paymentTransactions.id) })
      .from(paymentTransactions)
      .where(
        and(
          eq(paymentTransactions.userId, userId),
          eq(paymentTransactions.provider, payment.provider),
          inArray(paymentTransactions.failureCode, PROCESSOR_BLOCK_CODES),
          gte(paymentTransactions.updatedAt, recent),
          lte(paymentTransactions.updatedAt, observedAt),
        ),
      ),
  ]);
  const intents = settled.flatMap((row) => (row.intent ? [row.intent] : []));
  const evidence =
    payment.provider === PaymentProvider.WHOP
      ? await loadWhopEvidence(intents)
      : new Map(
          await Promise.all(
            intents.map(
              async (id) => [id, await loadStripeEvidence(id)] as const,
            ),
          ),
        );
  const cards = new Set<string>();
  const profiles = new Set<string>();
  let recentPaidCount = 0;
  for (const row of settled) {
    const source =
      row.id === payment.id
        ? currentEvidence
        : row.intent
          ? evidence.get(row.intent)
          : undefined;
    if (source?.method && !isCardPaymentMethod(source.method)) {
      continue;
    }
    const at =
      row.id === payment.id
        ? paidAt
        : (paymentEvidenceDate(source?.paidAt) ?? row.recordedAt);
    if (at > observedAt || at < since) {
      continue;
    }
    if (at >= recent && source) {
      recentPaidCount++;
    }
    if (source?.cardIdentity) {
      cards.add(source.cardIdentity);
    }
    if (source?.providerAccount) {
      profiles.add(source.providerAccount);
    }
  }
  return {
    recentCardCount: cards.size,
    recentWhopAccountCount: profiles.size,
    recentPaidCount,
    processorBlockedAttempts: blocks?.count ?? 0,
  };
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
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) {
    return;
  }
  const paidAt = paymentEvidenceDate(evidence.paidAt) ?? payment.updatedAt;
  const observedAt = reassessedAt ?? paidAt;
  const domain = emailDomain(user.email);
  const amountMinor = decimalToMinor(payment.amount);
  const [
    countries,
    earlyRisingAttempts,
    emailDomainFirstSeenDays,
    hadCredits,
    observedUsageCredits,
    relatedAccounts,
    history,
    activity,
  ] = await Promise.all([
    loadBillingCountries(userId, logger),
    loadEarlyRisingAttempts(
      userId,
      user.createdAt,
      observedAt,
      payment.providerSessionId && amountMinor
        ? {
            sessionId: payment.providerSessionId,
            amountMinor,
            currency: payment.currency,
          }
        : undefined,
    ),
    firstSeenEmailDomainDays(domain, paidAt),
    hasExistingCreditsPurchase(payment, userId, paidAt),
    loadCreditUsageBefore(userId, paidAt),
    loadRelatedAccounts(userId, paidAt),
    loadHistory(userId, paidAt),
    loadProcessorActivity(payment, evidence, userId, paidAt, observedAt),
  ]);
  const billingCountry = knownCountry(evidence.country);
  const addressStates =
    billingCountry === "US" ? usAddressStates(evidence) : undefined;
  const assessment = scorePaymentRisk({
    processorScore: evidence.riskScore ?? null,
    processorRiskLevel: evidence.riskLevel ?? null,
    threeDsVerified: evidence.threeDsVerified ?? null,
    cardCountry: knownCountry(evidence.cardCountry),
    billingCountry,
    accountIpCountry:
      countries.map(knownCountry).find((code) => code !== null) ?? null,
    accountLocaleCountry: knownCountry(user.locale.split("-")[1]),
    emailDisposable: domain !== null && isDisposableEmailDomain(domain),
    emailDomainFirstSeenDays,
    emailCountry: domain ? emailDomainCountry(domain) : null,
    addressStates,
    billingAddressMismatch:
      billingCountry === "US" && usAddressMismatch(evidence),
    earlyRisingAttempts,
    usageCredits: hadCredits ? observedUsageCredits : null,
    observedUsageCredits,
    paymentDelayMinutes: Math.max(
      0,
      (paidAt.getTime() - user.createdAt.getTime()) / 60_000,
    ),
    relatedAccounts,
    ...history,
    ...activity,
  });
  const values = {
    ...assessment,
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
    if (event.type === "payment_intent.payment_failed") {
      if (
        provider === PaymentProvider.WHOP &&
        data.checkoutSessionId &&
        data.failureCode &&
        PROCESSOR_BLOCK_CODES.includes(data.failureCode)
      ) {
        await reassessAfterWhopBlock(data.checkoutSessionId, logger);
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

async function reassessAfterWhopBlock(
  checkoutSessionId: string,
  logger: EndpointLogger,
): Promise<void> {
  const [blocked] = await db
    .select({
      userId: paymentTransactions.userId,
      at: paymentTransactions.updatedAt,
    })
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.provider, PaymentProvider.WHOP),
        eq(paymentTransactions.providerSessionId, checkoutSessionId),
        inArray(paymentTransactions.failureCode, PROCESSOR_BLOCK_CODES),
      ),
    )
    .limit(1);
  if (!blocked?.userId) {
    return;
  }
  const [recent] = await db
    .select()
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.userId, blocked.userId),
        eq(paymentTransactions.provider, PaymentProvider.WHOP),
        inArray(paymentTransactions.status, PAID_STATUSES),
        gte(
          paymentTransactions.createdAt,
          new Date(blocked.at.getTime() - REVIEW_WINDOW_MS),
        ),
        lte(paymentTransactions.createdAt, blocked.at),
      ),
    )
    .orderBy(desc(paymentTransactions.createdAt))
    .limit(1);
  if (recent?.providerPaymentIntentId) {
    const evidence = (
      await loadWhopEvidence([recent.providerPaymentIntentId])
    ).get(recent.providerPaymentIntentId);
    if (
      evidence &&
      (isCardPaymentMethod(evidence.method) ||
        (evidence.method ?? null) === null)
    ) {
      await assessPayment(recent, evidence, logger, blocked.at);
    }
  }
}
